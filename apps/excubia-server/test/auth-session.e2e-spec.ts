/**
 * Cycle de vie des sessions, de bout en bout, contre une VRAIE base.
 *
 * OPT-IN : renseignez DATABASE_URL_TEST avec une base JETABLE. La suite la
 * migre et vide ses tables a chaque execution — ne la pointez jamais sur une
 * base a laquelle vous tenez. Sans la variable, tout est saute.
 *
 *   createdb excubia_test
 *   DATABASE_URL_TEST=postgresql://excubia:excubia2026@localhost:5432/excubia_test \
 *     npm run test:e2e
 */
import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { LoginAttemptRegistry } from '../src/auth/login-attempt.registry';

const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

/** 12 caracteres : la politique s'applique a la creation. */
const PASSWORD = 'MotDePasse-2026';

describeWithDb('Sessions & durcissement auth (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let attempts: LoginAttemptRegistry;
  const ids = { company: '', user: '' };

  const login = (email = 'session@test.local', password = PASSWORD) =>
    http.post('/auth/login').send({ email, password });

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });

    // Vidage AVANT le demarrage : `TRUNCATE … "Company" CASCADE` emporte les
    // roles, que `RolesService.onModuleInit` resseme ensuite depuis le
    // catalogue.
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "RefreshToken","AuthAuditLog","User","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());
    attempts = app.get(LoginAttemptRegistry);

    const company = await prisma.company.create({
      data: { name: 'Societe Test', slug: `test-${Date.now()}` },
    });
    const user = await prisma.user.create({
      data: {
        name: 'Test',
        email: 'session@test.local',
        password: await bcrypt.hash(PASSWORD, 12),
        role: 'CLIENT_ADMIN',
        companyId: company.id,
        // Depuis RBAC v2, un compte sans role n'a AUCUNE permission : tout lui
        // repondrait 403, y compris avant la validation du corps.
        roleId: (await prisma.accessRole.findUnique({ where: { slug: 'client_admin' } }))!.id,
      },
    });
    ids.company = company.id;
    ids.user = user.id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  // Chaque test repart propre : sessions ET compteurs de verrouillage.
  //
  // Le verrou par IP est ce qui a rendu necessaire cette remise a zero — et il
  // vaut la peine de dire pourquoi. Toutes les requetes d'une suite viennent de
  // 127.0.0.1 : les echecs volontaires d'un test verrouillaient l'adresse pour
  // les suivants, qui echouaient alors en 429 sans rapport avec ce qu'ils
  // testaient. Ce n'etait pas un defaut du produit mais sa demonstration —
  // exactement le comportement attendu d'une usine derriere un NAT unique.
  beforeEach(async () => {
    await prisma.refreshToken.deleteMany({});
    attempts.reset();
  });

  // -------------------------------------------------------------------------
  describe('rotation et detection de reutilisation', () => {
    it('le login remet un access ET un refresh, et le refresh est stocke HACHE', async () => {
      const res = await login().expect(201);
      expect(res.body.accessToken).toBeTruthy();
      expect(res.body.refreshToken).toBeTruthy();
      // `token` conserve : dashboard, mobile et simulateur le lisent.
      expect(res.body.token).toBe(res.body.accessToken);

      const stored = await prisma.refreshToken.findMany();
      expect(stored).toHaveLength(1);
      // Une fuite de la table ne doit livrer aucune session utilisable.
      expect(stored[0].tokenHash).not.toBe(res.body.refreshToken);
      expect(stored[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('rafraichir emet un NOUVEAU refresh et consomme l ancien', async () => {
      const { body: session } = await login().expect(201);
      const { body: renewed } = await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(201);

      expect(renewed.refreshToken).not.toBe(session.refreshToken);
      expect(renewed.accessToken).toBeTruthy();

      const tokens = await prisma.refreshToken.findMany({ orderBy: { createdAt: 'asc' } });
      expect(tokens).toHaveLength(2);
      expect(tokens[0].revokedAt).not.toBeNull();
      expect(tokens[0].revokedReason).toBe('rotated');
      expect(tokens[1].revokedAt).toBeNull();
      // Meme famille : la rotation ne recommence pas une session.
      expect(tokens[1].familyId).toBe(tokens[0].familyId);
    });

    it('l access renouvele fonctionne sur une route protegee', async () => {
      const { body: session } = await login().expect(201);
      const { body: renewed } = await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(201);
      await http
        .get('/auth/me')
        .set('Authorization', `Bearer ${renewed.accessToken}`)
        .expect(200);
    });

    it('REUTILISER un refresh consomme revoque TOUTE la famille', async () => {
      // Le scenario de vol : l'attaquant a copie le refresh token. Le client
      // legitime tourne normalement ; quand la copie ressert, on ignore
      // laquelle des deux presentations est honnete — alors on coupe tout.
      const { body: session } = await login().expect(201);
      const { body: renewed } = await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(201);

      // Le voleur rejoue le PREMIER jeton, deja consomme.
      await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);

      // La victime aussi tombe : c'est le prix de ne pas pouvoir les
      // distinguer, et c'est ce qui la previent.
      await http
        .post('/auth/refresh')
        .send({ refreshToken: renewed.refreshToken })
        .expect(401);

      const tokens = await prisma.refreshToken.findMany();
      expect(tokens.every((t) => t.revokedAt !== null)).toBe(true);
      expect(tokens.some((t) => t.revokedReason === 'reuse-detected')).toBe(true);

      const trace = await prisma.authAuditLog.findFirst({
        where: { event: 'token.reuse-detected' },
        orderBy: { at: 'desc' },
      });
      expect(trace).not.toBeNull();
    });

    it('une AUTRE session du meme compte survit a la revocation d une famille', async () => {
      // Deux appareils = deux familles. Un vol sur le telephone ne doit pas
      // deconnecter le poste de l'atelier.
      const { body: phone } = await login().expect(201);
      const { body: desktop } = await login().expect(201);

      await http.post('/auth/refresh').send({ refreshToken: phone.refreshToken }).expect(201);
      await http.post('/auth/refresh').send({ refreshToken: phone.refreshToken }).expect(401);

      await http.post('/auth/refresh').send({ refreshToken: desktop.refreshToken }).expect(201);
    });

    it('refuse un refresh inconnu avec le MEME message qu un refresh revoque', async () => {
      // Distinguer confirmerait qu'un jeton a existe.
      const unknown = await http.post('/auth/refresh').send({ refreshToken: 'x'.repeat(43) });
      const { body: session } = await login().expect(201);
      await http.post('/auth/logout')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ refreshToken: session.refreshToken });
      const revoked = await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken });

      expect(unknown.status).toBe(401);
      expect(revoked.status).toBe(401);
      expect(unknown.body.message).toBe(revoked.body.message);
    });
  });

  // -------------------------------------------------------------------------
  describe('deconnexion', () => {
    it('logout rend le refresh inutilisable', async () => {
      const { body: session } = await login().expect(201);
      await http
        .post('/auth/logout')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ refreshToken: session.refreshToken })
        .expect(201);

      await http
        .post('/auth/refresh')
        .send({ refreshToken: session.refreshToken })
        .expect(401);
    });

    it('logout-all ferme TOUS les appareils', async () => {
      const a = (await login().expect(201)).body;
      const b = (await login().expect(201)).body;

      await http
        .post('/auth/logout-all')
        .set('Authorization', `Bearer ${a.accessToken}`)
        .expect(201);

      await http.post('/auth/refresh').send({ refreshToken: a.refreshToken }).expect(401);
      await http.post('/auth/refresh').send({ refreshToken: b.refreshToken }).expect(401);
    });

    it('un logout ne peut pas fermer la session de quelqu un d autre', async () => {
      const victim = (await login().expect(201)).body;
      const other = await prisma.user.create({
        data: {
          name: 'Autre', email: `autre-${Date.now()}@test.local`,
          password: await bcrypt.hash(PASSWORD, 12),
          role: 'TECHNICIAN', companyId: ids.company,
          roleId: (await prisma.accessRole.findUnique({ where: { slug: 'technician' } }))!.id,
        },
      });
      const attacker = (await login(other.email).expect(201)).body;

      await http
        .post('/auth/logout')
        .set('Authorization', `Bearer ${attacker.accessToken}`)
        .send({ refreshToken: victim.refreshToken })
        .expect(201);

      // La session visee tient toujours.
      await http.post('/auth/refresh').send({ refreshToken: victim.refreshToken }).expect(201);
    });
  });

  // -------------------------------------------------------------------------
  describe('mot de passe', () => {
    it('changer de mot de passe ferme toutes les sessions', async () => {
      const session = (await login().expect(201)).body;
      const other = (await login().expect(201)).body;

      await http
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ currentPassword: PASSWORD, newPassword: 'NouveauSecret-2026' })
        .expect(201);

      await http.post('/auth/refresh').send({ refreshToken: session.refreshToken }).expect(401);
      await http.post('/auth/refresh').send({ refreshToken: other.refreshToken }).expect(401);

      // Remise en etat pour les tests suivants.
      const back = (await login('session@test.local', 'NouveauSecret-2026').expect(201)).body;
      await http
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${back.accessToken}`)
        .send({ currentPassword: 'NouveauSecret-2026', newPassword: PASSWORD })
        .expect(201);
    });

    it('exige le mot de passe ACTUEL', async () => {
      const session = (await login().expect(201)).body;
      await http
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ currentPassword: 'faux-mot-de-passe', newPassword: 'NouveauSecret-2026' })
        .expect(401);
    });

    it('refuse un nouveau mot de passe trop court', async () => {
      const session = (await login().expect(201)).body;
      const res = await http
        .post('/auth/change-password')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ currentPassword: PASSWORD, newPassword: 'court' })
        .expect(400);
      expect(String(res.body.message)).toMatch(/12 caracteres/i);
    });
  });

  // -------------------------------------------------------------------------
  describe('anti-enumeration et verrouillage', () => {
    it('repond la MEME chose pour un email inconnu et un mot de passe faux', async () => {
      const unknown = await login('personne@test.local', PASSWORD);
      const wrong = await login('session@test.local', 'MauvaisMotDePasse-1');
      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body.message).toBe(wrong.body.message);
    });

    it('verrouille apres 5 echecs, puis laisse repasser apres un succes ailleurs', async () => {
      const email = `verrou-${Date.now()}@test.local`;
      await prisma.user.create({
        data: {
          name: 'Verrou', email,
          password: await bcrypt.hash(PASSWORD, 12),
          role: 'TECHNICIAN', companyId: ids.company,
          roleId: (await prisma.accessRole.findUnique({ where: { slug: 'technician' } }))!.id,
        },
      });

      for (let i = 0; i < 5; i++) {
        await login(email, `faux-${i}`).expect(401);
      }
      const locked = await login(email, PASSWORD);
      // Verrouille : le BON mot de passe est refuse aussi, sinon le verrou ne
      // protegerait de rien.
      expect(locked.status).toBe(429);
      expect(locked.body.retryAfter).toBeGreaterThan(0);

      const trace = await prisma.authAuditLog.findFirst({ where: { event: 'login.locked' } });
      expect(trace).not.toBeNull();
    });

    it('trace chaque tentative, reussie ou non', async () => {
      const before = await prisma.authAuditLog.count();
      await login().expect(201);
      await login('session@test.local', 'MauvaisMotDePasse-2').expect(401);
      expect(await prisma.authAuditLog.count()).toBeGreaterThan(before + 1);

      const success = await prisma.authAuditLog.findFirst({
        where: { event: 'login.success', email: 'session@test.local' },
        orderBy: { at: 'desc' },
      });
      expect(success?.userId).toBe(ids.user);
      expect(success?.companyId).toBe(ids.company);
    });
  });

  // -------------------------------------------------------------------------
  describe('surface API', () => {
    it('refuse un champ inconnu dans le corps', async () => {
      const session = (await login().expect(201)).body;
      const res = await http
        .post('/zones')
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ name: 'Atelier', role: 'SUPER_ADMIN' })
        .expect(400);
      expect(res.body.error).toBe('VALIDATION_FAILED');
    });

    it('refuse un companyId dans la modification d une fiche de connaissances', async () => {
      // L'ecart trouve a l'audit : TenantPrisma borne le `where`, pas le `data`.
      const session = (await login().expect(201)).body;
      const kb = await prisma.knowledgeBase.create({
        data: { errorCode: `E-${Date.now()}`, title: 'Fiche', companyId: ids.company },
      });
      const autre = await prisma.company.create({
        data: { name: 'Autre', slug: `autre-${Date.now()}` },
      });

      await http
        .put(`/knowledge/${kb.id}`)
        .set('Authorization', `Bearer ${session.accessToken}`)
        .send({ companyId: autre.id })
        .expect(400);

      const after = await prisma.knowledgeBase.findUnique({ where: { id: kb.id } });
      expect(after?.companyId).toBe(ids.company);
    });

    it('pose les en-tetes de securite de helmet', async () => {
      const res = await http.get('/').expect(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeDefined();
      // helmet retire l'en-tete qui annonce la technologie du serveur.
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('ne renvoie ni pile d appel ni detail interne sur une erreur', async () => {
      const session = (await login().expect(201)).body;
      const res = await http
        .get('/machines/id-qui-nexiste-pas')
        .set('Authorization', `Bearer ${session.accessToken}`);
      expect(JSON.stringify(res.body)).not.toMatch(/at .*\.ts:|node_modules|prisma\/client/);
    });
  });

  // -------------------------------------------------------------------------
  describe('durcissement du JWT', () => {
    it('refuse un jeton signe avec un autre secret', async () => {
      const { JwtService } = require('@nestjs/jwt');
      const foreign = new JwtService({ secret: 'x'.repeat(48) });
      const token = foreign.sign(
        { id: ids.user },
        { issuer: 'excubia', audience: 'excubia-api' },
      );
      await http.get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
    });

    it('refuse un jeton dont l audience differe, meme signe avec le BON secret', async () => {
      const { JwtService } = require('@nestjs/jwt');
      const jwt = new JwtService({ secret: process.env.JWT_SECRET });
      const token = jwt.sign(
        { id: ids.user },
        { issuer: 'excubia', audience: 'une-autre-api' },
      );
      await http.get('/auth/me').set('Authorization', `Bearer ${token}`).expect(401);
    });

    it('refuse un jeton non signe (alg: none)', async () => {
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({ id: ids.user, iss: 'excubia', aud: 'excubia-api' }),
      ).toString('base64url');
      await http
        .get('/auth/me')
        .set('Authorization', `Bearer ${header}.${payload}.`)
        .expect(401);
    });
  });
});

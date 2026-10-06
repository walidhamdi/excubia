/**
 * Demandes de validation — routage, isolation, fallback, réponse.
 *
 * OPT-IN : DATABASE_URL_TEST doit pointer une base JETABLE.
 */
import { execSync } from 'node:child_process';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { LoginAttemptRegistry } from '../src/auth/login-attempt.registry';
import { ValidationRequestsService } from '../src/validation/validation-requests.service';
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PASSWORD = 'MotDePasse-2026';

d('Demandes de validation (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let service: ValidationRequestsService;

  const ids = {
    companyA: '', companyB: '',
    machineAssigned: '', machineOrphan: '', machineB: '',
    techAssigned: '', techOther: '', adminA: '', techB: '',
  };
  const tok = { techAssigned: '', techOther: '', adminA: '', techB: '' };

  const login = async (email: string) =>
    (await http.post('/auth/login').send({ email, password: PASSWORD }).expect(201)).body
      .accessToken as string;
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  const mkUser = async (email: string, slug: string, companyId: string) => {
    const u = await prisma.user.create({
      data: {
        name: email, email, password: await bcrypt.hash(PASSWORD, 12),
        role: slug === 'client_admin' ? 'CLIENT_ADMIN' : 'TECHNICIAN',
        companyId, roleId: await systemRoleId(prisma, companyId, slug),
      },
    });
    return u.id;
  };
  const mkMachine = async (name: string, companyId: string) =>
    (await prisma.machine.create({
      data: { name, type: 'CUT', brand: 'KOMAX', zone: 'Z1', companyId },
    })).id;

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: URL }, stdio: 'ignore' });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "ValidationTarget","ValidationRequest","MachineTechnician","Machine",' +
        '"RefreshToken","AuthAuditLog","User","AccessRole","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());
    service = app.get(ValidationRequestsService);

    const a = await prisma.company.create({ data: { name: 'A', slug: `a-${Date.now()}` } });
    const b = await prisma.company.create({ data: { name: 'B', slug: `b-${Date.now()}` } });
    ids.companyA = a.id; ids.companyB = b.id;

    ids.techAssigned = await mkUser('assigne@t.local', 'technician', a.id);
    ids.techOther = await mkUser('autre@t.local', 'technician', a.id);
    ids.adminA = await mkUser('admin-a@t.local', 'client_admin', a.id);
    ids.techB = await mkUser('tech-b@t.local', 'technician', b.id);

    ids.machineAssigned = await mkMachine('MA-SK-02', a.id);
    ids.machineOrphan = await mkMachine('MA-ORPHELINE', a.id);
    ids.machineB = await mkMachine('MA-B-01', b.id);

    // UN SEUL technicien assigné : c'est tout l'objet du lot.
    await prisma.machineTechnician.create({
      data: { machineId: ids.machineAssigned, userId: ids.techAssigned },
    });

    tok.techAssigned = await login('assigne@t.local');
    tok.techOther = await login('autre@t.local');
    tok.adminA = await login('admin-a@t.local');
    tok.techB = await login('tech-b@t.local');
  }, 180_000);

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  beforeEach(async () => {
    await app.get(LoginAttemptRegistry).reset();
    await prisma.validationRequest.deleteMany({});
  });

  const openOn = (machineId: string, companyId: string, metric: any = 'CURRENT') =>
    service.open({
      kind: 'FAULT_REAL',
      machineId,
      companyId,
      metric,
      windowStart: new Date(),
      detectedEventType: 'OVERCURRENT',
    });

  // =========================================================================
  describe('ROUTAGE par assignation', () => {
    it('cible UNIQUEMENT le technicien assigné à la machine', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      const targets = await prisma.validationTarget.findMany({ where: { requestId: req.id } });
      expect(targets.map((t) => t.userId)).toEqual([ids.techAssigned]);
      expect(targets[0].reason).toBe('assigned');
      expect(req.escalatedToAdmin).toBe(false);
    });

    it("la demande est dans la file de l'assigné", async () => {
      await openOn(ids.machineAssigned, ids.companyA);
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techAssigned)).expect(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].machine.name).toBe('MA-SK-02');
      // La fenêtre capteurs voyage avec la question : sans elle, la réponse ne
      // dit sur quoi elle porte.
      expect(res.body[0].metric).toBe('CURRENT');
      expect(res.body[0].windowStart).toBeTruthy();
    });

    it("un technicien de la MÊME société mais NON assigné ne la voit pas", async () => {
      await openOn(ids.machineAssigned, ids.companyA);
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techOther)).expect(200);
      expect(res.body).toEqual([]);
    });

    it("un technicien d'une AUTRE société ne la voit pas", async () => {
      await openOn(ids.machineAssigned, ids.companyA);
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techB)).expect(200);
      expect(res.body).toEqual([]);
    });

    it('deux techniciens assignés reçoivent tous les deux', async () => {
      await prisma.machineTechnician.create({
        data: { machineId: ids.machineAssigned, userId: ids.techOther },
      });
      await openOn(ids.machineAssigned, ids.companyA);
      for (const t of [tok.techAssigned, tok.techOther]) {
        const res = await http.get('/validation-requests?assignedToMe&pending').set(auth(t)).expect(200);
        expect(res.body).toHaveLength(1);
      }
      await prisma.machineTechnician.delete({
        where: { machineId_userId: { machineId: ids.machineAssigned, userId: ids.techOther } },
      });
    });

    it("le niveau 1 de la regle d'escalade prime sur l'assignation machine", async () => {
      const req = await service.open({
        kind: 'FAULT_REAL',
        machineId: ids.machineAssigned,
        companyId: ids.companyA,
        metric: 'CURRENT',
        windowStart: new Date(),
        detectedEventType: 'OVERCURRENT',
        targetUserIds: [ids.techOther],
      });
      const targets = await prisma.validationTarget.findMany({ where: { requestId: req.id } });
      expect(targets.map((t) => t.userId)).toEqual([ids.techOther]);
      expect(targets[0].reason).toBe('escalation-l1');
    });
  });

  // =========================================================================
  describe('FALLBACK — machine sans technicien assigné', () => {
    it("la demande est créée quand même et remontée à l'admin", async () => {
      const req = await openOn(ids.machineOrphan, ids.companyA);
      // Elle EXISTE : la supprimer perdrait le fait.
      expect(req.escalatedToAdmin).toBe(true);
      const targets = await prisma.validationTarget.findMany({ where: { requestId: req.id } });
      expect(targets.map((t) => t.userId)).toEqual([ids.adminA]);
      expect(targets[0].reason).toBe('admin-fallback');
    });

    it("l'admin la voit dans sa file, les techniciens non", async () => {
      await openOn(ids.machineOrphan, ids.companyA);
      const admin = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.adminA)).expect(200);
      expect(admin.body).toHaveLength(1);
      expect(admin.body[0].escalatedToAdmin).toBe(true);

      const tech = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techAssigned)).expect(200);
      expect(tech.body).toEqual([]);
    });

    it('le fallback cible par PERMISSION, pas par nom de rôle', async () => {
      // Un rôle personnalisé portant `machine:assign-technician` doit recevoir
      // la remontée, même s'il ne s'appelle pas « Admin usine ».
      const chef = await prisma.accessRole.create({
        data: {
          slug: `chef-${Date.now()}`, name: "Chef d'atelier", companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY',
          permissions: ['machine:read', 'machine:assign-technician', 'validation:read', 'validation:answer'],
        },
      });
      const chefId = await mkUser(`chef-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: chefId }, data: { roleId: chef.id } });

      const req = await openOn(ids.machineOrphan, ids.companyA);
      const targets = await prisma.validationTarget.findMany({ where: { requestId: req.id } });
      expect(targets.map((t) => t.userId).sort()).toEqual([ids.adminA, chefId].sort());

      await prisma.user.delete({ where: { id: chefId } });
      await prisma.accessRole.delete({ where: { id: chef.id } });
    });
  });

  // =========================================================================
  describe('LA FILE EST LA SOURCE DE VÉRITÉ', () => {
    it("la demande est présente à l'ouverture, sans aucun temps réel", async () => {
      // Simule exactement le cas qui compte : la demande a été créée pendant
      // que le téléphone dormait. Aucun socket, aucun push — on ouvre l'app.
      await openOn(ids.machineAssigned, ids.companyA);
      const fresh = await login('assigne@t.local'); // nouvelle session
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(fresh)).expect(200);
      expect(res.body).toHaveLength(1);
    });

    it('une demande expirée quitte la file mais reste en base', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      await prisma.validationRequest.update({
        where: { id: req.id }, data: { expiresAt: new Date(Date.now() - 1000) },
      });
      await service.expireStale();

      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techAssigned)).expect(200);
      expect(res.body).toEqual([]);
      // « Personne n'a répondu » est une information : on la garde.
      const kept = await prisma.validationRequest.findUnique({ where: { id: req.id } });
      expect(kept?.status).toBe('EXPIRED');
    });
  });

  // =========================================================================
  describe('RÉPONSE — le label et son lien avec la fenêtre', () => {
    it('stocke le label, qui a répondu, quand, ET la fenêtre capteurs', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      await service.closeWindow(ids.machineAssigned, 'CURRENT' as any, new Date());

      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techAssigned))
        .send({ answer: 'FALSE_ALARM', comment: 'capteur mal serré' })
        .expect(201);

      const stored = await prisma.validationRequest.findUnique({ where: { id: req.id } });
      expect(stored!.answer).toBe('FALSE_ALARM');
      expect(stored!.answeredByUserId).toBe(ids.techAssigned);
      expect(stored!.answeredAt).not.toBeNull();
      expect(stored!.comment).toBe('capteur mal serré');
      expect(stored!.status).toBe('ANSWERED');
      // LE LIEN — c'est ce qui rend l'étiquette exploitable.
      expect(stored!.machineId).toBe(ids.machineAssigned);
      expect(stored!.metric).toBe('CURRENT');
      expect(stored!.windowStart).not.toBeNull();
      expect(stored!.windowEnd).not.toBeNull();
    });

    it('la demande quitte la file après réponse', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techAssigned)).send({ answer: 'REAL' }).expect(201);
      const res = await http.get('/validation-requests?assignedToMe&pending')
        .set(auth(tok.techAssigned)).expect(200);
      expect(res.body).toEqual([]);
    });

    it('un non-destinataire ne peut PAS répondre — 404, pas 403', async () => {
      // 403 confirmerait que la demande existe.
      const req = await openOn(ids.machineAssigned, ids.companyA);
      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techOther)).send({ answer: 'REAL' }).expect(404);
      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techB)).send({ answer: 'REAL' }).expect(404);
      expect((await prisma.validationRequest.findUnique({ where: { id: req.id } }))!.status).toBe('PENDING');
    });

    it('refuse une réponse hors des choix prévus', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      const res = await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techAssigned)).send({ answer: 'PEUT_ETRE' }).expect(400);
      // Le vocabulaire annonce est desormais celui de l'ETIQUETTE, pas celui
      // de l'ancien `answer` : `PEUT_ETRE` ne se mappe sur aucun label, et le
      // message nomme les trois valeurs acceptables.
      expect(res.body.message).toMatch(/REAL_FAULT \| FALSE_ALARM \| PLANNED_MAINTENANCE/);
    });

    it('accepte `label` directement, et le mobile actuel via `answer` (repli)', async () => {
      const direct = await openOn(ids.machineAssigned, ids.companyA);
      await http.post(`/validation-requests/${direct.id}/answer`)
        .set(auth(tok.techAssigned))
        .send({ label: 'REAL_FAULT', faultType: 'BearingWear' })
        .expect(201);
      const a = await prisma.validationRequest.findUnique({ where: { id: direct.id } });
      expect(a!.label).toBe('REAL_FAULT');
      expect(a!.faultType).toBe('BearingWear');
      // Relais d'affichage conserve le temps que le mobile bascule.
      expect(a!.answer).toBe('REAL');

      // Repli : l'application actuelle n'envoie que `answer`.
      const legacy = await openOn(ids.machineAssigned, ids.companyA, 'VIBRATION');
      await http.post(`/validation-requests/${legacy.id}/answer`)
        .set(auth(tok.techAssigned)).send({ answer: 'FALSE_ALARM' }).expect(201);
      const b = await prisma.validationRequest.findUnique({ where: { id: legacy.id } });
      expect(b!.label).toBe('FALSE_ALARM');
    });

    it("fige l'instantane a la creation", async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      expect(req.detectedEventType).toBe('OVERCURRENT');
      expect(req.policyVersion).toBe('v1');
      expect(req.machineRegime).toBeTruthy();
      expect(req.sensorId).toBeNull();

      // Le declencheur en base refuse toute reecriture d'une colonne figee,
      // meme en contournant le service.
      await expect(
        prisma.validationRequest.update({
          where: { id: req.id },
          data: { detectedEventType: 'FALSIFIE' },
        }),
      ).rejects.toThrow(/immutable/i);
    });

    it("n'ouvre pas deux demandes pour un episode encore ouvert", async () => {
      const first = await openOn(ids.machineAssigned, ids.companyA);
      // Redemarrage simule : le registre en memoire a oublie l'episode et
      // croit rouvrir. L'index partiel doit renvoyer la demande existante.
      const second = await openOn(ids.machineAssigned, ids.companyA);
      expect(second.id).toBe(first.id);
      expect(
        await prisma.validationRequest.count({
          where: { machineId: ids.machineAssigned, metric: 'CURRENT', status: 'PENDING' },
        }),
      ).toBe(1);
    });

    it('refuse une deuxième réponse', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techAssigned)).send({ answer: 'REAL' }).expect(201);
      await http.post(`/validation-requests/${req.id}/answer`)
        .set(auth(tok.techAssigned)).send({ answer: 'FALSE_ALARM' }).expect(403);
    });

    it('la fenêtre se ferme quand la machine repart, la question reste ouverte', async () => {
      const req = await openOn(ids.machineAssigned, ids.companyA);
      expect((await prisma.validationRequest.findUnique({ where: { id: req.id } }))!.windowEnd).toBeNull();

      await service.closeWindow(ids.machineAssigned, 'CURRENT' as any, new Date());
      const after = await prisma.validationRequest.findUnique({ where: { id: req.id } });
      expect(after!.windowEnd).not.toBeNull();
      // La machine est repartie, mais on ignore toujours si la panne était
      // réelle — c'est justement ce qu'on demande.
      expect(after!.status).toBe('PENDING');
    });
  });

  // =========================================================================
  describe('PERMISSIONS', () => {
    it('un compte sans validation:read ne lit pas la file', async () => {
      const muet = await prisma.accessRole.create({
        data: {
          slug: `muet-${Date.now()}`, name: 'Sans validation', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['machine:read'],
        },
      });
      const uid = await mkUser(`muet-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: uid }, data: { roleId: muet.id } });
      const t = await login((await prisma.user.findUnique({ where: { id: uid } }))!.email);

      const res = await http.get('/validation-requests?assignedToMe&pending').set(auth(t)).expect(403);
      expect(res.body.message).toMatch(/validation:read/);
    });

    it('sans jeton : 401', async () => {
      await http.get('/validation-requests?assignedToMe&pending').expect(401);
    });
  });
});

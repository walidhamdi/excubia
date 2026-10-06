/**
 * Tenant isolation, end to end, against a real database.
 *
 * OPT-IN: set DATABASE_URL_TEST to a THROWAWAY Postgres database. The suite
 * migrates it and truncates its tables on every run, so never point it at a
 * database you care about. With the variable unset the whole suite skips.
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
import { SYSTEM_ROLES } from '../src/rbac/permissions.catalog';
import { PrincipalService } from '../src/auth/principal.service';
import { systemRoleId } from './role-fixtures';

/**
 * Depuis RBAC v2, un compte SANS role n'a AUCUNE permission : les guards
 * refusent tout. Les fixtures creaient les comptes directement en base, donc
 * sans `roleId` — elles doivent desormais rattacher chaque compte au role
 * de base DE SA SOCIETE correspondant a son enum. C'est le harnais qui rattrape le produit,
 * pas l'inverse.
 */
const roleIdFor = async (prisma: PrismaClient, legacy: string, companyId: string | null) =>
  systemRoleId(prisma, companyId, SYSTEM_ROLES.find((r) => r.legacyEnum === legacy)!.slug);

const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;

// 12 caracteres : la politique s'applique aux creations passant par l'API.
const PASSWORD = 'MotDePasse-2026';

describeWithDb('Isolation multi-tenant (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;

  // Populated by seedFixtures()
  const ids = {
    companyA: '',
    companyB: '',
    zoneA: '',
    zoneB: '',
    machineA: '',
    machineA2: '',
    machineB: '',
    techA: '',
  };
  const tokens = { superAdmin: '', adminA: '', adminB: '', techA: '' };

  const login = async (email: string) => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email, password: PASSWORD })
      .expect(201);
    return res.body.token as string;
  };

  beforeAll(async () => {
    // Must be set before AppModule is loaded: ConfigModule and PrismaClient
    // both read DATABASE_URL at import time.
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
      stdio: 'ignore',
    });

    prisma = new PrismaClient({
      datasources: { db: { url: TEST_DATABASE_URL } },
    });
    await truncateAll();

    const { AppModule } = require('../src/app.module');
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    // L'application est demarree AVANT les fixtures : c'est `onModuleInit` de
    // RolesService qui seede les roles systeme depuis le catalogue, et les
    // comptes doivent pouvoir s'y rattacher. Dans l'autre ordre, ils naissaient
    // sans role — donc sans aucune permission, et tout repondait 403.
    await app.init();
    http = request(app.getHttpServer());

    await seedFixtures();

    tokens.superAdmin = await login('super@test.local');
    tokens.adminA = await login('admin-a@test.local');
    tokens.adminB = await login('admin-b@test.local');
    tokens.techA = await login('tech-a@test.local');
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
  });

  /**
   * Vidage, SEPARE du peuplement — et l'ordre compte.
   *
   * `TRUNCATE … "Company" CASCADE` emporte aussi `AccessRole` (les roles d'une
   * societe la referencent), donc les roles systeme. Il doit donc s'executer
   * AVANT `app.init()`, qui les resseme depuis le catalogue. Fait apres, il
   * laissait une base sans aucun role : les comptes naissaient sans
   * permissions et tout repondait 403.
   */
  async function truncateAll() {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE "MachineTechnician", "JetsonHeartbeat", "Jetson",
        "EscalationNotification", "ReinforcementRequest", "RepairOrder", "Event",
        "PlannedStop", "Machine", "Zone", "User", "Company" RESTART IDENTITY CASCADE;
    `);
  }

  async function seedFixtures() {
    const password = await bcrypt.hash(PASSWORD, 10);

    const companyA = await prisma.company.create({
      data: { name: 'Usine A', slug: 'usine-a' },
    });
    const companyB = await prisma.company.create({
      data: { name: 'Usine B', slug: 'usine-b' },
    });
    ids.companyA = companyA.id;
    ids.companyB = companyB.id;

    await prisma.user.create({
      data: {
        name: 'Super',
        email: 'super@test.local',
        password,
        role: 'SUPER_ADMIN',
        roleId: await roleIdFor(prisma, 'SUPER_ADMIN', null),
        companyId: null,
      },
    });
    await prisma.user.create({
      data: {
        name: 'Admin A',
        email: 'admin-a@test.local',
        password,
        role: 'CLIENT_ADMIN',
        roleId: await roleIdFor(prisma, 'CLIENT_ADMIN', companyA.id),
        companyId: companyA.id,
      },
    });
    await prisma.user.create({
      data: {
        name: 'Admin B',
        email: 'admin-b@test.local',
        password,
        role: 'CLIENT_ADMIN',
        roleId: await roleIdFor(prisma, 'CLIENT_ADMIN', companyB.id),
        companyId: companyB.id,
      },
    });
    const techA = await prisma.user.create({
      data: {
        name: 'Tech A',
        email: 'tech-a@test.local',
        password,
        role: 'TECHNICIAN',
        roleId: await roleIdFor(prisma, 'TECHNICIAN', companyA.id),
        companyId: companyA.id,
      },
    });
    ids.techA = techA.id;

    const zoneA = await prisma.zone.create({
      data: { name: 'Atelier A', companyId: companyA.id },
    });
    const zoneB = await prisma.zone.create({
      data: { name: 'Atelier B', companyId: companyB.id },
    });
    ids.zoneA = zoneA.id;
    ids.zoneB = zoneB.id;

    const machineA = await prisma.machine.create({
      data: {
        name: 'A-01',
        type: 'presse',
        brand: 'bosch',
        zone: 'Atelier A',
        companyId: companyA.id,
        zoneId: zoneA.id,
      },
    });
    const machineA2 = await prisma.machine.create({
      data: {
        name: 'A-02',
        type: 'presse',
        brand: 'bosch',
        zone: 'Atelier A',
        companyId: companyA.id,
        zoneId: zoneA.id,
      },
    });
    const machineB = await prisma.machine.create({
      data: {
        name: 'B-01',
        type: 'presse',
        brand: 'bosch',
        zone: 'Atelier B',
        companyId: companyB.id,
        zoneId: zoneB.id,
      },
    });
    ids.machineA = machineA.id;
    ids.machineA2 = machineA2.id;
    ids.machineB = machineB.id;

    // Only A-01 is assigned to the technician; A-02 is the control.
    await prisma.machineTechnician.create({
      data: { machineId: machineA.id, userId: techA.id },
    });
  }

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  // ---------------------------------------------------------------------------
  // (a) un CLIENT_ADMIN de A ne peut pas atteindre les donnees de B
  // ---------------------------------------------------------------------------
  describe('(a) CLIENT_ADMIN de la societe A face aux donnees de la societe B', () => {
    it('ne voit que les machines de sa societe', async () => {
      const res = await http
        .get('/machines')
        .set(auth(tokens.adminA))
        .expect(200);
      expect(res.body.map((m: any) => m.name).sort()).toEqual(['A-01', 'A-02']);
    });

    it('ne voit que les zones de sa societe', async () => {
      const res = await http.get('/zones').set(auth(tokens.adminA)).expect(200);
      expect(res.body.map((z: any) => z.name)).toEqual(['Atelier A']);
    });

    it('recoit 404 sur la machine de B avec son ID EXACT', async () => {
      await request(app.getHttpServer())
        .get(`/machines/${ids.machineB}`)
        .set(auth(tokens.adminA))
        .expect(404);
    });

    it('recoit 404 sur la zone de B avec son ID EXACT', async () => {
      await request(app.getHttpServer())
        .get(`/zones/${ids.zoneB}`)
        .set(auth(tokens.adminA))
        .expect(404);
    });

    it('ne peut ni modifier ni supprimer la machine de B, qui reste intacte', async () => {
      await request(app.getHttpServer())
        .put(`/machines/${ids.machineB}`)
        .set(auth(tokens.adminA))
        .send({ name: 'PWNED' })
        .expect(404);
      await request(app.getHttpServer())
        .delete(`/machines/${ids.machineB}`)
        .set(auth(tokens.adminA))
        .expect(404);

      const machineB = await prisma.machine.findUnique({
        where: { id: ids.machineB },
      });
      expect(machineB?.name).toBe('B-01');
    });

    it('ne peut pas rattacher sa machine a une zone de B', async () => {
      await request(app.getHttpServer())
        .put(`/machines/${ids.machineA}/zone`)
        .set(auth(tokens.adminA))
        .send({ zoneId: ids.zoneB })
        .expect(400);

      const machineA = await prisma.machine.findUnique({
        where: { id: ids.machineA },
      });
      expect(machineA?.zoneId).toBe(ids.zoneA);
    });

    it('ne voit pas les utilisateurs de B', async () => {
      const res = await http.get('/users').set(auth(tokens.adminA)).expect(200);
      const emails = res.body.map((u: any) => u.email);
      expect(emails).toContain('admin-a@test.local');
      expect(emails).not.toContain('admin-b@test.local');
      expect(emails).not.toContain('super@test.local');
    });

    it("B voit bien ses propres donnees — l'isolation coupe des deux cotes", async () => {
      const res = await http
        .get('/machines')
        .set(auth(tokens.adminB))
        .expect(200);
      expect(res.body.map((m: any) => m.name)).toEqual(['B-01']);
    });
  });

  // ---------------------------------------------------------------------------
  // (b) seul un SUPER_ADMIN cree une societe
  // ---------------------------------------------------------------------------
  describe('(b) creation de societe', () => {
    it('refuse POST /companies a un CLIENT_ADMIN', async () => {
      await request(app.getHttpServer())
        .post('/companies')
        .set(auth(tokens.adminA))
        .send({
          name: 'Pirate',
          admin: { name: 'p', email: 'p@test.local', password: PASSWORD },
        })
        .expect(403);
      expect(await prisma.company.count()).toBe(2);
    });

    it('refuse POST /companies a un TECHNICIAN', async () => {
      await request(app.getHttpServer())
        .post('/companies')
        .set(auth(tokens.techA))
        .send({
          name: 'Pirate',
          admin: { name: 'p', email: 'p@test.local', password: PASSWORD },
        })
        .expect(403);
    });

    it('refuse POST /companies sans token', async () => {
      await request(app.getHttpServer())
        .post('/companies')
        .send({
          name: 'Pirate',
          admin: { name: 'p', email: 'p@test.local', password: PASSWORD },
        })
        .expect(401);
    });

    it('autorise le SUPER_ADMIN et cree la societe avec son premier CLIENT_ADMIN', async () => {
      const res = await request(app.getHttpServer())
        .post('/companies')
        .set(auth(tokens.superAdmin))
        .send({
          name: 'Usine C',
          admin: {
            name: 'Admin C',
            email: 'admin-c@test.local',
            password: PASSWORD,
          },
        })
        .expect(201);

      expect(res.body.company.slug).toBe('usine-c');
      expect(res.body.admin.role).toBe('CLIENT_ADMIN');
      expect(res.body.admin.companyId).toBe(res.body.company.id);

      // Le compte cree est immediatement utilisable et scope sur sa societe.
      const tokenC = await login('admin-c@test.local');
      const machines = await request(app.getHttpServer())
        .get('/machines')
        .set(auth(tokenC))
        .expect(200);
      expect(machines.body).toEqual([]);
    });

    it('interdit a un CLIENT_ADMIN de creer un autre CLIENT_ADMIN', async () => {
      await request(app.getHttpServer())
        .post('/users')
        .set(auth(tokens.adminA))
        .send({
          name: 'x',
          email: 'x@test.local',
          password: PASSWORD,
          role: 'CLIENT_ADMIN',
        })
        .expect(403);
    });

    it("interdit la creation d'un SUPER_ADMIN via l'API, meme au SUPER_ADMIN", async () => {
      await request(app.getHttpServer())
        .post('/users')
        .set(auth(tokens.superAdmin))
        .send({
          name: 'x',
          email: 'x@test.local',
          password: PASSWORD,
          role: 'SUPER_ADMIN',
          companyId: ids.companyA,
        })
        .expect(403);
    });
  });

  // ---------------------------------------------------------------------------
  // (c) un TECHNICIAN ne voit que les machines qui lui sont assignees
  // ---------------------------------------------------------------------------
  describe('(c) visibilite du TECHNICIAN', () => {
    it('ne liste que ses machines assignees, pas toute sa societe', async () => {
      const res = await http
        .get('/machines')
        .set(auth(tokens.techA))
        .expect(200);
      expect(res.body.map((m: any) => m.name)).toEqual(['A-01']);
    });

    it('recoit 404 sur une machine de sa societe qui ne lui est pas assignee', async () => {
      await request(app.getHttpServer())
        .get(`/machines/${ids.machineA2}`)
        .set(auth(tokens.techA))
        .expect(404);
    });

    it('lit la machine qui lui est assignee', async () => {
      const res = await request(app.getHttpServer())
        .get(`/machines/${ids.machineA}`)
        .set(auth(tokens.techA))
        .expect(200);
      expect(res.body.name).toBe('A-01');
    });

    it('recoit 404 sur la machine de B', async () => {
      await request(app.getHttpServer())
        .get(`/machines/${ids.machineB}`)
        .set(auth(tokens.techA))
        .expect(404);
    });

    it('ne peut pas creer de machine', async () => {
      await request(app.getHttpServer())
        .post('/machines')
        .set(auth(tokens.techA))
        .send({ name: 'x', type: 't', brand: 'b', zone: 'Z' })
        .expect(403);
    });

    it("voit une nouvelle machine des qu'elle lui est assignee", async () => {
      await request(app.getHttpServer())
        .post(`/machines/${ids.machineA2}/technicians/${ids.techA}`)
        .set(auth(tokens.adminA))
        .expect(201);

      const res = await http
        .get('/machines')
        .set(auth(tokens.techA))
        .expect(200);
      expect(res.body.map((m: any) => m.name).sort()).toEqual(['A-01', 'A-02']);

      await request(app.getHttpServer())
        .delete(`/machines/${ids.machineA2}/technicians/${ids.techA}`)
        .set(auth(tokens.adminA))
        .expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  // Fail-closed : plus aucune route ouverte par defaut
  // ---------------------------------------------------------------------------
  describe('fail-closed', () => {
    it('refuse les routes protegees sans token', async () => {
      for (const path of [
        '/machines',
        '/users',
        '/zones',
        '/events',
        '/repair-orders',
        '/analytics/kpis',
      ]) {
        await request(app.getHttpServer()).get(path).expect(401);
      }
    });

    it('laisse passer le health check', async () => {
      await request(app.getHttpServer()).get('/').expect(200);
    });

    it('rejette un token invalide et un compte desactive', async () => {
      await request(app.getHttpServer())
        .get('/machines')
        .set(auth('pas-un-token'))
        .expect(401);

      const deactivated = await prisma.user.update({
        where: { email: 'tech-a@test.local' },
        data: { isActive: false },
      });
      // Ecriture HORS API : c'est au test d'invalider, comme le fait
      // UsersService.update.
      await app.get(PrincipalService).invalidateUser(deactivated.id);
      // Le principal est recharge a chaque requete : la desactivation
      // prend effet immediatement, sans attendre l'expiration du token.
      await request(app.getHttpServer())
        .get('/machines')
        .set(auth(tokens.techA))
        .expect(401);
      const reactivated = await prisma.user.update({
        where: { email: 'tech-a@test.local' },
        data: { isActive: true },
      });
      await app.get(PrincipalService).invalidateUser(reactivated.id);
    });

    it('desactiver une SOCIETE coupe tous ses comptes, et aucun autre', async () => {
      const put = (isActive: boolean) =>
        request(app.getHttpServer())
          .put(`/companies/${ids.companyA}`)
          .set(auth(tokens.superAdmin))
          .send({ isActive })
          .expect(200);

      await put(false);
      try {
        // Jetons emis AVANT : refuses a la requete suivante, par l'API.
        await request(app.getHttpServer()).get('/machines').set(auth(tokens.adminA)).expect(401);
        await request(app.getHttpServer()).get('/machines').set(auth(tokens.techA)).expect(401);
        // Et plus de nouvelle session non plus.
        await request(app.getHttpServer())
          .post('/auth/login')
          .send({ email: 'admin-a@test.local', password: PASSWORD })
          .expect(401);
        // L'autre societe n'est pas touchee.
        await request(app.getHttpServer()).get('/machines').set(auth(tokens.adminB)).expect(200);
      } finally {
        await put(true);
      }
      await request(app.getHttpServer()).get('/machines').set(auth(tokens.adminA)).expect(200);
    });
  });

  // ---------------------------------------------------------------------------
  // Flotte Jetson : allocation, affectation, deplacement
  // ---------------------------------------------------------------------------
  describe('flotte Jetson', () => {
    const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

    /** Cree un boitier alloue a une societe, sans machine. */
    const givenJetsonIn = async (companyId: string, label: string) => {
      const jetson = await prisma.jetson.create({ data: { label, companyId } });
      return jetson;
    };

    it('un CLIENT_ADMIN ne voit que les boitiers de sa societe', async () => {
      await givenJetsonIn(ids.companyA, 'Boitier A');
      await givenJetsonIn(ids.companyB, 'Boitier B');
      // Le pool plateforme ne le regarde pas non plus.
      await prisma.jetson.create({ data: { label: 'Boitier libre' } });

      const res = await request(app.getHttpServer())
        .get('/jetsons')
        .set(auth(tokens.adminA))
        .expect(200);

      const labels = res.body.map((j: any) => j.label);
      expect(labels).toContain('Boitier A');
      expect(labels).not.toContain('Boitier B');
      expect(labels).not.toContain('Boitier libre');
    });

    it("le statut est derive : UNALLOCATED -> AVAILABLE -> BOUND", async () => {
      const jetson = await prisma.jetson.create({ data: { label: 'Cycle' } });

      const unallocated = await request(app.getHttpServer())
        .get(`/jetsons/${jetson.id}`)
        .set(auth(tokens.superAdmin))
        .expect(200);
      expect(unallocated.body.status).toBe('UNALLOCATED');

      const allocated = await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/allocate`)
        .set(auth(tokens.superAdmin))
        .send({ companyId: ids.companyA })
        .expect(201);
      expect(allocated.body.status).toBe('AVAILABLE');

      const boundRes = await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA })
        .expect(201);
      expect(boundRes.body.status).toBe('BOUND');
      expect(boundRes.body.machine.name).toBe('A-01');
    });

    it('unbind : le boitier redevient AVAILABLE, machine et historique intacts', async () => {
      const jetson = await givenJetsonIn(ids.companyA, 'Detachable');
      await prisma.jetson.update({ where: { id: jetson.id }, data: { machineId: ids.machineA2 } });

      // Un evenement pour prouver que l'historique survit au detachement.
      await prisma.event.create({
        data: { machineId: ids.machineA2, sensorType: 'CURRENT', data: {}, state: 'NORMAL' },
      });
      const eventsBefore = await prisma.event.count({ where: { machineId: ids.machineA2 } });

      const res = await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/unbind`)
        .set(auth(tokens.adminA))
        .expect(201);

      expect(res.body.status).toBe('AVAILABLE');
      expect(res.body.machine).toBeNull();

      const machine = await prisma.machine.findUnique({ where: { id: ids.machineA2 } });
      expect(machine?.name).toBe('A-02');
      expect(await prisma.event.count({ where: { machineId: ids.machineA2 } })).toBe(eventsBefore);
    });

    it('rebind vers une autre machine de la MEME societe', async () => {
      const jetson = await givenJetsonIn(ids.companyA, 'Mobile');
      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA })
        .expect(201);

      await request(app.getHttpServer()).post(`/jetsons/${jetson.id}/unbind`).set(auth(tokens.adminA)).expect(201);

      const res = await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA2 })
        .expect(201);
      expect(res.body.machine.name).toBe('A-02');
    });

    it("refuse le bind vers une machine d'une AUTRE societe", async () => {
      const jetson = await givenJetsonIn(ids.companyA, 'Curieux');
      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineB })
        .expect(400);

      // Vaut aussi pour le SUPER_ADMIN : c'est une regle d'integrite, pas de droits.
      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.superAdmin))
        .send({ machineId: ids.machineB })
        .expect(400);
    });

    it("refuse le bind vers une machine deja surveillee", async () => {
      const first = await givenJetsonIn(ids.companyA, 'Premier');
      const second = await givenJetsonIn(ids.companyA, 'Second');
      await request(app.getHttpServer())
        .post(`/jetsons/${first.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA })
        .expect(201);

      await request(app.getHttpServer())
        .post(`/jetsons/${second.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA })
        .expect(409);
    });

    it("l'allocation usine -> usine est reservee au SUPER_ADMIN", async () => {
      const jetson = await givenJetsonIn(ids.companyA, 'Transferable');

      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/allocate`)
        .set(auth(tokens.adminA))
        .send({ companyId: ids.companyB })
        .expect(403);

      const res = await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/allocate`)
        .set(auth(tokens.superAdmin))
        .send({ companyId: ids.companyB })
        .expect(201);
      expect(res.body.company.id).toBe(ids.companyB);
    });

    it("refuse de transferer un boitier encore lie a une machine", async () => {
      const jetson = await givenJetsonIn(ids.companyA, 'Occupe');
      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/bind`)
        .set(auth(tokens.adminA))
        .send({ machineId: ids.machineA })
        .expect(201);

      // Le transferer sans detacher laisserait une machine surveillee par un
      // appareil appartenant a une autre societe.
      await request(app.getHttpServer())
        .post(`/jetsons/${jetson.id}/allocate`)
        .set(auth(tokens.superAdmin))
        .send({ companyId: ids.companyB })
        .expect(409);
    });

    it("un CLIENT_ADMIN ne peut pas declarer de boitier", async () => {
      await request(app.getHttpServer())
        .post('/jetsons')
        .set(auth(tokens.adminA))
        .send({ label: 'pirate' })
        .expect(403);
    });

    afterEach(async () => {
      await prisma.jetson.deleteMany({});
    });
  });

  // ---------------------------------------------------------------------------
  // Enrolement machine par matricule
  // ---------------------------------------------------------------------------
  // ---------------------------------------------------------------------------
  // Enrolement : le boitier rejoint la FLOTTE, pas une machine
  // ---------------------------------------------------------------------------
  describe('enrolement boitier', () => {
    const SECRET = process.env.DEVICE_ENROLLMENT_SECRET;

    it('refuse sans secret, ou avec un secret invalide', async () => {
      const payload = { name: 'X', jetsonIp: '10.0.0.1', sensors: [] };
      await request(app.getHttpServer()).post('/jetsons/enroll').send(payload).expect(401);
      await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', 'invalide')
        .send(payload)
        .expect(401);
    });

    it('fait rejoindre la flotte sans creer aucune machine', async () => {
      const machinesBefore = await prisma.machine.count();

      const res = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ name: 'JETSON-NEUF', jetsonIp: '192.168.1.60', sensors: ['current'] })
        .expect(201);

      // Le serveur mint le matricule : c'est CETTE chaine qu'on flashe.
      expect(res.body.matricule).toBeTruthy();
      // Il n'appartient encore a personne : il est seulement DETECTE, avec un
      // code d'appairage a reclamer — rien n'est ecrit en flotte.
      expect(res.body.status).toBe('DETECTED');
      expect(res.body.pairingCode).toBeTruthy();
      expect(res.body.machineId).toBeNull();
      expect(await prisma.jetson.count({ where: { matricule: res.body.matricule } })).toBe(0);
      // Et surtout : aucune machine n'a ete fabriquee au passage.
      expect(await prisma.machine.count()).toBe(machinesBefore);
    });

    it('deux boitiers derriere la MEME IP restent distincts', async () => {
      // Le cas que l'ancien upsert-par-IP fusionnait en une seule ligne.
      const first = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ name: 'NAT-1', jetsonIp: '192.168.1.30' })
        .expect(201);
      const second = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ name: 'NAT-2', jetsonIp: '192.168.1.30' })
        .expect(201);

      expect(first.body.matricule).not.toBe(second.body.matricule);
    });

    it('un boitier qui redemarre ne perd ni son usine ni sa machine', async () => {
      const jetson = await prisma.jetson.create({
        data: { label: 'Stable', companyId: ids.companyA, machineId: ids.machineA },
      });

      const res = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ matricule: jetson.matricule, jetsonIp: '192.168.1.99' })
        .expect(201);

      expect(res.body.status).toBe('BOUND');
      expect(res.body.machine.id).toBe(ids.machineA);
      expect(res.body.lastKnownIp).toBe('192.168.1.99');
    });

    it("un matricule inconnu de la flotte reste detecte, sans ligne en base", async () => {
      const res = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ matricule: 'matricule-invente', jetsonIp: '10.0.0.9' })
        .expect(201);
      expect(res.body.status).toBe('DETECTED');
      expect(await prisma.jetson.count({ where: { matricule: 'matricule-invente' } })).toBe(0);
    });

    // ---- Liaison par l'admin d'usine, sans SUPER_ADMIN -------------------

    const tokenOf = async (companyId: string) =>
      (await prisma.company.findUniqueOrThrow({ where: { id: companyId } })).enrollmentToken;

    it("jeton de societe : le boitier rejoint SA societe, visible de son admin seul", async () => {
      const res = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .set('x-company-token', await tokenOf(ids.companyA))
        .send({ name: 'AUTO-A', jetsonIp: '10.0.0.21' })
        .expect(201);
      expect(res.body.status).toBe('AVAILABLE');
      expect(res.body.companyId).toBe(ids.companyA);

      const availableA = await request(app.getHttpServer())
        .get('/jetsons/available')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .expect(200);
      expect(availableA.body.map((j: any) => j.label)).toContain('AUTO-A');

      const availableB = await request(app.getHttpServer())
        .get('/jetsons/available')
        .set('Authorization', `Bearer ${tokens.adminB}`)
        .expect(200);
      expect(availableB.body.map((j: any) => j.label)).not.toContain('AUTO-A');
    });

    it('jeton de societe inconnu : 401', async () => {
      await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .set('x-company-token', 'pas-un-jeton')
        .send({ name: 'X' })
        .expect(401);
    });

    it("le jeton n'est remis qu'a l'admin de la societe", async () => {
      const res = await request(app.getHttpServer())
        .get('/jetsons/enrollment-token')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .expect(200);
      expect(res.body.enrollmentToken).toBe(await tokenOf(ids.companyA));

      await request(app.getHttpServer())
        .get(`/jetsons/enrollment-token?companyId=${ids.companyB}`)
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .expect(403);
      await request(app.getHttpServer())
        .get('/jetsons/enrollment-token')
        .set('Authorization', `Bearer ${tokens.techA}`)
        .expect(403);
    });

    it("code d'appairage : l'admin d'usine reclame et lie en un geste", async () => {
      const enrolled = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ name: 'CODE-A', jetsonIp: '10.0.0.22' })
        .expect(201);
      expect(enrolled.body.status).toBe('DETECTED');
      const code: string = enrolled.body.pairingCode;
      expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

      // L'admin B ne peut pas l'envoyer sur une machine de A.
      await request(app.getHttpServer())
        .post('/jetsons/claim')
        .set('Authorization', `Bearer ${tokens.adminB}`)
        .send({ code, machineId: ids.machineA })
        .expect(400);

      const claimed = await request(app.getHttpServer())
        .post('/jetsons/claim')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ code: code.toLowerCase(), machineId: ids.machineA })
        .expect(201);
      expect(claimed.body.status).toBe('BOUND');
      expect(claimed.body.companyId).toBe(ids.companyA);
      expect(claimed.body.machine.id).toBe(ids.machineA);

      // Consomme : il n'est plus reclamable, ni liste parmi les detectes.
      await request(app.getHttpServer())
        .post('/jetsons/claim')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ code, machineId: ids.machineA2 })
        .expect(404);
    });

    it("code d'appairage : machine deja surveillee refusee, l'appareil reste detecte", async () => {
      await prisma.jetson.create({ data: { label: 'Occupant', companyId: ids.companyA, machineId: ids.machineA } });
      const enrolled = await request(app.getHttpServer())
        .post('/jetsons/enroll')
        .set('x-enrollment-secret', SECRET!)
        .send({ name: 'CODE-B' })
        .expect(201);

      await request(app.getHttpServer())
        .post('/jetsons/claim')
        .set('Authorization', `Bearer ${tokens.adminA}`)
        .send({ code: enrolled.body.pairingCode, machineId: ids.machineA })
        .expect(409);
      expect(await prisma.jetson.count({ where: { matricule: enrolled.body.matricule } })).toBe(0);
    });

    afterEach(async () => {
      await prisma.jetson.deleteMany({});
    });
  });
});

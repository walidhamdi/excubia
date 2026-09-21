/**
 * Tranches 1, 2 et 8 — règles par machine, livraison réelle, historique.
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
import { EscalationService } from '../src/escalation/escalation.service';
import { EscalationDeliveryService } from '../src/escalation/escalation-delivery.service';
import { PushService } from '../src/validation/push.service';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PWD = 'MotDePasse-2026';

d('Escalade — tranches 1, 2, 8 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;
  let escalation: EscalationService;
  let pushSpy: jest.SpyInstance;

  const ids = { co: '', machine: '', autreMachine: '', tech: '', admin: '' };
  const tok = { admin: '', tech: '' };
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: URL }, stdio: 'ignore' });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "EscalationNotification","EscalationLevelUser","EscalationLevel","EscalationRule",' +
        '"ValidationTarget","ValidationRequest","RepairOrder","Event","MachineTechnician","Machine",' +
        '"KnowledgeBase","RefreshToken","AuthAuditLog","User","AccessRole","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());
    escalation = app.get(EscalationService);
    // Le push n'a pas d'appareil enregistre : on observe l'INTENTION d'envoi,
    // qui est ce que cette tranche ajoute.
    pushSpy = jest.spyOn(app.get(PushService), 'send');

    const co = await prisma.company.create({ data: { name: 'Usine', slug: `u-${Date.now()}` } });
    ids.co = co.id;
    const roleId = async (slug: string) =>
      (await prisma.accessRole.findUnique({ where: { slug } }))!.id;
    const mkUser = async (email: string, slug: string, legacy: any) =>
      (await prisma.user.create({
        data: {
          name: email, email, password: await bcrypt.hash(PWD, 12),
          role: legacy, companyId: co.id, roleId: await roleId(slug),
        },
      })).id;
    ids.admin = await mkUser('admin@t.local', 'client_admin', 'CLIENT_ADMIN');
    ids.tech = await mkUser('tech@t.local', 'technician', 'TECHNICIAN');

    const mk = async (name: string, zone: string) =>
      (await prisma.machine.create({
        data: { name, type: 'CUT', brand: 'KOMAX', zone, companyId: co.id },
      })).id;
    ids.machine = await mk('MA-01', 'Zone R');
    ids.autreMachine = await mk('MA-02', 'Zone R');

    const login = async (e: string) =>
      (await http.post('/auth/login').send({ email: e, password: PWD }).expect(201)).body.accessToken;
    tok.admin = await login('admin@t.local');
    tok.tech = await login('tech@t.local');
  }, 180_000);

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  beforeEach(async () => {
    app.get(LoginAttemptRegistry).reset();
    pushSpy.mockClear();
    await prisma.escalationNotification.deleteMany({});
  });

  /**
   * Suppression en CASCADE MANUELLE.
   *
   * `EscalationLevel.ruleId` est en RESTRICT : supprimer une regle qui porte
   * des niveaux echoue. Ce n'est pas un defaut — c'est ce qui empeche
   * d'effacer une echelle d'escalade par megarde — mais un harnais de test
   * doit en tenir compte, sinon l'echec du nettoyage contamine les tests
   * suivants (ce qui s'est produit ici).
   */
  const wipeRules = async () => {
    await prisma.escalationLevelUser.deleteMany({});
    await prisma.escalationLevel.deleteMany({});
    await prisma.escalationRule.deleteMany({});
  };

  const mkRule = (name: string, data: Record<string, unknown>) =>
    prisma.escalationRule.create({
      data: {
        name, companyId: ids.co, isActive: true, ...data,
        levels: {
          create: [{
            name: 'N1', level: 1, delayMinutes: 0, channels: ['push'],
            users: { create: [{ userId: ids.tech }] },
          }],
        },
      },
      include: { levels: true },
    });

  const mkOrder = (machineId: string) =>
    prisma.repairOrder.create({
      data: { machineId, priority: 'CRITICAL', description: 'Surconsommation', status: 'OPEN' },
    });

  // =========================================================================
  describe('TRANCHE 1 — règles attachées à une machine', () => {
    afterEach(wipeRules);

    it('une règle qui NOMME la machine gagne sur une règle de zone', async () => {
      // Une règle qui nomme la machine ne peut pas être un hasard : elle a été
      // écrite pour elle. Elle passe donc avant toute approximation.
      await mkRule('Par zone', { zone: 'Zone R' });
      const parMachine = await mkRule('Pour MA-01', { machineId: ids.machine });

      const r = await escalation.findMatchingRule({ machineId: ids.machine, priority: 'CRITICAL' });
      expect(r!.id).toBe(parMachine.id);
    });

    it('les règles SANS machineId gardent leur comportement d avant', async () => {
      // La garantie de non-régression : la chaîne zone/marque/type est
      // inchangée pour les règles historiques.
      const zone = await mkRule('Par zone', { zone: 'Zone R' });
      const r = await escalation.findMatchingRule({ machineId: ids.machine, priority: 'CRITICAL' });
      expect(r!.id).toBe(zone.id);
    });

    it('une règle machine ne fuit PAS vers une autre machine', async () => {
      await mkRule('Pour MA-01', { machineId: ids.machine });
      // MA-02 est dans la même zone, même marque, même type — seule
      // l'appartenance à la machine les distingue.
      const r = await escalation.findMatchingRule({ machineId: ids.autreMachine, priority: 'CRITICAL' });
      expect(r).toBeNull();
    });

    it('une règle machine ne capture pas les étapes par critères', async () => {
      // Sans `machineId: null` sur les étapes suivantes, une règle machine
      // serait retrouvée par la recherche « zone » d'une AUTRE machine.
      await prisma.escalationRule.create({
        data: { name: 'Machine + zone', companyId: ids.co, machineId: ids.machine, zone: 'Zone R' },
      });
      const r = await escalation.findMatchingRule({ machineId: ids.autreMachine, priority: 'CRITICAL' });
      expect(r).toBeNull();
    });

    it('la règle machine reste bornée à sa société', async () => {
      const autre = await prisma.company.create({ data: { name: 'B', slug: `b-${Date.now()}` } });
      const mB = await prisma.machine.create({
        data: { name: 'MB', type: 'CUT', brand: 'KOMAX', zone: 'Zone R', companyId: autre.id },
      });
      await mkRule('Pour MA-01', { machineId: ids.machine });
      const r = await escalation.findMatchingRule({ machineId: mB.id, priority: 'CRITICAL' });
      expect(r).toBeNull();
      await prisma.machine.delete({ where: { id: mB.id } });
      await prisma.company.delete({ where: { id: autre.id } });
    });
  });

  // =========================================================================
  describe('TRANCHE 2 — la notification part vraiment', () => {
    afterEach(async () => {
      await prisma.escalationNotification.deleteMany({});
      await prisma.repairOrder.deleteMany({});
      await wipeRules();
    });

    it('déclencher une escalade LIVRE aux destinataires du niveau', async () => {
      // Avant cette tranche : la ligne s'écrivait en base et le code portait
      // `// TODO: Envoyer la vraie notification`. Personne n'était prévenu.
      await mkRule('Pour MA-01', { machineId: ids.machine });
      const order = await mkOrder(ids.machine);

      await escalation.triggerEscalation(order.id, 1);

      expect(pushSpy).toHaveBeenCalledTimes(1);
      const [recipients, message] = pushSpy.mock.calls[0];
      expect(recipients).toEqual([ids.tech]);
      expect(message.title).toContain('Niveau 1');
      expect(message.title).toContain('MA-01');
      expect(message.data.repairOrderId).toBe(order.id);
    });

    it('la trace en base est conservée — elle n est pas remplacée', async () => {
      await mkRule('Pour MA-01', { machineId: ids.machine });
      const order = await mkOrder(ids.machine);
      await escalation.triggerEscalation(order.id, 1);
      const notifs = await prisma.escalationNotification.findMany({ where: { ticketId: order.id } });
      expect(notifs).toHaveLength(1);
      expect(notifs[0].responded).toBe(false);
    });

    it('un destinataire présent sur deux canaux n est notifié QU UNE fois', async () => {
      // Le cron crée une ligne par (personne x canal). Deux notifications
      // identiques n'avertissent pas deux fois mieux — elles apprennent à
      // ignorer.
      const rule = await prisma.escalationRule.create({
        data: {
          name: 'Deux canaux', companyId: ids.co, machineId: ids.machine,
          levels: {
            create: [{
              name: 'N1', level: 1, delayMinutes: 0, channels: ['push', 'sms'],
              users: { create: [{ userId: ids.tech }] },
            }],
          },
        },
      });
      const order = await mkOrder(ids.machine);
      await escalation.triggerEscalation(order.id, 1);
      expect(pushSpy.mock.calls[0][0]).toEqual([ids.tech]); // dédupliqué
      // …mais les DEUX traces existent, une par canal.
      expect(await prisma.escalationNotification.count({ where: { ticketId: order.id } })).toBe(2);
      void rule;
    });

    it('un niveau SANS destinataire est signalé, pas tu', async () => {
      await prisma.escalationRule.create({
        data: {
          name: 'Vide', companyId: ids.co, machineId: ids.machine,
          levels: { create: [{ name: 'N1', level: 1, delayMinutes: 0, channels: ['push'] }] },
        },
      });
      const order = await mkOrder(ids.machine);
      await escalation.triggerEscalation(order.id, 1);
      // Aucun envoi — c'est un défaut de configuration, et le service le
      // journalise en WARN plutôt que de laisser croire à une escalade partie.
      expect(pushSpy).not.toHaveBeenCalled();
    });

    it('prendre en charge ferme les notifications ouvertes', async () => {
      // `responded` / `respondedAt` existaient depuis l'origine et n'étaient
      // écrites NULLE PART. Elles disent enfin quelque chose.
      await mkRule('Pour MA-01', { machineId: ids.machine });
      const order = await mkOrder(ids.machine);
      await escalation.triggerEscalation(order.id, 1);

      await http.put(`/repair-orders/${order.id}/assign`)
        .set(auth(tok.admin)).send({ userId: ids.tech }).expect(200);

      const notifs = await prisma.escalationNotification.findMany({ where: { ticketId: order.id } });
      expect(notifs.every((n) => n.responded)).toBe(true);
      expect(notifs.every((n) => n.respondedAt !== null)).toBe(true);
      // Et l'horloge s'arrête : le cron ne traite que les ordres OPEN.
      expect((await prisma.repairOrder.findUnique({ where: { id: order.id } }))!.status).toBe('ASSIGNED');
    });

    it('acknowledge est idempotent', async () => {
      await mkRule('Pour MA-01', { machineId: ids.machine });
      const order = await mkOrder(ids.machine);
      await escalation.triggerEscalation(order.id, 1);
      const delivery = app.get(EscalationDeliveryService);
      expect((await delivery.acknowledge(order.id, ids.tech)).acknowledged).toBe(1);
      expect((await delivery.acknowledge(order.id, ids.tech)).acknowledged).toBe(0);
    });
  });

  // =========================================================================
  describe('TRANCHE 8 — historique de pannes', () => {
    afterEach(async () => { await prisma.repairOrder.deleteMany({}); });

    it('liste les pannes passées avec qui a réparé et comment', async () => {
      const o = await prisma.repairOrder.create({
        data: {
          machineId: ids.machine, priority: 'HIGH', errorCode: 'E-42',
          description: 'Roulement bruyant', status: 'RESOLVED',
          userId: ids.tech, report: 'Roulement remplacé',
          actionTaken: 'Remplacement', partsUsed: ['6204-2RS'],
          reportImages: ['http://minio/a.jpg'], reportAudio: 'http://minio/a.m4a',
          createdAt: new Date('2026-08-01T08:00:00Z'),
          resolvedAt: new Date('2026-08-01T09:30:00Z'),
        },
      });

      const res = await http.get(`/machines/${ids.machine}/fault-history`)
        .set(auth(tok.admin)).expect(200);

      expect(res.body).toHaveLength(1);
      const h = res.body[0];
      expect(h.id).toBe(o.id);
      expect(h.errorCode).toBe('E-42');
      expect(h.resolvedBy).toBe('tech@t.local');
      expect(h.actionTaken).toBe('Remplacement');
      expect(h.partsUsed).toEqual(['6204-2RS']);
      // Les enregistrements du terrain — souvent la seule trace de ce qui a
      // réellement été fait.
      expect(h.photos).toEqual(['http://minio/a.jpg']);
      expect(h.audio).toBe('http://minio/a.m4a');
      // 08:00 -> 09:30 = 90 min.
      expect(h.minutesToResolve).toBe(90);
    });

    it('ne montre pas les pannes d une autre machine', async () => {
      await mkOrder(ids.autreMachine);
      const res = await http.get(`/machines/${ids.machine}/fault-history`)
        .set(auth(tok.admin)).expect(200);
      expect(res.body).toEqual([]);
    });

    it('un ordre non résolu n a pas de durée', async () => {
      await mkOrder(ids.machine);
      const res = await http.get(`/machines/${ids.machine}/fault-history`)
        .set(auth(tok.admin)).expect(200);
      expect(res.body[0].minutesToResolve).toBeNull();
      expect(res.body[0].resolvedAt).toBeNull();
    });

    it('exige ticket:read — le droit suit la donnée, pas l URL', async () => {
      const muet = await prisma.accessRole.create({
        data: {
          slug: `muet-${Date.now()}`, name: 'Sans tickets', companyId: ids.co,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['machine:read'],
        },
      });
      const uid = (await prisma.user.create({
        data: {
          name: 'x', email: `x-${Date.now()}@t.local`, password: await bcrypt.hash(PWD, 12),
          role: 'TECHNICIAN', companyId: ids.co, roleId: muet.id,
        },
      })).id;
      const t = (await http.post('/auth/login')
        .send({ email: (await prisma.user.findUnique({ where: { id: uid } }))!.email, password: PWD })
        .expect(201)).body.accessToken;

      const res = await http.get(`/machines/${ids.machine}/fault-history`).set(auth(t)).expect(403);
      expect(res.body.message).toMatch(/ticket:read/);
    });
  });

  // =========================================================================
  describe('ISOLATION — base de connaissances', () => {
    it('la déduplication ne traverse plus les sociétés', async () => {
      // Défaut trouvé à l'inspection : `findFirst({ errorCode })` sans filtre
      // société. TenantPrisma borne un rôle tenant, PAS un SUPER_ADMIN — dont
      // la résolution incrémentait la fiche d'une autre usine. Les codes
      // erreur KOMAX étant les mêmes partout, le cas n'a rien de théorique.
      const autre = await prisma.company.create({ data: { name: 'C', slug: `c-${Date.now()}` } });
      const ficheAutre = await prisma.knowledgeBase.create({
        data: { errorCode: 'E-99', title: 'Chez eux', companyId: autre.id, occurrences: 1 },
      });

      const { KnowledgeBaseRecorder } = require('../src/repair-orders/knowledge-base-recorder');
      const recorder = app.get(KnowledgeBaseRecorder);
      await recorder.recordResolution({
        errorCode: 'E-99', description: 'Chez nous',
        machine: { type: 'CUT', brand: 'KOMAX', companyId: ids.co },
      });

      // La fiche de l'autre société est INTACTE…
      expect((await prisma.knowledgeBase.findUnique({ where: { id: ficheAutre.id } }))!.occurrences).toBe(1);
      // …et une fiche propre a été créée pour la nôtre.
      const nôtre = await prisma.knowledgeBase.findFirst({
        where: { errorCode: 'E-99', companyId: ids.co },
      });
      expect(nôtre).not.toBeNull();
    });
  });
});

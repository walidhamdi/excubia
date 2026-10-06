/**
 * Vue groupée par machine — règle de fer, isolation tenant, ordre.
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
import { systemRoleId } from './role-fixtures';

const URL = process.env.DATABASE_URL_TEST;
const d = URL ? describe : describe.skip;
const PWD = 'MotDePasse-2026';

d('Ordres groupés par machine (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;

  const ids = { coA: '', coB: '', mA1: '', mA2: '', mB: '' };
  const tok = { adminA: '', adminB: '', superAdmin: '' };

  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });
  const login = async (email: string) =>
    (await http.post('/auth/login').send({ email, password: PWD }).expect(201)).body.accessToken;

  const mkOrder = (machineId: string, priority: any, description: string, at: Date, status: any = 'OPEN') =>
    prisma.repairOrder.create({
      data: { machineId, priority, description, status, createdAt: at },
    });

  beforeAll(async () => {
    process.env.DATABASE_URL = URL;
    execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: URL }, stdio: 'ignore' });
    prisma = new PrismaClient({ datasources: { db: { url: URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "RepairOrder","Machine","RefreshToken","AuthAuditLog","User","AccessRole","Company" ' +
        'RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    await app.init();
    http = request(app.getHttpServer());

    const a = await prisma.company.create({ data: { name: 'Usine A', slug: `a-${Date.now()}` } });
    const b = await prisma.company.create({ data: { name: 'Usine B', slug: `b-${Date.now()}` } });
    ids.coA = a.id; ids.coB = b.id;

    const mkUser = async (email: string, slug: string, companyId: string | null, legacy: any) =>
      prisma.user.create({
        data: {
          name: email, email, password: await bcrypt.hash(PWD, 12),
          role: legacy, companyId, roleId: await systemRoleId(prisma, companyId, slug),
        },
      });
    await mkUser('admin-a@t.local', 'client_admin', a.id, 'CLIENT_ADMIN');
    await mkUser('admin-b@t.local', 'client_admin', b.id, 'CLIENT_ADMIN');
    await mkUser('super@t.local', 'super_admin', null, 'SUPER_ADMIN');

    const mkMachine = async (name: string, zone: string, companyId: string) =>
      (await prisma.machine.create({
        data: { name, type: 'CUT', brand: 'KOMAX', zone, companyId },
      })).id;
    ids.mA1 = await mkMachine('MA-SK-02', 'Zone R', a.id);
    ids.mA2 = await mkMachine('KOMAX SK009', 'Ligne 2', a.id);
    ids.mB = await mkMachine('MA-B-01', 'Zone B', b.id);

    const t = (h: number) => new Date(Date.UTC(2026, 7, 1, h, 0, 0));
    // mA1 : 3 ordres dont un CRITICAL — le plus ancien en dernier
    await mkOrder(ids.mA1, 'LOW', 'Surchauffe legere', t(8));
    await mkOrder(ids.mA1, 'CRITICAL', 'Surconsommation detectee: 99.79A', t(9));
    await mkOrder(ids.mA1, 'MEDIUM', 'Vibration anormale detectee', t(10));
    // mA2 : 2 ordres, plus RECENTS mais moins graves
    await mkOrder(ids.mA2, 'HIGH', 'Tour rouge', t(14));
    await mkOrder(ids.mA2, 'LOW', 'Maintenance preventive', t(15), 'CLOSED');
    // mB : société B
    await mkOrder(ids.mB, 'CRITICAL', 'Panne chez B', t(12));

    tok.adminA = await login('admin-a@t.local');
    tok.adminB = await login('admin-b@t.local');
    tok.superAdmin = await login('super@t.local');
  }, 180_000);

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  beforeEach(async () => { await app.get(LoginAttemptRegistry).reset(); });

  const grouped = (token: string, qs = '') =>
    http.get(`/repair-orders/grouped${qs}`).set(auth(token));
  const flat = (token: string, qs = '') => http.get(`/repair-orders${qs}`).set(auth(token));

  // =========================================================================
  describe('LA RÈGLE DE FER — agrégation de présentation seulement', () => {
    it('aucune ligne n’est créée, modifiée ni supprimée', async () => {
      const before = await prisma.repairOrder.findMany({ orderBy: { id: 'asc' } });
      await grouped(tok.adminA).expect(200);
      await grouped(tok.adminA, '?status=OPEN').expect(200);
      await grouped(tok.adminA, '?search=vibration').expect(200);
      const after = await prisma.repairOrder.findMany({ orderBy: { id: 'asc' } });
      // Comparaison ligne à ligne, pas seulement le compte : une fusion
      // silencieuse changerait le contenu sans changer le total.
      expect(after).toEqual(before);
    });

    it('Σ groups[].count === totalOrders === total de la vue plate — SANS filtre', async () => {
      const g = (await grouped(tok.adminA).expect(200)).body;
      const f = (await flat(tok.adminA).expect(200)).body;
      const somme = g.groups.reduce((n: number, x: any) => n + x.count, 0);
      expect(somme).toBe(g.totalOrders);
      expect(g.totalOrders).toBe(f.length);
      expect(f.length).toBe(5); // 3 sur mA1 + 2 sur mA2, jamais ceux de B
    });

    it('… et sous CHAQUE filtre, avec le même prédicat que la vue plate', async () => {
      // status : la vue plate a déjà ce filtre côté serveur.
      const gOpen = (await grouped(tok.adminA, '?status=OPEN').expect(200)).body;
      const fOpen = (await flat(tok.adminA, '?status=OPEN').expect(200)).body;
      expect(gOpen.groups.reduce((n: number, x: any) => n + x.count, 0)).toBe(gOpen.totalOrders);
      expect(gOpen.totalOrders).toBe(fOpen.length);

      // priority et search n'existent pas sur la vue plate : on réconcilie
      // contre la base, qui est l'arbitre.
      const gCrit = (await grouped(tok.adminA, '?priority=CRITICAL').expect(200)).body;
      expect(gCrit.totalOrders).toBe(
        await prisma.repairOrder.count({
          where: { priority: 'CRITICAL', machine: { companyId: ids.coA } },
        }),
      );

      const gSearch = (await grouped(tok.adminA, '?search=vibration').expect(200)).body;
      expect(gSearch.groups.reduce((n: number, x: any) => n + x.count, 0)).toBe(gSearch.totalOrders);
      expect(gSearch.totalOrders).toBe(1);
    });
  });

  // =========================================================================
  describe('ISOLATION TENANT — le SQL brut échappe à TenantPrisma', () => {
    it('la société B ne voit aucun compte de A, et réciproquement', async () => {
      const a = (await grouped(tok.adminA).expect(200)).body;
      const b = (await grouped(tok.adminB).expect(200)).body;

      expect(a.groups.map((g: any) => g.machine.name).sort()).toEqual(['KOMAX SK009', 'MA-SK-02']);
      expect(b.groups.map((g: any) => g.machine.name)).toEqual(['MA-B-01']);
      // Le total, pas seulement la liste : c'est le compte qui fuirait en
      // premier si le filtre société sautait.
      expect(a.totalOrders).toBe(5);
      expect(b.totalOrders).toBe(1);
    });

    it('un CLIENT_ADMIN qui réclame une autre société est REFUSÉ, pas servi vide', async () => {
      // Une liste vide se confondrait avec « cette société n'a rien ».
      const res = await grouped(tok.adminA, `?companyId=${ids.coB}`).expect(403);
      expect(res.body.message).toMatch(/hors de votre societe/i);
    });

    it('le SUPER_ADMIN voit tout, ou la société qu’il sélectionne', async () => {
      const tout = (await grouped(tok.superAdmin).expect(200)).body;
      expect(tout.totalOrders).toBe(6); // 5 chez A + 1 chez B
      const seulA = (await grouped(tok.superAdmin, `?companyId=${ids.coA}`).expect(200)).body;
      expect(seulA.totalOrders).toBe(5);
      expect(seulA.groups.every((g: any) => g.machine.name !== 'MA-B-01')).toBe(true);
    });

    it('sans jeton : 401', async () => {
      await http.get('/repair-orders/grouped').expect(401);
    });
  });

  // =========================================================================
  describe('AGRÉGATS ET ORDRE', () => {
    it('remonte la priorité la plus HAUTE, pas la dernière ni la première', async () => {
      const g = (await grouped(tok.adminA).expect(200)).body;
      const mA1 = g.groups.find((x: any) => x.machine.name === 'MA-SK-02');
      // Ordres : LOW(8h), CRITICAL(9h), MEDIUM(10h). Le plus récent est MEDIUM,
      // le premier est LOW — seul MAX() donne CRITICAL.
      expect(mA1.highestPriority).toBe('CRITICAL');
      expect(mA1.count).toBe(3);
    });

    it('sévérité d’abord, activité ensuite', async () => {
      const g = (await grouped(tok.adminA).expect(200)).body;
      // mA2 est plus récente (15h contre 10h) mais plafonne à HIGH : mA1 passe
      // devant grâce à son CRITICAL.
      expect(g.groups[0].machine.name).toBe('MA-SK-02');
      expect(g.groups[1].machine.name).toBe('KOMAX SK009');
    });

    it('l’aperçu est celui du dernier ordre DU JEU FILTRÉ', async () => {
      const tous = (await grouped(tok.adminA).expect(200)).body;
      expect(tous.groups.find((x: any) => x.machine.name === 'MA-SK-02').latestPreview)
        .toBe('Vibration anormale detectee'); // le plus récent, 10h

      // Sous un filtre qui l'exclut, l'aperçu doit suivre le filtre — sinon on
      // afficherait un texte qui ne correspond pas à la recherche.
      const crit = (await grouped(tok.adminA, '?priority=CRITICAL').expect(200)).body;
      expect(crit.groups[0].latestPreview).toBe('Surconsommation detectee: 99.79A');
    });

    it('la pagination porte sur la MACHINE, pas sur l’ordre', async () => {
      const p0 = (await grouped(tok.adminA, '?page=0&pageSize=1').expect(200)).body;
      expect(p0.groups).toHaveLength(1);
      expect(p0.totalGroups).toBe(2);
      // Les totaux restent ceux de l'ENSEMBLE filtré : une page de 1 machine
      // ne doit pas faire croire qu'il n'y a que 3 ordres.
      expect(p0.totalOrders).toBe(5);
      const p1 = (await grouped(tok.adminA, '?page=1&pageSize=1').expect(200)).body;
      expect(p1.groups[0].machine.name).not.toBe(p0.groups[0].machine.name);
    });

    it('borne un pageSize déraisonnable', async () => {
      const res = (await grouped(tok.adminA, '?pageSize=100000').expect(200)).body;
      expect(res.pageSize).toBe(100);
    });
  });

  // =========================================================================
  describe('LE RANG DE L’ENUM — ce qui rend MAX(priority) sûr', () => {
    it('pg_enum ordonne LOW < MEDIUM < HIGH < CRITICAL', async () => {
      // MAX(priority) n'a de sens que si l'ordre PHYSIQUE de l'enum coïncide
      // avec la sévérité. Ce n'est pas garanti : dans cette même base,
      // RepairOrderStatus a un ordre pg qui diffère de schema.prisma, parce
      // qu'un ALTER TYPE ... ADD VALUE a inséré des valeurs après coup.
      //
      // Ce test échoue le jour où quelqu'un ajoute une priorité au mauvais
      // endroit — c'est-à-dire avant que MAX() ne devienne faux en silence.
      const rows = await prisma.$queryRawUnsafe<{ enumlabel: string }[]>(
        `SELECT enumlabel FROM pg_enum
         WHERE enumtypid = '"RepairOrderPriority"'::regtype
         ORDER BY enumsortorder`,
      );
      expect(rows.map((r) => r.enumlabel)).toEqual(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
    });
  });

  // =========================================================================
  describe('NIVEAU 2 — expansion par machine', () => {
    it('réutilise l’endpoint existant et renvoie exactement le count du groupe', async () => {
      const g = (await grouped(tok.adminA).expect(200)).body;
      const mA1 = g.groups.find((x: any) => x.machine.name === 'MA-SK-02');
      const tickets = (await flat(tok.adminA, `?machineId=${ids.mA1}`).expect(200)).body;
      expect(tickets).toHaveLength(mA1.count);
    });

    it('une machine d’une autre société ne se déplie pas', async () => {
      const res = await flat(tok.adminA, `?machineId=${ids.mB}`).expect(200);
      expect(res.body).toEqual([]);
    });

    it('le SUPER_ADMIN voit le sélecteur de société respecté à l’expansion', async () => {
      // Le correctif de ce lot : `findByMachine` ignorait `companyId`, donc un
      // SUPER_ADMIN pouvait déplier une machine hors de la société choisie.
      const horsSelection = await flat(
        tok.superAdmin, `?machineId=${ids.mB}&companyId=${ids.coA}`,
      ).expect(200);
      expect(horsSelection.body).toEqual([]);

      const dansSelection = await flat(
        tok.superAdmin, `?machineId=${ids.mB}&companyId=${ids.coB}`,
      ).expect(200);
      expect(dansSelection.body).toHaveLength(1);
    });
  });
  // =========================================================================
  describe('LISTES PLATES — options facultatives', () => {
    it('sans option : la liste COMPLETE, comme avant', async () => {
      const res = await flat(tok.adminA).expect(200);
      expect(res.body).toHaveLength(5); // mA1 (3) + mA2 (2), rien de B
    });

    it('limit / offset : les plus recents d abord, pages disjointes', async () => {
      const p1 = (await flat(tok.adminA, '?limit=2').expect(200)).body;
      const p2 = (await flat(tok.adminA, '?limit=2&offset=2').expect(200)).body;
      expect(p1).toHaveLength(2);
      expect(p2).toHaveLength(2);
      expect(Date.parse(p1[1].createdAt)).toBeGreaterThanOrEqual(Date.parse(p2[0].createdAt));
      const ids = [...p1, ...p2].map((o: { id: string }) => o.id);
      expect(new Set(ids).size).toBe(4);
    });

    it('machineId + errorCode : seulement les ordres de ce defaut sur cette machine', async () => {
      const [first] = await prisma.repairOrder.findMany({ where: { machineId: ids.mA1 }, take: 1 });
      await prisma.repairOrder.update({ where: { id: first.id }, data: { errorCode: 'E-TEST' } });
      const res = await http
        .get(`/tickets?machineId=${ids.mA1}&errorCode=E-TEST`)
        .set(auth(tok.adminA))
        .expect(200);
      expect(res.body.map((o: { id: string }) => o.id)).toEqual([first.id]);
    });

    it('/tickets?machineId respecte la societe choisie par un SUPER_ADMIN', async () => {
      // La machine de B, lue avec A selectionnee : rien.
      const res = await http
        .get(`/tickets?machineId=${ids.mB}&companyId=${ids.coA}`)
        .set(auth(tok.superAdmin))
        .expect(200);
      expect(res.body).toHaveLength(0);
    });
  });
});

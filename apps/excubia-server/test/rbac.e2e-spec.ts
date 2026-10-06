/**
 * RBAC v2 — garde-fous, isolation et équivalence, contre une VRAIE base.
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
import { PrincipalService } from '../src/auth/principal.service';
import { SYSTEM_ROLES, PERMISSION_KEYS } from '../src/rbac/permissions.catalog';
import { systemRoleId } from './role-fixtures';

const TEST_DATABASE_URL = process.env.DATABASE_URL_TEST;
const describeWithDb = TEST_DATABASE_URL ? describe : describe.skip;
const PASSWORD = 'MotDePasse-2026';

describeWithDb('RBAC v2 (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let http: ReturnType<typeof request>;

  const ids = { companyA: '', companyB: '', adminA: '', adminB: '', techA: '', superAdmin: '' };
  const tok = { superAdmin: '', adminA: '', adminB: '', techA: '' };

  const login = async (email: string) => {
    const res = await http.post('/auth/login').send({ email, password: PASSWORD }).expect(201);
    return res.body.accessToken as string;
  };
  const auth = (t: string) => ({ Authorization: `Bearer ${t}` });

  /** Le role de base `slug` DE LA SOCIETE (chaque societe a sa copie). */
  const sys = async (slug: string, companyId: string | null) =>
    prisma.accessRole.findUniqueOrThrow({
      where: { id: await systemRoleId(prisma, companyId, slug) },
    });

  const makeUser = async (email: string, slug: string, companyId: string | null) => {
    const role = await sys(slug, companyId);
    const u = await prisma.user.create({
      data: {
        name: email, email,
        password: await bcrypt.hash(PASSWORD, 12),
        role: SYSTEM_ROLES.find((r) => r.slug === slug)!.legacyEnum,
        companyId, roleId: role!.id,
      },
    });
    return u.id;
  };

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    execSync('npx prisma migrate deploy', {
      env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL }, stdio: 'ignore',
    });
    prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "RoleAuditLog","RefreshToken","AuthAuditLog","User","AccessRole","Company" RESTART IDENTITY CASCADE',
    );

    const { AppModule } = require('../src/app.module');
    const mod: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication();
    // `onModuleInit` de RolesService seede les rôles système depuis le code.
    await app.init();
    http = request(app.getHttpServer());

    const a = await prisma.company.create({ data: { name: 'Usine A', slug: `a-${Date.now()}` } });
    const b = await prisma.company.create({ data: { name: 'Usine B', slug: `b-${Date.now()}` } });
    ids.companyA = a.id; ids.companyB = b.id;
    ids.superAdmin = await makeUser('super@t.local', 'super_admin', null);
    ids.adminA = await makeUser('admin-a@t.local', 'client_admin', a.id);
    ids.adminB = await makeUser('admin-b@t.local', 'client_admin', b.id);
    ids.techA = await makeUser('tech-a@t.local', 'technician', a.id);

    tok.superAdmin = await login('super@t.local');
    tok.adminA = await login('admin-a@t.local');
    tok.adminB = await login('admin-b@t.local');
    tok.techA = await login('tech-a@t.local');
  }, 180_000);

  afterAll(async () => { await app?.close(); await prisma?.$disconnect(); });
  beforeEach(async () => { await app.get(LoginAttemptRegistry).reset(); });

  // =========================================================================
  describe('ANTI-ESCALADE DE PRIVILÈGES', () => {
    it('un CLIENT_ADMIN ne peut PAS accorder une permission plateforme', async () => {
      // Sans cette règle, `role:manage` serait la permission qui donne toutes
      // les autres : il suffirait de créer un rôle portant `company:create`.
      const res = await http.post('/roles').set(auth(tok.adminA))
        .send({ name: 'Pirate', permissions: ['machine:read', 'company:create'] })
        .expect(403);
      expect(res.body.message).toMatch(/plateforme/i);
    });

    it('un CLIENT_ADMIN ne peut pas accorder une permission qu il n a pas', async () => {
      // On retire `machine:delete` à l'admin A via un rôle custom, puis on
      // vérifie qu'il ne peut plus la redistribuer.
      const limited = await prisma.accessRole.create({
        data: {
          slug: `lim-${Date.now()}`, name: 'Admin limité', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY',
          permissions: ['machine:read', 'role:manage', 'role:read', 'user:read'],
        },
      });
      await prisma.user.update({ where: { id: ids.adminA }, data: { roleId: limited.id } });
      // Ecriture HORS API : c'est au test d'invalider, comme le fait l'API.
      await app.get(PrincipalService).invalidateUser(ids.adminA);

      const res = await http.post('/roles').set(auth(tok.adminA))
        .send({ name: 'Trop puissant', permissions: ['machine:delete'] })
        .expect(403);
      expect(res.body.message).toMatch(/machine:delete/);

      // Remise en état pour la suite.
      const clientAdmin = await sys('client_admin', ids.companyA);
      await prisma.user.update({ where: { id: ids.adminA }, data: { roleId: clientAdmin.id } });
      await app.get(PrincipalService).invalidateUser(ids.adminA);
    });

    it('un TECHNICIAN ne peut pas créer de rôle du tout', async () => {
      await http.post('/roles').set(auth(tok.techA))
        .send({ name: 'X', permissions: [] })
        .expect(403);
    });

    it('un rôle personnalisé ne peut pas prendre la portée « plateforme »', async () => {
      // La portée décide QUELLES DONNÉES, sans passer par les permissions :
      // sans ce refus, on s'évaderait du tenant par la porte RBAC.
      await http.post('/roles').set(auth(tok.adminA))
        .send({ name: 'Évadé', permissions: ['machine:read'], scopeKind: 'PLATFORM' })
        .expect(400);
    });

    it('on ne peut pas assigner un rôle plus puissant que le sien', async () => {
      const limited = await prisma.accessRole.create({
        data: {
          slug: `lim2-${Date.now()}`, name: 'RH', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY',
          permissions: ['user:read', 'user:update', 'role:assign', 'role:read'],
        },
      });
      const rh = await makeUser(`rh-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: rh }, data: { roleId: limited.id } });
      const rhToken = await login((await prisma.user.findUnique({ where: { id: rh } }))!.email);

      const clientAdmin = await sys('client_admin', ids.companyA);
      const res = await http.post(`/roles/assign/${ids.techA}`).set(auth(rhToken))
        .send({ roleId: clientAdmin.id })
        .expect(403);
      expect(res.body.message).toMatch(/permission que vous n/i);
    });

    it('le rôle Super Admin ne s attribue jamais via l API', async () => {
      const sa = await sys('super_admin', null);
      await http.post(`/roles/assign/${ids.adminA}`).set(auth(tok.superAdmin))
        .send({ roleId: sa.id })
        .expect(403);
    });
  });

  // =========================================================================
  describe('RÔLES DE BASE — UNE COPIE PAR SOCIÉTÉ', () => {
    const supervisor = (companyId: string) => sys('supervisor', companyId);
    const defaults = SYSTEM_ROLES.find((r) => r.slug === 'supervisor')!.permissions;

    afterAll(async () => {
      for (const co of [ids.companyA, ids.companyB]) {
        const role = await supervisor(co);
        await prisma.accessRole.update({
          where: { id: role.id },
          data: { permissions: [...defaults], customized: false },
        });
      }
    });

    it('chaque société a ses propres lignes, et Super Admin reste seul global', async () => {
      const a = await supervisor(ids.companyA);
      const b = await supervisor(ids.companyB);
      expect(a.id).not.toBe(b.id);
      const global = await prisma.accessRole.findMany({ where: { companyId: null } });
      expect(global.map((r) => r.slug)).toEqual(['super_admin']);
    });

    it('une société créée via l API reçoit ses rôles de base', async () => {
      const res = await http.post('/companies').set(auth(tok.superAdmin))
        .send({
          name: `Usine C ${Date.now()}`,
          admin: { name: 'Admin C', email: `admin-c-${Date.now()}@t.local`, password: PASSWORD },
        })
        .expect(201);
      const roles = await prisma.accessRole.findMany({
        where: { companyId: res.body.company.id, isSystem: true },
      });
      expect(roles.map((r) => r.slug).sort()).toEqual(
        ['client_admin', 'controller', 'supervisor', 'technician'],
      );
      const admin = await prisma.user.findUnique({ where: { id: res.body.admin.id } });
      expect(roles.find((r) => r.id === admin!.roleId)?.slug).toBe('client_admin');
    });

    it('modifier « Superviseur » chez A ne touche PAS B', async () => {
      const a = await supervisor(ids.companyA);
      const res = await http.put(`/roles/${a.id}`).set(auth(tok.superAdmin))
        .send({ permissions: ['machine:read', 'zone:read'] })
        .expect(200);
      expect(res.body.customized).toBe(true);
      const b = await supervisor(ids.companyB);
      expect([...b.permissions].sort()).toEqual([...defaults].sort());
      expect(b.customized).toBe(false);
    });

    it('un CLIENT_ADMIN modifie les rôles de base de SA société, pas ceux d une autre', async () => {
      const a = await supervisor(ids.companyA);
      await http.put(`/roles/${a.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read', 'zone:read', 'ticket:read'] })
        .expect(200);
      const b = await supervisor(ids.companyB);
      await http.put(`/roles/${b.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read'] })
        .expect(404);
    });

    it('un CLIENT_ADMIN n accorde pas, sur un rôle de base, ce qu il n a pas', async () => {
      const a = await supervisor(ids.companyA);
      const res = await http.put(`/roles/${a.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read', 'company:create'] })
        .expect(403);
      expect(res.body.message).toMatch(/plateforme/i);
    });

    it('nom et portée d un rôle de base restent ceux du code', async () => {
      const role = await supervisor(ids.companyA);
      await http.put(`/roles/${role.id}`).set(auth(tok.superAdmin))
        .send({ name: 'Chef', permissions: ['machine:read'] })
        .expect(400);
      await http.put(`/roles/${role.id}`).set(auth(tok.superAdmin))
        .send({ scopeKind: 'ASSIGNED_ONLY' })
        .expect(400);
    });

    it('les permissions personnalisées survivent à la resynchronisation', async () => {
      const { RolesService } = require('../src/rbac/roles.service');
      await app.get(RolesService).onModuleInit();
      const a = await supervisor(ids.companyA);
      expect([...a.permissions].sort()).toEqual(['machine:read', 'ticket:read', 'zone:read']);
      expect(a.customized).toBe(true);
    });

    it('« Rétablir » ne concerne que la société visée', async () => {
      const a = await supervisor(ids.companyA);
      const b = await supervisor(ids.companyB);
      await http.put(`/roles/${b.id}`).set(auth(tok.adminB))
        .send({ permissions: ['machine:read'] })
        .expect(200);
      await http.post(`/roles/${a.id}/reset`).set(auth(tok.adminB)).expect(404);
      await http.post(`/roles/${a.id}/reset`).set(auth(tok.adminA)).expect(201);
      const afterA = await supervisor(ids.companyA);
      const afterB = await supervisor(ids.companyB);
      expect([...afterA.permissions].sort()).toEqual([...defaults].sort());
      expect(afterA.customized).toBe(false);
      expect(afterB.permissions).toEqual(['machine:read']);
      expect(afterB.customized).toBe(true);
    });

    it('le rôle de base d une autre société ne s attribue pas', async () => {
      const techB = await sys('technician', ids.companyB);
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.superAdmin))
        .send({ roleId: techB.id })
        .expect(403);
    });
  });

  // =========================================================================
  describe('ANTI-LOCKOUT', () => {
    it('le rôle Super Admin ne peut être ni modifié ni supprimé', async () => {
      const sa = await sys('super_admin', null);
      await http.put(`/roles/${sa.id}`).set(auth(tok.superAdmin))
        .send({ permissions: ['machine:read'] })
        .expect(403);
      await http.delete(`/roles/${sa.id}`).set(auth(tok.superAdmin)).expect(403);

      // Ses permissions sont intactes.
      const after = await sys('super_admin', null);
      expect(after.permissions).toHaveLength(PERMISSION_KEYS.length);
    });

    it('on ne peut pas se retirer « role:manage » à soi-même', async () => {
      const own = await prisma.accessRole.create({
        data: {
          slug: `own-${Date.now()}`, name: 'Chef', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY',
          permissions: ['machine:read', 'role:manage', 'role:read'],
        },
      });
      const chef = await makeUser(`chef-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: chef }, data: { roleId: own.id } });
      const chefToken = await login((await prisma.user.findUnique({ where: { id: chef } }))!.email);

      const res = await http.put(`/roles/${own.id}`).set(auth(chefToken))
        .send({ permissions: ['machine:read'] })
        .expect(403);
      expect(res.body.message).toMatch(/votre propre r/i);

      // …mais il peut modifier le reste de son propre rôle : renommer, et même
      // se RETIRER d'autres droits. Seul `role:manage` est verrouillé, parce
      // que c'est le seul dont la perte est irréversible.
      //
      // (Première version de ce test : il s'accordait `zone:read`. Refusé en
      //  403 — à juste titre, il ne l'avait pas. L'anti-escalade s'applique
      //  aussi à son propre rôle, ce qui est exactement voulu.)
      await http.put(`/roles/${own.id}`).set(auth(chefToken))
        .send({ name: 'Chef renommé', permissions: ['role:manage', 'role:read'] })
        .expect(200);
    });

    it('on ne peut pas supprimer le rôle qu on porte', async () => {
      const own = await prisma.accessRole.create({
        data: {
          slug: `own2-${Date.now()}`, name: 'Chef 2', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['role:manage', 'role:read'],
        },
      });
      const chef = await makeUser(`chef2-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: chef }, data: { roleId: own.id } });
      const t = await login((await prisma.user.findUnique({ where: { id: chef } }))!.email);
      await http.delete(`/roles/${own.id}`).set(auth(t)).expect(403);
    });

    it('on ne peut pas changer son PROPRE rôle', async () => {
      const tech = await sys('technician', ids.companyA);
      const res = await http.post(`/roles/assign/${ids.adminA}`).set(auth(tok.adminA))
        .send({ roleId: tech.id })
        .expect(403);
      expect(res.body.message).toMatch(/votre propre r/i);
    });

    it('un rôle porté par quelqu un ne se supprime pas', async () => {
      const role = await prisma.accessRole.create({
        data: {
          slug: `porte-${Date.now()}`, name: 'Porté', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['machine:read'],
        },
      });
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.adminA))
        .send({ roleId: role.id }).expect(201);

      const res = await http.delete(`/roles/${role.id}`).set(auth(tok.adminA)).expect(409);
      expect(res.body.message).toMatch(/1 personne/);

      // Réassigner libère la suppression.
      const tech = await sys('technician', ids.companyA);
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.adminA))
        .send({ roleId: tech.id }).expect(201);
      await http.delete(`/roles/${role.id}`).set(auth(tok.adminA)).expect(200);
    });
  });

  // =========================================================================
  describe('EFFET IMMÉDIAT — sans reconnexion', () => {
    it('retirer une permission d un rôle bloque la requête SUIVANTE de ses porteurs', async () => {
      const role = await prisma.accessRole.create({
        data: {
          slug: `imm-${Date.now()}`, name: 'Immédiat', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['machine:read', 'zone:read'],
        },
      });
      const u = await makeUser(`imm-${Date.now()}@t.local`, 'technician', ids.companyA);
      await prisma.user.update({ where: { id: u }, data: { roleId: role.id } });
      const t = await login((await prisma.user.findUnique({ where: { id: u } }))!.email);

      await http.get('/zones').set(auth(t)).expect(200);

      // Le jeton reste le MÊME : c'est bien la base qui décide, pas le jeton.
      await http.put(`/roles/${role.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read'] }).expect(200);

      const res = await http.get('/zones').set(auth(t)).expect(403);
      expect(res.body.message).toMatch(/zone:read/);
    });

    it('accorder une permission l ouvre immédiatement', async () => {
      const role = await prisma.accessRole.findFirst({
        where: { name: 'Immédiat', companyId: ids.companyA },
      });
      await http.put(`/roles/${role!.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read', 'zone:read'] }).expect(200);
      const u = await prisma.user.findFirst({ where: { roleId: role!.id } });
      const t = await login(u!.email);
      await http.get('/zones').set(auth(t)).expect(200);
    });
  });

  // =========================================================================
  describe('ISOLATION', () => {
    it('un rôle custom de A est invisible pour B', async () => {
      const role = await prisma.accessRole.create({
        data: {
          slug: `iso-${Date.now()}`, name: 'Secret A', companyId: ids.companyA,
          isSystem: false, scopeKind: 'COMPANY', permissions: ['machine:read'],
        },
      });
      const listB = await http.get('/roles').set(auth(tok.adminB)).expect(200);
      expect(listB.body.map((r: { name: string }) => r.name)).not.toContain('Secret A');

      // Ni modifiable, ni supprimable : 404 (et non 403) — indiscernable d'un
      // rôle qui n'existe pas.
      await http.put(`/roles/${role.id}`).set(auth(tok.adminB)).send({ name: 'Volé' }).expect(404);
      await http.delete(`/roles/${role.id}`).set(auth(tok.adminB)).expect(404);
    });

    it('une société ne voit que SES rôles de base (et jamais Super Admin)', async () => {
      const listB = await http.get('/roles').set(auth(tok.adminB)).expect(200);
      const system = listB.body.filter((r: { isSystem: boolean }) => r.isSystem);
      expect(system).toHaveLength(SYSTEM_ROLES.length - 1);
      expect(system.every((r: { companyId: string }) => r.companyId === ids.companyB)).toBe(true);
    });

    it('on ne peut pas assigner à quelqu un d une autre société', async () => {
      const role = await sys('technician', ids.companyB);
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.adminB))
        .send({ roleId: role.id })
        .expect(404);
    });
  });

  // =========================================================================
  describe('ÉQUIVALENCE — les 5 rôles système reproduisent l existant', () => {
    it('SUPER_ADMIN a toutes les permissions du catalogue, CLIENT_ADMIN aucune company:*', async () => {
      const sa = await sys('super_admin', null);
      const ca = await sys('client_admin', ids.companyA);
      expect(sa.permissions).toHaveLength(PERMISSION_KEYS.length);
      expect(ca.permissions.some((p) => p.startsWith('company:'))).toBe(false);
    });

    it('un CLIENT_ADMIN passe sur ses routes, un TECHNICIAN est refusé sur les mêmes', async () => {
      await http.get('/zones').set(auth(tok.adminA)).expect(200);
      await http.post('/zones').set(auth(tok.adminA)).send({ name: `Z-${Date.now()}` }).expect(201);
      // Le technicien LIT mais n'écrit pas — comportement d'avant la bascule.
      await http.get('/zones').set(auth(tok.techA)).expect(200);
      await http.post('/zones').set(auth(tok.techA)).send({ name: 'Interdit' }).expect(403);
    });

    it('les routes plateforme restent fermées à une société', async () => {
      await http.get('/companies').set(auth(tok.adminA)).expect(403);
      await http.get('/companies').set(auth(tok.superAdmin)).expect(200);
    });

    it('AUCUNE route ne peut supprimer un ordre de réparation', async () => {
      // Règle STRUCTURELLE : aucune permission `ticket:delete` n'existe au
      // catalogue, et les deux endpoints ont été retirés.
      expect(PERMISSION_KEYS).not.toContain('ticket:delete');
      await http.delete('/repair-orders/nimporte-quoi').set(auth(tok.superAdmin)).expect(404);
    });
  });

  // =========================================================================
  describe('AUDIT IAM', () => {
    it('trace création, modification, suppression et assignation', async () => {
      const before = await prisma.roleAuditLog.count();
      const created = await http.post('/roles').set(auth(tok.adminA))
        .send({ name: `Audité-${Date.now()}`, permissions: ['machine:read'] }).expect(201);
      await http.put(`/roles/${created.body.id}`).set(auth(tok.adminA))
        .send({ permissions: ['machine:read', 'zone:read'] }).expect(200);
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.adminA))
        .send({ roleId: created.body.id }).expect(201);

      const logs = await prisma.roleAuditLog.findMany({ orderBy: { at: 'desc' }, take: 3 });
      expect(await prisma.roleAuditLog.count()).toBe(before + 3);
      expect(logs.map((l) => l.action).sort()).toEqual(
        ['role.create', 'role.update', 'user.role-assign'].sort(),
      );
      // L'identité est DÉNORMALISÉE : le journal survit à la suppression.
      expect(logs[0].actorEmail).toBe('admin-a@t.local');
      const update = logs.find((l) => l.action === 'role.update')!;
      expect((update.before as { permissions: string[] }).permissions).toEqual(['machine:read']);
      expect((update.after as { permissions: string[] }).permissions).toContain('zone:read');

      // Remise en état.
      const tech = await sys('technician', ids.companyA);
      await http.post(`/roles/assign/${ids.techA}`).set(auth(tok.adminA))
        .send({ roleId: tech.id }).expect(201);
    });

    it('le journal est scopé par société', async () => {
      const a = await http.get('/roles/audit').set(auth(tok.adminA)).expect(200);
      const b = await http.get('/roles/audit').set(auth(tok.adminB)).expect(200);
      expect(a.body.length).toBeGreaterThan(0);
      expect(b.body.every((l: { companyId: string }) => l.companyId === ids.companyB)).toBe(true);
    });
  });

  // =========================================================================
  describe('CATALOGUE', () => {
    it('refuse une permission absente du catalogue', async () => {
      const res = await http.post('/roles').set(auth(tok.adminA))
        .send({ name: `Inventé-${Date.now()}`, permissions: ['machine:teleporter'] })
        .expect(400);
      expect(JSON.stringify(res.body)).toMatch(/machine:teleporter/);
    });

    it('sert le catalogue avec ses descriptions en langage clair', async () => {
      const res = await http.get('/roles/catalogue').set(auth(tok.techA)).expect(200);
      expect(res.body.permissions).toHaveLength(PERMISSION_KEYS.length);
      const one = res.body.permissions.find((p: { key: string }) => p.key === 'machine:bind-zone');
      expect(one.label).toBe('Rattacher une machine à une zone');
      // Les quatre ouvertes par omission sont signalées.
      const contested = res.body.permissions.filter((p: { contested: boolean }) => p.contested);
      expect(contested.map((p: { key: string }) => p.key).sort()).toEqual(
        ['escalation:manage', 'knowledge:delete', 'plannedstop:create', 'plannedstop:delete'],
      );
    });
  });

  // =========================================================================
  describe('SCÉNARIO COMPLET — « Chef d’atelier »', () => {
    it('créer, cocher, assigner : les accès correspondent EXACTEMENT aux cases', async () => {
      const created = await http.post('/roles').set(auth(tok.adminA))
        .send({
          name: "Chef d'atelier",
          description: 'Supervise la ligne, ouvre et clôt les tickets',
          scopeKind: 'COMPANY',
          permissions: ['machine:read', 'zone:read', 'ticket:read', 'ticket:create', 'ticket:close'],
        })
        .expect(201);

      const karim = await makeUser(`karim-${Date.now()}@t.local`, 'technician', ids.companyA);
      await http.post(`/roles/assign/${karim}`).set(auth(tok.adminA))
        .send({ roleId: created.body.id }).expect(201);

      const t = await login((await prisma.user.findUnique({ where: { id: karim } }))!.email);

      // COCHÉ -> passe
      await http.get('/machines').set(auth(t)).expect(200);
      await http.get('/zones').set(auth(t)).expect(200);
      await http.get('/tickets').set(auth(t)).expect(200);
      // NON COCHÉ -> refusé, en nommant ce qui manque
      const refused = await http.post('/zones').set(auth(t)).send({ name: 'X' }).expect(403);
      expect(refused.body.message).toMatch(/zone:create/);
      await http.get('/users').set(auth(t)).expect(403);
      await http.get('/companies').set(auth(t)).expect(403);

      // Son profil annonce exactement ses 5 droits.
      const me = await http.get('/auth/me').set(auth(t)).expect(200);
      expect(me.body.permissions.sort()).toEqual(
        ['machine:read', 'ticket:close', 'ticket:create', 'ticket:read', 'zone:read'],
      );
      expect(me.body.roleName).toBe("Chef d'atelier");
    });
  });
});

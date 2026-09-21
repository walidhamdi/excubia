/**
 * Idempotent seed: gives a fresh install a working login + the walid-01 machine
 * wired to the Jetson edge, so `prisma db seed` makes the dashboard usable with
 * zero manual DB steps.
 *
 * Multi-tenant (lot RBAC 2026-07):
 *   - upserts the platform-owner SUPER_ADMIN account (companyId = null);
 *   - upserts the default Company (slug `default`) — the migration created it
 *     with a placeholder name because SQL cannot read the environment, so the
 *     seed reconciles that name from DEFAULT_COMPANY_NAME;
 *   - attaches the legacy admin + walid-01 to that company and to a real Zone.
 *
 * Doubles as the SUPER_ADMIN update script: set SUPER_ADMIN_PASSWORD and
 * re-run the seed to reset that account's password in place.
 *
 * Env:
 *   SUPER_ADMIN_EMAIL     default super-admin@excubia.local
 *   SUPER_ADMIN_PASSWORD  default superadmin1234 (dev only — set it in prod)
 *   DEFAULT_COMPANY_NAME  default "Default Company"
 *   SEED_JETSON_IP        default 192.168.1.30
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const BCRYPT_COST = 10;

const JETSON_IP = process.env.SEED_JETSON_IP || '192.168.1.30';
// Must match the Jetson's machine_id so its MQTT heartbeats attach to this row.
const WALID_ID = '2ea5a4dd-5c72-4955-a7c5-90307fdb02f8';
const WALID_ZONE = 'Zone R';

const SUPER_ADMIN_EMAIL =
  process.env.SUPER_ADMIN_EMAIL || 'super-admin@excubia.local';
const SUPER_ADMIN_PASSWORD =
  process.env.SUPER_ADMIN_PASSWORD || 'superadmin1234';
const DEFAULT_COMPANY_NAME =
  process.env.DEFAULT_COMPANY_NAME || 'Default Company';
// Slug hard-coded so it matches the row the RBAC migration inserts.
const DEFAULT_COMPANY_SLUG = 'default';

async function main() {
  // ---- Tenant racine ------------------------------------------------------
  const company = await prisma.company.upsert({
    where: { slug: DEFAULT_COMPANY_SLUG },
    update: { name: DEFAULT_COMPANY_NAME },
    create: { name: DEFAULT_COMPANY_NAME, slug: DEFAULT_COMPANY_SLUG },
  });

  // ---- SUPER_ADMIN (plateforme, hors societe) -----------------------------
  // The password is always (re)written: that is what makes this script usable
  // as a "reset the super-admin credentials" tool.
  const superAdminPassword = await bcrypt.hash(
    SUPER_ADMIN_PASSWORD,
    BCRYPT_COST,
  );
  await prisma.user.upsert({
    where: { email: SUPER_ADMIN_EMAIL },
    update: {
      password: superAdminPassword,
      role: 'SUPER_ADMIN',
      companyId: null,
      isActive: true,
    },
    create: {
      name: 'Super Admin',
      email: SUPER_ADMIN_EMAIL,
      password: superAdminPassword,
      role: 'SUPER_ADMIN',
      companyId: null,
    },
  });

  // ---- CLIENT_ADMIN historique -------------------------------------------
  // `update` stays empty so an operator-changed password survives re-seeding;
  // companyId is only backfilled when the row does not have one yet.
  const password = await bcrypt.hash('admin1234', BCRYPT_COST);
  const admin = await prisma.user.upsert({
    where: { email: 'admin@excubia.local' },
    update: {},
    create: {
      name: 'Admin',
      email: 'admin@excubia.local',
      password,
      role: 'CLIENT_ADMIN',
      zone: 'A',
      companyId: company.id,
    },
  });
  if (!admin.companyId) {
    await prisma.user.update({
      where: { id: admin.id },
      data: { companyId: company.id },
    });
  }

  // ---- Zone + machine de demo --------------------------------------------
  const zone = await prisma.zone.upsert({
    where: { companyId_name: { companyId: company.id, name: WALID_ZONE } },
    update: {},
    create: { name: WALID_ZONE, companyId: company.id },
  });

  await prisma.machine.upsert({
    where: { id: WALID_ID },
    update: {
      config: {
        jetsonIp: JETSON_IP,
        sensors: ['current', 'vibration', 'tower', 'vision'],
      },
      companyId: company.id,
      zoneId: zone.id,
    },
    create: {
      id: WALID_ID,
      name: 'walid-01',
      type: 'coupe',
      brand: 'siemens',
      // Machine.zone (texte) reste synchronisee avec assignedZone.name :
      // l'escalade et les analytics matchent encore sur ce libelle.
      zone: WALID_ZONE,
      line: 'ligne 33',
      config: {
        jetsonIp: JETSON_IP,
        sensors: ['current', 'vibration', 'tower', 'vision'],
      },
      companyId: company.id,
      zoneId: zone.id,
    },
  });

  // ---- Boitier edge de walid-01 -------------------------------------------
  // Son matricule vaut l'ID de la machine : c'est la valeur que le Jetson
  // physique porte deja (`cfg["machine_id"]` cote edge), et c'est ce qui rend
  // le reflash inutile.
  await prisma.jetson.upsert({
    where: { matricule: WALID_ID },
    update: { lastKnownIp: JETSON_IP, companyId: company.id, machineId: WALID_ID },
    create: {
      matricule: WALID_ID,
      label: 'Jetson walid-01',
      lastKnownIp: JETSON_IP,
      companyId: company.id,   // alloue
      machineId: WALID_ID,     // binde
      source: 'seed',
    },
  });

  // Un boitier libre, non alloue : donne de quoi exercer le flux
  // allocation -> affectation des le premier login.
  const spare = await prisma.jetson.findFirst({ where: { label: 'Jetson de stock' } });
  const spareJetson =
    spare ?? (await prisma.jetson.create({ data: { label: 'Jetson de stock', source: 'seed' } }));

  const walid = await prisma.machine.findUnique({ where: { id: WALID_ID } });
  console.log('Seed OK');
  console.log(`  SUPER_ADMIN   ${SUPER_ADMIN_EMAIL} / ${SUPER_ADMIN_PASSWORD}`);
  console.log(`  CLIENT_ADMIN  admin@excubia.local / admin1234`);
  console.log(`  Societe       "${company.name}" (${company.slug})`);
  console.log(`  Machines      walid-01 (matricule business ${walid?.matricule})`);
  console.log(`  Flotte        Jetson walid-01 — alloue + lie, matricule ${WALID_ID}`);
  console.log(`                "Jetson de stock" — non alloue, matricule ${spareJetson.matricule}`);
  console.log(`                (le matricule est ce qui est FLASHE sur le boitier)`);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });

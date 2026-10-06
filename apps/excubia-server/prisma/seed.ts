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
 *   - attaches the legacy admin + walid-01 to that company and to a real Zone;
 *   - attaches every seeded account to its system AccessRole (`roleId`) —
 *     without it an account logs in but holds no permission at all.
 *
 * Doubles as the SUPER_ADMIN update script: set SUPER_ADMIN_PASSWORD and
 * re-run the seed to reset that account's password in place.
 *
 * Env:
 *   SUPER_ADMIN_EMAIL     default super-admin@excubia.local
 *   SUPER_ADMIN_PASSWORD  default superadmin1234 (dev only — set it in prod)
 *   DEFAULT_COMPANY_NAME  default "Default Company"
 *   CLIENT_ADMIN_EMAIL    default admin@excubia.local
 *   CLIENT_ADMIN_PASSWORD default admin1234 (dev only)
 *   SEED_TECHNICIAN_EMAIL default tech@excubia.local
 *   SEED_TECHNICIAN_PASSWORD default tech1234 (dev only)
 *   SEED_JETSON_IP        default 192.168.1.30
 */
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import {
  ensureCompanySystemRoles,
  findCompanySystemRole,
} from '../src/rbac/company-roles';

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

// `.env.example` les declare et `env.validation.ts` les valide en les
// annotant « Seed-only (prisma/seed.ts) » depuis l'origine — mais ce
// fichier ne les avait jamais lues : les poser n'avait aucun effet.
const CLIENT_ADMIN_EMAIL =
  process.env.CLIENT_ADMIN_EMAIL || 'admin@excubia.local';
const CLIENT_ADMIN_PASSWORD = process.env.CLIENT_ADMIN_PASSWORD || 'admin1234';

// Technicien de demonstration : l'application mobile a besoin d'un compte
// TECHNICIAN assigne a une machine pour que le parcours « accepter puis
// resoudre » existe. Le seed n'en creait aucun.
const TECHNICIAN_EMAIL =
  process.env.SEED_TECHNICIAN_EMAIL || 'tech@excubia.local';
const TECHNICIAN_PASSWORD = process.env.SEED_TECHNICIAN_PASSWORD || 'tech1234';
// Slug hard-coded so it matches the row the RBAC migration inserts.
const DEFAULT_COMPANY_SLUG = 'default';

// ---- Role RBAC des comptes seedes ------------------------------------------
// `User.role` (l'enum) ne decide plus d'aucune autorisation : ce sont les
// permissions du role pointe par `roleId`. La migration 20260804140000_rbac_roles
// a rattache les comptes QUI EXISTAIENT ALORS, et ce seed n'a jamais pose
// `roleId` : tout compte qu'il creait ensuite se connectait sans aucune
// permission. Mesure le 2026-09-22 : tech@excubia.local recevait l'escalade,
// puis prenait un 403 `ticket:update` sur « accepter ». Sur une base neuve
// (migrations PUIS seed), les trois comptes seedes etaient dans ce cas.
//
// Meme regle que la migration et que `UsersService.resolveRoleId` : le role
// de base DE LA SOCIETE du compte (global pour Super Admin) dont le slug est
// l'enum en minuscules. Pose SEULEMENT si `roleId` est vide — un role change par un operateur survit au reseed, comme son mot
// de passe.
async function ensureSystemRole(
  user: {
    id: string;
    email: string;
    role: string;
    roleId: string | null;
  },
  companyId: string | null,
): Promise<void> {
  if (user.roleId) return;
  const slug = user.role.toLowerCase();
  const role = await findCompanySystemRole(prisma, companyId, slug);
  // Echouer plutot que laisser un compte qui se connecte et ne peut rien faire :
  // c'est exactement la panne silencieuse que cette fonction corrige.
  if (!role) {
    throw new Error(
      `role systeme « ${slug} » introuvable pour ${user.email} — ` +
        'migrations non appliquees ? (npx prisma migrate deploy)',
    );
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { roleId: role.id },
  });
}

async function main() {
  // ---- Tenant racine ------------------------------------------------------
  const company = await prisma.company.upsert({
    where: { slug: DEFAULT_COMPANY_SLUG },
    update: { name: DEFAULT_COMPANY_NAME },
    create: { name: DEFAULT_COMPANY_NAME, slug: DEFAULT_COMPANY_SLUG },
  });
  // Chaque societe a SES roles de base (le serveur fait de meme au demarrage).
  await ensureCompanySystemRoles(prisma, company.id);

  // ---- SUPER_ADMIN (plateforme, hors societe) -----------------------------
  // The password is always (re)written: that is what makes this script usable
  // as a "reset the super-admin credentials" tool.
  const superAdminPassword = await bcrypt.hash(
    SUPER_ADMIN_PASSWORD,
    BCRYPT_COST,
  );
  const superAdmin = await prisma.user.upsert({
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
  await ensureSystemRole(superAdmin, null);

  // ---- CLIENT_ADMIN historique -------------------------------------------
  // `update` stays empty so an operator-changed password survives re-seeding;
  // companyId is only backfilled when the row does not have one yet.
  const password = await bcrypt.hash(CLIENT_ADMIN_PASSWORD, BCRYPT_COST);
  const admin = await prisma.user.upsert({
    where: { email: CLIENT_ADMIN_EMAIL },
    update: {},
    create: {
      name: 'Admin',
      email: CLIENT_ADMIN_EMAIL,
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
  await ensureSystemRole(admin, company.id);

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
      // Egalement dans `update` : reseeder une base existante doit lever le
      // verrou, sinon une machine creee avant ce correctif reste muette.
      learningMode: 'ACTIVE',
      sleepMode: false,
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
      // ═══ POURQUOI PAS LE DEFAUT (SHADOW, 30 jours) ═══
      //
      // `createAutoTicket` a trois verrous. Le premier est celui-ci : une
      // machine en SHADOW enregistre l'evenement, incremente son compteur et
      // renvoie `null`. La telemetrie circule, les `Event` s'ecrivent, le
      // tableau de bord s'anime — et aucun ordre de reparation n'apparait
      // jamais. C'est le pire mode de panne pour une installation neuve :
      // tout a l'air vivant, rien ne se passe, et il faut trente jours pour
      // que ca change.
      //
      // SHADOW reste le defaut du SCHEMA, et c'est juste : une machine de
      // production doit observer avant d'agir. Mais walid-01 est la machine
      // de demonstration du seed ; sa raison d'etre est de produire un ordre.
      learningMode: 'ACTIVE',
      sleepMode: false,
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

  // ---- Technicien de demonstration ---------------------------------------
  // Le seed ne creait que SUPER_ADMIN et CLIENT_ADMIN. Sans compte
  // TECHNICIAN assigne a une machine, la moitie du parcours produit n'existe
  // pas : personne ne peut accepter ni resoudre un ordre depuis le mobile.
  const technicianPassword = await bcrypt.hash(
    TECHNICIAN_PASSWORD,
    BCRYPT_COST,
  );
  const technician = await prisma.user.upsert({
    where: { email: TECHNICIAN_EMAIL },
    // Meme convention que l'admin : le mot de passe n'est pas reecrit, pour
    // qu'un changement fait par un operateur survive a un reseed.
    update: { role: 'TECHNICIAN', companyId: company.id, isActive: true },
    create: {
      name: 'Technicien Demo',
      email: TECHNICIAN_EMAIL,
      password: technicianPassword,
      role: 'TECHNICIAN',
      zone: WALID_ZONE,
      companyId: company.id,
    },
  });
  await ensureSystemRole(technician, company.id);

  await prisma.machineTechnician.upsert({
    where: { machineId_userId: { machineId: WALID_ID, userId: technician.id } },
    update: {},
    create: { machineId: WALID_ID, userId: technician.id },
  });

  // ---- Politique d'escalade ----------------------------------------------
  //
  // ═══ LE TROISIEME VERROU DE `createAutoTicket` ═══
  //
  // Sans regle correspondante, l'ordre n'est pas seulement non notifie : il
  // est REFUSE, et le journal le dit —
  //
  //   [ESCALADE MANQUANTE] Ordre REFUSE — walid-01 : aucune politique
  //   d'escalade ne correspond a cette machine, personne ne serait prevenu.
  //
  // C'est un choix defendable — un ordre que personne ne recoit n'est pas un
  // ordre — mais il rendait une installation neuve structurellement muette :
  // le seed ne creait aucune regle, donc aucune machine seedee ne pouvait
  // produire le moindre ordre, quel que soit son mode d'apprentissage.
  //
  // `machineId` la place au PALIER 0 de `findMatchingRule`, le plus
  // specifique. Une regle qui NOMME la machine ne peut pas etre un hasard :
  // une regle par zone ou par marque ajoutee plus tard ne la masquera pas.
  //
  // Pas d'upsert : il n'existe pas de contrainte unique sur
  // (companyId, machineId), et en creer une pour le seed imposerait au
  // produit une regle « une seule politique par machine » qu'il n'a pas.
  const existingRule = await prisma.escalationRule.findFirst({
    where: { companyId: company.id, machineId: WALID_ID },
  });
  if (!existingRule) {
    await prisma.escalationRule.create({
      data: {
        name: 'Escalade walid-01',
        companyId: company.id,
        machineId: WALID_ID,
        isActive: true,
        levels: {
          create: [
            {
              // `delayMinutes: 0` — le cron passe toutes les 30 s et compare
              // `elapsedMinutes < delayMinutes` : le niveau 1 part donc au
              // premier passage. C'est la personne de terrain ; la faire
              // attendre n'a pas de sens.
              name: 'Technicien de zone',
              level: 1,
              delayMinutes: 0,
              channels: ['push'],
              users: { create: [{ userId: technician.id }] },
            },
            {
              name: 'Responsable',
              level: 2,
              delayMinutes: 10,
              channels: ['push', 'email'],
              users: { create: [{ userId: admin.id }] },
            },
          ],
        },
      },
    });
  }

  const walid = await prisma.machine.findUnique({ where: { id: WALID_ID } });
  console.log('Seed OK');
  console.log(`  SUPER_ADMIN   ${SUPER_ADMIN_EMAIL} / ${SUPER_ADMIN_PASSWORD}`);
  console.log(`  CLIENT_ADMIN  ${CLIENT_ADMIN_EMAIL} / ${CLIENT_ADMIN_PASSWORD}`);
  console.log(`  TECHNICIAN    ${TECHNICIAN_EMAIL} / ${TECHNICIAN_PASSWORD}`);
  console.log(`  Societe       "${company.name}" (${company.slug})`);
  console.log(`  Machines      walid-01 (matricule business ${walid?.matricule})`);
  console.log(`                mode ${walid?.learningMode} — un defaut produit un ordre`);
  console.log(`  Escalade      "Escalade walid-01" — N1 technicien (0 min), N2 admin (10 min)`);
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

-- RBAC v2 — roles nommes dynamiques.
--
-- PHASE « EXPAND » d'un expand/contract. La colonne `User.role` est CONSERVEE :
--   * elle ne decide plus d'aucune autorisation (les guards lisent desormais
--     `AccessRole.permissions`) ;
--   * elle reste l'ancre d'ISOLATION que TenantPrisma, la passerelle temps reel
--     et le narrowing technicien lisent ;
--   * elle est l'ancre de retour arriere : revenir coute un `git revert`, pas
--     une restauration de dump.
-- Sa suppression sera une migration M2 distincte, apres verification reelle.
--
-- TABLE `AccessRole` ET NON `Role` : Postgres refuse une table `Role` tant que
-- l'enum du meme nom existe (une table cree implicitement un type homonyme —
-- erreur 42710). La premiere version de cette migration a echoue dessus, sur
-- une copie des donnees reelles, sans rien abimer.
--
-- GARDE-FOU : le backfill est suivi d'un controle qui FAIT ECHOUER la migration
-- si un seul compte se retrouve sans role. Une migration d'autorisation qui
-- reussit a moitie est pire que celle qui echoue.
--
-- NOTE. `prisma migrate diff` proposait trois DROP INDEX (DowntimeThreshold /
-- EscalationRule / KnowledgeBase _companyId_idx) : derive PREEXISTANTE du lot
-- escalade, sans rapport avec le RBAC. Exclus.

-- CreateEnum
CREATE TYPE "DataScope" AS ENUM ('PLATFORM', 'COMPANY', 'ASSIGNED_ONLY');




-- AlterTable
ALTER TABLE "User" ADD COLUMN     "roleId" TEXT;

-- CreateTable
CREATE TABLE "AccessRole" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "companyId" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "scopeKind" "DataScope" NOT NULL DEFAULT 'COMPANY',
    "permissions" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AccessAccessRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoleAuditLog" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "actorEmail" TEXT NOT NULL,
    "companyId" TEXT,
    "targetRoleId" TEXT,
    "targetRoleName" TEXT,
    "targetUserId" TEXT,
    "targetUserEmail" TEXT,
    "before" JSONB,
    "after" JSONB,

    CONSTRAINT "RoleAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AccessAccessRole_slug_key" ON "AccessRole"("slug");

-- CreateIndex
CREATE INDEX "AccessAccessRole_companyId_idx" ON "AccessRole"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "AccessAccessRole_companyId_name_key" ON "AccessRole"("companyId", "name");

-- CreateIndex
CREATE INDEX "RoleAuditLog_companyId_at_idx" ON "RoleAuditLog"("companyId", "at");

-- CreateIndex
CREATE INDEX "RoleAuditLog_at_idx" ON "RoleAuditLog"("at");

-- AddForeignKey
-- RESTRICT et non SET NULL : supprimer un role porte viderait silencieusement
-- le `roleId` de ses titulaires, qui se retrouveraient sans aucun droit et ne
-- le decouvriraient qu'au premier refus. La base refuse donc, en plus du
-- controle applicatif qui, lui, explique quoi faire.
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "AccessRole"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccessRole" ADD CONSTRAINT "AccessRole_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------------------
-- Seed des 5 roles systeme.
--
-- Listes GENEREES depuis `src/rbac/permissions.catalog.ts`, non recopiees :
-- 59 cles transcrites a la main divergeraient du code.
--
-- Elles reproduisent EXACTEMENT les droits d'avant la bascule — y compris les
-- quatre permissions ouvertes par simple omission d'un `@Roles`
-- (escalation:manage, plannedstop:create, plannedstop:delete, knowledge:delete).
-- Personne ne perd ni ne gagne un droit ce jour-la ; l'interface les signale et
-- permet de les retirer en un clic.
--
-- Au demarrage, le serveur RESYNCHRONISE ces lignes depuis le code : elles ne
-- peuvent pas deriver, et une permission ajoutee au catalogue arrive
-- automatiquement chez SUPER_ADMIN.
-- ---------------------------------------------------------------------------

INSERT INTO "AccessRole" ("id","slug","name","description","companyId","isSystem","scopeKind","permissions","createdAt","updatedAt")
VALUES
  (gen_random_uuid(), 'super_admin', 'Super Admin', 'Propriétaire de la plateforme. Voit et administre toutes les sociétés.', NULL, true, 'PLATFORM', ARRAY['company:read', 'company:create', 'company:update', 'company:rotate-enrollment-token', 'jetson:create', 'jetson:delete', 'jetson:allocate', 'jetson:adopt', 'jetson:read-detected', 'auditlog:read-platform', 'zone:read', 'zone:create', 'zone:update', 'zone:delete', 'machine:read', 'machine:create', 'machine:update', 'machine:delete', 'machine:bind-zone', 'machine:assign-technician', 'machine:sleep', 'machine:reset', 'jetson:read', 'jetson:update', 'jetson:bind-machine', 'jetson:command', 'event:read', 'event:create', 'ticket:read', 'ticket:create', 'ticket:update', 'ticket:assign', 'ticket:close', 'ticket:verify', 'reinforcement:request', 'reinforcement:respond', 'escalation:read', 'escalation:manage', 'escalation:trigger', 'plannedstop:read', 'plannedstop:create', 'plannedstop:delete', 'knowledge:read', 'knowledge:create', 'knowledge:update', 'knowledge:delete', 'knowledge:validate', 'user:read', 'user:create', 'user:update', 'user:delete', 'role:read', 'role:manage', 'role:assign', 'auditlog:read', 'analytics:read', 'systemhealth:read', 'learning:manage', 'upload:create']::text[], NOW(), NOW()),
  (gen_random_uuid(), 'client_admin', 'Admin usine', 'Administre sa société : machines, zones, boîtiers, personnel et réglages.', NULL, true, 'COMPANY', ARRAY['zone:read', 'zone:create', 'zone:update', 'zone:delete', 'machine:read', 'machine:create', 'machine:update', 'machine:delete', 'machine:bind-zone', 'machine:assign-technician', 'machine:sleep', 'machine:reset', 'jetson:read', 'jetson:update', 'jetson:bind-machine', 'jetson:command', 'event:read', 'event:create', 'ticket:read', 'ticket:create', 'ticket:update', 'ticket:assign', 'ticket:close', 'ticket:verify', 'reinforcement:request', 'reinforcement:respond', 'escalation:read', 'escalation:manage', 'escalation:trigger', 'plannedstop:read', 'plannedstop:create', 'plannedstop:delete', 'knowledge:read', 'knowledge:create', 'knowledge:update', 'knowledge:delete', 'knowledge:validate', 'user:read', 'user:create', 'user:update', 'user:delete', 'role:read', 'role:manage', 'role:assign', 'auditlog:read', 'analytics:read', 'systemhealth:read', 'learning:manage', 'upload:create']::text[], NOW(), NOW()),
  (gen_random_uuid(), 'supervisor', 'Superviseur', 'Suit la production et les interventions de sa société.', NULL, true, 'COMPANY', ARRAY['zone:read', 'machine:read', 'machine:sleep', 'event:read', 'event:create', 'ticket:read', 'ticket:create', 'ticket:update', 'ticket:assign', 'ticket:close', 'ticket:verify', 'reinforcement:request', 'reinforcement:respond', 'escalation:read', 'escalation:trigger', 'plannedstop:read', 'knowledge:read', 'knowledge:create', 'knowledge:update', 'knowledge:validate', 'user:read', 'analytics:read', 'systemhealth:read', 'upload:create', 'escalation:manage', 'plannedstop:create', 'plannedstop:delete', 'knowledge:delete']::text[], NOW(), NOW()),
  (gen_random_uuid(), 'controller', 'Contrôleur', 'Suit la production et les interventions de sa société.', NULL, true, 'COMPANY', ARRAY['zone:read', 'machine:read', 'machine:sleep', 'event:read', 'event:create', 'ticket:read', 'ticket:create', 'ticket:update', 'ticket:assign', 'ticket:close', 'ticket:verify', 'reinforcement:request', 'reinforcement:respond', 'escalation:read', 'escalation:trigger', 'plannedstop:read', 'knowledge:read', 'knowledge:create', 'knowledge:update', 'knowledge:validate', 'user:read', 'analytics:read', 'systemhealth:read', 'upload:create', 'escalation:manage', 'plannedstop:create', 'plannedstop:delete', 'knowledge:delete']::text[], NOW(), NOW()),
  (gen_random_uuid(), 'technician', 'Technicien', 'Intervient sur les machines qui lui sont assignées.', NULL, true, 'ASSIGNED_ONLY', ARRAY['zone:read', 'machine:read', 'machine:sleep', 'event:read', 'event:create', 'ticket:read', 'ticket:create', 'ticket:update', 'ticket:assign', 'ticket:close', 'ticket:verify', 'reinforcement:request', 'reinforcement:respond', 'escalation:read', 'escalation:trigger', 'plannedstop:read', 'knowledge:read', 'knowledge:create', 'knowledge:update', 'knowledge:validate', 'user:read', 'analytics:read', 'systemhealth:read', 'upload:create', 'escalation:manage', 'plannedstop:create', 'plannedstop:delete', 'knowledge:delete']::text[], NOW(), NOW())
ON CONFLICT ("slug") DO NOTHING;

-- Chaque compte rejoint le role systeme correspondant a son enum.
UPDATE "User" u
SET "roleId" = r.id
FROM "AccessRole" r
WHERE r."isSystem" = true
  AND r.slug = lower(u.role::text)
  AND u."roleId" IS NULL;

-- La migration echoue et s'annule si un compte reste sans role.
DO $$
DECLARE orphelins INT;
BEGIN
  SELECT COUNT(*) INTO orphelins FROM "User" WHERE "roleId" IS NULL;
  IF orphelins > 0 THEN
    RAISE EXCEPTION 'Backfill RBAC incomplet : % compte(s) sans role. Migration annulee.', orphelins;
  END IF;
END $$;

-- ============================================================================
-- Multi-tenant RBAC : Company / Zone / MachineTechnician + matricule
--
-- Migration ECRITE A LA MAIN (le SQL genere par `prisma migrate diff` echoue
-- sur une base peuplee : il ajoute Machine.companyId et Machine.matricule en
-- NOT NULL sans backfill, et son type-swap d'enum casse sur les lignes ADMIN).
--
-- Garanties :
--   * aucune donnee existante n'est supprimee ;
--   * Machine.zone (texte) est CONSERVEE — escalation.service la matche par
--     egalite de chaine et analytics filtre dessus ;
--   * les libelles de zone existants sont PROMUS en lignes Zone et rattaches
--     via Machine.zoneId ;
--   * les utilisateurs ADMIN deviennent CLIENT_ADMIN.
--
-- Toutes les lignes existantes sont rattachees a une societe par defaut
-- (slug `default`). Son `name` est reconcilie ensuite par prisma/seed.ts
-- depuis DEFAULT_COMPANY_NAME — le SQL de migration ne peut pas lire l'env.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Company + societe par defaut
-- ----------------------------------------------------------------------------
CREATE TABLE "Company" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "enrollmentToken" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

INSERT INTO "Company" ("id", "name", "slug", "enrollmentToken", "isActive", "createdAt", "updatedAt")
VALUES (
    gen_random_uuid()::text,
    'Default Company',
    'default',
    gen_random_uuid()::text,
    true,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
);

-- ----------------------------------------------------------------------------
-- 2. Enum Role : + SUPER_ADMIN / CLIENT_ADMIN, - ADMIN
--
-- La sequence "ALTER TYPE ADD VALUE puis UPDATE" est impossible ici : Postgres
-- interdit d'utiliser une valeur d'enum fraichement ajoutee dans la meme
-- transaction, et Prisma execute chaque migration dans une transaction. On
-- fait donc le type-swap en un seul passage, en remappant ADMIN -> CLIENT_ADMIN
-- directement dans la clause USING. Atomique et transaction-safe.
--
-- Les DEUX colonnes typees Role sont couvertes : User.role et
-- DowntimeThreshold.notifyRoles (Role[]).
-- ----------------------------------------------------------------------------
CREATE TYPE "Role_new" AS ENUM ('SUPER_ADMIN', 'CLIENT_ADMIN', 'SUPERVISOR', 'CONTROLLER', 'TECHNICIAN');

ALTER TABLE "User" ALTER COLUMN "role" DROP DEFAULT;

ALTER TABLE "User" ALTER COLUMN "role" TYPE "Role_new"
    USING (CASE WHEN "role"::text = 'ADMIN' THEN 'CLIENT_ADMIN' ELSE "role"::text END)::"Role_new";

-- array_replace plutot qu'un unnest/ARRAY(SELECT …) : Postgres interdit les
-- sous-requetes dans la clause USING d'un ALTER COLUMN TYPE.
ALTER TABLE "DowntimeThreshold" ALTER COLUMN "notifyRoles" TYPE "Role_new"[]
    USING array_replace("notifyRoles"::text[], 'ADMIN', 'CLIENT_ADMIN')::"Role_new"[];

ALTER TYPE "Role" RENAME TO "Role_old";
ALTER TYPE "Role_new" RENAME TO "Role";
DROP TYPE "Role_old";

ALTER TABLE "User" ALTER COLUMN "role" SET DEFAULT 'TECHNICIAN';

-- ----------------------------------------------------------------------------
-- 3. User.companyId — reste NULLABLE (NULL <=> SUPER_ADMIN)
-- ----------------------------------------------------------------------------
ALTER TABLE "User" ADD COLUMN "companyId" TEXT;

UPDATE "User"
SET "companyId" = (SELECT "id" FROM "Company" WHERE "slug" = 'default')
WHERE "role" <> 'SUPER_ADMIN';

ALTER TABLE "User" ADD CONSTRAINT "User_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 4. Machine.companyId — backfill puis NOT NULL
-- ----------------------------------------------------------------------------
ALTER TABLE "Machine" ADD COLUMN "companyId" TEXT;

UPDATE "Machine"
SET "companyId" = (SELECT "id" FROM "Company" WHERE "slug" = 'default');

ALTER TABLE "Machine" ALTER COLUMN "companyId" SET NOT NULL;

ALTER TABLE "Machine" ADD CONSTRAINT "Machine_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 5. Zone — promotion des libelles Machine.zone existants
--    Machine.zone (texte) est CONSERVEE et reste la source de verite pour
--    l'escalade / analytics tant que le lot suivant ne l'aura pas retiree.
-- ----------------------------------------------------------------------------
CREATE TABLE "Zone" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Zone_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Zone_companyId_name_key" ON "Zone"("companyId", "name");

ALTER TABLE "Zone" ADD CONSTRAINT "Zone_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Zone" ("id", "name", "companyId", "createdAt", "updatedAt")
SELECT
    gen_random_uuid()::text,
    m."zone",
    m."companyId",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM (SELECT DISTINCT "zone", "companyId" FROM "Machine" WHERE "zone" <> '') AS m;

ALTER TABLE "Machine" ADD COLUMN "zoneId" TEXT;

UPDATE "Machine" m
SET "zoneId" = z."id"
FROM "Zone" z
WHERE z."name" = m."zone" AND z."companyId" = m."companyId";

ALTER TABLE "Machine" ADD CONSTRAINT "Machine_zoneId_fkey"
    FOREIGN KEY ("zoneId") REFERENCES "Zone"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 6. Machine.matricule (UUID frais, immuable) + lastKnownIp
--
--    matricule est un UUID NEUF, volontairement different de Machine.id : les
--    Jetson devront etre reflashes. La resolution MQTT reste inchangee dans ce
--    lot (cf. mqtt-gateway.service.ts) pour ne pas couper la telemetrie des
--    Jetson non reflashes.
--
--    lastKnownIp est initialise depuis config->>'jetsonIp' : simple attribut
--    mutable, il ne sert JAMAIS d'identifiant ni de lien.
-- ----------------------------------------------------------------------------
ALTER TABLE "Machine" ADD COLUMN "matricule" TEXT;
ALTER TABLE "Machine" ADD COLUMN "lastKnownIp" TEXT;

UPDATE "Machine" SET "matricule" = gen_random_uuid()::text WHERE "matricule" IS NULL;

UPDATE "Machine"
SET "lastKnownIp" = "config"->>'jetsonIp'
WHERE "config" IS NOT NULL AND "config"->>'jetsonIp' IS NOT NULL;

ALTER TABLE "Machine" ALTER COLUMN "matricule" SET NOT NULL;

CREATE UNIQUE INDEX "Machine_matricule_key" ON "Machine"("matricule");

-- ----------------------------------------------------------------------------
-- 7. MachineTechnician (many-to-many machine <-> technicien)
-- ----------------------------------------------------------------------------
CREATE TABLE "MachineTechnician" (
    "machineId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MachineTechnician_pkey" PRIMARY KEY ("machineId","userId")
);

ALTER TABLE "MachineTechnician" ADD CONSTRAINT "MachineTechnician_machineId_fkey"
    FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "MachineTechnician" ADD CONSTRAINT "MachineTechnician_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

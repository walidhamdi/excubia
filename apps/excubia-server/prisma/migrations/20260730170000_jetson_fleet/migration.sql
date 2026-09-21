-- ============================================================================
-- Flotte Jetson : le boitier edge devient une entite deplacable, distincte de
-- la Machine.
--
-- Migration ECRITE A LA MAIN. Le SQL genere par `prisma migrate diff` detruit
-- les donnees : il supprime `Machine.lastKnownIp` et la table `PendingDevice`
-- sans les reporter, et ajoute `JetsonHeartbeat.jetsonId` en NOT NULL sans
-- backfill.
--
-- DECISION STRUCTURANTE — `Jetson.matricule` = l'ancien `Machine.id`.
--
--   Les boitiers en service portent aujourd'hui `Machine.id`, PAS
--   `Machine.matricule` : l'edge stocke `result.get("id")` au moment de
--   l'enrolement (app.py) et le mot « matricule » n'apparait nulle part dans
--   son code. La preuve en base : le Jetson reel de walid-01 s'auto-declare
--   `2ea5a4dd-…`, qui est son `Machine.id`, alors que son matricule vaut
--   `4893cd0b-…`.
--
--   Prendre `Machine.matricule` comme identite device aurait donc impose un
--   reflash de toute la flotte avant la moindre resolution stricte. Prendre
--   `Machine.id` — deja present sur chaque appareil — rend le reflash INUTILE.
--
-- Garanties : aucune donnee perdue. `Machine.lastKnownIp` est reporte sur le
-- Jetson avant suppression, les lignes `PendingDevice` deviennent des Jetson
-- (allouees ou en pool), et chaque heartbeat est rattache a son boitier.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. La table Jetson
-- ----------------------------------------------------------------------------
CREATE TABLE "Jetson" (
    "id" TEXT NOT NULL,
    "matricule" TEXT NOT NULL,
    "label" TEXT,
    "companyId" TEXT,
    "machineId" TEXT,
    "lastKnownIp" TEXT,
    "lastHeartbeatAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "source" TEXT NOT NULL DEFAULT 'manual',
    "raw" JSONB,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Jetson_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Jetson_matricule_key" ON "Jetson"("matricule");
-- Unique : une machine ne peut etre surveillee que par un seul boitier.
CREATE UNIQUE INDEX "Jetson_machineId_key" ON "Jetson"("machineId");
CREATE INDEX "Jetson_companyId_idx" ON "Jetson"("companyId");

ALTER TABLE "Jetson" ADD CONSTRAINT "Jetson_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Jetson" ADD CONSTRAINT "Jetson_machineId_fkey"
    FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 2. Un Jetson pour chaque machine ayant REELLEMENT servi de device
--
--    Le critere est factuel — IP connue, heartbeat recu, ou appareil detecte
--    sur le reseau — et non « toute machine ». Fabriquer un boitier pour une
--    machine qui n'en a jamais eu inventerait du materiel inexistant.
--
--    Le boitier est cree deja ALLOUE a la societe de la machine et BINDE sur
--    elle : l'existant bascule sans rupture, chaque machine garde « son »
--    Jetson, desormais detachable.
-- ----------------------------------------------------------------------------
INSERT INTO "Jetson" (
    "id", "matricule", "label", "companyId", "machineId",
    "lastKnownIp", "source", "firstSeenAt", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    m."id",                       -- <= l'identite deja flashee sur l'appareil
    m."name",
    m."companyId",                -- allocation
    m."id",                       -- binding
    m."lastKnownIp",
    'migration',
    COALESCE(m."createdAt", CURRENT_TIMESTAMP),
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "Machine" m
WHERE m."lastKnownIp" IS NOT NULL
   OR EXISTS (SELECT 1 FROM "JetsonHeartbeat" h WHERE h."machineId" = m."id")
   OR EXISTS (SELECT 1 FROM "PendingDevice" p WHERE p."deviceId" = m."id");

-- ----------------------------------------------------------------------------
-- 3. Enrichissement depuis PendingDevice pour les boitiers deja crees
--    (presence reseau, source de detection, config brute).
-- ----------------------------------------------------------------------------
UPDATE "Jetson" j
SET "lastSeenAt"  = p."lastSeenAt",
    "source"      = p."source",
    "raw"         = p."raw",
    "firstSeenAt" = LEAST(j."firstSeenAt", p."firstSeenAt"),
    -- L'IP vue par la sonde reseau est plus recente que celle de l'enrolement.
    "lastKnownIp" = COALESCE(p."ip", j."lastKnownIp"),
    "label"       = COALESCE(j."label", p."name")
FROM "PendingDevice" p
WHERE p."deviceId" = j."matricule";

-- ----------------------------------------------------------------------------
-- 4. Les PendingDevice sans machine correspondante deviennent des Jetson du
--    POOL PLATEFORME (companyId NULL) : c'est exactement ce que « pending »
--    signifiait — un boitier vu sur le reseau, pas encore attribue.
-- ----------------------------------------------------------------------------
INSERT INTO "Jetson" (
    "id", "matricule", "label", "companyId", "machineId",
    "lastKnownIp", "lastSeenAt", "source", "raw", "firstSeenAt", "createdAt", "updatedAt"
)
SELECT
    gen_random_uuid()::text,
    p."deviceId",
    p."name",
    p."linkedCompanyId",          -- generalement NULL => pool plateforme
    NULL,                          -- jamais binde : aucune machine ne le reclame
    p."ip",
    p."lastSeenAt",
    p."source",
    p."raw",
    p."firstSeenAt",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "PendingDevice" p
WHERE NOT EXISTS (SELECT 1 FROM "Jetson" j WHERE j."matricule" = p."deviceId");

-- ----------------------------------------------------------------------------
-- 5. Le heartbeat suit le BOITIER, plus la machine
--
--    C'est un fait de device (CPU, temperature, uptime) : il doit accompagner
--    le boitier quand on le remonte sur une autre machine. Colonne ajoutee en
--    nullable, remplie par jointure, puis verrouillee.
-- ----------------------------------------------------------------------------
ALTER TABLE "JetsonHeartbeat" ADD COLUMN "jetsonId" TEXT;

UPDATE "JetsonHeartbeat" h
SET "jetsonId" = j."id"
FROM "Jetson" j
WHERE j."machineId" = h."machineId";

-- Report de la derniere date de heartbeat sur le boitier, qui la porte
-- desormais pour le calcul du statut en ligne / hors ligne.
UPDATE "Jetson" j
SET "lastHeartbeatAt" = h."lastSeenAt"
FROM "JetsonHeartbeat" h
WHERE h."jetsonId" = j."id";

-- L'etape 2 cree un Jetson pour TOUTE machine ayant un heartbeat : aucune
-- ligne ne peut donc rester orpheline. Le garde-fou echoue bruyamment plutot
-- que de laisser passer une perte silencieuse.
DO $$
DECLARE orphelins INTEGER;
BEGIN
    SELECT COUNT(*) INTO orphelins FROM "JetsonHeartbeat" WHERE "jetsonId" IS NULL;
    IF orphelins > 0 THEN
        RAISE EXCEPTION 'Migration interrompue : % heartbeat(s) sans Jetson correspondant', orphelins;
    END IF;
END $$;

ALTER TABLE "JetsonHeartbeat" DROP CONSTRAINT "JetsonHeartbeat_machineId_fkey";
DROP INDEX "JetsonHeartbeat_machineId_key";
ALTER TABLE "JetsonHeartbeat" DROP COLUMN "machineId";
ALTER TABLE "JetsonHeartbeat" ALTER COLUMN "jetsonId" SET NOT NULL;

CREATE UNIQUE INDEX "JetsonHeartbeat_jetsonId_key" ON "JetsonHeartbeat"("jetsonId");
ALTER TABLE "JetsonHeartbeat" ADD CONSTRAINT "JetsonHeartbeat_jetsonId_fkey"
    FOREIGN KEY ("jetsonId") REFERENCES "Jetson"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ----------------------------------------------------------------------------
-- 6. L'IP quitte la Machine : elle decrit un device, pas un equipement.
--    Deja reportee sur le Jetson a l'etape 2.
-- ----------------------------------------------------------------------------
ALTER TABLE "Machine" DROP COLUMN "lastKnownIp";

-- ----------------------------------------------------------------------------
-- 7. PendingDevice disparait : ses lignes sont devenues des Jetson.
--    Un boitier « en attente » est desormais un Jetson sans societe.
-- ----------------------------------------------------------------------------
DROP TABLE "PendingDevice";

-- Temps d'arret machine : l'histoire des etats, et le motif de chaque arret.
--
-- ⚠️ CETTE MIGRATION N'A PAS ETE APPLIQUEE. Generee en lecture seule par
-- `prisma migrate diff` contre la base de developpement. L'appliquer est une
-- decision explicite :
--     npx prisma migrate deploy      # verifier DATABASE_URL AVANT
--
-- `ALTER TYPE "SensorType" ADD VALUE 'MACHINE_STATE'` est IRREVERSIBLE : on ne
-- retire pas une valeur d'un enum PostgreSQL. Admise dans une transaction
-- depuis PG12 tant que la valeur n'est pas UTILISEE dans la meme transaction,
-- ce qui est le cas ici.
--
-- ADDITIF : aucune table existante n'est modifiee, aucune colonne retiree. Le
-- detecteur et le parc se comportent exactement comme avant si la table reste
-- vide.

-- CreateEnum
CREATE TYPE "MachineStateCategory" AS ENUM ('RUNNING', 'IDLE', 'ERROR', 'PLANNED_STOP', 'SLEEP', 'TELEMETRY_LOSS');

-- CreateEnum
CREATE TYPE "StopReasonSource" AS ENUM ('PLANNED_STOP', 'SLEEP', 'TECHNICIAN', 'INHERITED', 'UNRESOLVED');
ALTER TYPE "SensorType" ADD VALUE IF NOT EXISTS 'MACHINE_STATE';

-- CreateTable
CREATE TABLE "MachineStateSpan" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "category" "MachineStateCategory" NOT NULL,
    "rawStatus" "MachineStatus" NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),
    "durationSec" INTEGER,
    "reasonSource" "StopReasonSource",
    "reasonCode" TEXT,
    "reasonText" TEXT,
    "reasonAt" TIMESTAMP(3),
    "plannedStopId" TEXT,
    "validationRequestId" TEXT,
    "openedBy" TEXT NOT NULL,
    "closedByRecovery" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MachineStateSpan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MachineStateSpan_validationRequestId_key" ON "MachineStateSpan"("validationRequestId");

-- CreateIndex
CREATE INDEX "MachineStateSpan_machineId_startedAt_idx" ON "MachineStateSpan"("machineId", "startedAt");

-- CreateIndex
CREATE INDEX "MachineStateSpan_companyId_category_startedAt_idx" ON "MachineStateSpan"("companyId", "category", "startedAt");

-- CreateIndex
CREATE INDEX "MachineStateSpan_machineId_endedAt_idx" ON "MachineStateSpan"("machineId", "endedAt");

-- AddForeignKey
ALTER TABLE "MachineStateSpan" ADD CONSTRAINT "MachineStateSpan_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MachineStateSpan" ADD CONSTRAINT "MachineStateSpan_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- ⚠️ NOTE — CE QUI SUIT N'EST PAS EXPRIMABLE EN PRISMA.
--
-- Prisma ne sait declarer ni index PARTIEL ni contrainte CHECK. Ces objets ne
-- vivent QUE dans ce fichier. CONSEQUENCE A CONNAITRE : chaque
-- `prisma migrate dev` proposera de les SUPPRIMER, et il faut retirer ce
-- DROP a la main de la migration generee. Meme traitement que
-- `ValidationRequest_open_episode_key` et les trois index de l'escalade.
-- ============================================================================

-- UNE SEULE PERIODE OUVERTE PAR MACHINE, garanti par la base.
--
-- Le registre en memoire ne survit pas a un redemarrage ; s'il etait la seule
-- garantie, une reprise en plein arret ouvrirait une SECONDE periode courante
-- et toute somme compterait ce temps deux fois. C'est aussi ce qui rend
-- `open()` idempotent : la seconde tentative recoit un P2002 et rend la
-- periode deja ouverte, au lieu d'en creer une jumelle.
CREATE UNIQUE INDEX "MachineStateSpan_open_key"
  ON "MachineStateSpan" ("machineId") WHERE "endedAt" IS NULL;

-- UNE PERIODE NE PEUT PAS FINIR AVANT DE COMMENCER.
--
-- Sans cette contrainte, une derive d'horloge entre le noeud et la base
-- produit une duree NEGATIVE, qui SOUSTRAIT du temps au total au lieu d'en
-- ajouter. L'erreur est alors invisible : le total reste plausible, juste
-- faux, et rien ne signale laquelle des lignes l'a fausse.
ALTER TABLE "MachineStateSpan"
  ADD CONSTRAINT "MachineStateSpan_interval_chk"
  CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");

ALTER TABLE "MachineStateSpan"
  ADD CONSTRAINT "MachineStateSpan_duration_chk"
  CHECK ("durationSec" IS NULL OR "durationSec" >= 0);

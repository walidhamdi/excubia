-- Scoring ML : baseline gelee par machine, et le flux de scores par fenetre.
--
-- ⚠️ CETTE MIGRATION N'A PAS ETE APPLIQUEE. Elle a ete generee en lecture seule
-- par `prisma migrate diff` contre la base de developpement. L'appliquer est
-- une decision explicite :
--     npx prisma migrate deploy      # verifier DATABASE_URL AVANT
--
-- `ALTER TYPE ... ADD VALUE` est IRREVERSIBLE : on ne retire pas une valeur
-- d'un enum PostgreSQL. Depuis PG12 elle est admise dans une transaction tant
-- que la valeur n'est pas UTILISEE dans la meme transaction — ce qui est le
-- cas ici, les deux tables ayant `DEFAULT 'CURRENT'`. Si une version future de
-- Prisma refusait malgre tout, scinder cette migration en deux.
--
-- Les deux tables sont ADDITIVES : aucune table existante n'est touchee, aucune
-- colonne n'est retiree, et le detecteur a seuils continue exactement comme
-- avant si on ne les remplit jamais.

-- AlterEnum
ALTER TYPE "SensorType" ADD VALUE 'ML_CURRENT';

-- CreateTable
CREATE TABLE "MlBaseline" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "sensorType" "SensorType" NOT NULL DEFAULT 'CURRENT',
    "mean" DOUBLE PRECISION NOT NULL,
    "std" DOUBLE PRECISION NOT NULL,
    "nWindows" INTEGER NOT NULL,
    "computedFrom" TIMESTAMP(3) NOT NULL,
    "computedTo" TIMESTAMP(3) NOT NULL,
    "modelVersion" TEXT NOT NULL,
    "frozenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MlBaseline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MlWindowScore" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "sensorType" "SensorType" NOT NULL DEFAULT 'CURRENT',
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3) NOT NULL,
    "nPoints" INTEGER NOT NULL,
    "mean" DOUBLE PRECISION NOT NULL,
    "std" DOUBLE PRECISION NOT NULL,
    "min" DOUBLE PRECISION NOT NULL,
    "max" DOUBLE PRECISION NOT NULL,
    "range" DOUBLE PRECISION NOT NULL,
    "slope" DOUBLE PRECISION NOT NULL,
    "deviation" DOUBLE PRECISION NOT NULL,
    "deltaLag1" DOUBLE PRECISION NOT NULL,
    "anomalyScore" DOUBLE PRECISION,
    "threshold" DOUBLE PRECISION,
    "alert" BOOLEAN,
    "modelVersion" TEXT,
    "baselineMean" DOUBLE PRECISION NOT NULL,
    "baselineStd" DOUBLE PRECISION NOT NULL,
    "mode" TEXT NOT NULL,
    "eventId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MlWindowScore_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MlBaseline_machineId_sensorType_modelVersion_key" ON "MlBaseline"("machineId", "sensorType", "modelVersion");

-- CreateIndex
CREATE INDEX "MlWindowScore_machineId_windowStart_idx" ON "MlWindowScore"("machineId", "windowStart");

-- CreateIndex
CREATE INDEX "MlWindowScore_companyId_alert_windowStart_idx" ON "MlWindowScore"("companyId", "alert", "windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "MlWindowScore_machineId_sensorType_windowStart_modelVersion_key" ON "MlWindowScore"("machineId", "sensorType", "windowStart", "modelVersion");

-- AddForeignKey
ALTER TABLE "MlBaseline" ADD CONSTRAINT "MlBaseline_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MlWindowScore" ADD CONSTRAINT "MlWindowScore_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;


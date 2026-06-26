-- CreateEnum
CREATE TYPE "LearningMode" AS ENUM ('SHADOW', 'VALIDATION', 'ACTIVE');

-- CreateEnum
CREATE TYPE "FeedbackType" AS ENUM ('TRUE_POSITIVE', 'FALSE_POSITIVE_SENSOR', 'FALSE_POSITIVE_STOP', 'FALSE_POSITIVE_ENV', 'FALSE_POSITIVE_OTHER', 'PREVENTIVE');

-- AlterTable
ALTER TABLE "KnowledgeBase" ADD COLUMN     "lastValidatedAt" TIMESTAMP(3),
ADD COLUMN     "validatedBy" TEXT;

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN     "learningDurationDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "learningMode" "LearningMode" NOT NULL DEFAULT 'SHADOW',
ADD COLUMN     "learningStartedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "shadowCyclesObserved" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "shadowEventsCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sleepAutoWake" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "sleepDurationMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sleepExpectedEndAt" TIMESTAMP(3),
ADD COLUMN     "sleepMode" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sleepReason" TEXT,
ADD COLUMN     "sleepStartedAt" TIMESTAMP(3),
ADD COLUMN     "sleepWokeAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "RepairOrder" ADD COLUMN     "feedbackAt" TIMESTAMP(3),
ADD COLUMN     "feedbackBy" TEXT,
ADD COLUMN     "feedbackComment" TEXT,
ADD COLUMN     "feedbackSubcategory" TEXT,
ADD COLUMN     "feedbackType" "FeedbackType",
ADD COLUMN     "sensorSnapshot" JSONB;

-- CreateTable
CREATE TABLE "JetsonHeartbeat" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "uptimeSeconds" INTEGER NOT NULL DEFAULT 0,
    "cpuTempC" DOUBLE PRECISION,
    "cpuPercent" DOUBLE PRECISION,
    "memoryPercent" DOUBLE PRECISION,
    "camerasConfigured" INTEGER NOT NULL DEFAULT 0,
    "ocrActive" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'online',
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JetsonHeartbeat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JetsonHeartbeat_machineId_key" ON "JetsonHeartbeat"("machineId");

-- AddForeignKey
ALTER TABLE "JetsonHeartbeat" ADD CONSTRAINT "JetsonHeartbeat_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;


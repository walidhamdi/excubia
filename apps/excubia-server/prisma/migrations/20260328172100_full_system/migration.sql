/*
  Warnings:

  - You are about to drop the `Escalation` table. If the table is not empty, all the data it contains will be lost.

*/
-- CreateEnum
CREATE TYPE "ReinforcementStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED', 'NO_RESPONSE', 'ESCALATED');

-- CreateEnum
CREATE TYPE "PlannedStopType" AS ENUM ('SHIFT_CHANGE', 'BREAK', 'PREVENTIVE', 'PRODUCTION_CHANGE', 'CALIBRATION', 'WEEKEND', 'CUSTOM');

-- AlterEnum
ALTER TYPE "MachineStatus" ADD VALUE 'PLANNED_STOP';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketStatus" ADD VALUE 'VERIFIED';
ALTER TYPE "TicketStatus" ADD VALUE 'REOPENED';

-- DropForeignKey
ALTER TABLE "Escalation" DROP CONSTRAINT "Escalation_ticketId_fkey";

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "actionTaken" TEXT,
ADD COLUMN     "inconsistencyDetails" TEXT,
ADD COLUMN     "inconsistencyDetected" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "observationEndAt" TIMESTAMP(3),
ADD COLUMN     "partsUsed" TEXT[],
ADD COLUMN     "reopenReason" TEXT,
ADD COLUMN     "reopenedAt" TIMESTAMP(3),
ADD COLUMN     "reportAudio" TEXT,
ADD COLUMN     "verificationDetails" JSONB,
ADD COLUMN     "verificationStatus" TEXT,
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "skills" TEXT[],
ADD COLUMN     "zone" TEXT;

-- DropTable
DROP TABLE "Escalation";

-- CreateTable
CREATE TABLE "EscalationRule" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "zone" TEXT,
    "machineType" TEXT,
    "brand" TEXT,
    "priority" "TicketPriority",
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscalationRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscalationLevel" (
    "id" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "delayMinutes" INTEGER NOT NULL,
    "channels" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscalationLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscalationLevelUser" (
    "id" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "EscalationLevelUser_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EscalationNotification" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "levelId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),
    "responded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "EscalationNotification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DowntimeAlert" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "minutesDown" INTEGER NOT NULL,
    "notifiedTo" TEXT[],
    "message" TEXT NOT NULL,
    "isPlanned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DowntimeAlert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DowntimeThreshold" (
    "id" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "notifyRoles" "Role"[],
    "notifyUsers" TEXT[],
    "channels" TEXT[],
    "machineType" TEXT,
    "priority" "TicketPriority",
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DowntimeThreshold_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReinforcementRequest" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "requestedById" TEXT NOT NULL,
    "requestedToId" TEXT NOT NULL,
    "message" TEXT,
    "audioUrl" TEXT,
    "status" "ReinforcementStatus" NOT NULL DEFAULT 'PENDING',
    "respondedAt" TIMESTAMP(3),
    "timeoutMinutes" INTEGER NOT NULL DEFAULT 10,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReinforcementRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlannedStop" (
    "id" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "type" "PlannedStopType" NOT NULL,
    "description" TEXT,
    "startAt" TIMESTAMP(3) NOT NULL,
    "endAt" TIMESTAMP(3) NOT NULL,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "recurrence" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlannedStop_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KnowledgeBase" (
    "id" TEXT NOT NULL,
    "errorCode" TEXT NOT NULL,
    "machineType" TEXT,
    "brand" TEXT,
    "title" TEXT NOT NULL,
    "symptoms" TEXT[],
    "causes" TEXT[],
    "solutions" TEXT[],
    "steps" JSONB,
    "avgRepairTime" INTEGER,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "partsNeeded" TEXT[],
    "skillRequired" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "KnowledgeBase_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "EscalationLevel" ADD CONSTRAINT "EscalationLevel_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "EscalationRule"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationLevelUser" ADD CONSTRAINT "EscalationLevelUser_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EscalationLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationNotification" ADD CONSTRAINT "EscalationNotification_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationNotification" ADD CONSTRAINT "EscalationNotification_levelId_fkey" FOREIGN KEY ("levelId") REFERENCES "EscalationLevel"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationNotification" ADD CONSTRAINT "EscalationNotification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DowntimeAlert" ADD CONSTRAINT "DowntimeAlert_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReinforcementRequest" ADD CONSTRAINT "ReinforcementRequest_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReinforcementRequest" ADD CONSTRAINT "ReinforcementRequest_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReinforcementRequest" ADD CONSTRAINT "ReinforcementRequest_requestedToId_fkey" FOREIGN KEY ("requestedToId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlannedStop" ADD CONSTRAINT "PlannedStop_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

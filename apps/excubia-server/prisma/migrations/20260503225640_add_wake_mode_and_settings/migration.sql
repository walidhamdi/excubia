-- CreateEnum
CREATE TYPE "WakeMode" AS ENUM ('NONE', 'PENDING', 'DONE');

-- CreateEnum
CREATE TYPE "WakeMethod" AS ENUM ('ADMIN_DASHBOARD', 'TECH_JETSON', 'TECH_MOBILE', 'AUTO_TIMEOUT', 'AUTO_ACTIVITY', 'ADMIN_EXTEND');

-- CreateEnum
CREATE TYPE "SleepSource" AS ENUM ('ADMIN_DASHBOARD', 'TECH_JETSON', 'TECH_MOBILE');

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN     "sleepStartedBy" TEXT,
ADD COLUMN     "sleepStartedFrom" "SleepSource" DEFAULT 'ADMIN_DASHBOARD',
ADD COLUMN     "wakeBy" TEXT,
ADD COLUMN     "wakeMethod" "WakeMethod",
ADD COLUMN     "wakeMode" "WakeMode" NOT NULL DEFAULT 'NONE',
ADD COLUMN     "wakePendingSince" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'string',
    "category" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedBy" TEXT,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);


-- ============================================================================
-- PendingDevice — Jetson auto-onboarding (slice 1)
--
-- Additive only: a new table for network-detected-but-not-yet-claimed Jetsons.
-- No existing data touched. Safe to `migrate deploy` on a populated base.
-- ============================================================================

CREATE TABLE "PendingDevice" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "name" TEXT,
    "ip" TEXT,
    "reportedMachineId" TEXT,
    "selfRegistered" BOOLEAN NOT NULL DEFAULT false,
    "linkedMachineId" TEXT,
    "linkedCompanyId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'probe',
    "raw" JSONB,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "claimedAt" TIMESTAMP(3),

    CONSTRAINT "PendingDevice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PendingDevice_deviceId_key" ON "PendingDevice"("deviceId");

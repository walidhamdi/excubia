-- CreateTable
CREATE TABLE "VirtualJetson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "matricule" TEXT,
    "mqttHost" TEXT NOT NULL,
    "mqttPort" INTEGER NOT NULL DEFAULT 1883,
    "apiUrl" TEXT NOT NULL,
    "enrollmentSecret" TEXT NOT NULL,
    "heartbeatIntervalMs" INTEGER NOT NULL DEFAULT 30000,
    "status" TEXT NOT NULL DEFAULT 'stopped',
    "lastError" TEXT,
    "lastStartedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "VirtualSensor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jetsonId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "unit" TEXT,
    "publishIntervalMs" INTEGER NOT NULL DEFAULT 5000,
    "baselineMin" REAL NOT NULL DEFAULT 0,
    "baselineMax" REAL NOT NULL DEFAULT 100,
    "noise" REAL NOT NULL DEFAULT 2,
    "anomalyMode" TEXT NOT NULL DEFAULT 'none',
    "anomalyFactor" REAL NOT NULL DEFAULT 3,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VirtualSensor_jetsonId_fkey" FOREIGN KEY ("jetsonId") REFERENCES "VirtualJetson" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "VirtualJetson_matricule_key" ON "VirtualJetson"("matricule");

-- CreateIndex
CREATE INDEX "VirtualSensor_jetsonId_idx" ON "VirtualSensor"("jetsonId");

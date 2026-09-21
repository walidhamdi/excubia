-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_VirtualSensor" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jetsonId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "unit" TEXT,
    "publishIntervalMs" INTEGER NOT NULL DEFAULT 2000,
    "baselineMin" REAL NOT NULL DEFAULT 0,
    "baselineMax" REAL NOT NULL DEFAULT 100,
    "noise" REAL NOT NULL DEFAULT 2,
    "anomalyMode" TEXT NOT NULL DEFAULT 'none',
    "anomalyFactor" REAL NOT NULL DEFAULT 3,
    "faultValue" REAL,
    "faultArmedAt" DATETIME,
    "faultAfterSec" INTEGER NOT NULL DEFAULT 0,
    "faultDurationSec" INTEGER,
    "faultRepeatSec" INTEGER,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "VirtualSensor_jetsonId_fkey" FOREIGN KEY ("jetsonId") REFERENCES "VirtualJetson" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_VirtualSensor" ("anomalyFactor", "anomalyMode", "baselineMax", "baselineMin", "createdAt", "enabled", "faultAfterSec", "faultArmedAt", "faultDurationSec", "faultRepeatSec", "faultValue", "id", "jetsonId", "noise", "publishIntervalMs", "type", "unit", "updatedAt") SELECT "anomalyFactor", "anomalyMode", "baselineMax", "baselineMin", "createdAt", "enabled", "faultAfterSec", "faultArmedAt", "faultDurationSec", "faultRepeatSec", "faultValue", "id", "jetsonId", "noise", "publishIntervalMs", "type", "unit", "updatedAt" FROM "VirtualSensor";
DROP TABLE "VirtualSensor";
ALTER TABLE "new_VirtualSensor" RENAME TO "VirtualSensor";
CREATE INDEX "VirtualSensor_jetsonId_idx" ON "VirtualSensor"("jetsonId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- Memoire AR(1) : le signal cesse d'etre du bruit blanc.
--
-- Deux colonnes, avec valeur par defaut :
--   VirtualSensor.phi  = 0.9  -- coefficient de memoire
--   VirtualJetson.seed = NULL -- graine (null = alea non reproductible)
--
-- DATA-SAFE. La redefinition de table est ce que SQLite impose pour ajouter
-- une colonne NOT NULL avec defaut ; l'INSERT ... SELECT recopie chaque
-- colonne existante nommement, et `phi` prend son defaut sur les lignes
-- existantes. Aucune donnee n'est perdue ni transformee.
--
-- phi = 0 restitue exactement le comportement d'avant ce lot : les capteurs
-- deja configures peuvent donc etre remis en bruit blanc sans migration
-- inverse.

-- AlterTable
ALTER TABLE "VirtualJetson" ADD COLUMN "seed" INTEGER;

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
    "phi" REAL NOT NULL DEFAULT 0.9,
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


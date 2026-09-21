-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_VirtualJetson" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "label" TEXT NOT NULL,
    "matricule" TEXT,
    "mqttHost" TEXT NOT NULL,
    "mqttPort" INTEGER NOT NULL DEFAULT 1883,
    "apiUrl" TEXT NOT NULL,
    "enrollmentSecret" TEXT NOT NULL,
    "heartbeatIntervalMs" INTEGER NOT NULL DEFAULT 5000,
    "status" TEXT NOT NULL DEFAULT 'stopped',
    "lastError" TEXT,
    "lastStartedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_VirtualJetson" ("apiUrl", "createdAt", "enrollmentSecret", "heartbeatIntervalMs", "id", "label", "lastError", "lastStartedAt", "matricule", "mqttHost", "mqttPort", "status", "updatedAt") SELECT "apiUrl", "createdAt", "enrollmentSecret", "heartbeatIntervalMs", "id", "label", "lastError", "lastStartedAt", "matricule", "mqttHost", "mqttPort", "status", "updatedAt" FROM "VirtualJetson";
DROP TABLE "VirtualJetson";
ALTER TABLE "new_VirtualJetson" RENAME TO "VirtualJetson";
CREATE UNIQUE INDEX "VirtualJetson_matricule_key" ON "VirtualJetson"("matricule");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

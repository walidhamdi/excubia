-- VERITE TERRAIN DES PANNES INJECTEES
--
-- ═══ PORTEE ═══
-- SQLite du simulateur UNIQUEMENT (`file:./jetson-simulator.db`).
-- Le Postgres/TimescaleDB d'Excubia n'est ni touche ni atteignable d'ici.
--
-- ═══ DATA-SAFE ═══
-- UNE table neuve, deux index. Aucun `ALTER`, aucune redefinition de table,
-- aucune ligne existante lue ni reecrite. `VirtualJetson` (7 lignes) et
-- `VirtualSensor` (15 lignes) sont intacts.
--
-- Retour arriere : DROP TABLE. Sans perte, puisque rien d'autre n'y touche.
--
-- ═══ POURQUOI UNE TABLE ET NON DES COLONNES SUR VirtualSensor ═══
-- `VirtualSensor` est un EMPLACEMENT au present : une ligne par capteur,
-- ecrasee a chaque rearmement. Un episode est un FAIT au passe. Les confondre
-- est precisement la cause de la perte qu'on corrige : deux pannes ont eu lieu
-- le 7 aout, un seul plan a survecu.
--
-- ═══ AUCUNE CLE ETRANGERE ═══
-- `VirtualSensor` est en `ON DELETE CASCADE` depuis `VirtualJetson`. Une cle
-- etrangere ferait donc disparaitre toute la verite terrain d'un boitier le
-- jour ou on le supprime. Les identifiants sont COPIES ; la ligne est
-- autoportante.

-- CreateTable
CREATE TABLE "FaultInjectionEpisode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jetsonId" TEXT NOT NULL,
    "matricule" TEXT,
    "sensorId" TEXT NOT NULL,
    "sensorType" TEXT NOT NULL,
    "faultMode" TEXT NOT NULL,
    "startedAt" DATETIME NOT NULL,
    "endedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
-- Le chemin de reconstruction : « quelles pannes sur cette machine, quand ? »
CREATE INDEX "FaultInjectionEpisode_matricule_startedAt_idx"
  ON "FaultInjectionEpisode"("matricule", "startedAt");

-- CreateIndex
-- Retrouver les episodes encore ouverts — fermeture a l'arret du runner.
CREATE INDEX "FaultInjectionEpisode_endedAt_idx"
  ON "FaultInjectionEpisode"("endedAt");

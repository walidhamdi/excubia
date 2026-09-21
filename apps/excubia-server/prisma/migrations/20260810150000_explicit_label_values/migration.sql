-- VALEURS D'ETIQUETAGE EXPLICITES
--
-- Les quatre champs structures (`faultType`, `component`, `rootCause`,
-- `actionTaken`) ne doivent plus jamais valoir `null` apres une intervention
-- v2. Un `null` ne distingue pas « examine, indeterminable » de « personne n'a
-- repondu » — deux choses opposees pour un entrainement.
--
-- ═══ DATA-SAFE ═══
-- Une colonne NULLABLE et deux valeurs d'enum. Aucune ligne existante n'est
-- lue, reecrite ni remplie : les enregistrements historiques gardent leurs
-- `null`, qui restent la marque du protocole v1.
--
-- ⚠️ `ALTER TYPE ... ADD VALUE` est IRREVERSIBLE : Postgres ne sait pas retirer
-- une valeur d'enum. Autorise en transaction depuis PG12 tant que la valeur
-- n'est pas UTILISEE dans la meme transaction — ce n'est pas le cas ici.
-- Serveur verifie : PostgreSQL 16.14.

-- AlterEnum
ALTER TYPE "FaultType" ADD VALUE IF NOT EXISTS 'Unknown';
ALTER TYPE "FaultType" ADD VALUE IF NOT EXISTS 'NotApplicable';

-- AlterTable
ALTER TABLE "RepairOrder" ADD COLUMN "rootCause" TEXT;

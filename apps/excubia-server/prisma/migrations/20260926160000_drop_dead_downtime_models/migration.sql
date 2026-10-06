-- Suppression des modeles morts `DowntimeThreshold` / `DowntimeAlert` (EXCUBIA-47).
--
-- ⚠️ CETTE MIGRATION N'A PAS ETE APPLIQUEE. L'appliquer est une decision
-- explicite :
--     npx prisma migrate deploy      # verifier DATABASE_URL AVANT
--
-- POURQUOI : aucun writer de `DowntimeThreshold` (ni endpoint, ni graine), donc
-- `DowntimeAlertsService.checkDowntime` ne trouvait jamais de seuil et
-- n'ecrivait jamais d'alerte. Le temps d'arret reel vit dans `MachineStateSpan`
-- (voir docs/machine-downtime.md). Service, endpoint
-- `GET /escalation/downtime/:ticketId` et relations retires dans le meme lot.
--
-- GARDE-FOU : la migration REFUSE de tourner si l'une des deux tables contient
-- une ligne — un seuil saisi a la main en base serait sinon perdu sans trace.
-- Dans ce cas : exporter les lignes, decider, puis vider la table a la main.
-- Prisma marque alors la migration en echec (P3018) : apres nettoyage,
--     npx prisma migrate resolve --rolled-back 20260926160000_drop_dead_downtime_models
-- puis relancer `migrate deploy`. (Verifie sur base jetable le 2026-09-26.)
--
-- IRREVERSIBLE sans sauvegarde. SQL genere par `prisma migrate diff` (Prisma
-- 6.19.2) : aucun autre objet touche.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "DowntimeThreshold") OR EXISTS (SELECT 1 FROM "DowntimeAlert") THEN
    RAISE EXCEPTION 'EXCUBIA-47 : DowntimeThreshold/DowntimeAlert ne sont pas vides — migration annulee, rien n''a ete supprime.';
  END IF;
END $$;

-- DropForeignKey
ALTER TABLE "DowntimeAlert" DROP CONSTRAINT "DowntimeAlert_ticketId_fkey";

-- DropForeignKey
ALTER TABLE "DowntimeThreshold" DROP CONSTRAINT "DowntimeThreshold_companyId_fkey";

-- DropTable
DROP TABLE "DowntimeAlert";

-- DropTable
DROP TABLE "DowntimeThreshold";

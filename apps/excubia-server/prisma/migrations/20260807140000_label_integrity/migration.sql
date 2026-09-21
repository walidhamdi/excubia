-- INTEGRITE DES ETIQUETTES HUMAINES
--
-- Quatre colonnes de tracabilite, et un index qui fait respecter par la BASE ce
-- qui n'etait garanti que par le chemin d'appel.
--
-- ═══ DATA-SAFE ═══
-- Aucune donnee reecrite, aucun backfill, aucune suppression. Trois colonnes
-- nullables et une avec defaut. Le defaut `v1` est CORRECT PAR DEFINITION pour
-- les lignes existantes : elles ont bien ete recueillies sous le protocole v1
-- (reponse pre-cochee, texte libre). On ne leur invente rien.
--
-- Retour arriere : DROP COLUMN x4, DROP INDEX x1. Sans perte.

-- AlterTable
ALTER TABLE "ValidationRequest" ADD COLUMN "labelSource" TEXT;
ALTER TABLE "ValidationRequest" ADD COLUMN "labelProtocolVersion" TEXT NOT NULL DEFAULT 'v1';
ALTER TABLE "ValidationRequest" ADD COLUMN "labelConflict" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ValidationRequest" ADD COLUMN "conflictingFeedbackType" TEXT;

-- ═══════════════════════════════════════════════════════════════════════════
-- UN EVENEMENT = AU PLUS UNE QUESTION `FAULT_REAL`
-- ═══════════════════════════════════════════════════════════════════════════
--
-- POURQUOI IL FAUT UN INDEX ET PAS UN CONTROLE APPLICATIF. `open()` n'est
-- appele que sur front montant, donc une fois par episode — en theorie. En
-- pratique `FaultEpisodeRegistry` vit EN MEMOIRE : un redemarrage en plein
-- episode le reinitialise, la lecture suivante renvoie `opened`, et une seconde
-- demande nait pour la meme panne physique.
--
-- L'index existant `ValidationRequest_open_episode_key` couvrait ce cas — mais
-- seulement tant que la premiere ligne reste `PENDING` ET `windowEnd IS NULL`.
-- Un technicien qui repond PENDANT que l'episode court fait passer la ligne a
-- `ANSWERED` : l'index la relache, et le doublon redevient possible.
--
-- PARTIEL, pour trois raisons :
--   * `eventId` est nullable — un arret sans evenement n'en a pas ;
--   * `STOP_REASON` n'est pas concerne, il ne porte pas d'etiquette ML ;
--   * un index TOTAL refuserait plusieurs lignes a `eventId` nul, ce qui
--     casserait le chemin `STOP_REASON` entierement.
--
-- Prisma ne sait pas declarer d'index partiel : il vit dans ce fichier SEUL.
-- CONSEQUENCE A CONNAITRE — chaque `prisma migrate dev` proposera un
-- `DROP INDEX "ValidationRequest_fault_real_event_key"` qu'il faut RETIRER A LA
-- MAIN de la migration generee. Meme traitement que `..._open_episode_key`.
--
-- VERIFICATION FAITE AVANT CREATION, sur les deux bases :
--   SELECT "eventId", count(*) FROM "ValidationRequest"
--    WHERE kind='FAULT_REAL' AND "eventId" IS NOT NULL
--    GROUP BY "eventId" HAVING count(*) > 1;
--   -> 0 ligne. L'index passera sans conflit.
CREATE UNIQUE INDEX "ValidationRequest_fault_real_event_key"
  ON "ValidationRequest" ("eventId")
  WHERE kind = 'FAULT_REAL' AND "eventId" IS NOT NULL;

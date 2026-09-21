-- ============================================================================
-- Fin de la fuite inter-tenant : escalade, seuils, base de connaissances et
-- reglages deviennent scopes societe.
--
-- Migration ECRITE A LA MAIN. Le SQL genere ajoute `companyId` en NOT NULL
-- sans backfill, et recree `Setting` en perdant ses lignes.
--
-- CE QUI FUYAIT — le matching d'escalade se fait par EGALITE DE LIBELLE
-- (`EscalationRule.zone === machine.zone`). Deux usines ayant chacune une
-- « Zone A » partageaient donc leurs regles, et la regle `isDefault` d'une
-- usine s'appliquait a toutes les autres. Idem pour les seuils d'arret.
--
-- Toutes les lignes existantes sont rattachees a la societe par defaut
-- (slug `default`) : c'est la seule attribution defendable — l'escalade a ete
-- configuree avant l'existence du multi-tenant, donc pour l'usine d'origine.
--
-- `KnowledgeBase` et `Setting` acceptent `companyId` NULL = valeur PLATEFORME,
-- partagee. Les codes erreur d'une KOMAX sont les memes partout ; les
-- remonter par usine obligerait a les ressaisir.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. EscalationRule — la table au coeur de la fuite
-- ----------------------------------------------------------------------------
ALTER TABLE "EscalationRule" ADD COLUMN "companyId" TEXT;

UPDATE "EscalationRule"
SET "companyId" = (SELECT "id" FROM "Company" WHERE "slug" = 'default');

-- Garde-fou : s'il n'existe aucune societe par defaut, echouer bruyamment
-- plutot que de poser un NOT NULL sur des lignes vides.
DO $$
DECLARE orphelines INTEGER;
BEGIN
    SELECT COUNT(*) INTO orphelines FROM "EscalationRule" WHERE "companyId" IS NULL;
    IF orphelines > 0 THEN
        RAISE EXCEPTION 'Migration interrompue : % regle(s) d''escalade sans societe', orphelines;
    END IF;
END $$;

ALTER TABLE "EscalationRule" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "EscalationRule" ADD CONSTRAINT "EscalationRule_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "EscalationRule_companyId_idx" ON "EscalationRule"("companyId");

-- ----------------------------------------------------------------------------
-- 2. DowntimeThreshold — memes reglages, meme fuite
-- ----------------------------------------------------------------------------
ALTER TABLE "DowntimeThreshold" ADD COLUMN "companyId" TEXT;

UPDATE "DowntimeThreshold"
SET "companyId" = (SELECT "id" FROM "Company" WHERE "slug" = 'default');

DO $$
DECLARE orphelins INTEGER;
BEGIN
    SELECT COUNT(*) INTO orphelins FROM "DowntimeThreshold" WHERE "companyId" IS NULL;
    IF orphelins > 0 THEN
        RAISE EXCEPTION 'Migration interrompue : % seuil(s) sans societe', orphelins;
    END IF;
END $$;

ALTER TABLE "DowntimeThreshold" ALTER COLUMN "companyId" SET NOT NULL;
ALTER TABLE "DowntimeThreshold" ADD CONSTRAINT "DowntimeThreshold_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "DowntimeThreshold_companyId_idx" ON "DowntimeThreshold"("companyId");

-- ----------------------------------------------------------------------------
-- 3. KnowledgeBase — societe OU plateforme (NULL autorise)
--
--    Les fiches existantes restent PLATEFORME : elles ont ete redigees avant
--    le multi-tenant, sans intention de cloisonnement. Les attribuer d'office
--    a une usine les retirerait aux autres.
-- ----------------------------------------------------------------------------
ALTER TABLE "KnowledgeBase" ADD COLUMN "companyId" TEXT;
ALTER TABLE "KnowledgeBase" ADD CONSTRAINT "KnowledgeBase_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE INDEX "KnowledgeBase_companyId_idx" ON "KnowledgeBase"("companyId");

-- ----------------------------------------------------------------------------
-- 4. Setting — la cle seule ne suffit plus
--
--    Un reglage est desormais identifie par le couple (societe, cle) : la meme
--    cle peut avoir une valeur plateforme et une surcharge par usine. La cle
--    primaire passe donc de `key` a un `id` de substitution.
--
--    Colonnes ajoutees, valeurs recopiees, PK basculee : aucune ligne n'est
--    recreee, donc aucune n'est perdue.
-- ----------------------------------------------------------------------------
ALTER TABLE "Setting" ADD COLUMN "id" TEXT;
ALTER TABLE "Setting" ADD COLUMN "companyId" TEXT;

UPDATE "Setting" SET "id" = gen_random_uuid()::text WHERE "id" IS NULL;

ALTER TABLE "Setting" DROP CONSTRAINT "Setting_pkey";
ALTER TABLE "Setting" ALTER COLUMN "id" SET NOT NULL;
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_pkey" PRIMARY KEY ("id");

-- Les reglages existants restent PLATEFORME (companyId NULL) : c'est ainsi
-- que le cron wake les lit aujourd'hui, hors de tout contexte de societe.
CREATE UNIQUE INDEX "Setting_companyId_key_key" ON "Setting"("companyId", "key");
ALTER TABLE "Setting" ADD CONSTRAINT "Setting_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Demandes de validation : router une question au technicien assigne, garder
-- sa reponse avec la fenetre capteurs qu'elle qualifie, et en faire une ligne
-- de jeu de donnees autoportante.
--
-- ADDITIVE, a une reserve pres. Deux tables, quatre enums crees, aucune colonne
-- existante modifiee, aucune donnee lue ni ecrite, aucun backfill : une demande
-- ne peut pas etre reconstruite apres coup — personne ne se souvient, six
-- semaines plus tard, si le pic de courant de mardi etait une vraie panne.
-- L'historique commence ici.
--
-- LA RESERVE : `ALTER TYPE "SensorType" ADD VALUE 'FUSION'` ne se defait PAS
-- par un DROP TABLE. Postgres ne sait pas retirer une valeur d'enum. Le reste
-- de cette migration s'annule par deux DROP TABLE et quatre DROP TYPE ; ce
-- membre-la reste.
--
-- NOTE 1. `prisma migrate diff` proposait trois DROP INDEX
-- (DowntimeThreshold / EscalationRule / KnowledgeBase _companyId_idx) :
-- derive PREEXISTANTE du lot escalade, sans rapport. Exclus.
--
-- NOTE 2 — A LIRE AVANT LE PROCHAIN `prisma migrate dev`.
-- L'index "ValidationRequest_open_episode_key" est PARTIEL, et Prisma ne sait
-- pas declarer d'index partiel dans schema.prisma. Il n'existe donc que dans ce
-- fichier, et chaque migration generee ensuite proposera de le SUPPRIMER. Il
-- faut retirer ce DROP INDEX a la main, exactement comme les trois de la NOTE 1.
--
-- NOTE 3. Le declencheur d'immuabilite vit lui aussi dans ce SQL et n'apparait
-- nulle part dans schema.prisma. Il survit a `prisma migrate reset` (qui rejoue
-- les migrations) mais PAS a `prisma db push`, qui les contourne. Regle d'equipe
-- retenue : migrations uniquement, jamais `db push` — sinon on livre une base
-- sans garde-fou en croyant le contraire.
--
-- NOTE 4. Les `Event` que le chemin fusion a ecrits avec `sensorType = 'VISION'`
-- avant ce lot ne sont PAS repris : une fois enregistrees, une trame de vision
-- et une trame de fusion sont indiscernables. N'affecte que l'historique
-- anterieur.

-- AlterEnum — `FUSION` rejoint SensorType.
--
-- POURQUOI EN TETE, ET POURQUOI C'EST SUR. Postgres interdit d'UTILISER une
-- valeur d'enum dans la transaction qui l'ajoute (PG >= 12 ; ici 16.14). Cette
-- migration ne l'utilise nulle part : aucune valeur par defaut, aucun predicat
-- d'index, aucune ecriture ne mentionne 'FUSION'. La contrainte ne mord donc
-- pas, et la migration tient dans une seule transaction. Le premier usage a
-- lieu a l'execution, dans une autre transaction.
--
-- AJOUTEE EN FIN D'ENUM (pas de BEFORE/AFTER) : l'ordre d'un enum ne compte que
-- pour les comparaisons ordonnees, et `SensorType` n'est jamais ordonne. Ainsi
-- l'ordre de ce fichier et celui de schema.prisma restent identiques.
ALTER TYPE "SensorType" ADD VALUE IF NOT EXISTS 'FUSION';

-- CreateEnum
CREATE TYPE "ValidationKind" AS ENUM ('FAULT_REAL', 'STOP_REASON');

-- CreateEnum
CREATE TYPE "ValidationStatus" AS ENUM ('PENDING', 'ANSWERED', 'EXPIRED');

-- CreateEnum
-- L'etiquette d'apprentissage. Vocabulaire controle : une etiquette libre
-- derive en orthographe et cesse d'etre agregeable.
CREATE TYPE "ValidationLabel" AS ENUM ('REAL_FAULT', 'FALSE_ALARM', 'PLANNED_MAINTENANCE');

-- CreateEnum
-- Taxonomie de panne — etiquette secondaire, meme raisonnement.
CREATE TYPE "FaultType" AS ENUM ('BearingWear', 'OverCurrent', 'SensorFailure', 'PacketLoss');

-- CreateTable
--
-- `detectedEventType` et `machineRegime` sont NOT NULL SANS defaut : possible
-- uniquement parce que cette migration cree la table VIDE. Les ajouter plus
-- tard aurait exige d'inventer une valeur pour les lignes existantes — donc de
-- fabriquer du contexte, ce qui est exactement ce que l'instantane interdit.
CREATE TABLE "ValidationRequest" (
    "id" TEXT NOT NULL,
    "kind" "ValidationKind" NOT NULL,
    "status" "ValidationStatus" NOT NULL DEFAULT 'PENDING',
    "machineId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "repairOrderId" TEXT,
    "eventId" TEXT,
    "metric" "SensorType" NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "windowEnd" TIMESTAMP(3),
    -- ---- Instantane fige a la creation ------------------------------------
    "sensorId" TEXT,
    "detectedEventType" TEXT NOT NULL,
    "policyVersion" TEXT NOT NULL DEFAULT 'v1',
    "machineRegime" "MachineStatus" NOT NULL,
    -- -----------------------------------------------------------------------
    "escalatedToAdmin" BOOLEAN NOT NULL DEFAULT false,
    "answer" TEXT,
    "label" "ValidationLabel",
    "faultType" "FaultType",
    "answeredAt" TIMESTAMP(3),
    "answeredByUserId" TEXT,
    "comment" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ValidationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ValidationTarget" (
    "requestId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT 'assigned',

    CONSTRAINT "ValidationTarget_pkey" PRIMARY KEY ("requestId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ValidationRequest_repairOrderId_key" ON "ValidationRequest"("repairOrderId");

-- CreateIndex
CREATE INDEX "ValidationRequest_companyId_status_idx" ON "ValidationRequest"("companyId", "status");

-- CreateIndex
CREATE INDEX "ValidationRequest_machineId_createdAt_idx" ON "ValidationRequest"("machineId", "createdAt");

-- CreateIndex
CREATE INDEX "ValidationRequest_status_expiresAt_idx" ON "ValidationRequest"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "ValidationTarget_userId_idx" ON "ValidationTarget"("userId");

-- CreateIndex — UN SEUL episode OUVERT par (machine, metrique).
--
-- La garantie « une demande par episode » de `FaultEpisodeRegistry` est tenue
-- EN MEMOIRE : un redemarrage en plein episode la perd, le registre repart de
-- NORMAL, et la lecture suivante renvoie `opened` — creant une SECONDE demande
-- PENDING pour le meme episode encore ouvert. Des doublons fantomes gonflent
-- une classe et faussent le comptage d'un jeu d'entrainement.
--
-- Cet index rend le doublon structurellement impossible ; `open()` rattrape la
-- violation (P2002) et rend la demande deja ouverte. Voir NOTE 2.
CREATE UNIQUE INDEX "ValidationRequest_open_episode_key"
  ON "ValidationRequest" ("machineId", "metric")
  WHERE "windowEnd" IS NULL AND "status" = 'PENDING';

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_repairOrderId_fkey" FOREIGN KEY ("repairOrderId") REFERENCES "RepairOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationRequest" ADD CONSTRAINT "ValidationRequest_answeredByUserId_fkey" FOREIGN KEY ("answeredByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationTarget" ADD CONSTRAINT "ValidationTarget_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "ValidationRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ValidationTarget" ADD CONSTRAINT "ValidationTarget_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ============================================================================
-- IMMUABILITE DE L'INSTANTANE — garde-fou en BASE
--
-- Le DTO Joi ferme la porte au client (aucune cle d'instantane n'y figure, et
-- le pipe REFUSE les cles inconnues). La liste blanche litterale de `answer()`
-- ferme les deux chemins de code qui existent aujourd'hui. Ce declencheur ferme
-- ceux que personne n'a encore ecrits — c'est la seule couche qui survive a un
-- `prisma.validationRequest.update()` ajoute dans six mois par quelqu'un qui
-- n'aura pas lu ce fichier.
--
-- Il fait aussi de `windowEnd` un WRITE-ONCE en base, ce qui est exactement le
-- contrat du choix « creation a l'ouverture de l'episode » : une seule ecriture
-- posterieure, une seule fois.
--
-- COUT. `BEFORE UPDATE FOR EACH ROW` sur une table dont les mises a jour sont
-- rares (fermeture de fenetre, reponse, expiration horaire). Si le declencheur
-- se declenche, l'erreur remonte en exception Postgres brute a travers Prisma
-- et non en HttpException Nest : acceptable, c'est un filet contre l'erreur de
-- developpement, jamais un chemin de validation utilisateur.
-- ============================================================================
CREATE OR REPLACE FUNCTION "validationRequest_freezeSnapshot"()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."machineId"         IS DISTINCT FROM OLD."machineId"
  OR NEW."companyId"         IS DISTINCT FROM OLD."companyId"
  OR NEW."kind"              IS DISTINCT FROM OLD."kind"
  OR NEW."metric"            IS DISTINCT FROM OLD."metric"
  OR NEW."windowStart"       IS DISTINCT FROM OLD."windowStart"
  OR NEW."detectedEventType" IS DISTINCT FROM OLD."detectedEventType"
  OR NEW."policyVersion"     IS DISTINCT FROM OLD."policyVersion"
  OR NEW."machineRegime"     IS DISTINCT FROM OLD."machineRegime"
  OR NEW."sensorId"          IS DISTINCT FROM OLD."sensorId"
  OR NEW."createdAt"         IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION
      'ValidationRequest snapshot is immutable (id=%)', OLD."id";
  END IF;
  -- `windowEnd` est WRITE-ONCE : null -> valeur, jamais valeur -> autre valeur.
  IF OLD."windowEnd" IS NOT NULL
     AND NEW."windowEnd" IS DISTINCT FROM OLD."windowEnd" THEN
    RAISE EXCEPTION
      'ValidationRequest.windowEnd is write-once (id=%)', OLD."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "validationRequest_freezeSnapshot_trg"
  BEFORE UPDATE ON "ValidationRequest"
  FOR EACH ROW
  EXECUTE FUNCTION "validationRequest_freezeSnapshot"();

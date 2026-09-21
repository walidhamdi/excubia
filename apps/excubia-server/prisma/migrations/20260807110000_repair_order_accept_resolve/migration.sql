-- M2 — Prise de responsabilite et resolution NOMMEES.
--
-- POURQUOI DEUX PERSONNES ET NON UNE. Celui qui accepte n'est pas toujours
-- celui qui repare : releve d'equipe, renfort, reprise. C'est le RESOLVEUR qui
-- etiquette, parce que c'est lui qui a vu la machine — les confondre ferait
-- porter l'etiquette par quelqu'un qui n'etait pas devant.
--
-- Distinctes aussi de `userId` (l'affecte, pose par un tiers via l'ancien
-- `assign`) : sous le nouveau modele, personne n'affecte — on se declare.
--
-- PUREMENT ADDITIVE : trois colonnes nullables, deux cles etrangeres.
-- `RepairOrder` compte 0 ligne : aucun retro-remplissage a faire.
-- `ON DELETE SET NULL` : supprimer un compte ne doit pas effacer l'ordre —
-- l'historique de reparation survit a la personne.
-- Annulable par trois DROP COLUMN.

-- AlterTable
ALTER TABLE "RepairOrder" ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "acceptedByUserId" TEXT,
ADD COLUMN     "resolvedByUserId" TEXT;

-- AddForeignKey
ALTER TABLE "RepairOrder" ADD CONSTRAINT "RepairOrder_acceptedByUserId_fkey" FOREIGN KEY ("acceptedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepairOrder" ADD CONSTRAINT "RepairOrder_resolvedByUserId_fkey" FOREIGN KEY ("resolvedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

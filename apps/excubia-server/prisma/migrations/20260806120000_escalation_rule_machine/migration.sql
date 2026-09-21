-- Regle d'escalade attachable a UNE machine.
--
-- PUREMENT ADDITIVE : une colonne nullable et sa cle etrangere. Les 4 regles
-- existantes gardent `machineId = NULL` et continuent de s'apparier par zone /
-- marque / type exactement comme avant — la regle machine s'insere comme
-- ETAPE 0 de la chaine de specificite, elle n'en remplace aucune.
--
-- Annulable par un DROP COLUMN.

-- AlterTable
ALTER TABLE "EscalationRule" ADD COLUMN     "machineId" TEXT;

-- AddForeignKey
ALTER TABLE "EscalationRule" ADD CONSTRAINT "EscalationRule_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;


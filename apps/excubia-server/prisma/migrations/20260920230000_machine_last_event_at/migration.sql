-- Fraicheur de la telemetrie, et le premier index de `Event`.
--
-- ECRITE A LA MAIN, deliberement. `prisma migrate dev` regenere un diff complet
-- et propose de SUPPRIMER les objets que Prisma ne sait pas exprimer :
-- l'index unique partiel `MachineStateSpan_open_key` et les deux contraintes
-- CHECK de `20260907120000_machine_state_spans`. Voir l'avertissement en tete
-- de ce fichier-la.
--
-- ADDITIF : aucune colonne retiree, aucune valeur reecrite. `lastEventAt` reste
-- NULL sur le parc existant, ce que le chien de garde traite comme « jamais vu »
-- — c'est-a-dire muet, ce qui est exact pour une machine qui n'a rien emis
-- depuis la mise en service de cette colonne.

-- AlterTable
ALTER TABLE "Machine" ADD COLUMN "lastEventAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Machine_lastEventAt_idx" ON "Machine"("lastEventAt");

-- CreateIndex
-- Le PREMIER index de `Event`. La table en comptait zero : toute lecture par
-- machine et par date faisait un Seq Scan complet.
CREATE INDEX "Event_machineId_createdAt_idx" ON "Event"("machineId", "createdAt");

-- Amorcage : sans cela, toute machine ayant deja emis serait declaree muette au
-- premier balayage suivant le deploiement, et se verrait ouvrir une periode
-- TELEMETRY_LOSS injustifiee.
UPDATE "Machine" m
SET "lastEventAt" = sub.max_created
FROM (SELECT "machineId", MAX("createdAt") AS max_created FROM "Event" GROUP BY "machineId") sub
WHERE sub."machineId" = m.id;

-- ============================================================================
-- Historique d'affectation des boitiers.
--
-- Purement ADDITIF : aucune table existante n'est modifiee, aucune donnee
-- deplacee. La table demarre vide et se remplit aux prochains bind/unbind.
--
-- Les affectations DEJA en cours sont retro-ouvertes ci-dessous, sans quoi un
-- boitier en service depuis des mois apparaitrait sans passe.
-- ============================================================================

CREATE TABLE "JetsonAssignment" (
    "id" TEXT NOT NULL,
    "jetsonId" TEXT NOT NULL,
    "machineId" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "boundAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unboundAt" TIMESTAMP(3),

    CONSTRAINT "JetsonAssignment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "JetsonAssignment_jetsonId_boundAt_idx" ON "JetsonAssignment"("jetsonId", "boundAt");
CREATE INDEX "JetsonAssignment_machineId_idx" ON "JetsonAssignment"("machineId");

ALTER TABLE "JetsonAssignment" ADD CONSTRAINT "JetsonAssignment_jetsonId_fkey"
    FOREIGN KEY ("jetsonId") REFERENCES "Jetson"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JetsonAssignment" ADD CONSTRAINT "JetsonAssignment_machineId_fkey"
    FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "JetsonAssignment" ADD CONSTRAINT "JetsonAssignment_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Retro-ouverture des affectations en cours. `boundAt` prend la date de
-- creation du boitier : la date reelle d'affectation est inconnue, et inventer
-- « maintenant » ferait croire a un branchement du jour.
INSERT INTO "JetsonAssignment" ("id", "jetsonId", "machineId", "companyId", "boundAt", "unboundAt")
SELECT
    gen_random_uuid()::text,
    j."id",
    j."machineId",
    j."companyId",
    j."createdAt",
    NULL
FROM "Jetson" j
WHERE j."machineId" IS NOT NULL AND j."companyId" IS NOT NULL;

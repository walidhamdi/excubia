-- Correspondance MATRICULE JETSON -> MACHINE EXCUBIA.
--
-- POURQUOI CETTE REQUETE EXISTE. La table `FaultInjectionEpisode` du simulateur
-- identifie la cible par le matricule du JETSON. La telemetrie Excubia, elle,
-- est rangee par `Machine.id`. Les deux ne se joignent pas directement :
-- `Machine.matricule` est un identifiant DIFFERENT du matricule jetson
-- (MA-SK-02 porte `43d4f9a7...` cote Machine et `fdd47b82...` cote Jetson).
--
-- Le seul lien autoritatif passe par `JetsonAssignment`. La premiere version de
-- ce script codait la correspondance en dur ; elle etait juste, mais invisible
-- et invalidee par le moindre reaffectation d'un boitier.
--
-- `unboundAt IS NULL` = affectation encore active. Un boitier deplace d'une
-- machine a l'autre aurait plusieurs lignes ; la vérité terrain de v1 ne couvre
-- qu'une periode sans reaffectation, ce que `validate.py` verifie.
SELECT j.matricule AS jetson_matricule,
       m.id        AS "machineId",
       m.name      AS machine
FROM "Jetson" j
JOIN "JetsonAssignment" a ON a."jetsonId" = j.id
JOIN "Machine" m          ON m.id = a."machineId"
WHERE a."unboundAt" IS NULL
ORDER BY m.name;

-- TELEMETRIE BRUTE — base `excubia` (PostgreSQL 16 / TimescaleDB), table `Event`.
--
-- LECTURE SEULE. Aucune ecriture n'est faite nulle part par cette chaine.
--
-- `:ts_cutoff` est fourni par build.py (psql -v ts_cutoff=...). SANS CETTE
-- BORNE, LE JEU N'EST PAS REPRODUCTIBLE : le simulateur continue de publier, et
-- une extraction rejouee plus tard renverrait davantage de lignes que v1. La
-- borne fige v1 sur son instant de construction.
--
-- HORODATAGE : `data->>'timestamp'`, JAMAIS `createdAt`. `createdAt` est l'heure
-- d'INGESTION serveur ; l'ecart mesure avec l'heure d'emission atteint 136,5 s,
-- soit plus qu'un intervalle de publication. L'utiliser rangerait des releves du
-- mauvais cote d'une frontiere d'episode de panne.
--
-- SIGNAL : chaque type de capteur porte sa grandeur sous une clef differente.
-- C'est le contrat device, on le lit tel quel.
--   CURRENT   -> data.value          (amperes, grandeur physique)
--   VIBRATION -> data.anomaly_score  (score DEJA calcule par le boitier — voir README)
--   TOWER     -> exclu : etat booleen, pas de grandeur scalaire.
--
-- AUCUN CHAMP DE DECISION n'est extrait — ni `state`, ni `priority`, ni
-- `Machine.status`. Ce sont les sorties du detecteur a seuils que le modele est
-- cense depasser ; les lire serait circulaire.
SELECT e."machineId",
       m.name         AS machine,
       e."sensorType"::text AS "sensorType",
       (e.data->>'timestamp')::float8 AS ts,
       CASE WHEN e."sensorType" = 'CURRENT'
            THEN (e.data->>'value')::float8
            ELSE (e.data->>'anomaly_score')::float8
       END AS signal
FROM "Event" e
JOIN "Machine" m ON m.id = e."machineId"
WHERE e."sensorType" IN ('CURRENT', 'VIBRATION')
  AND (e.data->>'timestamp')::float8 <= :ts_cutoff
ORDER BY e."machineId", e."sensorType", ts;

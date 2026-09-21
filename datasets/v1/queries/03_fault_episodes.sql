-- VERITE TERRAIN — SQLite du simulateur, table `FaultInjectionEpisode`.
--   apps/jetson-simulator/api/prisma/jetson-simulator.db  (ouvert en mode=ro)
--
-- C'est la SEULE source de verite sur « ce releve appartient-il a une panne
-- injectee ». Elle ne depend d'aucune decision applicative : elle est ecrite par
-- le runner au moment ou il arme et desarme la faute.
--
-- DEUX PIEGES DE STOCKAGE, tous deux corriges dans build.py et pas ici (SQLite
-- n'a pas de type date natif, mieux vaut normaliser une seule fois en Python) :
--
--   1. `sensorType` est stocke en MINUSCULES (`current`, `vibration`) alors que
--      `Event.sensorType` cote Postgres est un enum en MAJUSCULES. Une jointure
--      naive ne rapproche rien et renvoie « zero chevauchement » — un faux
--      negatif silencieux, precisement le genre d'erreur qu'un audit doit
--      attraper. Celle-ci a ete attrapee.
--
--   2. `startedAt` / `endedAt` sont des ENTIERS en MILLISECONDES (Prisma DateTime
--      sur SQLite), pas des secondes. Les comparer telles quelles a
--      `data.timestamp` (secondes) place les episodes en 1970.
--
-- `endedAt IS NULL` signifie episode encore en cours : exclu, sa borne de fin
-- est inconnue et on n'invente pas de duree.
SELECT id,
       matricule,
       sensorType,
       faultMode,
       startedAt,
       endedAt
FROM FaultInjectionEpisode
WHERE endedAt IS NOT NULL
ORDER BY startedAt;

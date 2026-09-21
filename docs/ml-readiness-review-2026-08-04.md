# Excubia — ML-readiness review du schéma (2026-08-04)

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

**Portée** : Excubia seul. Objectif : le schéma peut-il alimenter un détecteur
d'anomalies non supervisé sur `current` / `vibration` / `tower`, puis un
prédicteur supervisé ?

**Aucune migration, aucune mutation n'a été exécutée.** Inspection en lecture
seule (`SELECT`, `\d+`, `EXPLAIN`, `pg_indexes`, `timescaledb_information.*`,
grep). Ce document est une **proposition** ; la décision appartient au
propriétaire du design.

> **Préalable méthodologique.** La base vivante est **en retard de 3 migrations**
> sur `schema.prisma` (`20260801100000_scope_knowledge_base`,
> `20260804120000_auth_sessions`, `20260804140000_rbac_roles` — `prisma migrate
> status`). Aucune ne touche la télémétrie. Quand les deux divergent, ce
> document le signale.

> **Vocabulaire.** Le code viole le vocabulaire canonique à plusieurs endroits :
> `Machine.tickets` ([schema.prisma:239](../apps/excubia-server/prisma/schema.prisma#L239)),
> la route `/tickets` ([legacy-tickets.controller.ts](../apps/excubia-server/src/repair-orders/legacy-tickets.controller.ts)),
> `RepairOrder.userId → assignedTo User` (schema.prisma:288) pour un
> **technician**, et le log `Ticket AUTO créé`
> ([mqtt-gateway.service.ts:405](../apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L405)).
> Signalé une fois ; le reste du document dit `repairOrder` et `technician`.

---

# PHASE 1 — INSPECTION

## A. Télémétrie

### A.1 Où atterrit un relevé

Table **`Event`**, modèle Prisma
[schema.prisma:243-254](../apps/excubia-server/prisma/schema.prisma#L243-L254) :

```prisma
model Event {
  id         String       @id @default(uuid())
  machineId  String
  sensorType SensorType
  data       Json          // ← la valeur numérique est ICI
  state      String
  priority   Int          @default(0)
  imageUrl   String?
  createdAt  DateTime     @default(now())
  machine    Machine      @relation(fields: [machineId], references: [id])
  ticket     RepairOrder?
}
```

`\d+ "Event"` sur la base vivante :

```
   Column   |              Type              | Nullable |      Default
------------+--------------------------------+----------+-------------------
 id         | text                           | not null |
 machineId  | text                           | not null |
 sensorType | "SensorType"                   | not null |
 data       | jsonb                          | not null |
 state      | text                           | not null |
 priority   | integer                        | not null | 0
 imageUrl   | text                           |          |
 createdAt  | timestamp(3) without time zone | not null | CURRENT_TIMESTAMP
Indexes:
    "Event_pkey" PRIMARY KEY, btree (id)
Access method: heap
```

**Aucune valeur numérique n'est une colonne typée.** Tout est dans `data jsonb`.

### A.2 Hypertable ? — NON

```sql
SELECT extname, extversion FROM pg_extension;
--  plpgsql | 1.0
--  timescaledb | 2.28.0

SELECT * FROM timescaledb_information.hypertables;
-- (0 rows)
```

**TimescaleDB 2.28.0 est installé, et zéro hypertable existe.** `Event` est une
table heap ordinaire (`Access method: heap`).

Conséquences directes :
- **pas de chunking** → pas d'élagage par plage temporelle ;
- **pas de compression** — aucune politique (`timescaledb_information.jobs` ne
  contient que le job interne `Job History Log Retention Policy` et un
  `Telemetry Reporter`, aucun `policy_compression` ni `policy_retention`) ;
- **pas de rétention** → rien n'est purgé, mais rien n'est optimisé non plus ;
- **pas de continuous aggregate.**

> Le document [PROJECT_ANALYSIS_2026-05-12.md:202](PROJECT_ANALYSIS_2026-05-12.md#L202)
> notait déjà « TimescaleDB est pourtant dans `docker-compose` mais aucune
> hypertable créée ». **Ce doc n'est pas périmé : il est encore exact trois mois
> plus tard.** Rien n'a été fait depuis.

### A.3 Long ou wide ? — long, mais sans colonne de valeur

Format **long** (une ligne par relevé : `machineId`, `sensorType`, `createdAt`)
— mais la valeur n'est pas une colonne. Pire, **le payload JSON est hétérogène
entre capteurs *et* à l'intérieur d'un même capteur** :

```sql
SELECT "sensorType", k, COUNT(*) FROM "Event", LATERAL jsonb_object_keys(data) k
GROUP BY 1,2 ORDER BY 1,3 DESC;
```

| sensorType | clé | occurrences |
|---|---|---|
| CURRENT | `rms` | **44 723** |
| CURRENT | `value` | **44 699** ← 24 lignes sans `value` |
| CURRENT | `unit`, `timestamp` | 44 699 |
| VIBRATION | `anomaly_score` | 12 274 |
| VIBRATION | `unit`, `timestamp` | 12 272 |
| VIBRATION | **`value`** | **0** |
| TOWER | `green` / `red` / `orange` | ~30 260 (booléens) |
| VISION | `error_code`, `priority`, `error_text` | 2 / 2 / 1 |
| TEMPERATURE | `value` | 1 |
| PRESSURE | `value`, `unit`, `timestamp` | 4 348 / 4 347 |

Trois problèmes distincts :

1. **`VIBRATION` n'a aucune magnitude brute.** Zéro ligne porte `value`. Le seul
   nombre est `anomaly_score`.
2. **`anomaly_score` est déjà un score dérivé et *saturé*.** Le contrat device
   ([device-contract.ts:83](../apps/jetson-simulator/api/src/contract/device-contract.ts#L83))
   fait `Math.min(Math.max(value, 0), 1)`. Mesuré :
   `min 0 · median 0.201 · max 1 · 40 lignes saturées à exactement 1.000`
   sur 12 274. Une vibration de 1,2 g et une de 5 g sont **indiscernables en
   base**. Un détecteur non supervisé apprendrait sur une variable déjà écrasée
   par un seuil.
3. **`TOWER` est catégoriel** (trois booléens), pas numérique.

### A.4 Index — un seul, inutile pour l'ML

```sql
SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'Event';
-- Event_pkey | CREATE UNIQUE INDEX "Event_pkey" ON public."Event" USING btree (id)
```

**Aucun index sur `(machineId, createdAt)`**, ni sur `sensorType`. La clé
primaire porte sur un `uuid text`, sans corrélation avec le temps.

`EXPLAIN (ANALYZE, BUFFERS)` sur l'extraction ML canonique — une machine, un
capteur, 7 jours :

```
Sort  (cost=5533.81..5546.75 rows=5175) (actual time=22.406..22.779 rows=10782)
  ->  Seq Scan on "Event"  (actual time=0.030..20.486 rows=10782)
        Filter: (("machineId" = $0) AND ("sensorType" = 'CURRENT') AND …)
        Rows Removed by Filter: 80831
```

**Scan séquentiel complet, 80 831 lignes rejetées pour 10 782 retenues**, sur
91 613 lignes. Le coût est linéaire dans la table entière — à 100 M de lignes
(un an de 5 machines à 2 s), la même requête devient inexploitable.

### A.5 Cadence réelle — régulière quand elle collecte, très trouée sinon

Sur les 5 000 derniers relevés `CURRENT` de la machine la plus active :

| min | médiane | p95 | max |
|---|---|---|---|
| 1 540 ms | **2 001 ms** | 2 006 ms | **230 203 339 ms (2,7 j)** |

La cadence nominale de 2 s est **excellente et stable**. Mais les trous ne le
sont pas :

```sql
-- deltas entre relevés CURRENT consécutifs, toutes machines
trous_60s | trous_1h | plus_long_trou_h
       49 |       21 |            236.8
```

**21 interruptions de plus d'une heure, la plus longue de 9,9 jours**, sur
13 jours de données (2026-07-21 → 2026-08-03). C'est le comportement attendu
d'un simulateur qu'on démarre et arrête — mais cela signifie que
« régulièrement échantillonné » est faux à l'échelle du jeu de données.

### A.6 Horloge appareil vs horloge serveur

Le payload porte son propre `timestamp` (epoch flottant, horloge device) ; la
colonne `createdAt` est l'heure d'ingestion serveur. Écart mesuré sur 2 000
relevés :

| min | médiane | max |
|---|---|---|
| 0,00 s | **0,01 s** | 0,11 s |

**Négligeable en simulation locale.** ASSUMPTION : cet écart croîtra sur un vrai
Jetson (réseau, NTP absent). Le choix de la colonne de temps faisant autorité
doit être explicite avant que ce ne soit un problème.

### A.7 Append-only ? — OUI

```
grep -rn "event.update|event.delete|event.upsert" src/ --include=*.ts
→ AUCUNE occurrence
```

Deux écrivains, tous deux des `create` :
- [events.service.ts:18](../apps/excubia-server/src/events/events.service.ts#L18) (route HTTP `POST /events`)
- [mqtt-gateway.service.ts:288](../apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L288) (`createEvent`, chemin MQTT)

La FK `RepairOrder.eventId` est `ON DELETE SET NULL` — supprimer un `repairOrder`
ne touche pas la télémétrie. **La table est bien append-only.**

---

## B. Régime / état machine

### B.1 Un champ courant, aucune historisation

`Machine.status` est un unique champ courant
([schema.prisma:196](../apps/excubia-server/prisma/schema.prisma#L196)), **écrasé
à chaque relevé** :

```ts
// mqtt-gateway.service.ts:317-345 — updateMachineStatus
await this.prisma.machine.update({
  where: { id: machineId },
  data: { status: status as any },
});
```

`\dt` sur la base vivante liste 21 tables : `Company`, `DowntimeAlert`,
`DowntimeThreshold`, `EscalationLevel`, `EscalationLevelUser`,
`EscalationNotification`, `EscalationRule`, `Event`, `Jetson`,
`JetsonAssignment`, `JetsonHeartbeat`, `KnowledgeBase`, `Machine`,
`MachineTechnician`, `PlannedStop`, `ReinforcementRequest`, `RepairOrder`,
`Setting`, `User`, `Zone`. **Aucune `MachineStateHistory`, aucun transition-log.**

### B.2 Reconstructible ? — PARTIELLEMENT, par dérivation

`Event.state` **est** de fait une série temporelle de régime, écrite à chaque
relevé :

```sql
SELECT "sensorType", state, COUNT(*) FROM "Event" GROUP BY 1,2;
```

| sensorType | state | n |
|---|---|---|
| CURRENT | RUNNING | 43 424 |
| CURRENT | OVERCURRENT | 1 142 |
| CURRENT | PEAK | 151 |
| CURRENT | STANDBY | 6 |
| TOWER | GREEN / RED / ORANGE | 29 748 / 496 / 21 |
| VIBRATION | NORMAL / ANOMALY / WARNING | 12 053 / 214 / 7 |

`classifyCurrent`
([sensor-thresholds.ts:28-34](../apps/excubia-server/src/mqtt-gateway/sensor-thresholds.ts#L28-L34))
produit `OFF | STANDBY | RUNNING | PEAK | OVERCURRENT` — exactement le régime
recherché.

**Mais trois limites :**
1. Le régime n'existe que **si la machine a un capteur `current`**. Aucune
   garantie schéma.
2. `Machine.status` n'est pas `Event.state` : `updateMachineStatus` y applique
   une table de correspondance **et** peut le réécrire en `PLANNED_STOP`
   ([mqtt-gateway.service.ts:322-330](../apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L322-L330)).
   Cette réécriture **n'est nulle part dans `Event`** — elle est perdue.
3. Le régime *dérivé* dépend de `SENSOR_THRESHOLDS.current` (sensor-thresholds.ts:20).
   Changer un seuil demain **réécrit rétroactivement le régime historique**
   reconstruit. Le passé n'est pas figé.

**Gap : `OFF` par silence est invisible.** `LivenessService` bascule une machine
en `OFF` après un silence adaptatif — un `machine.update`, sans écrire aucun
`Event`. Une extinction ne laisse donc **aucune trace horodatée** : seulement
une absence de lignes, indiscernable d'une panne de collecte (§ A.5).

---

## C. Épisodes de panne (étiquettes)

### C.1 `FaultEpisodeRegistry` — EN MÉMOIRE, jamais persisté

[fault-episode-registry.ts:52](../apps/excubia-server/src/mqtt-gateway/fault-episode-registry.ts#L52) :

```ts
private readonly episodes = new Map<string, Episode>();

interface Episode {
  faultedSince: number | null;   // début de l'épisode en cours
  endedAt: number | null;        // fin du dernier, pour l'anti-rebond
}
```

Son propre en-tête l'assume :

> « État en MÉMOIRE, comme le reste des chemins MQTT : un redémarrage repart de
> `NORMAL` […] au pire un ordre de plus, jamais un fait perdu. »

Ce raisonnement est **correct pour l'exploitation** et **faux pour l'ML** : ce
qui n'est jamais perdu, c'est le `repairOrder` — pas la **fenêtre** de l'épisode.
`faultedSince` et `endedAt` existent, sont exacts, et sont **jetés à chaque
redémarrage**. Le registre calcule précisément l'étiquette dont le modèle a
besoin, puis l'efface.

### C.2 Ce qui subsiste durablement : le `repairOrder`, incomplet

[schema.prisma:256-296](../apps/excubia-server/prisma/schema.prisma#L256-L296) :

| Besoin ML | Présent ? | Où |
|---|---|---|
| début de l'épisode | ~ | `createdAt` = ouverture de l'ordre ≈ front montant |
| **fin de l'épisode** | **NON** | `resolvedAt` / `closedAt` sont des **temps humains** (quand le technicien a clos), pas le retour sous seuil |
| **metric** | **indirect** | pas de colonne ; joignable par `eventId → Event.sensorType` |
| severity | OUI | `priority` (`LOW…CRITICAL`) |
| résolution | OUI | `feedbackType`, `actionTaken`, `report` |
| lien fenêtre capteur | partiel | `sensorSnapshot Json` — instantané à l'ouverture, pas une fenêtre |

### C.3 Volume d'étiquettes disponible — quasi nul

```sql
SELECT status, COUNT(*), COUNT("eventId"), COUNT("resolvedAt"),
       COUNT("closedAt"), COUNT("feedbackType") FROM "RepairOrder" GROUP BY 1;
```

| status | n | avec eventId | resolvedAt | closedAt | feedbackType |
|---|---|---|---|---|---|
| OPEN | 25 | 25 | 0 | 0 | 0 |
| CLOSED | 2 | 2 | **0** | 2 | **0** |
| IN_PROGRESS | 1 | 1 | 0 | 0 | 0 |

**28 ordres au total, 2 clos, 0 `resolvedAt`, 0 `feedbackType`.** Même les deux
ordres clos n'ont pas de `resolvedAt`. Le supervisé n'a aujourd'hui **aucune
étiquette exploitable** — ce qui, à ce stade simulateur, est normal, mais doit
être dit.

---

## D. Fenêtres d'exclusion

| État | Stockage | Intervalle historique ? |
|---|---|---|
| `PLANNED_STOP` | **table `PlannedStop`** (`startAt`, `endAt`) — [schema.prisma:399-411](../apps/excubia-server/prisma/schema.prisma#L399-L411) | **OUI** — seule des trois |
| `sleepMode` | champs sur `Machine` : `sleepMode`, `sleepStartedAt`, `sleepExpectedEndAt`, `sleepWokeAt` | **NON** — dernier épisode seulement, écrasé |
| `SHADOW` learningMode | `learningMode`, `learningStartedAt`, `learningDurationDays` | **NON** — mode courant seulement, écrasé |

Preuve de l'écrasement — `setLearningMode`
([machine-learning.service.ts:16-28](../apps/excubia-server/src/machines/machine-learning.service.ts#L16-L28)) :

```ts
const data: any = { learningMode: mode };
if (mode === 'SHADOW' || mode === 'VALIDATION') data.learningStartedAt = new Date();
return this.prisma.machine.update({ where: { id }, data });
```

Aucune écriture d'historique. Idem pour `sleepMode` — 5 sites de mutation
(`wake.service.ts:37,109`, `machine-sleep-wake.service.ts:35,68,122`), tous des
`update` sur la ligne `Machine`.

**`PlannedStop` contient 0 ligne** (`SELECT COUNT(*) FROM "PlannedStop"` → 0).
La seule table correcte est vide.

**Réponse à la question posée : NON.** Pour un instant passé arbitraire, on ne
peut pas savoir si la machine était en `SHADOW` ou en `sleepMode`. On ne connaît
que le mode courant et le début du mode courant. Un mode changé deux fois est
irrécupérable.

Aggravant : `createAutoTicket` **filtre silencieusement** en `SHADOW` et
`sleepMode` ([mqtt-gateway.service.ts:358-374](../apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L358-L374)) —
la télémétrie est bien écrite, mais aucun ordre n'est ouvert. Ces périodes sont
donc **des vraies pannes sans étiquette**, et rien ne permet de les identifier
après coup pour les exclure.

---

## SCORECARD

| # | Exigence | Verdict | Preuve en une ligne |
|---|---|---|---|
| 1 | **Télémétrie** typée, append-only, cadence connue | **PARTIAL** | Append-only ✓ et cadence 2 s stable ✓ — mais valeurs en `jsonb`, `VIBRATION` sans magnitude brute (0 ligne avec `value`), pas d'hypertable (0 dans `timescaledb_information.hypertables`), pas d'index `(machineId, createdAt)` → Seq Scan, 80 831 lignes rejetées |
| 2 | **Historique de régime** reconstructible | **PARTIAL** | Aucune table d'historique ; `Machine.status` écrasé (mqtt-gateway.service.ts:341). Dérivable de `Event.state` — mais dépend d'un capteur `current`, rate les `PLANNED_STOP`/`OFF` par silence, et se réécrit si les seuils changent |
| 3 | **Épisodes de panne** bornés et persistés | **MISSING** | `FaultEpisodeRegistry` = `new Map()` en mémoire (fault-episode-registry.ts:52). Aucune table. Le `repairOrder` n'a ni fin d'épisode ni colonne `metric` ; 2 ordres clos, 0 `resolvedAt` |
| 4 | **Fenêtres d'exclusion** interrogeables | **MISSING** | Seul `PlannedStop` est un intervalle — et contient 0 ligne. `SHADOW` et `sleepMode` sont des flags courants écrasés à chaque transition |

**Aucune des quatre exigences n'est MET.**

---

# PHASE 2 — OPTIONS

## Gap 1 — Télémétrie

### Option 1A — `SensorReading` long, hypertable, colonnes typées

```prisma
model SensorReading {
  machineId String
  metric    SensorType
  ts        DateTime
  value     Float          // magnitude BRUTE, jamais saturée
  quality   Float?         // score dérivé côté edge, séparé de la mesure
  unit      String?
  raw       Json?          // débordement : ce qui n'entre pas dans le modèle
  @@id([machineId, metric, ts])
  @@index([machineId, ts])
}
```

```sql
CREATE TABLE "SensorReading" (
  "machineId" text NOT NULL,
  metric      "SensorType" NOT NULL,
  ts          timestamptz NOT NULL,
  value       double precision NOT NULL,
  quality     double precision,
  unit        text,
  raw         jsonb
);
SELECT create_hypertable('SensorReading', 'ts', chunk_time_interval => INTERVAL '1 day');
CREATE INDEX ON "SensorReading" ("machineId", metric, ts DESC);
ALTER TABLE "SensorReading" SET (timescaledb.compress,
  timescaledb.compress_segmentby = '"machineId", metric');
SELECT add_compression_policy('SensorReading', INTERVAL '7 days');
```

- **Facile pour l'ML** : `WHERE machineId=… AND metric=… AND ts BETWEEN …` touche
  un ou deux chunks. Continuous aggregates pour les features glissantes.
  Ajouter un capteur = insérer des lignes, **aucune migration**.
- **Dur** : un relevé multi-axes (accéléromètre 3 axes) devient 3 lignes ;
  joindre plusieurs capteurs au même instant demande un pivot.
- **Migration** : additive, `Event` conservé. Backfill possible mais **`VIBRATION`
  n'a pas de `value` à backfiller** — 12 274 lignes n'auraient que `quality`.
- **Réversible** : oui, `DROP TABLE`. `Event` reste la source.
- **Porte** : cheap-to-change.

### Option 1B — Wide : une ligne par instant, une colonne par capteur

```prisma
model MachineSample {
  machineId String
  ts        DateTime
  current   Float?
  vibration Float?
  towerCode Int?
  pressure  Float?
  @@id([machineId, ts])
}
```

- **Facile** : c'est *déjà* la matrice de features — `SELECT * ` alimente sklearn
  sans pivot. Compression Timescale excellente sur des colonnes denses.
- **Dur** : ajouter un capteur = **`ALTER TABLE`, donc une migration à chaque
  fois**. Les capteurs n'échantillonnent pas en phase (2 s chacun, mais décalés)
  → il faut un *bucket* et une politique de remplissage : on **fabrique** de la
  donnée avant de l'avoir observée. `tower` est catégoriel, `vision` est du
  texte : ils n'entrent pas dans une colonne `Float`.
- **Migration** : nécessite de choisir la taille du bucket **maintenant**.
- **Réversible** : difficile — le bucketing est destructif.
- **Porte** : **one-way door.**

### Option 1C — Garder `Event`, l'indexer et le convertir en hypertable

```sql
SELECT create_hypertable('Event', 'createdAt', migrate_data => true,
                         chunk_time_interval => INTERVAL '1 day');
CREATE INDEX ON "Event" ("machineId", "sensorType", "createdAt" DESC);
CREATE INDEX ON "Event" USING GIN (data jsonb_path_ops);
```

- **Facile** : aucun changement applicatif, aucun backfill, gain immédiat sur le
  Seq Scan.
- **Dur** : `(data->>'value')::float` reste un cast à chaque lecture, non
  indexable simplement ; **`VIBRATION` n'a toujours pas de magnitude** ; le
  problème de fond (hétérogénéité du payload) demeure. `create_hypertable` sur
  une PK `(id)` non temporelle exige de refaire la clé primaire — **ce n'est pas
  neutre**.
- **Réversible** : la conversion hypertable ne se défait pas simplement.
- **Porte** : mi-chemin. Soulage sans résoudre.

> **Point indépendant de l'option retenue.** `anomaly_score` est plafonné à 1 au
> **contrat device** (device-contract.ts:83), en amont de la base. Aucun schéma
> ne récupérera la magnitude perdue. **Corriger le contrat pour émettre la
> valeur brute est un prérequis, pas une conséquence** — et il concerne le
> simulateur *et* l'edge.

---

## Gap 2 — Historique de régime

### Option 2A — Dériver à la lecture depuis `Event.state`

Une vue / continuous aggregate qui compresse les relevés consécutifs de même
`state` en intervalles.

- **Facile** : zéro écriture, zéro migration, marche **rétroactivement sur les
  91 613 lignes déjà là**.
- **Dur** : rate `PLANNED_STOP` (jamais dans `Event`) et `OFF` par silence
  (§ B.2) ; dépend d'un capteur `current` ; **le passé change si les seuils
  changent**.
- **Réversible** : totalement.
- **Porte** : cheap.

### Option 2B — Table `MachineStateHistory` écrite aux transitions

```prisma
model MachineStateHistory {
  id        String        @id @default(uuid())
  machineId String
  status    MachineStatus
  startedAt DateTime
  endedAt   DateTime?     // null = en cours
  source    String        // telemetry | planned-stop | liveness | manual
  @@index([machineId, startedAt])
}
```

```sql
SELECT create_hypertable('MachineStateHistory', 'startedAt',
                         chunk_time_interval => INTERVAL '30 days');
CREATE INDEX ON "MachineStateHistory" ("machineId", "startedAt" DESC);
```

- **Facile** : réponse exacte à « quel régime à l'instant T », **toutes causes
  confondues** — y compris `PLANNED_STOP` et `OFF` par silence. Immunisé au
  changement de seuils : ce qui a été observé reste observé.
- **Dur** : un écrivain de plus dans `updateMachineStatus` et dans
  `LivenessService`. Un état oublié = un trou permanent. **Aucun backfill
  possible avant la mise en place** — l'historique commence le jour du déploiement.
- **Réversible** : la table oui ; l'historique perdu, non.
- **Porte** : **one-way door sur le temps.** Chaque jour d'attente est un jour
  d'historique définitivement absent.

### Option 2C — 2A maintenant + 2B en parallèle

Dériver pour exploiter les 13 jours existants ; écrire l'historique dès
aujourd'hui pour la suite. Les deux se recoupent, ce qui permet de **valider la
dérivation contre l'observation**.

- **Dur** : deux sources de vérité pendant la période de recouvrement — il faut
  décider laquelle fait foi (proposition : la table dès qu'elle existe).
- **Porte** : cheap, et c'est le seul chemin qui ne jette pas le passé.

---

## Gap 3 — Épisodes de panne

### Option 3A — Table `FaultEpisode` durable

```prisma
model FaultEpisode {
  id            String     @id @default(uuid())
  machineId     String
  metric        SensorType
  startedAt     DateTime
  endedAt       DateTime?   // null = en cours ; rempli au front descendant
  peakValue     Float?
  severity      RepairOrderPriority
  repairOrderId String?     @unique
  @@index([machineId, metric, startedAt])
}
```

`FaultEpisodeRegistry` reste le **calculateur** (rapide, en mémoire) et devient
en plus un **écrivain** : `INSERT` au `opened`, `UPDATE endedAt` au `cleared`.

- **Facile** : c'est exactement l'étiquette demandée. Un `JOIN` sur
  `SensorReading` donne la fenêtre. Découple l'étiquette du geste humain :
  `endedAt` = retour sous seuil, `repairOrder.closedAt` = clôture par le
  technician — **deux faits différents, enfin séparés**.
- **Dur** : le registre perd son innocence — il écrit. Un redémarrage en plein
  épisode laisse un `endedAt` null orphelin (traitable par un balayage, comme
  `LivenessService`).
- **Migration** : additive. **Backfill partiel possible** — les 28 `repairOrder`
  existants donnent `startedAt = createdAt` et `metric` via `eventId →
  Event.sensorType`, mais **`endedAt` est irrécupérable**.
- **Réversible** : oui.
- **Porte** : **one-way door sur le temps**, comme 2B.

### Option 3B — Reconstruire à la requête depuis `repairOrder` + télémétrie

Fenêtre = `[repairOrder.createdAt, premier relevé revenu sous seuil]`, calculée à
la demande.

- **Facile** : zéro écriture, marche rétroactivement sur les 28 ordres.
- **Dur** : dépend des seuils **actuels** appliqués à des données **passées** —
  le même défaut que 2A, mais sur l'étiquette, ce qui est plus grave : on
  entraînerait le modèle à reproduire le seuil qu'il doit battre. Rate tous les
  épisodes **sans ordre** — c'est-à-dire **tous ceux survenus en `SHADOW` ou en
  `sleepMode`**, filtrés silencieusement (§ D). Le rebond de 30 s
  (`REARM_COOLDOWN_MS`) n'est pas reconstructible.
- **Porte** : cheap, mais le résultat est structurellement biaisé.

### Option 3C — 3A + backfill best-effort de 3B

Créer la table, l'alimenter en direct, et **importer une fois** les 28 ordres
historiques avec `endedAt` reconstruit, marqués `source = 'reconstructed'`.

- **Dur** : deux qualités d'étiquettes cohabitent — indispensable de les
  distinguer par une colonne, sinon le biais devient invisible.

---

## Gap 4 — Fenêtres d'exclusion

### Option 4A — Table `MachineModeWindow` générique

```prisma
model MachineModeWindow {
  id        String   @id @default(uuid())
  machineId String
  mode      String   // SHADOW | VALIDATION | SLEEP | PLANNED_STOP
  startedAt DateTime
  endedAt   DateTime?
  reason    String?
  createdBy String?
  @@index([machineId, startedAt])
}
```

Une seule table pour les trois états ⇒ **une seule clause d'exclusion** :

```sql
SELECT r.* FROM "SensorReading" r
WHERE NOT EXISTS (
  SELECT 1 FROM "MachineModeWindow" w
  WHERE w."machineId" = r."machineId"
    AND r.ts >= w."startedAt"
    AND r.ts < COALESCE(w."endedAt", 'infinity')
);
```

- **Facile** : un ajout de mode demain (`CALIBRATION`) ne change rien.
- **Dur** : `PlannedStop` existe déjà avec `startAt`/`endAt` — soit on la
  duplique, soit on la migre. Duplication = deux vérités.
- **Réversible** : oui.

### Option 4B — Historiser chaque état dans sa propre table

`LearningModeHistory`, `SleepHistory`, `PlannedStop` conservée telle quelle.

- **Facile** : `PlannedStop` intacte ; chaque table porte ses champs propres
  (`sleepReason`, `sleepStartedFrom`, `learningDurationDays`) sans colonnes
  fourre-tout.
- **Dur** : trois `NOT EXISTS` dans chaque requête d'entraînement, à retenir à
  chaque fois. C'est exactement le genre d'oubli qui pollue silencieusement un
  jeu de données.

### Option 4C — Ne rien ajouter, exclure par `learningStartedAt` courant

- **Facile** : gratuit.
- **Dur** : **faux dès la deuxième transition**. Ne mérite d'être listé que pour
  être écarté explicitement.

---

# RECOMMANDATION

Contraintes réelles : **une petite équipe**, TimescaleDB déjà installé et
inutilisé, données **simulateur-first** (une machine simulée + un jetson, base
sur le point d'être réinitialisée), et l'obligation qu'un modèle **batte la
baseline à seuil fixe**.

Cette dernière contrainte tranche plusieurs arbitrages : **toute option qui
dérive l'étiquette du seuil courant condamne le modèle à imiter la baseline.**
C'est l'argument décisif contre 3B seul.

| Gap | Reco | Pourquoi |
|---|---|---|
| 1 Télémétrie | **1A** (long + hypertable + colonnes typées) | Le wide (1B) est une porte à sens unique qui exige de figer maintenant la liste des capteurs et un bucket, alors que la flotte réelle n'existe pas encore. Le long ne coûte qu'un pivot au moment de nourrir le modèle — un `crosstab`, pas une migration. **La base va être réinitialisée : le coût de backfill est nul aujourd'hui, et non nul dans un mois.** |
| — | **Prérequis : corriger le contrat `vibration`** | Émettre la magnitude brute *en plus* de `anomaly_score`. Aucun schéma ne rattrape une valeur écrasée en amont. À faire côté simulateur **et** edge. |
| 2 Régime | **2C** (dériver *et* historiser) | 2A seul rate `PLANNED_STOP` et `OFF`-par-silence ; 2B seul jette les 13 jours existants. Le recouvrement permet en prime de vérifier la dérivation contre l'observation. |
| 3 Épisodes | **3A**, backfill 3C **optionnel** | Le registre calcule déjà exactement la bonne fenêtre puis la jette. La rendre durable est un `INSERT` + un `UPDATE` — le plus petit changement du lot pour le plus grand gain. Avec 2 ordres clos et 0 `resolvedAt`, le backfill 3C n'apporte presque rien : à ne faire que s'il est gratuit. |
| 4 Exclusion | **4A** (table unique), **`PlannedStop` migrée dedans** | Trois `NOT EXISTS` à ne pas oublier (4B) finiront par être oubliés une fois. Une seule clause est vérifiable d'un coup d'œil. `PlannedStop` étant **vide (0 ligne)**, la migrer coûte exactement rien — **aujourd'hui**. |

**Ordre suggéré** — chaque étape a une valeur propre, indépendamment de la
suivante :

1. Contrat `vibration` brut (sans quoi le capteur le plus prometteur reste inutilisable)
2. `MachineModeWindow` + `FaultEpisode` — les deux tables *dont l'historique commence à leur création*
3. `MachineStateHistory` (2B) branchée sur `updateMachineStatus` et `LivenessService`
4. `SensorReading` + hypertable + compression
5. Vue de dérivation rétroactive (2A) pour récupérer les 13 jours existants

---

# ONE-WAY DOORS

| Décision | Pourquoi elle est chère à défaire | Échéance |
|---|---|---|
| **Long vs wide** | Le wide impose un bucket temporel : agréger est destructif, on ne reconstitue pas ce qu'on n'a pas gardé. Passer de wide à long exige de réémettre l'historique. | Avant la première écriture |
| **Contrat device `vibration`** | `Math.min(…, 1)` détruit la magnitude **à la source**. Chaque jour d'attente est un jour de vibration inexploitable — et le firmware d'une flotte réelle ne se met pas à jour d'un claquement de doigts. | **Le plus tôt possible** |
| **Historisation régime / modes / épisodes** | Ce ne sont pas des portes de *conception* mais des portes **temporelles** : la table est triviale à créer plus tard, l'historique manquant ne se rattrape jamais. | Avant toute campagne de collecte sérieuse |
| **Colonne de temps faisant autorité** (`createdAt` serveur vs `timestamp` device) | Changer d'axe temporel après coup décale tout l'historique. L'écart est de 10 ms en simulation, il ne le restera pas sur un vrai Jetson. | Avant `SensorReading` |
| **Granularité de `SensorType`** | Aujourd'hui `VIBRATION` est **un** capteur. Un accéléromètre 3 axes en fait trois. Si l'axe entre dans l'enum plutôt que dans une colonne, chaque nouveau capteur devient une migration d'enum. | Avec 1A |

**Ce qui n'est PAS une porte à sens unique** — et peut donc attendre :
chunk_time_interval, politiques de compression et de rétention, continuous
aggregates, index secondaires. Tous ajustables à chaud.

---

# ADR (brouillon) — Stockage de la télémétrie et des étiquettes pour l'apprentissage

**Statut :** proposé · **Date :** 2026-08-04 · **Décideurs :** _(à compléter — à finaliser avec le mentor)_

## Contexte

Excubia doit entraîner un détecteur d'anomalies non supervisé sur `current`,
`vibration` et `tower`, puis un prédicteur supervisé. L'inspection du 2026-08-04
établit que les quatre prérequis sont **PARTIAL ou MISSING** :

- la télémétrie vit dans `Event.data jsonb`, sans hypertable (0 dans
  `timescaledb_information.hypertables` alors que TimescaleDB 2.28.0 est
  installé) et sans index `(machineId, createdAt)` — l'extraction canonique fait
  un Seq Scan rejetant 80 831 lignes sur 91 613 ;
- `VIBRATION` **n'a aucune magnitude brute** : 0 ligne sur 12 274 porte `value`,
  seul `anomaly_score` existe, plafonné à 1 au contrat device (40 lignes
  saturées) ;
- le régime n'est qu'un champ courant écrasé ; aucune table d'historique ;
- `FaultEpisodeRegistry` calcule la fenêtre exacte de chaque panne **en mémoire**
  puis la jette à chaque redémarrage ;
- `SHADOW` et `sleepMode` ne sont que des flags courants — et les pannes
  survenues pendant ces périodes sont filtrées sans laisser de trace.

Contraintes : petite équipe ; TimescaleDB disponible ; données simulateur-first,
base sur le point d'être réinitialisée ; tout modèle doit battre la baseline à
seuil fixe (`SENSOR_THRESHOLDS`).

## Options considérées

1. **Télémétrie** — 1A long typé + hypertable · 1B wide bucketé · 1C indexer `Event` en place
2. **Régime** — 2A dériver de `Event.state` · 2B `MachineStateHistory` persistée · 2C les deux
3. **Épisodes** — 3A `FaultEpisode` durable · 3B reconstruire à la requête · 3C 3A + backfill
4. **Exclusion** — 4A `MachineModeWindow` unique · 4B une table par état · 4C flags courants

## Décision

> _À COMPLÉTER._ Recommandation du rapport : **1A + 2C + 3A + 4A**, précédées de
> la correction du contrat `vibration` (magnitude brute en plus du score).

## Conséquences

**Si la recommandation est retenue :**
- Le contrat device change → simulateur **et** edge à faire évoluer ensemble ;
  l'edge est du matériel déployé, la compatibilité ascendante n'est pas optionnelle.
- `Event` est conservé (append-only, source de vérité historique) ; `SensorReading`
  devient la table d'entraînement. Deux tables pendant la transition.
- `FaultEpisodeRegistry` gagne un effet de bord en base : il faut un balayage des
  épisodes laissés ouverts par un redémarrage.
- `PlannedStop` est absorbée par `MachineModeWindow` — **gratuit aujourd'hui
  (0 ligne), coûteux dès qu'elle sera peuplée.**
- L'historique de régime, de modes et d'épisodes **commence à la date de mise en
  place**. Les 13 jours existants ne seront couverts que par la dérivation (2A),
  avec le biais qu'elle porte.
- Sans ces changements : le détecteur `vibration` apprend sur une variable déjà
  seuillée et saturée, donc **ne peut pas battre la baseline** — il la reproduit.

**Non traité par cet ADR** : choix du modèle, pipeline d'entraînement,
serving/inférence, versionnement des jeux de données.

---

*Rapport en lecture seule. Aucune migration écrite, aucune instruction DDL
exécutée. Les commandes de la Phase 2 sont des **illustrations de forme**, pas
des scripts à lancer.*

---

# Addendum — 2026-09-21

Réévaluation des quatre exigences, sept semaines après. Le corps du document
n'est pas modifié : il décrit l'état au 2026-08-04, et sa valeur est d'être
daté. Ce qui suit dit ce qui a bougé, et ce qui n'a pas bougé.

La conclusion d'origine — *« Aucune des quatre exigences n'est MET »* — n'est
plus exacte. **Deux sont satisfaites, une partiellement, une reste ouverte.**

| # | Exigence | 2026-08-04 | 2026-09-21 |
|---|---|---|---|
| 1 | Télémétrie typée, cadence connue | PARTIEL | **PARTIEL** — voir ci-dessous |
| 2 | Historique des régimes reconstructible | PARTIEL | **SATISFAIT** |
| 3 | Épisodes de panne bornés et persistés | MANQUANT | **OUVERT** tel que spécifié, contourné ailleurs |
| 4 | Fenêtres d'exclusion interrogeables | MANQUANT | **SATISFAIT autrement** |

## 1 — Télémétrie : le grief d'indexation est levé, pas celui du typage

`Event` **porte désormais `@@index([machineId, createdAt])`**. Le constat
central du document — « pas d'index, donc Seq Scan à l'extraction » — ne tient
plus, et c'était le plus coûteux des quatre.

Ce qui reste vrai, mot pour mot : les valeurs vivent toujours dans `data Json`,
il n'existe **pas** de modèle `SensorReading` typé, et **aucune hypertable**
malgré TimescaleDB. `MlWindowScore` a été créé avec deux index et des
commentaires qui planifient explicitement sa conversion en hypertable — la
recommandation 1A a donc été adoptée pour les *scores*, pas pour les lectures
brutes.

## 2 — Historique des régimes : satisfait, par l'option 2C

`MachineStateSpan` + `MachineStateCategory` + `StopReasonSource`, migration
`20260907120000_machine_state_spans`, module `src/machine-state/`, et
`prisma/backfill-state-spans.ts` qui rejoue les registres d'épisodes et d'état
**comme classes pures** pour reconstituer le passé. C'est l'option 2C du
document — *dériver ET historiser* — appliquée à la lettre. Écrit dans
[machine-downtime.md](machine-downtime.md).

## 3 — Épisodes de panne : ouvert tel que spécifié

Il n'y a **pas** de table `FaultEpisode`, et `FaultEpisodeRegistry` est
toujours un `new Map<string, Episode>()` en mémoire : redémarrer le serveur
oublie les épisodes en cours.

Mais l'exigence sous-jacente — un magasin d'étiquettes bornées dans le temps —
est couverte autrement. `ValidationRequest` (migration `20260805090000`, soit
**le lendemain de cette revue**) persiste `FaultType`, un couple
`windowStart`/`windowEnd`, un déclencheur d'immuabilité
`validationRequest_freezeSnapshot_trg`, et un index unique partiel garantissant
un seul épisode ouvert par machine × métrique.

**Conséquence pour le ML, et elle est concrète :** la seule vérité terrain
durable du dépôt reste celle du simulateur, dans
`apps/jetson-simulator/api/prisma/jetson-simulator.db` — 8 épisodes, qui sont
l'origine des 107 fenêtres étiquetées de `datasets/v1`. Côté Excubia, rien
d'équivalent n'existe encore.

## 4 — Fenêtres d'exclusion : satisfait, mais pas par `MachineModeWindow`

Pas de `MachineModeWindow`. À la place, `MachineStateSpan.category` porte
`PLANNED_STOP`, `SLEEP` et `TELEMETRY_LOSS` comme catégories de première
classe — des intervalles interrogeables, ce qui était l'exigence réelle. Le
nom proposé n'a pas été retenu ; la propriété demandée l'est.

## Deux erreurs de fait dans le corps du document

- L'avertissement « la base vivante est **en retard de 3 migrations** » est
  caduc : les trois sont appliquées, et douze autres ont suivi.
- L'ADR final est toujours marqué **`proposé`, décideurs *(à compléter)***,
  alors qu'une partie de ses décisions a été livrée. Un ADR non tranché dont
  les décisions sont à moitié implémentées est pire que pas d'ADR : il laisse
  croire que le choix reste ouvert.

## Ce que la revue ne pouvait pas savoir

Elle demandait *« ce schéma peut-il nourrir un modèle ? »*. La réponse est
oui : le sidecar tourne, `MlWindowScore` se remplit. La question suivante —
*« et le modèle sert-il à quelque chose ? »* — a depuis reçu une réponse
mesurée, et elle est inconfortable. Voir
[ml-accuracy-report-v3-2026-09-20.md](ml-accuracy-report-v3-2026-09-20.md) et
les évaluations sur `datasets/v1`.

# Temps d'arrêt machine — combien, et pourquoi

Excubia savait dire ce qu'une machine **fait maintenant**. Il ne savait pas dire
combien de temps elle avait été arrêtée, ni pourquoi — et il ne pouvait pas
l'apprendre après coup.

`Machine.status` est un scalaire écrasé sur place : pas d'`updatedAt`, aucune
lecture de l'état précédent, aucune trace. Le temps passé dans un état était
**irrécupérable**. Le service de sommeil l'admettait lui-même en commentaire :
*« Phase 2 : vraie historique nécessite table SleepLog »*.

---

## 1. Trois mesures qui ont décidé la conception

Aucune de ces trois n'est une opinion. Toutes ont été prises sur les données du
dépôt avant d'écrire une ligne.

### `Machine.status` peut mentir

MA-SK-02 affichait `RUNNING` alors que son dernier relevé datait de **27 jours**.
`LivenessRegistry` est en mémoire, le serveur avait redémarré, et la machine
n'avait donc jamais été déclarée hors ligne.

**Conséquence directe :** rien ne repart de cette colonne au démarrage. La
reprise ferme les périodes ouvertes et n'en rouvre aucune.

### Filtrer les périodes courtes détruirait les vraies pannes

`CURRENT` et `TOWER` écrivent tous deux `Machine.status` toutes les 2 s. Un seul
relevé en surintensité fait basculer la colonne à `ERROR`, puis la trame `GREEN`
de la tour la ramène à `RUNNING` deux secondes plus tard.

| Vu depuis | Périodes `ERROR` | Durées |
|---|---|---|
| `Machine.status` | **155** | toutes **≤ 2 s** |
| `FaultEpisodeRegistry` | **7** | 48 à 54 s |

Un seuil « minimum 30 s » posé sur le premier flux n'en garderait **aucune** et
rapporterait zéro temps d'arrêt en panne. Le clignotement n'est pas du bruit à
filtrer : c'est une **course entre deux capteurs qui écrivent un seul champ**.
On ne débruite pas une course, on cesse de l'observer.

### La moitié du temps n'est pas observée

18 trous de télémétrie de plus de 120 s totalisent **55,9 h sur 116,8 h — 48 %**,
le plus long faisant 28,1 h. Un graphique qui totalise 100 % de la période
cacherait le fait le plus important du jeu de données.

---

## 2. Le modèle

`MachineStateSpan` : une période, une catégorie, une durée matérialisée, un
motif, et **qui l'a ouverte**.

```
RUNNING · IDLE · ERROR · PLANNED_STOP · SLEEP · TELEMETRY_LOSS
```

**Une pause est tout ce qui n'est pas `RUNNING`** — la définition de la
disponibilité au sens TRS. Chaque catégorie est mesurée séparément, donc « du
temps perdu » et « une panne » ne se confondent jamais.

`TELEMETRY_LOSS` est une catégorie **à part entière**. Quand le boîtier se tait,
l'état de la machine est **inconnu**, pas « arrêtée ». Les compter ensemble
ferait de la panne d'un boîtier le plus long arrêt du parc — ce qui est
exactement ce que les données actuelles produiraient.

Deux garanties vivent **en base**, pas dans le service :

```sql
CREATE UNIQUE INDEX "MachineStateSpan_open_key"
  ON "MachineStateSpan" ("machineId") WHERE "endedAt" IS NULL;
ALTER TABLE "MachineStateSpan" ADD CONSTRAINT "MachineStateSpan_interval_chk"
  CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");
```

L'index partiel rend « deux périodes ouvertes pour une machine »
structurellement impossible — le registre en mémoire ne survit pas à un
redémarrage, il ne peut donc pas le promettre. Le `CHECK` empêche une dérive
d'horloge de **soustraire** du temps au total, ce qui laisserait un total
plausible et faux.

> ⚠️ Prisma ne sait déclarer ni index partiel ni `CHECK`. Ils vivent dans le SQL
> de la migration seul. Prisma 6.19.2 ne propose plus de les supprimer
> (vérifié le 2026-09-26, EXCUBIA-48) ; le garde-fou `npm run migrate:check`
> (inclus dans `npm test` et la CI) échoue si une migration les supprime quand
> même. Liste : `apps/excubia-server/src/prisma/unmanaged-db-objects.ts`.

**Croissance** : une ligne par transition résolue, ~10 par machine et par jour.
100 machines sur un an ≈ 380 k lignes, soit **moins d'une semaine d'`Event`**.
Aucune partition, aucune rétention. C'est l'inverse de `MlWindowScore` — ne pas
transposer ce raisonnement-là.

---

## 3. La précédence

`MachineStateRegistry` garde la dernière contribution de chaque **source
nommée** et les réduit dans cet ordre. L'ordre *est* le raisonnement.

| # | Condition | Catégorie | Pourquoi ici |
|---|---|---|---|
| 1 | boîtier muet | `TELEMETRY_LOSS` | plus rien n'est connaissable |
| 2 | arrêt planifié actif | `PLANNED_STOP` | déclaré, et porteur d'un motif |
| 3 | `sleepMode` | `SLEEP` | idem |
| 4 | `episodes.anyFaulted()` | `ERROR` | ← hérite de l'anti-rebond de 30 s |
| 5 | capteur = RUNNING | `RUNNING` | |
| 6 | sinon | `IDLE` | tout le reste est du temps non produit |

**L'étape 4 porte tout le dispositif.** `ERROR` est *défini* par
`FaultEpisodeRegistry`, donc il hérite du `REARM_COOLDOWN_MS` existant et
n'introduit **aucune nouvelle constante**. Corollaire : la ligne de temps ne peut
jamais contredire les ordres de réparation, les deux sortant de la même source.

### L'hystérésis, et pourquoi elle ne s'applique presque jamais

**Mise à jour, lot « statut temps réel » (2026-09-20).** L'hystérésis est
désormais **asymétrique** et le délai de disponibilité vient de la **cadence
observée**.

Les deux nombres ne répondent pas à la même question, et c'est ce qui autorise
enfin qu'ils diffèrent :

| Nombre | Question | Valeur |
|---|---|---|
| `REARM_COOLDOWN_MS` | « est-ce le MÊME épisode de panne ? » | 30 s, inchangé |
| `FAULT_EXIT_DWELL_MS` | « la panne est-elle vraiment finie ? » | 30 s — même axe, même nombre |
| `MIN_DWELL_MS` | « le RÉGIME a-t-il changé ? » | `clamp(3 × cadence, 6 s, 30 s)` |

Un seul nombre pour les trois revenait à exiger d'un boîtier à 2 s la même
lenteur de confirmation que d'un boîtier à 30 s. L'edge réel garde donc 30 s
(plafond) ; un simulateur à 2 s confirme en 6 s.

Le détail par transition :

| Transition | Délai |
|---|---|
| vers `TELEMETRY_LOSS` / `PLANNED_STOP` / `SLEEP` | immédiat — testé **avant** la sortie de panne, pour qu'un boîtier qui meurt pendant une panne soit muet tout de suite |
| vers `ERROR` | immédiat, à la trame près |
| depuis `ERROR` | `FAULT_EXIT_DWELL_MS`, puis **antidaté** au retour réel |
| `RUNNING` ↔ `IDLE` | `MIN_DWELL_MS`, antidaté |
| première période | immédiat |

La sortie de panne est confirmée parce que `anyFaulted` retombe à `false` dès le
premier relevé sain : fermer là produisait des périodes `ERROR` de
`durationSec = 0` dès que la métrique oscillait autour de son seuil — on en
mesurait en base. Une rechute dans la fenêtre laisse désormais **une seule**
période continue.

Et la période est **antidatée** au moment où la contribution a changé, pas à
celui où on a fini d'en être sûr. Sans cela, chaque frontière glisserait de
30 s : chaque arrêt paraîtrait 30 s plus court et chaque marche 30 s plus
longue, systématiquement et dans le même sens.

---

## 4. Le motif

Trois sources, par précédence, **résolues à l'ouverture et jamais re-résolues**.

| Source | Consultée | D'où vient le motif |
|---|---|---|
| `PlannedStop` | à l'ouverture | les 7 valeurs de `PlannedStopType` |
| `sleepMode` | à l'ouverture | `Machine.sleepReason` |
| Technicien | par cron, après 10 min | `BREAKDOWN` · `MAINTENANCE` · `SHIFT_END` · `OTHER` |

Un arrêt planifié déclaré **après coup n'est pas crédité rétroactivement**.
L'alternative — des motifs mutables — ferait que le rapport d'hier et la
relecture d'aujourd'hui diffèrent sur la même journée, ce qui est inacceptable
pour une mesure.

### La question au technicien existait déjà, entièrement

`ValidationKind.STOP_REASON`, le vocabulaire des quatre réponses, le texte de la
question, la validation Joi, le filtre `eventId: null` de la file mobile mis là
exprès pour laisser passer ces demandes, et l'écran mobile à quatre boutons :
**tout était construit et inerte**. Le seul appelant d'`open()` était la
passerelle MQTT, en dur sur `FAULT_REAL`.

Ce lot n'ajoute que le déclencheur. **Le mobile ne change pas d'une ligne.**

### `MACHINE_STATE`, et ce qu'il achète

L'index partiel `ValidationRequest_open_episode_key` porte sur
`(machineId, metric)` et **ne discrimine pas `kind`**. Une question d'arrêt
utilisant une métrique capteur entrerait donc en collision avec une question de
panne sur la même machine.

Une valeur d'enum à elle seule rend la collision **structurellement
impossible** — sans toucher à un index vivant, et sans affaiblir la garantie
d'unicité qui protège les étiquettes `FAULT_REAL`. Troisième application de la
règle après `FUSION` et `ML_CURRENT`.

### Ne pas enterrer la file du technicien

Quatre couches, dont une qui n'est pas du code :

1. **Un plancher de 10 minutes.** Symétrique du TTL de 72 h : 72 h est le point
   au-delà duquel le technicien ne se souvient plus, 10 min celui en deçà duquel
   il n'y avait rien à retenir.
2. **Une seule question ouverte par machine**, garanti par l'index partiel.
3. **Un calendrier d'arrêts planifiés utilisable.** `POST /escalation/planned-stops`
   ne pouvait **jamais** réussir : Prisma exige `createdBy`, le schéma Joi ne le
   déclarait pas, et `unknown(false)` interdisait à l'appelant de le fournir.
   C'est corrigé, et c'est le vrai remède : un changement d'équipe déclaré est
   un changement d'équipe qu'on ne demande pas.
4. **Un coupe-circuit** à 6 questions par machine et par jour, qui **le dit**
   quand il se déclenche — le problème est alors la machine, pas la file.

**Exclusions.** `TELEMETRY_LOSS` (mauvaise question à la mauvaise personne) ·
`ERROR` (cette période a déjà produit un ordre de réparation **et** une question
`FAULT_REAL` ; une seconde donnerait deux étiquettes de qualités différentes sur
un seul fait) · `PLANNED_STOP` et `SLEEP` (motif déjà connu).

La réponse est lue **par jointure** sur `validationRequestId`, jamais recopiée
sur la période : une copie pourrait diverger, une jointure sur une colonne
`@unique` ne le peut pas.

---

## 5. Lire les chiffres

```
GET /downtime/summary?from&to&machineId     analytics:read
GET /downtime/spans?machineId&from&to       analytics:read
GET /downtime/machines/:id/current          machine:read
```

Permission **réutilisée** et non `downtime:read` : une clé neuve renverrait 403
à tout le monde — rôles admin compris — tant que le catalogue **et** la
resynchronisation des rôles système ne seraient pas édités.

La réponse impose l'honnêteté :

```ts
{ periodSec, observedSec, unobservedSec,
  byCategory, byReason,
  availabilityObserved,     // marche / (observé − perte télémétrie)
  availabilityWallClock }   // marche / période
```

`unobservedSec` n'est **jamais nul par construction** — sur les données
actuelles il vaut 48 %. Et les **deux** disponibilités sont rendues : elles
diffèrent d'un facteur proche de 2, soit la différence entre « 97 % disponible »
et « 52 % disponible ». N'en rendre qu'une, c'est choisir à la place du lecteur.

### Le découpage aux bornes, vérifié contre PostgreSQL

Fenêtre du 10 au 20 janvier, périodes synthétiques passées dans la clause
exacte du service :

| Période | Retenue | Comptée |
|---|---|---|
| entièrement dedans | oui | 2 j |
| à cheval sur le début / la fin | oui | 2 j — **tronquée** |
| englobe toute la fenêtre | oui | 10 j — la fenêtre, pas la période |
| entièrement avant / après | **écartée** | vaudrait **−5 j** |
| **en cours depuis avant** | oui | **10 j** — sans `COALESCE` : **zéro** |

Les deux dernières lignes sont les seules qui comptent. Sans la clause `WHERE`,
une période hors fenêtre **soustrairait** du temps au total. Et une machine
arrêtée depuis trois jours afficherait zéro temps d'arrêt jusqu'à son
redémarrage — le total le plus rassurant possible, au pire moment.

> **`$queryRaw` contourne entièrement `TenantPrisma`.** Le `companyId` est
> injecté explicitement dans la requête ; l'extension n'offre ici aucune
> protection.

### Deux définitions coexistent, sous des noms différents

`analytics.getKpis` continue de rendre `totalDowntimeMinutes` =
`Σ(RepairOrder.resolvedAt − createdAt)`, qui est la **latence de traitement des
ordres**, pas l'arrêt des machines : une machine arrêtée une nuit sans ticket y
compte pour zéro ; un ticket resté ouvert sur une machine qui tourne y compte
pour une nuit.

Le redéfinir en place changerait un chiffre affiché sur deux écrans sans que
personne puisse dire quelle définition il regarde. Les deux coexistent jusqu'à
ce que la nouvelle soit établie.

---

## 6. La reprise au démarrage

Les périodes restées ouvertes sont fermées **à la dernière observation, jamais à
`now()`**. Fermer à l'instant présent attribuerait la panne du *serveur* au temps
d'arrêt de la *machine*, en silence et pour toujours — un serveur redémarré après
un week-end ajouterait 48 h à une machine qui tournait.

Elles sont marquées `closedByRecovery` : leur durée est une **borne, pas une
mesure**. Un consommateur qui l'ignore publie un chiffre faux sans le savoir.

**Rien n'est rouvert.** Le trou jusqu'à la période suivante est du temps non
observé, et l'API le rapporte comme tel.

Un chien de garde à la minute couvre ce que `LivenessService` ne peut pas :
celui-ci ne se déclenche que pour les boîtiers qu'il a *vus vivants*, donc une
machine silencieuse depuis le démarrage n'est jamais signalée — c'est exactement
pourquoi MA-SK-02 affichait `RUNNING`.

---

## 7. Reconstituer le passé

```bash
npx ts-node prisma/backfill-state-spans.ts            # simulation
npx ts-node prisma/backfill-state-spans.ts --apply    # écrit
```

Un **script, pas une migration** : une migration qui calcule des lignes dérivées
ne se rejoue pas et ne se corrige pas. L'idempotence est explicite — on supprime
les lignes `backfill:%` et on recommence.

Il **réutilise les deux registres**, qui sont des classes pures, plutôt que de
réimplémenter la logique. C'est ce qui garantit qu'une période reconstituée et
une période enregistrée en direct sortent de la même définition.

Résultat sur les données actuelles :

```
RUNNING            37 périodes   107,4 h
TELEMETRY_LOSS     30 périodes    59,5 h
ERROR               7 périodes     0,1 h
IDLE                0 périodes
```

**Les 7 épisodes `ERROR` sont l'oracle** : une mesure SQL indépendante sur les
187 relevés `OVERCURRENT` en donne 7, de 48 à 54 s. La reconstitution en donne 7,
de 50 à 56 s — **+2 s systématiques**, parce que la passerelle appelait
`updateMachineStatus` *avant* `episodes.observe` et que `anyFaulted` reflétait
donc la trame précédente. Le script **reproduisait** ce décalage au lieu de le
corriger : corriger d'un côté et pas de l'autre ferait deux populations qu'on ne
pourrait plus additionner.

> **Depuis le lot « statut temps réel » (2026-09-20), le décalage n'existe plus
> des deux côtés.** `episodes.observe` précède `updateMachineStatus` dans les
> quatre handlers, et `backfill-state-spans.ts` a été réordonné dans le même
> lot. Mesuré avant/après sur le parc de démonstration : entrée de panne
> **+2,05 s → +0,00 s**. Une reconstitution produite avant ce lot porte donc
> l'ancien décalage et ne doit pas être additionnée à une plus récente.

**Aucun `IDLE`, et c'est attendu** : le flux `Event` ne contient aucun `STANDBY`,
`ORANGE` ni `RED`. L'axe disponibilité n'a littéralement aucun signal dedans, et
le script n'en fabrique pas.

**Aucun motif n'est récupérable.** `PlannedStop` est vide, `wake()` détruit
`sleepReason` et `sleepStartedAt`, et personne ne peut se rappeler aujourd'hui
pourquoi une machine s'est arrêtée il y a un mois. Toute période reconstituée
porte `reasonSource = UNRESOLVED` — qui est une **réponse** (« on a cherché, on
ne sait pas »), distincte d'un `null` qui signifierait « on n'a pas encore
cherché » et ferait poser la question un mois après les faits.

Une garde refuse l'écriture si la reconstitution chevauche l'enregistrement en
direct : le direct écrit avec l'horloge de Node, la reconstitution avec celle de
la base, et un recouvrement compterait le même temps deux fois — avec deux
horloges différentes, donc sans même que les doublons soient identiques.

---

## 8. Un bug corrigé au passage

`handleFusionEvent` passait le littéral `'IDLE'`, absent du `statusMap`, donc
replié sur `'OFF'` : **une machine au ralenti était enregistrée à l'arrêt.**

La table est corrigée, **pas l'appelant** — le même bug avait déjà été corrigé une
fois côté appelant sur le chemin TOWER, ce qui désignait la table comme la pièce
fragile. Elle est désormais extraite en fonction pure et testée, et son repli est
devenu bruyant : `data.state` arrive brut du fil, une mise à jour de firmware
peut y mettre n'importe quoi, et ce n'importe quoi devenait un arrêt machine
enregistré en silence.

`machineStatusFor` utilise `Object.hasOwn` et non `!== undefined` : une trame
portant `state: "constructor"` résolvait une propriété héritée d'`Object.prototype`
et faisait écrire une **fonction** dans `Machine.status`.

---

## 9. Limites connues

| | |
|---|---|
| ~~**Décalage d'une trame sur la frontière `ERROR`**~~ | **Corrigé le 2026-09-20.** `episodes.observe` précède désormais `updateMachineStatus` dans les quatre handlers ; la frontière est posée à la trame près (mesuré +0,00 s). Le point d'insertion reste unique |
| **`IDLE` sans signal** | tant que les capteurs ne produisent ni `STANDBY` ni `ORANGE`, l'axe disponibilité reste binaire |
| **Deux horloges** | le direct écrit avec Node, la reconstitution avec la base. Les populations ne se chevauchent jamais, et une assertion le vérifie |
| **Pas d'affichage** | `/downtime/spans` a la forme d'un diagramme en bandes ; construire l'image avant que les chiffres soient fiables ne fait que rendre des chiffres faux persuasifs |
| ~~`DowntimeThreshold` / `DowntimeAlert`~~ | **retirés** (EXCUBIA-47) : aucun writer, aucune graine, jamais d'alerte écrite. Migration `20260926160000_drop_dead_downtime_models`, qui refuse de tourner si l'une des tables contient une ligne. Une alerte de temps d'arrêt, si on en veut une, se construira sur `MachineStateSpan` |
| **Pas de TRS** | il manque performance et qualité. On livre la disponibilité, et on l'appelle disponibilité |

Voir aussi : [sensors-and-faults.md](sensors-and-faults.md) ·
[validation-requests.md](validation-requests.md) · [escalation.md](escalation.md)

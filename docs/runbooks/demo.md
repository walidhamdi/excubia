# Runbook — la démonstration

Ce document décrit le parcours qu'on montre, ce qui doit être vrai pour qu'il
fonctionne, et quoi faire quand il ne se passe rien.

**Une commande :**

```bash
./scripts/demo-up.sh
```

Idempotente. Les composants déjà démarrés sont détectés et non redémarrés.
Arrêt : `./scripts/dev-down.sh`.

---

## Le parcours

```
Simulateur :4200  — « walid-01 (demo) » → capteur current → Déclencher
   ↓ MQTT  excubia/machines/{matricule}/current   → mosquitto :1883
Backend :3001     — Event (OVERCURRENT) → RepairOrder CRITICAL
                  → règle « Escalade walid-01 » (palier 0) → niveau 1 → push
   ↓ Socket.IO
Dashboard :5173   — l'ordre apparaît
Mobile :8081      — le technicien accepte, puis résout
```

**Mesuré** : de la trame à la notification, moins d'une seconde. Du clic
« Déclencher » à l'ordre, **environ 20 s** — c'est la rampe AR(1) du
simulateur qui met le courant de 3 A à plus de 9 A, pas une latence du
système.

## Comptes

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| CLIENT_ADMIN | `admin@excubia.local` | `admin1234` |
| TECHNICIAN | `tech@excubia.local` | `tech1234` |
| SUPER_ADMIN | `super-admin@excubia.local` | `superadmin1234` |

Ce sont ceux que le seed crée. Le `admin@fixtronix.com / fixtronix2026` de
l'ancien README n'a jamais existé en base.

Surchargeables : `CLIENT_ADMIN_EMAIL`, `CLIENT_ADMIN_PASSWORD`,
`SEED_TECHNICIAN_EMAIL`, `SEED_TECHNICIAN_PASSWORD`, `SUPER_ADMIN_PASSWORD`.

Chaque compte seedé est rattaché à son **rôle système** (`roleId`) — c'est lui,
pas l'enum `role`, qui porte les permissions. Jusqu'au 2026-09-22 le seed ne le
posait pas : sur une base neuve les trois comptes se connectaient **sans aucune
permission**, et `tech@excubia.local` recevait l'escalade puis prenait un
`403 ticket:update` sur « accepter ». Relancer le seed répare une base
existante ; un rôle changé par un opérateur est conservé.

## Déclencher un défaut

`demo-up.sh` imprime la commande exacte, avec les identifiants réels :

```bash
curl -X POST http://localhost:3100/jetsons/<jetsonId>/sensors/<sensorId>/trigger
```

Ou, dans l'interface : **:4200 → « walid-01 (demo) » → capteur `current` →
Déclencher**. Le défaut est un `target` à **12,5 A** pendant **60 s** ; le
seuil `classifyCurrent` est à **9 A** (`src/mqtt-gateway/sensor-thresholds.ts`).

---

## Scénario 2 — faire parler le modèle

Le premier scénario montre la **règle à seuils**. Celui-ci montre le **modèle**,
et surtout la différence entre les deux.

### Pourquoi une autre machine

`walid-01` n'a pas de baseline ML. `ml-baseline.service.ts` est catégorique :
**pas de baseline, pas de score**, et jamais d'emprunt à une autre machine. Ses
fenêtres sont écrites en `BOOTSTRAP` avec des colonnes de score nulles — un
trou avoué plutôt qu'un score inventé.

`MA-SK-02` en a une, gelée : `mean 3,2125 · std 1,4125 · 12 954 fenêtres`.
C'est donc elle qui porte la démonstration ML. `demo-up.sh` câble les deux.

> **Geler une baseline (EXCUBIA-21).** Les baselines de MA-SK-02 ont été posées
> à la main, avant qu'un appelant de `MlBaselineService.freeze()` existe. Deux
> chemins désormais, mêmes critères (5 000 fenêtres, 7 jours, deux paliers de
> charge — surchargeables) :
>
> - `POST /ml/baselines/:machineId/freeze` — permission plateforme
>   `ml:baseline-freeze` (SUPER_ADMIN). Corps optionnel
>   `{ modelVersion, minWindows, minDays }` ; version par défaut = celle du
>   sidecar. `201` gelée · `409` déjà gelée · `422` + raison si l'historique ne
>   suffit pas · `503` sidecar injoignable sans version. État :
>   `GET /ml/baselines/:machineId`.
> - `npx ts-node prisma/freeze-ml-baseline.ts --machine <id|matricule>
>   --model-version <v> [--min-windows N] [--min-days N]` — le serveur en marche
>   la voit sous 5 minutes, sans redémarrage.
>
> Une baseline gelée **ne se remplace pas**.

### Qui voit l'ordre — MA-SK-02 est dans une autre société

**MA-SK-02 n'appartient pas à « Excubia Demo »**, la société des comptes du
seed : elle est dans **« SKANDER COMPANY »** (`skander-company`). Le seed ne la
crée pas — il ne crée que `walid-01`. Conséquences, constatées le 2026-09-22 :

- `admin@excubia.local` ne voit **ni la machine ni ses ordres**. L'isolation
  par société fait son travail : la liste est vide, et
  `GET /repair-orders/:id` rend un `200` sans corps.
- L'escalade part vers les techniciens de **cette** société (mesuré :
  `tech.karim@excubia.dev`), pas vers `tech@excubia.local`.
- **Pour montrer l'ordre du modèle** : se connecter en
  `super-admin@excubia.local`, puis choisir « SKANDER COMPANY » dans le
  sélecteur de société du tableau de bord.
- **Sur une base neuve, MA-SK-02 n'existe pas** : `demo-up.sh` crée bien son
  boîtier simulé, mais ce boîtier publie pour une machine absente. Le
  scénario 2 n'est reproductible que sur la base de développement.

### 2a — défaut AU-DESSUS du seuil : le modèle confirme, il n'ouvre rien

Déclencher à 12,5 A sur MA-SK-02. Mesuré :

| Fenêtre | score | alerte | moyenne | écart |
|---|---|---|---|---|
| 12:18:16 | 0,5497 | non | 3,09 A | −0,08 σ |
| **12:18:36** | **0,7330** | **oui** | 4,66 A | 1,02 σ |
| 12:19:16 | 0,7139 | oui | 10,08 A | 4,86 σ |
| 12:20:36 | 0,6679 | non | 3,67 A | 0,33 σ |

Le modèle détecte. Il n'ouvre **pas** de second ordre, et le journal le dit :

```
[ML] MA-SK-02 — anomalie confirmee par le modele (score 0.733 > 0.702),
le detecteur a seuils couvre deja cet episode : aucun ordre supplementaire
```

C'est `decideMlAlert` (`src/mqtt-gateway/ml-alert-policy.ts`) qui rend
`suppressed-by-threshold`. **La précédence au seuil n'est pas esthétique** :
le seuil tranche sur une trame (~2 s), le modèle sur une fenêtre de 60 s qu'il
faut d'abord remplir. Quand les deux voient le même défaut, le seuil a toujours
parlé le premier et son ordre existe déjà.

### 2b — défaut SOUS le seuil : le modèle ouvre seul

C'est le cas d'usage qui justifie le modèle. Régler le défaut à **7,5 A** :
au-dessus de `runningBelow = 5` donc classé `PEAK`, mais sous
`peakBelow = 9` donc **jamais** `OVERCURRENT`.

```bash
curl -X PUT http://localhost:3100/jetsons/<jid>/sensors/<sid> \
  -H 'Content-Type: application/json' \
  -d '{"faultValue":7.5,"faultAfterSec":5,"faultDurationSec":150}'
curl -X POST http://localhost:3100/jetsons/<jid>/sensors/<sid>/trigger
```

Sur 120 trames : **77 `PEAK`, 43 `RUNNING`, zéro `OVERCURRENT`** (max 7,84 A).
La règle est muette du début à la fin. Et l'ordre arrive quand même :

```
HIGH | OPEN | Anomalie detectee par le modele (IsolationForest
v2-current-20260825) : score 0.704 > seuil 0.702, moyenne 5.01 A sur une
fenetre de 60 s. Le detecteur a seuils n'a rien signale sur cette fenetre.
```

`HIGH`, non `CRITICAL` — le modèle signale une dérive, pas une urgence.

### Ce que la trace dit vraiment, et qu'il faut dire aussi

Pendant tout le plateau à 7,5 A, le modèle a scoré **0,61 à 0,68 — sous son
propre seuil de 0,7017**. Il n'a franchi la barre qu'à **0,7035**, au moment où
le défaut **redescendait**, sur une fenêtre mixte (moyenne 5,01 A, max 7,62 A).

| t | moyenne fenêtre | écart | score | alerte |
|---|---|---|---|---|
| plateau | 7,57 A | 3,09 σ | 0,6159 | non |
| plateau | 7,50 A | 3,04 σ | 0,6180 | non |
| descente | 5,68 A | 1,75 σ | 0,7000 | non |
| **descente** | **5,01 A** | **1,27 σ** | **0,7035** | **oui** |

**Le modèle a détecté le changement, pas le niveau.** Un défaut soutenu à
3 σ lui paraît « élevé mais plausible » — la baseline synthétique a un
écart-type de 1,4125 parce que ses données sont trimodales (repos à 0,05 A,
paliers à 3,2 et 4,4 A). Ce qui le fait réagir, c'est la fenêtre à cheval,
dont l'écart-type et l'étendue sont élevés.

Conséquence pratique : **sur un défaut lentement croissant, ce modèle alertera
tard et pour la mauvaise raison.** C'est cohérent avec l'évaluation sur données
réelles (`ml-research/learning/walkthroughs/02_first_real_evaluation.md`), où la
règle à 9 A bat le modèle sur tous les axes. Le modèle n'est pas prêt à porter
seul une décision d'exploitation.

---

## Quand rien ne se passe

Par ordre de fréquence.

### 1. L'épisode est déjà ouvert

**De loin la cause la plus probable.** Un ordre est créé sur le **front
montant** uniquement : `FaultEpisodeRegistry.observe()` renvoie `opened` la
première fois, puis `ongoing`. Un second déclenchement pendant que le courant
est encore au-dessus de 9 A ne crée **rien**, et c'est voulu — sans cela une
seule panne ouvrirait un ordre toutes les 2 s.

Laisser le courant redescendre (~60 s, la durée du défaut), vérifier que
l'état est repassé à `RUNNING`, puis redéclencher :

```sql
SELECT state, data->>'rms' FROM "Event"
WHERE "machineId" = '2ea5a4dd-5c72-4955-a7c5-90307fdb02f8'
ORDER BY "createdAt" DESC LIMIT 1;
```

### 2. Le boîtier simulé n'est pas câblé

Le lien entre un boîtier simulé et une machine Excubia est le **matricule** :
c'est lui qui voyage dans le topic. Un boîtier dont le matricule ne
correspond à aucune machine publie dans le vide, sans erreur nulle part.

```bash
curl -s http://localhost:3100/jetsons | grep 2ea5a4dd
```

Vide ⇒ relancer `./scripts/demo-up.sh`, qui recrée le câblage.

### 3. La machine est en SHADOW, ou endormie

`createAutoTicket` a trois verrous. Les deux premiers sont silencieux côté
interface — le journal du backend les dit, lui :

```
[SHADOW] walid-01 en mode rodage — événement enregistré, PAS de ticket créé
[SLEEP]  walid-01 en sommeil — événement ignoré
```

```sql
SELECT "learningMode", "sleepMode" FROM "Machine" WHERE name = 'walid-01';
```

Doit être `ACTIVE` / `false`. Le seed le garantit, y compris au reseed.
**`SHADOW` reste le défaut du schéma**, et c'est volontaire : une machine de
production observe 30 jours avant d'agir.

### 4. Aucune politique d'escalade ne correspond

Le troisième verrou, et le plus brutal : l'ordre n'est pas seulement non
notifié, il est **refusé**.

```
[ESCALADE MANQUANTE] Ordre REFUSE — walid-01 : aucune politique d'escalade
ne correspond a cette machine, personne ne serait prevenu.
```

```sql
SELECT name, "machineId" IS NOT NULL AS palier_0, "isActive"
FROM "EscalationRule" WHERE "companyId" = (SELECT id FROM "Company" WHERE slug='default');
```

Le seed crée « Escalade walid-01 » avec `machineId` renseigné, ce qui la place
au **palier 0** de `findMatchingRule` — le plus spécifique, donc insensible à
l'ajout ultérieur d'une règle par zone ou par marque.

### 5. Le broker est injoignable

`demo-up.sh` le sonde et le dit. À la main :

```bash
docker exec excubia-mosquitto mosquitto_sub -h localhost -t 'excubia/#' -v
```

### 6. Le modèle ne score rien (scénario 2)

Aucune erreur nulle part : les fenêtres de MA-SK-02 s'écrivent en `BOOTSTRAP`,
score nul, et le modèle n'ouvre jamais d'ordre.

```sql
SELECT mode, "modelVersion", count(*) FROM "MlWindowScore"
WHERE "createdAt" > now() - interval '5 minutes' GROUP BY 1, 2;
```

MA-SK-02 doit être en `ACTIVE` avec `v3-current-1m`. Au démarrage, le journal
du backend doit dire `scoring ML actif, modele v3-current-1m`. Deux causes
constatées :

- **Le backend a démarré avant le sidecar.** Il lit la version du modèle une
  seule fois, au démarrage : sans réponse, il retient `unknown`, ne trouve
  aucune baseline sous ce nom, et tout part en `BOOTSTRAP`. `demo-up.sh` démarre
  désormais le sidecar d'abord, mais **un backend déjà up n'est pas
  redémarré** : le relancer une fois `:8001/health` à `200`.
- **Le sidecar est sain mais injoignable.** Après un redémarrage de Docker,
  `excubia-ml` était `healthy` sans port publié (`docker ps` n'affiche rien
  dans la colonne des ports). Le recréer :
  `docker compose -f apps/excubia-ml/docker-compose.yml up -d --force-recreate`.

---

## Ce qu'on ne montre pas, et pourquoi

| Sujet | Raison |
|---|---|
| `apps/excubia-dashboard-ng` | 4 fonctionnalités sur ~13, et sa `NoRefreshStrategy` suppose un JWT de 24 h alors que les jetons d'accès durent 15 min : déconnexion en pleine démo. Tourne sur :4201. |
| Le boîtier Jetson physique | `POST /machines/register` sans secret d'enrôlement → 401. L'edge est en retard sur le contrat du serveur. |
| Analytique conversationnelle | Stub assumé (`machines.controller.ts`) — aucun moteur LLM/RAG branché. |
| Commandes vers les boîtiers | Aucun canal MQTT sortant : `delivered: false`. |
| Notifications push réelles | `validation/push.service.ts` journalise ce qu'il aurait envoyé. L'escalade en base, elle, est réelle. |
| Le score ML dans l'interface | `MlWindowScore` est écrit en base mais aucun endpoint ne l'expose. Voir `docs/ml-accuracy-report-v3-2026-09-20.md`. |

## Remettre à zéro entre deux démos

```bash
cd apps/excubia-server && npx prisma db seed   # idempotent
```

Ne supprime pas les ordres existants. Pour repartir d'une base vide :
`./scripts/dev-down.sh --hard` puis `./scripts/demo-up.sh`.

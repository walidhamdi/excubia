# Performance et passage a l'echelle — cache, plafonds, files

**Date :** 2026-09-30
**Portee :** `apps/excubia-server`. Chemins relatifs a ce dossier sauf mention.

Ce document dit ce qui est **en place** (lot 1 : Redis optionnel, cache,
plafonds partages) et ce qui **reste a faire**, par ordre de rendement. Chaque
point du reste-a-faire cite l'endroit exact du code : une recommandation sans
adresse ne se realise jamais.

---

## 1. Ce qui est en place

### Redis, optionnel

- `REDIS_URL` absent : tout reste **en memoire, par processus** — le
  comportement d'avant. Suffisant pour UNE instance.
- `REDIS_URL` pose : cache et compteurs sont **partages entre replicas**.
- `src/redis/redis.module.ts` fournit `REDIS_CLIENT` (`ioredis` ou `null`),
  prefixe `REDIS_KEY_PREFIX` (defaut `excubia:`).
- Service `redis` dans `docker-compose.yml` / `docker-compose.dev.yml` : sans
  persistance, `maxmemory 256mb`, `volatile-lru` (n'evince que des cles a TTL —
  toutes les cles du lot 1 en ont un). `scripts/demo-up.sh` le demarre.
- **Fail-open partout** : Redis en panne, le cache retombe sur la base, le
  plafond et le verrou retombent sur la memoire. L'API ralentit, elle ne tombe
  pas.

### Authentification : principal en cache, invalide a l'ecriture

Avant : `JwtAuthGuard` faisait **une requete `user` + role par requete HTTP**.
Apres : `src/auth/principal.service.ts`, deux cles :

| Cle | Contenu | Invalidee par |
|---|---|---|
| `auth:user:{id}` | `id, role, companyId, isActive, roleId` | `UsersService.update/delete`, `RolesService.assign`, changement de `scopeKind` d'un role (ses porteurs) |
| `auth:role:{id}` | `id, name, permissions` | `RolesService.update/remove`, resynchronisation des roles systeme au boot |

La promesse « un droit retire vaut des la requete suivante » tient toujours :
chaque ecriture **via l'API** supprime la cle apres l'ecriture en base. Le TTL
(`AUTH_CACHE_TTL_SECONDS`, 60 s, `0` = pas de cache) ne couvre que les
ecritures **hors API** (SQL direct, scripts, tests) et une course etroite
(lecture commencee avant une ecriture, stockee apres son invalidation).

**Regle pour tout code futur qui ecrit `User` ou `AccessRole`** : appeler
`PrincipalService.invalidateUser` / `invalidateRole` apres l'ecriture. Les e2e
qui ecrivent directement par Prisma le font aussi (`test/rbac.e2e-spec.ts`,
`test/tenant-isolation.e2e-spec.ts`).

La passerelle socket (`src/mqtt-gateway/events.gateway.ts`) passe par le meme
service au handshake et a la reauthentification.

### Plafonds de debit

- `ThrottlerModule` stocke ses compteurs dans Redis quand il est configure
  (`src/redis/resilient-throttler.storage.ts`), en memoire sinon.
- **Defaut corrige** : `@nestjs/throttler` v6 applique chaque compartiment
  nomme a chaque route. Le compartiment `auth` a 60/min bornait donc **toute
  l'API** a 60/min par route et par IP, pas seulement l'identification. Il est
  desormais inerte par defaut (300, comme `default`) et ne se resserre que la
  ou `@Throttle({ auth })` le demande.
- Nouveaux plafonds :
  - `POST /machines/register`, `POST /jetsons/enroll` : 30/min
    (`src/machines/enroll-throttle.ts`). Seul le defaut (300/min) bornait les
    essais sur le secret d'enrolement.
  - `POST /upload/*` : 60/min. Un televersement peut peser ~50 Mo.
  - `GET /events?limit=` : plafonne a 500 (`src/events/events.controller.ts`).
    Une seule requete pouvait charger toute la table Event.
- Verrouillage de connexion (`src/auth/login-attempt.registry.ts`) : compteurs
  dans Redis (script Lua atomique — les essais paralleles ne se marchent pas
  dessus), memoire sinon.

### Agregats de tableau de bord en cache

Cle = portee de l'appelant (`src/cache/cache-key.ts#readScopeKey` : societe +
role, ou plateforme + selection) + parametres. Une societe ne peut pas recevoir
l'agregat d'une autre, et un `companyId` etranger est refuse (403) aussi sur un
succes de cache. Les fenetres glissantes (`from`/`to` a la milliseconde) sont
arrondies a l'intervalle du TTL, sinon aucune cle ne se repeterait.

| Endpoint | TTL | Pourquoi |
|---|---|---|
| `GET /analytics/health` | 10 s | Interroge toutes les 10 s par chaque onglet des deux dashboards, avec un `count` sur toute la table Event. Seul le bloc base est en cache ; uptime et memoire restent ceux du processus. Les 4 `count` passent aussi en parallele. |
| `GET /analytics/kpis` | 60 s | Charge tous les ordres filtres + un GROUP BY sur Event |
| `GET /ml/accuracy` | 60 s | 4 agregations SQL + un appel au sidecar |
| `GET /downtime/summary` | 30 s | 2 agregations SQL brutes |

Aucune ecriture ne les invalide : ce sont des tableaux de bord, un chiffre vieux
d'un TTL y est acceptable.

### Tester avec Redis

```bash
docker compose up -d redis
REDIS_URL_TEST=redis://localhost:6379/15 npx jest src/cache src/auth   # memoire ET redis
```

Les e2e tournent en memoire par defaut. Avec `REDIS_URL`, les compteurs de
plafond sont **partages entre suites**, comme ils le sont entre replicas en
production : lancer une suite a la fois sur une base Redis videe
(`redis-cli -n 14 flushdb`), sinon les connexions des suites precedentes
consomment le plafond de `/auth/login` des suivantes.

---

## 2. Reste a faire — P1 : chemin chaud et cout

1. ~~**Cacher la resolution matricule → boitier + machine**~~ — **FAIT
   (2026-09-30).** `src/cache/ingest-target-cache.service.ts` : table en
   memoire dans le processus qui ingere (zero aller-retour par trame),
   invalidation diffusee par pub/sub Redis quand il est configure, TTL de 60 s
   en filet. Les absents sont retenus aussi (un emetteur inconnu repete sa
   trame). Invalidation TOTALE apres chaque ecriture de `Jetson.matricule`,
   `Jetson.machineId`, `Machine.name/companyId/learningMode/sleepMode`, et
   chaque creation ou suppression de boitier ou de machine — la valeur porte
   `sleepMode` et `learningMode`, que lisent les gardes qui taisent une machine
   endormie ou en rodage. Crochets : `MachinesService.create/update/delete`,
   `MachineLearningService.setLearningMode`, `MachineSleepWakeService`
   (sommeil, reveil), `WakeService` (reveil automatique),
   `JetsonsService.create/adopt/bind/unbind/remove`. Prouve de bout en bout par
   `test/ingest-target-cache.e2e-spec.ts` (qui echoue si un crochet saute).
2. ~~**Ne plus relire la machine avec 4 relations a chaque trame**~~ — **FAIT
   (2026-09-30).** `updateMachineStatus` ecrit le statut ET lit l'ancien en
   une seule requete (`UPDATE … FROM (SELECT … FOR UPDATE) … RETURNING`) ; la
   machine n'est relue et poussee que si le statut a CHANGE. L'ancien statut
   vient de la base et non d'une memoire locale, parce que d'autres ecrivent
   cette colonne (vivacite, reset). Charge du push inchangee (projection
   complete) : le dashboard Angular REMPLACE l'objet, une charge partielle y
   effacerait zone, techniciens et boitier.
   - Les ecritures HTTP qui changent ce que montre la machine (fiche, zone,
     techniciens, rodage, sommeil/reveil/report, lier/delier/supprimer un
     boitier) diffusent desormais elles-memes `machine:update` : les autres
     ecrans ne l'apprenaient que par la re-diffusion a chaque trame.
   - Un seul chemin de diffusion, `src/mqtt-gateway/machine-update-broadcaster.ts`.
     **Bogue corrige au passage** : le push de l'ingestion omettait
     `withJetsonPresence` ; l'Angular lit un `online` absent comme « hors
     ligne », et ce push partait 15 fois plus souvent que le heartbeat — le
     boitier y apparaissait deconnecte la plupart du temps.
   - Reste hors lot : renommer une zone (`ZonesService`) ne diffuse pas les
     machines concernees ; elles se mettent a jour au heartbeat suivant.
3. ~~**Rapprochement de regle d'escalade**~~ — **FAIT (2026-09-30).** Pas de
   cache (rien a invalider) : les regles actives d'une societe sont chargees en
   UNE requete (`EscalationService.activeRules`), et la precedence en huit
   paliers est tranchee en memoire par `src/escalation/rule-matching.ts`
   (`matchRule`), palier pour palier identique aux `findFirst` remplaces — ce
   que verrouille `rule-matching.spec.ts`. A palier egal, la regle la plus
   ancienne gagne (ordre explicite, la ou `findFirst` rendait l'ordre physique).
   - Ouverture d'un ordre : jusqu'a 9 requetes x 2 → 2 requetes x 1 ; la
     politique trouvee est passee a `triggerEscalation` au lieu d'etre recherchee
     de nouveau.
   - Cron (30 s) : ne charge plus que les ordres OPEN (les autres etaient ecartes
     APRES le calcul de leur regle) ; regles chargees une fois par societe et par
     passage ; « deja notifie ? » en une requete pour tout le lot au lieu d'une
     par ordre et par niveau.
4. ~~**Statistiques capteur en SQL**~~ — **FAIT (2026-09-30).**
   `EventsService.getStats` compte par etat avec un `groupBy` en base au lieu
   de remonter toutes les lignes de la fenetre. Les lignes brutes (`events`)
   ne sont plus rendues que sur `?includeEvents=true`, bornees a 500 (les plus
   recentes) — aucun client du depot ne les lisait. Pas de `time_bucket` :
   aucun consommateur n'en a l'usage aujourd'hui. `test/events-stats.e2e-spec.ts`.
5. ~~**Listes plates d'ordres**~~ — **FAIT, en compatible (2026-09-30).**
   - **Constat corrige** : le dashboard React ne recharge PAS la liste
     complete a chaque `ticket:*` — il corrige son etat local, et la table
     rechargee est la vue groupee, deja paginee. Le tableau complet n'est lu
     qu'au demarrage et au changement de societe.
   - **Pas de pagination par defaut** : React (badge des ordres ouverts),
     Angular et mobile lisent le tableau ENTIER ; le tronquer en silence
     casserait trois clients. `GET /repair-orders` et `GET /tickets` acceptent
     desormais `errorCode`, `limit` (borne a 500) et `offset` FACULTATIFS ;
     sans eux, reponse inchangee (`src/repair-orders/list-options.ts`).
   - **Gaspillage reel corrige** : la fiche ticket du dashboard React
     (`TicketDetailModal`) chargeait TOUS les tickets a chaque ouverture pour
     en garder ceux de la meme machine et du meme code defaut ; elle demande
     maintenant `?machineId=…&errorCode=…`.
   - **Faille corrigee au passage** : `GET /tickets?machineId=` (controleur
     historique) ne transmettait pas la societe choisie par un SUPER_ADMIN.
   - Reste : paginer VRAIMENT les listes cote clients (controles de page,
     badge calcule cote serveur) — une decision d'interface, hors de ce lot.
6. ~~**Contexte de `MachineStateRecorderService`**~~ — **FAIT (2026-09-30),
   constat corrige.** `learningMode` et `sleepMode` y etaient mis en cache a
   vie mais **jamais relus** : aucun comportement n'etait perime. Ils sont
   retires (un piege pour le premier qui s'en serait servi). Seul `companyId`
   reste, et l'API ne le change pas. Le vrai manque etait la SUPPRESSION :
   `invalidate()` n'etait appele nulle part, la societe et la serie d'une
   machine supprimee restaient en memoire. `MachinesService.delete` l'appelle
   desormais.

## 3. Files de travaux — P2, FAIT (2026-09-30)

### Infrastructure

- `src/queue/queue.service.ts` : BullMQ si `QUEUE_REDIS_URL` est pose, **en
  ligne sinon** — le travail s'execute tout de suite, attendu, erreurs
  journalisees : exactement le comportement d'avant. Dev, CI et e2e tournent
  ainsi sans rien de plus.
- **Instance Redis a part** (`redis-queue`, port 6380) : `noeviction` +
  persistance AOF. Une file qui evince perd des travaux ; le cache, lui, doit
  evincer. Jamais la meme instance.
- **Fail-open a l'ajout** : Redis de files injoignable → le travail s'execute
  en ligne. L'emetteur n'a pas de file hors-ligne, sans quoi `add` attendrait le
  retour de Redis, et la trame MQTT avec lui.
- Identifiants metier (`fault__<event>`, `delivery__<ordre>__<niveau>`) : un
  meme travail demande deux fois n'est execute qu'une fois (24 h de memoire).

### Ce qui passe en file

| File | Quoi | Reessais |
|---|---|---|
| `fault-opened` | Effets d'une panne qui s'ouvre : demande de validation, ordre, niveau 1. La DECISION d'episode reste en ligne (registre en memoire). Machine RELUE a l'execution (rodage/sommeil a jour). | 5, 2 s puis ×2 |
| `escalation-sweep` | Le passage d'escalade de 30 s, en travail periodique : UNE execution par echeance pour tout le cluster. Le `@Cron` ne sert plus que sans file. | — |
| `escalation-delivery` | Push d'un niveau. Les lignes `EscalationNotification` restent ecrites par le passage (« deja notifie ? » reste fiable) ; seul l'envoi part en file. Reessaye sur echec TOTAL du push ; un echec partiel ne l'est pas (on renverrait aux appareils deja servis). | 5, 10 s puis ×2 |

Avant, une erreur passagere pendant l'ouverture d'une panne PERDAIT l'ordre :
l'episode etait ouvert en memoire, la trame suivante disait `ongoing`, et rien
ne le recreait. Chaque etape est rejouable : `validation.open` reutilise la
demande ouverte, `RepairOrder.eventId` est unique (un reessai apres creation
est sans effet, le niveau 1 manquant est repris par le passage).

### Ce qui n'y passe PAS, et pourquoi

- **Scoring ML** : pas de file durable. La regle existante — une fenetre non
  scoree a temps est ABANDONNEE, pas mise en file — tient toujours : un score
  en retard porte sur une chaine `delta_lag1` perimee, et une file parallele
  reordonnerait les fenetres d'une machine. A la place, un plafond d'appels
  simultanes au sidecar (`ML_SIDECAR_MAX_CONCURRENT`, 8) : au plafond, la
  fenetre prend le chemin FAIL CLOSED deja defini (statistiques ecrites, score
  nul), sans attendre ; un journal par minute donne le compte.
- **Delais d'escalade en travaux differes par ordre** : ecartes. Ils figent les
  delais a la creation (une regle modifiee ne s'appliquerait plus), ignorent
  les ordres anterieurs au deploiement et dupliquent la logique d'acceptation.
  Le passage (3 requetes depuis P1) en travail periodique unique regle le seul
  vrai probleme, la double notification entre replicas.
- **Push des demandes de validation** : non reessaye (la file en base est la
  garantie, voir `push.service.ts`).

### Limites connues

- Push : aucun jeton d'appareil n'est encore enregistre (`PushService` est un
  no-op journalise). Les reessais de livraison ne servent qu'une fois ce lot
  fait.
- Si une ouverture de panne echoue puis reussit APRES la fin de l'episode (un
  reessai de plusieurs secondes), la demande de validation reste sans
  `windowEnd` jusqu'a son expiration. Rare (il faut un echec), et mieux
  qu'avant, ou l'ordre lui-meme n'existait pas.
- `FaultEpisodeRegistry.forget` n'est pas appele a la suppression d'une
  machine (meme petite fuite que le point 6 de P1).

### Tester

```bash
docker compose up -d redis-queue
QUEUE_REDIS_URL_TEST=redis://localhost:6380 npx jest src/queue          # BullMQ reel
QUEUE_REDIS_URL_TEST=redis://localhost:6380 DATABASE_URL_TEST=… \
  npx jest --config test/jest-e2e.json test/queues                    # trame → ordre → push
```

Les autres e2e tournent en mode en ligne ; `test/queues.e2e-spec.ts` prouve la
chaine en file, reessai compris.

## 4. Plusieurs replicas — P3, FAIT (2026-09-30)

### Topologie

```
                 ┌───────────────────────────┐
  MQTT ────────► │ A  INGESTION_ENABLED=true │ ─┐
                 └───────────────────────────┘  │  Postgres
  HTTP / WS ─┬─► │ B  INGESTION_ENABLED=false│ ─┼─ Redis (cache, pub/sub)
             └─► │ C  INGESTION_ENABLED=false│ ─┘  Redis de files (BullMQ)
```

**Exactement UN processus ingere.** Il tient en memoire ce qui ne se partage
pas : episodes de panne, series d'etat, fenetres ML, cadence des boitiers. Les
autres servent l'API, les sockets et les travaux en file. `INGESTION_ENABLED`
vaut `true` par defaut : une instance unique fait tout, comme avant.

Sur un processus `INGESTION_ENABLED=false` : pas d'abonnement MQTT, pas de
reprise des periodes au demarrage (elle fermerait les periodes VIVANTES de
l'ingestion), pas de balayage de vivacite (2 s) ni de chien de garde d'etat
(15 s) — tous lisent la memoire de l'ingestion.

Plusieurs replicas exigent `REDIS_URL` ET `QUEUE_REDIS_URL`.

### Ce qui est partage, et comment

| Etat | Avant | Maintenant |
|---|---|---|
| Evenements temps reel | socket.io en memoire : un evenement n'atteignait que les sockets du processus emetteur | `RedisIoAdapter` (`src/redis/redis-io.adapter.ts`), pub/sub sur le Redis du cache |
| Crons | chacun sur chaque replica | Travaux periodiques BullMQ, UNE execution par echeance : escalade, sommeil (×2), motifs d'arret, expiration des demandes, purge des jetons, sonde des boitiers (`QueueService.schedule`). Sans file : `@Cron` gate par `queue.enabled`, comme avant. |
| Invalidations en memoire | locales au processus qui ecrit | `InvalidationBus` (`src/redis/invalidation-bus.ts`) : livre localement puis diffuse. Sujets : `ingest-targets`, `ml-baseline`, `machine-deleted`. Au (re)abonnement, les ecouteurs se vident (`resync`). |
| Seuils de presence (« en ligne ») | appris par l'ingestion, invisibles ailleurs : les autres replicas repondaient avec le seuil prudent | publies par l'ingestion toutes les 5 s (hash Redis, TTL 20 s), relus par les autres (`LivenessRegistry`) |
| Boitiers detectes | liste en memoire, differente par replica | hash Redis (`DetectedDevicesRegistry`, API asynchrone) |
| Socket : coupure a l'expiration du jeton | — | reste PAR PROCESSUS, et c'est juste : chacun ferme ses propres sockets |

Les sockets restent a router en « sticky sessions » par le repartiteur si le
transport long-polling est actif (contrainte de socket.io, pas de ce lot).

### Corrige au passage

- **`Company.isActive` enfin applique.** Desactiver une societe ne coupait
  l'acces d'aucun de ses comptes. C'est verifie a la connexion, au
  rafraichissement (famille revoquee), a chaque requete et au handshake socket,
  via une cle de cache `auth:company:{id}` invalidee par `CompaniesService.update`.
- **Machine supprimee** : ses episodes de panne sont oublies (la fuite notee en
  P2), et l'enregistreur d'etats est vide — sur le processus qui ingere, meme
  si la suppression arrive par un autre replica.
- **Baseline ML gelee** sur un autre replica : vue tout de suite par celui qui
  score, au lieu d'attendre l'expiration de l'absence en cache (5 min).
- **Piege Nest documente** : un service a dependance `forwardRef` est construit
  sur un objet TEMPORAIRE dont Nest recopie les proprietes ; un abonnement
  (fleche) cree dans son constructeur capture ce temporaire. Les abonnements au
  bus de ces services sont donc poses dans `onModuleInit`.

### Tester

```bash
docker compose up -d postgres redis redis-queue
DATABASE_URL_TEST=… REDIS_URL_TEST=redis://localhost:6379/14 \
  QUEUE_REDIS_URL_TEST=redis://localhost:6380 \
  npx jest --config test/jest-e2e.json test/multi-replica
```

`test/multi-replica.e2e-spec.ts` monte DEUX applications completes (A ingere,
B non) qui ne partagent que Redis et la base, et verifie a chaque fois
qu'on ecrit d'un cote et qu'on lit de l'autre : abonnement MQTT sur A seul,
suppression via B vue par A, seuil appris par A servi par B, boitier detecte par
A liste par B, evenement socket de A recu par B.

### Reste ouvert

- La reprise de l'ingestion apres la perte du processus A n'est pas
  automatique : il faut relancer A (ou en promouvoir un autre). Une election de
  meneur (verrou Redis) le permettrait ; pas faite, le redemarrage du conteneur
  suffit aujourd'hui.
- Un repartiteur (nginx, ingress) devant l'API n'est pas fourni.

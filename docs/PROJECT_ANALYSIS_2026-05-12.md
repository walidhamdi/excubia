# EXCUBIA — Analyse approfondie du projet

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

> Analyse réalisée le **2026-05-12** par Claude Code (sans aucune modification, uniquement de la lecture).
> Auteur : Hamdi (FIXTRONIX, Tunisie). Périmètre : `\\wsl.localhost\Ubuntu\home\hamdi\excubia`.

---

## 1. Vue d'ensemble

Excubia est un système de supervision industrielle 3-tiers (capteurs Jetson → backend NestJS → clients web/mobile) orchestré autour d'un état machine riche (modes d'apprentissage SHADOW/VALIDATION/ACTIVE, sommeil-réveil collaboratif, escalade configurable, feedback obligatoire à la résolution, base de connaissances auto-alimentée). Le **modèle de données et la modélisation métier sont matures et bien pensés** ; l'**implémentation technique a des faiblesses critiques** (passwords en clair, aucune validation d'entrées, deux apps front en monolithes single-file). Le pilote est viable côté fonctionnel mais demande un durcissement sécurité minimum avant toute exposition.

## 2. Architecture réelle

### Flux de données

```
┌──────────────────────────────────────────────────────────────────────────┐
│  CAPTEURS (PZEM, ADXL345, DS18B20, USB cams)                             │
│      ↓ I2C / 1-Wire / UART / V4L2                                        │
│  JETSON EDGE (apps/excubia-edge — Python/FastAPI port 8080)              │
│    • dashboard/app.py : config web + OCR worker + heartbeat 30s          │
│    • dashboard/camera_stream.py : MJPEG multi-cam                        │
│    • Publie sur MQTT local (1883) → topics excubia/{machines|jetsons}/…  │
│                                                                          │
│      ↓ MQTT (tunnel SSH local: 1885 ← 1883 distant)                      │
│                                                                          │
│  BACKEND NestJS (apps/excubia-server port 3001)                          │
│    • MqttGatewayService : routeur sur 'excubia/#'                        │
│      ‒ Création auto de Events + Tickets + verrou 30s anti-doublon       │
│      ‒ Garde SHADOW (pas de ticket) / SLEEP (ignore) avant création      │
│      ‒ Snapshot des 30 derniers événements gravé dans Ticket.sensorSnapshot
│    • EscalationService : cron @30s + matching règle hiérarchique zone/   │
│      brand/type/priorité/default                                         │
│    • WakeService : 2 crons @1min (passage NONE→PENDING puis PENDING→DONE)│
│      gated par env WAKE_CRON_ENABLED                                     │
│    • EventsGateway (Socket.IO) : broadcast + rooms `zone:<name>`         │
│    • UploadService (MinIO localhost:9000, bucket public)                 │
│                                                                          │
│      ↓ REST / WebSocket                                                  │
│                                                                          │
│  ┌──────────────────────────────┬──────────────────────────────────┐    │
│  │  DASHBOARD React 19 + Vite   │  MOBILE Expo 54 + RN 0.81        │    │
│  │  (apps/excubia-dashboard)    │  (apps/excubia-mobile)           │    │
│  │  — port 5173                 │  — port 8081                     │    │
│  │  — App.tsx monolithe 5053L   │  — App.tsx monolithe 1316L       │    │
│  │  — 15+ "pages" inline        │  — 5 écrans : login/tickets/     │    │
│  │  — Toutes admin actions      │     detail/report/camera         │    │
│  │    confirmées par mot de     │  — join:zone (1ère zone seulement)│   │
│  │    passe (server-side check) │  — KnowledgeGuide + Previous     │    │
│  │  — Caméras live via fetch    │     Interventions inline         │    │
│  │    direct au Jetson:8080     │  — Feedback obligatoire à la     │    │
│  │  — Notifications in-memory   │    résolution (6 types)          │    │
│  │  — Screensaver 30s d'inactif.│                                  │    │
│  └──────────────────────────────┴──────────────────────────────────┘    │
└──────────────────────────────────────────────────────────────────────────┘
```

### Modules backend NestJS — liste exhaustive

| Module                 | Controller            | Service               | Notes |
|------------------------|-----------------------|-----------------------|---|
| `app`                  | scaffold "Hello World"| scaffold              | `app.controller.ts` non personnalisé |
| `prisma`               | —                     | `PrismaService` (13L) | OnModuleInit/Destroy basique |
| `auth`                 | login/me/verify-password | `AuthService` (48L) | 🔴 Plain-text compare ; JWT secret hardcodé |
| `users`                | CRUD complet          | `UsersService` (29L)  | Aucun guard, accepte password en clair |
| `machines`             | CRUD + register + sleep/wake/wake-extend + learning-mode/status + heartbeats + sleep-history | `MachinesService` (280L) | Logique sleep/wake riche, register cherche par jetsonIp |
| `events`               | findAll + filters + stats + latest-by-sensor | `EventsService` (97L) | Lecture seule depuis MQTT |
| `tickets`              | findAll/findOne + assign/start/resolve/close + feedback/stats | `TicketsService` (206L) | resolve() double-incrémente KnowledgeBase.occurrences |
| `escalation`           | rules + levels + trigger + downtime + reinforcement + verify + planned-stops + history | `EscalationService` (465L) | Cron @30s ; `verifyResolution()` veut 4 sensors OK |
| `wake`                 | aucune route HTTP     | `WakeService` (132L)  | 2 crons gated par `WAKE_CRON_ENABLED=true` |
| `mqtt-gateway`         | — + `EventsGateway` (Socket.IO) | `MqttGatewayService` (460L) | Hardcodé sur `mqtt://localhost:1885` |
| `knowledge`            | CRUD + solutions + validate + interventions + machines | `KnowledgeService` (127L) | Référence un champ fantôme `resolutionAction` |
| `analytics`            | health + kpis         | `AnalyticsService` (202L) | Tous calculs en mémoire (pas d'agrégation SQL) |
| `upload`               | photo + audio (base64)| `UploadService` (52L) | MinIO localhost hardcodé, creds hardcodés, bucket public-read |
| `notifications`        | aucune route          | **`NotificationsService` VIDE** (4L) | Module présent mais classe `@Injectable() {}` non implémentée |

### Pages frontend — liste exhaustive

**Dashboard (toutes inline dans `apps/excubia-dashboard/src/App.tsx`) :**
- `App` (root, gère login/auth/socket/notifications/screensaver/menu) — [App.tsx:262](apps/excubia-dashboard/src/App.tsx#L262)
- `SleepBanner` — bandeau global machines en sommeil — [App.tsx:710](apps/excubia-dashboard/src/App.tsx#L710)
- `DashboardPage` — KPIs + machines + tickets/events récents — [App.tsx:790](apps/excubia-dashboard/src/App.tsx#L790)
- `MachinesViewPage` — vue zones — [App.tsx:921](apps/excubia-dashboard/src/App.tsx#L921)
- `TicketsViewPage` + `TicketDetailModal` — [App.tsx:977](apps/excubia-dashboard/src/App.tsx#L977), [App.tsx:3521](apps/excubia-dashboard/src/App.tsx#L3521)
- `EventsViewPage` — [App.tsx:1105](apps/excubia-dashboard/src/App.tsx#L1105)
- `AdminMachinesPage` (+ modals Learning, Sleep) — [App.tsx:1146](apps/excubia-dashboard/src/App.tsx#L1146)
- `AdminUsersPage` — [App.tsx:1585](apps/excubia-dashboard/src/App.tsx#L1585)
- `AdminEscalationPage` (règles + niveaux + édition) — [App.tsx:1721](apps/excubia-dashboard/src/App.tsx#L1721)
- `AdminStopsPage` (planned stops) — [App.tsx:2150](apps/excubia-dashboard/src/App.tsx#L2150)
- `PasswordConfirmProvider` + `PasswordConfirmModal` — [App.tsx:2217](apps/excubia-dashboard/src/App.tsx#L2217)
- `AdminKnowledgePage` + `KnowledgeDetailView` — [App.tsx:2335](apps/excubia-dashboard/src/App.tsx#L2335), [App.tsx:2581](apps/excubia-dashboard/src/App.tsx#L2581)
- `TimelinePage` — [App.tsx:2746](apps/excubia-dashboard/src/App.tsx#L2746)
- `AnalyticsPage` (PDF + Excel exports inline jsPDF/XLSX) — [App.tsx:2890](apps/excubia-dashboard/src/App.tsx#L2890)
- `CameraGrid` (fetch direct Jetson:8080) — [App.tsx:3407](apps/excubia-dashboard/src/App.tsx#L3407)
- `SystemHealthPage` (gated par mot de passe HARDCODÉ `fixtronix2026`) — [App.tsx:4303](apps/excubia-dashboard/src/App.tsx#L4303)
- `MyActivityPage` — [App.tsx:4521](apps/excubia-dashboard/src/App.tsx#L4521)
- `SleepDetailBanner` + `MachineDetailPage` — [App.tsx:4620](apps/excubia-dashboard/src/App.tsx#L4620), [App.tsx:4788](apps/excubia-dashboard/src/App.tsx#L4788)

**Mobile (toutes inline dans `apps/excubia-mobile/App.tsx`) :**
- 5 écrans pilotés par `screen` state : `login` / `tickets` / `ticket-detail` / `report` / `camera`
- Composants : `CameraScreen`, `KnowledgeGuide`, `PreviousInterventions`, `VoiceRecorder` (Web MediaRecorder API), `AudioPlayer` (expo-av)

### Points d'intégration MQTT / WebSocket

**MQTT topics consommés** (par `mqtt-gateway.service.ts`) :
- `excubia/jetsons/{machineId}/heartbeat` → upsert `JetsonHeartbeat`
- `excubia/machines/{idOrName}/current` → classify (OFF/STANDBY/RUNNING/PEAK/OVERCURRENT) + ticket si OVERCURRENT
- `excubia/machines/{idOrName}/vibration` → classify (NORMAL/WARNING/ANOMALY) + ticket si ANOMALY
- `excubia/machines/{idOrName}/tower` → mappe RED/ORANGE/GREEN → status + ticket si RED
- `excubia/machines/{idOrName}/vision` → ticket si error_code (priority ≥70 = CRITICAL)
- `excubia/machines/{idOrName}/fusion` → décision combinée Jetson (priority-based)
- défaut : enregistre quand même comme `messageType.toUpperCase()`

**Identification machine** : par `id` exact, sinon `findFirst({ name: { contains, mode: 'insensitive' } })` — risque de collision sur prefix.

**Topics MQTT émis** (par le Jetson) :
- `excubia/jetsons/{machine_id}/heartbeat` (toutes les 30s)
- `excubia/machines/{machine_name}/vision` (OCR)

⚠️ **Incohérence** : la Jetson publie l'heartbeat sur `{machine_id}` mais le ticket OCR sur `{machine_name}`. Le backend route différemment.

**Socket.IO événements émis** (`events.gateway.ts`) :
- broadcast : `machine:update`, `event:new`, `ticket:new`, `ticket:update`, `escalation:triggered`, `wake:pending`, `wake:done`
- ciblé par room `zone:<name>` : `wake:pending:zone`, `wake:done:zone`

**Socket.IO événements reçus** : `join:zone` (mobile uniquement).

## 3. Modèle de données

| Entité                        | Rôle                                                                           | Clés / particularités |
|-------------------------------|--------------------------------------------------------------------------------|---|
| `User`                        | Compte humain                                                                  | `email @unique`, `password` (clair), `skills String[]`, `zone String?` (zones loosely typed) |
| `Machine`                     | Machine industrielle, état riche                                               | 10+ champs sleep/wake/learning ; FK 1-1 vers `JetsonHeartbeat` |
| `Event`                       | Mesure capteur brute                                                           | `sensorType` enum (13 valeurs), `state String`, `data Json` |
| `Ticket`                      | Intervention                                                                   | 7 statuts, 4 priorités, feedback (6 types), `sensorSnapshot Json`, `verificationDetails Json` |
| `EscalationRule` + `Level` + `LevelUser` + `Notification` | Matrice escalade complète                                  | Matching hiérarchique (zone/brand/type/priority/default) ; users via table de jointure |
| `DowntimeAlert` + `Threshold` | Notifications temps d'arrêt                                                    | Seuils en minutes + canaux |
| `ReinforcementRequest`        | Demande de renfort peer-to-peer                                                | `requestedBy`/`requestedTo` deux relations sur `User` |
| `PlannedStop`                 | Arrêt programmé                                                                | 7 types ; `isRecurring` mais `recurrence String?` libre |
| `KnowledgeBase`               | Fiche connaissance par `errorCode`                                             | Auto-créée à la résolution d'un ticket avec errorCode ; pas d'unicité sur `errorCode` |
| `JetsonHeartbeat`             | Pulsation du edge                                                              | `machineId @unique` + cascade delete |
| `Setting`                     | Key/value store                                                                | Utilisé pour `wake.pendingTimeoutMinutes` |

**Enums clés** :
- `Role` (4) : ADMIN / SUPERVISOR / CONTROLLER / TECHNICIAN — utilisé pour gating UI mais **aucun guard backend**
- `LearningMode` (3) : SHADOW (30j) → VALIDATION (7j) → ACTIVE
- `WakeMode` (3) : NONE / PENDING / DONE
- `SleepSource` (3) + `WakeMethod` (6) — full audit trail
- `MachineStatus` (6) + `SensorType` (13) + `TicketStatus` (7) + `TicketPriority` (4) + `FeedbackType` (6) + `PlannedStopType` (7) + `ReinforcementStatus` (5)

**Absences notables** :
- Aucun `@@index` explicite sur les colonnes de filtrage (ex. `Event(machineId, createdAt)`, `Ticket(machineId, status)`). Sur volume, les analytics et `findFirst` deviendront lents.
- Aucun soft-delete : `Ticket.delete` et `User.delete` sont des hard-deletes (cascade depuis `Machine` également ; les FK n'utilisent pas `onDelete: Cascade` partout — les `ReinforcementRequest` et `EscalationNotification` ne sont pas cascadés et bloqueront des suppressions).
- Pas de table `SleepLog` : l'historique du sommeil n'est qu'un état courant (commentaire `// Phase 2 : vraie historique nécessite table SleepLog` dans [machines.service.ts:220](apps/excubia-server/src/machines/machines.service.ts#L220)).
- Pas de timestamp `assignedAt` côté `Ticket` malgré ce que le dashboard suppose (calcul du "temps d'attente" cassé).

## 4. Forces du projet

1. **Modèle de données métier mature** — sleep/wake/learning state machines, feedback loop avec 6 catégories, escalade configurable hiérarchique, planned stops, base de connaissances auto-alimentée, snapshots capteurs gravés dans le ticket. C'est du domaine réfléchi, pas du CRUD générique.
2. **Verrou anti-doublon dans MQTT gateway** ([mqtt-gateway.service.ts:317-337](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L317)) — 30s in-memory lock posé **avant** toute query async pour éviter la race. Bonne intuition.
3. **Garde SHADOW / SLEEP avant création de ticket** ([mqtt-gateway.service.ts:298-313](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L298)) — la machine en rodage ne pollue pas les tickets ; les événements sont juste comptés.
4. **WakeService cron gated par feature flag** (`WAKE_CRON_ENABLED`) — pattern défensif rare et bienvenu, le service warn explicitement à l'init s'il est désactivé.
5. **Confirmation par mot de passe sur actions destructives** côté dashboard (`PasswordConfirmProvider`) — appel à `/auth/verify-password` côté backend, pas de bypass client.
6. **Sleep state machine côté UI** — 3 bandeaux distincts (SLEEPING / WAKE_PENDING / RECENTLY_WOKEN) avec compte à rebours, snooze +30/+60min, branding cohérent dashboard ↔ mobile.
7. **Feedback obligatoire à la résolution** — 6 types de feedback (TRUE_POSITIVE / FALSE_POSITIVE_* / PREVENTIVE), sous-catégories composant, commentaire libre. Aligné avec une vraie boucle d'apprentissage ML.
8. **Heartbeat Jetson auto + auto-OCR** — démarre dans `startup_event` du FastAPI, reconnexion caméra avec backoff dans `camera_stream.py`, supervision basique mais propre.
9. **Export PDF/Excel analytics** — multi-pages, tableaux structurés, recommandations dynamiques (KPI MTTR/MTBF, score machine/tech A+ à D, comparaison vs moyenne errorCode).
10. **Audit trail Sleep complet** — `sleepStartedBy/From`, `wakeMethod/By`, `sleepWokeAt`, `wakePendingSince` permettent un debugging complet du cycle.

## 5. Risques / dette technique

### 🔴 Critique — à corriger avant tout pilote en production

| # | Sujet | Détail | Référence |
|---|---|---|---|
| C1 | **Mots de passe stockés et comparés en clair** | `if (user.password !== password)` malgré `bcrypt` installé dans package.json | [auth.service.ts:15](apps/excubia-server/src/auth/auth.service.ts#L15) |
| C2 | **JWT secret hardcodé en source** | `secret: 'excubia-secret-key-2026'` — non lu depuis env, 24h d'expiration | [auth.module.ts:9](apps/excubia-server/src/auth/auth.module.ts#L9) |
| C3 | **Aucun guard d'authentification** | Aucun `@UseGuards(...)` nulle part. Les controllers users/machines/tickets/escalation/knowledge/analytics sont **publics**. Le frontend met un Bearer token mais le backend ne le valide jamais sauf pour `/auth/me` et `/auth/verify-password`. | tous les controllers |
| C4 | **CORS et MQTT broker grands ouverts** | `app.enableCors()` sans options ; `mosquitto.conf: allow_anonymous true`. | [main.ts:7](apps/excubia-server/src/main.ts#L7), [deploy/mosquitto.conf](deploy/mosquitto.conf) |
| C5 | **Aucune validation d'entrée** | Pas de `class-validator`/`class-transformer` ; tous les `@Body() data: any`. L'admin de l'UI envoie librement des champs arbitraires (`api.put(/users/:id, data)` accepte tout). | tous les controllers |
| C6 | **MinIO accessible sans auth + bucket public-read** | Creds `excubia/excubia2026` hardcodés ; policy `s3:GetObject` Allow * sur le bucket. Toute photo/audio uploadée est publiquement accessible par URL. | [upload.service.ts:14-35](apps/excubia-server/src/upload/upload.service.ts#L14) |
| C7 | **Page "Santé Système" : gate par mot de passe hardcodé côté client** | `HEALTH_PASSWORD = 'fixtronix2026'` comparé en JavaScript. Quiconque peut bypasser avec les devtools. | [App.tsx:4310](apps/excubia-dashboard/src/App.tsx#L4310) |
| C8 | **Double déclaration `ocr_worker` / `start_ocr` / endpoints OCR sur le Jetson** | Le bloc lignes 538-690 est identiquement répété lignes 693-847 dans `app.py`. La seconde définition écrase la première au chargement. | [apps/excubia-edge/dashboard/app.py:538-847](apps/excubia-edge/dashboard/app.py#L538) |
| C9 | **`assignedAt` n'est jamais persisté** | `assign()` met `userId` et `status: ASSIGNED` mais pas de timestamp. Le dashboard calcule `waitTime`/`repairTime` en supposant `t.assignedAt` (cast `as any`) — toujours `null`, donc temps d'attente toujours = 0 ou = durée totale. KPIs faussés. | [tickets.service.ts:35-40](apps/excubia-server/src/tickets/tickets.service.ts#L35), [App.tsx:3561](apps/excubia-dashboard/src/App.tsx#L3561) |
| C10 | **Champ fantôme `resolutionAction`** | Référencé dans `knowledge.service.getInterventions()` et le dashboard mais inexistant dans `schema.prisma`. Toutes les stats par action retombent sur `'Autre'`. La vraie action est dans `actionTaken` ou parsée du `report` (`split(' — ')[0]`). | [knowledge.service.ts:51](apps/excubia-server/src/knowledge/knowledge.service.ts#L51), [App.tsx:2690](apps/excubia-dashboard/src/App.tsx#L2690) |
| C11 | **`KnowledgeBase.occurrences` incrémenté deux fois** | MQTT gateway l'incrémente à la création du ticket avec errorCode connu ; `TicketsService.resolve()` ré-incrémente quand le ticket est résolu. Compteur doublé. | [mqtt-gateway.service.ts:366](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L366), [tickets.service.ts:90-94](apps/excubia-server/src/tickets/tickets.service.ts#L90) |
| C12 | **`WakeModule` re-déclare ses providers** | `providers: [WakeService, PrismaService, EventsGateway]` au lieu d'importer `PrismaModule` + `MqttGatewayModule`. Cela instancie un deuxième `EventsGateway` ; selon NestJS, le `@WebSocketGateway` ne s'enregistre qu'une fois mais le risque d'émettre dans le vide existe sur des refactos futurs. | [wake.module.ts:7](apps/excubia-server/src/wake/wake.module.ts#L7) |
| C13 | **`escalation.checkPendingTickets` cron ne notifie pas réellement** | Insère des `EscalationNotification` mais **ne loggue rien**, ne push pas de WebSocket et le service `NotificationsService` est vide. Aucune notif réelle (push/SMS/email) n'est envoyée — TODO explicite ligne 160. | [escalation.service.ts:418-465](apps/excubia-server/src/escalation/escalation.service.ts#L418), [notifications.service.ts:4](apps/excubia-server/src/notifications/notifications.service.ts#L4) |

### 🟡 Important — à planifier avant montée en charge

| # | Sujet | Détail |
|---|---|---|
| I1 | **Dashboard et mobile sont des fichiers monolithiques** (5053 et 1316 LOC) | Aucune découpe en `pages/`, `components/`, `contexts/`. Recharger Vite peut être lent ; le diff git devient illisible ; les conflits de merge sont quasi systématiques. |
| I2 | **API URL et IP Jetson en dur** | `const API = 'http://localhost:3001'` (dashboard + mobile) ; `mqtt://localhost:1885` (backend) ; `192.168.10.13` (scripts/start-excubia.sh). Aucun `.env` lu côté frontend ; aucun `.env.example` au repo. |
| I3 | **Aucune pagination** | `/tickets`, `/users`, `/machines`, `/events` retournent tout. `findAll` côté tickets et machines fait des `include: { tickets: true, events: true }` qui explosent avec le temps. |
| I4 | **Pas d'index sur les requêtes chaudes** | `Event(machineId, sensorType, createdAt)`, `Ticket(machineId, status)`, `Ticket(errorCode)` — utilisés par toutes les pages, jamais indexés. |
| I5 | **Verrou anti-doublon MQTT en mémoire** | `ticketLock: Record<string, number>` survit mal aux redémarrages et empêche tout déploiement multi-instance. Devrait être Redis (BullMQ ou simple SETNX, Redis déjà dans `docker-compose`). |
| I6 | **`enableCors()` accepte tout** + WebSocket `cors: { origin: '*' }` | À restreindre aux origines connues. |
| I7 | **`@nestjs/jwt` payload minimal** | Le token contient seulement `{ id, role }`. Rotation impossible (pas de `jti`/`refresh`), pas de logout (token reste valide 24h après suppression d'un user). |
| I8 | **`MachinesService.findAll()` inclut `tickets + events`** | Charge tout le graphe à chaque appel du dashboard, qui le rappelle au montage **et** à chaque ticket pour `KnowledgeGuide` côté mobile. |
| I9 | **`AnalyticsService.getKpis` recharge tous les tickets et events** | Aucune agrégation SQL (TimescaleDB est pourtant dans `docker-compose` mais aucune hypertable créée). Tous les KPIs sont calculés en JS à chaque clic. |
| I10 | **`reportImages` et `reportAudio` URLs sont récrites côté client** | `api.get` patch `localhost:9000` → `<serverHost>:9000` dans le dashboard ; idem dans `PreviousInterventions` mobile. Devrait être résolu par une vraie config MinIO `MINIO_SERVER_URL`. |
| I11 | **Pas de pagination ni de filter sur `/knowledge`** | Le mobile recharge toute la base de connaissances pour chaque ticket pour trouver une fiche par errorCode. |
| I12 | **Tests : 18 lignes de scaffold uniquement** | 14 `*.spec.ts` ne contiennent que `expect(service).toBeDefined()`. Aucun test e2e. Couverture réelle ≈ 0 %. |
| I13 | **Mode `socket.emit('join:zone', zones[0])` ignore les zones multiples** | `User.zone` est `String?` stocké en CSV — mobile ne rejoint que la première. Un tech multi-zone ne reçoit pas tous les wake events. |
| I14 | **Pas de retry / circuit-breaker côté MQTT** | `mqtt.connect('mqtt://localhost:1885')` ; un crash du broker fait perdre tous les events tant que NestJS ne redémarre pas. |
| I15 | **`UploadService` photo + audio uniquement, pas de quota / type whitelist** | Tout base64 envoyé est accepté ; pas de magic-byte check, pas de taille max au niveau du controller (50 MB body limit global pour autre chose). |
| I16 | **Modèle `LearningMode` : transition VALIDATION → ACTIVE manuelle uniquement** | Pas de cron qui passe automatiquement la machine après 7 jours de validation. Le flow n'est pas auto-piloté. |
| I17 | **`Setting` model peu utilisé** | Seule clé connue : `wake.pendingTimeoutMinutes`. Beaucoup de magic numbers ailleurs (durée verrou 30s, downtime hors ligne 120s, screensaver 30s, knowledge fp_rate seuils, prix énergie 0.35 DT/kWh, coût downtime 58 DT/min) gagneraient à passer par là. |

### 🟢 Cosmétique / nice-to-have

- **`apps/excubia-edge/sensors/`** et **`tools/seed/`** sont des dossiers vides — supprimer ou implémenter.
- **`docs/{handover,architecture,api,runbooks}/`** existent mais sont vides — le README mentionne des PDF/diagrammes inexistants.
- **`scripts/start-tunnel.sh`** se termine sur un triple-backtick markdown perdu (ligne 5) — non-bloquant mais signal de copier/coller.
- **Dépendances inutilisées dashboard** : `react-router-dom@7` (navigation via state), `lucide-react@1`, `@headlessui/react`, `@tailwindcss/vite` (jamais branché dans `vite.config.ts`, tout est inline-style).
- **Dépendance inutilisée backend** : `bullmq` (jamais importé malgré Redis dans `docker-compose`).
- **`AdminKnowledgePage` duplique la logique `PasswordConfirmProvider`** au lieu de consommer le contexte exporté ([App.tsx:2345-2368](apps/excubia-dashboard/src/App.tsx#L2345)).
- **`video_OLD_SIMULATED` endpoint** conservé "for reference" dans le edge ([app.py:365](apps/excubia-edge/dashboard/app.py#L365)).
- **`mobile/App.tsx` mélange Web et Native** : `VoiceRecorder` utilise `navigator.mediaDevices.getUserMedia` (web only) et `window.open` ([App.tsx:1098](apps/excubia-mobile/App.tsx#L1098)) — l'app fonctionne en `expo --web` mais pas en build natif.
- Aucun ESLint config pour `apps/excubia-mobile`.
- Le `tsconfig.json` du serveur a `noImplicitAny: false` et `strictBindCallApply: false` (strict partiel).
- **Branding hardcodé** : le coût horaire d'un arrêt machine (58 DT/min) et le prix de l'électricité (0.35 DT/kWh) sont en dur dans le code — devrait être configurable client par client.

## 6. Incohérences détectées

1. **Code ↔ documentation** :
   - `README.md` annonce `docs/handover/*.pdf`, `docs/architecture/`, `docs/api/`, `docs/runbooks/` — tous **vides**.
   - `README.md` mentionne `apps/excubia-edge/sensors/` ("Hardware drivers + OCR") — **dossier vide** ; tout l'OCR est dans `dashboard/app.py`.
2. **Dashboard ↔ mobile** :
   - **Auth** : dashboard envoie `Bearer` uniquement pour `/auth/me` et `/auth/verify-password` (le wrapper `api.{get,post,put,del}` est anonyme) ; mobile ajoute toujours le token via `api.get(path, token)`. Donc côté backend, on a deux comportements clients différents — mais comme aucun guard n'est posé, ça passe.
   - **Composants identiques** dupliqués entre les deux apps : `getSleepState`, `fmtSleepRemaining`, sleep banners, `KnowledgeGuide`-like, `PreviousInterventions`-like, patch des URLs MinIO. Aucun package partagé.
3. **MQTT ↔ Jetson** :
   - Heartbeat publié sur topic `excubia/jetsons/{machine_id}/heartbeat` (UUID) — OK, backend cherche par `machineId`.
   - OCR ticket publié sur topic `excubia/machines/{machine_name}/vision` (nom humain) — le backend tombe alors sur `findFirst({ name: { contains } })`. Si deux machines partagent un préfixe, ça collisionne silencieusement.
4. **Setting `wake.pendingTimeoutMinutes`** lu par le backend ([wake.service.ts:85](apps/excubia-server/src/wake/wake.service.ts#L85)) mais le dashboard utilise une constante locale `PENDING_TIMEOUT_MIN = 15` ([App.tsx:4623](apps/excubia-dashboard/src/App.tsx#L4623)). Si l'admin change le setting, le compte à rebours côté UI sera désynchro.
5. **Mode camera ports** : `CameraGrid` dashboard et `CameraScreen` mobile supposent des ports 8081/8082/8083 par caméra, mais le Jetson sert tous ses streams sur 8080 (un seul `uvicorn.run(host="0.0.0.0", port=8080)` à la fin de `app.py`). Le champ `port: 8080` dans `/api/cameras` est correct mais le front a parfois 8081/8082/8083 en fallback offline.
6. **`SleepSource` enum** : `ADMIN_DASHBOARD / TECH_JETSON / TECH_MOBILE` mais `MachinesController.setSleepMode` accepte la valeur depuis le `Body()` sans validation. Un client malveillant peut envoyer n'importe quoi (cf. C5).
7. **`MachinesService.setSleepMode(sleep: false)`** délègue à `wake()` — donc la requête `/sleep` avec `sleep: false` génère un `WakeMethod` et un `wakeBy` — mais la **source** initiale est perdue, on n'a plus que la *méthode de réveil*.
8. **Dashboard et mobile parlent de `T.assignedAt` et `T.reopenedAt`** (`(t as any).reopenedAt`). `reopenedAt` existe dans le schéma, mais **`assignedAt` n'existe pas** (cf. C9).

## 7. Questions ouvertes pour Hamdi

1. **Auth & sécurité** : tu prévois quoi pour le pilote ? Migration vers JWT-strategy avec guards + bcrypt sur tous les passwords ? Ou bien le pilote tourne en réseau local fermé et la sécurité n'est pas la priorité 1 ? (Le différentiel d'effort est ×10 selon la réponse.)
2. **`assignedAt`** : c'est un oubli ou une décision (tu calcules le temps d'attente comme "temps total - temps de réparation déclaré par le tech") ? Si oubli, ça touche tous les KPIs MTTR/MTBF qui s'affichent en analytics et dans les PDF clients.
3. **Champ `resolutionAction`** : il devait exister ? Je vois `actionTaken: String?` dans le schéma — qui est censé écrire dedans ? Le mobile envoie aujourd'hui l'action concaténée dans `report` (`"Réglage — Détails..."`). On formalise via `actionTaken` ou on persiste le découpage côté DB ?
4. **OCR duplicate** dans `apps/excubia-edge/dashboard/app.py` : c'est un copier-coller involontaire ou les deux blocs étaient prévus pour des rôles caméra différents (le second pour `screen2` p.ex.) ?
5. **Notifications réelles** (push/SMS/email) : tu veux qu'elles partent depuis le backend (extension de `NotificationsService` qui est vide) ou depuis un service externe (Firebase pour push, Twilio pour SMS) ? Cela conditionne le design.
6. **Multi-zone** côté `User.zone` (CSV libre vs table de jointure) : tu gardes ça simple ou on passe à `UserZone[]` ? Le `join:zone` mobile ne prend que la première zone aujourd'hui.
7. **Mode VALIDATION → ACTIVE** : la transition est manuelle dans l'UI. Tu veux automatiser après 7 jours, ou laisser un humain valider chaque passage ?
8. **`SleepLog`** : tu veux une vraie table historique (commentaire dans le code "Phase 2") ou tu vis avec l'état courant et les `EscalationNotification` font office de log ?
9. **Tests** : les `.spec.ts` sont du scaffold. Tu veux les supprimer (faux signal de couverture) ou les compléter ?
10. **Tailwind / react-router / lucide / headlessui** : dépendances dashboard non utilisées. On les retire pour clarifier le contrat, ou tu prévois de les utiliser dans la prochaine itération ?
11. **`tools/seed/`** : tu prévois un script de seed (faker tickets/machines/users pour démo client) ? Le dossier est vide.
12. **Coûts hardcodés** (0.35 DT/kWh, 58 DT/min de downtime) : on les passe en `Setting` ou ils restent dans le code (un client = un fork du code) ?

## 8. Recommandations pour la suite

### Top 3 quick wins (≤ 1 journée chacun)

1. **Hash bcrypt + JWT secret en env + JwtAuthGuard global** — corrige C1, C2, C3 d'un coup. Côté schéma c'est transparent (le champ reste `password String`). Côté front, aucun changement (le mobile envoie déjà le Bearer ; le dashboard a juste à le faire passer dans son `api` wrapper). Permet de continuer à coder sans toucher le métier.
2. **Ajouter `assignedAt: DateTime?` au schéma + migration** — corrige C9 et débogue tous les analytics en cascade. Coût : 1 ligne Prisma + 1 ligne dans `TicketsService.assign`.
3. **Dédupliquer `apps/excubia-edge/dashboard/app.py` (C8) et retirer les deps mortes dashboard (react-router-dom, lucide-react, @headlessui/react, tailwindcss, @tailwindcss/vite)** — réduit le bruit, accélère `npm install`, clarifie l'inventaire pour les prochains contributeurs.

### Top 3 chantiers structurants

1. **Découper `apps/excubia-dashboard/src/App.tsx`** en `pages/`, `components/`, `contexts/`, `hooks/`, `api/` — pas de réécriture, juste un éclatement mécanique. Permet ensuite d'introduire de la lazy-loading et de paralléliser les contributions. Idem (en plus petit) pour le mobile.
2. **Couche de validation et d'autorisation** : `class-validator` + DTOs + `JwtAuthGuard` + `@Roles()` decorator. Une fois en place, on peut documenter l'API en OpenAPI (`@nestjs/swagger`) pour donner un contrat clair à l'équipe.
3. **Migration des KPIs vers TimescaleDB** : `Event` devient une hypertable, agrégations en SQL (continuous aggregates pour `alertsByDay`, `downtimeByDay`). Indispensable dès que les capteurs publient à fréquence raisonnable. Bonus : Grafana est déjà dans `docker-compose` mais sans datasource provisionnée.

### Ordre suggéré des prochains sprints

- **Sprint sécurité (1 semaine)** : C1 + C2 + C3 + C4 + C7 + C13. Le pilote ne devrait pas tourner sans ça.
- **Sprint données (1 semaine)** : C9 + C10 + C11 + I4 + I8 + I9. Tout ce qui fausse les KPIs aujourd'hui.
- **Sprint qualité (1 semaine)** : I1 (découpe dashboard), I2 (env vars), I12 (tests d'intégration ciblés sur escalade + sleep/wake).
- **Sprint scaling (1 semaine)** : I3 (pagination), I5 (Redis lock), TimescaleDB, BullMQ pour notifications réelles (C13).
- **Sprint UX/produit** : retour utilisateur après le pilote, puis polish (Tailwind, design tokens, refactor mobile en navigation Expo Router).

---

*Fin du rapport — généré le 2026-05-12 par Claude Code, en lecture seule. Aucun fichier source modifié.*

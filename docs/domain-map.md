# EXCUBIA — Domain Map

**Date:** 2026-05-20 · **corrections mesurées le 2026-09-21**
**Mode:** READ-ONLY analysis. No code changes performed.

> **Ce document a compté 19 domaines pendant quatre mois alors que le serveur
> en portait six de plus** — dont la multi-tenance et le RBAC, que le reste de
> `/docs` traite comme fondamentaux. Les six manquants sont ajoutés en D20–D25,
> et les chemins morts sont corrigés en ligne. Les sections non annotées datent
> toujours du 2026-05-20 : les lire avec cette date en tête.
**Reference docs:** [engineering-rules.md](./engineering-rules.md), [audit-2026-05-20.md](./audit-2026-05-20.md), [repository-map-2026-05-20.md](./repository-map-2026-05-20.md)

This document is the **authoritative domain reference** for Excubia. Where the audit answers *"what is wrong with file X"* and the repository map answers *"how is the codebase structured"*, this answers *"what are the business concerns this system models, and where does each one live."*

Use it before any refactor that touches business logic: open this file, find the affected domain, and respect the ownership / coupling / complexity it lists.

---

## 1. How to use this document

- **Domain ≠ NestJS module.** Some domains span multiple modules; some modules cohabit multiple domains. The map names the *concept*, then lists *where it lives today*.
- **Vocabulary follows engineering rule §1.3.** When the code says `ticket` and the rule says `repairOrder`, this document uses `repairOrder` and flags the violation.
- **Coupling level** measures how many other domains a change to this one would force you to touch. Low = 0–1 sibling domains, Medium = 2–3, High = 4+.
- **Complexity level** is a function of LOC, sub-concerns, hidden state, and concurrency. Low / Medium / High.
- **Future repo ownership** assumes the eventual 4-repo split (`excubia-server` / `excubia-dashboard` / `excubia-mobile` / `excubia-edge` + a new `shared-types` package). For each domain it names the **primary owner repo** and the **client repos** that consume.

---

## 2. Domain index

| # | Domain | Primary owner | Coupling | Complexity | Phase to clean up |
| --- | --- | --- | --- | --- | --- |
| D1 | Identity & Authentication | server | Low | Low | Phase 1 |
| D2 | Users (Technicians) | server | Medium | Low | Phase 2 (rename) |
| D3 | Machines (Assets) | server | **High** | **High** | Phase 4 (split) |
| D4 | Sensor Diagnostics (Events) | server + edge | Medium | Medium | Phase 3 (contract) |
| D5 | Repair Orders | server | **High** | **High** | Phase 4 (extract from MQTT) — rename **done** |
| D6 | Escalation | server | **High** | **High** | Phase 4 (split) |
| D7 | Reinforcement Requests | server (inside escalation module) | Medium | Low | Phase 4 (extract) |
| D8 | Downtime Tracking | server — **module `downtime/` dédié** | Medium | Medium | **extraction FAITE** |
| D9 | Planned Stops | server (inside escalation module) | Low | Low | Phase 4 (extract) |
| D10 | Sleep / Wake state machine | server (wake) + machines + dashboard + mobile + edge | **High** | Medium | Phase 4 |
| D11 | Knowledge Base | server (knowledge) + **repair-orders** (write side) | Medium | Low | **découplage FAIT** — `KnowledgeBaseRecorder` |
| D12 | Notifications & Real-time | server (events.gateway + empty notifications module) | Medium | Low | Phase 5 (rename + populate) |
| D13 | Vision & Cameras | edge (capture + OCR) + dashboard + mobile (viewers) | **High** | Medium | Phase 5 (proxy via backend?) |
| D14 | Analytics & Reporting | server | Medium | Medium | Phase 4 (push aggregates to SQL) |
| D15 | Media Storage | server (upload) → MinIO; consommateurs : **repair-orders**, rapports | Low | Low | unchanged |
| D16 | Edge Provisioning | edge (config.html + FastAPI) + server (machines/register) | Medium | Low | Phase 6 |
| D17 | MQTT Gateway (boundary adapter) | server (mqtt-gateway) | **High** | **High** | Phase 4 (thin out) + Phase 7 |
| D18 | Platform Settings & System Health | server (Setting + analytics health) + edge (JetsonHeartbeat producer) | Low | Low | Phase 8 |
| D19 | Labeling / Validation Requests | server (`validation/`) + repair-orders (v2 write side) + mobile | Medium | **High** | new since 2026-08 |

> Domains D6–D10 share a NestJS module (`escalation/`) plus parts of `machines/`. They are listed separately because they have **distinct data models and distinct ownership in the schema**. Splitting them is Phase 4.

### Domaines absents de la version du 2026-05-20

Six modules du serveur n'avaient **aucune entrée**. Les deux premiers portent
l'isolation et les droits de toute la plateforme.

| # | Domain | Ownership | Coupling | Complexity | Notes |
| --- | --- | --- | --- | --- | --- |
| D20 | Multi-tenance (sociétés) | server (`companies/`) | **High** | Medium | `Company`, `DataScope`, `TenantPrisma`. Substrat de tout le reste — voir [multi-tenant.md](multi-tenant.md) |
| D21 | RBAC (rôles & permissions) | server (`rbac/`) | **High** | **High** | `AccessRole`, `RoleAuditLog`, catalogue, `assertEveryRouteMapped` au démarrage — voir [rbac.md](rbac.md) |
| D22 | Scoring ML | server (`ml/`, `ml-metrics/`) + `apps/excubia-ml` | Medium | **High** | `MlBaseline`, `MlWindowScore`, fenêtrage 60 s/10 s, sidecar FastAPI. **Aucun endpoint n'expose les scores** |
| D23 | Périodes d'état machine | server (`machine-state/`) | Medium | Medium | `MachineStateSpan`, `MachineStateCategory` — voir [machine-downtime.md](machine-downtime.md) |
| D24 | Motifs d'arrêt | server (`stop-reason/`) | Low | Low | `StopReasonSource`, précédence des motifs |
| D25 | Compétences | server (`skills/`) | Low | Low | Affectation technicien ↔ compétence |

**Total : 25 domaines**, pour 25 répertoires sous `apps/excubia-server/src/`
(dont `common`, `config`, `prisma`, qui ne sont pas des domaines métier), plus
`jetsons/` dont la propriété reste écartelée entre D16 et D18.

---

## 3. Per-domain deep dives

### D1 — Identity & Authentication

- **Purpose:** Issue, verify, and expire session tokens. Gate every authenticated request.
- **Ownership:** server.
- **Files involved:**
  - `apps/excubia-server/src/auth/` — `auth.controller.ts`, `auth.module.ts`, `auth.service.ts`
  - `apps/excubia-server/src/config/configuration.ts` (`jwt.secret`, `jwt.expiresIn`)
  - `apps/excubia-server/prisma/schema.prisma` — `User.password`
  - Client side: `dashboard/src/App.tsx` (`localStorage` JWT), `mobile/App.tsx` (in-RAM `useState` JWT)
- **Data model:** `User.password`, plus **`RefreshToken` et `AuthAuditLog`** (migration `20260804120000_auth_sessions`). L'affirmation « aucune table de session » date d'avant le durcissement : les refresh tokens sont stockés hachés, révocables, avec famille et détection de réutilisation.
- **Dependencies:**
  - Reads: `User` (D2).
  - Writes: nothing (token is stateless JWT).
  - Consumed by: every other domain (every authenticated endpoint).
- **Coupling level:** **Low** (only depends on D2 Users).
- **Complexity level:** **Medium** — 1 contrôleur, **7 endpoints** : `login`, `refresh`, `logout`, `logout-all`, `change-password`, `me`, `verify-password`.
- **Cache (2026-09-30) :** le principal (compte + rôle) est mis en cache par `src/auth/principal.service.ts` et **invalidé à chaque écriture via l'API** — toute nouvelle écriture sur `User` ou `AccessRole` doit appeler `invalidateUser` / `invalidateRole`. Plafonds de débit et verrouillage partagés via Redis quand `REDIS_URL` est posé. Voir [performance-and-scaling.md](./performance-and-scaling.md).
- **Known issues (audit):** **C1 et C2 sont RÉSOLUS.** bcrypt de bout en bout avec `DUMMY_HASH` contre l'attaque temporelle et remontée de coût via `needsRehash` ; secret lu par `configService`, avec `issuer`/`audience` exigés à la vérification.
- **Future repo ownership:** `excubia-server` (primary). Clients depend on the JWT shape only; that goes into `packages/shared-types/auth.ts` in Phase 3 if needed.

### D2 — Users (Technicians)

- **Purpose:** Model the people who interact with the system. Carries role + zone + skills.
- **Ownership:** server.
- **Files involved:**
  - `apps/excubia-server/src/users/` — `users.controller.ts`, `users.module.ts`, `users.service.ts`
  - `apps/excubia-server/prisma/schema.prisma` — `User`, enum `Role` (**`SUPER_ADMIN | CLIENT_ADMIN | SUPERVISOR | CONTROLLER | TECHNICIAN`** — `ADMIN` a été scindé par le lot multi-tenant ; `SUPERVISOR` et `CONTROLLER` ne sont plus que de la sémantique d'interface)
  - Client side: `dashboard/src/App.tsx:32` (`type User`), `mobile/App.tsx:13` (`type User`)
- **Data model:** `User { id, name, email, password, role, zone, skills[] }`.
- **Dependencies:**
  - Read by: D1 Auth, D5 Repair Orders (assignment), D6 Escalation (level users), D7 Reinforcement (requester/responder), D14 Analytics (per-technician KPIs).
- **Coupling level:** **Medium** — referenced by 5+ domains.
- **Complexity level:** **Low**.
- **Known issues:** Domain-vocabulary violation §1.3 — should be `Technician`, not `User`. Type duplicated in two frontends.
- **Future repo ownership:** `excubia-server` (primary). `Technician` type lives in `packages/shared-types/domain.ts`.

### D3 — Machines (Assets)

- **Purpose:** Model the production equipment Excubia supervises. Holds identity, hierarchy (zone/line), runtime status, and Jetson-edge configuration.
- **Ownership:** server. The `Machine.config` JSON is **shared with edge** (carries `jetsonIp`, sensors list).
- **Files involved:**
  - `apps/excubia-server/src/machines/` (4 files, ~280 LOC service)
  - `apps/excubia-server/prisma/schema.prisma` — `Machine`, `MachineStatus`, `LearningMode`, `WakeMode`, `WakeMethod`, `SleepSource`
  - Edge consumer: `apps/excubia-edge/excubia_edge/app.py` (`GET /machines`, `POST /machines/register`)
  - Frontend consumers: `dashboard/src/App.tsx:11` (`type Machine`), `mobile/App.tsx:14` (`type Machine`)
- **Data model (the big one):** `Machine { id, name, brand, type, zone, line, status, config:Json, learningMode, shadowStartedAt, shadowEventsCount, sleepMode, sleepReason, sleepStartedAt, sleepExpectedEndAt, sleepSource, wakeMode, wakePendingSince, wakeMethod }`. **5 sub-concerns blended into one row.**
- **Dependencies:**
  - Owns: D10 Sleep/Wake state lives on this row.
  - Read by: D4 (sensor events join on machine), D5 (repair orders), D6 (escalation rules filter by zone), D8 (downtime alerts), D11 (KB queries by brand/type), D14 (analytics), D16 (edge provisioning), D17 (MQTT routes by machine), D18 (heartbeats join here).
- **Coupling level:** **High** — touched by 10+ domains.
- **Complexity level:** **High** — `machines.service.ts` mixes CRUD, heartbeat health, learning mode lifecycle, and sleep/wake state transitions (audit, §4.1 backend findings).
- **Known issues:** Audit calls out the multi-concern service (Phase 4 split). The `Machine.config` JSON has no schema — it stores `jetsonIp`, `sensors`, `registeredAt`, `cameras`, accessed as `(m.config as any).jetsonIp` in 3+ services.
- **Future repo ownership:** `excubia-server` (primary). After Phase 3, `Machine`, `MachineStatus`, and the `config` JSON shape live in `packages/shared-types/domain.ts` so frontends + edge no longer redeclare.

### D4 — Sensor Diagnostics (Events)

- **Purpose:** Capture, persist, and broadcast every meaningful sensor reading from the Jetson edge. The raw substrate that drives D5 (repair-order creation), D6 (escalation), D14 (analytics).
- **Ownership:** distributed — **edge** produces, **server** ingests, **dashboard** displays.
- **Files involved:**
  - server: `src/events/{events.controller.ts, events.module.ts, events.service.ts}`, `src/mqtt-gateway/mqtt-gateway.service.ts` (the ingester)
  - schema: `Event { id, machineId, sensorType, data:Json, severity, createdAt }`, `SensorType` enum (10 variants: `CURRENT, VIBRATION, TOWER, VISION, TEMPERATURE, FORCE, THERMAL_CAM, MOTION_CAM, HUMIDITY, PRESSURE`)
  - edge: `apps/excubia-edge/excubia_edge/app.py` (publishes `excubia/machines/{name}/vision` + heartbeat — but **only vision is implemented in the committed code**; current/vibration/tower publishers live outside this repo, presumably on the missing `apps/excubia-edge/sensors/`)
  - dashboard: `App.tsx:40` (`type Event`), `App.tsx:371` (`socket.on('event:new')`)
- **Dependencies:** D3 Machines (every event joins to a machine).
- **Coupling level:** **Medium** — feeds D5, D6, D14.
- **Complexity level:** **Medium** — payload shape varies per `sensorType`, all typed as `any` today.
- **Known issues:** MQTT topic strings duplicated server + edge; payload shapes untyped; no contract between publisher and consumer (audit BV-3, BV-5).
- **Future repo ownership:** server (storage + WS broadcast) and edge (publisher) co-own the *protocol*. The protocol moves to `packages/shared-types/{mqtt-topics.ts, sensor-payloads.ts}` + Python mirror in Phase 3.

### D5 — Repair Orders

- **Purpose:** Model a single repair task: who accepted it, who actually fixed it, what was wrong, what was done, what was learned. The center of the operational workflow.
- **Ownership:** server.
- **Files involved:**
  - server: `src/repair-orders/` (9 files). The `src/tickets/` module **no longer exists** — the rename (audit C3) is done. `legacy-tickets.controller.ts` keeps `/tickets` answering.
    **Son commentaire dit qu'il pourra être supprimé « une fois les clients passés » ; ce n'est pas près d'arriver** : le tableau de bord ET le mobile appellent encore `/tickets` presque partout — seul `GroupedOrdersTable` utilise `/repair-orders`. Les identifiants de permission restent `ticket:*` et la passerelle émet les deux préfixes.
  - schema `RepairOrder { id, machineId, eventId, status, priority, description, errorCode, userId, report, reportImages[], reportAudio, actionTaken, rootCause, partsUsed[], acceptedByUserId, acceptedAt, resolvedByUserId, resolvedAt, verifiedAt, closedAt, reopenedAt, reopenReason, verificationStatus, verificationDetails:Json, observationEndAt, inconsistencyDetected, inconsistencyDetails, sensorSnapshot:Json, feedbackType, feedbackSubcategory, feedbackComment, feedbackBy, feedbackAt, createdAt, updatedAt }`
  - schema enums: `RepairOrderStatus`, `RepairOrderPriority`, `FeedbackType`
- **Three distinct people, three columns —** this is the part most easily got wrong:
  - `userId` / `assignedTo` — the *assignee*, set by a third party via the legacy `PUT /assign`. No live client calls it.
  - `acceptedByUserId` / `acceptedAt` — who **declared themselves responsible**, from mobile. This is the gesture that stops escalation. Claimed atomically (`updateMany … acceptedByUserId: null`); a second claimant gets a **409 naming the first**.
  - `resolvedByUserId` / `resolvedAt` — who **actually repaired**. Distinct from `acceptedBy`: shift handover, reinforcement, takeover. This is the person who labels, because this is the person who saw the machine. Taken **from the JWT**, never from the request body.
- **Dependencies:**
  - Writes to: D11 Knowledge Base (`knowledge-base-recorder.ts`), **D19 Labeling** (`labelValidationWindow()` carries the resolution verdict onto the sensor window).
  - Triggers: D6 Escalation.
  - Blocked by: D6 — **an order is refused outright when no escalation rule covers the machine**.
  - Reads: D2 Users, D3 Machines, D4 Events, D15 Media.
- **Coupling level:** **High**.
- **Complexity level:** **High** — full lifecycle, atomic claim, controlled vocabularies, label propagation.
- **Known issues:** C5 (auto-creation still lives inside the MQTT gateway). `partsUsed` exists and is never written. Two historical rows carry the French value `Applicateur` in `feedbackSubcategory`, predating the closed vocabularies.
- **Future repo ownership:** `excubia-server`.

### D6 — Escalation

- **Purpose:** Bump unattended repair orders to higher-level responders on a configurable cadence. Decide *who* gets notified *when*.
- **Ownership:** server.
- **Files involved:** `src/escalation/` — now **split into seven services**, not one: `escalation.service.ts` (rule CRUD + matching + triggering), `escalation-delivery.service.ts`, `escalation-cron.service.ts`, `escalation-coverage.service.ts`, `reinforcement.service.ts` (D7), `planned-stops.service.ts` (D9), plus the controller.
  - schema: `EscalationRule` (now carrying **`machineId`**), `EscalationLevel`, `EscalationLevelUser`, `EscalationNotification`
- **Rule matching — eight tiers,** most specific first: `machineId` → zone+brand+type → zone+brand → zone+type → zone → brand → priority → `isDefault`. Tiers 1–7 all filter on `machineId: null`, otherwise a machine rule could be re-selected by a weaker criterion. Always bounded by `companyId`, written explicitly because the MQTT gateway calls this outside request context.
- **Delivery is real.** The `console.log` placeholder is gone; `escalation-delivery.service.ts` sends, deduplicating recipients per user before dispatch. Push itself stays inert until device registration lands (`PushService.tokensFor()` returns `[]`).
- **Coverage is queryable:** `GET /escalation/coverage` reports `ok` / `fallback` / `missing` per machine. It exists because **a machine with no policy no longer produces a repair order at all**.
- **Dependencies:** Reads D2 Users, D3 Machines, D5 Repair Orders. Writes `EscalationNotification`. Triggered by D17 and by cron.
- **Coupling level:** **High** — still owns D7/D8/D9 in the same folder, but they are now separate files.
- **Complexity level:** Medium-High — audit C4 is **partly addressed**: the giant service is decomposed, though the module boundary has not moved.
- **Known issues:** `EscalationLevelUser.userId` now has a real FK (`onDelete: Restrict`) — the phantom-recipient issue is **fixed**. Cron scheduling is still local to the module.
- **Future repo ownership:** `excubia-server`.

### D7 — Reinforcement Requests

- **Purpose:** Let a technician on a repair order request help from a peer. Captures the ask + the response.
- **Ownership:** server. **Currently inside the escalation module** but a distinct domain.
- **Files involved:**
  - `src/escalation/escalation.controller.ts:38-48` (3 endpoints)
  - `src/escalation/escalation.service.ts:237-275` (~40 LOC of distinct logic)
  - schema: `ReinforcementRequest`, `ReinforcementStatus` (`PENDING | ACCEPTED | DECLINED | EXPIRED`)
- **Dependencies:** D2 Users (requester + requestee), D5 Repair Order.
- **Coupling level:** **Medium** — clean dependencies into Users + Repair Orders.
- **Complexity level:** **Low** — request → respond.
- **Future repo ownership:** `excubia-server`. Should move to its own module in Phase 4.

### D8 — Downtime Tracking

- **Purpose:** Detect machines that have been in `ERROR` / down state for more than a threshold and raise alerts at increasing severities.
- **Ownership:** server — **module `src/downtime/` dédié depuis 2026-09. L'extraction prévue en Phase 4 est faite.**
- **Files involved:**
  - `src/downtime/` — contrôleur + service, 3 routes : `GET /downtime/summary`, `/downtime/spans`, `/downtime/machines/:id/current`
  - ~~`src/escalation/downtime-alerts.service.ts`~~ — retiré avec `DowntimeAlert` / `DowntimeThreshold`, modèles morts (EXCUBIA-47, migration `20260926160000_drop_dead_downtime_models`)
  - schema: **`MachineStateSpan`** (voir D23)
  - (avant : `src/escalation/escalation.service.ts:174-231`, ~57 lignes)
- **Dependencies:** D3 Machines, D5 Repair Order, D9 Planned Stops (`isPlannedStop()` suppresses the alert when scheduled).
- **Coupling level:** **Medium**.
- **Complexity level:** **Medium** — multi-threshold logic + planned-stop suppression.
- **Future repo ownership:** `excubia-server`. Distinct module in Phase 4.

### D9 — Planned Stops

- **Purpose:** Schedule maintenance windows that suppress downtime alerts. Like calendar entries for "this machine is intentionally off."
- **Ownership:** server. **Currently inside the escalation module.**
- **Files involved:**
  - `src/escalation/escalation.controller.ts:55-71` (3 endpoints)
  - `src/escalation/escalation.service.ts:325-356, 394-403` (CRUD + `isPlannedStop()`)
  - schema: `PlannedStop`, `PlannedStopType`
  - dashboard: `App.tsx:49` (`type PlannedStop`) + admin UI
- **Dependencies:** D3 Machines.
- **Coupling level:** **Low** — only Machines.
- **Complexity level:** **Low** — CRUD + a time-window predicate.
- **Future repo ownership:** `excubia-server`. Distinct module in Phase 4. Type shared via `packages/shared-types/domain.ts`.

### D10 — Sleep / Wake state machine

- **Purpose:** Mark machines as "intentionally off" (sleep) for short periods. Auto-wake them when the period expires. Force a tech-validated wake when a "pending" window closes without explicit acknowledgement.
- **Ownership:** **Spans 4 apps.**
  - server: `src/wake/wake.service.ts` (cron-driven state transitions), `src/machines/machines.service.ts:123-216` (sleep/wakeExtend), `events.gateway.ts:42-51` (WS events)
  - schema: 8 fields on `Machine` (`sleepMode, sleepReason, sleepStartedAt, sleepExpectedEndAt, sleepSource, wakeMode, wakePendingSince, wakeMethod`) + 3 enums (`WakeMode`, `WakeMethod`, `SleepSource`)
  - dashboard: sleep banner + admin sleep controls in `App.tsx`
  - mobile: `socket.on('wake:pending:zone')` / `wake:done:zone` for techs in-zone (`App.tsx:142, 157`)
  - edge: source `TECH_JETSON` listed in `WakeMethod` enum implies a Jetson UI path (not yet implemented in committed code)
- **Dependencies:** D3 Machines (the row), D2 Users (who initiated the action), D12 Notifications (WS zone broadcast).
- **Coupling level:** **High** — every app participates.
- **Complexity level:** **Medium** — 5 wake methods + 3 sleep sources + 3 wake states + cron auto-wake + 15-minute response window.
- **Known issues:** `WAKE_CRON_ENABLED` defaults `false` — feature ships off by default. Two `@Cron()` jobs scattered (audit). Cross-app sleep/wake protocol has no shared contract.
- **Future repo ownership:** `excubia-server` (state machine + cron). Wake event payload type lives in `packages/shared-types/domain.ts` from Phase 3.

### D11 — Knowledge Base

- **Purpose:** Accumulated, indexed repair knowledge — one entry per distinct `errorCode`, enriched every time a ticket with that code is resolved. Surfaced as a "do this when you see this" guide to technicians.
- **Ownership:** server.
- **Files involved:**
  - `src/knowledge/` (4 files, 127 LOC service)
  - schema: `KnowledgeBase { errorCode, machineType, brand, title, body, occurrences, … }`
  - Cross-domain writer: `src/repair-orders/knowledge-base-recorder.ts` — **l'inversion prévue en Phase 4 est faite.** Ce n'est plus le service d'ordres qui écrit dans la base de connaissances : `KnowledgeBaseRecorder` est injecté dans `repair-orders.module.ts` et porte l'écriture. (Avant : `src/tickets/tickets.service.ts:83-114`, chemin qui n'existe plus.)
  - dashboard: `App.tsx:52` (`type KnowledgeEntry`), admin knowledge UI
  - mobile: `KnowledgeGuide` component fetches by errorCode (`App.tsx:933-1025`)
- **Dependencies:**
  - Read by: D5 Repair Orders (look up "hint" on auto-ticket creation, `mqtt-gateway.service.ts:358-370`), dashboard admin, mobile.
  - Written by: D5 (cross-domain side effect from `tickets.service.ts`).
- **Coupling level:** **Medium** — write side is owned by D5, not D11. Violates §6.3.
- **Complexity level:** **Low** — CRUD + an aggregation on read.
- **Future repo ownership:** `excubia-server`. The cross-domain write should be inverted in Phase 4: `tickets.service` calls `knowledge.service.recordResolution(ticket)`, not the other way around.

### D12 — Notifications & Real-time

- **Purpose:** Push state changes to connected clients (dashboard, mobile, eventually push/SMS/email).
- **Ownership:** server.
- **Files involved:**
  - `src/mqtt-gateway/events.gateway.ts` — Socket.IO server; 7 emit methods + `join:zone` subscribe
  - ~~`src/notifications/`~~ — empty placeholder module removed (EXCUBIA-31); real delivery lives in `events.gateway.ts` (WS) and `validation/push.service.ts` (push)
  - schema: `EscalationNotification` is the only persistent notification log; only written by D6
  - dashboard + mobile: `socket.on(...)` blocks consume the events
- **Dependencies:** every domain that emits real-time updates (D3, D4, D5, D6, D10).
- **Coupling level:** **Medium** — used widely but interface is small (7 event names).
- **Complexity level:** **Low** — gateway is 55 LOC; the placeholder service is 0 LOC.
- **Known issues:** Audit BV-4 (event names duplicated as strings in 3 apps). `NotificationsService` exists but does nothing — push/SMS/email is `TODO`.
- **Future repo ownership:** `excubia-server` (gateway). Event-name constants live in `packages/shared-types/socket-events.ts` from Phase 3. Push/SMS/email adapters belong inside `notifications/` when populated.

### D13 — Vision & Cameras

- **Purpose:** Capture live video + still frames from USB cameras on each Jetson; run OCR over a "screen" camera to detect machine error codes; expose feeds to dashboard and mobile.
- **Ownership:** **edge** (capture + OCR + MJPEG); **dashboard** + **mobile** (viewers).
- **Files involved:**
  - edge: `excubia_edge/camera_stream.py` (OpenCV `CameraStream` class), `excubia_edge/app.py:544-662` AND `:701-819` (`ocr_worker` — **duplicated**), `excubia_edge/app.py:370-376` (`/video` MJPEG route), `/api/cameras` endpoints
  - dashboard: `CameraGrid` component (`App.tsx:3407`) directly fetches `http://${jetsonIp}:8080/api/cameras`
  - mobile: `CameraScreen` (`App.tsx:816-931`) builds the same URL pattern
- **Dependencies:** D3 Machines (`Machine.config.jetsonIp` is the camera-host indirection), D4 Diagnostics (OCR results publish as `vision` MQTT events).
- **Coupling level:** **High** — runs across edge + 2 clients with a direct-IP channel that bypasses the backend (repository-map BV-1).
- **Complexity level:** **Medium** — OpenCV + auto-reconnect + per-device locking + OCR + MJPEG. Duplication doubles the surface.
- **Known issues:** Duplicated `ocr_worker()` (audit). Direct dashboard/mobile → Jetson HTTP channel (repository-map H, I). `display.html` route reads a file that doesn't exist.
- **Future repo ownership:** `excubia-edge` (capture + OCR). Viewers in `excubia-dashboard` + `excubia-mobile`. Phase 5 should decide whether to keep the direct-IP path or proxy through the backend.

### D14 — Analytics & Reporting

- **Purpose:** Compute KPIs (MTTR, MTBF, per-technician / per-machine / per-zone stats) and system-health metrics. Drive dashboards and PDF/XLSX exports.
- **Ownership:** server.
- **Files involved:**
  - `src/analytics/{analytics.controller.ts, analytics.service.ts}` — 2 endpoints (`/analytics/health`, `/analytics/kpis`)
  - dashboard: `AnalyticsPage`, `SystemHealthPage` consume; PDF/XLSX generation inline in `App.tsx` (~200 LOC)
  - reads: D2 Users, D3 Machines, D5 Repair Orders, D18 Heartbeats
- **Dependencies:** read-heavy on D3, D5; downstream of every workflow domain.
- **Coupling level:** **Medium** — read-only consumer of many domains.
- **Complexity level:** **Medium** — 200 LOC of in-memory aggregation, heavy `any` (audit). Should be SQL/repository.
- **Known issues:** Audit (analytics findings) — `Record<string, any>` aggregations, hardcoded status arrays duplicated, `(m.config as any)?.jetsonIp` unsafe access.
- **Future repo ownership:** `excubia-server`. KPI types in `packages/shared-types/analytics.ts` if/when frontends need them.

### D15 — Media Storage

- **Purpose:** Store photos, audio reports, and any attached media for repair orders. Return public URLs.
- **Ownership:** server.
- **Files involved:**
  - `src/upload/{upload.controller.ts, upload.module.ts, upload.service.ts}` (~52 LOC service)
  - `apps/excubia-server/src/config/configuration.ts` — `minio.*`
  - infra: `apps/excubia-server/docker-compose.yml` — service `minio`
- **Data flow:** mobile/dashboard upload base64 → server proxies to MinIO → returns `${publicUrl}/${bucket}/${path}`.
- **Dependencies:** D5 Repair Orders (`Ticket.photoUrl`, `Ticket.audioUrl`).
- **Coupling level:** **Low** — clean infrastructure adapter.
- **Complexity level:** **Low** — wraps the MinIO client.
- **Future repo ownership:** `excubia-server`.

### D16 — Edge Provisioning

- **Purpose:** Get a fresh Jetson from "blank" to "registered as a known machine and publishing sensor data." Provides the local web UI for the on-site technician to configure the device.
- **Ownership:** **edge** (UI + local config) + **server** (`/machines/register` endpoint receives it).
- **Files involved:**
  - edge: `excubia_edge/ui/config.html` (838 LOC HTML+JS form), `excubia_edge/app.py` routes (`/api/{config,register,scan/hardware,cameras,network,system}`)
  - server: `src/machines/machines.controller.ts:44` (`register()`), `machines.service.ts:43-79`
  - schema: `Machine.config` JSON (jetsonIp, sensors, registeredAt)
- **Dependencies:** D3 Machines (target row), D17 MQTT broker for connectivity test.
- **Coupling level:** **Medium** — bidirectional with the server bootstrap path (repository-map G).
- **Complexity level:** **Low** for the logic; **Medium** for the operational footprint (HTML asset embedded in a Python app, hardcoded paths now env-driven via Phase 0).
- **Known issues:** `config.html` is a frontend file inside a Python project (repository-map BV-7). The "register" flow has no shared schema between edge JSON and server DTO.
- **Future repo ownership:** `excubia-edge` (config UI + provisioning workflow). `excubia-server` (registration endpoint + Machine creation). Phase 6 should move the HTML into `apps/excubia-edge/ui/` or rebuild it as a tiny Vite SPA.

### D17 — MQTT Gateway (boundary adapter)

- **Purpose:** Subscribe to all `excubia/#` MQTT topics. Parse each message. Update domain state (Machines, Events, Repair Orders, Escalation). Emit Socket.IO events.
- **Ownership:** server.
- **Files involved:**
  - `src/mqtt-gateway/{mqtt-gateway.module.ts, mqtt-gateway.service.ts}` (460 LOC, **carries 130 LOC of repair-order business logic**), `events.gateway.ts`
- **Sub-concerns currently in `mqtt-gateway.service.ts`:** MQTT connect / parse, sensor event creation (5 handlers), machine status updates, **auto repair-order creation** (shadow check, sleep suppression, in-memory lock dedupe, KB hint lookup, sensor snapshot, escalation trigger, WS emit), Jetson heartbeat ingestion.
- **Dependencies:** D3, D4, D5, D6, D11, D12.
- **Coupling level:** **High** — touches half the domains.
- **Complexity level:** **High** — audit C5.
- **Known issues:** C5 (business logic in a boundary adapter). In-memory `ticketLock` blocks horizontal scaling. Sensor payloads typed as `any`. Topic strings duplicated with edge.
- **Future repo ownership:** `excubia-server` (boundary). Phase 4 extracts the repair-order auto-creation policy into a `repair-order-factory.service` that the gateway *calls*. Phase 7 replaces the in-memory lock with Redis.

### D18 — Platform Settings & System Health

- **Purpose:** Persist platform-wide settings; expose system-health metrics (Jetson heartbeats, online/offline, OCR active, etc.).
- **Ownership:** server (storage + read API) + edge (heartbeat producer).
- **Files involved:**
  - server: schema `Setting { key, value }`, schema `JetsonHeartbeat`, `src/analytics/analytics.service.ts:15-26` (health endpoint), `src/mqtt-gateway/mqtt-gateway.service.ts:421-460` (heartbeat ingest)
  - edge: `apps/excubia-edge/excubia_edge/app.py:855-939` (heartbeat publisher, 30s cadence)
  - dashboard: `SystemHealthPage` (`App.tsx:4313+`)
- **Dependencies:** D3 Machines.
- **Coupling level:** **Low** — minimal surface.
- **Complexity level:** **Low**.
- **Cache (2026-09-30) :** le bloc base de `GET /analytics/health` est en cache 10 s par portée ; voir [performance-and-scaling.md](./performance-and-scaling.md).
- **Known issues:** No code currently reads or writes `Setting` rows (a future-use table). Health-endpoint logic lives in analytics.service rather than a dedicated module.
- **Future repo ownership:** `excubia-server` (storage + API), `excubia-edge` (heartbeat publisher). Heartbeat payload shape in `packages/shared-types/sensor-payloads.ts` Phase 3.

---

### D19 — Labeling / Validation Requests

- **Purpose:** Turn a fault episode into a **human-verified training label**, bound to the exact sensor window it qualifies. This is the only non-circular label source in the system.
- **Ownership:** server (`src/validation/`), with the v2 write path in `src/repair-orders/`.
- **Files involved:**
  - `src/validation/` — `validation-requests.service.ts` (creation + v1 queue answer), controller, `push.service.ts`
  - `src/repair-orders/repair-orders.service.ts` — `labelValidationWindow()`, the **v2 canonical path**
  - `src/common/vocabularies.ts` — the closed vocabularies, single source of truth for Joi *and* the mapper
  - schema: `ValidationRequest`, `ValidationTarget`; enums `ValidationKind`, `ValidationStatus`, `ValidationLabel`, `FaultType`
  - mobile: `ReportFormScreen.tsx`, `constants/labeling.constants.ts` (a mirror — server rules)
- **Two write paths, and they do not produce equal quality:**
  - **v1 (queue)** — one tap, no fault nature, no action. Now restricted to requests with no repair order.
  - **v2 (intervention)** — explicit decision, closed vocabularies, confirmation screen, detection context shown with thresholds. Canonical for anything ticket-backed.
  - `labelSource` and `labelProtocolVersion` keep the two populations distinguishable; without them a training run would silently mix them.
- **Enforced in the database, not only in the service:** trigger `validationRequest_freezeSnapshot_trg` (creation snapshot is immutable, `windowEnd` writable once) and the partial unique index `ValidationRequest_open_episode_key` (one open episode per machine × metric).
- **Dependencies:** Reads D3 Machines, D4 Events, D2 Users (`MachineTechnician` for routing). Written by D5 on resolve. Emits over D12.
- **Coupling level:** Medium.
- **Complexity level:** **High** — two protocols, immutability constraints, conflict recording.
- **Known issues:** vocabularies duplicated server ↔ mobile (no shared package in this repo); `STOP_REASON` has a model and a screen but **no trigger emits it**; no web screen for the company-wide view.
- **Future repo ownership:** `excubia-server`.

---

## 4. Cross-domain dependency matrix

> A → B means "domain A reads or writes domain B." `★` = strong / hot path. `·` = no dependency.

| from \ to | D1 Auth | D2 User | D3 Machine | D4 Event | D5 RepOrder | D6 Escal | D7 Reinf | D8 Down | D9 Planned | D10 Sleep | D11 KB | D12 Notif | D13 Vision | D14 Analytics | D15 Media | D16 Provision | D17 MQTT | D18 Platform |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **D1 Auth** | — | ★ | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| **D2 User** | · | — | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| **D3 Machine** | · | · | — | · | · | · | · | · | · | own | · | · | · | · | · | · | · | · |
| **D4 Event** | · | · | ★ | — | · | · | · | · | · | · | · | · | · | · | · | · | · | · |
| **D5 RepOrder** | · | ★ | ★ | ★ | — | trigger | · | · | · | · | ★(write) | · | · | · | ★(URLs) | · | · | · |
| **D6 Escal** | · | ★ | ★ | · | ★ | — | own | own | own | · | · | · | · | · | · | · | · | · |
| **D7 Reinf** | · | ★ | · | · | ★ | (inside) | — | · | · | · | · | · | · | · | · | · | · | · |
| **D8 Down** | · | · | ★ | · | ★ | (inside) | · | — | ★ | · | · | · | · | · | · | · | · | · |
| **D9 Planned** | · | · | ★ | · | · | (inside) | · | · | — | · | · | · | · | · | · | · | · | · |
| **D10 Sleep** | · | · | ★ | · | · | · | · | · | · | — | · | ★ | · | · | · | · | · | · |
| **D11 KB** | · | · | · | · | ★(read) | · | · | · | · | · | — | · | · | · | · | · | · | · |
| **D12 Notif** | · | · | · | · | · | · | · | · | · | · | · | — | · | · | · | · | · | · |
| **D13 Vision** | · | · | ★(ip) | ★(OCR→) | · | · | · | · | · | · | · | · | — | · | · | · | · | · |
| **D14 Analytics** | · | ★ | ★ | · | ★ | · | · | · | · | · | · | · | · | — | · | · | · | ★ |
| **D15 Media** | · | · | · | · | · | · | · | · | · | · | · | · | · | · | — | · | · | · |
| **D16 Provision** | · | · | ★ | · | · | · | · | · | · | · | · | · | · | · | · | — | · | · |
| **D17 MQTT** | · | · | ★ | ★ | ★(creates) | ★(triggers) | · | · | · | · | ★(reads) | ★ | · | · | · | · | — | ★ |
| **D18 Platform** | · | · | ★ | · | · | · | · | · | · | · | · | · | · | · | · | · | · | — |

Read this matrix as the **forward-coupling graph**. Two patterns jump out:

- **D17 (MQTT Gateway)** has the most outbound arrows of any domain — it touches 8 others. This is the audit's C5 finding made visible: it should be a thin adapter, not a domain hub.
- **D3 (Machines)** has the most inbound arrows — 10+ domains read from it. Sensible (it is the central asset), but it means any schema change in `Machine` ripples everywhere. This is the audit's case for extracting `Machine` shape into shared types first.

---

## 5. Domain → repository ownership map

Assumes the eventual 4-repo split (server / dashboard / mobile / edge) + a shared package. "P" = primary owner, "C" = client / consumer.

| Domain | server | dashboard | mobile | edge | shared-types |
| --- | :-: | :-: | :-: | :-: | :-: |
| D1 Auth | **P** | C | C | · | C (token shape) |
| D2 Users | **P** | C | C | · | C |
| D3 Machines | **P** | C | C | C | C |
| D4 Sensor Diagnostics | **P** (ingest) | C | · | **P** (publish) | C (payload contract) |
| D5 Repair Orders | **P** | C | C | · | C |
| D6 Escalation | **P** | C | C (reinf only) | · | C (notif payload) |
| D7 Reinforcement | **P** | C | C | · | C |
| D8 Downtime | **P** | C | · | · | C |
| D9 Planned Stops | **P** | C | · | · | C |
| D10 Sleep/Wake | **P** (state machine) | C | C | C (initiator) | C (wake payload) |
| D11 Knowledge Base | **P** | C | C | · | C |
| D12 Notifications & Real-time | **P** (gateway) | C | C | · | C (event names) |
| D13 Vision & Cameras | · | C (viewer) | C (viewer) | **P** | C (vision MQTT payload) |
| D14 Analytics | **P** | C | · | · | C (KPI shape, if needed) |
| D15 Media Storage | **P** | C (upload) | C (upload) | · | · |
| D16 Edge Provisioning | C (registration endpoint) | · | · | **P** (UI + workflow) | C (machine.config shape) |
| D17 MQTT Gateway | **P** | · | · | C (peer publisher) | C (topic constants) |
| D18 Platform & System Health | **P** (storage) | C (dashboard) | · | **P** (heartbeat publisher) | C (heartbeat payload) |

**What this tells us:**

- `excubia-server` is the **primary owner of 16 of 18 domains**. It's a backend monolith with a thin sensor publisher and two clients. This is the right shape for a small team — the engineering rules explicitly discourage premature decomposition.
- `excubia-edge` is the primary owner of **Vision (D13)**, **Edge Provisioning (D16)**, and co-primary on **D4 (publisher side)** + **D18 (heartbeat side)**. Everything else it consumes via HTTP or publishes via MQTT.
- The two frontends own **no domains**. They are pure consumers. This means a frontend extraction is mechanically the cheapest; what's *expensive* there is the inline monolith (audit C6/C8), not the domain ownership.
- `packages/shared-types` (Phase 3) carries contract pieces for **15 of 18 domains**. The size of that package is exactly the size of "the cross-app coupling we have today, made explicit."

---

## 6. What is NOT a domain

To keep this map honest, here is what was intentionally excluded:

| Thing | Why not a domain |
| --- | --- |
| `config/`, `common/`, `app-logger.ts` | Infrastructure / cross-cutting platform code. Not a business concern. |
| Prisma migrations | Schema evolution; supports every domain but owns none. |
| Tests scaffold (`test/app.e2e-spec.ts`) | Default Nest placeholder. |
| `apps/*/docker-compose.yml`, `apps/excubia-server/deploy/mosquitto.conf` | Infra de déploiement, un compose par application. Domain-neutral. |
| `scripts/start-*.sh` | Developer ergonomics. |
| `docs/` | Documentation. |
| `.github/workflows/ci.yml` | Build verification. |
| **Redis / bullmq** | Listed as a dep + deployed in compose but **no producers/consumers in source**. Until someone wires a queue, this is dead infrastructure, not a domain. |
| **Grafana** | Same — exposed on `:3000` with no dashboards committed and no scrape source. |

If Redis/Grafana become alive, they'd attach to D4 Diagnostics, D6 Escalation, or D14 Analytics — not become domains of their own.

---

## 7. Refactoring implications

Mapping each refactor phase from the audit to the domains it touches:

| Phase | Domains affected | What the domain map says |
| --- | --- | --- |
| Phase 1 — Security floor | D1 only | Localized. Safe. |
| Phase 2 — Rename `ticket` → `repairOrder` | D5 + all consumers (D6, D7, D11, D14, D17 + 2 frontends) | Mechanical but cross-cutting. Do it once, do it everywhere, do it before Phase 3 so shared types ship the right name. |
| Phase 3 — Shared types package | D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D14, D17, D18 (everything but D1, D13's edge side, D15, D16's edge side) | The 15 domains in the rightmost column of §5. This is the gating phase — every later refactor benefits. |
| Phase 4 — Backend de-monolithing | D3 (split sleep/wake out into D10), D5 (extract auto-creation out of D17), D6 (split D7/D8/D9 out), D11 (invert dependency from D5), D14 (push aggregates to SQL), D17 (thin to adapter) | Largest scope. Domain map says these splits are *already implied* by the data model. |
| Phase 5 — Frontend de-monolithing | All client-side consumers (every domain has 1–2 frontends to update) | After Phase 3. |
| Phase 6 — Edge cleanup | D4 (publisher), D13 (de-duplicate `ocr_worker`), D16 (move `config.html`) | Internal to edge; doesn't move domain ownership. |
| Phase 7 — Scalability | D17 (replace `ticketLock` with Redis); D10 + D6 + D17 with multi-Jetson broker topology | Activates dead infra (Redis). |
| Phase 8 — Hygiene | D14, D18 docs; ADR for D13's direct-IP path; OpenAPI export of all server domains | Doc-only. |

---

## 8. Open questions (worth answering before further refactor)

1. **Is the dashboard/mobile → Jetson direct fetch (D13) intentional?** If yes, document it as an architectural decision (network-topology requirement). If no, plan a backend proxy in Phase 5.
2. **Is Redis (bullmq) planned?** If yes, what domain owns the queue (likely D6 Escalation for delayed notifications). If no, remove from `docker-compose.yml` and from `package.json`.
3. **Is Grafana planned?** Same question.
4. **Where do the missing sensor publishers live?** Edge only publishes `vision` and `heartbeat`; the server handles `current`, `vibration`, `tower`, `fusion`. The producer code for those four is either on a Jetson outside this repo or unimplemented. This affects D4 ownership.
5. **Should `D10 Sleep/Wake` be its own module, or stay on `Machine`?** The 8 sleep/wake fields on `Machine` (D3) are the audit's "machines.service mixed concerns" finding. Phase 4 should split, but the schema split is more invasive than the code split.
6. **Should `KnowledgeBase.recordResolution()` be called by tickets, or should tickets emit an event the KB listens to?** This is the D5 → D11 cross-domain side effect. Either direction works; pick one before Phase 4.

---

_End of domain map. Read-only; no files moved, renamed, or refactored._

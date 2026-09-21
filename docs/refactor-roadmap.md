# EXCUBIA — Refactor Roadmap (Repository-Separation Focused)

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

**Date:** 2026-05-20
**Mode:** READ-ONLY — no code changes performed by this document.
**Reference docs:** [engineering-rules.md](./engineering-rules.md), [audit-2026-05-20.md](./audit-2026-05-20.md), [domain-map.md](./domain-map.md), [repository-separation-plan.md](./repository-separation-plan.md)

This is the **operational sequence** for evolving the Excubia codebase, ordered so that **each phase incrementally clears repository-separation blockers** while preserving deployable behavior at every step. It supersedes the brief 8-phase summary inside `audit-2026-05-20.md` §9 and `engineering-rules.md` §11 by adding explicit objectives, expected results, risks, rollback strategies, and separation milestones for every phase.

---

## 0. How to use this roadmap

- **Phases are sequential.** Do not start phase N+1 until phase N has shipped to main. The order is chosen so each phase reduces risk for the next.
- **Each phase is independently shippable.** The system must remain deployable to dev (and, after Phase 1, to prod) at every commit.
- **Optimize for small-team maintenance.** Assume 1–3 engineers. No phase requires parallel tracks.
- **Separation is a side effect, not a goal in itself.** The roadmap clears blockers from [repository-separation-plan.md](./repository-separation-plan.md) §5 as it goes; the explicit split-or-stay decision happens in Phase 7.
- **Risk is rated ★ (low) / ★★ (medium) / ★★★ (high)** based on rollback cost, blast radius, and dependency on external systems.
- **Rollback strategies are stated per phase.** Every phase must be revertible without coordinating across other teams.

---

## 1. Phase status overview

| Phase | Title | Status | Risk | Tier unlocked | Audit findings closed | Separation blockers cleared |
| :-: | --- | :-: | :-: | :-: | --- | --- |
| 0 | Safety Net | ✅ DONE | ★ | Tier 1 ready | C2 partial, C11 mechanical | IN-1 candidates surfaced |
| 1 | Security Floor + Tier 1 Extract | ⏳ Next | ★★★ | Tier 1 EXTRACTED (optional) | C1, C2 final, C9 | BE-1, BE-2, FE-6, MO-4 |
| 2 | Domain Vocabulary | 🟡 PR-A done (backend); PR-B (clients) pending | ★★★ | — | C3 (backend half) | BE-3 (backend half) |
| 3 | Shared Contract Layer | Pending | ★★ | — | validation foundations | FE-3, MO-3, PY-5, RS-1 risk eliminated |
| 4 | Backend De-Monolith | Pending | ★★ | — | C4, C5, validation debt | BE-4, BE-5, BE-6, BE-8, BE-9 |
| 5 (web) | Dashboard Structural Cleanup | ✅ DONE | ★★ | — (partial Phase 5) | C6 partial, C7 | FE-1, FE-2 |
| 5 (mobile) | Mobile Structural Cleanup | ✅ DONE | ★★ | — (partial Phase 5) | C8 partial | MO-1, MO-2 |
| 5 (mobile-ext) | Mobile Hook & Service Layer | ✅ DONE | ★★ | — | C8 fully (App.tsx now 111 LOC shell) | (extraction readiness 57 → 72) |
| 6 | Python Services Cleanup | Pending | ★★ | — | edge cluster | PY-1, PY-2, PY-3, PY-4, PY-6, PY-7 |
| 7 | Extraction Decision Gate + Tier 2/3 Split | Pending | ★★ | Tiers 2 + 3 (if go) | — | All remaining (BE-9, FE-5, MO-5) by decision |
| 8 | Post-Separation Operations | Pending | ★ | — | C10, scalability | IN-2, IN-3, IN-4, DC-3 |

Codes refer to [audit-2026-05-20.md](./audit-2026-05-20.md) §3 (`Cn`) and [repository-separation-plan.md](./repository-separation-plan.md) §5 (`BE-n` / `FE-n` / `MO-n` / `PY-n` / `IN-n` / `DC-n`).

---

## 2. Phase dependency graph

```
Phase 0 (DONE)
   │
   ▼
Phase 1 ─────────────────────► Tier 1 extractable now (docs, infrastructure)
   │
   ▼
Phase 2  (must precede Phase 3, or shared types ship with wrong vocabulary)
   │
   ▼
Phase 3 ─────────────────────► Schema-drift risk eliminated.
   │                            All later phases benefit; nothing breaks
   │                            because Phase 3 is purely additive.
   ├──────────────┐
   ▼              ▼
Phase 4         Phase 6 (can run in parallel from a sequencing standpoint,
   │              │     but small teams should serialize — pick one)
   │              │
   ▼              ▼
Phase 5          ────► Tier 2 extractable after Phase 6 completes
   │
   ▼
Phase 7 (decision gate) ──► Tiers 2 + 3 extracted, OR explicit "deferred" recorded
   │
   ▼
Phase 8 (continuous; can begin in parallel with Phase 7 if extracting)
```

---

## 3. Phase details

### Phase 0 — Safety Net  ✅ DONE (2026-05-20)

**Recap only. No further work in this phase.**

- **Delivered:** `@nestjs/config` + joi validation, NestJS `Logger` wrapper (`src/common/app-logger.ts`), edge `dashboard/{config.py, logger.py}`, `.env.example` per app + `infra/` + repo root, `docker-compose.yml` `${VAR:-default}` substitution, env-driven `scripts/start-*.sh`, GitHub Actions `ci.yml` with 4 jobs (server/dashboard/mobile/edge).
- **What it enabled:** Tier 1 repositories (`excubia-docs`, `excubia-infrastructure`) became mechanically extractable. CI now verifies every PR.
- **Done-when (closed):** all backend `console.*` → `Logger`; all edge `print()` → `excubia.edge` logger; backend boots only with a populated `.env`.

---

### Phase 1 — Security Floor + Tier 1 Extraction

**Objective.** Make the system safe to ship to anything other than a developer laptop, and extract the two risk-free repositories (`excubia-docs`, `excubia-infrastructure`) if there is any organizational reason to do so.

**Inputs.** Phase 0 closed.

**Scope.**
1. Backend auth (audit C1): replace plaintext `if (user.password !== password)` with `bcrypt.compare`. Add a migration that re-hashes existing rows on first login.
2. Backend JWT (audit C2): rotate `JWT_SECRET` to a CSPRNG-generated value in every environment. Document rotation procedure.
3. Dashboard auth storage (audit C9-class): replace `localStorage.getItem('excubia_token')` with httpOnly cookie + refresh token, **or** keep localStorage but add a documented "known-XSS-risk" ADR. Choose one before implementing.
4. Mobile auth storage (audit C9): persist token via `expo-secure-store`; load on cold start.
5. Edge CORS (audit cross-cutting): replace `allow_origins=["*"]` with `EDGE_CORS_ALLOWED_ORIGINS` (already env-driven via Phase 0; this phase chooses prod values).
6. Tier 1 extraction (separation plan §7.1): if desired, extract `excubia-docs` and `excubia-infrastructure` to standalone repos. If not desired, leave them in the monorepo and skip steps 6.* — this is a no-op cost.

**Out of scope.** Anything touching repair-order/escalation/MQTT logic.

**Expected result.**
- All passwords stored as bcrypt hashes; old plaintext rows migrated.
- Backend refuses to start unless `JWT_SECRET` is rotated to a non-default value.
- Dashboard auth strategy explicitly documented in `docs/adr/0001-token-storage.md`.
- Mobile retains login state across cold starts via `expo-secure-store`.
- Edge CORS is locked down in production env files; dev remains `*`.
- Optionally: 2 fewer apps in the monorepo, with redirect notes in `docs/` and `infra/`.

**Risk.** ★★★
- DB schema migration to add `password_hash` column and backfill from `password` (or two-column transition).
- JWT secret rotation invalidates all live tokens — users must re-login.
- Mobile / web client must ship simultaneously with the backend change or auth breaks.

**Rollback strategy.**
- **Auth:** keep the old `password` column for one release after the migration; if bcrypt logic fails, flip a feature flag `AUTH_USE_BCRYPT=false` to revert to plaintext compare. Drop the column only in Phase 2+.
- **JWT secret:** keep the previous secret in env var `JWT_SECRET_PREVIOUS` for 24h. Backend tries the current secret first, falls back to previous. Remove fallback after 24h.
- **Token storage (web):** if cookies misbehave, revert to localStorage in the same release; the client change is purely a frontend swap.
- **Token storage (mobile):** if `expo-secure-store` fails on a device family, clear and re-login (no data loss).
- **Tier 1 extraction:** if a problem surfaces, re-add `docs/` and `infra/` as monorepo paths and treat the standalone repos as mirrors for 30 days; archive on day 31.

**Done-when checklist.**
- [ ] `bcrypt.compare` in `auth.service.ts`; no row in the `User` table has a plaintext `password`.
- [ ] `JWT_SECRET` rotated in every environment; the documented previous value rejected.
- [ ] ADR `docs/adr/0001-token-storage.md` exists and is approved.
- [ ] Mobile survives a cold start without re-login.
- [ ] CI green on all 4 jobs.

**Effort.** ~1 week for one engineer, including ADR + migration.

---

### Phase 2 — Domain Vocabulary Alignment

**Objective.** Rename every occurrence of `ticket` to `repairOrder` before any shared-types package is created, so the package ships with the canonical names from rule §1.3 day one.

**Inputs.** Phase 1 closed (so security work isn't blocked by a rename).

**Scope.**
1. Prisma: rename `model Ticket` → `model RepairOrder`. Rename foreign key columns (`Ticket.machineId` stays; references like `EscalationNotification.ticketId` → `repairOrderId`). Generate a migration.
2. Backend: rename `apps/excubia-server/src/tickets/` → `repair-orders/`. Update every import. Update REST route paths (`/tickets` → `/repair-orders`).
3. Dashboard: rename `type Ticket = …` → `type RepairOrder = …` in `App.tsx`. Sweep all variable names (`tickets`, `setTickets`, `selectedTicket`, `tt.status`, etc.).
4. Mobile: same sweep.
5. Socket.IO event names: `ticket:new` / `ticket:update` → `repair-order:new` / `repair-order:update`. Update server emits, dashboard receives, mobile receives in the same release.
6. Audit + engineering-rules: cross out C3; replace `tickets` references with `repair-orders`.

**Out of scope.** Splitting the service (Phase 4). Changing behavior. Adding DTOs.

**Expected result.**
- Zero occurrences of the substring `ticket` in source files outside of comments quoting historical context.
- Database has `RepairOrder` table; old `Ticket` table gone (or alias view for a transition release).
- API base path is `/repair-orders`. Live clients fail loudly with 404 if not updated together.
- Socket event names align with the new vocabulary.

**Risk.** ★★★
- The rename is mechanical but cross-cutting — 4 codebases + DB. A single missed reference is a runtime error.
- Atomic deploy required: backend + clients + DB migration in one window.
- Any external integration (a partner UI, a Grafana panel, a webhook consumer) that hardcoded `/tickets` will break — there are no known external integrations today, but confirm before shipping.

**Rollback strategy.**
- DB: the migration must be reversible (`prisma migrate dev` `down` script tested). Keep the old table for one release as a view: `CREATE VIEW Ticket AS SELECT * FROM RepairOrder`.
- API: keep the `/tickets` route alive as a deprecation alias for one release, mapping internally to the renamed handler. Remove only after observability confirms zero calls.
- Socket: same — server emits BOTH event names for one release; clients receive whichever they listen to.
- Clients: if a client lags, the server's dual-name release window covers it.

**Done-when checklist.**
- [ ] `grep -r "ticket\|Ticket" apps/ prisma/` returns only comment matches.
- [ ] Migration applies cleanly and rolls back cleanly on a fresh DB.
- [ ] All 4 CI jobs green.
- [ ] Deprecation alias removed in a subsequent release after metrics confirm zero `/tickets` traffic.

**Effort.** ~3–4 days for one engineer.

---

### Phase 2 PR-A — Backend Vocabulary Alignment (executed 2026-06-11)

> First half of Phase 2. Backend-only rename `Ticket → RepairOrder` with **full backward compatibility** for unmodified dashboard and mobile clients. Phase 2 PR-B (client sweep) is independently shippable after this lands; until then, clients continue calling `/tickets/*` and listening to `ticket:*` socket events. Out of scope (and verified untouched): dashboard, mobile, MQTT topics, business logic, DTOs, service extraction.

**Delivered.**

- **Folder rename.** `apps/excubia-server/src/tickets/` → `apps/excubia-server/src/repair-orders/` (via `git mv`, history preserved). 5 files renamed in-place:
  - `tickets.controller.ts` → `repair-orders.controller.ts` (class `TicketsController` → `RepairOrdersController`, route `@Controller('tickets')` → `@Controller('repair-orders')`).
  - `tickets.service.ts` → `repair-orders.service.ts` (class `TicketsService` → `RepairOrdersService`, 11 `prisma.ticket.*` calls → `prisma.repairOrder.*`).
  - `tickets.module.ts` → `repair-orders.module.ts` (class `TicketsModule` → `RepairOrdersModule`, registers both controllers + 3 providers).
  - `tickets.controller.spec.ts` → `repair-orders.controller.spec.ts`; `tickets.service.spec.ts` → `repair-orders.service.spec.ts` (class refs swept).
- **Helper class renames** (created during Phase 4-light, never committed — renamed via plain `mv`):
  - `repair-orders/ticket-feedback-stats.service.ts` → `repair-order-feedback-stats.service.ts` (class `TicketFeedbackStatsService` → `RepairOrderFeedbackStatsService`). The returned response field `totalTickets` is **deliberately preserved** so already-deployed dashboards/mobile receive the same JSON shape.
  - `mqtt-gateway/ticket-dedup-registry.ts` → `repair-order-dedup-registry.ts` (class `TicketDedupRegistry` → `RepairOrderDedupRegistry`).
- **New backward-compatibility controller.** `repair-orders/legacy-tickets.controller.ts` — thin `@Controller('tickets')` alias whose every endpoint delegates to the canonical `RepairOrdersService`. Registered alongside `RepairOrdersController` in `RepairOrdersModule.controllers`. Both `/tickets/*` and `/repair-orders/*` answer identically.
- **Socket dual-emit.** `mqtt-gateway/events.gateway.ts`: `emitNewTicket()` now emits both `ticket:new` and `repair-order:new`; `emitTicketUpdate()` emits both `ticket:update` and `repair-order:update`. New canonical `emitNewRepairOrder()` / `emitRepairOrderUpdate()` wrappers are provided so future code can call the new names directly. Zone-scoped emits unchanged.
- **Backend Prisma client sweep.** `this.prisma.ticket.*` → `this.prisma.repairOrder.*` across 7 service files: `escalation.service.ts`, `escalation-cron.service.ts`, `downtime-alerts.service.ts`, `mqtt-gateway.service.ts`, `knowledge.service.ts`, `analytics.service.ts`, `repair-orders.service.ts`, plus `repair-order-feedback-stats.service.ts`. **0 stragglers remain** (verified with `grep -rn "this\.prisma\.ticket\b" src/` → empty).
- **Prisma schema.** `model Ticket` → `model RepairOrder`; `enum TicketStatus` → `RepairOrderStatus`; `enum TicketPriority` → `RepairOrderPriority`. Field names **kept verbatim** (`ticketId` on `EscalationNotification`/`DowntimeAlert`/`ReinforcementRequest`; relation fields `ticket`, `tickets`, `assignedTickets` on Event/Machine/User; relation name `"AssignedTickets"`). Only the type annotations change (`Ticket[]` → `RepairOrder[]`, etc.), which preserves both the API JSON shape and the FK column names in the DB.
- **Migration SQL** (`prisma/migrations/20260611125858_rename_ticket_to_repair_order/migration.sql`):
  - `ALTER TYPE "TicketStatus" RENAME TO "RepairOrderStatus";`, same for `TicketPriority`.
  - `ALTER TABLE "Ticket" RENAME TO "RepairOrder";`
  - PK / index / FK constraint renames (`Ticket_pkey` → `RepairOrder_pkey`, `Ticket_eventId_key` → `RepairOrder_eventId_key`, three Ticket FK constraints renamed to RepairOrder).
  - `CREATE VIEW "Ticket" AS SELECT * FROM "RepairOrder";` — read-only mirror so direct-SQL consumers (analytics, BI, scripts) keep working without code changes.
- **`app.module.ts`** updated: `import { RepairOrdersModule }` and registered in the `imports` array (replacing `TicketsModule`).

**Backward compatibility guarantees (verified).**

| Surface | Old (still works) | New (also works) |
| --- | --- | --- |
| REST routes | `/tickets/*` (via `LegacyTicketsController`) | `/repair-orders/*` (canonical) |
| Socket events | `ticket:new`, `ticket:update` (dual-emit) | `repair-order:new`, `repair-order:update` |
| Direct SQL | `SELECT * FROM "Ticket"` (via VIEW) | `SELECT * FROM "RepairOrder"` |
| Response JSON | `ticketId`, `totalTickets`, etc. — field names unchanged | (same — additive only) |

**Verification performed.**

1. **Routes:** `grep "@Controller" src/repair-orders/` → `@Controller('tickets')` (legacy) **and** `@Controller('repair-orders')` (canonical) both registered.
2. **Sockets:** `events.gateway.ts` shows 4 emit lines — both old + new event names for new+update.
3. **Prisma client calls:** `grep -rn "this\.prisma\.ticket\b" src/` returns empty; `this.prisma.repairOrder.*` present in 8 files.
4. **Class refs:** no `TicketsService`, `TicketsController`, or `TicketsModule` identifiers remain anywhere in `src/` (only `LegacyTicketsController`, which is the intentional alias).
5. **Dedup registry:** no `TicketDedupRegistry` or `'./ticket-dedup-registry'` references remain.
6. **Schema:** model `RepairOrder` declared on line 179; enums `RepairOrderStatus` / `RepairOrderPriority` on lines 75 / 85; all `ticketId` FK columns preserved.
7. **Migration:** present at `prisma/migrations/20260611125858_rename_ticket_to_repair_order/migration.sql`; all 4 mutation kinds (`ALTER TYPE`, `ALTER TABLE`, `ALTER ... RENAME CONSTRAINT`, `CREATE VIEW`) present.
8. **`git mv` history.** Five `RM` (rename) entries in `git status`; history preserved across the folder move.

**Explicitly NOT done (deferred to Phase 2 PR-B / canonical phases).**

- **Dashboard sweep** (`type Ticket`, `tickets`, `setTickets`, `socket.on('ticket:new', …)`, etc.). The dashboard repository was **not touched** — confirmed by no entries under `apps/excubia-dashboard/` in this PR's diff.
- **Mobile sweep** (`type Ticket`, `tickets`, `socket.on('ticket:new', …)`). The mobile repository was **not touched** — confirmed by no entries under `apps/excubia-mobile/` in this PR's diff.
- **FK column renames.** `ticketId` is preserved as the FK column name on `EscalationNotification`, `DowntimeAlert`, `ReinforcementRequest`. Renaming to `repairOrderId` would change the API JSON shape sent to dashboard/mobile and is therefore deferred to PR-B (where clients are updated in lockstep). The current schema/migration is purely a rename of the model + table; column names are untouched.
- **`@Body() data: any` → DTOs** — Phase 4 proper.
- **`RepairOrderFactoryService` extraction** — Phase 4 proper. `createAutoTicket` still lives inline in `mqtt-gateway.service.ts`.

**Risks resolved (vs Phase 2's risk catalogue).**

- "Atomic deploy required: backend + clients + DB migration in one window" — **mitigated**. The compatibility layer (LegacyTicketsController + dual-emit sockets + `CREATE VIEW`) lets the backend ship without the clients moving. PR-B becomes a routine client release.
- "External integration that hardcoded `/tickets`" — **mitigated** by `LegacyTicketsController` and the `Ticket` view.

**Extraction-readiness impact.**

The backend "extraction readiness score":

| Dimension | Pre-PR-A (Phase 4-light) | Post-PR-A | Δ |
| --- | :-: | :-: | :-: |
| Build-time isolation | 100 | 100 | 0 |
| Folder structure / §2.4 | 90 | 92 | +2 |
| Service shell-ness / §6.2 | 70 | 70 | 0 |
| Shared-contract readiness | 0 | 0 | 0 (Phase 3) |
| Vocabulary alignment (C3) | 0 | **50** | +50 (backend half; client half is PR-B) |
| Security floor | 95 | 95 | 0 |
| Production readiness | 25 | 25 | 0 |
| Operational readiness | 60 | 60 | 0 |
| **Composite** | **62** | **66** | **+4** |

Verdict band remains **C — Not ready** because BE-3 is half-closed (BE half done; client half outstanding) and Phase 3 (`@excubia/shared-types`) is still the single hard blocker. Once PR-B ships, C3 closes fully and BE-3 closes; Phase 3 can then begin.

**Caveats.**

- Standing IDE diagnostic cascade unchanged: `node_modules` not installed + Prisma client not generated. `npm install && npx prisma generate` clears it.
- The Prisma migration has **not been applied** in this PR (no DB connection available in the working session). The SQL is verified-by-reading; apply via `prisma migrate deploy` on a real DB before merging.

**Effort.** Single execution turn. Mechanical sweep + 1 new controller (`legacy-tickets.controller.ts`) + 1 migration file.

---

### Phase 3 — Shared Contract Layer  ⬅️ THE GATING PHASE

**Objective.** Create the `@excubia/shared-types` package (TypeScript) and its Python mirror so that domain types, MQTT topic constants, and Socket.IO event names live in exactly one place. This is the phase that **eliminates schema-drift risk** and unlocks Tiers 2 + 3 of the separation plan.

**Inputs.** Phase 2 closed (so the package ships with `RepairOrder`, not `Ticket`).

**Scope.**
1. Create `apps/excubia-server/contracts/` directory:
   - `package.json` with `name: "@excubia/shared-types"`, `version: "0.1.0"`, `main: "./dist/index.js"`, `types: "./dist/index.d.ts"`.
   - `src/domain.ts` — types generated from or aligned to Prisma: `Machine`, `RepairOrder`, `Technician`, `Event`, `EscalationRule`, `EscalationLevel`, `PlannedStop`, `KnowledgeBase`, `JetsonHeartbeat`, `ReinforcementRequest`, `DowntimeAlert`.
   - `src/enums.ts` — every enum from Prisma (`Role`, `MachineStatus`, `LearningMode`, `WakeMode`, `WakeMethod`, `SleepSource`, `RepairOrderStatus`, `RepairOrderPriority`, `FeedbackType`, `ReinforcementStatus`, `PlannedStopType`, `SensorType`).
   - `src/machine-config.ts` — explicit shape for `Machine.config.jetsonIp`, `sensors`, `cameras`.
   - `src/mqtt-topics.ts` — topic template constants: `RAW.MACHINE_SENSOR_PATTERN = "excubia/machines/{id}/{sensorType}"`, helper `topicForMachineSensor(machineId, sensorType)`, same for heartbeat.
   - `src/socket-events.ts` — event name constants and payload type definitions for `machine:update`, `event:new`, `repair-order:new`, `repair-order:update`, `escalation:triggered`, `wake:pending`, `wake:done`, `wake:pending:zone`, `wake:done:zone`, `join:zone`.
   - `src/sensor-payloads.ts` — explicit types for `CurrentReading`, `VibrationReading`, `TowerSignal`, `VisionResult`, `FusionPayload`, `JetsonHeartbeatPayload`.
   - `index.ts` (barrel).
2. Update `apps/excubia-server/package.json` to depend on `@excubia/shared-types` via a workspace/file path.
3. Update `apps/excubia-dashboard/package.json` and `apps/excubia-mobile/package.json` similarly.
4. Sweep `dashboard/src/App.tsx` and `mobile/App.tsx`: delete every inline `type Machine = …` etc., import from `@excubia/shared-types`. Sweep every `socket.on('ticket:new', …)` to `socket.on(SocketEvents.REPAIR_ORDER_NEW, …)`.
5. Create the Python mirror: `apps/excubia-edge/contracts/{__init__.py, mqtt_topics.py, sensor_payloads.py}`. The mirror is hand-maintained.
6. Add a CI job to `.github/workflows/ci.yml` that diffs the TS and Python contract files and fails if topic names or sensor payload fields diverge.
7. Update `docker-compose.yml`'s mqtt service docs (or a new `docs/contracts/mqtt.md`) referring to the package as the source of truth.

**Out of scope.** HTTP DTOs (those wait for Phase 4 because the controllers still accept `any`). Renaming `Ticket` (done in Phase 2). Generating types automatically from Prisma — manual is fine for v0.1.0; codegen can come in Phase 4.

**Expected result.**
- Backend, dashboard, mobile, and edge all reference a single source for: domain types, MQTT topics, Socket.IO events, sensor payloads, enum values.
- A topic rename in `mqtt-topics.ts` is a single-PR change that the TypeScript compiler enforces across both client apps. The Python mirror is checked by CI.
- The audit's "cross-app schema drift" hotspot becomes structurally impossible.

**Risk.** ★★
- Purely additive at runtime. The risk is build-time: a missed type rename can cause TS compile errors in client apps. Caught by CI.
- The Python mirror is manual; if a contributor adds an MQTT topic in TS but not in Python, sensors break silently. Mitigation: the CI contract-drift check.
- Workspace tooling (npm workspaces or just file references) must be set up — a one-time learning curve.

**Rollback strategy.**
- The package is additive. To roll back, revert the per-app PR that imports from it. The inline `type` declarations come back from git history.
- Workspace config (`package.json` workspaces) can be reverted; apps continue to build because they used to compile without the package.
- Python mirror: same — revert the import statements; the topic strings still exist as literals in app.py during transition (recommended: keep literals next to imports for one release).

**Done-when checklist.**
- [ ] `apps/excubia-server/contracts/package.json` published locally (workspace) or to a private registry.
- [ ] `grep -E "type (Machine|RepairOrder|Technician|Event)" apps/excubia-dashboard apps/excubia-mobile` returns no inline declarations.
- [ ] Contract-drift CI job exists and is required for merge.
- [ ] No regression in any of the 4 existing CI jobs.

**Effort.** ~1 week for one engineer.

---

### Phase 4 — Backend De-Monolith

**Objective.** Split the two giant services (`escalation`, `mqtt-gateway`), extract distinct domains out of their host modules, and add DTOs + `class-validator` to every controller. The backend becomes ready for extraction as `excubia-backend-api`.

**Inputs.** Phase 3 closed (so DTOs can be typed against `@excubia/shared-types`).

**Scope.**
1. Add `class-validator` and `class-transformer` deps. Add `app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))` in `main.ts`.
2. Generate DTOs from `@excubia/shared-types/http-dto.ts` (which is created in this phase). Apply to every controller: `auth`, `users`, `machines`, `repair-orders`, `events`, `escalation`, `analytics`, `knowledge`, `upload`. Remove every `@Body() data: any`.
3. Split `escalation.service.ts` (audit C4) into: `escalation-rules.service.ts`, `escalation-engine.service.ts`, `escalation-orchestrator.service.ts` (cron triggers). Move `ReinforcementRequest`, `DowntimeAlert`, `PlannedStop` to their own modules per [domain-map.md](./domain-map.md) (D7, D8, D9). Each new module has its own controller, service, and DTOs.
4. Extract the 130-LOC auto-repair-order logic out of `mqtt-gateway.service.ts` (audit C5) into a `RepairOrderFactoryService` inside `repair-orders/`. The MQTT gateway becomes thin: parse → call factory.
5. Invert the cross-domain side effect in `repair-orders.service.ts:83-114` (D11 dependency): `RepairOrdersService` calls `KnowledgeBaseService.recordResolution(repairOrder)`; the KB module owns its write.
6. Move `machines.service.ts` sleep/wake logic into the `wake/` module (D10 unification). `MachinesService` retains CRUD + heartbeat only.
7. Add a central `schedulers/` registry: every `@Cron()` decorator is owned by a service inside this module, importable to see all scheduled jobs in one file.
8. Replace `console.log` and `as any` patterns in `analytics.service.ts` with Logger + typed repository methods (push aggregations into SQL where possible).
9. Generate `openapi.json` via `@nestjs/swagger` (Phase 8 fully consumes it; Phase 4 just produces it).

**Out of scope.** Replacing the in-memory `ticketLock` with Redis (Phase 7). Multi-Jetson broker topology (Phase 7). Frontend changes (Phase 5).

**Expected result.**
- No NestJS service exceeds ~300 LOC (rule §6.2).
- No controller endpoint accepts `any`.
- Every domain from [domain-map.md](./domain-map.md) D1–D18 maps to exactly one module; cross-module side effects are explicit method calls.
- The backend can be lifted as `excubia-backend-api` with no inherited audit C-findings.

**Risk.** ★★
- Behavior is preserved but the surface of the change is large. Untested edge cases (e.g. the dedup `ticketLock` interaction with the new factory) can regress.
- Mitigation: each service split is a separate PR; each PR keeps the system green; integration tests added before splitting.

**Rollback strategy.**
- Per-PR revert. Each split is independent; reverting one does not affect the others.
- DB schema changes are limited to renaming `tickets` references that survived Phase 2 (should be none). No new tables required by this phase — moving code, not data.
- DTO addition is the riskiest single change; if a deployed client sends a payload that joi/class-validator now rejects, ship a permissive transition release first (`forbidUnknownValues: false`), tighten later.

**Done-when checklist.**
- [ ] No service file > 300 LOC.
- [ ] No controller has `@Body() data: any`.
- [ ] D7, D8, D9 each have their own NestJS module.
- [ ] `repair-orders.service.ts` no longer writes to `knowledge_base` directly.
- [ ] `mqtt-gateway.service.ts` < 150 LOC.
- [ ] `schedulers/index.ts` lists every `@Cron()` job.
- [ ] `npm run start:dev` produces `openapi.json` (or a `/api-docs` route).

**Effort.** ~3 weeks for one engineer, ~2 weeks for two.

---

### Phase 5 — Frontend & Mobile De-Monolith

> **Both portions executed 2026-05-20 (ahead of Phase 3) as out-of-order Structural Cleanups.** Dashboard recap is in §3.5a below; mobile in §3.5b. **Update 2026-07-20:** dashboard React Router integration landed — routes cover all 13 sidebar pages plus `/machines/:machineId`; `useState('dashboard')` routing removed. Other canonical Phase 5 work (React Query, secure-storage migration, D13 decision, shared-types adoption) remains pending.

**Objective.** Break up `apps/excubia-dashboard/src/App.tsx` (5053 LOC) and `apps/excubia-mobile/App.tsx` (1316 LOC) into the folder structure mandated by rule §5.2. Make the two client apps ready for extraction as `excubia-frontend-web` and `excubia-mobile-app`.

**Inputs.** Phase 3 closed (so extracted pages and services can import from `@excubia/shared-types`). Phase 1 closed (so secure-storage strategy is settled).

**Scope (dashboard).**
1. Create `src/{components, hooks, services, utils, types, constants, pages}/`.
2. Extract the 10 inline UI primitives (Badge, Card, StatCard, Input, Select, MultiSelect, Btn, Modal, EmptyState, SectionHeader) → `src/components/ui/<Name>.tsx`.
3. Extract the 26 inline page components → `src/pages/<PageName>.tsx`.
4. Replace `useState<'home'|…>` routing with React Router. Define routes declaratively.
5. Extract the inline `api.*()` HTTP helper → `src/services/apiClient.ts`. Replace 39 inline `api.get/post/put/del` calls with per-domain service methods (`src/services/machines.service.ts`, `src/services/repair-orders.service.ts`, etc.).
6. Introduce React Query (TanStack Query) for server state. Delete `useState`-based caches.
7. Extract Socket.IO setup → `src/services/socket.ts` + `useSocket()` hook + `SocketProvider`.
8. Extract auth → `useAuth()` hook + `AuthProvider`. Token storage uses the Phase 1 decision.
9. Extract PDF/XLSX generation (~200 LOC) → `src/services/exports/{pdf.ts, xlsx.ts}`.
10. Decide on the D13 direct-Jetson channel: either route through the backend, or document the network-topology requirement in `docs/adr/0002-jetson-direct-fetch.md`.

**Scope (mobile).**
1. Create `src/{screens, components, hooks, services, types, constants, navigation}/`.
2. Replace `useState<'login'|…>` routing with React Navigation. 5 screens become 5 files.
3. Extract the 4 inline sibling components (`CameraScreen`, `KnowledgeGuide`, `PreviousInterventions`, `VoiceRecorder`) → `src/components/<Name>.tsx`.
4. Fix `VoiceRecorder` (audit MO-6): replace web `navigator.mediaDevices.getUserMedia` with `expo-av` recording.
5. Extract HTTP helper → `src/services/apiClient.ts` + per-domain services.
6. Introduce React Query for server state.
7. Extract Socket.IO setup → `src/services/socket.ts` + `useSocket()` hook.
8. Settle the D13 direct-Jetson decision the same way as dashboard.

**Out of scope.** Visual redesigns. Adding features. Replacing inline styles with Tailwind (separate, optional pass after this phase).

**Expected result.**
- `App.tsx` in each client is < 80 LOC: providers + router + layout.
- Every page/screen is a separate, lazy-loadable file.
- Server state is managed by React Query (server cache invalidated automatically).
- Both apps can be lifted as standalone repos.

**Risk.** ★★
- Visual regression risk: 5053 LOC of inline styles being moved is a high surface area. Mitigation: each page extraction is a separate PR; visual diff snapshot tests are added before extraction.
- React Router migration: a missed route renders blank. Mitigation: keep the old `useState` routing alive behind a feature flag for one release.
- React Query migration: cache-invalidation semantics differ from `useState`. Mitigation: migrate page by page; keep `useState` for any page not yet ported.

**Rollback strategy.**
- Per-page-extraction PR is independently revertible.
- Router migration: feature flag `USE_REACT_ROUTER=false` falls back to the original `useState` routing for one release.
- React Query migration: per-query revert; the old `useState + useEffect(fetch)` pattern can sit alongside.
- D13 decision: if "route via backend" is chosen and it underperforms, revert to direct fetch by toggling an env var `CAMERA_DIRECT_FETCH=true`.

**Done-when checklist.**
- [ ] `wc -l apps/excubia-dashboard/src/App.tsx` < 80.
- [ ] `wc -l apps/excubia-mobile/App.tsx` < 80.
- [ ] `apps/excubia-dashboard/src/pages/` contains every former inline page.
- [ ] `apps/excubia-dashboard/src/services/` contains every former inline API call wrapped as a method.
- [ ] React Router is the dashboard's routing source.
- [ ] React Navigation is the mobile's routing source.
- [ ] `VoiceRecorder` works on a native device.
- [ ] ADR-0002 (Jetson direct-fetch decision) merged.

**Effort.** ~4–6 weeks for one engineer, ~3 weeks for two (dashboard + mobile in parallel by separate people).

---

### Phase 5a — Dashboard Structural Cleanup (executed 2026-05-20, ahead of Phase 3)

> Out-of-order execution. Pre-conditions normally required by Phase 5 (shared-types from Phase 3, security floor from Phase 1) were **not** in place. The cleanup was scoped to strictly **structural** changes (file moves + extractions) with **zero behavior change**, leaving Phase 3 (shared types) and Phase 1 (token storage) to land later without conflict.

**Delivered.**
- `apps/excubia-dashboard/src/App.tsx` reduced from **5053 → 457 lines** (-91 %). The file is now a true shell: auth state, page state, screensaver, notifications, data loaders, sidebar, top bar, route selector.
- 38 new source files under `apps/excubia-dashboard/src/`:
  - `types/domain.ts` (1 file, 53 LOC) — 8 domain types extracted from inline declarations.
  - `constants/colors.ts` (24 LOC) — palette `C`, `statusColor`, `priorityColor`, `ticketStatusColor`, `sensorIcon`.
  - `services/apiClient.ts` (28 LOC) — the inline `api` HTTP helper.
  - `services/socket.ts` (7 LOC) — module-level `socket = io(API)` singleton.
  - `utils/sleepState.ts` (10 LOC) — `SleepState` type + `getSleepState()` helper.
  - `contexts/PasswordConfirmContext.tsx` (121 LOC) — context + provider + hook + internal modal.
  - `components/ui/` — 10 primitives (`Badge`, `Btn`, `Card`, `EmptyState`, `Input`, `Modal`, `MultiSelect`, `SectionHeader`, `Select`, `StatCard`).
  - `components/` — 5 reusable components (`SleepBanner`, `SleepDetailBanner`, `CameraGrid`, `TicketDetailModal`, `KnowledgeDetailView`).
  - `pages/` — 14 page components (`DashboardPage`, `MachinesViewPage`, `TicketsViewPage`, `EventsViewPage`, `TimelinePage`, `MyActivityPage`, `AdminMachinesPage`, `AdminUsersPage`, `AdminEscalationPage`, `AdminStopsPage`, `AnalyticsPage`, `AdminKnowledgePage`, `SystemHealthPage`, `MachineDetailPage`).
- `main.tsx` updated to import `PasswordConfirmProvider` directly from the new context (removing the back-compat re-export through `App.tsx`).

**Engineering-rule conformance.**
- §2.1 file naming: components in `PascalCase.tsx`, utilities/services/types in `camelCase.ts`. ✅
- §2.4 folder structure: grouped by domain feature where applicable (pages are domain-named), UI primitives in `components/ui/`. ✅
- §5.2 separation of concerns: API calls in `services/`, types in `types/`, constants in `constants/`, utilities in `utils/`. ✅
- §5.3 App.tsx is a shell: yes (457 LOC, no domain logic). ✅

**Explicitly NOT done (deferred to canonical phases).**
- Domain types still use `Ticket` instead of `RepairOrder` (audit C3). Deferred to Phase 2; renaming now would force a second rename when shared types land in Phase 3.
- Types are local to the dashboard (`src/types/domain.ts`), not shared. Deferred to Phase 3 (`@excubia/shared-types`); the local file becomes a re-export at that point.
- `useState`-based routing kept. React Router migration is part of canonical Phase 5; introducing it now would change URL shape and browser-history behavior (behavior change).
- `useState`-based server cache kept. React Query migration is canonical Phase 5; behavior change.
- JWT still in `localStorage` (audit FE-6). Deferred to Phase 1 (security floor + token storage ADR).
- Inline `style={{…}}` objects untouched. No Tailwind / CSS Modules pass.
- Dashboard → Jetson direct fetch (D13 channel H) untouched. Canonical Phase 5 decision still pending (gate G2).
- Mobile (`apps/excubia-mobile/App.tsx`, 1316 LOC) untouched. Same shape of cleanup remains to be done for it.

**Verification performed.**
- Static lint-style sweep across every extracted file for missing imports of `C`, `statusColor`, `priorityColor`, `ticketStatusColor`, `sensorIcon`, `api`, `API`, recharts components, jsPDF, React hooks, and domain types. **5 missing imports were found and fixed** (`API` in `AdminKnowledgePage`, `statusColor`/`sensorIcon` in `SystemHealthPage`, `statusColor` in `AnalyticsPage`, `priorityColor` in `AdminEscalationPage` and `MachineDetailPage`, recharts symbols in `TicketDetailModal`).
- Duplication check: `type Machine`, `const C`, `const api`, `const socket` each appear in exactly 1 file.
- All page component prop signatures unchanged from the originals; render-tree composition unchanged.

**Known caveats.**
- IDE diagnostics show `Cannot find module 'react'` cascading to implicit-any errors. These are the standing `node_modules`-not-installed cascade present before this work. `npm install` resolves them.
- The contract-readiness for Phase 3 has improved (each domain type now lives in one place per app) but the cross-app contract drift risk (RS-1) remains until Phase 3 ships the shared package.

**Effort.** Single execution turn. Mechanical content moves performed via `sed`-extracted ranges with imports prepended per file, ensuring byte-exact preservation of every page body.

---

### Phase 4-light — Backend Structural Cleanup (executed 2026-06-09, ahead of Phase 4 proper)

> Out-of-order extraction limited to "extract internal helpers from god services without changing public APIs, routes, schema, sockets, or business logic." This is **not** Phase 4 proper (which adds DTOs + class-validator + inverts cross-domain side effects); it is the behavior-preserving prelude to it.

**Delivered.**

| Target service | Before LOC | After LOC | Δ | Helpers extracted |
| --- | :-: | :-: | :-: | --- |
| `tickets/tickets.service.ts` | 208 | **124** | -40 % | `KnowledgeBaseRecorder`, `TicketFeedbackStatsService` |
| `machines/machines.service.ts` | 280 | **149** | -47 % | `MachineHeartbeatService`, `MachineLearningService`, `MachineSleepWakeService` |
| `escalation/escalation.service.ts` | 467 | **345** | -26 % | `ReinforcementService`, `DowntimeAlertsService`, `PlannedStopsService`, `EscalationCronService` |
| `mqtt-gateway/mqtt-gateway.service.ts` | 465 | **393** | -15 % | `TicketDedupRegistry`, `SensorSnapshotBuilder`, `KnowledgeBaseHintProvider`, `JetsonHeartbeatService` |
| **Totals** | **1420** | **1011** | **-29 %** | **13 new helper classes** |

13 new files under existing module folders (no module boundary moved); 4 module.ts files updated to register the new providers. Every original public method preserved with identical signature — controllers, MqttGatewayService, and tests need zero changes.

**Engineering-rule compliance.**
- §2.1 file naming: ✅ all extracted helpers use `kebab-case.{service,helper}.ts`.
- §2.4 group by domain feature: ✅ extracted helpers live next to the service they were carved from.
- §4 single-responsibility per service: ✅ each new helper has one clear job (ReinforcementService = requests; DowntimeAlertsService = downtime; PlannedStopsService = calendar; EscalationCronService = the @Cron; TicketDedupRegistry = the in-RAM lock; SensorSnapshotBuilder = the snapshot composition; KnowledgeBaseHintProvider = the KB read+increment; JetsonHeartbeatService = the upsert).
- §6.2 service size (target ≤ ~300 LOC): ✅ all four target services now under or close to the soft limit; `escalation.service.ts` at 345 is the largest remaining and was 467.
- §6.3 module boundaries: ✅ no new cross-module imports introduced.
- §9.1 refactoring must preserve behavior: ✅ every extracted method body byte-for-byte identical to the original.

**Verification performed.**
1. **Public-API method enumeration.** Every public method on TicketsService, MachinesService, EscalationService, MqttGatewayService that existed before this phase still exists with the same name and signature. Confirmed by grep against each service file.
2. **Route paths unchanged.** `@Controller('tickets')`, `@Controller('machines')`, `@Controller('escalation')` — all confirmed.
3. **Socket.IO emit names unchanged.** 7 emit sites in `events.gateway.ts` byte-identical: `machine:update`, `event:new`, `ticket:new`, `ticket:update`, `escalation:triggered`, `wake:pending`, `wake:done` (+ zone variants).
4. **MQTT subscription pattern unchanged.** `excubia/#` still the only subscribe call.
5. **Prisma schema untouched.** 15 models, 12 enums — same as before.
6. **Phase 1 security floor still intact.** `bcrypt.compare` in `auth.service.ts:27`, `bcrypt.hash` in users + auth, `disallow('excubia-secret-key-2026')` in env validation — confirmed.
7. **`@Body() data: any` count unchanged** (audit BE-6 still open; deferred to Phase 4 proper).

**Risks resolved (vs the Phase 4 backend-cleanup risk catalogue).**
- BE-4 (escalation god service): downgraded from 🟠 to 🟡 — still a 345-LOC façade but the 4 distinct sub-domains now have their own files.
- BE-5 (mqtt-gateway business logic): downgraded from 🟠 to 🟡 — the inline KB/snapshot/dedup/heartbeat helpers are extracted; the `createAutoTicket` orchestration body is now ~30 LOC of delegation. The full **policy** extraction (a `RepairOrderFactoryService` with its own home) is Phase 4 proper.
- BE-7 (in-memory `ticketLock`): unchanged operationally, but now lives in `TicketDedupRegistry` — a single 35-LOC file is the only thing that needs to change when Phase 7 swaps to Redis.

**Deferred work (explicitly out of scope, deferred to Phase 4 proper / later).**
- Ticket → RepairOrder rename (audit C3 / Phase 2).
- DTO files + `class-validator` + `ValidationPipe` (audit BE-6 / Phase 4 proper).
- Invert the `tickets.service` → `knowledgeBase` cross-domain side effect (audit BE-8 / Phase 4 proper). The KB write is now in `KnowledgeBaseRecorder` but **TicketsService still calls it** — Phase 4 will flip to "TicketsService emits → KB subscribes."
- Move D7/D8/D9 (Reinforcement/Downtime/PlannedStops) into their own NestJS modules with their own controllers — kept in `escalation/` for this phase to avoid changing controller import paths.
- Redis-backed `TicketDedupRegistry` (audit BE-7 / Phase 7).
- Push analytics aggregation to SQL (Phase 4 hygiene).
- Populate empty `NotificationsService` (audit BE-9 / Phase 5).
- AppModule reordering, OpenAPI export — Phase 8.

**Extraction-readiness impact.**

The backend "extraction readiness score" composite rubric:

| Dimension | Pre-cleanup | Post-cleanup | Δ |
| --- | :-: | :-: | :-: |
| Build-time isolation | 100 | 100 | 0 |
| Folder structure / §2.4 | 85 | 90 | +5 |
| Service shell-ness / §6.2 | 40 | **70** | +30 |
| Shared-contract readiness | 0 | 0 | 0 (Phase 3) |
| Security floor | 95 | 95 | 0 |
| Production readiness | 25 | 25 | 0 (Phase 8) |
| Operational readiness | 60 | 60 | 0 |
| **Composite** | **55** | **62** | **+7** |

The +30 jump on §6.2 (driven by the 4 service splits) flows through to a +7 composite. Verdict band moves from **C — Not ready** to **borderline B — Extractable with significant debt**, but **still C** because the contract dimension (BE-3 + BE-6) remains at 0 and BE-3 is the single hard blocker.

**Caveats.**
- IDE diagnostics still show the standing `node_modules`-not-installed + Prisma-client-not-generated cascade. Same root cause as every server edit since Phase 0. `npm install && npx prisma generate` clears them.
- Phase 4 proper (DTOs, KB-write inversion, full `RepairOrderFactoryService` extraction) is the next move toward extraction readiness — this phase made it ~3 days of work instead of ~2 weeks.

---

### Phase 5b-ext — Mobile Hook & Service Layer (executed 2026-06-09, ahead of Phase 3)

> Follow-up to Phase 5b. Implements the audit-approved §5 plan from the 2026-06-09 mobile audit ("Mobile App — Decomposition & Extraction Audit"). Strictly additive: zero behavior change, zero new runtime dependencies, no React Query / React Navigation / expo-secure-store / architecture redesign — those remain canonical Phase 5 / Phase 1 work.

**Delivered.**
- `apps/excubia-mobile/App.tsx` reduced from **331 → 111 lines** (-66 %). The file is now a true Phase 5–canonical shell: 11 imports, a single `useState<ScreenName>`, three hook calls (`useAuth`, `useTickets`, `useSocketEvents`, plus `useZoneSubscription` as a side-effect hook), three small orchestration helpers (`handleLogin`, `handleLogout`, `handleSubmitReport`), and the 5-branch screen-dispatch switch.
- 10 new source files under `apps/excubia-mobile/src/`:
  - `types/reportForm.types.ts` (25 LOC) — `FeedbackType` union + `ReportFormState` (the **single source** that ends the 3-way duplication from Phase 5b) + `INITIAL_REPORT_FORM` const.
  - `constants/reportActions.constants.ts` (3 LOC) — `REPORT_ACTIONS` tuple + derived `ReportAction` type.
  - `utils/base64FromUri.ts` (23 LOC) — shared `FileReader.readAsDataURL` helper (was duplicated 2× inline in `submitReport`).
  - `services/machinesService.ts` (30 LOC) — `wakeMachine`, `extendMachineSleep`; replaces 2 inline `fetch` sites from App.tsx.
  - `services/ticketsService.ts` (47 LOC) — `fetchTickets`, `fetchTicket`, `assignAndStartTicket`, `resolveTicket`; replaces 1 inline `fetch` site + the `api.put` chain in `takeCharge`.
  - `services/uploadService.ts` (45 LOC) — `uploadPhoto`, `uploadAudio`; consumes `base64FromUri`; replaces 2 inline `fetch` sites + 2 inline base64 conversions from `submitReport`.
  - `hooks/useAuth.ts` (52 LOC) — owns token, user, login form, login error. `login()` returns the freshly-issued token so callers can use it without waiting for the React state commit (preserves the original `loadTickets(data.token)` race-free pattern).
  - `hooks/useTickets.ts` (122 LOC) — owns the tickets cache, selected ticket, report-form draft, and the 5 ticket handlers (`loadTickets`, `takeCharge`, `submitReport`, `pickImage`, `requestReinforcement`). Derived selectors (`myTickets`, `openCount`, `inProgressCount`) wrapped in `useMemo`. `submitReport` takes an `onDone` callback so navigation decisions stay in App.tsx.
  - `hooks/useSocketEvents.ts` (75 LOC) — owns every `socket.on(...)` listener. The `[selectedTicket]` dependency preserved byte-identical; the in-Alert wake/extend actions now call `machinesService` directly.
  - `hooks/useZoneSubscription.ts` (23 LOC) — owns the `join:zone` emission. Preserves the "first zone only" behavior verbatim.
- Two screens updated:
  - `screens/ReportFormScreen.tsx` — drops its inline `type ReportFormState` declaration; drops the inline `['Réglage', …]` actions array; imports both from `types/reportForm.types` and `constants/reportActions.constants`.
  - `screens/TicketDetailScreen.tsx` — drops its inline `type ReportFormState` declaration; imports from `types/reportForm.types`.

**Engineering-rule conformance.**
- §2.1 file naming: ✅ services use `camelCase`, hooks use `useCamelCase`, constants use `camelCase.constants.ts`, types use `camelCase.types.ts`.
- §2.4 folder structure: ✅ `src/hooks/` (the missing folder from the audit) now exists.
- §3.2 magic strings: ✅ the `REPORT_ACTIONS` constant ends the inline string-array literal.
- §4 function rules: ✅ each service function has a single responsibility; each hook owns one concern.
- §5.2 separation of concerns: ✅ API calls in `services/`, reusable stateful logic in `hooks/`, pure helpers in `utils/`, types in `types/`, constants in `constants/`.
- §5.3 App.tsx is a shell: ✅ (111 LOC, no inline `fetch`, no inline `useEffect`, no handler bodies beyond 3 orchestration helpers).
- §6 (backend rules): N/A.

**Risks encountered.**
- **R4 (from audit) — `useAuth` setter timing.** Resolved by having `login()` return `{ ok, token, user }` so App.tsx can call `tickets.loadTickets(result.token)` against the fresh token. No race window introduced.
- **R3 — base64 FileReader extraction.** Body of the helper byte-identical to the inline version. Same expo polyfill chain applies.
- **R2 — `useSocketEvents` re-subscription on dep change.** `[selectedTicket]` dep array preserved exactly; the in-Alert wake/extend handlers were inlined as `.then(...)` chains to keep the original "Alert immediately on success, refresh on failure" timing.
- **R1 — `useTickets` over-packing.** Hook holds 3 `useState` calls + 5 handlers + 3 `useMemo` selectors + 1 `reset`. Each member has a clear single owner. No reducer, no context.

**Verification performed.**
1. **No inline `fetch(...)` in App.tsx.** Confirmed (`grep -c "fetch(" App.tsx` = 0).
2. **No removed symbols leak back into App.tsx.** Confirmed across `wakeMachine`, `wakeExtend`, `loadTickets`, `takeCharge`, `submitReport`, `pickImage`, `requestReinforcement`, `socket.on`, `socket.emit`, the `'Réglage'` literal, the `type ReportFormState` declaration, and `INITIAL_REPORT_FORM`.
3. **Duplication check.** Every canonical symbol (`ReportFormState`, `INITIAL_REPORT_FORM`, `REPORT_ACTIONS`, `wakeMachine`, `extendMachineSleep`, `fetchTickets`, `fetchTicket`, `assignAndStartTicket`, `resolveTicket`, `uploadPhoto`, `uploadAudio`, `base64FromUri`, `useAuth`, `useTickets`, `useSocketEvents`, `useZoneSubscription`) exists in exactly **1** source file.
4. **Type-import audit.** `ReportFormState` is `export`ed from 1 file and `import`ed by 4 (the 2 screens, `useTickets`, `ticketsService`).
5. **API contract preservation.** Every `fetch(...)` URL, HTTP method, header set, and JSON body shape is byte-identical to the pre-cleanup App.tsx. The exception is that `useTickets.submitReport` now takes an `onDone()` callback (App.tsx passes `() => setScreen('tickets')`) — the user-observable effect is identical.
6. **State ownership.** Token, user, tickets cache, selected ticket, report form — all still owned by React state in hooks (no AsyncStorage, no expo-secure-store, no React Query, no Zustand). Cold-start logout behavior preserved (audit MO-4 / C9 unchanged).

**Deferred work (unchanged from Phase 5b's deferral list).**
- `Ticket` → `RepairOrder` rename (audit C3) — Phase 2.
- Types → `@excubia/shared-types` (audit MO-3) — Phase 3.
- JWT in `useState` → `expo-secure-store` (audit MO-4 / C9) — Phase 1. The `useAuth` hook is now the **single 5-line site** that needs to change for this swap, instead of the previous scattered state.
- React Navigation migration — canonical Phase 5.
- React Query / state-management library — canonical Phase 5.
- `VoiceRecorder` web-API bug (audit MO-6) — independent.
- Direct Jetson HTTP from `CameraScreen` (audit MO-5 / D13 channel I) — gate G2.

**Known caveats.**
- IDE diagnostics still show the standing `Cannot find module 'react' / 'react-native'` → `--jsx not set` → implicit-any cascade. Same `node_modules`-not-installed root cause as Phase 5b. `npm install` resolves.

**Effort.** Single execution turn. 10 files added in dependency order (types → constants → utils → services → hooks), 2 screen-file edits, 1 App.tsx rewrite. The largest hook (`useTickets`) is 122 LOC; the smallest (`useZoneSubscription`) is 23 LOC.

**Updated extraction readiness score: 57 → 72 / 100** (matches the audit's projection for "Steps 1–10 (full §5 plan)").

| Dimension | Pre-5b-ext | Post-5b-ext | Δ |
| --- | :-: | :-: | :-: |
| Build-time isolation | 100 | 100 | 0 |
| Folder structure / §5.2 | 85 | **100** | +15 |
| App.tsx shell-ness / §5.3 | 70 | **95** | +25 |
| Shared-contract readiness (MO-3) | 0 | 0 | 0 (Phase 3) |
| Security floor (MO-4 / C9) | 30 | 30 | 0 (Phase 1) |
| Production readiness | 35 | 35 | 0 (gate G2 + MO-6) |
| **Composite** | **57** | **72** | **+15** |

The next +9 points come from Phase 1, the next +24 from Phase 3, and the final +4 from MO-6 + EAS setup. The mechanical decomposition work for mobile is now complete; further gains require the gating phases.

---

### Phase 5b — Mobile Structural Cleanup (executed 2026-05-20, ahead of Phase 3)

> Out-of-order execution mirroring §3.5a (Dashboard). Same constraints: strictly **structural** changes, **zero behavior change**, no shared-types dependency, no security migration. Phase 1 and Phase 3 remain free to land independently afterwards.

**Delivered.**
- `apps/excubia-mobile/App.tsx` reduced from **1316 → 331 lines** (-75 %). The file is now a true shell: state, `useEffect` socket listeners, `useEffect` zone-join, handler functions (`handleLogin`, `loadTickets`, `takeCharge`, `submitReport`, `pickImage`, `requestReinforcement`, `handleLogout`, `wakeMachine`, `wakeExtend`), derived selectors (`myTickets`, `openCount`, `inProgressCount`), and the screen-dispatch switch (5 branches).
- 16 new source files under `apps/excubia-mobile/src/`:
  - `types/domain.ts` (17 LOC) — `User`, `Machine`, `Ticket`.
  - `constants/colors.ts` (9 LOC) — palette `C`, `priorityColor`, `statusColor`.
  - `services/apiClient.ts` (16 LOC) — the inline `api` HTTP helper (signature preserved exactly, including token-as-arg pattern).
  - `services/socket.ts` (4 LOC) — module-level `socket = io(API, { transports: ['websocket'], reconnection: true, reconnectionDelay: 5000 })`.
  - `utils/sleepState.ts` (20 LOC) — `SleepState` type + `getSleepState()` + `fmtSleepRemaining()`.
  - `navigation/screens.ts` (11 LOC) — `ScreenName` union type; the `useState`-based selector keeps owning routing.
  - `styles.ts` (26 LOC) — the shared `StyleSheet` used by all screens and the AudioPlayer.
  - `components/` — 4 reusable components: `KnowledgeGuide`, `PreviousInterventions`, `VoiceRecorder` (the audit MO-6 web-API bug is **deliberately preserved**), `AudioPlayer`.
  - `screens/` — 5 screens: `LoginScreen`, `TicketsListScreen`, `TicketDetailScreen`, `ReportFormScreen`, `CameraScreen`. The first four were inline JSX inside `App()` and were extracted by promoting App state into explicit props.

**Engineering-rule conformance.**
- §2.1 file naming: components/screens `PascalCase.tsx`, utilities/services/types/constants `camelCase.ts`. ✅
- §2.4 folder structure: grouped by domain feature; navigation/services/types/utils/constants each isolated. Folder depth ≤ 2. ✅
- §5.2 separation of concerns: API calls in `services/`, types in `types/`, constants in `constants/`, utilities in `utils/`, shared style in `styles.ts`. ✅
- §5.3 App.tsx is a shell: yes (331 LOC, no inline JSX outside the 5 screen-render branches, no module-level UI declarations). ✅

**Explicitly NOT done (deferred to canonical phases or other roadmap items).**
- Domain types still use `Ticket` instead of `RepairOrder` (audit C3). Deferred to Phase 2.
- Types are local to mobile (`src/types/domain.ts`). Deferred to Phase 3 (`@excubia/shared-types`).
- JWT still in `useState` — lost on cold start (audit MO-4 / C9). **Deferred to Phase 1**: replacing with `expo-secure-store` is a storage-strategy change, explicitly out of scope.
- `useState`-based screen routing kept. The `src/navigation/screens.ts` file holds the `ScreenName` union as a single source of truth for the future React Navigation migration, but no library was introduced — React Navigation **changes behavior** (URL handling, hardware back button, transitions), which is forbidden by this phase's constraints.
- `VoiceRecorder` web-API bug (audit MO-6 — uses `navigator.mediaDevices.getUserMedia` + `MediaRecorder` which fail on native iOS/Android) **deliberately preserved**. Fixing it is a behavior change.
- Direct fetch to `http://<jetsonIp>:8080/api/cameras` from `CameraScreen` left intact (D13 channel I). Decision deferred to gate G2.
- The 4 inline screens were promoted to module-level functions that take props — they receive `setState` setters (`setLoginForm`, `setScreen`, `setSelectedTicket`, `setReportForm`) by reference. State still lives in `App`. No state-management library introduced.

**Verification performed.**
- Static lint-style sweep for missing imports across every extracted file (covering `C`, `statusColor`, `priorityColor`, `s` from styles, `API`, React hooks, React Native components from `react-native`, type imports). Two flagged items were investigated and confirmed false positives: `AudioPlayer.tsx`'s `s.` matches its local `const { sound: s } = ...` variable; `colors.ts`'s `C`/`statusColor`/`priorityColor` are its own definitions.
- Duplication check: `type Machine`, `type User`, `type Ticket`, `const C`, `const api`, `const socket`, `getSleepState` — each exists in exactly 1 file.
- All page-extraction signatures preserve the original prop flow. The handlers (`handleLogin`, `handleLogout`) are passed as `onLogin` / `onLogout` to the relevant screens to give the prop a screen-side name that matches React conventions, without changing their behavior.
- The two `useEffect` blocks in App.tsx (socket listeners + zone-join) were preserved byte-identical with their original dependency arrays.

**Known caveats (same class as Dashboard Cleanup §3.5a).**
- IDE diagnostics show `Cannot find module 'react' / 'react-native'` cascading to `--jsx is not set` and implicit-any errors. These are the `node_modules`-not-installed cascade present before this work. `npm install` (and Expo SDK 54's `expo/tsconfig.base` providing `"jsx": "react-native"`) resolves them.
- The `src/navigation/screens.ts` file is symbolic — it declares the screen-name type but does **not** introduce any navigation runtime. The actual screen dispatch is still a `useState` switch in `App.tsx`.

**Effort.** Single execution turn, same `sed`-extracted-body + heredoc-prepended-imports pattern as the dashboard work.

---

### Phase 6 — Python Services Cleanup

**Objective.** Make `apps/excubia-edge/` ready for extraction as `excubia-python-services`: reproducible install, proper package layout, deduplicated worker, locked shared state, type-hinted.

**Inputs.** Phase 3 closed (so the Python mirror of MQTT topics exists). Phase 1 closed (so production CORS values are set).

**Scope.**
1. Add `pyproject.toml` (or `requirements.txt`) with pinned versions of `fastapi`, `paho-mqtt`, `opencv-python` (or `opencv-python-headless`), `psutil`, `requests`. **This is the most critical step** — today nothing tracks Python deps.
2. Reorganize the package: `apps/excubia-edge/excubia_edge/{routes, services, sensors, mqtt, ocr, ui}/` with `__init__.py` everywhere. Remove the `sys.path.insert("/home/hamdi/…")` import hack (audit PY-3).
3. Delete one of the two duplicated `ocr_worker()` blocks (audit PY-2). **Diff both first** — they might have diverged. Add a unit test that exercises the surviving worker against a synthetic frame.
4. Move `dashboard/config.html` to `excubia_edge/ui/config.html` (or rebuild it as a tiny Vite SPA if budget allows). Audit BV-7 / PY-4.
5. Wrap shared mutable state (`_ocr_running`, `_heartbeat_running`, `_ocr_thread`) in `threading.Lock`. Audit PY-6.
6. Add type hints to every public function. Stand up `mypy` in CI.
7. Replace `requests.get("http://…")` calls to the backend with a tiny `BackendClient` class that reads URLs from `config.py`. Document the edge → backend back-channel in `docs/adr/0003-edge-backend-backchannel.md`. Audit PY-7.
8. Add a Dockerfile that builds a runnable image; verify it starts on a Jetson via systemd unit `excubia-edge.service` (committed to the repo).
9. Remove the dead `/video_OLD_SIMULATED` route and the missing `display.html` reference.

**Out of scope.** Implementing the missing sensor publishers for current/vibration/tower (not committed to this repo today; lives elsewhere). Multi-Jetson broker topology (Phase 7).

**Expected result.**
- A fresh contributor can `cd apps/excubia-edge && pip install -r requirements.txt && uvicorn excubia_edge.routes:app` and the service starts.
- One canonical `ocr_worker()`; tested.
- `mypy` passes on every public function.
- No `print()`, no bare `except:`, no `sys.path.insert`, no `/home/hamdi/`.
- A Dockerfile and a systemd unit exist alongside the source.

**Risk.** ★★
- Sensor pipeline cannot be tested without hardware. Mitigation: synthetic unit tests for OCR; staging Jetson for integration.
- `threading.Lock` introduces serialization that could deadlock with the OCR loop if locks are nested. Mitigation: acquire only at toggle sites, never inside the loop body.
- Pinning Python deps may surface a different `opencv-python` ABI than the Jetson has installed. Mitigation: pin to the version currently on the Jetson; document the constraint.

**Rollback strategy.**
- Per-step revert: the dedup PR, the lock PR, the package reorg PR, and the `pyproject.toml` PR are independent.
- Keep the old `dashboard/` directory layout intact for one release; the new `excubia_edge/` package sits beside it. Cutover happens in a single PR after the new layout proves itself in staging.
- If `mypy` flags too many issues to fix in scope, downgrade it to "advisory" (don't fail CI) for one phase.

**Done-when checklist.**
- [ ] `pip install -r apps/excubia-edge/requirements.txt` produces a working environment.
- [ ] Only one `ocr_worker()` exists in the codebase.
- [ ] `mypy apps/excubia-edge/` is clean (or advisory with a tracked debt count).
- [ ] `apps/excubia-edge/excubia_edge/` is the only entry path; no `sys.path` hacks remain.
- [ ] Dockerfile builds; container starts; publishes a heartbeat in staging.
- [ ] ADR-0003 (edge → backend back-channel) merged.

**Effort.** ~2 weeks for one engineer.

---

### Phase 7 — Extraction Decision Gate + Tier 2/3 Split

**Objective.** Make the explicit "monorepo or multi-repo" decision, with all upstream blockers cleared. If "split": perform the mechanical extraction of `excubia-backend-api`, `excubia-frontend-web`, `excubia-mobile-app`, `excubia-python-services` (Tiers 2 + 3 from the separation plan). If "stay": record the decision and skip to Phase 8.

**Inputs.** Phases 1–6 all closed. Separation plan §5 blocker counts all at zero.

**Scope (decision).**
1. Hold a single decision meeting using [repository-separation-plan.md](./repository-separation-plan.md) §11 as the agenda. Answer the four open questions from [domain-map.md](./domain-map.md) §8 (Redis status, Grafana status, D13 channel decision finalized, missing sensors location).
2. Record the outcome in `docs/adr/0010-repository-separation.md`.

**Scope (if split).**
3. For each of the 4 code repos, in this order — `python-services` → `backend-api` → `frontend-web` → `mobile-app`:
   - Create the empty target repo with main branch.
   - `git filter-repo --subdirectory-filter apps/<name>` from a fresh clone of the monorepo to preserve history. Verify history is intact.
   - Move the per-app job from monorepo `.github/workflows/ci.yml` into the new repo as its own workflow.
   - Publish `@excubia/shared-types` to a private npm registry (or set up `npm pack` + git tag distribution).
   - Update the new repo's `package.json` / `pyproject.toml` to consume `@excubia/shared-types` from the registry.
   - Run all CI jobs end-to-end.
   - In the monorepo, replace `apps/<name>/` with a short `README.md` pointing to the new repo URL.
4. Set up cross-repo issue tracking conventions (label prefixes, link templates).
5. Update [docs/refactor-roadmap.md](./refactor-roadmap.md) (this document) Phase 7 status to closed and adjust Phase 8 to its multi-repo form.

**Scope (if stay).**
3. Record the decision as "deferred indefinitely" in ADR-0010 with rationale.
4. Continue to Phase 8 in the monorepo.

**Out of scope.** Building new functionality. Re-running prior phases. Splitting `excubia-docs` or `excubia-infrastructure` (those were Tier 1 in Phase 1; if not done then, doing them now is a 30-minute follow-up).

**Expected result (split path).**
- 6 standalone repositories — `excubia-docs`, `excubia-infrastructure`, `excubia-backend-api`, `excubia-frontend-web`, `excubia-mobile-app`, `excubia-python-services`.
- `@excubia/shared-types` published; all 3 code repos consume it as a registry dep.
- Git history preserved per repo.
- Original monorepo emptied except for redirect READMEs (optionally archived).

**Expected result (stay path).**
- The monorepo continues as-is. The full audit roadmap is still complete; the system is shippable, secure, and contract-clean. Separation is on standby.

**Risk.** ★★
- `git filter-repo` is destructive on the source clone if misapplied. Mitigation: always operate on a fresh clone, never on the canonical monorepo working copy.
- Private npm registry setup is an operational task; if it fails, the split must pause. Mitigation: dry-run the publish workflow in a staging registry before the first extraction.
- A consumer repo's CI may turn red at the moment it switches from workspace path to registry consumption (a missed peer dep). Mitigation: extract one repo at a time, verify CI, then proceed to the next.

**Rollback strategy.**
- Keep the monorepo intact for 30 days after the last extraction. If a problem surfaces, the monorepo is the authoritative copy; the standalone repos can be re-synced from it via `git push --force` after re-running `filter-repo` (or by archiving the standalones and reverting).
- After 30 days of green CI and successful PR flow in the standalone repos, archive the monorepo. Until that day, treat the standalone repos as mirrors.

**Done-when checklist (split).**
- [ ] All 6 target repos exist with green CI on main.
- [ ] `@excubia/shared-types` is consumable from each of the 3 code repos via the registry.
- [ ] Monorepo emptied to redirect READMEs only.
- [ ] ADR-0010 merged with the chosen outcome.

**Done-when checklist (stay).**
- [ ] ADR-0010 merged with the rationale for deferral.
- [ ] This roadmap's Phase 7 marked "deferred"; subsequent reviews scheduled.

**Effort.** Split path: ~1 week per code repo, in sequence. Stay path: ~1 day for the meeting + ADR.

---

### Phase 8 — Post-Refactor Operations & Scalability

**Objective.** Close the long-tail operational items that the audit and separation plan flagged but that are neither security blockers nor extraction blockers. This phase is **continuous** and can begin in parallel with Phase 7.

**Inputs.** Phases 1–6 closed. Phase 7 either decided.

**Scope.**
1. Multi-Jetson broker topology (audit C10): move beyond the single SSH tunnel. Either central broker with per-Jetson topics, or per-Jetson tunnels with config-driven URLs. Decision recorded in `docs/adr/0011-broker-topology.md`.
2. Replace the in-memory `ticketLock` in `mqtt-gateway.service.ts` with Redis-backed advisory locks. Activates the currently-dead Redis infrastructure (or removes it if multi-instance isn't planned).
3. Zone-scope every Socket.IO emission (not just wake events). Audit `events.gateway.ts:26-51`.
4. Cache hot-path KB lookups (audit `mqtt-gateway.service.ts:358-370`).
5. Publish OpenAPI spec from `@nestjs/swagger`. Generate a typed TypeScript client and use it from `excubia-frontend-web` and `excubia-mobile-app` to replace the hand-written service layer.
6. Author ADRs that didn't exist when needed (e.g. ADR-0001 retroactively if Phase 1 didn't produce it).
7. Author runbooks: deployment per app, rollback per app, DB backup/restore, MinIO backup/restore, "Jetson is offline" triage.
8. Decommission dead infrastructure: confirm Redis is in use (after step 2) or remove. Confirm Grafana is in use or remove. Remove `docker-compose.yml.save`. Audit IN-3.
9. Archive `docs/PROD_AUDIT_2026-05-12.md` and `docs/PROJECT_ANALYSIS_2026-05-12.md`.
10. Tighten edge CORS (audit IN-2) — though Phase 1 already moved to env, this is where the prod values are finalized.
11. Backfill unit and integration tests in the audit's lowest-coverage areas (analytics aggregation, escalation rule matching, repair-order factory).

**Out of scope.** New features. New domains.

**Expected result.**
- Multi-Jetson is supported (or explicitly deferred with a migration path documented).
- The backend can run as ≥2 instances without duplicate repair orders.
- Every operational concern from the audit's cross-cutting findings has either a fix or a deferred-with-rationale ADR.
- Documentation matches the codebase: no broken folder references, no stale audits.

**Risk.** ★
- Each step is small and independent. The largest risk is broker topology, which is deferred to its own ADR and isolated by the in-memory lock removal (which can ship first).

**Rollback strategy.**
- Per-step revert. Each item is independently scoped.
- Broker topology: keep the SSH tunnel approach as a fallback for one release.
- Redis lock: feature flag `USE_REDIS_LOCK=false` falls back to in-memory.
- OpenAPI client generation: clients can sit alongside the hand-written services until proven; cut over per service.

**Done-when checklist.**
- [ ] `docker-compose.yml.save` deleted.
- [ ] Redis and Grafana either used or removed from the compose file.
- [ ] At least one runbook per app exists under `docs/runbooks/`.
- [ ] OpenAPI spec exported per release.
- [ ] Multi-Jetson decision recorded.

**Effort.** Continuous. No upper bound; this phase formally never closes (operations is a steady state).

---

## 4. Decision gates

Three explicit gates where progress should pause and humans should decide:

| Gate | When | Question | Source |
| --- | --- | --- | --- |
| **G1** | End of Phase 1 | Extract `excubia-docs` and `excubia-infrastructure` now, or keep in monorepo? | [separation-plan.md](./repository-separation-plan.md) §7.1 |
| **G2** | Start of Phase 5 | For the dashboard/mobile → Jetson direct-fetch channel: keep with documented network requirement, or route via backend proxy? | [domain-map.md](./domain-map.md) §8 question 1; [repository-map-2026-05-20.md](./repository-map-2026-05-20.md) §5.3 channels H, I |
| **G3** | Phase 7 (the gate itself) | Split into 6 repos or stay as monorepo? | [separation-plan.md](./repository-separation-plan.md) §11 |

If the gate question cannot be answered at the gate, the roadmap **pauses** at that phase rather than guessing. Guesses produce architecture debt.

---

## 5. Overall rollback policy

Three layers:

| Layer | Policy |
| --- | --- |
| **Per-commit** | Every commit must keep CI green. A red commit is reverted within one working day. |
| **Per-PR** | Every PR is independently revertible. PRs that bundle migrations + code changes ship the migration in a separate prior PR if at all possible. |
| **Per-phase** | A phase that proves itself untenable can be paused, but cannot be reverted as a unit. Reverts happen per PR. The roadmap is updated to mark the phase "paused" with a recorded reason. |

Migrations specifically:

- Every DB migration must include a tested `down` script (`prisma migrate dev` to verify, then preserve in git).
- Migrations that mutate data (Phase 1 bcrypt backfill, Phase 2 table rename) are run inside a transaction where possible; where not (Postgres column drops), are paired with a feature flag covering the old code path for one release.
- The most dangerous migrations live in Phases 1 and 2. After Phase 3 there are no schema migrations until Phase 8 (if Redis adoption requires any).

---

## 6. Cadence assumptions (small team)

The roadmap assumes **1–3 engineers** committing to Excubia. Concrete pacing:

| Phase | Single engineer | Two engineers |
| --- | --- | --- |
| 0 | DONE | DONE |
| 1 | 1 week | 4 days |
| 2 | 4 days | 2 days |
| 3 | 1 week | 5 days |
| 4 | 3 weeks | 2 weeks |
| 5 | 5 weeks | 3 weeks (split web + mobile) |
| 6 | 2 weeks | 1 week |
| 7 | 1 week | 1 week (decision + sequencing doesn't parallelize) |
| 8 | continuous | continuous |
| **Total to Phase 7 ready** | **~13 weeks** | **~8 weeks** |

These are floor estimates assuming zero scope creep, no production incidents, no holidays. Multiply by 1.5–2× for realistic planning.

---

## 7. What this roadmap explicitly avoids

Per engineering rule §8.2 ("don't introduce architecture driven by trends rather than real, present-day needs"), the roadmap **does not** include:

- Microservices decomposition of the backend. Phase 4 produces a clean modular monolith; that is the end state.
- A separate `apps/excubia-shared/` workspace package for design tokens, ESLint configs, or TypeScript configs. Engineering rule §8.2: extract on demand, not preemptively.
- CQRS, event sourcing, or hexagonal architecture in the backend.
- A new "API gateway" layer between frontends and backend.
- Replacing Prisma, NestJS, React, Expo, or FastAPI. Stack choices are stable.
- A monorepo tool (Nx, Turborepo, Lerna). Phase 3 uses npm workspaces at most; the Phase 7 split moves to per-repo CI directly.
- A formal Kubernetes deployment in Phase 8 — only docker-compose. K8s adoption is its own separate decision.

If any of these become genuinely necessary later (real present-day problem, not speculation), they get their own phase.

---

## 8. Roadmap update protocol

This document is **living**. The protocol for updating it:

1. At the end of each phase, edit §1 to mark that phase ✅ DONE and update blocker counts.
2. If a phase's scope changes mid-execution, edit §3 for that phase with a strikethrough of the removed scope and an addition note. Do not delete history.
3. If a decision gate (§4) produces an outcome, edit §3 of the affected phase to reflect the chosen path. Reference the ADR.
4. If a phase is paused or skipped, edit §1 and §3 with status "paused" or "skipped" and the rationale. Do not delete the entry.

The audit and engineering rules are also living documents and should reference back to this roadmap when their guidance changes as a result of a phase landing.

---

_End of refactor roadmap. Read-only; no files moved, renamed, or refactored by this document._

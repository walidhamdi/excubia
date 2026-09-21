# EXCUBIA — Repository Separation Plan

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

**Date:** 2026-05-20
**Mode:** READ-ONLY analysis. No file moves, renames, or refactors.
**Reference docs:** [engineering-rules.md](./engineering-rules.md), [audit-2026-05-20.md](./audit-2026-05-20.md), [domain-map.md](./domain-map.md), [repository-map-2026-05-20.md](./repository-map-2026-05-20.md)

This plan describes **what would have to be true** for the Excubia monorepo to be split into the six target repositories below, in **what order** the extraction would happen, and **what blockers** must be cleared first. It also contains a **recommendation** at the bottom about whether the split should happen now at all.

**Target repositories:**

1. `excubia-backend-api` — NestJS server (from `apps/excubia-server/`)
2. `excubia-frontend-web` — React/Vite dashboard (from `apps/excubia-dashboard/`)
3. `excubia-mobile-app` — Expo/React Native (from `apps/excubia-mobile/`)
4. `excubia-python-services` — FastAPI edge (from `apps/excubia-edge/`)
5. `excubia-infrastructure` — Docker Compose, scripts, mosquitto (from `infra/` + `scripts/`)
6. `excubia-docs` — engineering-rules, audit, domain-map, this plan, ADRs, runbooks (from `docs/`)

---

## 1. Executive summary

The monorepo is **build-isolated already**: zero cross-app source imports, zero TypeScript path aliases, no workspace tooling (no npm workspaces, no Nx, no Turborepo, no Lerna). Mechanically, any of the six targets could be lifted out of the monorepo today and continue to build.

The blocker is not build coupling. It is **contract coupling**. Every TypeScript app re-declares the same domain types from scratch. MQTT topic strings and Socket.IO event names are string literals duplicated across 3+ files. The dashboard and mobile reach into the Jetson edge directly at `http://<ip>:8080`. The edge calls back to the backend at `:3001`. None of these channels have a versioned contract that survives a split.

**Recommendation up front:** Do not separate yet. Get to Phase 3 (shared types) and Phase 4 (backend de-monolith) of the audit roadmap first. The repository separation becomes a **2-day mechanical lift** once those are done, and a **3-month coordination nightmare** if attempted before. The rest of this document explains exactly what state each repo would need to be in.

| Target repo | Extract today? | Earliest realistic extraction | Why |
| --- | --- | --- | --- |
| `excubia-docs` | ✅ Yes | now | No source coupling. Just markdown. |
| `excubia-infrastructure` | ✅ Yes | now | No source coupling. Compose + scripts + mosquitto. |
| `excubia-python-services` | ❌ No | after Phase 6 | No `requirements.txt`, duplicated worker, embedded HTML asset, no shared MQTT contract. |
| `excubia-backend-api` | ❌ No | after Phase 4 | Owns Prisma schema that consumers mirror; gateway carries business logic; no DTOs. |
| `excubia-frontend-web` | ❌ No | after Phase 5 (Phase 3 minimum) | 5053-line `App.tsx`; inline-declared domain types; direct Jetson HTTP fetch. |
| `excubia-mobile-app` | ❌ No | after Phase 5 (Phase 3 minimum) | Same as frontend-web, smaller scale. |

---

## 2. Target architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│  excubia-docs                                                        │
│  (engineering-rules, audit, domain-map, repo-map, this plan, ADRs)  │
└──────────────────────────────────────────────────────────────────────┘

┌──────────────────────────────────────────────────────────────────────┐
│  excubia-infrastructure                                              │
│  (docker-compose, mosquitto, scripts, k8s manifests if/when)         │
└──────────────────────────────────────────────────────────────────────┘

           ▲ deploys                                  ▲ deploys
           │                                          │
┌──────────┴──────────────┐                ┌──────────┴────────────┐
│  excubia-backend-api    │  ←── MQTT ───  │  excubia-python-      │
│  (NestJS, Prisma)       │  ←── HTTP ───  │  services             │
│                         │  ── HTTP ──→   │  (FastAPI on Jetson)  │
│  Publishes:             │                │                       │
│   - REST + OpenAPI      │                │  Publishes:           │
│   - Socket.IO           │                │   - MQTT events       │
│   - shared-types pkg    │                │   - MJPEG /video      │
└─────────────────────────┘                └───────────────────────┘
     ▲             ▲                                  ▲
     │ REST/WS     │ REST/WS                          │ HTTP direct
     │             │                                  │ (D13 channel)
┌────┴────────┐  ┌─┴──────────────┐                   │
│ excubia-    │  │ excubia-       │                   │
│ frontend-   │  │ mobile-app     │ ──────────────────┘
│ web         │  │ (Expo / RN)    │ HTTP direct
│ (Vite/React)│  │                │
└─────────────┘  └────────────────┘
```

**Contract layer (lives inside `excubia-backend-api/contracts/` and is published as `@excubia/shared-types` to a private npm registry; mirrored manually into a Python package inside `excubia-python-services/contracts/`):**

```
@excubia/shared-types/
├── domain.ts          (Machine, RepairOrder, Technician, Event, …)
├── mqtt-topics.ts     (excubia/machines/{id}/{sensorType}, …)
├── socket-events.ts   (machine:update, ticket:new, …)
├── sensor-payloads.ts (CurrentReading, VibrationReading, VisionResult, …)
└── http-dto.ts        (Login, CreateRepairOrder, etc. — once Phase 4 lands)
```

> **Why not a 7th repo for contracts?** Engineering rule §8.2: "Excessive shared libraries (only extract when ≥2 apps need it)." Shared types qualify (3 apps need them), but a *separate repo* adds release-coordination overhead that a *package inside backend-api* does not. Backend owns the Prisma schema; backend is the natural source of truth; shipping types from backend matches that. If contracts ever need a different release cadence than the backend, promote it to a repo at that point.

---

## 3. Per-target ownership analysis

### 3.1 `excubia-backend-api` (the heavy one)

**Source today:** `apps/excubia-server/`

**Domains owned (primary, per [domain-map.md](./domain-map.md)):** D1 Auth, D2 Users, D3 Machines, D4 Diagnostics (ingest), D5 Repair Orders, D6 Escalation, D7 Reinforcement, D8 Downtime, D9 Planned Stops, D10 Sleep/Wake, D11 Knowledge Base, D12 Notifications (gateway), D14 Analytics, D15 Media Storage, D17 MQTT Gateway, D18 Platform & System Health. **16 of 18 domains.**

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `src/` (16 modules) | The app |
| `prisma/schema.prisma` | Single source of truth for the domain |
| `prisma/migrations/` | Schema history must travel with the schema |
| `test/` | E2E scaffold (currently default Nest placeholder) |
| `nest-cli.json`, `tsconfig*.json`, `eslint.config.mjs` | Build config |
| `.env.example` | Phase 0 — env contract |
| `contracts/` *(new in Phase 3)* | Published as `@excubia/shared-types` |

**Adds at extraction time:**

| New file | Purpose |
| --- | --- |
| `README.md` | Per-repo docs (the current `apps/excubia-server/README.md` is the default Nest template) |
| `.github/workflows/ci.yml` | Per-repo CI (lift from current `.github/workflows/ci.yml`, server job) |
| `CODEOWNERS` *(optional)* | Per-team ownership |
| `package.json` script `publish:types` | Build + publish `@excubia/shared-types` |
| `openapi.json` *(Phase 8)* | Generated from `@nestjs/swagger` once DTOs land |

**Domains it does NOT own (and must consume across the network):**

- D13 Vision & Cameras — consumed via MQTT (vision results) only. Backend never serves video.
- D16 Edge Provisioning — backend's role is `POST /machines/register`; the form lives in `excubia-python-services`.

### 3.2 `excubia-frontend-web`

**Source today:** `apps/excubia-dashboard/`

**Domains owned:** **0**. The dashboard is a pure consumer.

**Domains consumed:** D1, D2, D3, D4, D5, D6, D7, D8, D9, D10, D11, D12, D13 (direct), D14, D15, D16 (indirect), D18.

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `src/`, `public/`, `index.html` | The app |
| `vite.config.ts`, `tsconfig*.json`, `eslint.config.js` | Build |
| `src/config.ts`, `.env.example` | Phase 0 — env contract |

**Adds at extraction time:**

| New file | Purpose |
| --- | --- |
| `package.json` dep on `@excubia/shared-types` | Replaces inline `type Machine = {…}` declarations |
| `README.md` | Per-repo docs |
| `.github/workflows/ci.yml` | Lift dashboard job |
| Per-page entry points *(Phase 5)* | Code-split, lazy-loadable routes |

### 3.3 `excubia-mobile-app`

**Source today:** `apps/excubia-mobile/`

**Domains owned:** **0**.

**Domains consumed:** D1, D2, D3, D5, D6 (reinforcement only), D10, D11, D12, D13 (direct).

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `App.tsx`, `index.ts`, `assets/`, `app.json` | The app |
| `tsconfig.json` | Build |
| `config.ts`, `.env.example` | Phase 0 |

**Adds at extraction time:**

| New file | Purpose |
| --- | --- |
| `package.json` dep on `@excubia/shared-types` | Replaces inline types |
| `README.md` | Per-repo docs |
| `.github/workflows/ci.yml` | Lift mobile job |
| EAS Build config | If/when moving from local Expo to EAS |

### 3.4 `excubia-python-services`

**Source today:** `apps/excubia-edge/`

**Domains owned:** D13 Vision & Cameras (primary), D16 Edge Provisioning (primary), D4 Diagnostics (publisher side), D18 Platform & System Health (heartbeat publisher).

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `dashboard/app.py`, `camera_stream.py`, `config.py`, `logger.py` | The app |
| `dashboard/config.html` | (Bad fit — see blockers) |
| `.env.example` | Phase 0 |

**Adds at extraction time (critical — missing today):**

| New file | Purpose |
| --- | --- |
| `requirements.txt` or `pyproject.toml` | **Today this is missing entirely**; the Jetson runs whatever happens to be installed |
| `README.md` | Per-repo docs (none today) |
| `.github/workflows/ci.yml` | Lift edge job |
| `contracts/mqtt_topics.py` *(new in Phase 3)* | Python mirror of `@excubia/shared-types/mqtt-topics.ts`; CI-checked |
| `Dockerfile` *(Phase 7)* | Currently runs as a bare Python process on the Jetson |
| `systemd/excubia-dashboard.service` *(Phase 8)* | Mentioned in main README but not committed today |
| Optional `sensors/` subdirectory | Where sensor publishers (current, vibration, tower) would live — referenced in README, doesn't exist today |

### 3.5 `excubia-infrastructure`

**Source today:** `infra/` + `scripts/`

**Domains owned:** none (deployment, not business logic).

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `docker-compose.yml`, `mosquitto.conf`, `.env.example` | The stack |
| `scripts/start-excubia.sh`, `scripts/start-tunnel.sh` | Dev orchestration |

**Adds at extraction time:**

| New file | Purpose |
| --- | --- |
| `README.md` | Per-repo docs |
| `.github/workflows/ci.yml` | `docker compose config` validation |
| Per-app `Dockerfile`s *(Phase 7/8)* | Currently no Dockerfile for backend, dashboard, mobile, or edge exists |
| `k8s/` *(if/when)* | Empty placeholder until k8s is a real plan |

**Drops at extraction time:**

| Removed | Why |
| --- | --- |
| `docker-compose.yml.save` | Stale backup. Already a delete candidate. |
| Grafana + Redis services *(if unused)* | Per open question in domain-map §8. Dead infra. |

### 3.6 `excubia-docs`

**Source today:** `docs/`

**Carries with it:**

| Asset | Why it belongs here |
| --- | --- |
| `engineering-rules.md` | Source of truth |
| `audit-2026-05-20.md` | Findings ledger |
| `domain-map.md` | Domain reference |
| `repository-map-2026-05-20.md` | Structural reference |
| `repository-separation-plan.md` *(this)* | Separation reference |

**Drops at extraction time:**

| Removed | Why |
| --- | --- |
| `PROD_AUDIT_2026-05-12.md` | Predates the rules doc. Archive to `archive/`. |
| `PROJECT_ANALYSIS_2026-05-12.md` | Same. |

**Adds at extraction time:**

| New | Purpose |
| --- | --- |
| `README.md` | Per-repo docs |
| `adr/` | Architecture Decision Records (none committed today) |
| `runbooks/` | Operational procedures (mentioned in README but missing) |
| `architecture/` | Diagrams (mentioned in README but missing) |
| `api/` | OpenAPI exports + endpoint reference (mentioned in README but missing) |

---

## 4. Shared concerns analysis

This is the central problem. Below is what is *currently shared by being duplicated* and where it would need to live after the split.

### 4.1 Shared contracts (data shapes that cross repo boundaries)

| Contract | Current state | Future home | Phase |
| --- | --- | --- | --- |
| `Machine`, `RepairOrder`, `Technician`, `Event`, `EscalationRule`, `EscalationLevel`, `PlannedStop`, `KnowledgeBase`, `JetsonHeartbeat` | Declared in `prisma/schema.prisma`; **re-declared inline** in dashboard `App.tsx:10-55` and mobile `App.tsx:13-23` | `@excubia/shared-types/domain.ts` (TS), generated from Prisma | **Phase 3 — gating** |
| MQTT topics: `excubia/machines/{id}/{sensorType}`, `excubia/jetsons/{id}/heartbeat` | String literals in `mqtt-gateway.service.ts:23,68`, `app.py:664,821,943` (3 sites, one in duplicated worker) | `@excubia/shared-types/mqtt-topics.ts` (TS) + `contracts/mqtt_topics.py` (Python mirror) | Phase 3 |
| Socket.IO events: `machine:update`, `event:new`, `ticket:new`, `ticket:update`, `escalation:triggered`, `wake:pending`, `wake:done`, `wake:pending:zone`, `wake:done:zone`, `join:zone` | String literals in `events.gateway.ts:26-51`, dashboard `App.tsx:357-407`, mobile `App.tsx:130-175` | `@excubia/shared-types/socket-events.ts` | Phase 3 |
| Sensor payload shapes (current, vibration, tower, vision, fusion) | Untyped at every site (`data: any`) | `@excubia/shared-types/sensor-payloads.ts` (TS) + Python mirror | Phase 3 |
| HTTP request/response DTOs (login, create-repair-order, register-machine, etc.) | **Do not exist** — endpoints accept `@Body() data: any` (audit finding, ≥11 sites) | `@excubia/shared-types/http-dto.ts` once Phase 4 introduces real DTOs | Phase 4 |
| Enums (`Role`, `TicketStatus`, `TicketPriority`, `FeedbackType`, `LearningMode`, `WakeMode`, `WakeMethod`, `SleepSource`, `MachineStatus`, `SensorType`, `ReinforcementStatus`, `PlannedStopType`) | Declared in Prisma; re-declared as TS string-union literals in both frontends | `@excubia/shared-types/enums.ts`, generated from Prisma | Phase 3 |
| `Machine.config` JSON shape (`{ jetsonIp, sensors, registeredAt, cameras }`) | Accessed as `(m.config as any)?.jetsonIp` in 3+ services + 2 frontends | `@excubia/shared-types/machine-config.ts` | Phase 3 |
| Jetson HTTP API (`/api/cameras`, `/api/config`, `/api/register`, `/api/scan/hardware`, `/api/network`, `/api/system`, `/api/restart`, `/video`) | Implicit. Called by dashboard, mobile, and edge's own HTML. | `excubia-python-services/contracts/jetson-api.ts` published as a sibling `@excubia/jetson-api-types` — **only if** the direct-IP channel survives Phase 5 | Phase 5 decision |

### 4.2 Shared types — the package layout

```
@excubia/shared-types          (lives inside excubia-backend-api/contracts/)
├── package.json               (name: @excubia/shared-types, main: ./index.ts)
├── README.md
├── src/
│   ├── domain.ts              (Machine, RepairOrder, Technician, Event, …)
│   ├── enums.ts               (Role, TicketStatus, …)
│   ├── machine-config.ts      (jetsonIp, sensors, …)
│   ├── mqtt-topics.ts         (topic template constants)
│   ├── socket-events.ts       (event name constants + payload types)
│   ├── sensor-payloads.ts     (5 sensor payload types)
│   └── http-dto.ts            (Phase 4+)
└── index.ts                   (barrel)
```

Backend consumes it via the workspace path. Frontends and mobile consume it as `@excubia/shared-types` from the private registry.

The Python mirror:

```
excubia-python-services/contracts/
├── __init__.py
├── mqtt_topics.py             (manually mirrored from TS, CI-checked)
└── sensor_payloads.py         (dataclasses; mirrored)
```

A CI job in `excubia-docs` (or `excubia-infrastructure`) runs a contract-drift check: parses both files, compares the topic constants and field names, fails if they diverge.

### 4.3 Shared assets

| Asset | Current location | Future home |
| --- | --- | --- |
| Logo / brand images | None committed | `excubia-docs/brand/` (low priority) |
| App icons (mobile) | `apps/excubia-mobile/assets/` | Stays in `excubia-mobile-app` (not shared) |
| Vite assets (dashboard) | `apps/excubia-dashboard/src/assets/` (`hero.png`, `react.svg`, `vite.svg`) | Stays in `excubia-frontend-web` |
| Tailwind / design tokens | None — inline `C = { bg, s1, … }` colors in App.tsx | If a design system is ever extracted, `@excubia/design-tokens` package; until then, leave inline |
| Markdown docs | `docs/` | `excubia-docs` |

There are **no truly shared assets today**. The "tokens scattered inline in App.tsx" finding is a frontend hygiene issue (audit), not a separation blocker.

### 4.4 Shared dev tooling

| Tool | Current state | Post-split |
| --- | --- | --- |
| ESLint configs | Per-app `eslint.config.{js,mjs}`, not coordinated | Each repo carries its own; optionally a shared `@excubia/eslint-config` if drift becomes a problem (don't preemptively extract) |
| Prettier | Backend only | Per-repo |
| TypeScript configs | Per-app `tsconfig.json` with no shared `tsconfig.base.json` | Per-repo. Consider a `@excubia/tsconfig` package if ≥3 repos start needing the same compiler options. |
| CI workflow | Single `.github/workflows/ci.yml` with 4 jobs | One per repo. The contract-drift check goes to `excubia-docs` or `excubia-infrastructure`. |
| Commit conventions | None | Per-repo. Recommend conventional commits across all 6. |

---

## 5. Per-repo blockers

> "Blocker" here means: a thing that would actively break or actively confuse a contributor to the extracted repo. Sourced from [audit-2026-05-20.md](./audit-2026-05-20.md) §3 and from the domain map's open questions.

### 5.1 `excubia-backend-api` — 9 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| BE-1 | Plaintext password compare | audit C1 | 1 |
| BE-2 | JWT secret was rotated to env in Phase 0 but not regenerated | audit C2 | 1 |
| BE-3 | `tickets` module name violates §1.3 (must be `repairOrders`) | audit C3 | **2 — must happen before extraction** |
| BE-4 | `escalation.service.ts` 465 LOC, 9 sub-domains | audit C4 | 4 |
| BE-5 | `mqtt-gateway.service.ts` carries 130-LOC of auto-ticket business logic | audit C5 | 4 |
| BE-6 | 11+ controller endpoints accept `@Body() data: any` (no DTOs, no validation) | audit | 4 |
| BE-7 | In-memory `ticketLock` in MQTT gateway — blocks multi-instance | audit | 7 |
| BE-8 | KB cross-domain side effect from `tickets.service.ts:83-114` | domain-map D11 | 4 |
| BE-9 | `NotificationsService` is empty stub; gateway is the real notif surface | domain-map D12 | 5 |

**Extraction impact if not fixed:** consumers (frontend, mobile) couple to schema-as-of-extraction. Every later DTO change is a breaking change across 3 repos.

### 5.2 `excubia-frontend-web` — 6 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| FE-1 | 5053-line `App.tsx` — entire app is one file | audit C6 | **5 — must happen before extraction** |
| FE-2 | No `components/`, `hooks/`, `services/`, `pages/`, `types/`, `constants/` substructure | audit C7 | 5 |
| FE-3 | 8 domain types re-declared inline; must come from `@excubia/shared-types` | audit | 3 |
| FE-4 | 39 inline `api.*()` calls — no service layer | audit | 5 |
| FE-5 | Direct fetch to `http://<jetsonIp>:8080/api/cameras` (D13) — runtime cross-repo coupling | domain-map | 5 (architectural decision) |
| FE-6 | JWT in `localStorage` — security debt + couples to backend storage strategy | audit C9-class | 1 |

**Extraction impact if not fixed:** the receiving team inherits a 5053-line file with 26 inline page components. PR review becomes impossible. Cold extraction = guaranteed regressions.

### 5.3 `excubia-mobile-app` — 6 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| MO-1 | 1316-line `App.tsx` — entire app is one file | audit C8 | 5 |
| MO-2 | No folder substructure | audit | 5 |
| MO-3 | Inline domain types; must consume `@excubia/shared-types` | audit | 3 |
| MO-4 | JWT in plain `useState` — lost on cold start | audit C9 | 1 |
| MO-5 | Direct fetch to Jetson `:8080` (D13) | domain-map | 5 |
| MO-6 | `VoiceRecorder` uses web `navigator.mediaDevices.getUserMedia` — fails on native iOS/Android | audit | independent bug |

### 5.4 `excubia-python-services` — 7 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| PY-1 | **No `requirements.txt` or `pyproject.toml` committed** — dependencies are whatever is on the Jetson | audit | **0.5 — must happen before extraction even on day one** |
| PY-2 | `ocr_worker()` duplicated verbatim (lines 544-662 AND 701-819) | audit | 6 |
| PY-3 | `sys.path.insert("/home/hamdi/...")` and other Phase 0 leftovers | audit | 6 |
| PY-4 | `dashboard/config.html` is a 838-line frontend asset inside a Python project | repository-map BV-7 | 6 |
| PY-5 | MQTT topic strings duplicated with backend (string literals) | repository-map BV-3 | 3 |
| PY-6 | `_ocr_running` / `_heartbeat_running` mutated across threads without lock | audit | 6 |
| PY-7 | Calls backend HTTP at `:3001/machines` and `/machines/register` (undocumented edge → backend back-channel) | repository-map G | 6 (document or proxy) |

### 5.5 `excubia-infrastructure` — 4 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| IN-1 | `docker-compose.yml.save` stale backup file | repository-map | now |
| IN-2 | Mosquitto config allows anonymous on port 1883 (acceptable in dev; not in prod) | repository-map | 7 |
| IN-3 | Redis + Grafana services deployed with no producers/consumers in any app | repository-map BV-9 | now — confirm with team |
| IN-4 | No `Dockerfile` per app — compose stack is database + broker only, the apps run on the host | audit cross-cutting | 7/8 |

### 5.6 `excubia-docs` — 3 blockers

| # | Blocker | Source | Phase |
| --- | --- | --- | --- |
| DC-1 | Two stale 2026-05-12 docs of unclear actionability | repository-map | now |
| DC-2 | Main `README.md` references missing folders (`docs/handover/`, `docs/architecture/`, `docs/api/`, `docs/runbooks/`, `apps/excubia-edge/sensors/`) | repository-map BV-10 | now |
| DC-3 | No ADRs, no runbooks committed — documentation rule §10.1 says they should exist | engineering-rules §10 | 8 |

---

## 6. Cross-repo coupling assessment

| Channel | Today | After split (no contracts) | After split (with shared-types) |
| --- | --- | --- | --- |
| Frontend ↔ backend HTTP REST | inline `api.*()` against `Ticket` shape | breaks on next schema change | type-checked at build |
| Frontend ↔ backend WS | string `socket.on('ticket:new', …)` | rename = silent break | constants imported |
| Mobile ↔ backend HTTP REST | same as frontend | same | same |
| Mobile ↔ backend WS | same | same | same |
| Edge ↔ backend MQTT | string topics, `any` payloads | rename = silent loss of messages | constants + typed payloads |
| Edge ↔ backend HTTP | `requests.get('/machines')`, `requests.post('/machines/register')` | DTO drift = silent failure | typed contracts |
| Frontend ↔ edge HTTP `:8080` | inline `fetch(\`http://${jetsonIp}:8080/api/cameras\`)` | depends on whether channel survives Phase 5 | shared `jetson-api-types` package, or removed entirely |
| Mobile ↔ edge HTTP `:8080` | same | same | same |
| Edge internal: app.py ↔ camera_stream | direct import (only intra-repo) | unchanged | unchanged |

**The 4 columns that say "breaks on next schema change" are the actual extraction blockers.** Every one of them is resolved by Phase 3 + Phase 4.

---

## 7. Extraction strategy

> Sequencing matters. Do **not** start extraction until each repo's blockers are at or below the threshold listed.

### 7.1 Tier 1 — extractable today

**Order: docs → infrastructure → (pause).**

1. **`excubia-docs`**
   - Cut the four canonical docs (engineering-rules, audit, domain-map, repository-map, this plan).
   - Archive the two 2026-05-12 docs into `archive/`.
   - Fix the broken folder references in `README.md` (point to where things actually are).
   - Add `ADR-0001-monorepo-vs-multirepo.md` (recording: "kept as monorepo through Phase 5; split decision pending").
   - No code coupling, no inter-repo PRs needed.
2. **`excubia-infrastructure`**
   - Lift `infra/` + `scripts/` verbatim.
   - Delete `docker-compose.yml.save`.
   - Decide on Redis + Grafana (remove or document a use case).
   - Add a `docker compose config` validation step to CI.
   - Still no app-code coupling.

**Why pause after Tier 1:** The remaining 4 repos all need shared types (Phase 3) or behavioral fixes (Phase 4–6) before extraction. Doing them out of order means re-coordinating across N repos.

### 7.2 Tier 2 — extractable after Phase 3

After Phase 3 (shared types) lands, the data-shape coupling disappears from the build. At that point you can extract:

3. **`excubia-python-services`** — needs Phase 6 (PY-1 through PY-7) on top of Phase 3 (PY-5). Recommended sequence: do Phase 6 first, then extract, then layer Phase 7 on top.
4. **`excubia-backend-api`** — needs Phase 2 (rename C3) before extraction, otherwise the `tickets` name leaks into the published `@excubia/shared-types` and you'll rename twice. Phase 4 (split escalation + extract repair-order factory from MQTT) is strongly recommended before extraction; without it, the receiving team inherits the audit's worst services as their starting point.

### 7.3 Tier 3 — extractable after Phase 5

5. **`excubia-frontend-web`** — needs Phase 5 (FE-1, FE-2, FE-4) and Phase 3 (FE-3). Phase 1 (FE-6) is a backend-coordinated change; do it before mobile/web split so both can land the secure-storage strategy together.
6. **`excubia-mobile-app`** — same as frontend-web, plus the `VoiceRecorder` native-API bug (MO-6) — small, can be fixed at extraction.

### 7.4 Audit-phase → extraction-tier alignment

| Audit phase | Tier 1 (docs/infra) | Tier 2 (python/backend) | Tier 3 (frontend/mobile) |
| --- | --- | --- | --- |
| Phase 0 — Safety net (done) | unblocks all 6 | unblocks all 6 | unblocks all 6 |
| Phase 1 — Security floor | irrelevant | partially blocks backend (BE-1, BE-2) | blocks frontend (FE-6), blocks mobile (MO-4) |
| Phase 2 — Rename | irrelevant | **blocks backend (BE-3)** | blocks frontend (inline types), mobile (inline types) |
| Phase 3 — Shared types | irrelevant | **blocks all 3 code repos** | blocks both clients |
| Phase 4 — Backend de-monolith | irrelevant | blocks backend (BE-4, BE-5, BE-6, BE-8) | mostly irrelevant; consumer behavior unchanged |
| Phase 5 — Frontend de-monolith | irrelevant | irrelevant | **blocks both clients (FE-1, FE-2, FE-4, MO-1, MO-2)** |
| Phase 6 — Edge cleanup | irrelevant | **blocks python (PY-1, PY-2, PY-3, PY-4, PY-6)** | irrelevant |
| Phase 7 — Scalability | irrelevant | blocks backend if multi-instance (BE-7) | irrelevant |
| Phase 8 — Hygiene | benefits docs/infra | benefits everyone | benefits everyone |

**Read row-by-row:** by completing audit Phase 2 → 3 → 4 → 5 → 6, you clear the path to all 6 extractions. No new work is created by this plan; it just orders the existing roadmap toward separation as a side effect.

### 7.5 At the moment of extraction

For each non-docs/infra repo, the extraction PR is:

1. Create the empty target repo with default branch `main`.
2. `git filter-repo --subdirectory-filter apps/<name>` from the monorepo to preserve history.
3. Move per-repo CI workflow from `.github/workflows/ci.yml` into the new repo.
4. Update `package.json` (or `pyproject.toml`) — add dep on `@excubia/shared-types` if applicable.
5. Delete inline type declarations in favor of imports from `@excubia/shared-types`.
6. Update the monorepo `apps/` reference to a `.gitignore` entry or a git submodule (or delete — see §8).
7. In the monorepo: add a redirect note in `apps/<name>/README.md` pointing to the new repo.
8. Run all 4 CI jobs end-to-end before merging the deletion in the monorepo.

---

## 8. The "what happens to the monorepo" question

After full extraction, the monorepo is empty. Three options:

| Option | Result | Best for |
| --- | --- | --- |
| **A. Delete the monorepo** | 6 independent repos. No umbrella. | Mature, multi-team org. Not Excubia today. |
| **B. Keep the monorepo as a "meta repo" with submodules** | One `git clone --recurse-submodules` brings everything; each app is a real repo. | Small team that wants both. Ergonomic but submodules are operationally tricky. |
| **C. Keep the monorepo as primary, mirror to per-app repos** | Develop in monorepo; CI publishes app-shaped mirrors for external consumers. | Open-source projects; SDK packagers. Probably not Excubia. |

**Recommendation:** Option B if the split happens, but only after Tier 3 is complete. Until then, none of this matters.

---

## 9. Risks

### 9.1 Risks of splitting too early

| # | Risk | Likelihood | Blast radius |
| --- | --- | --- | --- |
| RS-1 | Schema drift between backend (`prisma/schema.prisma`) and clients within the first month after split | **Near-certain without Phase 3** | All UI breakage |
| RS-2 | A cross-cutting refactor (e.g. renaming a column) becomes 3 coordinated PRs instead of 1 | Certain | Engineering throughput |
| RS-3 | The team-of-1 maintainer-per-repo problem: a single person reviewing 6 repos has worse review cadence than reviewing 1 monorepo | Likely | Code quality |
| RS-4 | Inline-monolith frontends become "the new owner's problem" — extraction does not fix C6/C8 | Certain if extracted before Phase 5 | Long-term tech debt distribution |
| RS-5 | Python services extracted without `requirements.txt` → next contributor cannot run it | Certain if PY-1 not fixed | Onboarding failure |
| RS-6 | Lossy git history if `git filter-repo` is misapplied | Possible | Lost provenance |
| RS-7 | "Where does this issue go?" confusion (cross-repo bug tracking) | Likely | Operational friction |
| RS-8 | CI duplication: 6 workflows to maintain instead of 1 | Certain | Maintenance overhead |

### 9.2 Risks of NOT splitting

| # | Risk | Likelihood | Blast radius |
| --- | --- | --- | --- |
| RNS-1 | Team scaling friction (more than 5 engineers commit to the same repo) | Low until team grows | Engineering velocity |
| RNS-2 | Coupling to monorepo CI as it grows | Low — current CI is 4 simple jobs | CI time |
| RNS-3 | Inability to publish individual apps as SDKs | Low — no external SDK consumers today | Business optionality |
| RNS-4 | Mixing release cadences (e.g. mobile EAS release blocked on backend changes) | Medium if mobile EAS lands | Release coordination |

**Net:** today, the risks of not splitting are smaller than the risks of splitting prematurely. This may invert if the team grows beyond ~5 engineers, if mobile gets a dedicated release pipeline, or if a third-party SDK is needed.

---

## 10. Anti-patterns to avoid

1. **Don't split before Phase 3.** Every inline `type Machine = { … }` becomes a coordination problem the moment you extract.
2. **Don't split frontend without Phase 5 first.** Extracting a 5053-line `App.tsx` just moves the audit's C6 finding into a new repo with the same severity.
3. **Don't extract `@excubia/shared-types` as a 7th repo unless you have a separate-release cadence reason.** A package inside `excubia-backend-api/contracts/` is enough.
4. **Don't extract Python without `requirements.txt`.** Reproducibility is a precondition, not a follow-up.
5. **Don't extract infrastructure with the dead Redis/Grafana services still in `docker-compose.yml`.** Either prove they're needed or remove them — extraction is the moment to clean up, not to enshrine.
6. **Don't extract the dashboard while it still calls Jetson directly (D13 / channel H).** Either document that the dashboard requires LAN access to every Jetson (architectural decision recorded in ADR-0002), or route through the backend in Phase 5.
7. **Don't extract Python without diffing `ocr_worker()` first.** The two copies (lines 544-662 and 701-819) might have diverged.
8. **Don't promise contract stability before DTOs exist.** Today, server endpoints accept `any`; the contract `@excubia/shared-types/http-dto.ts` only becomes meaningful after Phase 4.

---

## 11. Recommendation

### 11.1 Now (Phase 0 just landed)

1. **Tier 1 extraction is safe today.** Extract `excubia-docs` and `excubia-infrastructure` if there is any organizational reason to do so (separate ownership, contributor base, etc.). If not, keep them in the monorepo — there is no harm.
2. **Do not extract any code repo yet.** The 16 blockers across `backend-api`, `frontend-web`, `mobile-app`, `python-services` are real and not addressed by the act of extraction.

### 11.2 Through Phases 1–5

1. Treat repo separation as a **side effect of the audit roadmap**, not a parallel track. Every phase reduces blockers; no phase needs to know it's contributing to separation.
2. Build Phase 3 (`@excubia/shared-types`) **with the eventual extraction in mind**: ship it as a publishable npm package from day one, even if it lives inside the monorepo. Set its `package.json` `name` to `@excubia/shared-types`. Have the frontends consume it via workspace path until the day they leave.
3. At each phase boundary, update §5 of this document (blocker count). When a repo's blocker count hits zero, separation becomes optional.

### 11.3 After Phase 5

1. Make the separation decision **explicitly**. Open a meta-issue: "Do we extract now?" with the open questions from domain-map §8 attached.
2. If yes: follow §7.5 mechanics. Use `git filter-repo --subdirectory-filter` to preserve history. Bake CI per repo. Publish `@excubia/shared-types` to a private registry on the same day as the first split.
3. If no: that's also a valid outcome. The monorepo with cleanly-bounded apps is a legitimate end state for a small team. Update this document to mark separation as "deferred indefinitely" and move on.

---

_End of separation plan. Read-only; no files moved, renamed, or refactored._

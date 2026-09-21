# EXCUBIA — Repository Map & Boundary Analysis

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

**Date:** 2026-05-20
**Mode:** READ-ONLY analysis. No file moves, renames, or refactors performed.
**Reference docs:** [engineering-rules.md](./engineering-rules.md), [audit-2026-05-20.md](./audit-2026-05-20.md)

This document focuses on **structure, ownership, and boundaries**, not code quality. For per-finding quality issues, see the audit. For naming/architecture rules, see the engineering rules.

---

## 1. Executive summary

The repo is a **4-app polyglot monorepo** with no monorepo tooling. There are **zero cross-app source imports**, but several **runtime cross-app dependencies** that the documented architecture does not mention. The biggest boundary surprises are:

1. **The frontend → edge direct path.** Dashboard fetches camera lists and embeds video streams directly from each Jetson at `http://<jetsonIp>:8080`, bypassing the backend. Mobile does the same. The documented architecture in `README.md` shows a 3-layer flow (sensors → Jetson → server → clients); reality is a 4-edge graph (clients also talk to Jetson).
2. **The edge → backend back-channel.** The Jetson FastAPI app calls the NestJS server over HTTP (`POST /machines/register`, `GET /machines`) in addition to publishing MQTT. So edge depends on backend both via MQTT (publish) and HTTP (read/register).
3. **Three independent declarations of every domain concept.** `Machine`, `User`, `Ticket`, `Event` exist as Prisma models on the server, inline TypeScript on the dashboard, and inline TypeScript on the mobile. No package, no codegen, no contract. The same is true of MQTT topic strings and Socket.IO event names.
4. **Apps are *build-isolated* but *contract-coupled*.** Each app builds independently with no path aliases or workspace links, so you could publish them separately tomorrow — but they would silently break on the next schema change because nothing prevents drift.

Repository-separation readiness is **medium**: build isolation makes it mechanically possible; missing shared contracts makes it operationally dangerous. The audit's Phase 3 (shared types package) is the gating step.

---

## 2. Repository map

### 2.1 Top-level

| Path | Type | Owner | Responsibility | Internal? |
| --- | --- | --- | --- | --- |
| `apps/` | App container | platform | Holds the 4 deployable applications | yes |
| (per-app) | Infrastructure | platform | Each app owns its own `Dockerfile` + `docker-compose.yml`. Backend's compose bundles its infra (postgres, mosquitto, minio); frontend and edge composes contain only themselves. There is no top-level `deploy/` or `infra/` folder anymore. | yes |
| `scripts/` | Dev tooling | platform | Local startup + SSH tunnel scripts | yes |
| `docs/` | Documentation | platform | Engineering rules, audit, this map, two stale 2026-05-12 docs | yes |
| `.github/workflows/` | CI | platform | Single workflow (`ci.yml`) per-app install/lint/typecheck/build | yes |
| `.vscode/` | Editor config | platform | One setting (Snyk auto-org) — non-critical | yes |
| `README.md` | Documentation | platform | Project intro; **stale** (mentions `docs/handover/`, `docs/architecture/`, `docs/api/`, `docs/runbooks/`, `apps/excubia-edge/sensors/` — none of which exist) | yes |
| `.env.example` | Documentation | platform | Pointer index to per-app `.env.example` files | yes |

### 2.2 `apps/excubia-server/` — NestJS backend

| Subpath | Classification | Notes |
| --- | --- | --- |
| `src/app.module.ts` | Composition root | Imports 13 feature modules + global `ConfigModule` + `ScheduleModule` |
| `src/main.ts` | Bootstrap | Boots Nest, configures logger from env, enables CORS |
| `src/config/` | Cross-cutting infra | `configuration.ts` + `env.validation.ts` (joi). Added in Phase 0. |
| `src/common/` | Cross-cutting infra | `app-logger.ts` (Phase 0 logger factory) |
| `src/prisma/` | Persistence | `PrismaService` extends `PrismaClient`. Used by every domain service. |
| `src/auth/` | Domain — identity | Login + JWT issuance |
| `src/users/` | Domain — identity | User CRUD |
| `src/machines/` | Domain — assets | Machines + heartbeat + learning mode + sleep/wake (mixed; see audit C4-class concern) |
| `src/tickets/` | Domain — work | "Ticket" = repair order; violates §1.3 (Phase 2 rename) |
| `src/events/` | Domain — telemetry | Sensor events from MQTT, queried by dashboard |
| `src/escalation/` | Domain — escalation | 9 sub-domains in one service (audit C4) |
| `src/wake/` | Domain — sleep/wake | Cron-driven wake state machine |
| `src/knowledge/` | Domain — knowledge base | KB articles, auto-created on ticket resolve (cross-module side effect) |
| `src/analytics/` | Domain — reporting | KPIs (MTTR/MTBF) computed in-memory in JS |
| `src/notifications/` | Domain — outbound | No controller; service-only — unclear public surface |
| `src/upload/` | Domain — files | MinIO wrapper |
| `src/mqtt-gateway/` | **Boundary adapter** | Subscribes to MQTT `excubia/#`, emits Socket.IO; carries 130-line auto-ticket logic (audit C5) |
| `src/mqtt-gateway/events.gateway.ts` | **Boundary adapter** | Socket.IO server — emits 7 events to clients |
| `prisma/schema.prisma` | Schema (source of truth) | 17 enums + models. Owns: User, Machine, Event, Ticket, EscalationRule, EscalationLevel, EscalationLevelUser, EscalationNotification, DowntimeAlert, DowntimeThreshold, ReinforcementRequest, PlannedStop, KnowledgeBase, JetsonHeartbeat, Setting |
| `prisma/migrations/` | Schema history | 5 migrations |
| `test/` | E2E tests | Default Nest scaffold only |

### 2.3 `apps/excubia-dashboard/` — React + Vite SPA

| Subpath | Classification | Notes |
| --- | --- | --- |
| `index.html` | Entry HTML | Vite root |
| `vite.config.ts` | Build | Vite config |
| `src/main.tsx` | Entry | Mounts `<App/>` |
| `src/App.tsx` | **Entire app (5053 LOC)** | Routes, state, components, services, types — all inline. Audit C6/C7. |
| `src/config.ts` | Config | One export `API` (Phase 0) |
| `src/assets/` | Static | 3 images |
| `src/{App,index}.css` | Style | Global CSS |
| _(missing)_ | — | No `components/`, `hooks/`, `services/`, `utils/`, `types/`, `constants/`, `pages/` |

### 2.4 `apps/excubia-mobile/` — Expo / React Native

| Subpath | Classification | Notes |
| --- | --- | --- |
| `App.tsx` | **Entire app (1316 LOC)** | Same monolith pattern as dashboard. Audit C8. |
| `index.ts` | Entry | Expo `registerRootComponent` |
| `config.ts` | Config | One export `API` (Phase 0) |
| `app.json` | Expo config | Project metadata |
| `tsconfig.json` | TS | Extends `expo/tsconfig.base`, strict on |
| `assets/` | Static | App icons + splash |
| _(missing)_ | — | No `src/`, no folder structure |

### 2.5 `apps/excubia-edge/` — Python / FastAPI (per-Jetson)

| Subpath | Classification | Notes |
| --- | --- | --- |
| `dashboard/app.py` | **Entire FastAPI app (1035 LOC)** | Routes + sensor scanning + MQTT publish + OCR worker (× 2 duplicated) + heartbeat worker + embedded HTML |
| `dashboard/camera_stream.py` | Domain — vision | OpenCV camera capture + MJPEG generator |
| `dashboard/config.py` | Config | Phase 0 |
| `dashboard/logger.py` | Cross-cutting | Phase 0 |
| `dashboard/config.html` | **Frontend asset inside a Python app** | 838-line HTML+JS configuration UI served by the FastAPI app. Calls `/api/*` on itself. |
| `dashboard/display.html` | **Referenced, missing** | `app.py` serves a route that reads `display.html`; file does not exist. Dead route. |
| `sensors/` | _(missing)_ | README mentions it; folder does not exist |

### 2.6 Compose — un fichier par application

> **Corrigé le 2026-09-21.** Cette section décrivait un `deploy/` à la racine
> comme la disposition courante, alors que la §2.1 du même document dit — et
> disait déjà — qu'il n'y a plus de `deploy/` ni d'`infra/` à la racine. Les
> deux se contredisaient depuis le commit `2baa12f`, qui a corrigé la §2.1
> sans toucher à celle-ci. **C'est la §2.1 qui a raison.**

La consolidation dans un `deploy/` racine a bien eu lieu vers le 2026-07-20,
puis a été **défaite** : chaque application porte de nouveau son propre
`docker-compose.yml`. Les composes se rejoignent sur un réseau Docker externe
partagé, `excubia-network`, ce qui leur permet de se résoudre par nom de
service par-delà les fichiers — l'edge dit `MQTT_HOST=mosquitto` sans savoir
où tourne le broker.

| Path | Type | Notes |
| --- | --- | --- |
| `apps/excubia-server/docker-compose.yml` | Compose | 4 services : `postgres` (TimescaleDB), `mosquitto`, `minio`, `backend` |
| `apps/excubia-server/deploy/mosquitto.conf` | Config | Broker anonyme 1883 + WS 9001 |
| `apps/excubia-dashboard/docker-compose.yml` | Compose | `frontend` (nginx) |
| `apps/excubia-edge/docker-compose.yml` | Compose | `edge` seul — **le broker n'est plus ici** |
| `apps/excubia-ml/docker-compose.yml` | Compose | sidecar de scoring, délibérément hors du `depends_on` du backend |
| `apps/*/.env.example` | Documentation | un par application |

> `docker network create excubia-network` est requis une fois : les cinq
> composes le déclarent `external`. `scripts/demo-up.sh` et `dev-up.sh` le font.

**Explicitly not in this compose** (per audit finding BV-9):
- `redis` — declared in backend `package.json` (`bullmq`) but zero code imports it. Would be dead infra.
- `grafana` — deployed previously but never wired to a data source. Removed.
- `mobile` — Expo/React Native runs on a phone, not in Docker.

### 2.7 `scripts/`

| Path | Type | Notes |
| --- | --- | --- |
| `start-excubia.sh` | Dev orchestration | Brings up Docker, opens SSH tunnel, starts backend + dashboard. Env-driven (Phase 0). |
| `start-tunnel.sh` | Dev orchestration | Just the SSH tunnel. Env-driven (Phase 0). |

### 2.8 `docs/`

| Path | Type | Status |
| --- | --- | --- |
| `engineering-rules.md` | Active source of truth | Current |
| `audit-2026-05-20.md` | Active findings ledger | Current |
| `repository-map-2026-05-20.md` | This doc | Current |
| `PROD_AUDIT_2026-05-12.md` | Stale audit | Predates the rules doc and the canonical audit |
| `PROJECT_ANALYSIS_2026-05-12.md` | Stale analysis | Same |

---

## 3. Technology inventory

| App | Runtime | Language | Framework | Build | Package mgr | Notable libs |
| --- | --- | --- | --- | --- | --- | --- |
| `excubia-server` | Node 20+ | TypeScript | NestJS 11 | `nest build` (tsc) | npm | Prisma 6, mqtt, socket.io, minio, bullmq, joi, bcrypt, @nestjs/{config,jwt,schedule,websockets} |
| `excubia-dashboard` | Browser (ES2023) | TypeScript | React 19 + Vite 8 | `vite build` | npm | recharts, jsPDF, xlsx, react-router-dom, socket.io-client, @headlessui/react, lucide-react, tailwindcss 4 |
| `excubia-mobile` | Expo 54 (RN 0.81) | TypeScript | React Native | Expo Metro | npm | expo-camera, expo-av, expo-image-picker, expo-notifications, socket.io-client, react-native-web |
| `excubia-edge` | Python 3.11+ | Python | FastAPI | `python -m py_compile` (CI smoke) | none committed (no `requirements.txt`) | paho-mqtt, opencv (cv2), psutil, requests |

**Infrastructure:**

| Service | Image | Port | Purpose | Owner |
| --- | --- | --- | --- | --- |
| Postgres + TimescaleDB | `timescale/timescaledb:latest-pg16` | 5432 | Primary DB | server |
| Redis | `redis:7-alpine` | 6379 | Listed in deps via `bullmq`, **not connected to anywhere in code** | unclear / dead |
| Mosquitto | `eclipse-mosquitto:2` | 1883 (MQTT), 9001 (WS) | Local MQTT broker (used in dev; production uses the per-Jetson local broker) | server (consumer), edge (publisher) |
| MinIO | `minio/minio` | 9000, 9090 | Object storage | server |
| Grafana | `grafana/grafana` | 3000 | **Not wired up** in any code we found — no dashboards committed | unclear / dead |

> **Boundary observation:** Redis (via bullmq) and Grafana are deployed but **no code currently connects to them**. Either future-use placeholders or dead infra. Worth confirming with the team.

---

## 4. Dependency inventory

### 4.1 NPM dependencies — server (17 prod)

| Dep | Purpose | Boundary role |
| --- | --- | --- |
| `@nestjs/{common,core,platform-express,platform-socket.io,websockets,jwt,schedule,config}` | Framework | internal |
| `@prisma/client`, `prisma` | DB ORM | **owns domain types** |
| `bcrypt` | Hashing | unused so far (Phase 1) |
| `bullmq` | Queue | unused so far (Redis is up but no producers/consumers) |
| `joi` | Env validation | Phase 0 |
| `minio` | Object storage client | boundary to MinIO |
| `mqtt` | MQTT client | boundary to broker |
| `reflect-metadata`, `rxjs` | Framework runtime | internal |
| `socket.io` | WS server | boundary to clients |

### 4.2 NPM dependencies — dashboard (10 prod)

| Dep | Purpose | Boundary role |
| --- | --- | --- |
| `react`, `react-dom` | View | internal |
| `react-router-dom` | Routing | **unused** — installed but `App.tsx` uses `useState<'page'\|…>` routing |
| `socket.io-client` | WS client | boundary to server |
| `@headlessui/react`, `lucide-react`, `recharts` | UI | internal |
| `jspdf`, `jspdf-autotable`, `xlsx` | Export | internal |

### 4.3 NPM dependencies — mobile (11 prod)

| Dep | Purpose | Boundary role |
| --- | --- | --- |
| `expo`, `expo-{av,camera,image-picker,notifications,status-bar}` | Native | internal |
| `react`, `react-dom`, `react-native`, `react-native-web` | View | internal |
| `socket.io-client` | WS client | boundary to server |

### 4.4 Python imports — edge

| Import | Purpose | Boundary role |
| --- | --- | --- |
| `fastapi`, `fastapi.middleware.cors`, `fastapi.responses` | HTTP server | boundary to clients (browsers, mobile, backend) |
| `paho.mqtt.client` | MQTT client | boundary to local broker |
| `cv2` (OpenCV) | Vision | sensor |
| `requests` | HTTP client | **boundary to backend** (see §5.3) |
| `psutil`, `socket`, `subprocess`, `os`, `json`, `pathlib`, `threading`, `time`, `sys` | Stdlib / system | internal |

> **No Python `requirements.txt` or `pyproject.toml` is committed.** The edge install relies on whatever is on the Jetson. This is a deployment-reproducibility risk and a separation blocker.

---

## 5. Runtime cross-project dependency report

> "Runtime cross-project" = component A talks to component B *while running*, across the network or filesystem. Distinct from "build-time" (= import statements in source).

### 5.1 Documented data flow (per `README.md`)

```
SENSORS  →  JETSON EDGE  →  NESTJS SERVER  →  CLIENTS
PZEM        FastAPI        REST + MQTT       React Web
ADXL345     OCR            Prisma + Postgres React Native
DS18B20     MQTT publish   Cron escalation   Socket.IO
USB cams    Heartbeat 30s  MinIO storage
```

A clean 3-layer pipeline. Each layer talks to the next.

### 5.2 Actual runtime graph

```
                                      ┌─────────────────────────────────────┐
                                      ↓                                     │
                                   ┌──────┐                                 │
              ┌─ REST/WS → server ─┤  WEB │                                 │
              │                    │ DASH │                                 │
              │                    └──┬───┘                                 │
              │                       │                                     │
              │                       │ HTTP GET /api/cameras               │
              │                       │ HTTP <video> stream                 │
              │                       │ (port 8080)                         │
              │                       ↓                                     │
NESTJS  ←─ MQTT publish (1883) ──  JETSON  ─┐                               │
SERVER  ──→ HTTP GET /machines ───  EDGE   │ ALSO talks back via HTTP       │
        ──→ HTTP POST /register   (8080)   │ to NESTJS at :3001 (/machines, │
                                            │ /machines/register)            │
              ↑                       ↑    │                                │
              │                       │    └──→ NESTJS server               │
              │                       │                                     │
              │                       │ HTTP GET /api/cameras               │
              │                       │ HTTP <video> stream                 │
              │                       │ (port 8080)                         │
              │                    ┌──┴───┐                                 │
              └─ REST/WS → server ─┤MOBILE│                                 │
                                   └──────┘                                 │
                                      ↑                                     │
                                      └─────────────────────────────────────┘
```

Six channels, not the three shown in the README.

### 5.3 Channel inventory with evidence

| # | Source | Sink | Protocol | Evidence | Documented? |
| --- | --- | --- | --- | --- | --- |
| **A** | dashboard | server | HTTP (REST) | `apps/excubia-dashboard/src/App.tsx:60` (`API`); 39 inline `api.*()` calls per audit | ✅ |
| **B** | dashboard | server | WebSocket (Socket.IO) | `App.tsx:357-407` — `socket.on('machine:update'/'event:new'/'ticket:new'/'ticket:update'/'escalation:triggered'/'wake:pending'/'wake:done')` | ✅ |
| **C** | mobile | server | HTTP (REST) | `apps/excubia-mobile/App.tsx:7` (`API`); inline `api.*()` calls | ✅ |
| **D** | mobile | server | WebSocket (Socket.IO) | `App.tsx:130-175` — `socket.on('ticket:*', 'wake:*:zone')`, `socket.emit('join:zone', …)` | ✅ |
| **E** | edge | server | MQTT publish | `apps/excubia-edge/dashboard/app.py:664,821` (`excubia/machines/{name}/vision`), `:943` (`excubia/jetsons/{id}/heartbeat`) | ✅ |
| **F** | server | broker | MQTT subscribe | `apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts:28` (`excubia/#`) | ✅ |
| **G** | edge | server | HTTP (REST) | `app.py:109,207,502` (`GET /machines`), `:223` (`POST /machines/register`) | ⚠️ **Undocumented** |
| **H** | **dashboard** | **edge** | **HTTP direct** | `App.tsx:3415` (`fetch('http://${jetsonIp}:8080/api/cameras')`), `:4823` (`<a href="http://${config.jetsonIp}:8080">`) | ❌ **Undocumented** |
| **I** | **mobile** | **edge** | **HTTP direct** | `App.tsx:831` (camera fetch), `:880` (video `<source>` URL) | ❌ **Undocumented** |
| **J** | edge config UI | edge | HTTP (REST, self) | `apps/excubia-edge/dashboard/config.html` calls `/api/{config,register,scan/hardware,cameras,…}` on its own FastAPI | ✅ (internal) |
| **K** | server | MinIO | HTTP/S3 | `src/upload/upload.service.ts` | ✅ |
| **L** | server | Postgres | TCP (Prisma) | `src/prisma/prisma.service.ts` | ✅ |
| **M** | server | bullmq → Redis | TCP | `package.json` lists `bullmq`; no producers/consumers in src | ⚠️ Dead wire |
| **N** | client (browser) | Grafana | HTTP | Grafana exposed on :3000, no link from any app | ⚠️ Dead wire |

**The three undocumented channels (G, H, I) are the real boundary surprises.**

- **G** means the edge cannot bootstrap without the backend up — every Jetson polls the backend for machine config. The README architecture pretends this is one-way.
- **H + I** means the architecture is *not* "edge → backend → clients" but a 4-edge graph where clients talk to *every* edge component. The clients need network-level reach to every Jetson IP. This breaks the multi-tenant story (any technician on the LAN can hit any Jetson admin UI directly).

---

## 6. Build-time cross-project dependency report

| Direction | Status |
| --- | --- |
| dashboard → server | **None** (no imports) |
| dashboard → mobile | **None** |
| dashboard → edge | **None** |
| mobile → server | **None** |
| mobile → dashboard | **None** |
| mobile → edge | **None** |
| server → dashboard | **None** |
| server → mobile | **None** |
| server → edge | **None** |
| edge → server | **None** (Python cannot import TypeScript anyway) |
| edge → edge | local: `app.py` imports `camera_stream`, `config`, `logger`; `config.html` is served by `app.py` |
| server → server | normal NestJS module imports |
| dashboard → dashboard | one file (`App.tsx` imports `config.ts`) |
| mobile → mobile | one file (`App.tsx` imports `config.ts`) |

**Zero TypeScript path aliases.** `tsconfig.json` files have no `paths:` mapping anywhere. No `npm workspaces`, no `pnpm-workspace.yaml`, no `nx.json`, no `turbo.json`, no `lerna.json`.

**Build-time isolation is total.** Each app could be lifted out of the monorepo today without a single import breaking. That's an unusual property in a monorepo of this size and is a real asset for future separation.

---

## 7. Domain ownership map

> "Ownership" = where the canonical truth lives. "Coupling" = how many other places have to mirror it.

| Concept | Canonical owner | Mirrored in | Coupling | Risk |
| --- | --- | --- | --- | --- |
| `Machine` | `prisma/schema.prisma:127` | `dashboard/src/App.tsx:11`, `mobile/App.tsx:14` | **3-way duplicate** | Schema drift |
| `Ticket` (aka `RepairOrder`) | `prisma/schema.prisma:179` | `dashboard/src/App.tsx:35`, `mobile/App.tsx:23` | **3-way duplicate** | Drift + naming violation §1.3 |
| `User` (aka `Technician`) | `prisma/schema.prisma:110` | `dashboard/src/App.tsx:32`, `mobile/App.tsx:13` | **3-way duplicate** | Drift + naming violation §1.3 |
| `Event` | `prisma/schema.prisma:166` | `dashboard/src/App.tsx:40` | 2-way duplicate | Drift |
| `EscalationRule` / `EscalationLevel` | `prisma/schema.prisma:226/239` | `dashboard/src/App.tsx:43/46` | 2-way duplicate | Drift |
| `PlannedStop` | `prisma/schema.prisma:312` | `dashboard/src/App.tsx:49` | 2-way duplicate | Drift |
| `KnowledgeBase` (entry) | `prisma/schema.prisma:326` | `dashboard/src/App.tsx:52` (as `KnowledgeEntry`) | 2-way duplicate + rename | Drift |
| `JetsonHeartbeat` | `prisma/schema.prisma:345` | server only | clean | ✅ |
| `MQTT topic schema` (`excubia/machines/{id}/{sensor}`, `excubia/jetsons/{id}/heartbeat`) | **shared between server + edge** — no single owner | server gateway, edge OCR worker (× 2 duplicated copies), edge heartbeat worker | **>3 string literal copies** | Silent drift |
| `Sensor payload shapes` (current, vibration, tower, vision, fusion) | **shared between edge (publisher) + server (consumer)** | edge publishers in `app.py`; server handlers in `mqtt-gateway.service.ts` (typed as `any`) | **No type contract anywhere** | Silent drift |
| `Socket.IO event names` (`machine:update`, `event:new`, `ticket:new`, `ticket:update`, `escalation:triggered`, `wake:pending`, `wake:done`, `wake:pending:zone`, `wake:done:zone`, `join:zone`) | **shared between server + dashboard + mobile** | server gateway emits, frontends subscribe | **3-way string literal duplication** | Silent drift on rename |
| `Jetson HTTP API` (`/api/cameras`, `/api/config`, `/api/register`, `/api/scan/hardware`, `/api/network`, `/api/system`, `/api/restart`, `/video?device=…`) | edge | called by edge's own HTML + dashboard + mobile | 3 consumers, undocumented | High |
| `feedbackType` enum (`TRUE_POSITIVE` / `FALSE_POSITIVE_SENSOR` / …) | `prisma/schema.prisma` (`FeedbackType`) | dashboard inline, mobile inline | 3-way duplicate | Drift |
| `learningMode` enum (`SHADOW` / `VALIDATION` / `ACTIVE`) | `prisma/schema.prisma:17` | dashboard inline strings | 2-way | Drift |
| Auth: JWT token | server issues | dashboard `localStorage`, mobile `useState` | clean signature, **drifted storage strategy** | Audit C9 |

---

## 8. Boundary observations & risks

### 8.1 Boundary violations (architecture vs. reality)

| # | Violation | Impact |
| --- | --- | --- |
| **BV-1** | Dashboard and mobile bypass the backend to call the edge directly (channels H, I). | Architecture diagram lies. Multi-Jetson deployments require every client to reach every Jetson IP. Security: any LAN user reaches the Jetson admin UI. |
| **BV-2** | Edge polls the backend (channel G). | Edge cannot start cleanly without backend; reverses the documented "edge feeds backend" direction. Creates an undocumented circular runtime dependency. |
| **BV-3** | MQTT topic format is duplicated in 3+ places with no shared source. | Any rename silently breaks subscribers. Tests can't validate. |
| **BV-4** | Socket.IO event names duplicated across 3 apps. | Same risk class as BV-3 but for WebSocket. |
| **BV-5** | Sensor payload shapes typed as `any` on server, untyped on edge. | Field rename or removal is invisible at compile time. |
| **BV-6** | Domain types (`Machine`, `Ticket`, etc.) re-declared in every TypeScript app. | Schema drift across apps; canonical Prisma model is invisible to frontends. |
| **BV-7** | Frontend asset (`config.html`, 838 lines) lives inside a Python app. | Frontend concerns colocated with backend; can't run dashboard tooling (Vite, ESLint, TypeScript) on it. |
| **BV-8** | Domain vocabulary violation (`tickets` instead of `repairOrder`). | Locked-in cross-app rename cost grows over time. (Audit C3, Phase 2.) |
| **BV-9** | Dead infra wires (Redis/bullmq, Grafana) deployed but unused. | Operational confusion; ports occupied; nothing to scrape/queue. |
| **BV-10** | `docker-compose.yml.save` + missing `display.html` + missing `sensors/` + missing `docs/{handover,architecture,api,runbooks}/` referenced in README. | Documentation drift; new contributors look for things that don't exist. |

### 8.2 Hidden dependencies (a contributor would not see by reading the file tree)

1. The dashboard's camera viewer depends on each Jetson being directly reachable. Network topology = product feature.
2. The mobile app's video stream URL is constructed client-side from `machine.config.jetsonIp` returned by the backend — a join the backend doesn't know it's serving.
3. The server keeps a *per-process in-memory* ticket-creation lock (`ticketLock: Record<string, number>` in `mqtt-gateway.service.ts:8`). Running a second backend replica produces duplicate tickets.
4. The edge process needs `~/excubia-edge/config.json` to exist on disk and be writable; without it, `load_config()` returns the schema defaults and the Jetson appears unregistered.
5. The SSH tunnel from the dev machine to `192.168.10.13:1883` (now env-overridable but still defaulting there) is a hard prerequisite for the backend to receive any MQTT traffic in dev.

### 8.3 Accidental coupling

- The `tickets/tickets.service.ts:83-114` resolve method writes to the `KnowledgeBase` table — a cross-domain side effect (`tickets` writing to `knowledge`).
- The MQTT gateway creates tickets, triggers escalation, *and* emits WebSocket — three domains funneled into a single boundary adapter (audit C5).
- `machines.service.ts` owns CRUD, heartbeat health, learning mode, *and* sleep/wake state — four sub-domains in one service.

These are code-quality findings (already in the audit) that also constitute boundary problems: each one is glue that would have to be cut before the domain it touches could be extracted.

---

## 9. Current structure vs. recommended structure

### 9.1 Current structure (factual)

```
excubia/
├── apps/
│   ├── excubia-server/      (NestJS, Prisma — owns DB schema)
│   ├── excubia-dashboard/   (React/Vite SPA — 5053-line App.tsx)
│   ├── excubia-mobile/      (Expo/RN — 1316-line App.tsx)
│   └── excubia-edge/
│       └── dashboard/        (FastAPI app + HTML config UI + camera_stream)
├── deploy/                   (Docker Compose: 6 services — postgres, mosquitto, minio, backend, frontend, edge)
├── scripts/                  (2 bash scripts)
├── docs/                     (5 markdown files, 2 stale)
├── .github/workflows/        (1 CI workflow, 4 jobs)
└── (no shared/, no packages/, no contracts/)
```

### 9.2 Recommended target structure (do not move files now)

> This is the **end-state** that the audit's refactor phases work toward. It is *not* a Phase 0/1 change. The recommended folder additions are listed in the order they would naturally appear, with the phase that introduces them.

```
excubia/
├── apps/                              [unchanged through Phase 4]
│   ├── excubia-server/
│   ├── excubia-dashboard/
│   ├── excubia-mobile/
│   └── excubia-edge/
│       ├── dashboard/                 [Phase 6 — Python package layout]
│       ├── sensors/                   [Phase 6 — separate from HTTP layer]
│       └── ui/                        [Phase 6 — move config.html out of dashboard/]
│
├── packages/                          [INTRODUCED Phase 3 — shared layer]
│   ├── shared-types/                  [TS types generated from Prisma + manual sensor payload types]
│   │   ├── domain.ts                  [Machine, RepairOrder, Technician, Event, EscalationRule, …]
│   │   ├── mqtt-topics.ts             [excubia/machines/{id}/{sensorType}, excubia/jetsons/{id}/heartbeat]
│   │   ├── socket-events.ts           [machine:update, event:new, ticket:new, …]
│   │   └── sensor-payloads.ts         [CurrentReading, VibrationReading, TowerSignal, VisionResult, FusionPayload]
│   └── shared-types-python/           [mirrored — manual, CI-checked against TS]
│       └── mqtt_topics.py
│
├── deploy/                            [unified — replaces the old `infra/`]
├── scripts/                           [unchanged]
├── docs/
│   ├── engineering-rules.md
│   ├── audit-2026-05-20.md
│   ├── repository-map-2026-05-20.md   [this file]
│   ├── architecture/                  [new: ADRs, diagrams — Phase 8]
│   ├── runbooks/                      [new: deploy/rollback — Phase 8]
│   └── api/                           [new: OpenAPI export — Phase 4/8]
└── .github/workflows/                 [Phase 8 — split per app; add contract-drift check between packages/shared-types and Prisma]
```

**Why the target stops at `packages/` and not `libs/` or `tools/`.** Per engineering rule §8.2, abstractions must justify themselves. Today there is exactly one real shared concern: domain types + protocol constants. `packages/shared-types/` is the minimum viable shared layer. No `libs/`, no `tools/`, no `apps/excubia-shared/` until a *second* concrete reason exists.

---

## 10. Repository separation blockers

> For each application: what would have to be true before the `apps/<app>/` folder could be lifted into its own repository without breaking anything.

### 10.1 `excubia-server` — extraction blockers

| Blocker | Source | Phase to fix |
| --- | --- | --- |
| Owns Prisma schema that frontends informally depend on | `prisma/schema.prisma` is the only source for `Machine`/`Ticket`/`User`/`Event`/`EscalationRule`/… | Phase 3 (shared-types) |
| Emits Socket.IO events consumed by 2 apps with no shared contract | `mqtt-gateway/events.gateway.ts` | Phase 3 |
| Receives MQTT payloads with no schema validation | `mqtt-gateway.service.ts` handlers typed as `any` | Phase 3 + Phase 4 |
| HTTP API has no DTOs — frontends couple to whatever shape happens to come out | 11+ `@Body() data: any` | Phase 4 |
| In-memory `ticketLock` blocks multi-instance | `mqtt-gateway.service.ts:8` | Phase 7 |
| Hardcoded JWT secret (already env-extracted in Phase 0, but not rotated) | `.env`/`JWT_SECRET` | Phase 1 |
| Plaintext password column in DB | Migration history + `auth.service.ts:15` | Phase 1 |

**Standalone-readiness:** Possible after Phase 3. Server would publish `@excubia/shared-types` (or a private equivalent) for clients to consume.

### 10.2 `excubia-dashboard` — extraction blockers

| Blocker | Source | Phase |
| --- | --- | --- |
| Re-declares every domain type inline | `src/App.tsx:10-55` | Phase 3 |
| 5053-line `App.tsx` with no sub-structure | `src/App.tsx` | Phase 5 |
| Direct runtime dependency on Jetson IP at `:8080` (channel H) | `App.tsx:3415, 4823` | Phase 5+ (likely route via backend proxy) |
| JWT in `localStorage` (security debt, not extraction debt strictly, but coordinated with backend) | `App.tsx:267,…` | Phase 1 |
| 39 inline API calls — no service layer | `App.tsx` everywhere | Phase 5 |

**Standalone-readiness:** Possible after Phases 3 + 5. Could extract once it has its own `src/services/`, depends on `@excubia/shared-types`, and the Jetson direct-fetch is either kept (with a documented IP requirement) or routed via the backend.

### 10.3 `excubia-mobile` — extraction blockers

| Blocker | Source | Phase |
| --- | --- | --- |
| Re-declares domain types | `App.tsx:13-23` | Phase 3 |
| 1316-line monolith | `App.tsx` | Phase 5 |
| Direct runtime dependency on Jetson IP at `:8080` (channel I) | `App.tsx:831,880` | Phase 5+ |
| JWT in plain `useState` — lost on cold start | `App.tsx:84` | Phase 1 |
| Uses web API `navigator.mediaDevices.getUserMedia` for voice recording — will fail on native | `App.tsx:1138-1252` | independent bug, not extraction blocker but worth noting |

**Standalone-readiness:** Same as dashboard — Phase 3 + 5.

### 10.4 `excubia-edge` — extraction blockers

| Blocker | Source | Phase |
| --- | --- | --- |
| No `requirements.txt` / `pyproject.toml` committed | repo-wide | Phase 6 |
| Calls backend HTTP API at hardcoded(-ish) `:3001` and depends on its response shape | `app.py:109,207,223,502` | Phase 3 (typed contract) + Phase 6 |
| MQTT topic strings duplicated; the only edge consumer of "MQTT contract" is the edge itself | `app.py:664,821,943` | Phase 3 |
| `config.html` is a frontend artifact inside the Python app | `dashboard/config.html` | Phase 6 (move under `ui/` or `static/`) |
| `sys.path.insert("/home/hamdi/…")` + `~/excubia-edge/…` paths | `app.py:374` and Phase 0 leftovers | Phase 6 (proper package) |
| Duplicated `ocr_worker()` block | `app.py:544-662` and `701-819` | Phase 6 |

**Standalone-readiness:** Possible after Phase 6. Edge already has zero source dependency on other apps; the blockers are internal hygiene + a shared-types Python mirror for the MQTT contract.

### 10.5 `infra` — extraction blocker

| Blocker | Source | Phase |
| --- | --- | --- |
| Mosquitto + Postgres + MinIO + (dead) Redis/Grafana are co-deployed with no per-service Dockerfile or k8s manifests | `docker-compose.yml` | Phase 8 |
| Dev SSH tunnel script assumes one Jetson | `scripts/start-tunnel.sh` (env-driven now but default is one host) | Phase 7 |

`deploy/` (formerly `infra/`) is the easiest piece to extract — it has no source-code dependencies. A dedicated `excubia-infra` repo could host this on day one without code changes. **The reason not to extract yet:** small team, no benefit until there's a deployment pipeline that consumes it.

---

## 11. Risks (separation-focused)

| # | Risk | Likelihood | Blast radius | Phase to mitigate |
| --- | --- | --- | --- | --- |
| R-1 | Domain types drift between apps; frontend renders stale or broken pages on next schema change | **High** | All clients | Phase 3 |
| R-2 | MQTT topic rename silently breaks subscribers; symptom is missing events with no error | **High** | Sensor pipeline | Phase 3 |
| R-3 | Socket event rename silently breaks live updates | **Medium** | UX only | Phase 3 |
| R-4 | Dashboard/Mobile lose Jetson access because of network topology changes; no fallback path | **Medium** | Camera feature | Phase 5+ |
| R-5 | Backend down → edge can't bootstrap (calls `/machines` on init) | Medium | Cold-start failure | Phase 6 (cache last-known config locally) |
| R-6 | Splitting frontends prematurely (before Phase 3) requires re-doing every type declaration | **Certain if attempted** | Lost work | Don't split until Phase 3 |
| R-7 | Splitting server prematurely (before Phase 4) leaves frontends coupled to `any`-shaped payloads | Certain if attempted | Silent breakage | Don't split until Phase 4 |
| R-8 | Premature edge package extraction without shared MQTT contract → server-side breakage | Certain if attempted | Sensor pipeline | Don't split until Phase 3 |
| R-9 | Multi-Jetson rollout exposes the single-broker assumption | Medium | All sensor data | Phase 7 |
| R-10 | Treating Redis/bullmq/Grafana as "in use" when they aren't | Low | Wasted effort | Confirm with team; remove from `docker-compose.yml` if dead |

---

## 12. Where this map fits in the broader roadmap

This document is **not a new phase** — it is structural ground-truth that should be referenced by the audit's existing phases:

| Audit phase | What this map adds |
| --- | --- |
| Phase 0 (Safety net — done) | Confirmed: build-time isolation is total; configuration is now env-driven. No additional Phase 0 work implied. |
| Phase 1 (Security floor) | JWT and password fixes do not change boundaries; safe to proceed. |
| Phase 2 (Domain vocabulary) | Rename `tickets` → `repairOrders` is a 3-app + 1-schema rename; this map confirms there are exactly 4 sites (server module, Prisma model, dashboard inline type, mobile inline type) and no others. |
| **Phase 3 (Shared layer)** | **The gating phase for separation.** Should produce `packages/shared-types/{domain,mqtt-topics,socket-events,sensor-payloads}.ts` (plus a Python mirror). This map enumerates exactly what goes in each file (§7, §10). |
| Phase 4 (Backend de-monolithing) | DTOs land here. The accidental coupling listed in §8.3 gets cleaned up. |
| Phase 5 (Frontend de-monolithing) | After Phase 3, both frontends can import types instead of declaring them. Address channels H + I (Jetson direct fetch): either keep with documented network requirement, or route via backend. |
| Phase 6 (Edge cleanup) | Python package layout + `requirements.txt` + delete duplicated worker + move `config.html` out. |
| Phase 7 (Scalability) | Multi-Jetson broker topology + Redis-backed locks. Resolves R-9 + the in-memory `ticketLock`. |
| Phase 8 (Hygiene) | Where this map lives long-term. Update on every structural change. |

---

## 13. Recommendation for the next step

The single most valuable cross-cutting change before any further per-app refactor is **Phase 3 (shared types)**. Reasons:

1. It blocks all four extraction stories (§10.1–10.4).
2. It is the cheapest insurance against the schema-drift risk (R-1) that the rest of the refactor will rely on.
3. It can be done with zero application behavior change.
4. It directly enables Phase 5 (frontends import instead of declaring) and Phase 4 (DTOs can be generated from the shared types).

Phase 1 (security) and Phase 2 (rename) remain ordered ahead of Phase 3 in the audit roadmap *for safety reasons* (Phase 1 unblocks production; Phase 2 prevents Phase 3 from baking in the wrong vocabulary). Nothing in this map changes that ordering.

---

_End of repository map. Read-only; no files moved, renamed, or refactored._

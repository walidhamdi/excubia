# EXCUBIA — Engineering Rules & Implementation Standards

> **Single Source of Truth** for all engineering decisions across the Excubia codebase.
> Every refactor, every implementation, every architectural choice MUST respect these standards.

**Scope:** `excubia-server` (NestJS), `excubia-dashboard` (React + Vite), `excubia-mobile` (React Native / Expo), `excubia-edge` (FastAPI / Python).

**Status:** Active — règles revues 2026-05-20, **registre des constats
réévalué le 2026-09-21** (§ blocants de production ci-dessous)

---

## 0. How to Use This Document

- This document is the **canonical reference** for naming, structure, architecture, and refactoring decisions.
- When a rule conflicts with existing code, the rule wins — document the inconsistency and propose a progressive correction.
- When in doubt, optimize for **clarity, predictability, and small-team productivity**.
- Do not add complexity, abstractions, or patterns that are not required by an actual present-day problem.

---

## 1. Naming Conventions

### 1.1 General Rule — Clarity Over Brevity

**MANDATORY:** Names must be **descriptive and self-explanatory**.
Long, clear names are always preferred over short, ambiguous ones.
Code should read like prose — comments should rarely be needed to explain *what* a variable holds.

#### Forbidden (ambiguous / generic)

```
data, item, temp, val, obj, arr, res, info, x, y, test,
e, err, ev, cb, fn, util, helper, manager, handler
```

#### Required (descriptive / domain-aware)

```
authenticatedUserProfile
pendingRepairOrders
machineDiagnosticResults
repairWorkflowExecutionResult
currentAuthenticatedTechnician
selectedRepairOrderIdentifier
machineHealthMonitoringResult
escalationDelayInMinutes
mqttHeartbeatPayload
```

### 1.2 Casing Rules

| Element                              | Convention      | Example                                  |
| ------------------------------------ | --------------- | ---------------------------------------- |
| Variables                            | `camelCase`     | `repairOrderStatus`                      |
| Functions / methods                  | `camelCase`     | `fetchMachineDiagnostics`                |
| React hooks                          | `camelCase`     | `useRepairWorkflow`                      |
| Object properties                    | `camelCase`     | `{ machineSerialNumber: '...' }`         |
| Service instances                    | `camelCase`     | `repairOrdersService`                    |
| Classes / NestJS providers           | `PascalCase`    | `RepairOrdersService`                    |
| React / RN components                | `PascalCase`    | `MachineStatusModal`                     |
| TypeScript types / interfaces        | `PascalCase`    | `RepairOrder`, `MachineDiagnostic`       |
| Constants (true compile-time consts) | `UPPER_SNAKE`   | `MAX_ESCALATION_RETRIES`                 |
| Environment variables                | `UPPER_SNAKE`   | `MQTT_BROKER_URL`                        |
| Enums                                | `PascalCase`    | `RepairStatus.PENDING`                   |
| Database tables (Prisma)             | `PascalCase`    | `RepairOrder`                            |
| Database columns                     | `camelCase`     | `createdAt`, `machineId`                 |
| MQTT topics                          | `kebab-case`    | `excubia/machines/{id}/vibration`        |

### 1.3 Domain Vocabulary (Required Glossary)

Use **only** these canonical terms — do not invent synonyms.

| Canonical          | Do NOT use                          |
| ------------------ | ----------------------------------- |
| `machine`          | device, equipment, asset            |
| `repairOrder`      | ticket, intervention, task, job     |
| `technician`       | user, operator, agent (for repairs) |
| `diagnostic`       | check, scan, inspection             |
| `escalation`       | notification, alarm-bump            |
| `learningMode`     | phase, stage, state                 |
| `jetson` / `edge`  | gateway, box, device                |

---

## 2. File & Folder Naming

### 2.1 Frontend (`excubia-dashboard`, `excubia-mobile`)

| Type                          | Convention                     | Example                            |
| ----------------------------- | ------------------------------ | ---------------------------------- |
| Component file                | `PascalCase.tsx`               | `RepairCard.tsx`                   |
| Hook file                     | `useCamelCase.ts`              | `useAuthentication.ts`             |
| Utility file                  | `camelCase.ts` (verb-first)    | `calculateRepairDuration.ts`       |
| Type-only file                | `camelCase.types.ts`           | `repairOrder.types.ts`             |
| Constant file                 | `camelCase.constants.ts`       | `escalation.constants.ts`          |
| Test file                     | `<source>.test.ts(x)`          | `RepairCard.test.tsx`              |
| Style file                    | `<Component>.module.css`       | `RepairCard.module.css`            |

### 2.2 Backend (`excubia-server` — NestJS)

| Type             | Convention                          | Example                              |
| ---------------- | ----------------------------------- | ------------------------------------ |
| Module           | `kebab-case.module.ts`              | `repair-orders.module.ts`            |
| Controller       | `kebab-case.controller.ts`          | `repair-orders.controller.ts`        |
| Service          | `kebab-case.service.ts`             | `machine-diagnostics.service.ts`     |
| DTO              | `verb-noun.dto.ts`                  | `create-repair-order.dto.ts`        |
| Entity / model   | `kebab-case.entity.ts`              | `repair-order.entity.ts`             |
| Guard            | `kebab-case.guard.ts`               | `jwt-auth.guard.ts`                  |
| Interceptor      | `kebab-case.interceptor.ts`         | `logging.interceptor.ts`             |
| Pipe             | `kebab-case.pipe.ts`                | `parse-uuid.pipe.ts`                 |

### 2.3 Edge (`excubia-edge` — Python)

| Type             | Convention                  | Example                          |
| ---------------- | --------------------------- | -------------------------------- |
| Module / file    | `snake_case.py`             | `mqtt_publisher.py`              |
| Class            | `PascalCase`                | `class CurrentSensorReader:`     |
| Function / var   | `snake_case`                | `read_current_amperage()`        |
| Constant         | `UPPER_SNAKE`               | `HEARTBEAT_INTERVAL_SECONDS`     |

### 2.4 Folder Structure Principles

- Group by **domain feature first**, not by technical type.
  - ✅ `src/repair-orders/{controller,service,dto}`
  - ❌ `src/controllers/`, `src/services/`, `src/dtos/` (cross-cutting buckets)
- Keep folder depth shallow — **3 levels deep is the soft limit**, 4 the hard limit.
- Co-locate tests next to source files unless a dedicated `test/` folder already exists.

---

## 3. Code Clarity Rules

### 3.1 Prioritize

- Readability over cleverness
- Maintainability over compactness
- Explicitness over implicit magic
- Predictability over flexibility

### 3.2 Avoid

- Overly clever one-liners and nested ternaries
- Compressed expressions that hide intent
- Hidden side effects inside getters or constructors
- Deeply nested logic (>3 levels)
- Magic numbers and string literals (extract to named constants)
- Cryptic short names
- Unnecessary indirection layers
- Premature abstractions

### 3.3 Prefer

- **Early returns** over deep `if/else` pyramids
- **Explicit conditions** (`if (orders.length === 0)` over `if (!orders.length)`)
- **Descriptive helper functions** when a block needs a comment to explain itself
- **Self-documenting code** — the right name eliminates the need for a comment
- **Predictable data flow** — top-down, no spooky action at a distance
- **Readable conditionals** — extract complex booleans into named variables

### 3.4 Comments

- **Default: no comments.** Well-named code does not need them.
- Write a comment **only** when explaining the *why* of a non-obvious decision, constraint, or workaround.
- Never write comments that describe *what* the next line does.
- Never reference issue numbers, PRs, or "added by X" in comments.

---

## 4. Function Rules

A function MUST:

- Have a **single, well-defined responsibility**
- Be clearly named (verb + object: `fetchMachineDiagnostics`, `calculateEscalationDelay`)
- Stay focused — if it grows past ~40 lines or mixes concerns, **extract**
- Avoid hidden mutations of its arguments
- Have predictable side effects (or none)

### When to extract

- A block needs a comment to explain itself → extract and name it
- A conditional has more than two operators → extract to a named boolean
- A loop body is non-trivial → extract the body to a function

### When NOT to extract

- Do **not** split trivial logic into a function just for "purity"
- Do **not** create one-line wrappers that add no clarity
- Do **not** abstract until there are at least 2–3 real call sites

---

## 5. Component Rules (React / React Native)

### 5.1 Responsibilities

A component should:

- Have **one clear responsibility** (render this view, manage this small piece of state)
- Keep JSX readable — if the return block doesn't fit on a screen, split it
- Separate **business logic** from **rendering**

### 5.2 Move out of components

| What                                      | Where it goes                              |
| ----------------------------------------- | ------------------------------------------ |
| API calls / fetch logic                   | `src/services/` (e.g. `repairOrders.service.ts`) |
| Reusable stateful logic                   | `src/hooks/` (e.g. `useRepairWorkflow.ts`) |
| Constants and enums                       | `src/constants/`                           |
| Types and interfaces                      | Co-located `.types.ts` or `src/types/`     |
| Pure helpers (formatters, calculators)    | `src/utils/`                               |

### 5.3 App.tsx must stay minimal

`App.tsx` is a **shell**:

- Router setup
- Global providers
- Top-level layout
- **No business logic, no fetching, no domain-specific rendering**

### 5.4 Avoid

- Over-componentization (a 4-line component used in one place)
- Wrapper components that only forward props
- Massive JSX blocks (>100 lines of return)
- Deeply nested conditional rendering (use early returns + sub-components)
- Mixing data fetching with rendering in the same component (prefer hooks)

---

## 6. Backend Rules (NestJS — `excubia-server`)

### 6.1 Controller

- **Thin.** Parses input, calls service, returns response.
- **No business logic.** No DB access. No external I/O.
- Use DTOs + `class-validator` for input validation.
- Document with appropriate HTTP semantics (status codes, verbs).

### 6.2 Service

- Contains the **business logic** for one bounded domain.
- One service per domain concern — do not merge `RepairOrdersService` with `MachineDiagnosticsService`.
- Avoid giant services: if it grows past ~300 lines or mixes concerns, split by sub-domain.
- All DB access goes through Prisma (or the project's chosen client) within the service layer.

### 6.3 Module boundaries

- A module owns its services, controllers, DTOs, and entities.
- Cross-module dependencies go through **public service interfaces**, never direct repository access.
- No circular module dependencies.

### 6.4 Avoid

- Duplicated database queries across services — extract a repository method
- Business logic in guards, interceptors, or pipes
- Leaking domain types across module boundaries without a clear contract
- Manual transaction handling spread across multiple services

---

## 7. State Management Rules

### 7.1 Prefer

- **Local component state** whenever possible
- **Scoped providers / contexts** for cross-cutting concerns (auth, theme, current technician)
- **Server state** managed by a dedicated library (React Query / TanStack Query / SWR) — never hand-rolled cache via `useEffect`
- **Predictable, top-down data flow**

### 7.2 Avoid

- Unnecessary global state (Redux/Zustand store for what could be local state)
- Excessive prop drilling (>3 levels → consider context)
- Duplicated state between parent and child (single source of truth)
- Hidden mutations of state objects
- Mixing server cache with client UI state in the same store

---

## 8. Architecture Rules

### 8.1 Optimize for

- Simplicity
- Maintainability
- Scalability **without** unnecessary complexity
- Small-team productivity (1–5 engineers)
- Low operational overhead

### 8.2 Avoid

- Premature microservices (the system is a 3-layer monolith for a reason)
- Unnecessary abstractions and interfaces with only one implementation
- Excessive shared libraries (only extract when ≥2 apps need it)
- Enterprise patterns (CQRS, event sourcing, hexagonal layers) **unless** a concrete problem justifies them
- Architecture driven by trends rather than real, present-day needs

### 8.3 Every abstraction must justify itself

Before introducing an abstraction, answer:

1. What real, present-day problem does this solve?
2. Are there ≥2 concrete call sites today?
3. Does it reduce complexity, or just move it elsewhere?
4. Could a simpler approach work?

If any answer is shaky, **don't introduce the abstraction**.

---

## 9. Refactoring Rules

### 9.1 Refactoring must

- **Preserve behavior** (no functional changes mixed in)
- Happen **incrementally** — small, focused commits
- Be **testable** — keep or add coverage as you go
- Stay **scoped** — do not pile unrelated cleanups into the same change

### 9.2 Process before changing code

1. **Understand** the existing behavior — read it, run it, write a test if missing.
2. **Explain** the issue (or improvement opportunity).
3. **Explain** the impact (callers affected, edge cases, risk).
4. **Propose** the fix.
5. **Implement** progressively — one logical change per commit.

### 9.3 Risky operations require explicit authorization

- Renaming public APIs, env vars, DB columns
- Changing module boundaries
- Touching migration files
- Modifying CI/CD or infra config

---

## 10. Documentation Rules

### 10.1 Generate and maintain docs for

- Architecture (high-level diagrams + decision records)
- Module responsibilities (one paragraph per module)
- Environment variables (purpose, default, required/optional)
- Deployment flows (commands, prerequisites, rollback)
- API boundaries (endpoints, request/response shapes)
- Shared contracts (DTOs, MQTT topic payloads, event schemas)
- Repository structure (folder map)
- Engineering conventions (this document)

### 10.2 Documentation must be

- **Concise** — every paragraph earns its place
- **Useful** — answers a real question someone has
- **Maintainable** — updated whenever the code changes
- **Practical** — examples, commands, copy-paste-ready snippets

### 10.3 Avoid

- Bloated docs that restate the obvious
- Auto-generated walls of text no one reads
- Out-of-date examples
- Tutorials for features that don't exist yet

---

## 11. Inconsistency Tracking

When a deviation from these rules is found in existing code:

1. **Document it** in a section below (or in a tracked issue).
2. **Propose a correction** (the smallest change that aligns with the rule).
3. **Normalize progressively** — do not block feature work on a stylistic sweep.
4. Update this document if the rule itself needs refining.

### Known inconsistencies (audit 2026-05-20)

A full audit was conducted on 2026-05-20. Detailed findings, severity, and the refactor roadmap live in [audit-2026-05-20.md](./audit-2026-05-20.md). Summary below — see the audit report for file paths, line numbers, and impact analysis on every finding.

**Total findings: 123 (11 critical · 40 high · 48 medium · 24 low).**

#### Production blockers (Critical)

> **Réévalué le 2026-09-21, mesures à l'appui.** Ce tableau est resté seize
> semaines dans la « référence courante » en affirmant que trois bugs corrigés
> bloquaient la production. Un document de référence qui décrit des problèmes
> résolus coûte plus cher qu'un document absent : on cesse de le lire, donc on
> cesse aussi de lire ce qu'il dit de vrai. **Sept des onze sont résolus.**

| # | Portée | Règle | Constat | État (2026-09-21) |
| --- | --- | --- | --- | --- |
| C1 | `auth.service.ts` | security floor | Comparaison de mot de passe en clair | **RÉSOLU** — bcrypt de bout en bout, `DUMMY_HASH` contre l'attaque temporelle, remontée de coût via `needsRehash` |
| C2 | `auth.module.ts` | §10 | Secret JWT codé en dur | **RÉSOLU** — `configService.get('jwt.secret')`, plus `issuer`/`audience` exigés à la vérification |
| C3 | `src/tickets/` + clients | §1.3 | `ticket` au lieu de `repairOrder` | **RÉSOLU** — `src/repair-orders/`. Subsistent volontairement : le contrôleur `/tickets` de compatibilité, les identifiants `ticket:*` et la double émission socket |
| C4 | `escalation.service.ts` | §6.2 | Un service pour 9 sous-domaines | **OUVERT** — 554 lignes, *plus* qu'aux 465 du constat. Le temps d'arrêt a bien été extrait vers `src/downtime/` ; le reste non |
| C5 | `mqtt-gateway.service.ts` | §6.4 | Création d'ordre dans un gestionnaire MQTT | **OUVERT** — 801 lignes. `createAutoTicket` y est toujours |
| C6 | `dashboard/src/App.tsx` | §5.3 | Tout le tableau de bord en un fichier | **RÉSOLU** — 891 lignes contre 5 053, soit −82 % |
| C7 | `dashboard/src/` | §5.2 | Pas de découpage en dossiers | **RÉSOLU** — `components/ pages/ services/ types/ constants/ contexts/ utils/` (pas de `hooks/` : les hooks vivent dans `contexts/`) |
| C8 | `mobile/App.tsx` | §5.3 | Toute l'app mobile en un fichier | **RÉSOLU** — 133 lignes contre 1 316 |
| C9 | `mobile/App.tsx:7,84` | §10 + sécurité | URL codée en dur + JWT dans `useState` | **RÉSOLU en partie** — l'URL vient de `EXPO_PUBLIC_API_URL`. La session reste **en mémoire, et c'est assumé** : un jeton jamais écrit sur disque ne peut pas y être volé ; le coût est une reconnexion au démarrage à froid |
| C10 | MQTT, scripts | §8 | IP Jetson unique codée en dur | **RÉSOLU en partie** — le défaut MQTT est `localhost`, `start-excubia.sh` ne tunnelle plus. Le serveur reste mono-broker |
| C11 | dépôt entier | §10 | Secrets codés en dur, aucun `.env.example` | **RÉSOLU** — six `.env.example`, et `env.validation.ts` refuse le démarrage sur configuration invalide |

#### Top high-severity hotspots

- **Validation debt — RESOLVED:** every body route goes through `@ValidatedBody(schema)` (Joi, see `securite.md` §5); no nude `@Body()` remains, and `validation-coverage.spec.ts` fails if one comes back. (No `class-validator`: Joi was chosen instead.)
- **Type-safety debt:** 77+ `any` / `as any` usages on the backend, concentrated in `analytics`, `mqtt-gateway`, `escalation`. Domain types declared inline in both frontends, never imported anywhere else.
- **Cross-app schema drift:** `Machine`, `Ticket`/`RepairOrder`, `Technician`, `Event` re-declared independently in dashboard, mobile, and Prisma — no shared types package.
- **MQTT contract drift:** topic strings duplicated between server and edge with no shared constants module.
- **Observability:** 10 bare `except:` blocks in edge; ≥ 30 `console.log` calls in backend; silent `catch (e) {}` blocks in both frontends.
- **Duplication:** the entire `ocr_worker()` function appears twice in `excubia-edge/dashboard/app.py` (lines 544-662 and 701-819).
- **Cron sprawl:** `@Cron()` decorators scattered across `escalation` and `wake` services; no central scheduler.
- **In-memory state:** `mqtt-gateway.service.ts` keeps a ticket-dedup lock in RAM — blocks horizontal scaling and survives no restart.
- **Frontend coupling:** 39 inline `api.*()` calls from inside JSX in dashboard; 26 page components declared as nested functions inside `App()`.

#### Findings index by app

| App | Critical | High | Medium | Low | Total |
| --- | --- | --- | --- | --- | --- |
| `excubia-server` | 4 | 14 | 18 | 11 | 47 |
| `excubia-dashboard` | 2 | 5 | 6 | 5 | 18 |
| `excubia-mobile` | 3 | 8 | 10 | 4 | 25 |
| `excubia-edge` | 0 | 7 | 5 | 2 | 14 |
| Cross-cutting | 2 | 6 | 9 | 2 | 19 |

#### Refactor order (summary — full version in audit report §9)

> Each phase is independently shippable. Do not start phase N+1 until phase N is committed.

1. ~~**Phase 0 — Safety net**~~ — **FAITE.** `.env.example`, `@nestjs/config`, `Logger`, CI.
2. ~~**Phase 1 — Security floor**~~ — **FAITE.** C1 et C2 corrigés, access/refresh avec rotation et détection de vol, verrouillage après échecs.
3. ~~**Phase 2 — Domain vocabulary**~~ — **FAITE.** C3 corrigé.
4. **Phase 3 — Shared layer:** `packages/shared-types/` for domain types + MQTT topic constants + enums.
5. **Phase 4 — Backend de-monolithing:** DTOs + validation everywhere; split `escalation` and `mqtt-gateway` services (C4, C5); centralize crons.
6. **Phase 5 — Frontend de-monolithing:** *largement faite* — C6, C7 et C8 corrigés, React Router en place. Restent React Query pour l'état serveur, et une vraie navigation côté mobile (`App.tsx` est encore un `switch` sur `useState`).
7. **Phase 6 — Edge cleanup:** delete duplicated worker; package layout; locks; type hints.
8. **Phase 7 — Scalability:** multi-Jetson broker topology; Redis-backed locks; zone-scoped WS; KB caching.
9. **Phase 8 — Hygiene:** tests, OpenAPI, runbooks, doc cleanup.

#### What NOT to do (anti-patterns to avoid during refactor)

- Don't rewrite the dashboard atomically — extract incrementally after shared types exist.
- ~~Don't rename `tickets` → `repair-orders` before phase 3~~ — sans objet : la phase 2 est faite, et le renommage n'a eu lieu qu'une fois.
- Don't introduce a global state store (Redux / Zustand) before solving server state with a query library.
- Don't introduce microservices, CQRS, or hexagonal architecture — keep the modular monolith.
- Don't sweep `any` in `analytics.service.ts` while the in-memory aggregation is still there — replace the aggregation first.
- Don't blindly delete the duplicated `ocr_worker()` — diff both copies first.

---

## 12. Quick Reference Card

| Question                                          | Answer                                                       |
| ------------------------------------------------- | ------------------------------------------------------------ |
| Where does business logic go?                     | NestJS **service** (backend) / **hook** or **service** (frontend) |
| Where do API calls go in the frontend?            | `src/services/*.service.ts`                                  |
| Can `App.tsx` import from `src/repair-orders/`?   | Only for routing setup — no domain logic                     |
| Short variable name OK?                           | No. Use long descriptive names.                              |
| When to extract a function?                       | When a block needs a comment to explain itself.              |
| When to extract a component?                      | When it's used ≥2 times **or** its JSX is hard to read.      |
| When to introduce an abstraction?                 | When a real, present-day problem requires it.                |
| When to add a comment?                            | Only to explain a non-obvious *why*.                         |
| Can I mix a refactor with a feature change?       | No. One concern per commit.                                  |

---

_This document is maintained collectively. Propose changes via PR with rationale._

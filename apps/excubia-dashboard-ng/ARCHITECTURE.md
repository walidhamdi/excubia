# Excubia Dashboard — architecture Angular

Réécriture du dashboard React. Le projet React sert de **spécification
fonctionnelle**, pas de modèle d'implémentation.

## Stack et pourquoi

| Choix | Raison |
|---|---|
| Angular **21** (pas 22) | NgRx 21 exige `@angular/core ^21` ; NgRx pour Angular 22 n'existe qu'en `22.0.0-beta.0`. Forcer la résolution de peers sur la bibliothèque d'état d'une application censée vivre des années serait exactement la dette qu'on refuse. **C'est la lib d'état qui fixe le major.** |
| Standalone + zoneless | Pas de NgModule, pas de zone.js. La détection de changement est pilotée par les signals, ce qui va de pair avec `OnPush` partout. |
| PrimeNG 21 (preset Aura) | Design system prêt à l'emploi, thématisé par tokens CSS. Aucune couleur en dur : tout passe par `--p-*`, donc dark/light dérivent des mêmes variables. |
| NgRx classique | Store + Effects + Entity + Router Store + Devtools, avec façades. Alternative écartée : `@ngrx/signals` (SignalStore), nettement moins verbeux, mais le choix explicite était NgRx classique. |

## Flux de données — sens unique

```
Vue → Conteneur → Façade → Actions → Effects → API → Store → Selectors → Façade → Vue
```

**Aucun composant n'injecte le `Store`.** Ils ne connaissent que leur façade, et
n'en voient que des `Signal`. Conséquences : la forme du state reste un détail
interne, un test de composant n'a qu'une façade à simuler, et les templates ne
souscrivent à rien (donc aucune fuite mémoire possible).

## Où vit quoi

- **`core/`** — transverse : auth, HTTP, permissions, temps réel, layout, et les
  **contrats de domaine partagés** (`companies`, `zones`, `machines`, `staff`).
  Ces contrats sont en `core/` parce que la feature `machines` a besoin des
  zones et des techniciens : les héberger dans leurs features respectives
  créerait une dépendance feature → feature.
- **`features/<nom>/`** — verticale complète : `store/`, `facades/`, `pages/`
  (conteneurs), `components/` (présentationnels), `<nom>.routes.ts`.
- Chaque feature est **lazy-loadée**, et son reducer + ses effects sont fournis
  **par la route** (`provideState` / `provideEffects`) : ils ne pèsent ni dans
  le bundle initial ni en mémoire tant que la section n'est pas ouverte.

## Signals ou NgRx ?

| Signals (local au composant) | NgRx Store |
|---|---|
| ouverture de dialogue, masquage d'un token, sélection courante | machines, zones, personnel, sociétés |
| état purement visuel, sans portée hors de l'écran | donnée serveur, partagée, mise en cache |

Aucun **état dérivé** n'est stocké : `isAuthenticated`, le regroupement des
machines par zone, les capacités — tout se calcule dans un selecteur mémoïsé ou
un `computed`, ce qui rend impossible qu'il contredise sa source.

## Isolation multi-tenant

Le serveur reste **seul juge** (403/404). Le front en est le miroir, pour ne
jamais proposer une action vouée à échouer :

- `tenantInterceptor` ajoute `?companyId=` depuis **un seul** selecteur — c'est
  l'équivalent client de l'extension Prisma côté serveur : la règle vit à un
  seul endroit, aucune feature ne la réimplémente.
- `selectActiveCompanyId` n'émet un `companyId` **que** pour un `SUPER_ADMIN` ;
  pour tout autre rôle le serveur scope déjà, et transmettre le paramètre
  reviendrait à demander l'accès à une autre société.
- `PermissionService` expose des **capacités** (`machine:manage`), jamais des
  rôles : le jour où le serveur exposera de vraies permissions, seule la table
  `CAPABILITIES_BY_ROLE` change.
- Les guards de route et le masquage de boutons sont de la **défense en
  profondeur**, pas de la sécurité.

## Ce que les mappers absorbent

L'API porte des cicatrices que le domaine ne doit pas hériter :

| DTO | Domaine |
|---|---|
| `zone` (texte) + `zoneId` + `assignedZone` | `zone: MachineZoneRef \| null` |
| `config.jetsonIp` + `lastKnownIp` | `jetson: { lastKnownIp, isLinked }` |
| `technicians: [{ technician: {...} }]` | `technicians: AssignedTechnician[]` |
| `user.zone` = libellés séparés par virgules | `zoneLabels: string[]` |
| `_count.machines` optionnel | `machineCount: number` |

## Opérations RxJS — pourquoi celui-là

- `exhaustMap` — login, suppression : un double-clic ne doit pas lancer deux
  requêtes concurrentes.
- `concatMap` — créations : chacune doit aboutir, dans l'ordre.
- `switchMap` — listes : changer de société doit **annuler** le chargement
  précédent, sinon une réponse obsolète écraserait la neuve.
- `forkJoin` — référentiels d'affectation : nécessaires ensemble, les enchaîner
  doublerait la latence.

## Limites connues, assumées

- **Pas de refresh token** : l'API n'expose ni endpoint ni jeton de refresh
  (`/auth/login` délivre un unique JWT 24 h). La décision est isolée derrière
  `TokenRefreshStrategy` ; l'implémentation actuelle déconnecte sur 401. Le
  jour où le backend suivra, on substitue une classe — l'intercepteur ne bouge
  pas.
- **Permissions déduites des rôles** : pas de table de permissions serveur.
- **Sélection de société non persistée** : volontaire. La version React la
  gardait en `localStorage`, ce qui produisait des 403 en cascade quand un
  `CLIENT_ADMIN` se connectait après un super-admin sur le même navigateur.

## Commandes

```bash
nvm use            # Node 24 (.nvmrc) — Angular 21 exige ≥ 20.19 / 22.12 / 24
npm start          # dev server sur :4201 (proxy /api et /socket.io → :3001)
npm run build      # build de production → dist/excubia-dashboard-ng/browser/
npm test           # Vitest
```

## Déploiement Docker

Même dispositif que le dashboard React (variante *host-build* : le bundle est
compilé sur l'hôte, l'image ne contient que la sortie).

```bash
npm ci && npm run build                 # prérequis — l'image ne compile pas
docker network create excubia-network   # une seule fois, partagé avec backend/edge
docker compose up -d --build            # → http://localhost:8089
```

Port **8089** pour cohabiter avec le dashboard React (8088) : les deux tournent
en parallèle sur la même API jusqu'à la parité.

**Une différence assumée avec le compose React.** Celui-ci fige l'URL de l'API
dans le bundle (`VITE_API_URL` en argument de build). Ici le build de
production cible `/api`, une origine **relative**, et nginx proxifie vers
`BACKEND_URL` — évalué au *démarrage* du conteneur, pas à la compilation :

- pas de CORS, navigateur et API partagent une origine ;
- changer de backend ne demande plus de reconstruire le bundle ;
- `/socket.io/` passe par le même proxy, avec les en-têtes d'upgrade WebSocket
  (sans eux, le temps réel retomberait silencieusement en polling long).

```bash
# backend dans un conteneur du même réseau (défaut)
docker compose up -d --build
# backend resté sur l'hôte
BACKEND_URL=http://host.docker.internal:3001 docker compose up -d --build
```

Variante dev (`docker-compose.dev.yml`) : boîte `node:24` inactive, source
montée, `ng serve` lancé à la main — identique à l'esprit du React, à la
version de Node près.

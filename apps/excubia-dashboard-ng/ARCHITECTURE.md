# Excubia Dashboard — architecture Angular

Réécriture du dashboard React. Le projet React sert de **spécification
fonctionnelle**, pas de modèle d'implémentation ; il reste intact, en
parallèle, jusqu'à la bascule.

## Stack et pourquoi

| Choix | Raison |
|---|---|
| Angular **21**, standalone, **zoneless** | Pas de NgModule ni de zone.js : la détection de changement suit les signals, `OnPush` partout. NgRx 21 fixe le major. |
| PrimeNG 21 + `@primeuix/themes` (Aura) | Composants accessibles, thème par jetons `--p-*` : le mode sombre dérive des mêmes variables. Import par composant. |
| NgRx **Store/Effects** — session et société seulement | État transverse, piloté par événements, lu par les guards, les intercepteurs et le socket. |
| `@ngrx/signals` (signalStore) — une par page | État de page : créé à l'ouverture, **détruit à la fermeture** avec ses abonnements. |
| socket.io-client | Contrat de la passerelle serveur (`mqtt-gateway/events.gateway.ts`). |
| Chart.js **enregistré à la main** | Lignes et barres seulement (~40 kB gz), dans les chunks paresseux. Pas `p-chart`, qui embarque `chart.js/auto`. |
| jsPDF (+ autotable) | Export PDF, **importé dynamiquement** au clic. |
| Export tableur en **CSV** (BOM UTF-8, `;`) | `xlsx@0.18.5` sur npm porte des CVE non corrigées ; Excel ouvre ce CSV directement. |

## Couches

```
src/app/
  core/      singletons transverses — ne dépend d'aucune feature
    auth/ tokens/ http/ guards/ permissions/ errors/ state/ realtime/ routing/ layout/
  domain/    contrats HTTP par ressource : *.api.ts, *.dto.ts, *.model.ts, *.mapper.ts
  shared/    présentation réutilisable : ui/, labels.ts, pipes/, export/, store/
  features/  une verticale par section : <nom>.routes.ts, <nom>.store.ts, pages/, components/
```

Règles d'import : `features → domain | shared | core`, `domain → core/http`,
`shared → core`. **Jamais** feature → feature. Un besoin partagé descend dans
`domain/` (contrat) ou `shared/` (présentation).

## Flux de données

```
Page ──inject──▶ FeatureStore (signalStore = la façade)
                     │  lectures : rxMethod + switchMap      écritures : mutationRunner → Promise<boolean>
                     ▼
                 domain/*.api.ts ──▶ HttpClient ──▶ apiUrl → auth → tenant → error ──▶ NestJS

socket.io ──▶ RealtimeService ──▶ LiveMachinesStore (coalescé, 1 publication/s) ──▶ computed ──▶ vues
session   ──▶ NgRx auth / tenant (utilisateur, permissions, société pilotée)
```

- **Aucun composant n'injecte `HttpClient` ni le `Store` NgRx.** Il lit son
  store de page (et `AuthFacade`, `TenantFacade`, `PermissionService`).
- Les stores de page sont fournis par le **composant** (`providers: [XStore]`),
  pas par la route : un fournisseur de route survit à la navigation, et ses
  abonnements (rechargement au changement de société…) avec lui.
- Écritures : `mutationRunner` (`shared/store/mutation.ts`) sert de verrou
  (pas de double envoi), garde l'échec dans `failure`, notifie, et renvoie
  `true`/`false` — un dialogue ne se ferme que si le serveur a accepté.
- Aucun état dérivé stocké : regroupements, compteurs, droits sont des `computed`.

### Quel état, où

| État | Où |
|---|---|
| Session, utilisateur, permissions | NgRx `auth` |
| Sociétés sélectionnables, société pilotée | NgRx `tenant` |
| Parc vivant (état mesuré, derniers relevés, mini-courbes) | `LiveMachinesStore` (racine) |
| Demandes de validation en attente (pastille du menu) | `ValidationInbox` (racine) |
| Données d'une page, filtres, pagination | signalStore de la page |
| Filtres des ordres de réparation | paramètres d'URL |
| Dialogue ouvert, onglet, brouillon | signals du composant / Reactive Forms |
| Thème | `ThemeService` + localStorage |

## Authentification

Le backend délivre un access token (15 min) et un refresh token (7 j) **tourné
à chaque usage** ; réutiliser un refresh token révoque toute la famille.

- Le jeton est écrit **avant** l'action `loginSucceeded`, et ne transite
  jamais par une action NgRx (ni donc par les Devtools).
- 401 → `RefreshTokenStrategy` (vol unique : des 401 simultanés partagent une
  rotation), puis la requête est rejouée une fois ; échec → fin de session.
- Chaque rotation est présentée au socket (`auth:refresh`) ; une déconnexion
  décidée par le serveur est suivie d'**une** tentative de rafraîchissement
  puis de reconnexion.
- Le jeton n'est attaché qu'aux URL de l'API (jamais aux boîtiers du réseau local).
- Devtools NgRx : build de dev uniquement (`fileReplacements`), secrets masqués.

**Limite connue** : les deux jetons sont en `localStorage` et plusieurs onglets
ne coordonnent pas encore leur rotation (le plan prévoit Web Locks +
BroadcastChannel, et un cookie httpOnly côté backend).

## Autorisations

- `PermissionService` lit les `permissions[]` renvoyées par `/auth/me` — la
  seule source ; `Permission` est l'union des clés du catalogue serveur.
- Menu (`core/layout/navigation.ts`), guards `requirePermission(...)` et
  préchargement lisent la **même** liste de sections.
- `/` redirige vers la première section autorisée, sinon `/no-access`.
- Masquer un bouton est du confort, pas de la sécurité : le serveur reste juge.
- Actions destructives : `PasswordConfirmService.ask()` redemande le mot de
  passe (`/auth/verify-password`). Garde-fou d'interface seulement : le serveur
  ne lie pas la vérification à l'action.

## Multi-société

`tenantScoped()` (`core/http/http-context.ts`) marque les requêtes qui
acceptent `?companyId=` : l'intercepteur n'ajoute la société pilotée qu'à
celles-là. Opt-in par appel parce que Joi rejette tout paramètre inconnu.

## Temps réel

Le serveur émet `event:new` et `machine:update` environ toutes les 2 s **par
machine**. `LiveMachinesStore` accumule (dernier état par machine), publie une
fois par seconde, et ne publie rien tant que l'onglet est caché. Les
mini-courbes lisent des tampons circulaires hors signals. Un réveil de machine
relit **cette** machine, jamais tout le parc. `ticket:update` n'existe pas :
les listes d'ordres se rafraîchissent sur l'action locale, toutes les 30 s
(onglet visible) et au retour sur la fenêtre.

## Performance — règles

1. `OnPush`, signals, `@for … track id`, aucun appel de méthode dans les templates.
2. Rien ne se re-rend plus d'une fois par seconde ; horloge à la minute, isolée.
3. Minuteries et sondages suspendus quand `document.hidden`.
4. Listes paginées côté serveur ou `virtualScroll` au-delà de 100 lignes.
5. Graphiques, PDF, blocs secondaires : `import()` dynamique ou `@defer`.
6. Préchargement des seules sections autorisées, navigateur oisif.
7. Budgets de build : initial ≤ 620 kB brut (erreur à 800 kB).

## Erreurs

`toApiFailure` normalise toute erreur HTTP : message français sûr, `details`
(400 de validation, un message par champ), `retryAfterSec` (429), jamais le
détail technique d'un 5xx. Les GET sont rejoués deux fois au plus sur panne
passagère (0/502/503/504) ; les écritures jamais.

## Limites connues, assumées

- `GET /machines` embarque tous les événements de chaque machine (79 Mo sur la
  base de démo) : le chargement initial du parc est lent tant que la projection
  serveur n'est pas allégée.
- Pas de `ticket:update` côté serveur (voir Temps réel).
- Caméras : flux MJPEG en `http:` direct depuis le boîtier ; indisponibles si
  le dashboard est servi en HTTPS (proxy serveur à prévoir).
- Sélection de société non persistée : volontaire (la version React produisait
  des 403 en cascade quand un autre rôle se connectait sur le même navigateur).

## Commandes

```bash
nvm use            # Node 24 (.nvmrc) — Angular 21 exige ≥ 20.19 / 22.12 / 24
npm start          # dev server sur :4201 (proxy /api et /socket.io → :3001)
npm run build      # build de production → dist/excubia-dashboard-ng/browser/
npm test           # Vitest
```

Si `.angular/cache` appartient à root (conteneur de dev), `CI=1 npm start`
désactive le cache persistant.

## Déploiement Docker

Variante *host-build* : le bundle est compilé sur l'hôte, l'image ne contient
que la sortie.

```bash
npm ci && npm run build                 # prérequis — l'image ne compile pas
docker network create excubia-network   # une seule fois
docker compose up -d --build            # → http://localhost:8089
```

Port **8089** pour cohabiter avec le dashboard React (8088).

Le build de production cible `/api`, une origine **relative** ; nginx
proxifie vers `BACKEND_URL`, évalué au démarrage du conteneur : pas de CORS, et
changer de backend ne demande pas de reconstruire. `/socket.io/` passe par le
même proxy avec les en-têtes d'upgrade WebSocket. nginx pose aussi une CSP
stricte (`script-src 'self'`), `nosniff`, l'interdiction d'iframe, et
`no-cache` sur `index.html`.

```bash
BACKEND_URL=http://host.docker.internal:3001 docker compose up -d --build   # backend sur l'hôte
```

# excubia-dashboard

Le tableau de bord d'administration. React 19 + Vite + TypeScript.

**Port :** `5173` (dev) · `4173` (aperçu) · **API :** `VITE_API_URL`, défaut `http://localhost:3001`

```bash
npm install
npm run dev
```

Depuis la racine : `./scripts/demo-up.sh` démarre aussi le backend et le
simulateur, sans quoi l'interface n'a rien à montrer.

## Pages

| Route | Page |
|---|---|
| `/dashboard` | vue d'ensemble |
| `/machines/:id` | détail machine — télémétrie, historique de pannes, temps d'arrêt |
| `/tickets` | ordres de réparation |
| `/my-activity` | activité du technicien connecté |
| `/analytics` | analytique |
| `/admin/companies` | sociétés clientes — **SUPER_ADMIN seulement** |
| `/admin/zones` · `/admin/machines` · `/admin/users` · `/admin/jetsons` | administration |
| `/admin/escalation` · `/admin/settings` | escalade, rôles, apprentissage, arrêts |
| `/admin/knowledge` | base de connaissances |
| `/system-health` | santé système |

`/admin/stops` redirige vers `/admin/settings` : les arrêts planifiés sont
devenus un réglage, pas une page.

## Ce qui mérite d'être su

**Le client API rafraîchit le jeton tout seul.** `services/apiClient.ts`
intercepte un 401, rafraîchit une seule fois — en *single-flight*, donc dix
requêtes simultanées ne déclenchent pas dix rafraîchissements — et rejoue la
requête d'origine. `withCompany()` porte le `?companyId=` du super-admin.

**Les notifications temps réel sont coupées.** `config.ts` :
`NOTIFICATIONS_ENABLED = false`, en miroir du drapeau serveur. Le bandeau de
diffusion réémettait « Jetson hors ligne » toutes les 30 s. L'escalade, elle,
n'est pas de la diffusion et continue de partir.

**L'interface parle encore `/tickets`.** Seul `GroupedOrdersTable` appelle
`/repair-orders`. Le contrôleur de compatibilité côté serveur ne peut donc pas
être supprimé, contrairement à ce que dit son propre commentaire.

**Les droits sont affichés, pas appliqués.** `can()` / `canAny()` masquent ce
qui n'est pas permis ; c'est du confort. L'autorité est le serveur, qui répond
403 — un masquage oublié n'est pas une faille.

## Scripts

`npm run dev` · `build` (typecheck via `tsc -b`) · `preview` · `lint` · `typecheck`

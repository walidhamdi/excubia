# excubia-server

Le cerveau d'Excubia. NestJS + Prisma + Postgres. Il ingère la télémétrie MQTT,
décide qu'une machine est en panne, ouvre un ordre de réparation, et fait
monter l'escalade jusqu'à ce que quelqu'un réponde.

**Port :** `3001` · **Base :** Postgres (TimescaleDB) · **Broker :** mosquitto

## Démarrer

```bash
docker compose up -d postgres mosquitto minio   # PAS `up -d` tout court : voir plus bas
npm install
npm run setup          # prisma generate + migrate deploy + db seed
npm run start:dev
```

Depuis la racine du dépôt, `./scripts/demo-up.sh` fait tout cela et démarre
aussi le tableau de bord et le simulateur.

> **`docker compose up -d` tout court démarre aussi le service `backend`**,
> qui publie `:3001` et entre en conflit avec le processus node de l'hôte.
> Le compose n'est plus « infra seule » depuis qu'il embarque l'image du
> backend. Nommer les services évite le conflit.

Le réseau `excubia-network` est déclaré `external` par les cinq composes du
dépôt : `docker network create excubia-network` une fois, ou laisser
`demo-up.sh` / `dev-up.sh` le faire.

Détails d'exploitation — RBAC, tenants, tests e2e : [`RUN.md`](RUN.md).

## Les modules

`analytics` `auth` `companies` `downtime` `escalation` `events` `jetsons`
`knowledge` `machines` `machine-state` `ml` `ml-metrics` `mqtt-gateway`
`notifications` `rbac` `repair-orders` `skills` `stop-reason` `upload` `users`
`validation` `wake` `zones` — plus `common`, `config`, `prisma`.

La carte raisonnée, avec les dépendances et la propriété de chaque donnée :
[`docs/domain-map.md`](../../docs/domain-map.md).

## Ce qu'il faut savoir avant de toucher au chemin des ordres

**`createAutoTicket` a trois verrous**, et ils sont délibérés
(`src/mqtt-gateway/mqtt-gateway.service.ts`) :

1. `learningMode === 'SHADOW'` — l'événement est enregistré, aucun ordre.
   Défaut du schéma, 30 jours : une machine neuve observe avant d'agir.
2. `sleepMode === true` — machine en maintenance, événement ignoré.
3. **aucune règle d'escalade ne correspond** — l'ordre est *refusé*, pas
   seulement non notifié. Un ordre que personne ne reçoit n'est pas un ordre.

Les trois sont silencieux côté interface et bruyants dans le journal. C'est la
première chose à vérifier quand « rien ne se passe » :
[`docs/runbooks/demo.md`](../../docs/runbooks/demo.md).

**Un ordre naît sur un front montant.** `FaultEpisodeRegistry.observe()`
renvoie `opened` une fois puis `ongoing` : sans cela, une seule panne ouvrirait
un ordre à chaque trame.

**L'API est fail-closed.** `JwtAuthGuard` + `PermissionsGuard` sont globales,
et `assertEveryRouteMapped` (`src/rbac/route-coverage.ts`) **refuse le
démarrage** si une route n'a pas de permission déclarée. Une route ajoutée sans
droit ne passe pas en production : elle ne démarre pas en local.

**`/tickets` existe encore.** `legacy-tickets.controller.ts` garde l'ancien
préfixe vivant ; le tableau de bord et le mobile l'appellent encore presque
partout. Les identifiants de permission restent `ticket:*`, et la passerelle
émet `ticket:*` **et** `repair-order:*`. Le renommage s'est arrêté à ces
frontières, volontairement.

## Scripts

| | |
|---|---|
| `npm run start:dev` | développement, rechargement à chaud |
| `npm run setup` | `.env` + generate + migrate deploy + seed |
| `npm run build` / `start:prod` | production |
| `npm run lint:check` · `typecheck` | qualité |
| `npm test` | unitaires (`*.spec.ts` à côté des sources) |
| `npm run test:e2e` | e2e — **exige `DATABASE_URL_TEST`**, sinon les suites se sautent elles-mêmes |

## Le seed

Idempotent, et il sert aussi de script de réinitialisation du mot de passe
super-admin. Il crée la société par défaut, trois comptes, une zone, la machine
`walid-01` en **ACTIVE**, un technicien qui lui est affecté, une règle
d'escalade qui la nomme, et deux boîtiers (un lié, un en stock).

Variables : `SUPER_ADMIN_EMAIL/PASSWORD`, `CLIENT_ADMIN_EMAIL/PASSWORD`,
`SEED_TECHNICIAN_EMAIL/PASSWORD`, `DEFAULT_COMPANY_NAME`, `SEED_JETSON_IP`.

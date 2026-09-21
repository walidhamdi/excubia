# EXCUBIA — AI Factory Guardian

> **Powered by FIXTRONIX** — Industrial AI supervision system
> The sentinel that never sleeps.

Des capteurs sur des machines d'usine, un boîtier Jetson en bord de ligne, un
serveur qui décide, et deux clients — un tableau de bord et une application
technicien. Quand une machine dérive, un ordre de réparation part vers la
bonne personne.

---

## Démarrage

```bash
./scripts/demo-up.sh
```

Monte tout : infra Docker, schéma, données de démonstration, backend, tableau
de bord et simulateur de boîtiers. Idempotent. Le parcours complet et le
diagnostic sont dans **[`docs/runbooks/demo.md`](docs/runbooks/demo.md)**.

| | |
|---|---|
| Tableau de bord | http://localhost:5173 |
| API backend | http://localhost:3001 |
| Simulateur (UI / API) | http://localhost:4200 · http://localhost:3100 |
| Console MinIO | http://localhost:9090 |
| MQTT | `mqtt://localhost:1883` |

Développement sans simulateur : `./scripts/dev-up.sh`.
Arrêt : `./scripts/dev-down.sh`.

### Comptes créés par le seed

| Rôle | Identifiant | Mot de passe |
|---|---|---|
| CLIENT_ADMIN | `admin@excubia.local` | `admin1234` |
| TECHNICIAN | `tech@excubia.local` | `tech1234` |
| SUPER_ADMIN | `super-admin@excubia.local` | `superadmin1234` |

Développement uniquement. Surchargeables par `CLIENT_ADMIN_PASSWORD`,
`SEED_TECHNICIAN_PASSWORD`, `SUPER_ADMIN_PASSWORD`.

---

## Structure

```
excubia/
├── apps/
│   ├── excubia-server/        NestJS + Prisma + Postgres    :3001
│   ├── excubia-dashboard/     React + Vite (admin web)      :5173
│   ├── excubia-dashboard-ng/  Refonte Angular — partielle   :4201
│   ├── excubia-mobile/        React Native / Expo           :8081
│   ├── excubia-edge/          Code Jetson (FastAPI + MQTT)  :8080
│   │   ├── excubia_edge/      le paquet Python
│   │   └── infra/systemd/     unité de service
│   ├── excubia-ml/            Sidecar FastAPI de scoring    :8001
│   └── jetson-simulator/      Boîtiers simulés        :3100 / :4200
│
├── ml-research/               Paquet `excubia_ml`, notebooks, apprentissage
├── datasets/v1/               Télémétrie RÉELLE étiquetée (58 332 fenêtres)
├── docs/                      Documentation — voir docs/README.md
└── scripts/                   demo-up · dev-up · dev-down
```

Chaque application porte son propre `docker-compose.yml`. Il n'y a **pas** de
dossier `infra/` ni `deploy/` à la racine : les composes se rejoignent sur un
réseau Docker externe partagé, `excubia-network`, ce qui leur permet de se
résoudre par nom de service (`mosquitto`, `postgres`).

---

## Architecture

```
[ CAPTEURS ]  →  [ JETSON EDGE ]  →  [ SERVEUR NESTJS ]  →  [ CLIENTS ]
  PZEM              FastAPI            REST + MQTT           React web
  ADXL345           OCR                Prisma + Postgres     React Native
  DS18B20           publication MQTT   cron d'escalade       Socket.IO
  caméras USB       heartbeat 30 s     stockage MinIO
                                       sidecar ML (scoring)
```

### Topics MQTT

```
excubia/machines/{matricule}/current      capteur électrique
excubia/machines/{matricule}/vibration    capteur de vibration
excubia/machines/{matricule}/tower        colonne lumineuse
excubia/machines/{matricule}/vision       résultats OCR
excubia/jetsons/{matricule}/heartbeat     signal de vie, 30 s
```

Le **matricule** est ce qui lie un boîtier à une machine — c'est lui qui
voyage dans le topic, et c'est ce qui est flashé sur le boîtier.

### Modes d'apprentissage

Chaque machine traverse trois étapes :

1. **SHADOW** (30 jours) — les capteurs enregistrent, aucun ordre, aucune alerte
2. **VALIDATION** (7 jours) — les alertes s'affichent, un humain valide chacune
3. **ACTIVE** — exploitation, avec escalade automatique

`SHADOW` est le défaut du schéma. La machine de démonstration créée par le
seed est en `ACTIVE`, sans quoi elle resterait muette trente jours.

---

## Documentation

**[`docs/README.md`](docs/README.md)** est l'index. Il distingue la référence
courante — comment le système se comporte aujourd'hui — des instantanés datés,
qui ne sont pas maintenus.

Quelques portes d'entrée :

- [`docs/runbooks/demo.md`](docs/runbooks/demo.md) — la démonstration, et quoi faire quand rien ne se passe
- [`docs/domain-map.md`](docs/domain-map.md) — la carte des domaines
- [`docs/rbac.md`](docs/rbac.md) · [`docs/multi-tenant.md`](docs/multi-tenant.md) — droits et isolation par société
- [`docs/sensors-and-faults.md`](docs/sensors-and-faults.md) — seuils, épisodes, et les trois verrous qui bloquent la création d'un ordre
- [`docs/ml-accuracy-report-v3-2026-09-20.md`](docs/ml-accuracy-report-v3-2026-09-20.md) — ce que le modèle sait faire, et ce qui n'est pas mesuré

Convention, posée le 2026-08-01 : **un lot n'est pas terminé tant que `/docs`
ne reflète pas ce qu'il a changé** — au même titre que les tests.

---

## Contact

**FIXTRONIX** — Industrial Repair & AI Supervision, Tunisie
contact@excubia.tn

*© 2026 FIXTRONIX — tous droits réservés*

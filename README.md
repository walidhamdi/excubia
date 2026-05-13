# EXCUBIA — AI Factory Guardian

> \\\\\\\*\\\\\\\*Powered by FIXTRONIX\\\\\\\*\\\\\\\* — Industrial AI supervision system  
> The sentinel that never sleeps.

\---

## Repository Structure

&#x20;   excubia/
├── apps/                       Deployable applications
│   ├── excubia-server/         NestJS backend (port 3001)
│   ├── excubia-dashboard/      React web admin (port 5173)
│   ├── excubia-mobile/         React Native technician app
│   └── excubia-edge/           Local copy of Jetson code
│       ├── dashboard/          FastAPI app + camera streamer
│       └── sensors/            Hardware drivers + OCR
│
├── infra/                      Docker Compose stack
├── docs/                       Documentation
│   ├── handover/               Handover PDFs
│   ├── architecture/           Architecture diagrams
│   ├── api/                    API endpoints reference
│   └── runbooks/               Operational procedures
├── scripts/                    Utility scripts
└── tools/                      Internal dev tools



\---

## Quick Start

Lance toute la stack :

cd \~/excubia

./scripts/start-excubia.sh

ou


~/excubia/scripts/start-excubia.sh



Ou manuellement :

cd \~/excubia/infra \&\& docker compose up -d
ssh -L 1885:localhost:1883 hamdi@192.168.10.13 -N -f
cd \~/excubia/apps/excubia-server \&\& npm run start:dev
cd \~/excubia/apps/excubia-dashboard \&\& npm run dev
cd ~/excubia/apps/excubia-mobile && npx expo start --web



**URLs locales :**

* Dashboard admin : http://localhost:5173
* Backend API : http://localhost:3001
* App mobile (web) : http://localhost:8081
* MinIO console : http://localhost:9001
* Jetson local : http://192.168.10.13:8080

\---

## Default Credentials (DEV ONLY)

|Service|User|Password|
|-|-|-|
|Admin Dashboard|admin@fixtronix.com|fixtronix2026|
|MinIO|excubia|excubia2026|
|Postgres|excubia|excubia|

\---

## Architecture (3 layers)

&#x20;   \[ SENSORS ]  →  \[ JETSON EDGE ]  →  \[ NESTJS SERVER ]  →  \[ CLIENTS ]
PZEM            FastAPI            REST + MQTT          React Web
ADXL345         OCR                Prisma + Postgres    React Native
DS18B20         MQTT publish       Cron escalation      Socket.IO
USB cams        Heartbeat 30s      MinIO storage



See `docs/handover/Excubia\\\\\\\_Handover\\\\\\\_v1.pdf` for full architecture.

\---

## Learning Modes

Each machine progresses through 3 stages:

1. **SHADOW** (30 days) — sensors record, NO tickets, NO alerts
2. **VALIDATION** (7 days) — alerts shown, human validates each one
3. **ACTIVE** — full operational mode with auto-escalation

\---

## MQTT Topics

&#x20;   excubia/machines/{id}/current      Electrical sensor
excubia/machines/{id}/vibration    Vibration sensor
excubia/machines/{id}/tower        Light tower (red/orange/green)
excubia/machines/{id}/vision       OCR results
excubia/jetsons/{id}/heartbeat     30s health signal



\---

## Common Operations

**Restart Jetson dashboard:**

&#x20;   ssh hamdi@192.168.10.13 "sudo systemctl restart excubia-dashboard.service"



**Push edge code to Jetson:**

&#x20;   scp apps/excubia-edge/dashboard/app.py hamdi@192.168.10.13:\~/excubia-edge/dashboard/app.py



\---

## Documentation

* `docs/handover/Excubia\\\\\\\_Handover\\\\\\\_v1.pdf` — Full handover
* `docs/runbooks/` — Operational procedures
* `docs/architecture/` — Diagrams and decisions
* `docs/api/` — Endpoint reference

\---

## Contact

**FIXTRONIX**  
Industrial Repair \& AI Supervision — Tunisia  
contact@excubia.tn

\---

*© 2026 FIXTRONIX — All rights reserved*


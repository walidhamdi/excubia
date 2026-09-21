# Run the EXCUBIA backend (pull → run)

Prereqs: Docker + Docker Compose, Node 20+.

## 1. Infra (Postgres / mosquitto / MinIO — travels with this repo)
```bash
docker network create excubia-network            # une fois : les 5 composes le declarent `external`
docker compose up -d postgres mosquitto minio    # add sudo if your user isn't in the docker group
```
Nommer les services est necessaire : `docker compose up -d` tout court
demarrerait aussi le service `backend`, qui publie :3001 et entrerait en
conflit avec le processus node de l'hote.

MQTT **est** ici depuis le decoupage infra : le broker mosquitto fait partie de
ce compose (`deploy/mosquitto.conf`). Il ne tourne plus sur le Jetson, et plus
dans le compose de l'edge. Il n'y a ni Redis ni Grafana.

## 2. One-time setup (.env + migrations + seed)
```bash
npm install
npm run setup
```
`setup` copies `.env.example` → `.env`, runs migrations, and seeds:
- login **admin@excubia.local / admin1234** (rôle `CLIENT_ADMIN`)
- super-admin **super-admin@excubia.local** (mot de passe = `SUPER_ADMIN_PASSWORD`)
- société par défaut (slug `default`) à laquelle tout l'existant est rattaché
- machine **walid-01** wired to the Jetson at **192.168.1.30**

Le seed sert aussi de script de mise à jour du super-admin : changer
`SUPER_ADMIN_PASSWORD` puis relancer `npx prisma db seed` réinitialise son
mot de passe.

## 2bis. Multi-tenant / RBAC — ce qui change à l'exploitation

L'API est **fail-closed** : hors `POST /auth/login`, `GET /` et
`POST /machines/register`, toute route exige un `Authorization: Bearer <token>`.

**`POST /machines/register` exige désormais le secret d'enrôlement**, en
header **`x-enrollment-secret`**, et identifie la machine par son
**matricule**, plus par son IP.

Ce secret est celui de la **plateforme** (`DEVICE_ENROLLMENT_SECRET` dans
`.env`), et non un jeton par société : `machines.controller.ts:101` et
`jetsons.controller.ts:27` le lisent tous deux sous ce nom.

> Le code de `apps/excubia-edge` ne l'envoie pas encore et reçoit donc un
> **401**. C'est pourquoi la démonstration passe par `apps/jetson-simulator`,
> qui parle le contrat courant.
Tant que les Jetson ne sont pas reflashés, leur ré-enrôlement échoue en 401 —
la télémétrie MQTT, elle, continue de fonctionner (la résolution MQTT est
inchangée dans ce lot). Voir « Ordre opérationnel » ci-dessous.

Export de la table `id → matricule` à embarquer lors du reflash :
```bash
psql "$DATABASE_URL" -tAc \
  'SELECT m.id, m.matricule, m.name, c.slug FROM "Machine" m JOIN "Company" c ON c.id=m."companyId"'
```

**Ordre opérationnel** : code mergé → migration appliquée → export
`id → matricule` → reflash des Jetson → (lot suivant) bascule MQTT stricte.
Ne jamais activer la résolution stricte par matricule avant le reflash.

## 2ter. Tests d'isolation multi-tenant (opt-in)
```bash
createdb excubia_test        # base JETABLE : la suite la tronque
DATABASE_URL_TEST=postgresql://excubia:excubia2026@localhost:5432/excubia_test \
  npm run test:e2e
```
Sans `DATABASE_URL_TEST`, la suite se skippe.

## 3. Run
```bash
npm run build && node dist/main.js     # or: npm run start:dev
```

Then start the dashboard (separate repo) and open it — press **walid-01** → live camera.

## Change the Jetson IP (if it differs from 192.168.1.30) — two spots:
```bash
# .env
MQTT_BROKER_URL=mqtt://<jetson-ip>:1883
# re-seed the machine's camera IP
SEED_JETSON_IP=<jetson-ip> npx prisma db seed
```

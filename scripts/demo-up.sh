#!/usr/bin/env bash
# ============================================================================
# Excubia — demo-up
#
# Monte la demonstration complete : un defaut injecte dans le simulateur
# ressort en ordre de reparation dans le tableau de bord et sur le mobile.
#
#   docker    postgres + mosquitto + minio   (apps/excubia-server/docker-compose.yml)
#   backend   NestJS dev            :3001    logs $LOG_DIR/excubia-backend.log
#   dashboard Vite dev              :5173    logs $LOG_DIR/excubia-dashboard.log
#   sim-api   NestJS + SQLite       :3100    logs $LOG_DIR/excubia-sim-api.log
#   sim-web   Angular               :4200    logs $LOG_DIR/excubia-sim-web.log
#
# Difference avec dev-up.sh : celui-ci sert le DEVELOPPEMENT (build + preview,
# pas de simulateur). Celui-la sert la DEMONSTRATION — serveurs de dev pour le
# rechargement a chaud, et surtout le simulateur, qui remplace le materiel.
# Les boitiers Jetson reels (192.168.1.22/.30/.40) sont injoignables ; sans
# simulateur il n'y a aucune telemetrie, donc aucun ordre, donc aucune demo.
#
# Idempotent : relancable sans rien casser, les composants deja up sont
# detectes et non redemarres.
# Arret : ./scripts/dev-down.sh (+ ce script indique les PID a tuer).
# ============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${EXCUBIA_LOG_DIR:-/tmp}"

c_ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
c_skip() { printf '  \033[33m·\033[0m %s\n' "$*"; }
c_fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
c_head() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

port_up() { ss -tlnp 2>/dev/null | grep -q ":$1 "; }

# Demarre un service en arriere-plan et attend qu'il prenne son port.
# Sans cette attente, les etapes s'empilent et l'echec remonte a la mauvaise :
# le tableau de bord « ne marche pas » alors que c'est le backend qui n'a
# jamais demarre.
start_bg() { # <nom> <port> <repertoire> <log> <commande...>
  local name=$1 port=$2 dir=$3 log=$4; shift 4
  if port_up "$port"; then c_skip "$name deja up sur :$port"; return 0; fi
  : > "$log"
  ( cd "$dir" && nohup "$@" > "$log" 2>&1 & echo $! > "$log.pid" )
  local pid; pid=$(cat "$log.pid")
  for _ in $(seq 1 60); do port_up "$port" && break; sleep 1; done
  if port_up "$port"; then
    c_ok "$name up sur :$port (pid $pid, log: $log)"
  else
    c_fail "$name n'a pas pris :$port — 20 dernieres lignes de $log :"
    tail -20 "$log"; return 1
  fi
}

DOCKER=""
if docker info >/dev/null 2>&1; then DOCKER="docker"
elif sudo -n docker info >/dev/null 2>&1; then DOCKER="sudo docker"
else
  echo "⚠  docker demande sudo sans credential en cache. Lancer 'sudo -v' puis reessayer."
  exit 1
fi

# ---- 1. infra --------------------------------------------------------------
c_head "1/5  Infra docker (postgres + mosquitto + minio)"
cd "$ROOT/apps/excubia-server"

# Les cinq composes declarent ce reseau `external: true`. Docker refuse de
# demarrer tant qu'il n'existe pas, et aucun script ne le creait : c'etait le
# premier echec sur toute machine neuve.
$DOCKER network create excubia-network >/dev/null 2>&1 \
  && c_ok "reseau excubia-network cree" \
  || c_skip "reseau excubia-network deja present"

# Services nommes un par un : `up -d` tout court demarrerait aussi `backend`,
# qui publie :3001 et entrerait en conflit avec le processus node de l'hote.
$DOCKER compose up -d postgres mosquitto minio >/dev/null
c_ok "postgres + mosquitto + minio"

for _ in $(seq 1 30); do
  $DOCKER exec excubia-postgres pg_isready -U excubia -d excubia >/dev/null 2>&1 && break
  sleep 1
done
$DOCKER exec excubia-postgres pg_isready -U excubia -d excubia >/dev/null 2>&1 \
  && c_ok "postgres accepte les connexions" \
  || { c_fail "postgres muet apres 30 s"; exit 1; }

# ---- 2. schema + seed ------------------------------------------------------
c_head "2/5  Schema + donnees de demonstration"
npx prisma generate >/dev/null 2>&1 && c_ok "client prisma genere"
npx prisma migrate deploy >/dev/null && c_ok "migrations appliquees"
# Le seed est idempotent et porte les trois choses sans lesquelles la demo
# n'existe pas : walid-01 en mode ACTIVE, un technicien assigne, et une
# politique d'escalade. Sans la politique, l'ordre est REFUSE, pas seulement
# non notifie.
npx prisma db seed 2>&1 | sed 's/^/     /'

# ---- 3. backend ------------------------------------------------------------
c_head "3/5  Backend NestJS"
start_bg "backend" 3001 "$ROOT/apps/excubia-server" "$LOG_DIR/excubia-backend.log" npm run start:dev

if grep -qi "connected to broker\|mqtt.*connect" "$LOG_DIR/excubia-backend.log" 2>/dev/null; then
  c_ok "MQTT connecte"
else
  c_skip "MQTT pas encore connecte (cible: $(grep -oP 'MQTT_BROKER_URL=\K\S+' .env 2>/dev/null || echo '?')) — retentera"
fi

# ---- 4. dashboard ----------------------------------------------------------
c_head "4/5  Tableau de bord React"
start_bg "dashboard" 5173 "$ROOT/apps/excubia-dashboard" "$LOG_DIR/excubia-dashboard.log" npm run dev

# ---- 5. simulateur ---------------------------------------------------------
c_head "5/5  Simulateur de boitiers Jetson"
cd "$ROOT/apps/jetson-simulator/api"
npx prisma migrate deploy >/dev/null 2>&1 && c_ok "base du simulateur a jour"
start_bg "sim-api" 3100 "$ROOT/apps/jetson-simulator/api" "$LOG_DIR/excubia-sim-api.log" npm run start:dev
start_bg "sim-web" 4200 "$ROOT/apps/jetson-simulator/web" "$LOG_DIR/excubia-sim-web.log" npm start

# ---- resume ----------------------------------------------------------------
cat <<EOF

────────────────────────────────────────────────────────────────
  PRET
────────────────────────────────────────────────────────────────
  Tableau de bord   http://localhost:5173
  API backend       http://localhost:3001
  Simulateur (UI)   http://localhost:4200
  Simulateur (API)  http://localhost:3100
  Console MinIO     http://localhost:9090
  MQTT              mqtt://localhost:1883

  Comptes crees par le seed — PAS ceux de l'ancien README :
    admin@excubia.local        / admin1234        (CLIENT_ADMIN)
    tech@excubia.local         / tech1234         (TECHNICIAN, assigne a walid-01)
    super-admin@excubia.local  / superadmin1234   (SUPER_ADMIN)

  Le moment de la demo — declencher un defaut :
    UI   http://localhost:4200 → capteur CURRENT de walid-01 → « Declencher »
    API  curl -X POST http://localhost:3100/jetsons/<jetsonId>/sensors/<id>/trigger

  Puis : l'ordre apparait dans le tableau de bord, et le technicien peut
  l'accepter et le resoudre depuis le mobile.

  Logs :  tail -f $LOG_DIR/excubia-{backend,dashboard,sim-api,sim-web}.log
  Arret:  ./scripts/dev-down.sh  (puis kill \$(cat $LOG_DIR/excubia-*.log.pid))
────────────────────────────────────────────────────────────────
EOF

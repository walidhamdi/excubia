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
  # `setsid` + `</dev/null` + `&` DANS le sous-shell : les trois sont
  # necessaires et chacun corrige un symptome different.
  #   - sans `setsid`, le service reste dans le groupe de processus du script,
  #     bash l'attend, et le script ne rend jamais la main ;
  #   - sans `</dev/null`, il herite du stdin du script ;
  #   - sans `&` a l'interieur des parentheses, le sous-shell attend son fils.
  # Symptome observe sans eux : le simulateur demarrait correctement et
  # `demo-up.sh` restait bloque en `do_wait`.
  ( cd "$dir" && setsid "$@" </dev/null >"$log" 2>&1 & echo $! > "$log.pid" )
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
c_head "1/6  Infra docker (postgres + mosquitto + minio)"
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
c_head "2/6  Schema + donnees de demonstration"
npx prisma generate >/dev/null 2>&1 && c_ok "client prisma genere"
npx prisma migrate deploy >/dev/null && c_ok "migrations appliquees"
# Le seed est idempotent et porte les trois choses sans lesquelles la demo
# n'existe pas : walid-01 en mode ACTIVE, un technicien assigne, et une
# politique d'escalade. Sans la politique, l'ordre est REFUSE, pas seulement
# non notifie.
npx prisma db seed 2>&1 | sed 's/^/     /'

# ---- 3. backend ------------------------------------------------------------
c_head "3/6  Backend NestJS"
start_bg "backend" 3001 "$ROOT/apps/excubia-server" "$LOG_DIR/excubia-backend.log" npm run start:dev

# On sonde LE BROKER, pas le journal du backend. Quand le backend tournait
# deja, son journal appartient a un lancement precedent : le lire donnait un
# « MQTT pas encore connecte » alors que la connexion etait etablie — une
# alarme fausse dans le dernier endroit ou on veut en voir une, juste avant
# une demonstration.
MQTT_TARGET=$(grep -oP 'MQTT_BROKER_URL=\K\S+' .env 2>/dev/null || echo 'mqtt://localhost:1883')
if $DOCKER exec excubia-mosquitto mosquitto_pub -h localhost -t 'excubia/_probe' -m 'demo-up' >/dev/null 2>&1; then
  c_ok "broker MQTT joignable ($MQTT_TARGET)"
else
  c_fail "broker MQTT injoignable ($MQTT_TARGET) — aucun defaut ne remontera"
fi

# ---- 4. dashboard ----------------------------------------------------------
c_head "4/6  Tableau de bord React"
start_bg "dashboard" 5173 "$ROOT/apps/excubia-dashboard" "$LOG_DIR/excubia-dashboard.log" npm run dev

# ---- 5. simulateur ---------------------------------------------------------
c_head "5/6  Simulateur de boitiers Jetson"
cd "$ROOT/apps/jetson-simulator/api"
npx prisma migrate deploy >/dev/null 2>&1 && c_ok "base du simulateur a jour"
start_bg "sim-api" 3100 "$ROOT/apps/jetson-simulator/api" "$LOG_DIR/excubia-sim-api.log" npm run start:dev
start_bg "sim-web" 4200 "$ROOT/apps/jetson-simulator/web" "$LOG_DIR/excubia-sim-web.log" npm start

# ---- 6. cablage simulateur -> machine seedee -------------------------------
#
# Sans cette etape la demo ne marche pas, et l'echec est silencieux : le
# simulateur publie, le broker transporte, le backend ignore. Le lien entre
# un boitier simule et une machine Excubia est le MATRICULE — c'est ce que
# porte le topic `excubia/machines/{matricule}/current`. Un boitier simule
# dont le matricule ne correspond a aucune machine emet dans le vide.
#
# Idempotent : on ne cree que si aucun boitier ne porte deja ce matricule.
c_head "6/6  Cablage du simulateur sur walid-01"
WALID_ID="2ea5a4dd-5c72-4955-a7c5-90307fdb02f8"

existing=$(curl -s http://localhost:3100/jetsons \
  | python3 -c "
import json,sys
try: rows = json.load(sys.stdin)
except Exception: rows = []
print(next((j['id'] for j in rows if j.get('matricule') == '$WALID_ID'), ''))
" 2>/dev/null || echo "")

if [ -n "$existing" ]; then
  c_skip "boitier simule deja cable (id $existing)"
  SIM_JETSON="$existing"
else
  SIM_JETSON=$(curl -s -X POST http://localhost:3100/jetsons \
    -H 'Content-Type: application/json' \
    -d "{\"label\":\"walid-01 (demo)\",\"matricule\":\"$WALID_ID\",\"mqttHost\":\"localhost\",\"mqttPort\":1883,\"heartbeatIntervalMs\":5000}" \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")
  # Baseline 2,8-3,6 A : franchement sous le seuil de 9 A, pour que seul le
  # defaut injecte le traverse. `anomalyMode: target` vise une valeur, il ne
  # multiplie pas la baseline — 12,5 A est donc 12,5 A, et pas un facteur.
  curl -s -X POST "http://localhost:3100/jetsons/$SIM_JETSON/sensors" \
    -H 'Content-Type: application/json' \
    -d '{"type":"current","unit":"A","publishIntervalMs":2000,"baselineMin":2.8,"baselineMax":3.6,"noise":0.15,"phi":0.9,"anomalyMode":"target","anomalyFactor":3,"enabled":true}' \
    >/dev/null
  SIM_SENSOR=$(curl -s "http://localhost:3100/jetsons/$SIM_JETSON" \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['sensors'][0]['id'])")
  curl -s -X PUT "http://localhost:3100/jetsons/$SIM_JETSON/sensors/$SIM_SENSOR" \
    -H 'Content-Type: application/json' \
    -d '{"faultValue":12.5,"faultAfterSec":5,"faultDurationSec":60}' >/dev/null
  c_ok "boitier simule cree et cable (id $SIM_JETSON)"
fi

SIM_SENSOR=$(curl -s "http://localhost:3100/jetsons/$SIM_JETSON" \
  | python3 -c "import json,sys; print(json.load(sys.stdin)['sensors'][0]['id'])" 2>/dev/null || echo "")
curl -s -X POST "http://localhost:3100/jetsons/$SIM_JETSON/start" >/dev/null \
  && c_ok "telemetrie en cours (~3 A toutes les 2 s)"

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

  Le moment de la demo — declencher un defaut de 12,5 A :
    UI   http://localhost:4200 → « walid-01 (demo) » → capteur current → Declencher
    API  curl -X POST http://localhost:3100/jetsons/$SIM_JETSON/sensors/$SIM_SENSOR/trigger

  L'ordre n'apparait que sur un FRONT MONTANT : un episode deja ouvert
  renvoie « ongoing » et ne cree rien. Si rien ne se passe, laisser le
  courant redescendre sous 9 A (~60 s) avant de redeclencher.

  Puis : l'ordre apparait dans le tableau de bord, et le technicien peut
  l'accepter et le resoudre depuis le mobile.

  Logs :  tail -f $LOG_DIR/excubia-{backend,dashboard,sim-api,sim-web}.log
  Arret:  ./scripts/dev-down.sh  (puis kill \$(cat $LOG_DIR/excubia-*.log.pid))
────────────────────────────────────────────────────────────────
EOF

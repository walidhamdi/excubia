#!/usr/bin/env bash
# ============================================================================
# Excubia — dev-up
# Brings the local dev stack up in a predictable order and prints one status
# line per component. Idempotent: safe to re-run; already-running components
# are detected and skipped, not restarted.
#
# Layout produced:
#   docker  → apps/excubia-server/docker-compose.yml (postgres, mosquitto, minio)
#   backend → node dist/main.js       → logs in /tmp/excubia-backend.log
#   dash    → vite preview            → logs in /tmp/excubia-dashboard.log
#
# The edge (Jetson) is NOT started from here — it runs on its own hardware.
# Companion: scripts/dev-down.sh (stop everything cleanly).
# ============================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${EXCUBIA_LOG_DIR:-/tmp}"
BACKEND_LOG="$LOG_DIR/excubia-backend.log"
DASH_LOG="$LOG_DIR/excubia-dashboard.log"

# ---- helpers ---------------------------------------------------------------
c_ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
c_skip() { printf '  \033[33m·\033[0m %s\n' "$*"; }
c_fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
c_head() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

port_up() { ss -tlnp 2>/dev/null | grep -q ":$1 " ; }

# needs sudo for docker? (root-started containers can't be seen without it)
DOCKER=""
if docker info >/dev/null 2>&1; then DOCKER="docker"
elif sudo -n docker info >/dev/null 2>&1; then DOCKER="sudo docker"
else
  echo "⚠  docker requires sudo but no cached sudo credential. Run:"
  echo "     sudo -v"
  echo "   …then rerun this script."
  exit 1
fi

# ---- 1. docker services ----------------------------------------------------
c_head "1/3  Docker services (postgres + mosquitto + minio)"
cd "$ROOT/apps/excubia-server"

# Le reseau est declare `external: true` par LES CINQ composes (serveur,
# dashboard, dashboard-ng, edge, ml) : docker refuse de demarrer tant qu'il
# n'existe pas, et aucun script ne le creait. Premiere chose a faire, donc,
# et idempotente.
$DOCKER network create excubia-network >/dev/null 2>&1 \
  && c_ok "reseau excubia-network cree" \
  || c_skip "reseau excubia-network deja present"

# === POURQUOI LES SERVICES SONT NOMMES UN PAR UN ===
#
# `docker compose up -d` demarrerait AUSSI le service `backend`, qui publie
# :3001 — le port que ce script donne ensuite au processus node de l'hote.
# Le second a se lier echoue, et le message ne dit pas que la cause est un
# conteneur. Ce compose n'est plus « infra seule » ; il faut donc le dire.
INFRA_SERVICES="postgres mosquitto minio"
running=$($DOCKER ps --filter 'name=excubia-' --format '{{.Names}}' | wc -l)
if [ "$running" -ge 3 ]; then
  c_skip "already up ($running excubia-* containers)"
else
  # shellcheck disable=SC2086
  $DOCKER compose up -d $INFRA_SERVICES >/dev/null
  c_ok "up ($INFRA_SERVICES)"
fi

# wait for postgres to accept connections
for i in $(seq 1 20); do
  PGPASSWORD=excubia2026 psql -h localhost -U excubia -d excubia -c '\q' 2>/dev/null && break
  sleep 1
done
PGPASSWORD=excubia2026 psql -h localhost -U excubia -d excubia -c '\q' 2>/dev/null \
  && c_ok "postgres accepting connections" \
  || { c_fail "postgres not responding after 20s"; exit 1; }

# ---- 2. backend ------------------------------------------------------------
c_head "2/3  Backend (NestJS)"
cd "$ROOT/apps/excubia-server"
if port_up 3001; then
  c_skip "already up on :3001 (pid $(ss -tlnp 2>/dev/null | grep ':3001' | grep -oP 'pid=\K[0-9]+' | head -1))"
else
  if [ ! -f dist/main.js ] || [ src -nt dist/main.js ]; then
    echo "     building… (dist stale or missing)"
    npm run build >/dev/null
  fi
  : > "$BACKEND_LOG"
  nohup node dist/main.js > "$BACKEND_LOG" 2>&1 &
  pid=$!
  for i in $(seq 1 15); do port_up 3001 && break; sleep 1; done
  port_up 3001 && c_ok "up on :3001 (pid $pid, log: $BACKEND_LOG)" \
                || { c_fail "failed to bind :3001 — see $BACKEND_LOG"; tail -20 "$BACKEND_LOG"; exit 1; }
fi

# check MQTT connection status from the log
if grep -q "Connected to broker" "$BACKEND_LOG" 2>/dev/null; then
  broker=$(grep -oE "mqtt://[^ ]+" "$BACKEND_LOG" | tail -1)
  c_ok "MQTT connected → $broker"
else
  broker=$(grep -oP 'MQTT_BROKER_URL=\K\S+' "$ROOT/apps/excubia-server/.env")
  c_skip "MQTT not yet connected (target: $broker) — will keep retrying"
fi

# ---- 3. dashboard ----------------------------------------------------------
c_head "3/3  Dashboard (Vite preview)"
cd "$ROOT/apps/excubia-dashboard"
if port_up 4173; then
  c_skip "already up on :4173"
else
  if [ ! -d dist ] || [ src -nt dist ]; then
    echo "     building… (dist stale or missing)"
    npm run build >/dev/null
  fi
  : > "$DASH_LOG"
  nohup npm run preview > "$DASH_LOG" 2>&1 &
  pid=$!
  for i in $(seq 1 15); do port_up 4173 && break; sleep 1; done
  port_up 4173 && c_ok "up on :4173 (pid $pid, log: $DASH_LOG)" \
               || { c_fail "failed to bind :4173 — see $DASH_LOG"; tail -20 "$DASH_LOG"; exit 1; }
fi

# ---- summary ---------------------------------------------------------------
cat <<EOF

────────────────────────────────────────────
  READY
────────────────────────────────────────────
  Dashboard   http://localhost:4173
  Backend API http://localhost:3001
  MinIO UI    http://localhost:9090
  MQTT        mqtt://localhost:1883
  DB          postgresql://excubia:excubia2026@localhost:5432/excubia

  Logs:  tail -f $BACKEND_LOG   /   tail -f $DASH_LOG
  Stop:  ./scripts/dev-down.sh
────────────────────────────────────────────
EOF

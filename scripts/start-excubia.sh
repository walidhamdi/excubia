#!/bin/bash
# Excubia — Lance toute la stack en dev
# Usage: ./scripts/start-excubia.sh
#
# Environment overrides (export before running, or set in ~/.excubia.env):
#   ROOT                — repo root (default: $HOME/excubia)
#   JETSON_SSH_HOST     — user@host for the MQTT tunnel (default: hamdi@192.168.10.13)
#                         Empty string ("") disables the tunnel — use this when
#                         MQTT runs locally via apps/excubia-edge/docker-compose.yml.
#   JETSON_MQTT_PORT    — remote MQTT port on the Jetson (default: 1883)
#   LOCAL_MQTT_PORT     — local tunnel-bound port (default: 1885)
#
# Containers are now split per repo context:
#   apps/excubia-server/docker-compose.yml  — db, redis, minio, grafana
#   apps/excubia-edge/docker-compose.yml    — mqtt (mosquitto)

set -euo pipefail

ROOT="${ROOT:-$HOME/excubia}"
JETSON_SSH_HOST="${JETSON_SSH_HOST:-hamdi@192.168.10.13}"
JETSON_MQTT_PORT="${JETSON_MQTT_PORT:-1883}"
LOCAL_MQTT_PORT="${LOCAL_MQTT_PORT:-1885}"

echo "========== EXCUBIA STARTUP =========="

echo "[1/4] Démarrage Docker — server context (db + redis + minio + grafana) et edge context (mqtt)..."
(cd "$ROOT/apps/excubia-server" && docker compose up -d)
(cd "$ROOT/apps/excubia-edge"   && docker compose up -d)

if [ -n "$JETSON_SSH_HOST" ]; then
  echo "[2/4] Tunnel MQTT vers Jetson ($JETSON_SSH_HOST:$JETSON_MQTT_PORT → localhost:$LOCAL_MQTT_PORT)..."
  ssh -L "${LOCAL_MQTT_PORT}:localhost:${JETSON_MQTT_PORT}" "$JETSON_SSH_HOST" -N -f 2>/dev/null || true
  echo "Tunnel OK"
else
  echo "[2/4] Tunnel MQTT désactivé (JETSON_SSH_HOST vide) — backend doit utiliser mqtt://localhost:1883"
fi

echo "[3/4] Backend NestJS..."
cd "$ROOT/apps/excubia-server" && npm run start:dev &
sleep 5

echo "[4/4] Dashboard React..."
cd "$ROOT/apps/excubia-dashboard" && npm run dev &

echo "========== EXCUBIA READY =========="
echo "Dashboard: http://localhost:5173"
echo "Backend:   http://localhost:3001"
echo "Mobile:    cd apps/excubia-mobile && npx expo start --web"

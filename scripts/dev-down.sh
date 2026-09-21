#!/usr/bin/env bash
# ============================================================================
# Excubia — dev-down
# Stops what dev-up.sh started, in reverse order.
#   --hard   also removes docker volumes (destroys DB data — asks first)
# ============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

c_ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
c_skip() { printf '  \033[33m·\033[0m %s\n' "$*"; }
c_head() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

DOCKER=""
if docker info >/dev/null 2>&1; then DOCKER="docker"
elif sudo -n docker info >/dev/null 2>&1; then DOCKER="sudo docker"
else echo "⚠  need docker or sudo docker access"; exit 1
fi

c_head "1/3  Dashboard (:4173)"
if ss -tlnp 2>/dev/null | grep -q ':4173'; then
  pkill -f "vite preview" 2>/dev/null || true
  sleep 1
  c_ok "stopped"
else
  c_skip "not running"
fi

c_head "2/3  Backend (:3001)"
if ss -tlnp 2>/dev/null | grep -q ':3001'; then
  pkill -f "node dist/main.js" 2>/dev/null || true
  sleep 1
  c_ok "stopped"
else
  c_skip "not running"
fi

c_head "3/3  Docker services"
cd "$ROOT/apps/excubia-server"
if [ "${1:-}" = "--hard" ]; then
  read -p "  ⚠  --hard will DELETE the postgres + minio + mosquitto volumes. Type YES: " confirm
  if [ "$confirm" = "YES" ]; then
    $DOCKER compose down -v
    c_ok "stopped + volumes removed"
  else
    $DOCKER compose down
    c_ok "stopped (volumes kept)"
  fi
else
  $DOCKER compose down
  c_ok "stopped (volumes kept — use --hard to also wipe data)"
fi

# Le compose de l'edge n'heberge plus de broker : mosquitto a rejoint celui
# du serveur, arrete juste au-dessus. On arrete donc le service `edge`
# lui-meme, s'il tourne — et seulement s'il tourne, pour que ce script reste
# utilisable sur une machine qui n'a jamais lance l'edge.
cd "$ROOT/apps/excubia-edge"
if [ -f docker-compose.yml ] && $DOCKER ps --filter 'name=excubia-edge' --format '{{.Names}}' | grep -q excubia; then
  $DOCKER compose down
  c_ok "edge stopped"
fi

echo ""
c_ok "everything down"

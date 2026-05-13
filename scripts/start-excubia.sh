#!/bin/bash
# Excubia — Lance toute la stack en dev
# Usage: ./scripts/start-excubia.sh

ROOT="$HOME/excubia"

echo "========== EXCUBIA STARTUP =========="

echo "[1/4] Démarrage Docker (Postgres + MQTT + MinIO)..."
cd "$ROOT/infra" && docker compose up -d

echo "[2/4] Tunnel MQTT vers Jetson..."
ssh -L 1885:localhost:1883 hamdi@192.168.10.13 -N -f 2>/dev/null
echo "Tunnel OK"

echo "[3/4] Backend NestJS..."
cd "$ROOT/apps/excubia-server" && npm run start:dev &
sleep 5

echo "[4/4] Dashboard React..."
cd "$ROOT/apps/excubia-dashboard" && npm run dev &

echo "========== EXCUBIA READY =========="
echo "Dashboard: http://localhost:5173"
echo "Backend:   http://localhost:3001"
echo "Mobile:    cd apps/excubia-mobile && npx expo start --web"

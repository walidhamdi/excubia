#!/bin/bash
# Excubia — Open the SSH tunnel that forwards the Jetson MQTT broker to localhost.
#
# Environment overrides:
#   JETSON_SSH_HOST     — user@host for the MQTT tunnel (default: hamdi@192.168.10.13)
#   JETSON_MQTT_PORT    — remote MQTT port on the Jetson (default: 1883)
#   LOCAL_MQTT_PORT     — local tunnel-bound port (default: 1885)

set -euo pipefail

JETSON_SSH_HOST="${JETSON_SSH_HOST:-hamdi@192.168.10.13}"
JETSON_MQTT_PORT="${JETSON_MQTT_PORT:-1883}"
LOCAL_MQTT_PORT="${LOCAL_MQTT_PORT:-1885}"

echo "Connexion tunnel MQTT vers Jetson ($JETSON_SSH_HOST:$JETSON_MQTT_PORT → localhost:$LOCAL_MQTT_PORT)..."
ssh -L "${LOCAL_MQTT_PORT}:localhost:${JETSON_MQTT_PORT}" "$JETSON_SSH_HOST" -N -f
echo "Tunnel MQTT actif!"

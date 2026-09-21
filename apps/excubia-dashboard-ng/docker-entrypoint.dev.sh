#!/bin/sh
# ============================================================================
# Prepare le conteneur de developpement, puis lance la commande demandee.
#
# `npm ci` uniquement si le volume de dependances est vide : il efface
# node_modules avant d'installer, l'executer a chaque demarrage couterait
# plusieurs minutes a chaque `up`.
# ============================================================================
set -e

if [ ! -x node_modules/.bin/ng ]; then
  echo "[entrypoint] node_modules absent — installation des dependances (premier demarrage)…"
  npm ci
else
  echo "[entrypoint] dependances deja presentes — installation ignoree."
fi

echo "[entrypoint] demarrage : $*"
# `exec` : la commande devient PID 1 et recoit donc SIGTERM directement,
# ce qui permet a `docker compose down` de s'arreter proprement.
exec "$@"

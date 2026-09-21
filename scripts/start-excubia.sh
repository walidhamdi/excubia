#!/usr/bin/env bash
# ============================================================================
# Excubia — start-excubia (OBSOLETE)
#
# Ce script decrivait une architecture qui n'existe plus. Il etait faux sur
# six points a la fois, et chacun produisait un echec different :
#
#   - ROOT=$HOME/excubia          le depot n'est plus forcement la
#   - infra/ a la racine          supprime, un compose par application
#   - mosquitto dans l'edge       le broker vit dans le compose du serveur
#   - tunnel SSH vers le Jetson   192.168.10.13 est injoignable
#   - `docker compose up -d`      demarre aussi `backend`, qui prend :3001
#   - « db + redis + grafana »    ni redis ni grafana n'existent
#
# Le reparer aurait produit un quasi-doublon de dev-up.sh — et c'est
# exactement la divergence de deux scripts jumeaux qui a cree ces six ecarts.
# Il redirige donc, plutot que de mentir.
# ============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cat <<EOF
start-excubia.sh est obsolete. Deux scripts le remplacent :

  ./scripts/demo-up.sh   demonstration complete — infra, backend, tableau de
                         bord ET simulateur de boitiers. C'est celui-ci qu'il
                         faut pour montrer le parcours defaut -> ordre.

  ./scripts/dev-up.sh    developpement — infra, backend compile, apercu Vite.
                         Pas de simulateur.

Arret des deux : ./scripts/dev-down.sh
EOF

if [ -t 0 ]; then
  read -r -p $'\nLancer demo-up.sh maintenant ? [o/N] ' reply
  case "$reply" in
    [oOyY]*) exec "$ROOT/scripts/demo-up.sh" ;;
  esac
fi
exit 0

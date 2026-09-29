# ============================================================================
# Shell interactif du conteneur de developpement.
# Charge par `docker exec -it excubia-frontend-ng bash`.
# ============================================================================

# `ng serve` seul n'ecoute que sur la loopback DU CONTENEUR : la redirection de
# port ne verrait rien, et on retomberait sur le symptome « port occupe mais
# muet ». On cable donc --host ici plutot que d'exiger de le retaper. Les
# autres sous-commandes (ng build, ng test, ng generate…) passent intactes.
ng() {
  if [ "$1" = "serve" ]; then
    shift
    command ng serve --host 0.0.0.0 --port 4201 "$@"
  else
    command ng "$@"
  fi
}

cat <<'BANNER'

  excubia-dashboard-ng — conteneur de developpement

    ng serve     demarre le serveur   (cable sur --host 0.0.0.0 --port 4201 :
                                       sans cela la redirection de port ne
                                       verrait rien depuis votre navigateur)
    ng build     build de production
    npm test     tests unitaires (Vitest)

  Puis ouvrir http://localhost:4201 — Ctrl+C ici pour arreter le serveur.

BANNER

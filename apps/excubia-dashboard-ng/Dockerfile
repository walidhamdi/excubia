# ============================================================================
# excubia-dashboard-ng — image nginx statique (variante host-build)
#
# POURQUOI host-build : meme raison que le backend et le dashboard React — le
# reseau bridge de Docker est peu fiable pour `npm ci` sur cette machine. On
# construit le bundle Angular sur l'hote (ou le reseau fonctionne) et on ne
# copie que la sortie compilee.
#
# Prerequis (une fois, avant `docker compose up --build`) :
#   cd apps/excubia-dashboard-ng
#   nvm use                                   # Node 24 — voir .nvmrc
#   npm ci
#   npm run build                             # produit dist/excubia-dashboard-ng/browser/
#
# Difference avec le Dockerfile React : l'URL de l'API n'est PAS figee dans le
# bundle. Le build de production cible `/api` (origine relative) et nginx
# proxifie vers BACKEND_URL, evalue au DEMARRAGE du conteneur. Changer de
# backend ne demande donc aucune reconstruction.
# ============================================================================

FROM nginx:alpine

# Le builder Angular ecrit dans dist/<projet>/browser (et non dist/ comme
# Vite) : `browser/` contient le SPA, `prerendered-routes.json` et les
# licences tierces restent en dehors de l'image.
COPY dist/excubia-dashboard-ng/browser /usr/share/nginx/html

# Place en `templates/` et non `conf.d/` : l'entrypoint de nginx:alpine
# substitue les ${VARIABLES} des templates au demarrage, puis ecrit le
# resultat dans /etc/nginx/conf.d/default.conf.
COPY nginx.conf.template /etc/nginx/templates/default.conf.template

# Valeur par defaut ; surchargee par docker-compose.
ENV BACKEND_URL=http://host.docker.internal:3001

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

# ============================================================================
# excubia-dashboard — nginx static image (host-build variant)
#
# WHY host-build: same reason as the backend — docker bridge network is
# unreliable for `npm ci` on this laptop. We build the Vite bundle on the
# host (where the network works fine) and ship only the compiled dist/.
#
# Prerequisite (run once before `docker compose up --build`):
#   cd apps/excubia-dashboard
#   npm ci
#   npm run build             # produces dist/
#
# Because the build happens on the host, VITE_API_URL is baked in from the
# host's .env (not the compose arg). To change the API URL for a container,
# edit .env then rebuild locally, THEN docker compose up --build.
# ============================================================================

FROM nginx:alpine

# Static site — just copy the pre-built bundle.
COPY dist /usr/share/nginx/html

# SPA fallback so React Router URLs survive a hard refresh — see nginx.conf.
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]

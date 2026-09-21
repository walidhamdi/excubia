# ============================================================================
# excubia-server — NestJS backend image (host-build variant)
#
# WHY host-build instead of multi-stage:
#   The docker bridge network on this laptop is unreliable — `npm ci` inside
#   a container times out or resets connections against registry.npmjs.org
#   even though the host reaches npm in <1s. Building in-container is the
#   textbook approach, but it needs a healthy docker daemon (fixed MTU +
#   custom DNS in /etc/docker/daemon.json). Until that daemon config is in
#   place, we do it the reliable way: build on the host, ship the artifacts.
#
# Prerequisite (run once before `docker compose up --build`):
#   cd apps/excubia-server
#   npm ci                    # populates node_modules/
#   npm run build             # produces dist/
#   npx prisma generate       # produces node_modules/.prisma/client
#
# Restoring the multi-stage builder later:
#   `git log -p apps/excubia-server/Dockerfile` — the previous multi-stage
#   version is in git history. Bring it back once daemon.json is fixed.
# ============================================================================

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

# Copy pre-built artifacts straight from the host. Order matters for docker
# layer caching: package.json changes rarely, dist/ changes every code edit.
COPY package.json package-lock.json ./
COPY node_modules ./node_modules
COPY dist ./dist
COPY prisma ./prisma

EXPOSE 3001

# `prisma migrate deploy` on start is still the right pattern — it applies
# any pending migrations to whatever DB DATABASE_URL points at before the
# app opens its first Prisma query. Idempotent, safe to re-run.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]

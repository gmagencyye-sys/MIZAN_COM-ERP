# MIZAN ERP — Unified Backend Core Production/Staging Container (ADR-023)
# NOTE: Database migrations are NEVER executed automatically on container startup.
# In this image (no `tsx` / devDependencies), run migrations separately BEFORE deploying schema changes:
#   DATABASE_MIGRATOR_URL="postgresql://..." node dist/migrate.js
#   (equivalent to `npm run db:migrate:dist`; dev checkout also supports `npm run db:migrate`).
# RAILWAY VOLUME PERMISSIONS:
# This container runs as non-root `USER node` with `/var/lib/mizan/media` created as `node:node` (`0700`).
# Railway mounts persistent Volumes owned by `root`; when attaching a Railway Volume at
# PRIVATE_MEDIA_STORAGE_DIR, set `RAILWAY_RUN_UID=0` in Railway service variables so the mount
# is writable without assuming `node` owns the root-mounted volume (or adjust ownership in an
# external mount/init setup before running as non-root on other platforms).

FROM node:22-slim AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts

RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    PRIVATE_MEDIA_STORAGE_DIR=/var/lib/mizan/media

COPY package.json package-lock.json ./
# NOTE: Do NOT pass --omit=optional (74 optional packages belong to firebase-admin/@google-cloud/* runtime).
# Remove ONLY the 2 devOptional peer packages retained by drizzle-orm's optional peerDependenciesMeta.
RUN npm ci --omit=dev \
    && rm -rf node_modules/@electric-sql/pglite node_modules/@types/pg \
    && (rmdir node_modules/@electric-sql 2>/dev/null || true) \
    && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /var/lib/mizan/media \
    && chown -R node:node /var/lib/mizan/media \
    && chmod 0700 /var/lib/mizan/media

USER node

EXPOSE 3000

CMD ["node", "dist/server.js"]

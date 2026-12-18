# MIZAN ERP — Unified Backend Core Production/Staging Container (ADR-023)
# NOTE: Database migrations are NEVER executed automatically on container startup.
# Run `npm run db:migrate` separately with DATABASE_MIGRATOR_URL before deploying schema changes.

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
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist

RUN mkdir -p /var/lib/mizan/media \
    && chown -R node:node /var/lib/mizan/media \
    && chmod 0700 /var/lib/mizan/media

USER node

EXPOSE 3000

CMD ["node", "dist/server.js"]

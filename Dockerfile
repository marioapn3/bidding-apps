FROM node:22-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
ENV REALTIME_URL=http://realtime:3002
COPY --from=dependencies /app/node_modules ./node_modules
COPY . .
RUN npm run build && rm -rf .next/standalone/data

FROM base AS realtime-dependencies
COPY realtime/package.json realtime/package-lock.json ./
RUN npm ci --omit=dev

FROM base AS realtime
ENV NODE_ENV=production REALTIME_HOST=0.0.0.0
COPY --from=realtime-dependencies --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node realtime/*.mjs ./
USER node
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3002/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "start.mjs"]

FROM base AS runner
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
RUN mkdir -p /app/data /app/.next/cache && chown -R node:node /app
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --chown=node:node docker/start-app.mjs ./docker-start.mjs
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:3000/login').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "docker-start.mjs"]

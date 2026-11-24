# Gridline — zero-dependency Node server + static PWA
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    BOTS=16 \
    MAX_PLAYERS=32 \
    SEED=7

WORKDIR /app
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY engine ./engine
COPY public ./public
COPY maps ./maps
# performance telemetry (server/telemetry.js) is written here: a volume in docker-compose.yml (the root is read-only)
RUN mkdir -p /app/telemetry && chown node /app/telemetry

USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null || exit 1
STOPSIGNAL SIGTERM
CMD ["node", "server/index.js"]

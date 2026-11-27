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
COPY fieldkit ./fieldkit
COPY public ./public
COPY maps ./maps
COPY tools/precompress.js ./tools/
# the static files compressed once, here, into .static-cache (server/static-files.js): a container start (and every
# restart) then reads them back instead of brotli-compressing ~31 MB at max quality, ~1 min of a whole core
RUN node tools/precompress.js
# performance telemetry (server/telemetry.js) is written here: a volume in docker-compose.yml (the root is read-only)
RUN mkdir -p /app/telemetry && chown node /app/telemetry

USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null || exit 1
STOPSIGNAL SIGTERM
# a 16 MB young generation: V8 grows it to 64 MB by default for the tick's short-lived garbage, ~100 MB more resident
# memory for no faster ticks (measured: 0.204 vs 0.206 ms a tick with 32 bots)
CMD ["node", "--max-semi-space-size=16", "server/index.js"]

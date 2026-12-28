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
# which commit this is built from (server/build-info.js, shown on the title): passed in as build args, since no part of
# .git goes into the image (in a git worktree .git is a file, so copying its refs fails). docker-compose.yml passes them
# from the shell: GIT_COMMIT=$(git rev-parse HEAD) GIT_BRANCH=$(git rev-parse --abbrev-ref HEAD) docker compose up -d --build
# Left empty, the title shows no build.
ARG GIT_COMMIT=""
ARG GIT_BRANCH=""
ENV GIT_COMMIT=$GIT_COMMIT \
    GIT_BRANCH=$GIT_BRANCH
COPY tools/precompress.js ./tools/
# the commanders: the terminal one, run inside the container (docker exec -it gridline node tools/commander.js: its
# admin commands are answered only from loopback, which a port published through Docker or a proxy never is), and the
# web one, on ADMIN_PORT (server/admin-web.js; signed in with ADMIN_TOKEN)
COPY tools/commander.js tools/commander-core.js ./tools/
COPY tools/web-commander ./tools/web-commander
# the level editor on the title (STATIC_APART in server/static-files.js: only what its page and worker import is served)
COPY tools/editor ./tools/editor
COPY tools/graphics.js tools/graphics.css ./tools/
# the static files compressed once, here, into .static-cache (server/static-files.js): a container start (and every
# restart) then reads them back instead of brotli-compressing ~31 MB at max quality, ~1 min of a whole core
RUN node tools/precompress.js
# performance telemetry (server/telemetry.js) is written here: a volume in docker-compose.yml (the root is read-only)
# and the play history (server/history.js: who played, when, how long; the commanders' History view)
# and players' profiles (server/profiles.js), which must outlive the container: their own volume
RUN mkdir -p /app/telemetry /app/history /app/profiles && chown node /app/telemetry /app/history /app/profiles

USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/healthz >/dev/null || exit 1
STOPSIGNAL SIGTERM
# a 16 MB young generation: V8 grows it to 64 MB by default for the tick's short-lived garbage, ~100 MB more resident
# memory for no faster ticks (measured: 0.204 vs 0.206 ms a tick with 32 bots)
CMD ["node", "--max-semi-space-size=16", "server/index.js"]

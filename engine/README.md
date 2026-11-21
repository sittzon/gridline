# Engine

The reusable, game-independent part of Gridline: transport, wire codec, netcode, PWA delivery and (later)
rendering infrastructure. Plain ES modules, no dependencies, identical in Node and the browser where shared.

- `core/` - math, seeded RNG, noise, `mat4`, ray tests (served at `/engine/core/`).
- `wire/` - `codec.js` (`Writer` / `Reader`), `delta.js` (delta snapshots, `SnapshotBaselines`) (served at `/engine/wire/`).
- `client/` - browser only (served at `/engine/client/`):
  - `connection.js`: `Connection`, a resilient WebSocket session (reconnect with backoff, resume token, clock sync from ping/pong, jitter, delta snapshots rebuilt and confirmed). A game subclasses it with `hello()`, `readWelcome(r)`, `ackMessage(tick)`, `pingMessage()`, `message(type, r)`.
  - `snapshots.js`: `SnapshotBuffer`, the snapshots an interpolating client renders between.
  - `predict.js`: `InputQueue` (unconfirmed inputs, acked and replayed), `absorbError` / `decayError` (the visual offset that hides a correction).
  - `timeline.js`: `EventTimeline`, world events held until the interpolated timeline reaches them.
  - `pwa.js`: `registerWorker({ path, every, onUpdate })`, `reloadForUpdate({ key, maxTries, retryAfter, timeout, onStart, onLimit })` (update the service worker and reload onto a new build, a version mismatch's cure; capped per minute), `installPrompt(onAvailable)`.
- `server/` - Node only, never served:
  - `ws.js`: an RFC 6455 WebSocket server.
  - `sockets.js`: `attachWebSockets(server, { path, allowedOrigins, maxPerIp, trustProxy, maxPayload, onConnection })`, with liveness pings.
  - `session.js`: `EventQueue`, `SnapshotSession` (per connection: events, then the snapshot as a delta against the newest one the client confirmed; backpressure), `createNetStats`.
  - `loop.js`: `startLoop({ rate, step, bytes, log })`, a fixed-step loop with tick timing.
  - `static.js`: `createStaticHost({ mounts, dev, sw, headers, log })`, compressed static hosting and the generated service worker (`sw: { name, path, template, lazy, bypass, shell }`).
  - `http.js`: `sendJson`, `fromLoopback`, `adminRoute`, `lanAddresses`.
- `pwa/` - `sw.js`, the service-worker template; the host injects one config (`name`, `version` = hash of the assets, `assets`, `lazy` prefixes cached on first use instead of at install, `bypass` prefixes never answered, default `/ws` `/api` `/healthz`, and the navigation `shell`). Never served as is.

Nothing in here may import from `shared/`, `server/` or `public/`. The plan and the phases are in
`docs/engine-plan.md`. This directory becomes its own repository and comes back as a git subtree at the same path.

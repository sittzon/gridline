# Engine

The reusable, game-independent part of Gridline: transport, wire codec, netcode, PWA delivery and (later)
rendering infrastructure. Plain ES modules, no dependencies, identical in Node and the browser where shared.

- `core/` - math, seeded RNG, noise, `mat4`, ray tests (served at `/engine/core/`).
- `wire/` - `codec.js` (`Writer` / `Reader`), `delta.js` (delta snapshots, `SnapshotBaselines`) (served at `/engine/wire/`).
- `server/` - Node only, never served:
  - `ws.js`: an RFC 6455 WebSocket server.
  - `sockets.js`: `attachWebSockets(server, { path, allowedOrigins, maxPerIp, trustProxy, maxPayload, onConnection })`, with liveness pings.
  - `session.js`: `EventQueue`, `SnapshotSession` (per connection: events, then the snapshot as a delta against the newest one the client confirmed; backpressure), `createNetStats`.
  - `loop.js`: `startLoop({ rate, step, bytes, log })`, a fixed-step loop with tick timing.
  - `static.js`: `createStaticHost({ mounts, dev, sw, headers, log })`, compressed static hosting and the generated service worker.
  - `http.js`: `sendJson`, `fromLoopback`, `adminRoute`, `lanAddresses`.
- `pwa/` - `sw.js`, the service-worker template; the host injects `__NAME__`, `__VERSION__` and `__ASSETS__` (never served as is).

Nothing in here may import from `shared/`, `server/` or `public/`. The plan and the phases are in
`docs/engine-plan.md`. This directory becomes its own repository and comes back as a git subtree at the same path.

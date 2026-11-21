# Engine

The reusable, game-independent part of Gridline: transport, wire codec, netcode, PWA delivery and (later)
rendering infrastructure. Plain ES modules, no dependencies, identical in Node and the browser where shared.

- `core/` - math, seeded RNG, noise, `mat4`, ray tests (served at `/engine/core/`).
- `wire/` - `codec.js` (`Writer` / `Reader`), `delta.js` (delta snapshots, `SnapshotBaselines`) (served at `/engine/wire/`).
- `server/` - `ws.js`, an RFC 6455 WebSocket server (Node only, never served).
- `pwa/` - `sw.js`, the service-worker template; the host injects `__NAME__`, `__VERSION__` and `__ASSETS__` (never served as is).

Nothing in here may import from `shared/`, `server/` or `public/`. The plan and the phases are in
`docs/engine-plan.md`. This directory becomes its own repository and comes back as a git subtree at the same path.

# Editor spike: houses, in 3D

A throwaway that answers one question: can one object of a generated map be edited with nothing else changing?
(Yes: `docs/map-editor-plan.md`, "The spike".) It changes no game file: `patches.js` patches four modules in memory
as they load. It saves nothing.

    node tools/editor/spike/server.js [level]        # then http://localhost:8091 (PORT); level: east-glen, 18, 42@desert ...
    node --import ./tools/editor/spike/hooks.js --test tools/editor/spike/spike.test.js    # about 4 min, Node 22.15+

Click picks, drag moves, R turns, Del deletes, the Place buttons add a house, Ctrl/Cmd Z undoes. Fly with WASD and
Q/E, look with the right button, F frames what's picked.

| File | |
|---|---|
| `world.js` | the model: base + edits, `compile`, `load`, `placer`, the catalogue |
| `refs.js` | every field that holds a box or building id |
| `transform.js` | a house moved and turned in quarter turns |
| `patches.js` | the game changes the real phases need |
| `server.js` | 127.0.0.1, read-only |
| `editor.js`, `editor.css` | the 3D editor over the game's renderer |

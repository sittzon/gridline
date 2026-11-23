# Editor spike: houses, in 3D

A throwaway that answers one question: can one object of a generated map be edited with nothing else changing?
(Yes: `docs/map-editor-plan.md`, "The spike".) It changes no game file: `patches.js` patches three client modules in
memory as the server sends them. Its base is the map file the server built. It saves nothing.

Superseded by the editor itself (`tools/editor/`, `npm run editor`), which carries over its model, transforms and the
game changes in `patches.js` (now in the game: placed houses' trim, door hinges and colours, floor tiles). Its server no
longer starts, since those patches' anchors have changed; its tests still run.

    node tools/editor/spike/server.js [level]        # then http://localhost:8091 (PORT); level: east-glen, 18, 42@desert ...
    node --test tools/editor/spike/spike.test.js    # about 4 min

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

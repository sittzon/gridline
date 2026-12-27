# Several matches on one server: investigation and plan

Status: all six steps built (2026-11-25): several matches (`server/lobby.js`), made and joined over the socket, listed at `/api/matches`, run from the terminal commander, picked, joined by code or made from the title's lobby (`public/js/lobby.js`), played as a series, run by their match commander (`server/commands.js`, `public/js/command.js`), with the next map voted on at each round's end.

## What is asked

- One server hosts several matches at once. The title screen lists the running matches; a player joins one or creates one.
- Public or private matches. A private match is joined with a 4-character code and is not listed.
- How a match picks its maps: random, or a list the creator chooses (authored levels, saved maps or seeds). The number of rounds a team must win to win the match. Bonus: players vote on the next map on the round-end card.
- Bots: none, a fixed number, or enough to fill the open places.
- At least one open public match always runs.
- Whoever creates a match is its **match commander**, shown as `<nick> [CMD]`. They get some of the terminal commander's commands (time, weather, reset, kick, ...). When they leave, the role is offered to the remaining players in join order, each with a time limit. If nobody accepts, the match ends. Bots can never be commander. (A player on a touch device couldn't be either at first; since changed: anyone connected can.)

## Where the code stands

The good news: almost nothing is global. `Game` (`server/game.js`) owns its map, players, vehicles, environment, wildfire, event queue and stats. `shared/` has no module-level state that changes (`createMap` shadows `MAP_SIZE` etc. in a local scope), and `server/routes.js` keys its road graphs by map in a `WeakMap`. Five `Game`s side by side in one process ran fine in the measurement below. **A match is a `Game`.** What assumes there is only one sits round the edges:

| Where | Assumes one game |
|---|---|
| `server/index.js` | `const game`: the loop's `step`, `/api/status`, `/api/stats`, `/api/admin`, `/healthz`, telemetry's `level()`, the WebSocket's `onConnection`, shutdown |
| `Game` constructor | builds its first map **synchronously** on the calling thread (`loadMap` -> `maps.build`): 260-710 ms. Fine at start-up, a stall for every match on a server that is already running |
| `MapFiles` (`server/maps.js`) | one per `Game`, and `/maps/<hash>.glmap` is served from that one. It keeps the 3 newest files (`KEEP`): with several matches sharing a store, one match's round change could drop a file another match's clients are still downloading |
| `fieldkit/server/loop.js` | one `step()` wrapped in one `try`: an exception in one match's update would skip every match after it in that tick |
| `handleConnection` / `attach` | the HELLO goes straight into this game; a resume token is looked up in this game's players only |
| `public/js/early.js`, title (`startSpectating`, `#serverInfo`, `#mapLine`) | `/api/status` is "the" battle: the map to preload, the line on the title, the battle the title watches |
| `tools/commander.js` | one `/api/stats`, one viewer socket, commands with no match named |
| `sanitizeName` | allows `[` and `]`: anyone can already call themselves `Bob [CMD]` |

## Measured cost of a match

On this machine (10 cores), `npm run bench -- --ticks 1800 --bots 32` (one match, 32 players, 16 confirming clients, 4 viewers):

- `game.update()` 0.14 ms a tick, a snapshot broadcast 0.15 ms (every third tick), p99 tick 0.63 ms, max 1.25 ms. The budget at 60 Hz is 16.7 ms.
- Bandwidth: **8.5 KB/s per client**, so ~270 KB/s (~2.2 Mbit/s) for a full 32-player match.

Five `Game`s in one process (East Glen, 18, 42, 99, 20, 24 bots each, no clients):

- Heap: ~10 MB per standard map, ~12 MB per 600 m map (51 MB for all five).
- Building the map: 260-710 ms each, on the calling thread.
- All five ticking: 0.72 ms per tick in total.

So the CPU of one Node thread is not the limit for a handful of matches: on paper ~30-50 full matches fit in a tick, though bot fights, destruction and fires make some ticks costlier (a building's collapse and `settleStructures` are the spikes to watch). In practice the limits are, in order: **upload bandwidth** (ten full matches ~2.7 MB/s, ~22 Mbit/s), **map builds** (must stay off the loop's thread), the **p99 of the sum** of all the matches' ticks, then memory. A server cap is needed anyway (below), starting low (e.g. 8 matches, 128 humans) and raised after measuring with `bench-server` extended to N matches.

If one thread ever is not enough, matches can move into `worker_threads` (a match per worker; the main thread keeps the sockets and passes bytes both ways). The `Game` doesn't change for that, so it can wait until the numbers ask for it.

## Proposed design

### Server: a `Lobby` over the matches

A new `server/lobby.js` owns the matches and everything shared between them:

```
Lobby
  matches: Map<matchId, Match>        Match = { id, code|null, public, name, created, game: Game, rules, commander, ... }
  maps: MapFiles                      one store for all matches; serves /maps/<hash>.glmap
  tokens: Map<token, matchId>         resume tokens -> the match the player is in
  update()                            each match's game.update() in its own try/catch
  handleConnection(ws, ip)            reads HELLO, finds or creates the match, hands the socket to its Game
  list()                              public matches for the title (/api/matches)
  ensurePublic()                      keeps the house match running (below)
```

- **One loop, every match in it:** `startLoop({ step: () => lobby.update() })`. Each match is updated in its own `try`; a match that throws a few times in a row is ended (its players get a kick message and go back to the title), the rest carry on. Each `Game` keeps its own `stats`; `loop.live()` stays per process, and `lobby` sums the bytes.
- **Map building off the thread:** `new Game()` takes an already-built map. Creating a match first runs `maps.prebuild(level)` (the worker in `server/map-worker.js`, as round changes do now) and only then makes the `Game`; until it's ready the match shows as "preparing" in the list and the creator waits on a progress card. The start-up house match may keep building synchronously.
- **One `MapFiles` for all:** the `/maps/` route is the lobby's. `KEEP` becomes "every file a match is playing or has just played" (a reference count per match, plus a short grace after a round change) rather than the 3 newest. The `built` cache (8 levels' bytes) is shared too, so two matches on East Glen build it once.
- **Ids stay per match.** Player ids (u8), vehicle and box ids are per `Game`, as now; nothing on the wire names a match after the handshake.
- **Chat, events, rosters, callouts, the bot brain:** already per `Game`. Nothing crosses matches.

### The house match: "at least one open public match"

Recommendation: the server always runs one **house match** that nobody owns: no match commander, the server's own rules (today's `DEFAULT_ROTATION`, bots filling, `BOT_DIFFICULTY`), and only the terminal commander can change it. `ensurePublic()` (every few seconds) starts another house match when the last public one with room is full or has ended. Why not let the player-made public match count: its commander could kick everyone, make it private, or leave and end it, and the server would briefly have no open match; a house match can't be taken over.

An empty player-made match ends after a while (no humans for 2 minutes; bots alone don't keep it alive). An empty house match beyond the first stops too, and the first one could drop its bots while no human is in it and no one watches (saves CPU on an idle server).

### Joining: the handshake

Today: socket -> `C.HELLO(version, token, name, flags)` -> `S.MAP` -> `C.MAP` -> `WELCOME`.

New: `C.HELLO` gains what to join (bump `PROTOCOL_VERSION`):

- `join <matchId>` (from the list), `join <code>` (private), `create <rules>`, or nothing (the house match: what an old flow, the tests and `bench-server` do).
- the `flags` byte grows: bit 0 viewer (as now), bit 1 the client says it is a touch device (see "touch rule" below).

The server answers `S.MATCH` (match id, code if you created a private one or joined by code, the match's name and rules, whether you are its commander) and then the usual `S.MAP` handshake inside that match. A failed join (no such code, full, ended, banned) is an `S.KICK` with the reason, as "Server is full" is now. Resume: the token alone finds the match (`lobby.tokens`), so a reload lands back in the same match within the 30 s grace.

The match list is plain HTTP, `GET /api/matches` (public matches only: id, name, map, biome, round, score and rounds to win, humans / bots / max, time and weather, whether you can join), polled every few seconds while the title is up. It is the only new HTTP route a browser can reach, and it reveals nothing that the title doesn't already show today.

Creating goes over the socket, not over HTTP: the WebSocket endpoint already has the origin check and the per-IP connection limit, and the request then belongs to the connection that becomes the commander.

### Title screen

- **The lobby is drawn like the deploy screen:** the map of the selected match from above, as the deploy map shows it, with the list and the controls round it. Picking a match and joining it is then the same view the camera already flies down from into the battle (`spectateCam`, `G.watchK`), so a later step can zoom from the lobby's overview straight down onto that match's battlefield instead of cutting to it.
- A **match list** panel in the menu (a `.reg` panel, yellow for what can be pressed): map, biome, players, round score, a JOIN button per row; a "join with code" field (4 characters, upper-cased, the ambiguous ones taken out); "Create match".
- **Create match** form: public / private; maps: random, or a list (authored levels, saved maps the server has loaded, seeds 1-`SEED_MAX`; an "add" picker, drag to reorder); rounds to win (1-5); bots: none / count / fill; bot difficulty; max players (up to 32); optionally starting time and weather. Default everything so that "Create" alone starts a sensible match.
- **What the title watches:** today a viewer connection watches the one battle. With a list it could watch the selected row (a viewer HELLO with a match id): moving through the list changes the battle behind the menu. Viewers of private matches are refused.
- `early.js`: `/api/status` keeps describing the house match, so the first paint is as fast as now; the map preload stays a guess that is right whenever the player joins the house match.
- Deploy screen and HUD: the match's name and code (for private ones: a "copy code" button, shown to everyone in the match, since the point is to pass it on), the series score ("NORTH 2 - 1 SOUTH · first to 3").

### Match rules on the server

`Game` today takes `levels`, `mapRotation`, `bots`, `botFill`, `botDifficulty`, `maxPlayers`, `weather`, `startHour` once, from the env. A match passes them from its rules instead, checked by the server:

- **Maps:** `random` draws from the allowed pool (seeds 1-`SEED_MAX`, the authored levels, saved maps the server has loaded) with `nextLevel`'s different-biome rule; `list` uses the given keys as `levels` with `mapRotation` on. Every key goes through `levelAllowed` and `parseLevelKey`; saved maps only from the server's library as loaded (a match commander never makes the server read a file).
- **Rounds to win:** new `Game` fields `roundsToWin` and `seriesWins = [0, 0]`. `checkRoundEnd` adds the round to the series; when a team reaches `roundsToWin`, the card says the match is won (`E.ROUND` with a "match over" value), and after it the match ends: players go back to the title with the result (or, simpler, the series starts again on the next map: worth asking, see open questions). Draws (`winner === 2`, from an ended round) don't count.
- **Bots:** `none` = `bots: 0`; `count` = `botFill: false, bots: n`; `fill` = `botFill` with the target at `maxPlayers`. `balanceBots` already lets humans take bots' places.

### Map voting on the round-end card (bonus)

- At the round's end the server picks the candidates: 3 (or 4) levels from the match's pool, the rotation's next always among them, the map just played left out, at most one per biome where it can.
- They go out in the snapshot's common part while `phase === 1` (it already carries the next map's seed and key), with the vote counts. `C.VOTE (index)` from a player, one vote each, changes allowed; bots don't vote.
- The vote closes 5 s before the card ends (`ROUND_END_TIME` is 15 s; it may need to grow to 20). Highest count wins, ties to the rotation's next.
- **The map build is the catch:** `prepareNext` builds the next map in a worker as the card opens and `info().next` lets clients download it during the card. With a vote, either build all candidates (3 workers x 0.3-0.7 s CPU, each round, each match), or build only once the vote closes and accept a short wait at the change. Recommended: build the rotation's next at once (as now) and the vote's winner if it is another; a big map then appears a moment late, which `MapFiles.build` already copes with.
- The commander can override the vote (`map <key>`): it simply sets `pendingLevel`, as the terminal commander's `map` does.

### The match commander

**Showing it:** the role is a bit in the roster (`S.ROSTER`, a flags byte that already holds the bot bit), and the client draws the `[CMD]` suffix. It is never part of the name: `sanitizeName` should take `[CMD]` (in any case, with any spacing) out of every player's name, so nobody can pass for one. Protocol bump.

**What a match commander may do** (a new `C.CMD` message carrying the same JSON-ish commands as `/api/admin`, through one shared command function so the terminal and the game can't drift apart):

| Command | Match commander | Terminal (server admin) |
|---|---|---|
| time, weather | yes | yes |
| reset round, next map / end round | yes, limited (one every 30 s) | yes |
| map `<key>` | from the match's pool / allowed list only | any allowed, saved maps read from disk |
| kick | yes, with a ban from **this match** for its lifetime (token and IP), a few per minute at most | yes |
| mute, move to team, rebalance | yes | yes |
| bot difficulty, bot count | yes | yes |
| public / private, new code | yes | yes |
| hand over the role | yes, to a chosen eligible player | can set any eligible player as commander |
| end match | yes | yes, any match |
| anything about the server (other matches, SEED_MAX, files on disk, stats) | no | yes |

The menu for it: a "Match" tab in the pause menu (it already has a game-drawn pointer and gamepad support), plus `/time 06:30`-style chat commands for keyboard players. Every command is checked on the server against `player === match.commander`; the client's tab is only a view. Each command is announced in chat ("Bob [CMD] set the weather to storm"), as the terminal's bot difficulty already is, so the match can see what the commander does.

**Bot difficulty is server-wide today** (`game.setBotDifficulty`, only the terminal). Per match is natural now, since each `Game` has its own `botDifficulty`.

**Handover when the commander leaves:**

1. The commander's socket closes: nothing happens for the reconnect grace (30 s now, `disconnectedAt`), since a reload or a short drop must not cost the role. Commands are unavailable meanwhile. Leaving with "Leave match" starts the handover at once.
2. The queue: humans in the match by join time (`p.joinedAt`, a new field), skipping bots, touch devices and anyone who already declined this time round.
3. The first gets an offer (`S.OFFER`: a card "You've been offered match command - ACCEPT / DECLINE", 20 s). Accept: they're commander, everyone is told. Decline or time out: the next in line.
4. After the whole queue has passed (changed 2026-12-26: the match used to end here, on a player who simply hadn't seen the card): command passes by itself to whoever has been in the match longest, before anyone who declined. The only one left, and a match still in its lobby, get no question: they have it at once. The match goes on while someone is in it.

Edge cases: the player being offered leaves -> next at once; a new player joins mid-handover -> goes to the end of the queue; the old commander comes back during the offers -> recommend they get it back only if nobody has accepted yet; nobody connected -> command waits for the next one who is, and the lobby ends the match once it has been empty `emptyMs`.

**The touch rule** is a client claim: the browser says whether it is a touch device (`input.isTouch`), and a player can lie (a desktop browser with touch emulation, or a modified client). That's acceptable as long as the rule is about the controls (the commander tab needs a pointer and a keyboard), not about security: nothing a commander can do is unsafe for the server, only for that match.

### The terminal commander (`tools/commander.js`)

- `/api/stats` grows a `matches` array (id, public, code, name, commander, humans, bots, map, round, series score, bytes out, avg tick) and takes `?match=<id>` for the full per-match detail it gives now. `/api/admin` commands take a `match` field (default: the house match), so the current tool keeps working on the house match unchanged.
- The tool gets `--match <id|code>`, a key to cycle matches (the viewer socket reconnects with a viewer HELLO for that match), and a matches pane in the sidebar (the server's totals: matches, humans, bots, out KB/s, tick ms and budget %).
- New admin commands: `matches` (list), `end <match>`, `commander <match> <player>`, `create <rules>` (a house match with given rules), `caps` (show / set `MAX_MATCHES`, `MAX_HUMANS`).
- It stays the superuser: it can act on any match, a match commander can't stop it, and it doesn't count as anybody's commander. The two names will be confused: in the game the role should be called **match commander**; in the docs and the terminal's own help the tool could be called the **server console** (the npm script name can stay).

## Server integrity and security

- **Caps, all env vars:** `MAX_MATCHES` (8 to start), `MAX_HUMANS` across all matches, `MAX_BOTS` across all matches (bots are the CPU), a per-IP limit on matches created (1 open match per IP, 3 created per 10 minutes), a minimum time between a commander's heavy commands (reset, map change: each costs a map build or a world reset). `MAX_PLAYERS` stays the per-match ceiling. Refusals are a kick-message on the create, as "Server is full" is.
- **Map builds are the expensive thing a player can now trigger.** One match creation or map change = one worker running 0.3-0.7 s of CPU. Cap the builds running at once (e.g. 2, queued), cap per-IP creation, and cache by key (already done: `built`, shared across matches).
- **Private codes:** 4 characters from a 31-character alphabet (no 0/O, 1/I/L) is ~920,000 codes; with at most 8 matches, a guesser hits one with probability ~1 in 100,000 per try. Fine if tries are limited: a failed code costs the IP its socket and counts against a per-IP limit (e.g. 10 a minute, then refused for 10 minutes). Codes are random (`crypto.randomInt`), never reused while the match runs, not in `/api/matches`, not in `/api/status`, not in telemetry, and private matches refuse viewers. A commander can roll a new code if it leaks.
- **A match commander's powers stay inside their match.** Every command checks the match the player is in; nothing reads files; map keys only from the allowed pool; no free text reaches the log or other matches except chat.
- **Match names:** simplest and safest is no free text: "Bob's match" from the creator's sanitised name (already 16 characters of letters, numbers, `_-.[]`). Free-text names would need the same sanitising and would be a new place for abuse in a public list.
- **Kicks and rejoining:** a kick from a match bans the token and the IP from it for its lifetime. IP bans hit everyone behind the same NAT (a LAN party, a school): a trade-off to accept or soften (token only, IP for a few minutes).
- **Spoofing the role:** `[CMD]` comes from the roster bit, and names can't contain it (above).
- **Isolation of failures:** each match's update in its own `try`; a match that keeps throwing is ended alone. A crash of the whole process now ends every match at once, so `shutdown` should tell each match's players, as it does now for one.
- **Telemetry:** `level()` describes one game; with matches it should report the match the client is in. Telemetry is posted over HTTP outside the socket, so the client would send its match id with the batch, or the field is dropped. Never the private code.
- **What doesn't change:** origin check and per-IP connection limit on the socket, the message rate limit per player (`msgBudget`), the admin routes (loopback, secret, no Origin), the map file route (only maps the server built).

## Other effects and risks

- **Protocol:** HELLO, `S.MATCH`, `S.OFFER`, `C.CMD`, `C.VOTE`, `C.OFFER` (accept/decline), the roster's commander bit, the snapshot's vote counts. One `PROTOCOL_VERSION` bump for all of it; old clients reload as now. The wire fingerprint (`test/wire.test.js`) changes with the roster: refresh its GOLDEN once, intentionally. The map fingerprint (`test/fingerprint.js`) doesn't change.
- **Tests that start the server** assume one battle and an old HELLO: an empty "what to join" must keep meaning the house match.
- **Bench tools:** `bench-server` should get `--matches N` so the cost of N matches together (and the p99 of their sum) is measured before raising `MAX_MATCHES`.
- **Bot difficulty in `/api/stats` and chat** is a single number today; per match now.
- **Map rotation env vars** (`SEEDS`, `LEVELS`, `MAP_ROTATION`) become the house match's rules.
- **The editor's game server** (`npm run editor`, "Play") and the `gridline-*` launch configs run a single quiet battle: they keep doing that through the house match.
- **The title's preloaded map** (`early.js`) is a guess at the house match: joining another match downloads its map after the handshake, as a round change does now (a few hundred KB, compressed).
- **Phones:** another panel on the title costs nothing at play time. The list polls `/api/matches` only while the title is up.

## Open questions for the decision

1. **After the match is won:** back to the title for everyone, or a new series on the next map with the same commander and players?
2. **Handover's last offer:** "repeated to the second in line once more": second in line of the original queue (the first person who was offered after the commander), or the next one after the last refusal? The plan reads it as the person who was offered second.
3. **A match with no eligible player** (only touch players): end it as the rule says, or let it carry on without a commander?
4. **Does a returning commander get the role back** if they come back after the grace, while the offers are still going round?
5. **House match count:** one always, plus as many as needed to keep one with room? Or exactly one?
6. **Commander kicks:** a ban for the match's lifetime, or a few minutes?

## Order of work

1. **Lobby with one match** (done), no visible change: `server/lobby.js` (`Lobby`: `add`, `create` - the first map built in a worker via `MapFiles.prepare`, then only decoded - `end`, `update` with a `try` per match and a non-house match ended after 5 errors in 10 s, `handleConnection` to the house match, `closeAll`, `bytesTotal`); one `MapFiles` for every match (`Game`'s `maps` option; each `Game` holds this round's and last round's file, `hold` / `release`, and the 3 newest unheld files stay too); `Game.close(reason)`. `server/index.js` routes the loop, the socket, `/maps/` and shutdown through the lobby; the admin routes, `/api/status` and the commander still speak of the house match (`/api/stats` adds `matches`). Tests: `test/lobby.test.js`. `npm test` passes (wire fingerprint unchanged); `bench-server` as before (update 0.13 ms, snapshot 0.14 ms, 8.5 KB/s a client). HELLO's "what to join" moved to step 2: until there is something to join it would only be a protocol bump.
2. **Several matches, created over the socket** (done; `PROTOCOL_VERSION` 84):
   - Wire (`shared/protocol.js`): C.HELLO ends with what to join (`JOIN`: `HOUSE`, `ID` u16, `CODE` str, `CREATE` str rules JSON; `writeJoin` / `readJoin` / `readHello`; a hello without it joins the house match). The lobby answers `S.MATCH` (u16 id, u8 `MATCH_FLAG` public / house / creator, str code - only in a private match - str name, `readMatch`) before the map handshake. `public/js/net.js` sends `net.join` (null: the house match) and keeps `net.match`.
   - Lobby (`server/lobby.js`): reads the hello itself and hands the socket to the match's `Game.handleConnection(ws, ip, hello)`. A resume token finds its player's match first (unless the hello names another). House matches: the first never ends; when every one is full another starts from the env's options (`ensureHouse`), and one beyond the first ends when empty. Player-made matches (`createFromRules`) end after `emptyMs` (2 min) with no humans. Codes: 4 of `CODE_CHARS` (31 letters and digits, no 0/O/1/I/L), from `crypto.randomInt`, case and spaces ignored on entry.
   - Rules (`server/rules.js`): a closed schema (`public`, `maps`: `random` or up to 12 keys, `roundsToWin` 1-5 - kept for step 4, `bots`: `none` / `fill` / 0-31, `botDifficulty`, `maxPlayers`, `hour`, `weather`), checked against what the house match may play (`levelAllowed`: the seed ceiling, saved maps loaded), turned into `Game` options (`gameOptions`). A number of bots stays that many as humans join (`Game`'s `botsFixed`) until the match is full.
   - Caps (`DEFAULT_CAPS`; env `MAX_MATCHES` 8, `MAX_HUMANS` 128, `MAX_BOTS` 128 - the bot targets added up): 2 matches being made at once, 1 open player-made match and 3 made per 10 minutes per address, 10 wrong codes a minute per address then refused for 10 minutes.
   - Routes (`server/index.js`): `GET /api/matches` (public matches, no codes). `/api/stats?match=<id>` (the match's own stats, plus `match` and `matches` with codes and addresses: admin only). `/api/admin` commands take `match` (default: the first house match), plus `matches`, `end` (any but the first house match), `create` (`rules`, outside the per-address limits; `adminRoute` now awaits a promise).
   - Terminal commander: `--match <id | code>`, `[` / `]` to step through the matches (it reconnects as a viewer of that one, a private one by its code), the matches in the sidebar, commands to the match watched, `matches`, `end` (y/n), `create [private] [maps a,b] [bots none|fill|N]`.
   - `bench-server --matches N`: four full matches cost four times one (0.55 ms a tick together, 0.14 ms each, p99 2.0 ms; 93 MB heap).
   - Tests: `test/lobby.test.js` (rules, private codes, resume, joining by id, the limits, empty matches ending, a second house match when the first is full). Checked in the browser: the title watches and Deploy joins the house match as before.
   - Not yet: a match's `roundsToWin` does nothing until step 4; the address limits treat a LAN party behind one address as one player.
3. **Title screen: the lobby** (done):
   - `MATCHES` on the title (now its only button, DEPLOY: see the changes below) opens `#lobby`, laid out as the deploy screen (shares its CSS): the camera flies up from the title's shot to `overheadCam` on the deploy dive's curve (`lobbyFlight`, `G.lobbyK`, `LOBBY_DUR` 1.6 s; back down on Back or Esc), and `hud.drawLobby` draws the map sheet over the watched match (`hud.drawSheet`, now shared with `drawDeploy`: edge, grid, cable cars, flags, masts named by team, HQs) with both sides' soldiers and vehicles, faded in as the camera arrives.
   - The panel (`public/js/lobby.js`, `LobbyScreen`): the public matches from `/api/matches` every 3 s (name, humans / max and bots, map and biome, tickets or ROUND OVER; a private match being watched is listed too, with its code); picking one makes the title's viewer watch it (`net.join`, `net.connect('', true)`: its map comes in as at a round change, the last frame held meanwhile); JOIN (Enter) deploys into it - its map is already loaded. A private code field (4 characters, upper-cased as typed). "Create a match": visibility, maps random or chosen (the house rotation, authored and saved maps from `/api/matches` `levels`, plus any seed), rounds to win, bots, bot skill, players; CREATE AND DEPLOY.
   - Switching the watched match (added after step 6): the match on screen plays on while the picked one's map file downloads (`/api/status?match=`, `net.download`) and its road texture is painted in the worker (the row says LOADING); then the frame just drawn is captured with the lobby's sheet (`G.captureNext` right after `renderer.render`, the canvas's lower-left `w` x `h`, onto `#lobbySwap`), the viewer moves to the new match behind it, and once the new battlefield has drawn a few frames (`G.welcomes`, `stepLobbySwap`) it slides in and pushes the old view out (`startLobbyPush`: the Web Animations API on `#lobbySwap`, `#glWrap` - a wrapper round the GL canvas, whose own transform is the render scale - and `#lobbyMap`; 0.85 s; from the right for a match further down the list, else from the left). A newer pick, Back or a join cancels it; with nothing live on screen it just switches. `G.lobbySwap` shows the state in the console.
   - `S.MATCH` (`net.match`, `h.match` in `main.js`) sets `net.join` to the match the socket is in (by id, or a private one by code), so a reconnect or the title after Leave match goes back to it, never "create" again. The deploy screen names a player-made match (`#matchLine`), a private one with its code and Copy code.
   - Refusals (wrong code, full, "you already have a match open", a match that couldn't be made) show in the lobby, which watches on; a viewer whose match ends goes back to the house match.
   - Checked in the browser: list, switching the watched match (East Glen to the archipelago), a wrong code, joining a private match by code, making a match from the form (private, chosen maps plus a seed, 4 bots), leaving and watching it again, portrait layout. Not checked: a gamepad (`padMenu` works the panel, as the title's).
4. **Series** (done; `PROTOCOL_VERSION` 85). Open question 1 decided: when a team wins the match, everyone goes back to the title (the match ends); a new series would keep a match running with nobody choosing to stay.
   - Server (`Game`'s `roundsToWin`, from the rules; 0 for house matches, which rotate as before): `checkRoundEnd` adds the round to `series`; at `roundsToWin` the round's winner is `matchWinner`, the next map isn't built, and when the card's time is up `onMatchOver(winner)` runs once (`matchDone`): the lobby ends the match with "NORTH won the match 2–1". A round the admin calls (`endRound`) or restarts never counts. A `Game` with no lobby (tests) starts a new series instead.
   - Wire: the snapshot's common part carries `u8 roundsToWin, u8 series[0], u8 series[1]` after the round state (a viewer or a player joining mid-series has it at once). The wire fingerprint changed by exactly these bytes (checked by taking them out: the old hash came back) and its GOLDEN was refreshed.
   - Client: `G.roundsToWin`, `G.series`, `G.matchWon`; a pip per round under the ticket bar (`#series`, `hud.seriesBar`: FIRST TO N, filled per round won); the round-end card shows the tally, and a match-winning round says MATCH WON / MATCH LOST and BACK TO THE LOBBY IN N S. A kick in game that won't be retried (the match over, the admin) takes down the game screen (`clearGameScreen`, shared with Leave match) and the title watches the open battle again.
   - Elsewhere: `/api/matches` and the lobby list show `2–1 of 3`; the commander's sidebar shows the series.
   - Tests: `test/lobby.test.js` (a series won 2–1 with an admin-called round in between that doesn't count, the match ended and its player told; a `Game` alone starting over). Checked in the browser: the pips in a match, both cards, the title after the match ends.
5. **Match commander** (done; `PROTOCOL_VERSION` 86). Open questions decided: 2 - "second in line" is the second of the queue made when the commander left (with them gone, the first two eligible players by join time); 3 - a match where nobody can take command ends, as the rule says; 4 - a commander who comes back after the 30 s grace is a new player at the end of the line (their old soldier and token are gone by then); 6 - a commander's kick keeps the player's token out for the match's life and their address for 10 minutes (others may share it).
   - `server/commands.js` `runCommand(game, c, { admin, by })`: one command function for the admin route and the match commander (`C.CMD`, JSON). The commander gets time, weather, bots, mute, team, teams, kick (3 a minute, with the ban), map (the match's maps or any level already loaded: never a file read), reset (map and reset one per 30 s), public / private / code, handover, end; each is answered to them alone (✓ / ✗ chat line) and announced to the match ("Magpie [CMD] set the clock to 06:00"). The admin gets everything, and `handover` from the admin sets the commander at once (`commander <name>` in the terminal tool).
   - `Game`: `commandable` and `matchHooks` (public / private / new code / end, set by the lobby for player-made matches; the match is told again with `S.MATCH`), `commander`, `canCommand` (human, connected; at first not a touch screen either, since changed: see below), `setCommander`, `bans`. The maker of a match is its commander (`Lobby.enter`); a touch screen couldn't make a match at first (since changed).
   - Handover: when the commander's soldier is removed (after the reconnect grace, a kick, a timeout) `updateHandover` offers command (`S.OFFER` seconds and why; `C.OFFER` yes / no; 20 s each) to the eligible players by join time, newcomers joining the end of the line; after the whole line the second in line once more; then `onNoCommander` and the lobby ends the match. `handover` by the commander offers it to one player, who may decline (it stays).
   - Wire: the roster's flags byte has bit 1 for the commander, and `readRosterEntry` gives `name` with " [CMD]" (so every place a name shows has it) and `base`. `sanitizeName` takes "[CMD]" (any case, spaced, nested) out of every name. The wire fingerprint is unchanged (its battle has no commander).
   - Client (`public/js/command.js`, `CommandUi`): the pause menu's Match tab, only for the commander (the match and its code, public / private, new code, time, weather, bot skill, map, restart round, even teams, each player with move / mute / hand over / kick, end match; kick, restart and end ask twice); slash commands in chat (`/help`); the offer card (Y accept, N decline, a countdown). The lobby list and the terminal tool name each match's commander.
   - Tests: `test/lobby.test.js` (names, the maker commands and the roster says so, no match from a touch screen, commands refused from others, the restart limit, a kick that keeps the player out, private with a code told to everyone, the offers by join order skipping a touch screen with a repeat to the second in line and the match ending, handing on declined and accepted). The tests found a bug in the repeat offer (it skipped the player it had just queued). Checked in the browser: the typed "[CMD]" stripped and the real mark shown, chat commands answered and announced, the Match tab, the offer card. Not checked: a gamepad on the Match tab and the offer card (the card's buttons work with the pause menu's pointer; there is no pad button for it).
6. **Map voting** on the round-end card (done; `PROTOCOL_VERSION` 87).
   - Server (`Game.startVote` / `voteCounts` / `closeVote`, `VOTE` in `game.js`): in any match whose maps rotate, at a round's end (and when the admin or commander ends it with "next") the options are the rotation's next and up to two more of the match's own maps (not the one just played, other lands first). `C.VOTE` u8 from a player (one each, a change replaces it; viewers can't, bots don't); it closes 5 s before the card ends: most votes win, a tie or no votes the rotation's next (`pendingLevel`, built in a worker then). A map named by the admin or the commander (`endRound(key)`), a match won, or a one-map rotation means no vote. The result is said in chat.
   - Wire: in the snapshot's round-over part, after the next map: u8 options, each u32 seed, str key, u8 votes, then u8 open. The wire fingerprint is unchanged (its battle doesn't reach a round's end).
   - Client: `G.vote`; the round-end card lists the maps with their votes and a bar (`hud.voteHtml`), 1 / 2 / 3 or a click votes (`castVote`, `hud.onVote`), ours outlined, the winner marked once closed. The resume hint stays off the card.
   - Fixed with it: during the card the client prefetched the next map from `/api/status`, which is the house match's; it now asks `/api/status?match=<id>` (a private match with `&code=`), and fetches again when the vote moves the next map.
   - Tests: `test/lobby.test.js` (the options, votes changed and counted, closed with time left, the round on the map voted for; a tie keeps the rotation; a named map, before or during the card, means no vote; one map, no vote). Checked in the browser on a real round's end: the card, a click counted, the vote closing and the next round on the map voted for. Not checked: a gamepad (no button for it; the card's buttons need a pointer or touch).

Steps 1-2 were the risky part (the server's shape); 3-6 built on them one at a time.

## Changes after the six steps

- **Touch players can command** (2026-11-25, the user's call): the Match tab lives in the pause menu, which a phone opens with its II button, so the rule that only a non-touch player may be commander is gone. `canCommand` is any connected human; a phone can make a match; HELLO's touch flag is gone (an old client's bit 1 is ignored, so no protocol bump).
- **The title has one button**, DEPLOY, which opens the lobby; a match is joined from there (JOIN, or Enter). The title's old DEPLOY (straight into the match on screen) and its Matches button are one button now.
- **No "Connecting…" flash** on the notice line while the lobby switches matches: the title's own viewer opening a connection says nothing (`status` in `main.js`), nor does its map loading while the lobby is open (the row says LOADING). A server that's gone still shows "Connection lost — reconnecting".
- **The lobby's view is the plain map**: the title's tilt-shift "miniature" (`uMini`: blurred top and bottom, toy colours) fades out as the camera climbs to the lobby (`1 - smoothstep(lobbyK)`).
- **JOIN from the lobby goes straight to the deploy screen**: the flight from the title's shot to the overview (`G.fromTitle`) is skipped when the shot is already the overview (`overhead > 0.5`). It held the overview's fog at ground level all the way (nothing to climb), which washed the map out to a white sheet with only the roads showing.
- **The overview's far plane reaches the whole map** (`renderer.js`: 1500 m, or the camera's height plus 1.5 map sizes while `overhead` is on): on a narrow portrait screen the deploy and lobby overview climbs to fit the map across it (a 600 m level from ~1.9 km), and everything lower than the hilltops was clipped - the archipelago showed only its island tops in the sea.
- **Any saved map in `maps/` can be chosen for a new match**, not only those named in `LEVEL` / `LEVELS` at start-up: `/api/matches` lists them all (`saved: true` until read; the create form calls them "saved map"), and making a match on one reads and checks it in a worker (`readSavedMapOffThread`, `server/library-worker.js`: ~100-200 ms that would otherwise stall every match) into the server's shared saved maps, kept until the file changes (`stamp`: size and time). A file that isn't a playable map is refused with the reason (no server paths in it). A commander's map change still never reads a file, so the Match tab offers only saved maps already read.
- **A made match opens in its match lobby** (2026-11-26): no longer straight into battle. Phase 2 of the snapshot (protocol 89): the deploy screen becomes the lobby (MATCH LOBBY, the humans in by team, the commander's START MATCH; others see WAITING FOR <commander>); START counts down 5 s for everyone, then bots join and everyone still on the screen deploys at their HQ together. Players can still switch team, class and squad while waiting; a map change in the lobby swaps the map and keeps waiting. Tests: `test/lobby.test.js` (match lobby).

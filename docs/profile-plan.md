# Player profiles, friends and ranks: plan

Status: all five steps built (2026-12-07). Step 5: parties (`server/friends.js`: a squad's worth of friends on one server; the leader invites friends who are on, each accepts; when the leader goes into a match the members on the title follow at once into the leader's side and squad, those playing elsewhere get a line and a Join; a member away two minutes leaves; a bot makes room in a full squad) and the desktop app's friends on the network (`/api/presence`, a challenge signed as a join is; `electron/main.cjs` asks every Gridline server it finds every 15 s and shows who's where in the connect window and its own pages' Friends box, with Go). A device whose code was replaced elsewhere is told so in its Friends box. Step 4, ranks: XP, levels and ranks worked out from a record (`shared/ranks.js`: score, plus 200 a round won and 100 a medal; level n from 500 x (n - 1)^2 XP; a rank's name per band of levels), the level in the roster (the scoreboard's badge) and a line when a round's end promotes a player, the career on the Profile card (level and progress, time per class, maps, service counts, bests), and the leaderboards (`server/leaders.js`, `/api/leaders`, the title's Leaderboards box and the pause menu's Ranks tab): everyone here or friends, this week, this season (a calendar quarter) or all time, by XP, score per hour, win rate, K/D or kills, for one map or class, a minimum of rounds for the ratios, the player's own row. Step 3, friends: `server/friends.js` and `public/js/friends.js` - requests from the pause menu's Friends tab (*In this match*), by name and tag and by invite link (opened, it makes the two friends at once: the link was the inviter's to give), presence per server for players and title screens, Join into a friend's match, side and squad, friends marked on the scoreboard and first in the squad picker, a line on screen for a request or a friend arriving, appear offline, block, remove; a friendship is in both players' documents, so it holds on any server both play on. Step 1, the quiet profile: keys on the device and in the desktop app, the signed hello, one place at a time, bans and mutes by profile, the profile on the history's sessions, the per-profile records in `server/profiles.js` on their own Docker volume, pruning, the Profile card on the title and in the pause menu. Step 2, the profile code: codes (`shared/profile-code.js`), Reveal / Copy / Use a code / New code on the card, *Played before?* on a new profile's title, Play on another device with its QR code (`fieldkit/client/qr.js`) and `#profile=` link, records moved to a new code's key and the old key refused, the profile document synced through servers, the desktop app's code on its own pages only. Not built yet: the one-time *note your profile code* nudge; friends asked for from a click on the scoreboard itself (the menu's Friends tab lists the players in the match instead); (step 5 is built: see the status.) The play history it builds on is in place (`server/history.js`: sessions made of rounds, a record per round, the device played on).

## What is asked

- A player profile that works for **both kinds of player**: someone who just wants to play and never thinks about it, and someone who plays a lot and wants their progress kept, ranked and compared.
- The same profile on **several servers** (the desktop app's local server, a server run with Docker or `npm start`, a friend's) and on **several devices** (desktop and phone).
- **Friends**: find each other in games and deploy in the same squad.
- **No central service.** Anyone can run their own server without relying on anything run by the game's author: no email sign-in, no account server, no global presence or leaderboards. Anything that crosses servers goes through the player's own device or links they share.
- The player must always understand what's going on and where their data is.

## The idea in one paragraph

A profile is a key pair made quietly on the player's device the first time they deploy. The public key is their player ID; each server records stats under it. The private key never leaves the player's devices except as the **profile code**, a short code the player can write down or carry to another device with a QR code. Servers check a signature, so they never learn the code. Each server keeps its own record of each player. Friends are mutual and kept in the profile; each server shows which friends are on it.

## For the player who just plays: nothing to do

- On the first Deploy the game makes a profile and keeps it in the browser (or the app). The player types a name and plays, as now.
- Each server remembers them by it, so their record builds from the first match.
- The pause menu and title have a **Profile** card that says plainly: *"Your record on this server. Each server keeps its own."*
- A brand-new profile's title shows one line: *"Played before? Enter your profile code"*, so someone in a new browser or a private tab gets back to their own profile instead of starting over.

## The profile code

- Shown on the Profile card, hidden behind **Reveal**, with **Copy** and **New code**.
- `K7QM-2XPA-9RTV-HC`: 64 random bits as 13 characters of Crockford's base32 and a check character (no I, L, O or U; case, spaces and dashes don't matter, O reads as 0 and I / L as 1), so a typo is caught rather than giving someone else's profile. The profile's key is made from the code (SHA-512 of it under a label): the code is all there is to carry. 64 bits is far past guessing for a game profile (millions of core-years at a scalar multiplication each), and short enough to type; words were planned, but a key worth having needs ~6 words from a 2048-word list. A profile made before codes (step 1's random key) gets a code at once, its old key kept to hand its record on.
- **Use a code** on any Profile card: that device becomes that profile.
- After a few matches the game nudges once: *"Keep your progress: note your profile code."* (not built yet)
- **New code** makes a new key. The old key signs a short *moved to* note; the next time the player joins a server that knows the old key, the server moves their record across and stops accepting the old key. A leaked code is fixed this way.

### Playing on another device

- **Play on another device** on the Profile card shows a QR code holding the server's address with the code after `#` (`http://192.168.1.20:8080/#profile=...`). Browsers never send what follows `#` to the server, so the code isn't sent over the network. The page takes the code, saves the profile, and removes it from the address bar.
- The address in the QR code must be one the other device can reach: the app's local server gives its LAN address (it knows it from LAN discovery, and *Allow LAN Players* is on by default); a server joined by name gives that name; a page showing `localhost` uses the LAN address, and says so when there is none rather than showing a code that won't work.
- A device with no camera: type the code into its Profile card.

### One place at a time

A profile plays in one place at a time. Joining from a second device takes over the soldier, and the first device drops to the title with *"You're playing on another device."* This belongs in the first step: as soon as a profile identifies a player, two copies of them in one match would split their stats and could be abused.

## How the server knows it's you

- At HELLO the client sends its public key. The server answers with a challenge (random bytes plus the server's own address); the client signs `{ challenge, server address, time }`; the server checks the signature. Signing the server's address means a server can't pass a signature on to log in as you somewhere else.
- The resume token stays as it is: it does a different job (finding the match a dropped connection was in).
- This changes the protocol, so it bumps `PROTOCOL_VERSION`.
- **Crypto with no dependencies:** Ed25519. `crypto.subtle` has it in current browsers and Node, but only on secure pages (`localhost` and HTTPS). A LAN game over plain `http://192.168.x.x` gets no `crypto.subtle`, so the client carries a small pure-JS Ed25519 (a port of tweetnacl's signing, ~300 lines, in `fieldkit/`) for that case. The desktop app signs in Node either way. The server verifies with Node's `crypto`.

## Where things are kept

| Where | What |
|---|---|
| **The browser** | the profile (key and settings), in local storage (`gl.profile`). Kept separately per server address (each address is its own origin), so a browser player enters their code once per new server. A different browser, or a private tab, starts with nothing. |
| **A private tab** | storage wiped when the tab closes: without a code a throwaway profile; with the code, yourself for that session and nothing left behind. The right way to play on someone else's computer. |
| **The desktop app** | the profile in its user data folder (encrypted with Electron's `safeStorage`), used for every server the app opens through `game-preload.cjs` (`gridlineApp.profile.sign(payload)`: pages get signatures, never the key). No code needed in the app. |
| **A server** | `profiles/` beside `history/` (gitignored, a Docker volume; `PROFILES_DIR`, `PROFILES=0` off): one record per public key, below. It must outlive the server: see *Kept across redeployments*. |

### Kept across redeployments

A server's profiles are its players' progress: a rebuilt or redeployed server must come back with every one of them.

- **Docker:** a named volume, as `telemetry` and `history` are. The container's root is read-only (`read_only: true`), so without one the store couldn't be written at all. In `docker-compose.yml`:
  ```yaml
  volumes:
    - profiles:/app/profiles     # player profiles, records and friends (server/profiles.js)
  ...
  volumes:
    profiles:
  ```
  and in the `Dockerfile`, `/app/profiles` made and owned by `node` beside the other two (`mkdir -p` / `chown`). `docker compose up -d --build` keeps named volumes; only `docker compose down -v` deletes them, which the README should warn about.
- **`npm start`:** `profiles/` in the checkout, gitignored; `PROFILES_DIR` puts it anywhere.
- **The desktop app:** in the app's user data folder, as its server's other files are, so an update to the app keeps it.
- **Never lost to a crash or a kill:** every write goes to a temporary file that is then renamed over the old one (as `open.json` is), so a killed container leaves the old record or the new one, never half a file. Changes are written within a minute (the history's checkpoint) and at shutdown.
- **Missing or unreadable store:** the server says so loudly at start (as history does) and plays on without profiles, rather than starting an empty store over the real one.
- **Backups:** the store is plain JSON files in one folder, so backing up the volume (or copying the folder) is enough. A note in the README on how.

### What a server keeps per profile

- First and last seen, the names used, the latest device and form (from `deviceFacts`, as history keeps them).
- Running totals, updated as each session closes in `history.js`: sessions, hours, rounds, wins, losses and draws, kills, deaths and score, the summed round stats (`st`), medals, time per class, rounds per level, XP and level.
- Mutes and bans (today they're per match by token or address: these follow the profile).
- The latest **profile document**: name, loadouts, attachments, last class. Signed by the profile and timestamped per field. The server keeps the newest and hands it to whichever device the player joins from, so settings follow them between devices that share a server. Device settings (controls, quality, `gl.quality`, benchmarks, touch layout) never sync.
- Friendships and requests between profiles it has seen (below).
- **Throwaway profiles go:** a profile with under 10 minutes of play that hasn't been back in 30 days is forgotten, so private tabs and one-off browsers don't fill the records and leaderboards.

History (`sessions-YYYY-MM.jsonl`) gets the profile's public key (`pid`) on every session record. Sessions without one (from before, or an old client) are grouped by name as now and marked unverified in the commanders' History view.

## Friends

- **Mutual:** one asks, the other accepts. Ways to ask:
  - in a match, from a name on the scoreboard or roster (**Add friend**): the other gets a card, Accept / Decline;
  - by **friend tag**, the name with a short tag from the key (`Magnus·a3f9`): the request waits on that server until they next join it;
  - by **invite link or QR code**: opens the server, the match, and a request.
- The list is part of the profile, so it travels with the code and the QR code. Each server keeps the friendships between profiles it has seen, so it can show who's on.
- **Presence is per server:** a server shows a player only those mutual friends who are on that server. No server can show a friend on another server; invite links bring friends across. The desktop app can ask the servers on its LAN, and a server answers only for mutual friends.
- **On the title:** a Friends panel, *"Anna — Open battle, Vael, squad Baker"* with **Join**, and *"Erik — last seen 2 days ago"*. The match list marks matches with friends in them.
- **In play:** friends marked on the roster and map; *"Anna joined the match"*.
- **Same squad:** Join next to a friend puts you on their side and in their squad if there's room (`SQUAD_SIZE`), else the same side and the next free squad. The deploy screen's squad picker lists friends' squads first. Their squad leader's beacon and orders work as for any squadmate.
- **Team balance:** friends choosing the same side is evened out with bots, as now. If humans pile onto one side, a limit on how many more humans one side may have can follow.
- **Control:** *Appear offline* (friends don't see you or your match), **Block** (stops their requests and hides their chat for you; they can still be in your matches), **Remove friend** (for both). Nobody can find where someone is by knowing their tag alone.
- **Parties (later):** friends group up on the title and go into matches as one, on one side and squad.

## Ranks and leaderboards (for those who play a lot)

Every server ranks its own players: each server vouches only for what it saw.

- **XP and a level** from score, wins, objectives and medals, shown beside the name in the roster and on the round-end card.
- **A leaderboard per server**: this week, this season, all time; by score per hour, win rate, K/D, per class and per map; only players past a minimum of rounds. A **friends** board beside it.
- **A career page** in the pause menu: rounds, classes, maps, medals, best rounds (history keeps all of it per round).
- **Across servers**, if ever: the player's own client can keep each server's record of them and show the sum, labelled as its own copy. No global board.

## Protocol and server changes

- `C.HELLO`: the public key and the signed challenge reply (a challenge message from the server before the welcome, or carried in the existing handshake after `S.MATCH`). The profile document rides along when it has changed.
- New messages for friend requests, accepts, presence and invites; the roster gains a friend flag per player for the receiving client.
- `game.js`: players carry `pid`; a second connection with the same `pid` takes over (as a resume does); mutes and bans by `pid`.
- `history.js`: `pid` on sessions; profile totals updated as sessions close; summaries grouped by `pid ?? name`.
- New `server/profiles.js`: the store, the totals, friendships, pruning; atomic writes; its own volume in `docker-compose.yml` and folder in the `Dockerfile`.
- The commanders: players by profile (tag, names used, devices), mute / ban by profile.

## Build order

1. **The quiet profile.** Keys made on first deploy (local storage, the app's store), the signed hello (with the pure-JS fallback), `pid` on players and in history, `server/profiles.js` with totals, kept on its own Docker volume and checked to survive a redeploy, one place at a time, mutes and bans by profile, the Profile card (*your record on this server*), the *Played before?* line, pruning throwaway profiles.
2. **The profile code.** Show, copy, use a code, new code (with the *moved to* note), **Play on another device** with the QR code and the LAN address, the profile document synced through servers.
3. **Friends.** Requests from the roster, by tag and by invite link; the Friends panel with presence and Join; joining a friend's squad; appear offline, block, remove.
4. **Ranks and leaderboards.** XP and levels, the boards (and the friends board) on the title and in the menu, the career page.
5. **Parties and LAN friends.** Parties on the title; the app asking LAN servers for friends.

## For the in-game how-to

**Your profile**
Your profile is made the first time you play, and it keeps your name, loadouts, rank and record.

**Your profile code**
Under **Profile** you'll find your profile code, a short code like `K7QM-2XPA-9RTV-HC`. Enter it on another device or server to play as yourself there. Keep it private: anyone who has your code can play as you. If it gets out, choose **New code**.

**Playing on another device**
Open **Profile** and choose **Play on another device**, then scan the QR code with the other device's camera. The game opens there, already signed in as you. If the other device has no camera, type your profile code into its **Profile** card instead. You can only play in one place at a time. If you join from a second device, the first one is signed out of the match.

**Where your progress is saved**
Each server keeps its own record of you. Your settings come with you, but your rank and stats are separate on every server you play on.

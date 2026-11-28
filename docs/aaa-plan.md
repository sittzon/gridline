# Toward a AAA feel: the plan

What Gridline still lacks next to a big-studio shooter is mostly content, progression and polish, not engine work. This plan puts that work into stages. Each stage stands on its own and ships on its own. They are ordered by how much "feel" a player gets per hour of work, and **feel and juice comes first**.

The invariants in `CLAUDE.md` still hold throughout. Anything that changes movement or physics goes in `shared/`. A wire change bumps `PROTOCOL_VERSION`. Performance must not regress on phones. The project keeps zero npm dependencies (asset files are not dependencies).

---

## Stage 1: Feel and juice

### 1a. Sound effects (started first)

**Where it stands.** Every sound is synthesised in `public/js/audio.js` on `AudioCore`, and checked in the sound lab (`npm run sound-lab`). The listener's notes (`tools/sound/out/notes.json`) rate most scenes 3 of 5. These are the weakest:

| Scene | Rating | Note |
|---|---|---|
| flag-tones | 1 | revert to baseline |
| hurt | 2 | revert to baseline |
| splash | 2 | |
| reload | 3 | clunky, odd thump in the middle |
| launcher-local | 3 | needs a real kick in the chest |
| cannon-local | 3 | odd ending |
| mast-fall-200m | 3 | chime still at the end, an "alien" effect at 3-4 s |

Rifle shots, footsteps on each surface, bullet impacts and vehicle engines carry the most moment-to-moment feel. Synthesis gets them to "fine". Recorded or generated sources sound more real.

**Approach: hybrid, sample layers over the synth.**
- Generate short source sounds offline with a local text-to-audio model, through an MCP server: Audio Studio MCP (Stable Audio 3, Apple Silicon). This is a dev-time tool only, like Blender. Commit the outputs. The game never calls it.
- Keep the synth. A sample is a **layer** (transient, body or tail) mixed into the existing chain, so the distance filtering, `muffle`, underwater handling, voice limit and indoor reverb all still apply. Until the samples load, or if they fail to load, the synth plays alone as it does today.
- Make each sound from 3-6 variations, picked at random with small pitch and gain jitter, so repeated shots and footsteps don't machine-gun.
- Asset pipeline:
  - `public/sounds/<id>_<n>.ogg` (Opus or Vorbis, mono, 48 kHz, normalized to a per-category LUFS target with `tools/sound/analyze.js` and ffmpeg) plus `public/sounds/sounds.json` (ids, variations, gain, category). The JSON sidecars that record prompt and seed are kept under `tools/sound/sources/` so any sound can be regenerated.
  - Serve them lazily like the models: add `/sounds/` to `STATIC_SW.lazy` in `server/static-files.js`, fetch after the world is up, and `decodeAudioData` off the critical path. Budget: under 1.5 MB total, and phones get the same files.
- Check every change in the sound lab against a kept baseline, as now. The scenes render through `audio.js`, so they pick up the samples once the lab loads `sounds.json`.

**Order of work.**
1. ~~Infrastructure~~ **done**: `SampleBank` (`fieldkit/audio/samples.js`), `AudioCore.useSamples` / `_sample` / `_hasSample`, the manifest `public/sounds/sounds.json` (empty), lazy caching of `/sounds/`, loading in `main.js` (`BF.samples`, `?samples=0`) and in the sound lab (`?samples=0` to compare). No audible change yet.
2. Weakest scenes first. **Done:** splash (4 takes, under the synth's plunk), hurt (4 body thuds in place of the brown-noise burst; the armour clank stays synthesised), reload (mag out, mag in, and the bolt going home after the synthesised handle draw: 4 + 4 + 3 single events cut from foley takes), 85 KB of Opus in all, levelled within ~2 dB of the synth they replace (the reload is brighter than the synth was). `tools/sound/import.js` makes the files from `tools/sound/sources/recipe.json` (each take's source, its cut and level; the generator's prompt and seed beside it). **Still to do:** flag tones: Stable Audio's "stings" came out as low drum booms with no rising or falling melody, so a designed sting needs another approach (instrument stems, or as part of 1e's music cues). Waiting on the listener's ratings in the sound lab.
3. Highest-traffic sounds: rifle shot (mechanical transient plus body layer, distance tails kept synthesised), footsteps per surface (`SURFACE`: dirt, grass, stone, wood, snow, sand, water), bullet impacts per material, grenade and launcher (sub-bass "kick" layer).
4. Vehicles and world: tank tracks and clank, helicopter blade slap, boat hull, door creaks, glass, debris crumble, fire.
5. Voice callouts (Stage 1c) are a separate pass, since they need speech, which the model doesn't make.

**Licence note.** Stable Audio 3 outputs fall under the Stability AI Community License: free commercial use below US$1M annual revenue, a paid licence above it. Record the model and licence in `public/sounds/sounds.json`.

### 1b. Hit and kill feedback
Directional hit markers by damage type, a distinct headshot tick, a kill-confirm sound, more death animations (`build_characters.py` clips) chosen by hit direction and weapon, blood or impact decals per material, and a stronger camera kick on taking damage, scaled by damage.

### 1c. Voice callouts
Short squad lines ("Reloading!", "Enemy tank!", "Man down!", "Capturing!", "Need a medic!"), triggered by events the client already has. Use recorded voice or licensed TTS, two voices per team, and play them positionally for teammates nearby.

### 1d. Movement animation
Vault and mantle over low walls (a shared-sim change, so the protocol is bumped), slide from a sprint, lean, and smooth enter and exit for vehicles.

### 1e. Music cues
A round-start sting, a "losing" bed under 25% tickets, a last-ticket swell and a round-end card theme. Audio Studio MCP makes instrumental beds too. Music is quiet and ducks under gunfire, and has its own volume slider.

---

## Stage 2: Gameplay depth
- **Class loadouts:** 2-3 weapons per class (carbine, LMG, DMR, SMG, shotgun, pistol), their recoil, spread and sound in `shared/` weapon tables, and one gadget per class (rifleman: smoke, medic: defibrillator, engineer: AT mine or repair tool upgrade). Picked on the deploy screen and carried in `C.SPAWN` (protocol bump).
- **Attachments:** optic (zoom, sight model), grip (recoil), suppressor (sound and minimap).
- **3D spotting and a ping wheel:** spotted enemies are marked for the squad for a few seconds, and server-validated by line of sight.
- **Squad play:** squad orders on flags, spawning on the squad leader or a beacon.
- **Bots learn the new kit** (`bots.js`).

## Stage 3: Modes and vehicles
- **Rush / Breakthrough:** attackers take sectors of flags in turn and the defenders' line falls back. This reuses the flags, the tickets and the destruction.
- **Small infantry modes:** TDM and Domination on part of a map, to fill a server with fewer players.
- **Vehicles:** an APC/IFV, a mobile AA, a transport helicopter and stationary guns. Each team's model variant follows the existing `JEEPS` / `TANKS` / `HELIS` pattern.

## Stage 4: Progression and identity
- Accounts (passwordless email link or OAuth), with persistent stats per player.
- XP, ranks, weapon unlocks and cosmetic camouflage. End-of-round awards and a career page.
- Parties and friends, invites into a match together, and region-aware quick play.
- Reporting and bans tied to accounts, and server-side aim and speed heuristics.

## Stage 5: Presentation
- A firing range and tutorial, a class explainer, and a loadout editor.
- A scoreboard with medals, an end-of-round summary, a killcam, and a free spectator camera for streamers.
- Accessibility: colourblind team palettes, subtitles for callouts, full remapping, and FOV and sensitivity curves.
- Faction identity: two armies with their own silhouettes, voices and flags.

## Stage 6: Scale
- A WebTransport/UDP path (no head-of-line stalls).
- Interest management on (fieldkit has it), for 64+ players.
- Terrain LOD for maps of about 1 km.
- Multi-region hosting, autoscaled match servers, and error reporting beside the performance telemetry.

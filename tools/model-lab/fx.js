// The model lab's effects (its Effects tab, docs/polish-plan.md 3f): every effect the game draws, fired on the stage as
// the game fires it - the same calls, at the rates the game makes them - one at a time, slowed down or held, by day or
// night, with the lab's own rating, tags and note per effect (as the sound lab keeps for sounds).
//
// An entry: { id, name, group, seen: where a player meets it, size: [radius, height] the camera frames (m),
//   fire(c): fired once (the bar's Fire, or every `every` s with Repeat), or
//   hold: { rate: calls a second | 0 for every frame, call(c) }: laid continuously while it runs, as the game lays
//   smoke and fire;
//   variants: [[value, label], ...] (c.v: the one picked), ground: needs the map's ground (Stage: on the map) for
//   part of it - a blast's dust ring and scorch are laid where main.js finds the land, wall: a block drawn behind the
//   point (bullet impacts), water: needs water under it (on the map, by a shore) }
// c: { fx, audio, G, E, BOOM, HIT, SURFACE, P: the stage's ground [x, y, z], side: [x, z] across the view, toCam:
//   [x, z] toward the camera, wind: [x, z] m/s, push(e): a world event played by main.js's processEvents as the
//   server's would be (blasts: particles, light, scorch, shockwave, shake and sound as in a match), v, t: seconds since
//   it started (effect time), dt: this frame's (effect time), rnd(a, b) }
// Nothing here is the browser's: the lab's server lists the catalogue from it too (server.js).

const up = (c, h) => [c.P[0], c.P[1] + h, c.P[2]];
const at = (c, along, h, out = 0) => [c.P[0] + c.side[0] * along + c.toCam[0] * out, c.P[1] + h, c.P[2] + c.side[1] * along + c.toCam[1] * out];
const box = (c, w, h, d, y0 = 0) => ({ min: [c.P[0] - w / 2, c.P[1] + y0, c.P[2] - d / 2], max: [c.P[0] + w / 2, c.P[1] + y0 + h, c.P[2] + d / 2] });
const blast = (t) => (c) => { const [x, y, z] = c.P; c.push({ type: c.E.EXPLODE, t: c.BOOM[t], x, y, z, cr: 0, rect: null }); };
// a bullet striking a wall that faces the camera, 1.2 m up (kind: HIT's; surface: SURFACE's)
const strike = (kind, surface) => (c) => {
  const [x, y, z] = at(c, (c.rnd(-1, 1)) * 0.4, 1.2 + c.rnd(-0.3, 0.3), 0.01), n = [c.toCam[0], 0, c.toCam[1]];
  c.fx.impact(x, y, z, n[0], n[1], n[2], c.HIT[kind], null, c.SURFACE[surface]);
  c.audio?.impact([x, y, z], c.HIT[kind], c.SURFACE[surface], true);
};

export const FX = [
  // ---- guns: seen in every second of a fight
  { id: 'muzzle', name: 'Muzzle flash', group: 'Guns', seen: 'every shot: a soldier\'s rifle, or a vehicle\'s machine gun and autocannon (heavy)', size: [1.6, 2],
    variants: [[0, 'rifle'], [1, 'heavy gun']],
    fire: (c) => { const p = up(c, 1.45); c.fx.muzzle(...p, c.side[0], 0, c.side[1], !!c.v); c.audio?.shot(p, c.v ? 1 : 0, false); } },
  { id: 'cannon', name: 'Tank cannon', group: 'Guns', seen: 'a tank firing its main gun', size: [8, 4],
    fire: (c) => { const p = up(c, 2.2); c.fx.cannonBlast(...p, c.side[0], 0.04, c.side[1]); c.audio?.cannon(p, false); } },
  { id: 'tracer', name: 'Tracer', group: 'Guns', seen: 'a round passing: every few shots of a machine gun', size: [6, 2],
    fire: (c) => { const a = at(c, -40, 1.5), b = at(c, 40, 1.5); c.fx.tracer(...a, ...b); c.audio?.whiz(up(c, 1.5)); } },
  { id: 'eject', name: 'Spent case', group: 'Guns', seen: 'brass out of the ejection port, ours and others\'', size: [1, 1.8],
    variants: [[0, 'rifle'], [1, 'pistol']],
    fire: (c) => { const p = up(c, 1.45); c.fx.ejectCase(...p, c.side[0] * 1.6 + c.toCam[0] * 0.6, 2.2, c.side[1] * 1.6 + c.toCam[1] * 0.6, !!c.v); } },
  { id: 'sparks', name: 'Repair sparks', group: 'Guns', seen: 'an engineer\'s wrench on a hull', size: [1, 1.4],
    fire: (c) => { const p = up(c, 0.65); c.fx.workSparks(...p, -c.toCam[0], -c.toCam[1]); } },

  // ---- bullet impacts, by what's struck
  { id: 'hit-dirt', name: 'Impact: ground', group: 'Impacts', seen: 'a round into the ground', size: [1.5, 1.2],
    fire: (c) => { const [x, y, z] = at(c, c.rnd(-0.4, 0.4), 0.02, c.rnd(-0.3, 0.3)); c.fx.impact(x, y, z, 0, 1, 0, c.HIT.TERRAIN, null, c.SURFACE.SOFT); c.audio?.impact([x, y, z], c.HIT.TERRAIN, c.SURFACE.SOFT, true); } },
  { id: 'hit-plaster', name: 'Impact: plaster', group: 'Impacts', seen: 'a house wall', size: [1.5, 2.2], wall: { col: [0.72, 0.68, 0.6], mat: 'PLASTER' }, fire: strike('BOX', 'SOFT') },
  { id: 'hit-stone', name: 'Impact: stone, concrete', group: 'Impacts', seen: 'a bunker, a bridge, a stone wall', size: [1.5, 2.2], wall: { col: [0.5, 0.49, 0.46], mat: 'CONCRETE' }, fire: strike('BOX', 'STONE') },
  { id: 'hit-wood', name: 'Impact: wood', group: 'Impacts', seen: 'a barn, a door, crates', size: [1.5, 2.2], wall: { col: [0.45, 0.32, 0.2], mat: 'WOOD' }, fire: strike('BOX', 'WOOD') },
  { id: 'hit-metal', name: 'Impact: metal', group: 'Impacts', seen: 'a vehicle\'s hull, a container', size: [1.5, 2.2], wall: { col: [0.36, 0.38, 0.34], mat: 'PAINT' }, fire: strike('BOX', 'METAL') },
  { id: 'hit-glass', name: 'Impact: glass', group: 'Impacts', seen: 'a window (the pane itself bursts: Destruction)', size: [1.5, 2.2], wall: { col: [0.5, 0.6, 0.62], mat: 'CONCRETE' }, fire: strike('BOX', 'GLASS') },
  { id: 'hit-flesh', name: 'Impact: soldier', group: 'Impacts', seen: 'a hit on a soldier', size: [1.2, 2],
    fire: (c) => { const [x, y, z] = at(c, 0, 1.3, 0.05); c.fx.impact(x, y, z, c.toCam[0], 0, c.toCam[1], c.HIT.PLAYER, null, c.SURFACE.SOFT); c.audio?.impact([x, y, z], c.HIT.PLAYER, c.SURFACE.SOFT, true); } },
  { id: 'hit-water', name: 'Impact: water', group: 'Impacts', seen: 'a round into water', size: [1.5, 1.2], water: true,
    fire: (c) => { const [x, , z] = at(c, c.rnd(-0.4, 0.4), 0, c.rnd(-0.3, 0.3)); c.fx.impact(x, 0.02, z, 0, 1, 0, c.HIT.WATER, null, 0); c.audio?.impact([x, 0, z], c.HIT.WATER, 0, true); } },

  // ---- blasts: played as the server's E.EXPLODE (main.js: particles, dust ring, scorch, light, shockwave, sound)
  { id: 'grenade', name: 'Grenade', group: 'Blasts', seen: 'a thrown grenade, a mine', size: [8, 7], ground: true, fire: blast('GRENADE') },
  { id: 'rocket', name: 'Rocket (RL-2)', group: 'Blasts', seen: 'the launcher\'s rocket, the TOW\'s missile', size: [10, 9], ground: true, fire: blast('ROCKET') },
  { id: 'hrocket', name: 'Helicopter rocket', group: 'Blasts', seen: 'a gunship\'s rockets', size: [10, 9], ground: true, fire: blast('HROCKET') },
  { id: 'shell', name: 'Tank shell', group: 'Blasts', seen: 'a tank\'s round landing', size: [11, 10], ground: true, fire: blast('SHELL') },
  { id: 'vehicle', name: 'Vehicle destroyed', group: 'Blasts', seen: 'a vehicle blowing up', size: [13, 13], ground: true, fire: blast('VEHICLE') },
  { id: 'bomb', name: 'Bomb', group: 'Blasts', seen: 'a strike round\'s bombs', size: [28, 36], ground: true, fire: blast('BOMB') },
  { id: 'cookoff', name: 'Ammunition cooking off', group: 'Blasts', seen: 'a burning wreck now and then', size: [6, 8],
    fire: (c) => c.fx.cookOff(...up(c, 2)) },
  { id: 'blastring', name: 'Blast dust ring', group: 'Blasts', seen: 'under every blast near the ground (alone here)', size: [10, 3],
    variants: [[0.7, 'grenade'], [1, 'rocket, shell'], [1.8, 'bomb']], fire: (c) => c.fx.blastRing(...c.P, c.v) },

  // ---- destruction
  { id: 'block', name: 'Wall block destroyed', group: 'Destruction', seen: 'a building\'s block blown out', size: [3, 3.5],
    variants: [[0, 'plaster'], [1, 'roof tiles'], [2, 'timber'], [3, 'sandbags']],
    fire: (c) => { c.fx.destroyBlock({ ...box(c, 1.6, 1.2, 0.3, 0.6), kind: c.v }); c.audio?.crumble(up(c, 1.2)); } },
  { id: 'fall', name: 'Block falling', group: 'Destruction', seen: 'what loses its support: drops whole and breaks on landing', size: [4, 6],
    variants: [[0, 'plaster'], [1, 'roof tiles'], [2, 'timber']],
    fire: (c) => c.fx.fallBlock({ ...box(c, 1.6, 1.2, 0.3, 4), kind: c.v }, [c.P[0] - c.side[0] * 4, c.P[2] - c.side[1] * 4]) },
  { id: 'collapse', name: 'Wall collapsing', group: 'Destruction', seen: 'a house wall brought down: its lowest row blown out, the rest falling', size: [6, 7],
    fire: (c) => {
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) {
        const x = c.P[0] + c.side[0] * (i - 2) * 1.1, z = c.P[2] + c.side[1] * (i - 2) * 1.1, b = { min: [x - 0.55, c.P[1] + j * 1.2, z - 0.15], max: [x + 0.55, c.P[1] + j * 1.2 + 1.2, z + 0.15], kind: 0 };
        if (j === 0) c.fx.destroyBlock(b); else c.fx.fallBlock(b, [c.P[0] - c.toCam[0] * 3, c.P[2] - c.toCam[1] * 3]);
      }
      c.audio?.crumble(up(c, 1.5));
    } },
  { id: 'glass', name: 'Window pane', group: 'Destruction', seen: 'a pane shot or blown out', size: [1.6, 2.5],
    fire: (c) => { const b = box(c, 1.2, 1.1, 0.02, 1); c.fx.glassShatter(b); c.audio?.glass(up(c, 1.5)); } },
  { id: 'lamp', name: 'Lamp shot out', group: 'Destruction', seen: 'a street or room lamp', size: [1, 3],
    variants: [[1, 'lit'], [0, 'off']], fire: (c) => c.fx.lampShatter(...up(c, 2.6), !!c.v) },
  { id: 'sandbags', name: 'Sandbag wall driven through', group: 'Destruction', seen: 'a jeep bursting a wall; a tank pressing it flat', size: [3, 2],
    variants: [[0, 'jeep'], [1, 'tank']],
    fire: (c) => c.fx.sandbagBurst({ ...box(c, 1.4, 0.9, 0.7), kind: 3 }, -c.toCam[0] * 8, -c.toCam[1] * 8, !!c.v) },

  // ---- fire and smoke: laid continuously
  { id: 'fire', name: 'Fire', group: 'Fire and smoke', seen: 'a burning tree or bush, a blast\'s fire', size: [3, 5],
    variants: [[0.5, 'small'], [1, 'tree'], [2, 'large']], hold: { rate: 0, call: (c) => c.fx.fire(...up(c, 0.3), c.v, c.dt, true) } },
  { id: 'burning', name: 'Vehicle burning', group: 'Fire and smoke', seen: 'a vehicle on fire before it blows', size: [4, 7],
    hold: { rate: 0, call: (c) => { c.fx.fire(...up(c, 1.2), 0.7, c.dt, true); c.fx.damageSmoke(...up(c, 1.6), 1); } } },
  { id: 'wreck', name: 'Wreck burning', group: 'Fire and smoke', seen: 'a destroyed convoy, a tank knocked out on the horizon', size: [5, 9],
    hold: { rate: 26, call: (c) => c.fx.wreckFire(...up(c, 2)) } },
  { id: 'house', name: 'House burning', group: 'Fire and smoke', seen: 'the burning village', size: [8, 14],
    hold: { rate: 30, call: (c) => c.fx.houseFire(c.P[0], c.P[1] + 4 + Math.random() * 1.5, c.P[2], 2.5) } },
  { id: 'damage', name: 'Engine smoke', group: 'Fire and smoke', seen: 'a hurt vehicle', size: [3, 6],
    variants: [[0.4, 'light'], [1, 'heavy']], hold: { rate: 20, call: (c) => c.fx.damageSmoke(...up(c, 1.6), c.v) } },
  { id: 'exhaust', name: 'Exhaust', group: 'Fire and smoke', seen: 'a tank\'s engine running', size: [2, 3],
    variants: [[0.5, 'idle'], [1.5, 'full throttle']], hold: { rate: 0, call: (c) => c.fx.exhaust(...up(c, 1.4), c.v) } },
  { id: 'smoke', name: 'Smoke screen', group: 'Fire and smoke', seen: 'a rifleman\'s smoke grenade (the cloud keeps its density: it hides soldiers)', size: [9, 7],
    hold: { rate: 9, call: (c) => c.fx.smokeScreen(...up(c, 1.6), 6, [c.wind[0], 0, c.wind[1]]) } },
  { id: 'smokejet', name: 'Smoke canister', group: 'Fire and smoke', seen: 'the grenade hissing out its smoke', size: [2, 3],
    hold: { rate: 14, call: (c) => c.fx.smokeJet(...c.P) } },
  { id: 'marker', name: 'Marker smoke (green)', group: 'Fire and smoke', seen: 'a medevac\'s landing zone', size: [6, 10],
    hold: { rate: 12, call: (c) => c.fx.markerSmoke(...c.P, c.wind[0] * 0.5, c.wind[1] * 0.5) } },
  { id: 'column', name: 'Smoke column', group: 'Fire and smoke', seen: 'a wreck\'s or burning house\'s column over the trees', size: [30, 120],
    hold: { rate: 18, call: (c) => c.fx.convoySmoke(...up(c, 3), 0.6) } },

  // ---- vehicles and the ground
  { id: 'downwash', name: 'Rotor downwash', group: 'Vehicles', seen: 'a helicopter low over the ground', size: [10, 4],
    variants: [[0.5, 'hovering high'], [1, 'skimming']], hold: { rate: 60, call: (c) => c.fx.downwash(...c.P, c.v, false, 0) } },
  { id: 'skid', name: 'Dust behind wheels', group: 'Vehicles', seen: 'a truck or jeep on dry ground', size: [6, 3],
    hold: { rate: 20, call: (c) => c.fx.skidDust(...c.P, c.side[0] * 10, c.side[1] * 10, 1) } },
  { id: 'spray', name: 'Wheel spray', group: 'Vehicles', seen: 'wheels on wet ground', size: [3, 2],
    variants: [[0, 'light'], [1, 'heavy']], hold: { rate: 20, call: (c) => c.fx.wheelSpray(...c.P, c.side[0] * 6, c.side[1] * 6, 1, !!c.v) } },
  { id: 'rockettrail', name: 'Rocket in flight', group: 'Vehicles', seen: 'the launcher\'s rocket and a gunship\'s, flying past', size: [16, 4],
    hold: { rate: 90, call: (c) => { const u = ((c.t * 40) % 60) - 30, p = at(c, u, 1.6); c.fx.rocketTrail(...p, c.side[0] * 60, 0, c.side[1] * 60); } } },
  { id: 'shelltrail', name: 'Shell in flight', group: 'Vehicles', seen: 'a tank round\'s faint trail', size: [16, 4],
    hold: { rate: 0, call: (c) => { const u = ((c.t * 60) % 60) - 30; c.fx.shellTrail(...at(c, u, 1.8)); } } },

  // ---- in the air and the war past the edge (seen from afar: frame them from there)
  { id: 'flak', name: 'Flak burst', group: 'Past the edge', seen: 'the anti-aircraft fire round the bombers and fighters', size: [12, 34],
    fire: (c) => c.fx.flakBurst(...up(c, 25)) },
  { id: 'artillery', name: 'Artillery shell landing', group: 'Past the edge', seen: 'the artillery duel and the shelling past the edge', size: [30, 40],
    fire: (c) => c.fx.shellBurst(...c.P) },
  { id: 'gunflash', name: 'Howitzer firing', group: 'Past the edge', seen: 'the batteries behind each HQ', size: [12, 10],
    fire: (c) => c.fx.gunFlash(...up(c, 2), c.side[0] * 0.6, 0.8, c.side[1] * 0.6) },
  { id: 'bombburst', name: 'Bomb burst (alone)', group: 'Past the edge', seen: 'the bomber raids\' carpets (the strike round\'s bombs add the blast)', size: [30, 45],
    fire: (c) => c.fx.bombBurst(...c.P) },
  { id: 'tankmiss', name: 'Tank round missing', group: 'Past the edge', seen: 'the tank clash: earth thrown up by a miss', size: [10, 12],
    fire: (c) => c.fx.tankMiss(...c.P) },
  { id: 'nighttracer', name: 'AA tracer (night)', group: 'Past the edge', seen: 'the night war\'s anti-aircraft bursts', size: [40, 120],
    variants: [[0, 'Vael'], [1, 'Kessar']],
    hold: { rate: 11, call: (c) => c.fx.tracerRound(...up(c, 1), c.side[0] * 70 + c.rnd(-8, 8), 230, c.side[1] * 70 + c.rnd(-8, 8), c.v ? [3, 11, 3.5] : [12, 5, 1.4]) } },
  { id: 'searchlight', name: 'Searchlight beam', group: 'Past the edge', seen: 'the night war behind the lines', size: [60, 200],
    hold: { rate: 0, call: (c) => { const a = Math.sin(c.t * 0.3) * 0.6; c.fx.beam(...c.P, c.side[0] * Math.sin(a), Math.cos(a), c.side[1] * Math.sin(a), 400, 0.03, 1); } } },
  { id: 'illum', name: 'Illumination flare', group: 'Past the edge', seen: 'the parachute flares at night', size: [30, 60],
    hold: { rate: 0, call: (c) => { const p = up(c, 30 - (c.t % 40) * 0.3); c.fx.flareGlow(...p, 1, 0.03); if (Math.random() < c.dt * 6) c.fx.flareSmoke(p[0], p[1] + 2, p[2], false); } } },
  { id: 'jettrail', name: 'Fighter going down', group: 'Past the edge', seen: 'a fighter shot down: fire and black smoke off it', size: [30, 40],
    hold: { rate: 40, call: (c) => { const u = ((c.t * 30) % 60) - 30; c.fx.jetTrail(...at(c, u, 20 - (u + 30) * 0.3)); } } },
  { id: 'vapour', name: 'Wingtip vapour', group: 'Past the edge', seen: 'the dogfight\'s hard turns', size: [20, 20],
    hold: { rate: 30, call: (c) => { const u = ((c.t * 40) % 60) - 30; for (const s of [-1, 1]) c.fx.vapour(...at(c, u, 15, s * 5)); } } },
  { id: 'mlrs', name: 'Rocket artillery in flight', group: 'Past the edge', seen: 'the rocket salvoes over the battlefield', size: [40, 30],
    hold: { rate: 0, call: (c) => { const u = ((c.t * 50) % 100) - 50, p = at(c, u, 15 + (50 - Math.abs(u)) * 0.2); c.fx.mlrsHead(...p, 0.03, 1); if (Math.random() < c.dt * 25) c.fx.mlrsTrail(...p, c.side[0] * 120, 10, c.side[1] * 120, 1); } } },
  { id: 'warsmoke', name: 'Fire on the horizon', group: 'Past the edge', seen: 'the great smoke columns past the edge', size: [120, 400],
    hold: { rate: 5, call: (c) => { c.fx.warSmoke(...c.P, 1); if (Math.random() < c.dt * 20) c.fx.warFire(...c.P, 1); } } },
  { id: 'plume', name: 'Cooling tower steam', group: 'Past the edge', seen: 'the power station', size: [60, 200],
    hold: { rate: 6, call: (c) => c.fx.plume(...up(c, 4), c.wind[0], c.wind[1], false, 1) } },
  { id: 'flare', name: 'Refinery flare', group: 'Past the edge', seen: 'the oil refinery and the oil platform', size: [15, 40],
    hold: { rate: 0, call: (c) => c.fx.flare(...up(c, 3), c.wind[0], c.wind[1], 1) } },
  { id: 'lightning', name: 'Lightning bolt', group: 'Past the edge', seen: 'a storm', size: [60, 200],
    fire: (c) => c.fx.lightningBolt(c.P[0], c.P[2], c.P[1], Math.floor(Math.random() * 1e6)) },

  // ---- water (needs water under the stage: on the map, by a shore)
  { id: 'splash', name: 'Blast in water', group: 'Water', seen: 'a grenade or shell into water', size: [8, 12], water: true, fire: (c) => c.fx.splashExplosion(c.P[0], c.P[2]) },
  { id: 'column-sea', name: 'Shell into the sea', group: 'Water', seen: 'the naval duel', size: [20, 40], water: true, fire: (c) => c.fx.shellSplash(c.P[0], 0, c.P[2]) },
  { id: 'wake', name: 'Boat wake', group: 'Water', seen: 'a patrol boat under way', size: [12, 3], water: true,
    hold: { rate: 20, call: (c) => { const [x, , z] = c.P, sx = c.side[0], sz = c.side[1]; c.fx.boatWake(x + sx * 5, z + sz * 5, x - sx * 5.5, z - sz * 5.5, -sz * 1.6, sx * 1.6, sx * 12, sz * 12, 1); } } },
];

export const FX_TAGS = ['looks right', 'too small', 'too big', 'too bright', 'too dim', 'too short', 'too long', 'colour', 'pops in / out', 'looks like a sprite', 'needs another stage', 'its light', 'its sound', 'timing'];
export const fxOf = (id) => FX.find((f) => f.id === id) || null;
// the lab's catalogue rows (server.js): one asset per effect
export const fxAssets = () => FX.map((f) => ({ id: `fx:${f.id}`, kind: 'fx', name: f.id, label: f.name, group: f.group, seen: f.seen, findings: [], worst: 'ok' }));

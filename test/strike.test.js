// Strike mode (docs/strike-plan.md): phase 1: the mode's rules (600 m maps only), the roles swapping each round, the
// base's integrity from what's destroyed, and each way a round is decided - the base flattened, the bombers spent,
// the clock - with bombs dropped by command before anything flies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Game, RIFLE_VS_VEH, VMASS } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { parseRules } from '../server/rules.js';
import { runCommand } from '../server/commands.js';
import { attackerFor, integrityOf } from '../server/strike.js';
import { STRIKE, START_TICKETS, CLASS, TICK_RATE, BOMBER_SPAWN, AIRDROP_SPAWN, BTN, DT, KW, BUNKER, PLAYER, moundAt } from '../shared/constants.js';
import { extraVehicleSpawns } from '../server/vehicle-spots.js';
import { VT, VW, VDEF, PLANE, bombFall, stepVehicle, copyVehicle, newVehEvent } from '../shared/vehicles.js';
import { BOT_STRIKE } from '../server/bots.js';
import { generateMap, liveMap, KIND } from '../shared/map.js';
import { strikeLayout, BASE } from '../shared/gen/base.js';
import { levelDefinition } from '../shared/levels.js';
import { Reader } from '../shared/protocol.js';
import { encodeMap, decodeMap } from '../shared/mapfile.js';

const quiet = () => {};
// one map store for the file's games (server/maps.js, as the lobby shares one): a level is generated once and each game
// gets a fresh copy decoded from its file - the 600 m map and its strike bases had been built again for every test
const maps = new MapFiles();
const strikeGame = (o = {}) => new Game({ level: 20, mode: 'strike', bots: 0, log: quiet, maps, ...o });   // (Bitter Saddle: 600 m)
const view = (rotation = [1337, 20, 42]) => ({ allowed: () => true, info: (k) => levelDefinition(k), seedMax: 100, saved: [], rotation });

test('rules: strike is played on 600 m maps only', () => {
  const conquest = parseRules({}, view());
  assert.ok(conquest.ok); assert.equal(conquest.rules.mode, 'conquest');
  const s = parseRules({ mode: 'strike' }, view());
  assert.ok(s.ok, s.error);
  assert.deepEqual(s.rules.levels, [20, 42], 'the rotation kept to the big maps');
  assert.equal(parseRules({ mode: 'strike', maps: [1337] }, view()).ok, false, 'a 400 m map refused');
  assert.ok(parseRules({ mode: 'strike', maps: [18, 42] }, view()).ok);
  const r = parseRules({ mode: 'strike', maps: 'random' }, view());
  assert.ok(r.ok && r.rules.levels.length && r.rules.levels.every((k) => levelDefinition(k).size >= STRIKE.size), 'a random draw of big maps');
  assert.equal(parseRules({ mode: 'siege' }, view()).ok, false, 'an unknown mode refused');
});

test('roles swap every round, the first from the seed', () => {
  assert.notEqual(attackerFor(1, 20), attackerFor(2, 20));
  assert.equal(attackerFor(1, 20), attackerFor(3, 20));
  assert.notEqual(attackerFor(1, 20), attackerFor(1, 21));
  const g = strikeGame();
  const first = g.strike.attacker;
  g.restartRound();
  assert.equal(g.strike.attacker, 1 - first, 'the other side attacks the next round');
  assert.ok(g.strike.targets.length >= 3, 'the defenders have targets');
  const hq = g.map.hqs[1 - g.strike.attacker], far = g.map.hqs[g.strike.attacker];
  for (const t of g.strike.targets) assert.ok(Math.hypot(t.x - hq.x, t.z - hq.z) < Math.hypot(t.x - far.x, t.z - far.z), 'every target on the defenders’ side');
});

test('conquest has no strike state', () => {
  const g = new Game({ level: 20, bots: 0, log: quiet, maps });
  assert.equal(g.strike, null);
  assert.equal(g.strikeBomb({}).ok, false);
});

test('integrity follows what is destroyed, and bombing the base flat wins it for the attackers', () => {
  const g = strikeGame(), S = g.strike;
  assert.equal(integrityOf(g.map, S.targets), 1);
  assert.deepEqual(g.tickets, [START_TICKETS, START_TICKETS]);
  let runs = 0;
  while (g.phase === 0 && runs < 60) {
    const before = S.integ, r = g.strikeBomb({ target: runs % S.targets.length });
    assert.ok(r.ok, r.error);
    assert.ok(S.integ <= before + 1e-9, 'integrity never rises under bombs');
    runs++;
  }
  assert.equal(g.phase, 1, `the round over after ${runs} runs`);
  assert.equal(g.winner, S.attacker);
  assert.equal(S.why, 'base');
  assert.ok(S.integ <= STRIKE.flatten);
  assert.equal(g.tickets[1 - S.attacker], Math.round(S.integ * START_TICKETS), 'the defenders’ tickets mirror the base');
});

test('the defenders win when the reserve is spent', () => {
  const g = strikeGame(), S = g.strike;
  for (let i = 0; i < STRIKE.reserve && g.phase === 0; i++) g.strikeBomb({ x: g.map.hqs[S.attacker].x, z: g.map.hqs[S.attacker].z, down: true });   // (on their own side: the base untouched)
  assert.equal(S.reserve, 0);
  assert.equal(g.phase, 1); assert.equal(g.winner, 1 - S.attacker); assert.equal(S.why, 'reserve');
  assert.equal(g.tickets[S.attacker], 0, 'the attackers’ tickets mirror the bombers');
});

test('the defenders win when the clock runs out', () => {
  const g = strikeGame(), S = g.strike;
  S.secs = 0.02;
  for (let i = 0; i < 3; i++) g.update();
  assert.equal(g.phase, 1); assert.equal(g.winner, 1 - S.attacker); assert.equal(S.why, 'time');
});

test('the ground bleed wears the base down while the attackers hold most flags, never into the last stretch', () => {
  const g = strikeGame(), S = g.strike;
  for (const f of g.flags) { f.owner = S.attacker; f.cap = S.attacker ? 1 : -1; }
  const steps = Math.ceil((1 - STRIKE.flatten) / STRIKE.bleed) + 20;
  for (let i = 0; i < steps * 150; i++) { for (const f of g.flags) f.owner = S.attacker; g.updateStrike([S.attacker === 0 ? g.flags.length : 0, S.attacker === 1 ? g.flags.length : 0]); }
  assert.equal(g.phase, 0, 'the bleed alone never ends the round');
  assert.ok(Math.abs(S.integ - (STRIKE.flatten + STRIKE.floor)) < 1e-6, `held at ${S.integ}`);
});

test('the snapshot carries the strike part; the commander’s bomb command', () => {
  const g = strikeGame(), S = g.strike;
  const r = runCommand(g, { cmd: 'bomb', target: 0 }, { admin: true });
  assert.ok(r.ok, r.error);
  g.broadcast();
  const rd = new Reader(g.common.bytes());
  rd.u16(); rd.u16(); assert.equal(rd.u8(), 0); rd.i8(); rd.u16();   // tickets, phase, winner, timer
  rd.u8(); rd.u8(); rd.u8();   // the series
  assert.equal(rd.u8(), 1, 'a strike part');
  assert.equal(rd.u8(), S.attacker);
  assert.equal(rd.u8(), Math.round(S.integ * 200));
  assert.equal(rd.u8(), S.reserve); assert.equal(rd.u8(), 0);
  assert.equal(rd.u16(), Math.ceil(S.secs));
  assert.equal(rd.u8(), 0, 'no bomber waited for');
  assert.equal(rd.u8(), STRIKE.inAir, 'how many may be up');
  assert.equal(rd.u8(), 0, 'no sorties');
  assert.equal(rd.u16(), STRIKE.stick.n, 'a stick dropped');
  const hits = rd.u16();
  assert.ok(hits >= 1 && hits <= STRIKE.stick.n, `bombs on target (${hits})`);
  assert.equal(rd.u8(), 0, 'no bombers down');
  assert.equal(rd.u8(), S.bunkers.length, 'the bunkers');
  for (const h of S.bunkers) assert.equal(rd.u8(), h > 0 ? Math.max(1, Math.ceil(h * 255)) : 0);
  assert.equal(runCommand(g, { cmd: 'map', level: 1337 }, { admin: true }).ok, false, 'a strike match keeps to the big maps');
});

test('the base is laid out on a finished 600 m map, on the defenders\' side, clear of what stands there', () => {
  for (const key of [20, 42, 18]) {
    const plain = generateMap(levelDefinition(key));
    assert.equal(liveMap(plain).base, null, 'a conquest map has none');
    for (const team of [0, 1]) {
      const data = generateMap(levelDefinition(key)), n0 = data.boxes.length;
      strikeLayout(data, team);
      const map = liveMap(data), B = map.base, hq = data.hqs[team], foe = data.hqs[1 - team];
      assert.equal(B.team, team);
      assert.ok(B.targets.length >= BASE.minTargets, `${key}/${team}: ${B.targets.length} targets`);
      assert.deepEqual(data.boxes.slice(0, n0).map((b) => b.id), plain.boxes.map((b) => b.id), 'no box of the map moved');
      const tmp = [];
      for (const t of B.targets) {
        assert.ok(Math.hypot(t.x - foe.x, t.z - foe.z) - Math.hypot(t.x - hq.x, t.z - hq.z) >= BASE.keep - 1, `${key}/${team} ${t.kind}: on its own side`);
        assert.ok(Math.abs(t.x) < data.playBound && Math.abs(t.z) < data.playBound);
        for (const id of t.boxes) {
          const b = map.boxes[id];
          assert.ok(id >= n0 && b.destructible && map.alive[id], 'its blocks are new and standing');
          const clash = map.queryBoxes(b.min[0] + 0.05, b.min[1] + 0.05, b.min[2] + 0.05, b.max[0] - 0.05, b.max[1] - 0.05, b.max[2] - 0.05, tmp).filter((q) => q.id < n0 && map.alive[q.id] && q.kind !== KIND.FENCE);
          assert.equal(clash.length, 0, `${key}/${team} ${t.kind}: nothing of the map inside it (${clash.map((q) => q.kind)})`);
        }
      }
    }
  }
});

test('a strike match plays on the map with the defenders\' base, and it moves sides with the roles', () => {
  const g = strikeGame();
  assert.equal(g.map.base?.team, 1 - g.strike.attacker);
  assert.equal(g.strike.targets.length, g.map.base.targets.length, 'its targets are the base');
  const hash = g.mapFile.hash;
  g.restartRound();
  assert.equal(g.map.base.team, 1 - g.strike.attacker, 'the other side\'s base');
  assert.notEqual(g.mapFile.hash, hash, 'a map of its own');
  const c = new Game({ level: 20, bots: 0, log: quiet, maps });
  assert.equal(c.map.base, null, 'conquest on the same level has none');
});

test('a defending engineer rebuilds a downed block of the base, standing still beside it', () => {
  const g = strikeGame({ bots: 1 }), S = g.strike, def = 1 - S.attacker;
  const seconds = (s, each = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { each(); g.update(); } };
  const eng = [...g.players.values()][0];
  eng.bot = null; eng.team = def; eng.cls = CLASS.ENGINEER;   // (taken over before it thinks: else it may be off in a vehicle)
  seconds(0.5);
  if (!eng.alive) g.spawn(eng, 255);
  const t = S.targets.find((q) => q.kind === 'radar') || S.targets[0];
  const id = t.boxes.reduce((a, b) => (g.map.boxes[b].min[1] < g.map.boxes[a].min[1] ? b : a));
  const b = g.map.boxes[id];
  g.map.alive[id] = 0; g.destroyed.push(id);
  const x = b.min[0] - 1, z = (b.min[2] + b.max[2]) / 2;
  let seq = 1;
  const hold = () => { Object.assign(eng.s, { x, z, y: g.map.heightAt(x, z) + 0.05, vx: 0, vz: 0, vy: 0, onGround: 1 }); eng.inputs.push({ seq: seq++, buttons: 0, yaw: 0, pitch: 0, mx: 0, mz: 0, weapon: 0, renderTick: 0 }); };
  seconds(STRIKE.mend * 0.5, hold);
  assert.equal(g.map.alive[id], 0, 'not yet');
  assert.equal(eng.repairing, 1000 + id, 'at work on it');
  seconds(STRIKE.mend * 0.6 + 0.2, hold);
  assert.equal(g.map.alive[id], 1, 'rebuilt');
  assert.ok(!g.destroyed.includes(id), 'out of the list a joining client is sent');
  eng.team = S.attacker;
  g.map.alive[id] = 0; g.destroyed.push(id);
  seconds(STRIKE.mend + 0.5, hold);
  assert.equal(g.map.alive[id], 0, 'an attacking engineer doesn\'t');
});

// a strike game with n bots taken over as attackers, dead and waiting to deploy
function attackers(n) {
  const g = strikeGame({ bots: n });
  const sec = (s, f = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { f(); g.update(); } };
  const ps = [...g.players.values()].slice(0, n);
  for (const p of ps) { p.bot = null; p.team = g.strike.attacker; }   // (taken over before they think)
  sec(0.3);
  for (const p of ps) { if (p.alive) g.kill(p, null, KW.WORLD, false); p.respawnTick = g.tick; }
  let seq = 1;
  const input = (p, buttons, yaw, mz = 0) => p.inputs.push({ seq: seq++, buttons, yaw, pitch: 0, mx: 0, mz, weapon: 0, renderTick: g.tick });
  return { g, ps, sec, input };
}

test('attackers deploy into bombers: a free seat in one flying, else the next off the reserve, one sortie at a time', () => {
  const { g, ps: [a, b, c, d, e], sec } = attackers(5), S = g.strike, reserve = S.reserve;
  a.spawnChoice = BOMBER_SPAWN; sec(0.1);
  const v = g.vehicles[a.s.veh];
  assert.ok(v && v.type === VT.BOMBER && a.s.seat === 0, 'the first is its pilot');
  assert.equal(S.reserve, reserve - 1); assert.equal(S.aloft, 1);
  assert.ok(Math.max(Math.abs(v.x), Math.abs(v.z)) > STRIKE.air - 60, 'in from the edge of the air zone');
  assert.ok(v.y - g.map.heightAt(v.x, v.z) > 100, 'at height');
  b.spawnChoice = BOMBER_SPAWN; sec(0.1);
  assert.equal(b.s.veh, v.id, 'the next takes a free seat in it'); assert.equal(b.s.seat, 1);
  c.spawnChoice = BOMBER_SPAWN; d.spawnChoice = BOMBER_SPAWN; sec(0.1);
  assert.deepEqual([c.s.veh, d.s.veh], [v.id, v.id], 'its turrets too');
  e.spawnChoice = BOMBER_SPAWN; sec(1);
  assert.ok(!e.alive, 'a full bomber and the next sortie not due: held');
  sec(STRIKE.sortie);
  assert.ok(e.alive && g.vehicles[e.s.veh]?.type === VT.BOMBER && e.s.veh !== v.id, 'the next sortie takes off with them');
  assert.equal(S.reserve, reserve - 2); assert.equal(S.aloft, 2);
});

test('a bomber keeps to the air zone, and one nobody flies sinks and is lost', () => {
  const { g, ps: [a], sec, input } = attackers(1), S = g.strike;
  a.spawnChoice = BOMBER_SPAWN; sec(0.1);
  const v = g.vehicles[a.s.veh], out = Math.atan2(-v.x, -v.z) + Math.PI;   // (the view held straight out of the zone)
  let far = 0, low = Infinity;
  sec(40, () => { input(a, BTN.SPRINT, out, 1); far = Math.max(far, Math.abs(v.x), Math.abs(v.z)); low = Math.min(low, v.y - g.map.heightAt(v.x, v.z)); });
  assert.ok(v.alive && far <= STRIKE.air, `never past the zone (${far.toFixed(0)} m)`);
  assert.ok(low > 15, `clear of the ground (${low.toFixed(0)} m: the edge's turn can bring it over peaks)`);
  const sp = Math.hypot(v.vx, v.vz);
  assert.ok(sp > PLANE.min - 1 && sp < PLANE.max * 1.26, `at a bomber's speed (${sp.toFixed(1)})`);
  g.leaveVehicle?.(a); if (a.s.veh >= 0) { v.occ[0] = -1; a.s.veh = -1; }
  sec(120, () => {});
  assert.ok(!v.alive, 'abandoned, it came down');
  sec(0.2);
  assert.equal(S.aloft, 0, 'one fewer in the air');
});

test('bombs let go where the sight says land there: a stick on the hangar takes the base down', () => {
  const { g, ps: [a], sec, input } = attackers(1), S = g.strike;
  a.spawnChoice = BOMBER_SPAWN; sec(0.1);
  const v = g.vehicles[a.s.veh], T = S.targets.find((t) => t.kind === 'hangar') || S.targets[0];
  const f = [0, 0, 0, 0];
  let first = null;
  sec(40, () => {
    bombFall(v, g.map, f);
    const on = Math.hypot(f[0] - T.x, f[2] - T.z) < 30;
    if (on && !first) first = [f[0], f[2]];
    input(a, on ? BTN.FIRE : 0, Math.atan2(v.x - T.x, v.z - T.z));
  });
  sec(10);
  assert.ok(first, 'the sight came over it');
  assert.ok(v.w[0].mag < VW_MAG, 'bombs went');
  assert.ok(S.integ < 0.95, `the base hit (${S.integ.toFixed(2)})`);
});
const VW_MAG = VW[7].mag;

test('a bomber\'s flight is predicted exactly: the pilot\'s inputs replayed on a copy land where the server has it', () => {
  const { g, ps: [a], sec, input } = attackers(1);
  a.spawnChoice = BOMBER_SPAWN; sec(0.1);
  const v = g.vehicles[a.s.veh], mine = copyVehicle({}, v);
  const sent = [];
  sec(8, () => {
    const t = g.tick, buttons = (t % 180 < 60 ? BTN.JUMP : t % 180 < 100 ? BTN.CROUCH : 0), yaw = v.yaw + Math.sin(t / 40) * 0.8;
    input(a, buttons, yaw, Math.sin(t / 25));
    sent.push(a.inputs[a.inputs.length - 1]);
  });
  for (const q of sent) stepVehicle(mine, { ...q, mz: Math.max(-1, Math.min(1, q.mz)) }, g.map, DT, g.envPhys, newVehEvent());
  const d = Math.hypot(mine.x - v.x, mine.y - v.y, mine.z - v.z);
  assert.ok(d < 0.01, `within a centimetre (${d.toFixed(4)} m)`);
});

test('the strike map\'s flags are the AA bunkers: the defenders hold them, their guns their holders\' alone', () => {
  for (const level of [20, 42, 18]) for (const team of [0, 1]) {
    const data = generateMap(level), before = data.flags.map((f) => [f.baseId, f.poleId]);
    const m = liveMap(decodeMap(encodeMap(strikeLayout(decodeMap(encodeMap(data)), team))));
    assert.ok(m.flags.length >= 2 && m.flags.every((f) => f.bunker), `${level}/${team}: bunkers in place of the flags (${m.flags.length})`);
    for (const [b, p] of before) assert.ok(!m.alive[b] && !m.alive[p], 'the old flag poles gone');
    const guns = m.vehicleSpawns.filter((s) => s.type === VT.FLAKPIT);
    assert.equal(guns.length, m.flags.length, 'a gun in each');
    for (const f of m.flags) {
      const own = m.boxes.filter((b) => b.surface === 'bunker' && Math.hypot((b.min[0] + b.max[0]) / 2 - f.x, (b.min[2] + b.max[2]) / 2 - f.z) < 14);
      assert.ok(own.length > 20 && own.every((b) => !b.destructible || b.bombOnly), 'its pillbox and pit: to bombs alone');
    }
  }
  const g = strikeGame({ bots: 2 }), S = g.strike, [a, d] = [...g.players.values()];
  a.team = S.attacker; d.team = 1 - S.attacker;
  assert.ok(g.flags.every((f) => f.owner === 1 - S.attacker), 'held by the defenders from the start');
  const gun = g.vehicles.find((v) => v.type === VT.FLAKPIT);
  assert.equal(gun.team, 1 - S.attacker);
  assert.ok(g.takeable(d, gun, 0) && !g.takeable(a, gun, 0), 'its seat the holders\' alone');
  const hp = gun.hp;
  g.damageVehicle(gun, 500, a, KW.BOMB);
  assert.equal(gun.hp, hp, 'bombs can\'t silence it');
  g.damageVehicle(gun, 100, a, KW.RIFLE);
  assert.ok(gun.hp < hp, 'small arms can');
});

test('attackers standing in a bunker take it: its gun silenced, the defenders\' gunner put out', () => {
  const g = strikeGame({ bots: 3 }), S = g.strike, [a, b, d] = [...g.players.values()];
  for (const p of [a, b, d]) { p.bot = null; p.team = p === d ? 1 - S.attacker : S.attacker; }
  const gun = g.vehicles.find((v) => v.type === VT.FLAKPIT), f = g.map.flags[gun.spawn.flag], i = gun.spawn.flag;
  for (const p of [a, b, d]) if (!p.alive) g.deployAt(p, f.x, f.y, f.z, 0);
  gun.occ[0] = d.id; d.s.veh = gun.id; d.s.seat = 0; g.syncOccupant(d, gun);
  d.s.x = f.x + 60; d.s.z = f.z;   // (out of the ring, so only the attackers count)
  let n = 0;
  while (g.flags[i].owner !== S.attacker && n++ < 60 * TICK_RATE) {
    for (const p of [a, b]) { if (!p.alive) g.deployAt(p, f.x, f.y, f.z, 0); p.s.x = f.x + 2; p.s.z = f.z + 2; p.s.y = f.y; }
    g.update();
  }
  assert.equal(g.flags[i].owner, S.attacker, 'taken');
  assert.equal(gun.team, 1 - S.attacker, 'the gun still the defenders\'');
  assert.ok(d.s.veh !== gun.id && gun.occ[0] !== d.id, 'the defenders\' gunner put out');
  assert.ok(!g.takeable(a, gun, 0) && !g.takeable(d, gun, 0), 'nobody\'s while the attackers hold it');
});

// a strike game whose bots are kept: n of them, the first k on the attacking side, the rest defending
function botGame(n, k) {
  const g = strikeGame({ bots: n });
  const sec = (s, f = () => {}) => { for (let i = 0; i < Math.round(s * TICK_RATE); i++) { f(); g.update(); } };
  const ps = [...g.players.values()].slice(0, n);
  ps.forEach((p, i) => { p.team = i < k ? g.strike.attacker : 1 - g.strike.attacker; });   // (before they think)
  sec(0.3);
  return { g, ps, sec };
}

test('a bot pilot flies bomb runs at the base: its sticks come down on it, again after it comes round', () => {
  const { g, ps: [pilot], sec } = botGame(1, 1), S = g.strike;
  if (pilot.alive) g.kill(pilot, null, KW.WORLD, false);
  assert.ok(g.boardBomber(pilot) && pilot.s.seat === 0, 'at the controls');
  const v = g.vehicles[pilot.s.veh];
  let lowest = Infinity;
  sec(180, () => { lowest = Math.min(lowest, v.y - g.map.heightAt(v.x, v.z)); });
  assert.ok(v.alive, 'still flying (no flak)');
  assert.ok(lowest > 40, `clear of the ground (${lowest.toFixed(0)} m)`);
  assert.ok(S.integ < 0.95, `the base hit (${S.integ.toFixed(2)})`);
});

test('with a player at the bombsight, the bot pilot flies at the target they look at, and lines the stick up on it', () => {
  const { g, ps: [pilot, aimer], sec } = botGame(2, 2), S = g.strike;
  for (const p of [pilot, aimer]) if (p.alive) g.kill(p, null, KW.WORLD, false);
  assert.ok(g.boardBomber(pilot) && pilot.s.seat === 0);
  const v = g.vehicles[pilot.s.veh];
  aimer.bot = null; g.deployAt(aimer, v.x, v.y, v.z, 0); v.occ[1] = aimer.id; aimer.s.veh = v.id; aimer.s.seat = 1; g.syncOccupant(aimer, v);
  const order = S.targets.slice().sort((a, b) => a.value - b.value);
  const look = (T) => () => { const dx = T.x - v.x, dz = T.z - v.z; aimer.s.yaw = Math.atan2(-dx, -dz); aimer.s.pitch = Math.atan2((T.y ?? 0) - v.y, Math.hypot(dx, dz)); };
  // the stick's line (VW[7]: a bomb every interval along the way) within the bomb's reach of a target's edge
  const onIt = (T) => {
    const f = bombFall(v, g.map), sp = Math.hypot(v.vx, v.vz) || 1, ux = v.vx / sp, uz = v.vz / sp, len = sp * VW[7].interval * (VW[7].mag - 1);
    const t = Math.max(0, Math.min(1, ((T.x - f[0]) * ux + (T.z - f[2]) * uz) / len));
    return Math.hypot(T.x - f[0] - ux * len * t, T.z - f[2] - uz * len * t) - Math.min(T.w, T.d) / 2 < STRIKE.bomb.radius * 0.7;
  };
  for (const T of [order[0], order[3]]) {   // (the lowest-valued first - not the bot's own pick - then another, mid-sortie)
    const i = S.targets.indexOf(T), t0 = g.tick;
    let on = -1;
    sec(40, () => { look(T)(); if (on < 0 && onIt(T)) on = g.tick; });
    assert.equal(pilot.bot.run.t, i, `flying at the ${T.kind}`);
    assert.ok(on > 0, `the stick on the ${T.kind} within 40 s`);
    assert.ok(v.alive && S.air.dropped === 0, 'the bot leaves the dropping to the player');
    void t0;
  }
});

test('a bot at a bunker\'s gun leads a bomber passing over and hits it', () => {
  const { g, ps: [pilot, gunner], sec } = botGame(2, 1), S = g.strike;
  for (const p of [pilot, gunner]) if (p.alive) g.kill(p, null, KW.WORLD, false);
  const gun = g.vehicles.find((v) => v.type === VT.FLAKPIT), f = g.map.flags[gun.spawn.flag];
  g.deployAt(gunner, f.x, f.y, f.z, 0);
  gun.occ[0] = gunner.id; gunner.s.veh = gun.id; gunner.s.seat = 0; g.syncOccupant(gunner, gun);
  g.boardBomber(pilot);
  const v = g.vehicles[pilot.s.veh], hp = v.hp;
  let hitAt = -1, left = -1;
  sec(150, () => { if (hitAt < 0 && v.hp < hp) hitAt = g.tick; if (left < 0 && gunner.s.veh !== gun.id) left = g.tick; });
  assert.ok(hitAt > 0, 'the bomber hit by flak');
  assert.ok(left < 0 || left > hitAt, `it kept to its gun (left ${left}, hit ${hitAt}, alive ${gunner.alive})`);
});

test('attacking bots take bombers only when one can be boarded now, and the rest fight on the ground', () => {
  const { g, ps, sec } = botGame(10, 10), S = g.strike;
  let waiting = 0, n = 0;
  sec(120, () => { if (g.tick % 60) return; n++; for (const p of ps) if (!p.alive && p.spawnChoice === BOMBER_SPAWN && g.tick - p.respawnTick > 10 * TICK_RATE) waiting++; });
  assert.ok(waiting / n < 1, `few left waiting for a seat (${(waiting / n).toFixed(1)} on average)`);
  const ground = ps.filter((p) => p.alive && p.s.veh < 0).length, air = ps.filter((p) => p.alive && p.s.veh >= 0 && VDEF[g.vehicles[p.s.veh].type].plane).length;
  assert.ok(air > 0 && ground > 0, `some in the air (${air}), some on the ground (${ground})`);
  assert.ok(S.aloft <= STRIKE.inAir);
});

test('a defending bot engineer rebuilds the base', () => {
  const { g, ps: [eng], sec } = botGame(1, 0), S = g.strike;
  eng.cls = CLASS.ENGINEER;
  const t = S.targets.find((q) => q.kind === 'barracks') || S.targets[0];
  const ids = t.boxes.slice().sort((a, b) => g.map.boxes[a].min[1] - g.map.boxes[b].min[1]).slice(0, 3);
  for (const id of ids) { g.map.alive[id] = 0; g.destroyed.push(id); }
  if (eng.alive) g.kill(eng, null, KW.WORLD, false);
  g.deployAt(eng, t.x + 14, g.map.heightAt(t.x + 14, t.z), t.z, 0);
  sec(60);
  const back = ids.filter((id) => g.map.alive[id]).length;
  assert.ok(back >= 2, `rebuilt ${back} of 3`);
});

test('an engineer standing in one gap rebuilds the one beside it', () => {
  const { g, ps: [eng], sec } = botGame(1, 0), S = g.strike;
  const t = S.targets.find((q) => q.kind === 'barracks') || S.targets[0], box = (id) => g.map.boxes[id];
  const ids = t.boxes.slice().sort((a, b) => box(a).min[1] - box(b).min[1]).slice(0, 2);
  for (const id of ids) { g.map.alive[id] = 0; g.destroyed.push(id); }
  eng.bot = null; eng.lastInput = { ...eng.lastInput, buttons: 0 }; eng.cls = CLASS.ENGINEER;   // (nor the last buttons the bot held)
  if (eng.alive) g.kill(eng, null, KW.WORLD, false);
  const q = box(ids[0]), x = (q.min[0] + q.max[0]) / 2, z = (q.min[2] + q.max[2]) / 2;   // (the first it would take)
  g.deployAt(eng, x, g.map.heightAt(x, z), z, 0);
  sec(STRIKE.mend + 2);
  assert.ok(g.map.alive[ids[1]], 'the one beside it is back');
  assert.ok(!g.map.alive[ids[0]], 'never the one they stand in');
});

test('the stats name the mode and the strike round\'s state (the commanders show them)', () => {
  const g = strikeGame({ bots: 0 }), i = g.info();
  assert.equal(i.mode, 'strike');
  assert.equal(i.strike.attacker, g.strike.attacker);
  assert.equal(i.strike.reserve, STRIKE.reserve);
  assert.equal(i.strike.integ, 1);
});

test('every vehicle type has its rifle damage and shove mass (a gap had made a bunker gun\'s hp NaN)', () => {
  for (let t = 0; t < VDEF.length; t++) {
    assert.ok(Number.isFinite(RIFLE_VS_VEH[t]), `RIFLE_VS_VEH[${t}]`);
    assert.ok(Number.isFinite(VMASS[t]) && VMASS[t] > 0, `VMASS[${t}]`);
  }
  const g = strikeGame(), v = g.vehicles.find((q) => q && q.type === VT.FLAKPIT);
  g.damageVehicle(v, undefined, null, KW.RIFLE ?? 0);
  assert.ok(Number.isFinite(v.hp));
});

test('the bunkers come in three kinds - square, round, dug into a slope - each open to walk into, no ground inside it', () => {
  const seen = new Set(), tmp = [];
  let tunnels = 0;
  for (const key of [20, 18, 42, 21]) for (const team of [0, 1]) {
    const data = generateMap(levelDefinition(key)); strikeLayout(data, team);
    const m = liveMap(decodeMap(encodeMap(data)));
    for (const b of m.base.bunkers) {
      seen.add(b.kind);
      const S = BUNKER[b.kind], R = b.kind === 'round';
      const P = (u, v) => { const a = u - S.W / 2, c = v - S.D / 2; return b.o === 0 ? [b.cx + a, b.cz + c] : b.o === 1 ? [b.cx - c, b.cz + a] : b.o === 2 ? [b.cx - a, b.cz - c] : [b.cx + c, b.cz - a]; };
      const free = (u, v) => { const [x, z] = P(u, v), r = PLAYER.radius; return !m.queryBoxes(x - r, b.y0 + 0.6, z - r, x + r, b.y0 + 1.7, z + r, tmp).some((q) => m.alive[q.id] && q.kind !== KIND.POLE); };
      // its ways in: the front door (a hill bunker's back is in the slope: in through its pit's far wall), the pit's door
      const ways = R ? [[[-2, 6.5], [4, 6.5]], [[9, 6.5], [15.5, 6.5]]] : b.kind === 'hill' ? [[[17, 4.5], [13, 4.5]], [[6, 4.5], [11, 4.5]]] : [[[-2, 4], [4, 4]], [[6, 4.5], [11, 4.5]]];
      for (const [[u0, v0], [u1, v1]] of ways) for (let t = 0; t <= 1; t += 0.05) assert.ok(free(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t), `${key}/${team} ${b.kind}: a way in at ${t}`);
      if (b.kind === 'hill' && !b.tunnel) assert.ok(!free(-1.5, 4.5) || moundAt(-1.5, 4.5) < 1, `${key}/${team}: no way in at its back`);
      if (b.tunnel) {   // its tunnel: a soldier fits all along it at its floor, up the stairs and out onto the landing; the ground under its floor
        const t = b.tunnel, TN = BUNKER.hill.tunnel, fl = (u) => u >= -TN.flat ? 0.05 : u <= t.exit ? t.top : t.steps.find(([a, c]) => u >= a - 1e-6 && u <= c + 1e-6)[2];
        for (let u = 2; u >= t.exit - TN.land + 0.4; u -= 0.1) {
          const r = PLAYER.radius, y = b.y0 + Math.max(fl(Math.min(2, u + r)), fl(u), fl(Math.max(t.exit - TN.land, u - r))) + 0.3, [x, z] = P(u, 4);   // (the highest step under it: it climbs them)
          const hit = m.queryBoxes(x - r, y, z - r, x + r, y + 1.5, z + r, tmp).filter((q) => m.alive[q.id] && q.kind !== KIND.POLE);
          assert.equal(hit.length, 0, `${key}/${team}: the tunnel clear at ${u.toFixed(1)}`);
          assert.ok(m.heightAt(x, z) <= b.y0 + fl(u) + 0.05, `${key}/${team}: the ground under the tunnel's floor at ${u.toFixed(1)}`);
        }
        assert.ok(t.steps.length >= 5, `${key}/${team}: it climbs to the hillside`);
        tunnels++;
      }
      // (the ground shaped round it, under its floor; under the firing step round its walls - 0.7 m wide, 0.5 m up, a seat in
      // each corner of a square one - it may come up to the step)
      const inside = R ? (u, v) => Math.hypot(u - S.c[0], v - S.c[1]) < S.R - S.T - 0.2 : (u, v) => u > 1.1 && u < 6.9 && v > 1.1 && v < 6.9;
      const step = R ? (u, v) => Math.hypot(u - S.c[0], v - S.c[1]) > S.R - S.T - 0.75 && Math.abs(v - S.c[1]) > 0.8
        : (u, v) => ((u < 1.75 || u > 6.25 || v < 1.75 || v > 6.25) && !(v > 2.1 && v < 3.9)) || ((u < 2.45 || u > 5.55) && (v < 2.45 || v > 5.55));
      for (let u = 0; u < 13; u += 0.5) for (let v = 0; v < 13; v += 0.5) if (inside(u, v)) assert.ok(m.heightAt(...P(u, v)) <= b.y0 + (step(u, v) ? 0.5 : 0.05), `${key}/${team} ${b.kind}: the floor's ground level at ${u}, ${v}`);
      if (b.kind === 'hill') {   // its back in the slope: the ground behind it stands over its pit's
        const back = m.heightAt(...P(-S.back, b.tunnel ? -0.5 : 4.5)), pit = m.heightAt(...P(12, 4.5));   // (beside its tunnel, if any: the ground over it is its cover)
        assert.ok(back - pit > 1, `${key}/${team}: the slope behind it (${(back - pit).toFixed(1)} m)`);
      }
    }
  }
  assert.deepEqual([...seen].sort(), ['box', 'hill', 'round']);
  assert.ok(tunnels >= 4, `hill bunkers with tunnels: ${tunnels}`);
});

test('the attackers have no HQ: they deploy by bomber, by the airdrop (theirs alone, whatever AIRDROP says) or on squadmates', () => {
  const g = strikeGame(), S = g.strike, att = S.attacker;
  assert.deepEqual(g.spawnPoints(att), [], 'no HQ for the attackers');
  assert.equal(g.spawnPoints(1 - att)[0].id, 255, 'the defenders keep theirs');
  assert.deepEqual(g.passes.map((q) => q.team), [att], "a transport plane for the attackers alone (the Game's airdrop is off)");
  const p = g.addPlayer('Tester', null);
  p.team = att; g.assignSquad(p, att);
  p.respawnTick = g.tick; p.spawnChoice = 255;   // (an old client's HQ, or a flag lost while it waited)
  g.update();
  assert.equal(p.spawnChoice, AIRDROP_SPAWN, 'sent to the airdrop');
  for (let i = 0; i < 60 * TICK_RATE && !p.alive; i++) g.update();
  assert.ok(p.alive && p.s.chute, 'jumped from the plane');
  g.callPass(1 - att);
  assert.ok(!g.passes.some((q) => q.team !== att), 'no plane called for the defenders');
});

test('a strike map has three HMG nests round each AA bunker, the defenders\', facing out', () => {
  for (const key of [20, 18]) for (const team of [0, 1]) {
    const data = generateMap(levelDefinition(key)); strikeLayout(data, team);
    const m = liveMap(decodeMap(encodeMap(data))), nests = extraVehicleSpawns(m).filter((s) => s.type === VT.HMG);
    for (const b of m.base.bunkers) {
      const near = nests.filter((s) => Math.hypot(s.x - b.cx, s.z - b.cz) < 25);
      assert.ok(near.length >= 2, `${key}/${team}: ${near.length} nests by a bunker`);
      for (const s of near) {
        assert.equal(s.team, team, 'the defenders\'');
        const out = [s.x - b.cx, s.z - b.cz], face = [-Math.sin(s.yaw), -Math.cos(s.yaw)];
        assert.ok(out[0] * face[0] + out[1] * face[1] > 0, 'its gun away from the bunker');
      }
    }
  }
});

test('the anti-aircraft guns are the defenders\' alone, and each bunker has a tank and a jeep of theirs', () => {
  for (const level of [20, 42, 18]) {
    const g = strikeGame({ level });
    const S = g.strike, def = 1 - S.attacker, B = g.map.base;
    const p = (team) => ({ team, bot: null });
    const guns = g.vehicles.filter((v) => VDEF[v.type].bunker || v.type === VT.AA);
    assert.ok(guns.some((v) => VDEF[v.type].bunker), 'bunker guns');
    for (const v of guns) {
      assert.equal(g.takeable(p(S.attacker), v, 0), false, 'never the attackers\'');
      if (VDEF[v.type].bunker) assert.equal(g.takeable(p(def), v, 0), true, 'the defenders\'');
    }
    const fi = g.map.flags.findIndex((f) => f.bunker), gun = g.vehicles.find((v) => VDEF[v.type].bunker && v.spawn.flag === fi);
    g.flags[fi].owner = S.attacker;
    assert.equal(g.takeable(p(def), gun, 0), false, 'silenced while the attackers hold its bunker');
    for (const b of B.bunkers) for (const type of [VT.TANK, VT.JEEP]) {
      assert.ok(g.vehicles.some((v) => v.type === type && v.spawn.team === def && Math.hypot(v.spawn.x - b.cx, v.spawn.z - b.cz) <= 42), `a ${type === VT.TANK ? 'tank' : 'jeep'} by the bunker on ${level}`);
    }
  }
});

test('a hill bunker\'s heavy flak: on its roof, taken only from its gunner\'s post inside, the defenders\' alone, its shell bursting by a bomber', () => {
  let seen = 0;
  for (const level of [20, 18, 21]) {
    const g = strikeGame({ level, bots: 2 }), S = g.strike, def = 1 - S.attacker, B = g.map.base;
    const hills = B.bunkers.filter((b) => b.kind === 'hill'), guns = g.vehicles.filter((v) => v.type === VT.HFLAK);
    assert.equal(guns.length, hills.length, `${level}: a heavy flak on every hill bunker`);
    const [p, q] = [...g.players.values()];
    p.bot = null; q.bot = null; p.team = def; q.team = S.attacker;
    for (const v of guns) {
      seen++;
      const b = hills.find((h) => Math.hypot(h.cx - v.x, h.cz - v.z) < 12);
      assert.ok(b, 'over its bunker');
      assert.ok(Math.abs(v.y - (b.y0 + 3.3)) < 0.01, 'on its roof');
      const post = VDEF[VT.HFLAK].seats[0].pos;
      if (!p.alive) g.deployAt(p, v.x, v.y, v.z, 0);
      // on the roof beside the turret: no way in
      p.s.veh = -1; p.s.x = v.x + 0.5; p.s.z = v.z + 0.5; p.s.y = v.y;
      assert.equal(g.tryEnter(p), false, 'not from the roof');
      // at the post inside, on the pillbox's floor
      const yw = v.yaw, rx = Math.cos(yw), rz = -Math.sin(yw);   // (local +x: its right)
      p.s.x = v.x + rx * post[0]; p.s.z = v.z + rz * post[0]; p.s.y = b.y0 + 0.05;
      assert.equal(g.tryEnter(p), true, 'from its post');
      assert.equal(p.s.veh, v.id);
      g.leaveVehicle?.(p); if (p.s.veh === v.id) { v.occ[0] = -1; p.s.veh = -1; }
      assert.equal(g.takeable(q, v, 0), false, 'never the attackers\'');
    }
  }
  assert.ok(seen >= 2, `heavy flak guns seen: ${seen}`);
  const W = VW[8];
  assert.ok(W.fuse > 0 && W.radius >= 8 && W.vehDmg > VW[0].vehDmg * 0.5, 'a fused shell, wide, hard on a bomber');
  assert.ok(RIFLE_VS_VEH[VT.HFLAK] != null && VMASS[VT.HFLAK] != null);
});

test("START waits while the match lobby's new settings are made ready (a new mode's map, built in a worker)", () => {
  const g = new Game({ level: 20, bots: 0, log: quiet, waitForStart: true, maps });
  assert.equal(g.phase, 2, 'in the match lobby');
  g.rulesBusy = true;   // (Lobby.setRules, awaiting the new map)
  const r = runCommand(g, { cmd: 'start' }, { admin: true });
  assert.equal(r.ok, false, 'refused while the settings are made ready');
  assert.equal(g.phaseTimer, 0, 'no countdown begun');
  g.rulesBusy = false;
  assert.equal(runCommand(g, { cmd: 'start' }, { admin: true }).ok, true, 'started once they are');
});

test('an attacker spots a base target for the bombers: marked for the attackers, a bot pilot going for it first', () => {
  const { g, ps: [a, d], sec } = botGame(2, 1), S = g.strike;
  const t = S.targets.find((q) => q.kind === 'radar') || S.targets[S.targets.length - 1], i = S.targets.indexOf(t);
  const ty = (t.y ?? g.map.heightAt(t.x, t.z)) + 3;
  // stand where the target's in sight, 80 m off, looking at it
  let at = null;
  for (let k = 0; k < 32 && !at; k++) {
    const ang = k * Math.PI / 16, x = t.x + Math.cos(ang) * 80, z = t.z + Math.sin(ang) * 80, y = g.map.heightAt(x, z) + 0.05;
    const ey = y + 1.62, dx = t.x - x, dy = ty - ey, dz = t.z - z, l = Math.hypot(dx, dy, dz);
    if (Math.abs(x) < 280 && Math.abs(z) < 280 && g.map.raycast(x, ey, z, dx / l, dy / l, dz / l, l, true).t > l - 8) at = { x, y, z, yaw: Math.atan2(-dx, -dz), pitch: Math.asin(dy / l) };
  }
  assert.ok(at, 'somewhere it can be seen from');
  for (const p of [a, d]) { p.bot = null; if (!p.alive) g.deployAt(p, at.x, at.y, at.z, 0); }
  const stand = (p, look = true) => Object.assign(p.s, { x: at.x, y: at.y, z: at.z, yaw: look ? at.yaw : at.yaw + Math.PI, pitch: look ? at.pitch : 0, crouch: 0, prone: 0 });
  stand(d); g.tick += 1000;
  assert.equal(g.spotBase(d, i), false, 'not by a defender');
  stand(a, false);
  assert.equal(g.spotBase(a, i), false, 'not looking at it');
  stand(a);
  assert.ok(a.alive, 'alive'); assert.ok(g.spotBase(a, i), 'spotted');
  assert.ok(S.spots[i] > g.tick + (STRIKE.spot.secs - 1) * TICK_RATE, 'marked for its time');
  assert.equal(g.spotBase(a, (i + 1) % S.targets.length, true), false, 'one spot every few seconds');
  Object.assign(a.s, { x: t.x + STRIKE.spot.range + 40, z: t.z }); g.tick += STRIKE.spot.every * TICK_RATE + 1;
  assert.equal(g.spotBase(a, i, true), false, 'out of range');
  // a bot pilot's run goes for the marked target, whatever it's worth
  const { g: g2, ps: [pilot], sec: sec2 } = botGame(1, 1), S2 = g2.strike;
  const low = S2.targets.reduce((m, q, k) => (q.value < S2.targets[m].value ? k : m), 0);
  (S2.spots ||= [])[low] = g2.tick + 600 * TICK_RATE;
  const orig = STRIKE.spot.pick; STRIKE.spot.pick = 100;
  try {
    if (pilot.alive) g2.kill(pilot, null, KW.WORLD, false);
    assert.ok(g2.boardBomber(pilot));
    sec2(1);
    assert.equal(pilot.bot.run?.t, low, 'its run on the spotted target');
  } finally { STRIKE.spot.pick = orig; }
});

test('a saved map carries its own strike settings (saved.strike): the reserve, how many up, the clock', async () => {
  const { checkMap } = await import('../server/mapcheck.js');
  const D = generateMap(levelDefinition(20)), key = 'map:saddle';
  Object.assign(D, { level: key, name: 'Saddle', saved: { version: 1, respawn: null, strike: { reserve: 3, inAir: 1, secs: 600 } } });
  const bytes = encodeMap(D);
  assert.equal(checkMap(() => decodeMap(bytes), key), null, 'checks');
  const bad = encodeMap({ ...D, saved: { ...D.saved, strike: { inAir: 9 } } }), odd = encodeMap({ ...D, saved: { ...D.saved, strike: { fuel: 3 } } });
  assert.match(checkMap(() => decodeMap(bad), key), /inAir/, 'out of range refused');
  assert.match(checkMap(() => decodeMap(odd), key), /fuel/, 'an unknown setting refused');
  const g = new Game({ level: key, savedMaps: new Map([[key, { key, name: 'Saddle', seed: D.seed, biome: D.biome, size: 600, strike: D.saved.strike, bytes }]]), mode: 'strike', bots: 0, log: quiet });
  const S = g.strike;
  assert.equal(S.reserve, 3); assert.equal(S.secs, 600);
  assert.ok(g.launchBomber(S.attacker), 'the first up');
  S.nextSortie = 0;   // (past the gap between take-offs: only how many are up holds it back)
  assert.equal(g.launchBomber(S.attacker), null, 'no second while one is up');
  assert.equal(S.reserve, 2);
  assert.equal(g.strikeRule('sortie'), STRIKE.sortie, 'a setting it doesn\'t name is the game\'s own');
});

test('the air war is counted: a sortie for its pilot, a bomber down for whoever downed it, the round\'s tally', () => {
  const { g, ps: [pilot, gunner] } = botGame(2, 1), S = g.strike;
  for (const p of [pilot, gunner]) p.bot = null;
  if (pilot.alive) g.kill(pilot, null, KW.WORLD, false);
  assert.ok(g.boardBomber(pilot) && pilot.s.seat === 0);
  assert.equal(pilot.st.sorties, 1, 'its pilot flew a sortie');
  assert.equal(S.air.sorties, 1);
  g.destroyVehicle(g.vehicles[pilot.s.veh], gunner);
  assert.equal(gunner.st.downed, 1, 'the defender downed it');
  assert.equal(S.air.downed, 1);
});

test('an AA bunker breaks as a building does, to bombs alone: a ruin for the round under its share, its guns wrecked and never back, still a flag', () => {
  const g = strikeGame({ bots: 1 }), S = g.strike, B = g.map.base.bunkers, b = B[0];
  const [pilot] = [...g.players.values()];
  pilot.bot = null; pilot.team = S.attacker;
  assert.ok(B.every((q) => q.boxes.length > 10 && q.boxes.every((id) => g.map.boxes[id].bombOnly && g.map.boxes[id].destructible)), 'each bunker\'s concrete: breakable, bombs only');
  const guns = g.vehicles.filter((v) => v.spawn.flag === b.flag && VDEF[v.type].bunker);
  assert.ok(guns.length >= 1, 'it has a gun');
  const standing = () => b.boxes.filter((id) => g.map.alive[id]).length;
  const all = standing();
  // a tank driven into its wall: stopped against it, nothing crushed (crushable: bombOnly)
  const tank = g.vehicles.find((v) => v.type === VT.TANK), save = copyVehicle({}, tank);
  const wall = b.boxes.map((id) => g.map.boxes[id]).filter((q) => q.min[1] < b.y0 + 1).sort((p, q) => Math.hypot(q.max[0] - q.min[0], q.max[2] - q.min[2]) - Math.hypot(p.max[0] - p.min[0], p.max[2] - p.min[2]))[0];
  const wx = (wall.min[0] + wall.max[0]) / 2, wz = (wall.min[2] + wall.max[2]) / 2, ox = wx - b.cx, oz = wz - b.cz, ol = Math.hypot(ox, oz) || 1;
  Object.assign(tank, { x: wx + ox / ol * 12, z: wz + oz / ol * 12, vx: 0, vz: 0, yaw: Math.atan2(ox / ol, oz / ol) });   // (facing in: forward is -sin, -cos)
  tank.y = g.map.heightAt(tank.x, tank.z);
  const crushed = [];
  for (let i = 0; i < 6 * TICK_RATE; i++) { const ev = stepVehicle(tank, { buttons: BTN.SPRINT, mx: 0, mz: 1, yaw: tank.yaw, pitch: 0 }, g.map, DT, g.envPhys); crushed.push(...ev.crush); }
  assert.ok(!crushed.some((id) => g.map.boxes[id].bombOnly), 'a tank crushes none of its concrete');
  assert.ok(Math.hypot(tank.x - wx, tank.z - wz) > 1.5, `stopped against its wall (${Math.hypot(tank.x - wx, tank.z - wz).toFixed(1)} m off it)`);
  copyVehicle(tank, save);
  // ground explosives at its walls: nothing breaks
  for (const w of [KW.LAUNCHER, KW.CANNON, KW.GRENADE]) g.explode(b.cx, b.y0 + 1.5, b.cz, 0, 6, 200, 2000, 6, pilot.id, w);
  assert.equal(standing(), all, 'untouched by ground explosives');
  assert.equal(S.bunkers[0], 1);
  // bombs: blocks fall (and what they held up with them), its health with them, till it's a ruin
  const B0 = STRIKE.bomb, drop = (dx, dz) => g.explode(b.cx + dx, b.y0 + 3, b.cz + dz, 0, B0.radius, B0.dmg, B0.blockDmg, B0.blockRadius, pilot.id, KW.BOMB, null, B0.vehDmg);
  const q = g.map.boxes[b.boxes[0]], at = [(q.min[0] + q.max[0]) / 2 - b.cx, (q.min[2] + q.max[2]) / 2 - b.cz];
  drop(...at);
  assert.equal(standing(), all, 'one bomb only cracks its concrete (STRIKE.bunkerHp.block over the bomb\'s blockDmg)');
  drop(...at);
  assert.ok(standing() < all, 'a second beside it breaks it');
  const score = pilot.score;
  for (let k = 0; k < 80 && S.bunkers[0] > 0; k++) drop((k % 5 - 2) * 2.5, (Math.floor(k / 5) % 5 - 2) * 2);
  assert.equal(S.bunkers[0], 0, 'a ruin');
  assert.ok(standing() / all < 0.9, 'its blocks gone');
  assert.ok(pilot.score >= score + STRIKE.bunkerHp.score, 'its bomber\'s pilot paid');
  for (const v of guns) assert.ok(!g.vehicles[v.id].alive && g.vehicles[v.id].gone, 'its guns wrecked for the round');
  for (let k = 0; k < 120 * TICK_RATE; k++) g.update();
  for (const v of guns) assert.ok(!g.vehicles[v.id].alive, 'and never back');
  assert.ok(B.slice(1).every((_, k) => S.bunkers[k + 1] > 0), 'the others stand');
  assert.ok(g.map.flags[b.flag].bunker, 'still a flag to take');
});

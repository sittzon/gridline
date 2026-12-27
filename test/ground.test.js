// The ground's shading: which depot pads each square of the map is told of (padSquares in public/js/renderer.js, read by depotPad in
// public/js/shaders.js), and the ground made for one kind of land, its snow and sand as constants (Renderer.landPrograms).
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });   // (the browser's absolute imports)
globalThis.window ??= globalThis;
const { padSquares, Renderer, PAD_KIND } = await import('../public/js/renderer.js'), SH = await import('../public/js/shaders.js');
const { generateMap } = await import('../shared/mapgen.js');

const at = (D, size, x, z) => { const N = Math.ceil(size / SH.PAD_CELL), o = (Math.floor((z + size / 2) / SH.PAD_CELL) * N + Math.floor((x + size / 2) / SH.PAD_CELL)) * 4; return [...D.slice(o, o + 4)].filter(Boolean).map((v) => v - 1); };

test('the pads\' squares: every point a pad paints is told of it, a point past them all of none, and those at the map\'s edge stay on it', () => {
  const pads = [[10, 20, 0.4, 0], [14.5, 20, 0, 1], [-60, 33, 1, 2], [199, -199, 0.2, 0]], D = padSquares(new Float32Array(pads.flat()), 400);
  // depotPad's own reaches: a bay 3.6 x 4.4 m at most with its broken edge, a helipad's rim
  pads.forEach(([px, pz, yaw, kind], i) => { const [hx, hz] = kind === 2 ? [0, 0] : kind === 1 ? [2.2, 3.4] : [3.2, 4.7]; for (let u = -1; u <= 1; u += 0.1) for (let v = -1; v <= 1; v += 0.1) {
    const r = kind === 2 ? 5 : 0, lx = kind === 2 ? Math.cos(u * Math.PI) * r * Math.abs(v) : u * hx, lz = kind === 2 ? Math.sin(u * Math.PI) * r * Math.abs(v) : v * hz, c = Math.cos(yaw), s = Math.sin(yaw), x = px + lx * c + lz * s, z = pz - lx * s + lz * c;
    if (Math.max(Math.abs(x), Math.abs(z)) < 200) assert.ok(at(D, 400, x, z).includes(i), `pad ${i} at ${x.toFixed(1)}, ${z.toFixed(1)}`); } });
  assert.deepEqual(at(D, 400, 0, -50), []);
  assert.deepEqual(at(D, 400, 12.5, 20), [0, 1], 'in their order, since the later one is laid over the earlier');
});

test('no square of a map needs more pads than it holds', () => {
  for (const seed of [18, 20, 42, 99]) {
    const m = generateMap(seed), pads = m.vehicleSpawns.filter((s) => s.type !== 3 && !s.field).slice(0, 24), D = padSquares(new Float32Array(pads.flatMap((s) => [s.x, s.z, s.yaw, PAD_KIND[s.type] ?? 1])), m.size);
    let most = 0; for (let o = 0; o < D.length; o += 4) { let n = 0; while (n < 4 && D[o + n]) n++; most = Math.max(most, n); }
    assert.ok(most > 0 && most < 4, `${seed}: ${most}`);
  }
});

test('the ground for a land: made once a land and kept, its snow and sand constants, handed over with those that wait', () => {
  const gl = {}, pal = (o) => ({ snow: 0, snowLine: 0, sand: 0, ...o }), R = Object.assign(Object.create(Renderer.prototype), { gl, programs: {}, map: { id: 1 }, _allBegun: true, biomePal: () => pal({}) });
  R.landPrograms(); const green = R.programs.terrainNL;
  assert.ok(!green.begun && !R._allBegun, 'waits its turn, nothing compiled yet');
  assert.match(green.src[1], /#define L_SNOW 0\.0000\n/);
  R._allBegun = true; R.landPrograms(); assert.ok(R._allBegun, 'the same map: nothing to do');
  R.map = { id: 2 }; R.biomePal = () => pal({ snow: 1 }); R.landPrograms();
  assert.notEqual(R.programs.terrainNL, green); assert.match(R.programs.terrainNL.src[1], /#define L_SNOW 1\.0000\n/);
  R.map = { id: 3 }; R.biomePal = () => pal({}); R.landPrograms();
  assert.equal(R.programs.terrainNL, green, 'back on green land: the one from before');
});

test('on Direct3D the full ground is made for the land alone, the first one without the HD textures; the next map\'s land is handed over ahead', () => {
  const pc = { getExtension: () => ({ UNMASKED_RENDERER_WEBGL: 1 }), getParameter: () => 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1080 Direct3D11 vs_5_0 ps_5_0, D3D11)' };
  const pal = (o) => ({ snow: 0, snowLine: 0, sand: 0, ...o }), was = { ready: () => true }, R = Object.assign(Object.create(Renderer.prototype), { gl: pc, programs: {}, fuller: { box: was }, light: true, map: { id: 1 }, biomePal: () => pal({}) });
  R.landPrograms(); const green = R.programs.terrain;
  assert.match(green.src[1], /#define LAND\n/); assert.match(green.src[1], /#define NOISE_T\n/); assert.doesNotMatch(green.src[1], /#define NO_HD\n/);
  assert.deepEqual(Object.keys(R.fuller), ['terrain', 'box'], 'the picture turns whole once it\'s in, and it goes first'); assert.equal(R.fuller.terrain, green);
  R.light = false; R.landAhead({ biome: 'countryside', coast: false }); assert.equal(R.ahead, undefined, 'the same land: nothing to make');
  R.landAhead({ biome: 'alpineWinter', coast: false }); const white = R.ahead; assert.deepEqual(Object.keys(white), ['terrain', 'terrainNL', 'terrainLiteNL']); assert.equal(R.programs.terrain, green, 'not drawn with yet');
  R.map = { id: 2 }; R.biomePal = () => pal({ snow: 1 }); R.landPrograms(); assert.equal(R.programs.terrain, white.terrain, 'the round starts: the very ones');
  const p = { used: false, ready: () => false }; assert.equal(R.settled(p), false); p.ready = () => true; assert.equal(R.settled(p), false, 'its first draw kept off live play'); p.used = true; assert.equal(R.settled(p), true);
});

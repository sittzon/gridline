// The sun beams (public/js/beams.js): when they're worth drawing, how they come and go, and at which quality steps and
// on which devices (the renderer's preset and relief tables, taken from its source as test/quality-steps.test.js does)
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GPU_STEPS, gpuStepsFor } from '../public/js/quality-steps.js';
const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { BEAMS, CONES, beamSteps, beamSun, openAir, houseNear, beamPlan, coneBudget, coneAir, conePlan, coneRect } = await import('../public/js/beams.js');
const { lampHead } = await import('../shared/map.js');
const { mat4 } = await import('../fieldkit/core/math.js');
const src = readFileSync(root + '/public/js/renderer.js', 'utf8'), grab = (re) => src.match(re)[0].replace(/^export /, '');
const { QUALITY, withRelief } = new Function(`${grab(/export const QUALITY = \{[\s\S]*?\n\};/)}\n${grab(/export const RELIEF = \[[\s\S]*?\n\];/)}\nconst deviceClass = () => 'desktop';\n${grab(/export const RELIEF_TOUCH = \[[\s\S]*?\n\];/)}\n${grab(/export const reliefTable = .*/)}\n${grab(/export function withRelief[\s\S]*?\n}\n/)}\nreturn { QUALITY, withRelief };`)();

const NOON = { sun: [0.2, 0.85, 0.4], cloud: 0.1, night: 0, golden: 0, fog: 0.0026 }, LOW = { ...NOON, sun: [0.95, 0.15, 0.2], golden: 0.75 };
const frame = (o = {}) => ({ steps: 16, div: 2, sun: 1, open: 0, room: 0, fov: 1.0, off: false, ...o });
const settle = (s, o, secs = 1) => { let p = null; for (let t = 0; t < secs; t += 1 / 60) p = beamPlan(s, o, 1 / 60); return p; };

test('nothing is drawn where there is nothing to see: noon in the open, night, overcast, the overview, a scope', () => {
  assert.equal(openAir(NOON), 0);
  assert.equal(settle({}, frame()), null);
  assert.equal(settle({}, frame({ room: 1, sun: beamSun({ ...NOON, sun: [0, -0.3, 0.9], night: 1 }) })), null);
  assert.equal(settle({}, frame({ room: 1, sun: beamSun({ ...NOON, cloud: 1 }) })), null);
  assert.equal(settle({}, frame({ room: 1, off: true })), null);
  assert.equal(settle({}, frame({ room: 1, fov: 0.2 })), null);
  assert.equal(settle({}, frame({ room: 1, steps: 0 })), null);
});

test('a house at noon has them, close by only; a low sun has them in the open too, further out', () => {
  const inside = settle({}, frame({ room: 1, sun: beamSun(NOON) }));
  assert.ok(inside.room > 0.03 && inside.open === 0 && inside.reach === BEAMS.reach[0]);
  const low = settle({}, frame({ open: openAir(LOW), sun: beamSun(LOW) }));
  assert.ok(low.open > 0.002 && low.reach === BEAMS.reach[1]);
  const houses = [{ cx: 0, cz: 0, r: 6 }, { cx: 80, cz: 0, r: 5 }];
  assert.equal(houseNear(houses, 1, 2), 1); assert.equal(houseNear(houses, 40, 0), 0); assert.equal(houseNear([], 0, 0), 0);
  assert.ok(houseNear(houses, 0, 15) > 0 && houseNear(houses, 0, 15) < 1);
});

test('they ease in and out: no jump at a door or a quality step, and the way out is the light version', () => {
  const s = {}, on = frame({ room: 1 });
  let was = 0;
  for (let i = 0; i < 60; i++) { const k = beamPlan(s, on, 1 / 60)?.room || 0; assert.ok(Math.abs(k - was) < BEAMS.room * 0.08, `frame ${i}`); was = k; }
  assert.ok(Math.abs(was - BEAMS.room) < 1e-6);
  let frames = 0;
  for (let i = 0; i < 60; i++) {
    const p = beamPlan(s, { ...on, steps: 0 }, 1 / 60), k = p?.room || 0;
    assert.ok(Math.abs(k - was) < BEAMS.room * 0.08); was = k;
    if (p) { frames++; assert.ok(p.steps <= 8 && p.div === 4); }
  }
  assert.ok(was === 0 && frames < 35, `${frames} frames on the way out`);
});

test('phones and tablets never draw them; desktops by preset, lighter at the first relief, none from the second', () => {
  for (const d of ['phone', 'tablet']) for (const q of Object.values(QUALITY)) assert.equal(beamSteps(q, d), 0);
  const at = (name, relief) => { const q = withRelief(QUALITY[name], relief); return [beamSteps(q, 'desktop'), q.beamDiv]; };
  assert.deepEqual(at('high', 0), [16, 2]); assert.deepEqual(at('medium', 0), [10, 2]); assert.equal(at('low', 0)[0], 0);
  assert.deepEqual(at('high', 1), [8, 4]); assert.deepEqual(at('medium', 1), [8, 4]);
  for (let r = 2; r <= 8; r++) for (const n of ['low', 'medium', 'high']) assert.equal(at(n, r)[0], 0, `${n} ${r}`);
  assert.equal(at('low', 1)[0], 0);
});

test('Auto on a desktop: work only falls down the steps, and none is left where a first run starts', () => {
  for (const P of [GPU_STEPS.desktop, gpuStepsFor('desktop', 'ANGLE (Intel, Intel(R) Graphics (0x00007D45) Direct3D11 vs_5_0 ps_5_0, D3D11)')]) {
    const cost = P.steps.map(([res, preset, relief, lite]) => { const q = withRelief(QUALITY[preset], relief, lite); return res * res * (q.beams || 0) / (q.beamDiv || 1) ** 2; });
    for (let i = 1; i < cost.length; i++) assert.ok(cost[i] <= cost[i - 1], `step ${i}`);
    assert.ok(cost[0] > 0); assert.equal(cost[P.start], 0);
  }
});

test("the shader's step loop holds every preset's steps", () => {
  const max = +readFileSync(root + '/public/js/shaders.js', 'utf8').match(/export const BEAMS_FS[\s\S]*?i < (\d+); i\+\+/)[1];
  for (const q of Object.values(QUALITY)) assert.ok((q.beams || 0) <= max);
});

// ---------------- the lamps' cones at night ----------------
const NIGHT = { ...NOON, sun: [0, -0.4, 0.9], night: 1, fog: 0.0031 }, STORM = { ...NIGHT, cloud: 0.9, fog: 0.0095 };
const lamp = (x, z = 0, o = {}) => ({ x, y: 5, z, r: 20, cr: 1, cg: 0.9, cb: 0.8, i: 0, i0: 2.8, haze: CONES.street, ...o });
const night = (o = {}) => ({ steps: 16, div: 2, air: coneAir(NIGHT), fog: NIGHT.fog, eye: [0, 1.7, 0], fov: 1.2, off: false, seen: () => true, spots: [], lamps: [], ...o });
const run = (s, o, secs = 1) => { let p = null; for (let t = 0; t < secs; t += 1 / 60) p = conePlan(s, o, 1 / 60); return p; };

test('the lamps have cones at night alone, thicker in the rain but never past a limit; none where the beams have none', () => {
  assert.equal(coneAir(NOON), 0); assert.equal(coneAir(LOW), 0);
  assert.ok(coneAir(NIGHT) > 0 && coneAir(STORM) > coneAir(NIGHT) && coneAir({ ...NIGHT, fog: 1 }) === CONES.most);
  assert.equal(run({}, night({ lamps: [lamp(10)], air: 0 })), null);
  assert.equal(run({}, night({ lamps: [lamp(10)], steps: 0 })), null);
  assert.equal(run({}, night({ lamps: [lamp(10)], off: true })), null);
  assert.equal(run({}, night({ lamps: [lamp(10)], fov: 0.15 })), null);     // (through a scope)
  assert.equal(run({}, night({ lamps: [lamp(10)], seen: () => false })), null);
  assert.equal(run({}, night({ lamps: [lamp(CONES.far[1] + 1)] })), null);
  assert.equal(run({}, night()), null);
  assert.equal(run({}, night({ lamps: [lamp(10)] })).cones.length, 1);
  const s = {}, L = lamp(10); run(s, night({ lamps: [L] })); assert.equal(s.k, 1);
  assert.equal(conePlan(s, { off: true }, 0), null); assert.equal(s.k, 0); assert.equal(L.coneK, 0);     // (the sun beams took over: from nothing next time)
});

test('fewer cones and steps on the lighter steps, and the shader holds them all', () => {
  const B = [16, 10, 8, 0].map(coneBudget), work = (b) => (b.lamps + b.spots) * b.steps;
  for (let i = 1; i < B.length; i++) assert.ok(work(B[i]) < work(B[i - 1]));
  assert.equal(work(B[3]), 0);
  const max = +readFileSync(root + '/public/js/shaders.js', 'utf8').match(/export const CONE_FS[\s\S]*?i < (\d+); i\+\+/)[1];
  for (const b of B) assert.ok(b.steps <= max);
});

test('the nearest lamps have them, and one taking another\'s place eases in as the other eases out', () => {
  const lamps = Array.from({ length: 12 }, (_, i) => lamp(5 + i * 6)), s = {}, n = coneBudget(16).lamps;
  const p = run(s, night({ lamps }));
  assert.deepEqual(p.cones.map((c) => c.L.x), lamps.slice(0, n).map((l) => l.x));
  const was = new Map(lamps.map((l) => [l, 0])); for (const c of p.cones) was.set(c.L, c.k);
  let most = 0;
  for (let f = 0; f < 60; f++) {   // the eye at the far end of the street all at once: a new set of nearest lamps
    const q = conePlan(s, night({ lamps, eye: [75, 1.7, 0] }), 1 / 60), now = new Map(q.cones.map((c) => [c.L, c.k]));
    if (f) for (const l of lamps) assert.ok(Math.abs((now.get(l) || 0) - was.get(l)) < coneAir(NIGHT) * 0.05, `frame ${f}`);
    for (const l of lamps) was.set(l, now.get(l) || 0);
    most = Math.max(most, q.cones.length);
  }
  assert.ok(most <= lamps.length); assert.equal(lamps.filter((l) => was.get(l) > 0).length, n); assert.ok(was.get(lamps[0]) === 0);
});

test('a spot light has one only if it has a haze, and they keep to their number, nearest first', () => {
  const spot = (x, haze) => ({ x, y: 1, z: 0, r: 45, cr: 1, cg: 1, cb: 1, i: 3, dir: [1, 0, 0], cos: 0.84, haze });
  const p = run({}, night({ spots: [spot(4), ...[40, 10, 30, 20, 50, 60, 70, 80].map((x) => spot(x, CONES.head)), { ...lamp(3), haze: undefined }] }));
  assert.deepEqual(p.cones.map((c) => c.L.x), [10, 20, 30, 40, 50, 60]);
});

test("a street lamp's cone is all but gone where a soldier's head is, and nobody's own flashlight has much of one", () => {
  for (const kind of ['street', 'post']) {
    const C = CONES[kind], y = lampHead({ kind, x: 0, y: 0, z: 0, ax: 1, az: 0 })[1] - 0.15 + C.up, share = (h) => Math.max(0, 1 - ((y - h) / C.r) ** 2) ** 2 / (y - h) ** 2;
    assert.ok(share(1.8) < 0.04 * share(y - 0.5), `${kind}: ${share(1.8)} against ${share(y - 0.5)}`);   // (against half a metre under the lantern)
  }
  assert.ok(CONES.flash.k <= CONES.head.k * 0.05);
  assert.ok(CONES.cap <= 0.06);
});

test('a cone is drawn over all of the screen it covers: every point in it lies in its rectangle', () => {
  const P = mat4.create(), V = mat4.create(), M = mat4.create();
  mat4.perspective(P, 1.2, 1.4, 0.1, 1500);
  const eye = (yaw, pitch, pos) => { const c = Math.cos, s = Math.sin, r = [c(yaw), 0, -s(yaw)], f = [-s(yaw) * c(pitch), s(pitch), -c(yaw) * c(pitch)], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const d = (a) => -(a[0] * pos[0] + a[1] * pos[1] + a[2] * pos[2]);
    V.set([r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, d(r), d(u), -d(f), 1]); mat4.multiply(M, P, V); };
  let seed = 7, whole = 0, part = 0, none = 0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let n = 0; n < 400; n++) {
    eye(rnd() * 6.28, (rnd() - 0.5) * 1.2, [0, 1.7, 0]);
    const at = [(rnd() - 0.5) * 60, rnd() * 8, (rnd() - 0.5) * 60], a = rnd() * 6.28, down = n % 2, dir = down ? [0, -1, 0] : [Math.cos(a) * 0.99, -0.141, Math.sin(a) * 0.99], cos = down ? 0.62 : 0.93, r = down ? 4.6 : 8;
    const R = coneRect(M, ...at, dir, cos, r);
    if (!R) none++; else if (R[2] - R[0] === 2 && R[3] - R[1] === 2) whole++; else part++;
    for (let k = 0; k < 60; k++) {
      const v = [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5], l = Math.hypot(...v), w = v.map((x) => x / l);
      if (w[0] * dir[0] + w[1] * dir[1] + w[2] * dir[2] < cos) continue;
      const d = rnd() * r, p = at.map((x, i) => x + w[i] * d), W = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15];
      if (W < 0.1) continue;
      const X = (M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12]) / W, Y = (M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13]) / W;
      if (Math.abs(X) > 1 || Math.abs(Y) > 1) continue;
      assert.ok(R && X >= R[0] - 1e-6 && X <= R[2] + 1e-6 && Y >= R[1] - 1e-6 && Y <= R[3] + 1e-6, `${n}`);
    }
  }
  assert.ok(part > 40 && none > 40, `${whole} ${part} ${none}`);
});

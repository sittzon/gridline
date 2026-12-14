// The model lab's reel (tools/model-lab/reel.js, reel-store.js): what it measures on a posed skeleton, and what it keeps.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { Meter, SCENES, LIMITS, FPS } from '../tools/model-lab/reel.js';

// a stick figure travelling along +x at v m/s: hips at 0.92 m, each foot down for half the cycle and then carried
// forward through the air; while down its ball moves over the ground at `slip` m/s (0: planted)
function figure(v, slip, frames = 90) {
  const m = new Meter('test'), T = 0.6;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS, x = v * t, s = { pelvis: [x, 0.92, 0], spine_03: [x, 1.35, 0], head: [x, 1.6, 0], neck_01: [x, 1.5, 0],
      upperarm_l: [x, 1.4, 0.2], upperarm_r: [x, 1.4, -0.2], lowerarm_l: [x, 1.15, 0.2], lowerarm_r: [x, 1.15, -0.2], hand_l: [x + 0.2, 1.05, 0.2], hand_r: [x + 0.2, 1.05, -0.2], gnd: {} };
    for (const [k, z, ph] of [['l', 0.1, 0], ['r', -0.1, 0.5]]) {
      const u = (t / T + ph) % 1, down = u < 0.5, step = Math.floor(t / T + ph);
      // down: where it was put (plus its slip); up: carried from there to the next place, lifted
      const put = (n) => v * T * (n - ph) + v * T * 0.25, bx = down ? put(step) + slip * u * T : put(step) + (put(step + 1) - put(step)) * ((u - 0.5) / 0.5) + slip * 0.5 * T * (1 - (u - 0.5) / 0.5);
      const by = down ? 0.03 : 0.03 + 0.2 * Math.sin(Math.PI * (u - 0.5) / 0.5);
      s['ball_' + k] = [bx, by, z]; s['foot_' + k] = [bx - 0.12, by + 0.05, z];
      s['thigh_' + k] = [x, 0.92, z]; s['calf_' + k] = [(x + bx - 0.12) / 2 + 0.06, (0.92 + by + 0.05) / 2, z];
      s.gnd['ball_' + k] = by; s.gnd['foot_' + k] = by + 0.05;
    }
    s.gnd.pelvis = 0.92; s.gnd.head = 1.6;
    m.add(s, t, false);
  }
  return m.result();
}

test('reel: a planted foot measures as still, a sliding one as its slip; the stance share is read from the feet', () => {
  const planted = figure(3, 0), sliding = figure(3, 1.5);
  assert.ok(planted.plant < 1, `planted: ${planted.plant} cm/s`);
  assert.ok(Math.abs(sliding.plant - 150) < 15, `sliding at 1.5 m/s: ${sliding.plant} cm/s`);
  assert.ok(sliding.flags.some((f) => /slides/.test(f)) && !planted.flags.some((f) => /slides/.test(f)));
  assert.ok(Math.abs(planted.stance - 50) <= 6, `each foot down half the cycle: ${planted.stance}%`);
  assert.equal(planted.underMax, 0);
  assert.ok(planted.turnMax < LIMITS.turn && planted.kneeMax < LIMITS.knee);
});

test('reel: scenes are well formed - ids unique, every actor placed at any time, a camera each', () => {
  assert.equal(new Set(SCENES.map((s) => s.id)).size, SCENES.length);
  for (const sc of SCENES) {
    assert.match(sc.id, /^[a-z0-9-]{1,40}$/); assert.ok(sc.secs > 0 && sc.secs <= 10 && sc.cam.from.length === 3 && sc.cam.at.length === 3 && sc.cam.fov > 0.2);
    for (const a of sc.actors) for (const t of [0, sc.secs / 2, sc.secs]) { const s = a.at(t); assert.ok(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.yaw), `${sc.id} at ${t}`); }
    // actors that are measured apart are of different classes (a rig is shared by a class)
    if (sc.id.startsWith('deaths')) assert.equal(new Set(sc.actors.map((a) => `${a.cls ?? 0}:${a.team ?? 0}`)).size, sc.actors.length, sc.id);
  }
});

test('reel store: frames are checked, a scene becomes a video, a sheet and its numbers; the baseline is compared', { skip: spawnSync('ffmpeg', ['-version']).status !== 0 && 'no ffmpeg' }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'gl-reel-'));
  try {
    process.env.MODEL_LAB_OUT = dir;
    const S = await import(`../tools/model-lab/reel-store.js?t=${Date.now()}`);
    assert.equal(S.saveFrame('../x', 0, Buffer.from([0xff, 0xd8, 0, 0])).ok, false);
    assert.equal(S.saveFrame('jog', 0, Buffer.from('not a jpeg')).ok, false);
    assert.equal(S.saveFrame('jog', -1, Buffer.from([0xff, 0xd8, 0, 0])).ok, false);
    assert.equal((await S.endScene('jog', { fps: 30 })).ok, false, 'no frames yet');
    // six real frames
    const src = join(dir, 'src'); mkdirSync(src);
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30', '-frames:v', '6', join(src, 'f%04d.jpg')]);
    for (let i = 0; i < 6; i++) assert.equal(S.saveFrame('jog', i, readFileSync(join(src, `f${String(i + 1).padStart(4, '0')}.jpg`))).ok, true);
    const meta = { id: 'jog', title: 'Jog', secs: 0.2, fps: 30, at: '2026-12-13T00:00:00Z', soldiers: [{ rig: 'rifleman', plant: 250, slideP95: 250, slideMean: 200, stance: 32, kneeMax: 118, hipExtMax: 9, twistMax: 21, turnMax: 650, underMax: 0, pelvisAccelMax: 20, flags: ['a foot on the ground slides 250 cm/s'] }] };
    const r = await S.endScene('jog', meta);
    assert.equal(r.ok, true); assert.equal(r.frames, 6); assert.equal(r.flags.length, 1);
    for (const f of ['jog.mp4', 'jog.jpg', 'jog.json']) assert.ok(existsSync(join(S.REEL, 'current', f)), f);
    assert.ok(!existsSync(join(S.REEL, '.frames', 'jog')), 'the frames are cleared');
    assert.match(S.summary(), /jog .*no baseline[\s\S]*planted slide cm\/s 250[\s\S]*! a foot on the ground slides/);
    assert.equal(S.keepBaseline().ok, true);
    // a later run that slides less: the difference shows
    writeFileSync(join(S.REEL, 'current', 'jog.json'), JSON.stringify({ ...meta, soldiers: [{ ...meta.soldiers[0], plant: 8, slideP95: 8, slideMean: 4, flags: [] }] }));
    assert.equal(S.compare()[0].soldiers[0].was.plant, 250);
    assert.match(S.summary(), /planted slide cm\/s 8 \(-242\)/);
    assert.match(S.reelPage(), /baseline\/jog\.mp4[\s\S]*current\/jog\.mp4/);
  } finally { delete process.env.MODEL_LAB_OUT; rmSync(dir, { recursive: true, force: true }); }
});

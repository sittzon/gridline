#!/usr/bin/env node
// A gait clip's feet, measured from the model files alone (no browser):
//   node tools/model-lab/gait.js [clip ...] [--class medic] [--dir public/models] [--json] [--trace]
// Every looping clip with a speed is played once through on its class's skeleton (forward kinematics from
// characters.json / .bin, as characters.js does it) and each foot followed: while its ball is within 2 cm of the
// lowest it stands, it's down. A foot that's down should move back under the hips at exactly the clip's speed - the
// game plays a clip at the pace that makes its stride cover the ground travelled (characters.js animate: rate =
// speed / stride), so any difference is a foot sliding over the ground at that share of the pace. Also given: the
// stance's share of the cycle and its length in time (a runner's contact is ~0.2 s at 5 m/s, ~0.13 s sprinting), how
// far the ball travels while down, the knees' bend, and the hips' rise and fall.
// checks.js raises the slide as a finding on the clip; the reel (reel.js) measures the same in the game's own blend.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const mul = (a, b) => { const o = new Float64Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
// a bone's pose: its offset from rest, a turn (w, x, y, z as the file has it) and a move
const pose = (d, o) => { const w = d[o + 3], x = d[o + 4], y = d[o + 5], z = d[o + 6], n = Math.hypot(w, x, y, z) || 1, qw = w / n, qx = x / n, qy = y / n, qz = z / n;
  return [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy + qz * qw), 2 * (qx * qz - qy * qw), 0, 2 * (qx * qy - qz * qw), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz + qx * qw), 0,
    2 * (qx * qz + qy * qw), 2 * (qy * qz - qx * qw), 1 - 2 * (qx * qx + qy * qy), 0, d[o], d[o + 1], d[o + 2], 1]; };

export function loadChars(dir = join(ROOT, 'public/models')) {
  const man = JSON.parse(readFileSync(join(dir, 'characters.json'), 'utf8')), bin = readFileSync(join(dir, 'characters.bin'));
  return { man, bin, nb: man.boneNames.length };
}
// a clip's frames on a class's skeleton: the shared clip with the class's own tracks laid over it
export function clipData({ man, bin, nb }, cls, name) {
  const c = man.clips[name]; if (!c) return null;
  const f32 = (off, n) => new Float32Array(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + n * 4));
  const d = f32(c.off, c.frames * nb * 7), t = man.classes[cls]?.clips?.[name];
  if (t && t.frames === c.frames) { const src = f32(t.off, t.frames * t.bones.length * 7), nt = t.bones.length; for (let f = 0; f < t.frames; f++) for (let k = 0; k < nt; k++) d.set(src.subarray((f * nt + k) * 7, (f * nt + k) * 7 + 7), (f * nb + t.bones[k]) * 7); }
  return { ...c, data: d };
}
// every bone's place in the character's own space at a frame (y up), by name
export function posedAt({ man, nb }, cls, clip, f, want) {
  const bones = man.classes[cls].bones, W = new Array(nb), out = {};
  for (let i = 0; i < nb; i++) { const b = bones[i], m = mul(b.local, pose(clip.data, (f * nb + i) * 7)); W[i] = b.parent >= 0 ? mul(W[b.parent], m) : m; }
  for (const n of want) { const i = man.boneNames.indexOf(n); if (i >= 0) out[n] = [W[i][12], W[i][13], W[i][14]]; }
  return out;
}

const WANT = ['pelvis', 'thigh_l', 'thigh_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r', 'ball_l', 'ball_r', 'spine_03', 'head'];
const ang = (a, b, c) => { const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - b[0], c[1] - b[1], c[2] - b[2]]; return Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v))))) * 180 / Math.PI; };
export function measureGait(chars, cls, name) {
  const clip = clipData(chars, cls, name);
  if (!clip || !clip.loop || !(clip.speed > 0) || clip.frames < 6) return null;
  const n = clip.frames, fps = clip.fps || 30, P = []; for (let f = 0; f < n; f++) P.push(posedAt(chars, cls, clip, f, WANT));
  const r2 = (x) => Math.round(x * 100) / 100, feet = {};
  for (const k of ['l', 'r']) {
    const b = 'ball_' + k, low = Math.min(...P.map((p) => p[b][1])), down = P.map((p) => p[b][1] < low + 0.02);
    // the longest run of frames down (round the loop). The pace is read where the ball is flat down (within 3 mm of
    // its lowest: the frames either side straddle the landing and the lift-off), from the first such frame to the last
    let best = { len: 0, at: 0 }; for (let s = 0; s < n; s++) { if (!down[s] || down[(s + n - 1) % n]) continue; let len = 0; while (len < n && down[(s + len) % n]) len++; if (len > best.len) best = { len, at: s }; }
    const flat = []; for (let i = 0; i < best.len; i++) if (P[(best.at + i) % n][b][1] < low + 0.003) flat.push((best.at + i) % n);
    const steps = []; for (let i = 0; i + 1 < flat.length; i++) { const p = P[flat[i]][b], q = P[flat[i + 1]][b]; steps.push(Math.hypot(q[0] - p[0], q[2] - p[2]) * fps / (((flat[i + 1] - flat[i]) % n + n) % n || 1)); }
    const a = P[best.at % n][b], z = P[(best.at + Math.max(0, best.len - 1)) % n][b], hipA = P[best.at % n]['thigh_' + k], hipZ = P[(best.at + Math.max(0, best.len - 1)) % n]['thigh_' + k];
    const fwd = [a[0] - z[0], a[2] - z[2]], fl = Math.hypot(...fwd) || 1;   // (the way of travel: against the foot's way while it's down)
    feet[k] = { frames: best.len, flat: flat.length, at: best.at, speed: steps.length ? steps.reduce((s, v) => s + v, 0) / steps.length : 0, min: steps.length ? Math.min(...steps) : 0, max: steps.length ? Math.max(...steps) : 0,
      travel: Math.hypot(z[0] - a[0], z[2] - a[2]), ahead: ((a[0] - hipA[0]) * fwd[0] + (a[2] - hipA[2]) * fwd[1]) / fl, behind: -((z[0] - hipZ[0]) * fwd[0] + (z[2] - hipZ[2]) * fwd[1]) / fl,
      knee: P.map((p) => 180 - ang(p['thigh_' + k], p['calf_' + k], p['foot_' + k])), trace: P.map((p) => Math.round(p[b][1] * 100)) };
  }
  const both = ['l', 'r'].map((k) => feet[k]), speed = (both[0].speed + both[1].speed) / 2, hips = P.map((p) => p.pelvis[1]);
  const plays = chars.man.classes[cls].speeds?.[name] ?? clip.speed;   // (the class's own pace for the clip, where the build measured one: --write)
  return { clip: name, cls, frames: n, secs: r2(n / fps), plays: r2(plays), feet: r2(speed), exact: speed, flat: Math.min(both[0].flat, both[1].flat), spread: Math.max(...both.map((f) => f.max - f.min)), slide: r2(Math.abs(plays - speed)), uneven: r2(Math.max(...both.map((f) => f.max - f.min))),
    stance: Math.round((both[0].frames + both[1].frames) / (2 * n) * 100), contact: r2((both[0].frames + both[1].frames) / 2 / fps), travel: r2((both[0].travel + both[1].travel) / 2),
    ahead: r2((both[0].ahead + both[1].ahead) / 2), behind: r2((both[0].behind + both[1].behind) / 2), kneeMax: Math.round(Math.max(...both.flatMap((f) => f.knee))), kneeMin: Math.round(Math.min(...both.flatMap((f) => f.knee))),
    kneeAtStrike: Math.round((both[0].knee[both[0].at] + both[1].knee[both[1].at]) / 2), hipsRange: Math.round((Math.max(...hips) - Math.min(...hips)) * 1000) / 10, trace: { l: feet.l.trace, r: feet.r.trace } };
}
// Each class's own pace for each gait (--write, run by the character build): the clips are keyed once, on the first
// class's legs, and every class plays them on its own - shorter legs carry the foot less far at the same angles - so
// the pace at which a clip's feet stay put differs by class (a run keyed for 5 m/s: 5.2 on the rifleman, 4.6 on the
// medic). classes[c].speeds = { clip: m/s }, which the game reads in place of the clip's (characters.js): the medic
// takes quicker steps at the same pace, and nobody's feet slide. Only gaits whose feet are truly planted: flat down
// for three frames or more on each side and moving at one pace through them (within 4%; a sprint's contact is under
// four frames, so two flat frames count where their pace is within a tenth of the clip's) - a clip keyed in joint
// angles has no one pace to give, and keeps the clip's own
export function classSpeeds(chars) {
  const out = {};
  for (const cls of Object.keys(chars.man.classes)) {
    out[cls] = {};
    for (const n of gaitClips(chars)) { if (/crawl|prone/.test(n)) continue; const m = measureGait({ ...chars, man: { ...chars.man, classes: { ...chars.man.classes, [cls]: { ...chars.man.classes[cls], speeds: undefined } } } }, cls, n); if (m && m.exact > 0.2 && ((m.flat >= 3 && m.spread < 0.04 * m.exact) || (m.flat === 2 && Math.abs(m.exact / chars.man.clips[n].speed - 1) < 0.1))) out[cls][n] = Math.round(m.exact * 1000) / 1000; }
  }
  return out;
}
export const gaitClips = (chars) => Object.entries(chars.man.clips).filter(([, c]) => c.loop && c.speed > 0).map(([n]) => n);

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; }, flags = new Set(['--class', '--dir']);
  const chars = loadChars(arg('--dir', join(ROOT, 'public/models'))), cls = arg('--class', Object.keys(chars.man.classes)[0]);
  if (process.argv.includes('--write')) {   // each class's own paces into characters.json (compact, as the build writes it)
    const dir = arg('--dir', join(ROOT, 'public/models')), sp = classSpeeds(chars);
    for (const [c, v] of Object.entries(sp)) chars.man.classes[c].speeds = v;
    writeFileSync(join(dir, 'characters.json'), JSON.stringify(chars.man));
    console.log(`WROTE each class's gait paces: ${Object.entries(sp).map(([c, v]) => `${c} run ${v.run ?? '-'}`).join(', ')}`);
    process.exit(0);
  }
  const named = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && !flags.has(all[i - 1])), rows = (named.length ? named : gaitClips(chars)).map((n) => measureGait(chars, cls, n)).filter(Boolean);
  if (process.argv.includes('--json')) console.log(JSON.stringify(rows, null, 1));
  else {
    console.log(`${cls}: clip, the pace it plays at, its feet's pace on the ground, the slide; stance share and time; the ball's travel while down (ahead of the hip at the strike, behind at lift-off); knees; hips`);
    for (const r of rows) {
      console.log(`${r.clip.padEnd(18)} plays ${String(r.plays).padStart(4)} m/s  feet ${String(r.feet).padStart(5)}  slide ${String(r.slide).padStart(5)}${r.slide > 0.15 ? ' !' : '  '} uneven ${String(r.uneven).padStart(4)}  stance ${String(r.stance).padStart(2)}% ${r.contact} s  travel ${r.travel} m (${r.ahead} ahead, ${r.behind} behind)  knee ${r.kneeMin}-${r.kneeMax} (${r.kneeAtStrike} at the strike)  hips ${r.hipsRange} cm`);
      if (process.argv.includes('--trace')) console.log(`   L ${r.trace.l.join(' ')}\n   R ${r.trace.r.join(' ')}`);
    }
  }
}

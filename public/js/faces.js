// A face of its own for every soldier, from nothing but its id (so every client gives a soldier the same face), drawn
// on the class's one head without a triangle more:
//   - its shape: rest offsets of the face bones (brow height, chin, cheeks, the set of the mouth, heavy or open lids),
//     read by animateFace in characters.js under every expression;
//   - its skin: lighter or darker, ruddier or more sunburnt, more or less grime (SKIN_FS uFaceTone);
//   - camouflage cream on some (SKIN_FS uFacePaint: stripes, blotches, a band across the eyes, finger smears under
//     them), in the team's colours;
//   - its habits: how often it blinks, how restless its eyes are, how often it looks at whoever is near.
// BF.faces.off = true draws every face as before (the class's own, the old skin and eye shading) to compare.
export const faceCfg = { off: false };

const cache = new Map();
function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function hashKey(k) {
  if (typeof k === 'number') return (k * 2654435761) >>> 0;
  let h = 2166136261; const s = String(k);
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
const NEUTRAL = Object.freeze({
  tone: new Float32Array([1, 0, 0, 0]), paint: new Float32Array([0, 0, 0, 0]),
  brow: 0, chin: 0, cheek: 0, mouth: 0, lid: 0, lipUp: 0, blink: 1, restless: 1, social: 0, browTilt: 0, on: 0,
});
// the player's own hands (first person): the new skin shading, the class's own tone
export const PLAIN = Object.freeze({ ...NEUTRAL, on: 1 });
export function faceOf(key) {
  if (faceCfg.off) return NEUTRAL;
  let f = cache.get(key);
  if (f) return f;
  const r = rng(hashKey(key ?? 0) ^ 0x5eed);
  const sym = () => r() * 2 - 1, bell = () => (r() + r() + r()) / 1.5 - 1;   // (-1..1, most near the middle)
  // paint: about two in five wear it; style 1 stripes, 2 blotches, 3 a band across the eyes, 4 smears under the eyes
  const painted = r() < 0.42, style = painted ? 1 + Math.floor(r() * 4) : 0;
  f = {
    // tone: x brightness, y ruddiness (+) / sallow (-), z sun on the face, w grime
    tone: new Float32Array([1 + bell() * 0.09, bell() * 0.6, r() * r(), r() * r() * 0.9]),
    // paint: x style, y how thickly it's on (rubbed off where thin), z the pattern's seed, w the light colour's share
    paint: new Float32Array([style, 0.55 + r() * 0.45, r() * 64, r() < 0.5 ? 0.15 + r() * 0.5 : 0]),
    brow: bell(), browTilt: bell(), chin: bell(), cheek: bell(), mouth: bell(), lid: r() * r(), lipUp: bell(),
    blink: 0.7 + r() * 0.8, restless: 0.6 + r() * 0.9, social: 0.2 + r() * 0.5, on: 1,
  };
  cache.set(key, f);
  return f;
}

// what the soldiers' eyes may settle on: the camera (the player, close up) and the soldiers drawn last frame
export const lookWorld = { eye: null, me: null, heads: new Map(), frame: 0 };
// once a frame, before the soldiers are animated: where the player's eyes are (null: no one to look at - the title's
// flying camera) and which soldier is the player's own
export function lookFrame(eye, me) {
  lookWorld.eye = eye; lookWorld.me = me; lookWorld.frame++;
  if (lookWorld.frame % 600 === 0) for (const [k, h] of lookWorld.heads) if (lookWorld.frame - h.f > 60) lookWorld.heads.delete(k);
}

// What just happened to a soldier, for its face (animateFace in characters.js): fired, hit, startled by a blast,
// talking on the radio. Kept by soldier id, in seconds of page time; main.js reports them as the events play.
const impulses = new Map();
const nowS = () => performance.now() / 1000;
// kind: 'fire' | 'hit' | 'flinch' | 'talk'; k: strength 0..1 (talk: how many seconds)
export function faceEvent(key, kind, k = 1) {
  if (faceCfg.off || key == null) return;
  const s = impulses.get(key) || (impulses.set(key, { fire: -9, hit: -9, hitK: 0, flinch: -9, flinchK: 0, talkFrom: -9, talkTo: -9 }), impulses.get(key));
  const t = nowS();
  if (kind === 'fire') s.fire = t;
  else if (kind === 'hit') { s.hitK = t - s.hit < 0.5 ? Math.min(1, s.hitK + k * 0.5) : k; s.hit = t; }
  else if (kind === 'flinch') { if (t - s.flinch > 0.35 || k > s.flinchK) { s.flinch = t; s.flinchK = k; } }
  else if (kind === 'talk') { s.talkFrom = t; s.talkTo = t + k; }
}
// 0..1 envelopes now: { fire, wince, startle, talk, talkT } (null: nothing lately)
const ENV = { fire: 0, wince: 0, startle: 0, talk: 0, talkT: 0 };
export function faceImpulse(key) {
  const s = impulses.get(key);
  if (!s) return null;
  const t = nowS(), E = ENV;
  const dh = t - s.hit, df = t - s.flinch, dfi = t - s.fire;
  E.wince = dh < 0 ? 0 : (dh < 0.05 ? dh / 0.05 : Math.exp(-(dh - 0.05) * 2.6)) * s.hitK;
  E.startle = df < 0 ? 0 : (df < 0.03 ? df / 0.03 : Math.exp(-(df - 0.03) * 4.5)) * s.flinchK;
  E.fire = dfi < 0 ? 0 : Math.exp(-dfi * 5);
  E.talk = t < s.talkTo ? Math.min(1, (t - s.talkFrom) / 0.08, (s.talkTo - t) / 0.12) : 0;
  E.talkT = t - s.talkFrom;
  if (E.wince < 0.01 && E.startle < 0.01 && E.fire < 0.01 && !E.talk && t - Math.max(s.hit, s.flinch, s.fire, s.talkTo) > 5) { impulses.delete(key); return null; }
  return E;
}

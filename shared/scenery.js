// What the pieces of scenery past the map's edge share (each has a file of its own: artillery.js, village.js, castle.js ...). They
// stand where the map and its seed put them and move by the server's clock, so every client works out the same with nothing sent:
// change nothing here that changes an answer.

// the mean height of the skirt's outer edge: what the land eases to beyond it (skirt.js farGround / drawnGround)
export function edgeMean(map) {
  const E = map.half + map.skirt.width;
  let sum = 0, n = 0;
  for (let u = -E; u < E; u += 10) { sum += map.heightAt(u, -E); sum += map.heightAt(E, u); sum += map.heightAt(-u, E); sum += map.heightAt(-E, -u); n += 4; }
  return sum / n;
}
// a small seeded stream of numbers in 0..1 (the map's seed and a salt of the piece's own)
export function stream(seed, salt) {
  let a = (Math.floor(seed * 2654435761) ^ (salt * 40503)) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// a number in 0..1 for these: the same every time asked. Draws for neighbouring numbers go somewhat together (hashInt's don't)
export function hash(a, b, c, d = 0) { const v = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719 + d * 4.581) * 43758.5453; return v - Math.floor(v); }
// the same from whole numbers, for where neighbouring draws must have nothing to do with each other: the sine's had one side lose every
// bout of the tank clash
export function hashInt(a, b, c) {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35) ^ Math.imul((c | 0) + 0x27d4eb2f, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// (a, b) => whether b is in sight from a (points [x, y, z]) over the ground: ground(x, z) its height, no more than `over` m of it in the way
export const sightOver = (ground, over = 0) => (a, b) => {
  const n = Math.ceil(Math.hypot(b[0] - a[0], b[2] - a[2]) / 8);
  for (let i = 1; i < n; i++) { const t = i / n; if (ground(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > a[1] + (b[1] - a[1]) * t + over) return false; }
  return true;
};

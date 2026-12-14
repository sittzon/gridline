// The night war behind the lines (NIGHT): each side's searchlights and anti-aircraft guns past the skirt behind its own
// HQ - at night the lights sweep the sky (and swing onto the enemy's fighters when they come over), the guns sending
// bursts of tracer arcing up into the dark. Scenery only: where the posts stand comes from the map (nightPosts), where
// each light points from the server's clock (lightAim), so every client sees the same sweeps; the tracer is the client's
// own (main.js drawNightWar).

import { drawnGround } from './skirt.js';

// out: how far past the skirt's edge the posts stand; lights / guns: each side's, along z from its HQ's (m); len: a
// beam's reach (m); sweep: how far either side of straight at the enemy a light swings (radians) and how long a swing
// takes (s), each side's swings that times as long (sideK); elev: its elevation's range (radians); burst: a gun's rounds a burst, `rate` apart (s), `every` s between
// bursts (from the seed, per gun); speed (m/s): a tracer round's
export const NIGHT = { out: 45, lights: [-130, -15, 110], guns: [-70, 60], len: 700, sweep: 0.9, swing: [38, 61, 47], sideK: [1, 1.17], elev: [0.45, 1.3],
  burst: 9, rate: 0.09, every: [5, 11], speed: 260, colors: [[12, 5, 1.4], [3, 11, 3.5]] };

// -> null (no HQs), or [team 0's posts, team 1's], each { team, side, lights: [{ x, y, z }], guns: [{ x, y, z }] }
export function nightPosts(map) {
  if (!map.hqs || map.hqs.length < 2 || !map.skirt) return null;
  const N = NIGHT, E = map.half + map.skirt.width;
  let mean = 0, n0 = 0;
  for (let u = -E; u < E; u += 10) for (const [x, z] of [[u, -E], [E, u], [-u, E], [-E, -u]]) { mean += map.heightAt(x, z); n0++; }
  mean /= n0;
  const at = (side, hz, dz) => { const x = side * (E + N.out), z = hz + dz; return { x, y: Math.max(0, drawnGround(map, x, z, mean)), z }; };
  return [0, 1].map((team) => {
    const hq = map.hqs[team], side = Math.sign(hq.x) || (team ? 1 : -1);
    return { team, side, lights: N.lights.map((dz) => at(side, hq.z, dz)), guns: N.guns.map((dz) => at(side, hq.z, dz)) };
  });
}

// light i of a side whose enemy lies toward -side, t s into the server's clock -> [dx, dy, dz] (the beam's way, a unit
// vector): swinging slowly to and fro across the sky over the enemy's side, rising and falling
// Each side's lights keep their own time (`sideK`: their swings a little slower or quicker, their phases apart): the same
// for both, the two sides' lights had swung as mirror images of each other across the map, in step
export function lightAim(side, i, t, out = [0, 0, 0]) {
  const N = NIGHT, k = side > 0 ? 1 : 0, sw = N.swing[i % N.swing.length] * N.sideK[k], ph = k * (1.9 + i * 0.8);
  const yaw = Math.sin(t * Math.PI * 2 / sw + i * 2.1 + ph) * N.sweep, el = N.elev[0] + (N.elev[1] - N.elev[0]) * (0.5 + 0.5 * Math.sin(t * Math.PI * 2 / (sw * 1.7) + i * 1.3 + ph * 1.6));
  const c = Math.cos(el);
  out[0] = -side * Math.cos(yaw) * c; out[1] = Math.sin(el); out[2] = Math.sin(yaw) * c;
  return out;
}

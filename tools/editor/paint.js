// Trees, bushes and props put down one at a time or scattered with a brush, and the eraser. What's put down is the
// generator's own: a tree is a trunk collider as the generator makes one, a prop is a copy of one the generator placed
// (its collider, its scale), so the game sees nothing it hasn't seen. Scattering is seeded by the stroke, so the same
// stroke always gives the same trees.
import { generateMap, KIND } from '../../shared/map.js';
import { mulberry32 } from '../../fieldkit/core/math.js';
import { levelDefinition } from '../../shared/levels.js';

const TREES = ['Pine', 'Broadleaf', 'Birch', null, 'Palm', 'Acacia'];
// The signature props (build_signature in tools/blender/build_models.py): the generator never places them, so each
// has its collider here (min / max from the prop's foot, as it stands unturned; one box a prop - the ruined arch's is
// its whole pier, the water tower's its tank, the bench's its seat). None is destructible.
const SIGNATURE = {
  lighthouse: [[-2.05, -0.5, -2.05], [2.05, 18, 2.05], 'stone'], windmill: [[-2.7, -0.5, -2.7], [2.7, 10.2, 2.7], 'stone'],
  chapel: [[-3.2, -0.5, -5], [3.2, 6.5, 5], 'stone'], water_tower: [[-2.65, 9, -2.65], [2.65, 13.8, 2.65], 'metal'],
  ruined_arch: [[-3.3, -0.5, -0.8], [-1.9, 6.9, 0.8], 'stone'], summit_cross: [[-1.1, -0.3, -1.1], [1.1, 1.1, 1.1], 'stone'],
  market_stall: [[-1.2, 0, -0.55], [1.2, 0.92, 0.55], 'wood'], hay_cart: [[-0.8, 0, -1.4], [0.8, 2.3, 1.4], 'wood'],
  beach_hut: [[-1.4, -0.5, -1.9], [1.4, 3.4, 1.3], 'wood'], rowboat: [[-0.85, -0.3, -2], [0.85, 0.7, 2], 'wood'],
  shrine: [[-0.12, 0, -0.12], [0.12, 2, 0.12], 'wood'], milestone: [[-0.22, -0.3, -0.12], [0.22, 0.9, 0.12], 'stone'],
  bench: [[-0.9, 0, -0.25], [0.9, 0.5, 0.25], 'wood'], lobster_pots: [[-0.8, 0, -0.35], [1.1, 0.85, 0.4], 'wood'],
  clay_jars: [[-0.75, 0, -0.85], [0.85, 1, 0.6], 'brick'], firewood: [[-1.1, 0, -0.5], [1.1, 1.55, 0.5], 'wood'],
  trough: [[-0.95, -0.3, -0.4], [0.95, 0.8, 0.4], 'stone'],
};
const PROPS = ['rock_a', 'rock_b', 'rock_c', 'log', 'stump', 'fern', 'barrel', 'hay', 'hedgehog', 'car_wreck', 'container', 'well', ...Object.keys(SIGNATURE)];
const NAMES = { rock_a: 'Rock', rock_b: 'Boulder', rock_c: 'Rocks', car_wreck: 'Car wreck', hay: 'Hay bale', ruined_arch: 'Ruined arch', summit_cross: 'Summit cross',
  rowboat: 'Rowing boat', shrine: 'Wayside shrine', clay_jars: 'Clay jars', firewood: 'Firewood stack', trough: 'Stone trough' };
// what can be painted: tree:<type>, bush, or a prop
export const PAINTS = [...TREES.map((n, t) => n && { key: `tree:${t}`, name: n }).filter(Boolean), { key: 'bush', name: 'Bush' },
  ...PROPS.map((t) => ({ key: t, name: NAMES[t] ?? t[0].toUpperCase() + t.slice(1).replace(/_/g, ' ') }))];
const KEYS = new Set(PAINTS.map((p) => p.key));

// a prop as the generator places one: its fields, and its collider relative to it
let library = null;
function propTemplate(t) {
  const sig = SIGNATURE[t];
  if (sig) return { fields: { yaw: 0, s: 1 }, box: { min: sig[0], max: sig[1], kind: KIND.PROP, hp: 0, destructible: false, prop: t, surface: sig[2], link: true } };
  if (!library) {
    library = new Map();
    for (const level of ['1337', '42@desert', '18', '42', '99', '20']) {
      const D = generateMap(levelDefinition(level));
      for (const p of D.props) {
        if (library.has(p.t) || !PROPS.includes(p.t) || p.support >= 0) continue;
        const b = p.boxId >= 0 ? D.boxes[p.boxId] : null;
        if (b && b.building >= 0) continue;
        const { x, y, z, boxId, support, postId, ...fields } = p;
        library.set(p.t, { fields, box: b && { min: b.min.map((v, k) => v - [x, y, z][k]), max: b.max.map((v, k) => v - [x, y, z][k]), kind: b.kind, hp: b.hp, destructible: b.destructible, prop: b.prop, color: b.color, surface: b.surface, link: b.propObj === p } });
      }
    }
  }
  return library.get(t);
}

export const paintable = (key) => KEYS.has(key);

// D: the map, at the end of compile (lists filtered). paint: [{ kind: put | scatter | erase, ... }] in order.
// ctx: { bury, roadDist, addBox(min, max, fields) }
const GIVES_WAY = (what) => what.startsWith('tree:') || ['bush', 'fern', 'log', 'stump', 'rock_a', 'rock_b', 'rock_c'].includes(what);
export function applyPaint(D, paint, { bury, roadDist, ground, standing }) {
  if (!paint.length) return;
  // what stands, on a 4 m grid, to keep new things off it
  const cells = new Map(), key = (x, z) => `${Math.floor(x / 4)},${Math.floor(z / 4)}`;
  const mark = (b) => { for (let x = Math.floor(b.min[0] / 4); x <= Math.floor(b.max[0] / 4); x++) for (let z = Math.floor(b.min[2] / 4); z <= Math.floor(b.max[2] / 4); z++) { const k = `${x},${z}`; (cells.get(k) || cells.set(k, []).get(k)).push(b); } };
  for (const b of standing()) mark(b);
  // (what's built or moved there, not other foliage or stones)
  const soft = new Set([...D.trees.map((t) => t.boxId), ...D.props.filter((p) => p.support < 0 && GIVES_WAY(p.t)).map((p) => p.boxId)]);
  const clearOfBuilt = (x, z, r) => !(cells.get(key(x, z)) ?? []).some((b) => b.kind !== KIND.TRUNK && !soft.has(b.id) && x > b.min[0] - r && x < b.max[0] + r && z > b.min[2] - r && z < b.max[2] + r);
  const clear = (x, z, r) => !(cells.get(key(x, z)) ?? []).some((b) => x > b.min[0] - r && x < b.max[0] + r && z > b.min[2] - r && z < b.max[2] + r);
  const addBox = (min, max, fields) => { const b = { id: D.boxes.length, min, max, hp: 0, maxHp: 0, destructible: false, building: -1, color: null, ...fields }; D.boxes.push(b); mark(b); return b; };

  function put(what, x, z, rnd, yawTurn = 0) {
    const y = ground(x, z);
    if (what.startsWith('tree:')) {
      const type = Number(what.slice(5)), like = D.trees.filter((t) => t.type === type);
      const h = like.length ? like[Math.floor(rnd() * like.length)].h * (0.85 + rnd() * 0.3) : 9 + rnd() * 4;
      const r = like.length ? like[Math.floor(rnd() * like.length)].r : 3.2 + rnd();
      const tr = { x, y, z, h, r, type, seed: rnd() };
      tr.boxId = addBox([x - 0.25, y - 0.5, z - 0.25], [x + 0.25, y + h * 0.75, z + 0.25], { kind: KIND.TRUNK }).id;
      D.trees.push(tr);
      return;
    }
    if (what === 'bush') { D.bushes.push({ x, y, z, h: 0.7 + rnd() * 1.1, r: 0.8 + rnd() * 1.0, type: 3, seed: rnd() }); return; }
    const tpl = propTemplate(what);
    if (!tpl) return;
    const p = { t: what, x, y, z, ...tpl.fields, boxId: -1, support: -1 };
    const turns = yawTurn % 4;
    if (p.yaw !== undefined) p.yaw += turns * Math.PI / 2;
    if (tpl.box) {
      const spin = (a, b) => (turns === 1 ? [b, -a] : turns === 2 ? [-a, -b] : turns === 3 ? [-b, a] : [a, b]);
      const [ax, az] = spin(tpl.box.min[0], tpl.box.min[2]), [bx, bz] = spin(tpl.box.max[0], tpl.box.max[2]);
      const { link, min, max, ...fields } = tpl.box;
      const b = addBox([x + Math.min(ax, bx), y + min[1], z + Math.min(az, bz)], [x + Math.max(ax, bx), y + max[1], z + Math.max(az, bz)], { ...fields, maxHp: fields.hp });
      for (const k of Object.keys(b)) if (b[k] === undefined) delete b[k];
      if (b.surface === undefined) delete b.surface;
      p.boxId = b.id;
      if (GIVES_WAY(what)) soft.add(b.id);
    }
    D.props.push(p);
  }
  const fits = (what, x, z) => {
    if (Math.abs(x) > D.playBound - 2 || Math.abs(z) > D.playBound - 2 || ground(x, z) < 0.4 || roadDist(x, z) < 3) return false;
    const r = what.startsWith('tree:') ? 1.2 : what === 'bush' || what === 'fern' ? 0.3 : 0.8;
    if (!clear(x, z, r)) return false;
    if (what.startsWith('tree:') && D.trees.some((t) => (t.x - x) ** 2 + (t.z - z) ** 2 < 9)) return false;
    return true;
  };

  for (const s of paint) {
    if (s.kind === 'put') {   // (foliage and stones put down where something has since been moved give way to it)
      if (Math.abs(s.x) > D.playBound - 2 || Math.abs(s.z) > D.playBound - 2) continue;   // (on the map, where its collider stays inside the map's limits)
      if (GIVES_WAY(s.what) && !clearOfBuilt(s.x, s.z, s.what.startsWith('tree:') ? 0.4 : 0.2)) continue;
      put(s.what, s.x, s.z, mulberry32(s.seed), s.turns ?? 0); continue;
    }
    if (s.kind === 'erase') {
      const near = (e) => s.pts.some(([x, z]) => (e.x - x) ** 2 + (e.z - z) ** 2 < s.r * s.r);
      if (s.what === 'all' || s.what.startsWith('tree:')) D.trees = D.trees.filter((t) => { if (!near(t) || (s.what !== 'all' && s.what !== `tree:${t.type}`)) return true; bury.add(t.boxId); return false; });
      if (s.what === 'all' || s.what === 'bush') D.bushes = D.bushes.filter((b) => !near(b));
      if (s.what === 'all' || PROPS.includes(s.what)) D.props = D.props.filter((p) => { if (p.support >= 0 || !PROPS.includes(p.t) || (s.what !== 'all' && p.t !== s.what) || !near(p)) return true; if (p.boxId >= 0) bury.add(p.boxId); return false; });
      continue;
    }
    // scatter: about `density` a hundred square metres over the stroke, seeded by the stroke
    const rnd = mulberry32(s.seed), want = Math.round(Math.PI * s.r * s.r * s.density / 100 * Math.max(1, s.pts.length / 3));
    for (let n = 0, tries = 0; n < want && tries < want * 12; tries++) {
      const [cx, cz] = s.pts[Math.floor(rnd() * s.pts.length)], a = rnd() * 6.283, d = Math.sqrt(rnd()) * s.r, x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!fits(s.what, x, z)) continue;
      put(s.what, x, z, rnd, Math.floor(rnd() * 4));
      n++;
    }
  }
}

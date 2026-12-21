// Drawn silhouettes for the interface (docs/polish-plan.md 4c): weapons by kill weapon (KW), classes, vehicles (VT),
// gadgets and the wait states - as inline SVG in the current colour, so they take the text colour they stand in (a team's
// in the kill feed, the accent on a pick). Built from a few primitives each, never a font's glyphs: the same on every
// device. Guns face right (killer -> victim in the feed), vehicles too.
//   icon(kind, id, { cls, title, h })  an <svg> string: kind 'kw' | 'class' | 'veh' | 'gadget' | 'ui'; h its height in px
//                                      (its width follows the icon's own shape); title for a tooltip and screen readers
// Shapes: ['r', x, y, w, h] a rect, ['p', 'x,y x,y ...'] a polygon, ['c', cx, cy, r] a circle, ['o', cx, cy, r, w] a ring,
// ['l', 'x,y x,y ...', w] a stroked line, ['e', d] an SVG path (evenodd).

// ---- guns: one template, its parts sized per weapon (64 x 20, the bore at y 7) ----
function gun({ stock = 'rifle', body = [18, 26], barrel = 18, mag = null, grip = 34, scope = null, fore = null, bipod = false, pump = false, muzzle = null, drum = false }) {
  const [bx, bw] = body, end = bx + bw, out = [];
  // stock
  if (stock === 'rifle') out.push(['p', `2,6 ${bx},5 ${bx},11 8,12 2,15`]);
  else if (stock === 'fold') out.push(['p', `6,6 ${bx},6 ${bx},8 9,8 9,12 6,12`]);
  else if (stock === 'wood') out.push(['p', `1,7 ${bx},5 ${bx},10 10,11 1,15`]);
  else if (stock === 'skel') out.push(['p', `3,5 ${bx},5 ${bx},7 7,7 7,11 ${bx - 2},10 ${bx - 2},12 3,13`]);
  // receiver
  out.push(['r', bx, 4, bw, 6]);
  // barrel and handguard
  if (fore) out.push(['r', end, 4.5, fore, 4.5]);
  out.push(['r', end + (fore || 0), 6, barrel, 2]);
  if (muzzle) out.push(['r', end + (fore || 0) + barrel, 5.2, muzzle, 3.6]);
  // grip
  out.push(['p', `${grip},10 ${grip + 3.5},10 ${grip + 1.5},16 ${grip - 2},15.5`]);
  // magazine
  if (drum) out.push(['c', bx + bw * 0.55, 13, 4.2]);
  else if (mag) { const [mx, mw, mh, lean = 3] = mag; out.push(['p', `${mx},10 ${mx + mw},10 ${mx + mw + lean},${10 + mh} ${mx + lean - 0.5},${10 + mh - 0.6}`]); }
  if (scope) { const [sx, sw] = scope; out.push(['r', sx, 0.5, sw, 2.6], ['r', sx + 2, 2.6, 2, 1.6], ['r', sx + sw - 4, 2.6, 2, 1.6]); }
  if (pump) out.push(['r', end + 2, 8.2, 9, 3]);
  if (bipod) out.push(['l', `${end + (fore || 0) + barrel - 4},8 ${end + (fore || 0) + barrel - 7},16`, 1.4], ['l', `${end + (fore || 0) + barrel - 4},8 ${end + (fore || 0) + barrel - 1},16`, 1.4]);
  return { w: 64, h: 20, s: out };
}
const W = (w, h, s) => ({ w, h, s });

const KW_ICON = [
  /* 0 AR-7   */ gun({ body: [16, 22], fore: 9, barrel: 12, muzzle: 3, mag: [28, 5.5, 9], grip: 20, scope: [22, 9] }),
  /* 1 RL-2   */ W(64, 20, [['r', 4, 5, 50, 6], ['p', '54,3 63,5 63,11 54,13'], ['p', '0,4 4,5 4,11 0,12'], ['r', 22, 11, 3, 6], ['r', 32, 11, 3, 5], ['r', 26, 1.5, 6, 3.5]]),
  /* 2 GREN   */ W(20, 20, [['e', 'M10 5a6 7 0 1 0 0.01 0Z'], ['r', 7.5, 1.5, 5, 3.5], ['l', '12,3 17,1 18,6', 1.4]]),
  /* 3 ✝      */ W(20, 20, [['e', 'M10 1C5 1 2 4.5 2 9c0 2.7 1.2 4.4 3 5.4V18h10v-3.6c1.8-1 3-2.7 3-5.4 0-4.5-3-8-8-8ZM6.5 8a2 2 0 1 0 0.01 0ZM13.5 8a2 2 0 1 0 0.01 0ZM8.5 15h1v2.5h-1ZM10.5 15h1v2.5h-1Z']]),
  /* 4 CANNON */ W(40, 20, [['p', '1,12 6,8 30,8 34,12 31,16 4,16'], ['p', '9,8 12,4 22,4 24,8'], ['r', 22, 5, 17, 2]]),
  /* 5 ROAD   */ W(20, 20, [['o', 10, 10, 7.2, 3.6], ['c', 10, 10, 1.8], ['l', '10,3 10,7', 1.2], ['l', '10,13 10,17', 1.2], ['l', '3,10 7,10', 1.2], ['l', '13,10 17,10', 1.2]]),
  /* 6 MG     */ W(64, 20, [['r', 4, 4, 22, 6], ['r', 26, 4.5, 14, 4.5], ['r', 40, 6, 18, 2], ['r', 58, 5.2, 4, 3.6], ['r', 12, 1, 8, 3], ['p', '9,10 13,10 11.5,16 8,15.5'], ['r', 16, 10, 7, 4]]),
  /* 7 ROCKET */ W(40, 20, [['p', '6,7 30,7 38,10 30,13 6,13'], ['p', '2,5 8,7 8,13 2,15'], ['p', '1,8.5 4,8.5 4,11.5 1,11.5']]),
  /* 8 WRECK  */ W(20, 20, [['p', '10,1 12,7 18,4 14,9 19,13 12,12 10,19 8,12 1,13 6,9 2,4 8,7']]),
  /* 9 KNIFE  */ W(40, 20, [['p', '16,7 36,8 39,10 16,12'], ['r', 13, 5, 3, 9], ['p', '1,8 13,7.5 13,11.5 1,11']]),
  /* 10 MAST  */ W(20, 20, [['l', '6,19 10,1 14,19', 1.6], ['l', '7.5,13 12.5,13', 1.2], ['l', '8.6,8 11.4,8', 1.2], ['l', '7.5,13 11.4,8', 1], ['c', 10, 1.8, 1.6]]),
  /* 11 FIRE  */ W(20, 20, [['e', 'M10 1c1 4 6 6 6 11a6 6 0 0 1-12 0c0-3 2-4 2-7 1.5 1 2 2.5 2 4 1.5-2 2-5 2-8Z']]),
  /* 12 DESRT */ W(20, 20, [['l', '3,3 17,3 17,17 3,17 3,3', 1.4], ['p', '9,6 15,10 9,14 9,11.5 4,11.5 4,8.5 9,8.5']]),
  /* 13 C-5   */ gun({ stock: 'fold', body: [12, 20], fore: 7, barrel: 9, muzzle: 2.5, mag: [23, 5.5, 9], grip: 15 }),
  /* 14 KM-9  */ gun({ body: [16, 24], fore: 6, barrel: 15, muzzle: 3, drum: true, grip: 22, bipod: true }),
  /* 15 SR-3  */ gun({ stock: 'skel', body: [18, 20], fore: 10, barrel: 14, muzzle: 2, mag: [29, 5, 6], grip: 21, scope: [19, 14] }),
  /* 16 PX-9  */ gun({ stock: 'fold', body: [12, 18], fore: 0, barrel: 8, muzzle: 5, mag: [24, 4, 10, 0.5], grip: 15 }),
  /* 17 M-12  */ gun({ stock: 'wood', body: [16, 16], fore: 0, barrel: 28, grip: 20, pump: true }),
  /* 18 P-9   */ W(32, 20, [['r', 4, 4, 22, 5], ['r', 26, 5.5, 3, 2], ['p', '6,9 13,9 12,18 4,17'], ['l', '13,9 16,12 13,12', 1.2]]),
  /* 19 MINE  */ W(24, 20, [['p', '2,14 4,9 20,9 22,14'], ['r', 1, 14, 22, 3], ['r', 9, 6, 6, 3]]),
  /* 20 30MM  */ W(40, 20, [['r', 2, 6, 18, 8], ['p', '20,6 26,7 26,13 20,14'], ['r', 26, 8.5, 13, 2], ['r', 36, 7.8, 3, 3.4]]),
  /* 21 FLAK  */ W(40, 20, [['p', '2,17 8,11 16,11 22,17'], ['r', 9, 7, 8, 5], ['l', '15,8 37,1', 2], ['l', '15,10 37,4', 2]]),
  /* 22 TOW   */ W(40, 20, [['r', 8, 5, 26, 5], ['p', '34,4 39,5.5 39,9.5 34,11'], ['r', 10, 2, 6, 3], ['l', '18,10 12,18', 1.4], ['l', '18,10 24,18', 1.4], ['l', '18,10 18,18', 1.4]]),
  /* 23 HMG   */ W(64, 20, [['r', 4, 3, 22, 6], ['r', 26, 3.5, 16, 4.5], ['r', 42, 5, 15, 2], ['r', 57, 4, 5, 4], ['r', 1, 4, 3, 4], ['r', 13, 9, 6, 2], ['l', '16,11 9,19', 1.6], ['l', '16,11 23,19', 1.6], ['l', '16,11 16,19', 1.6]]),
  /* 24 BOMB  */ W(40, 20, [['p', '10,6 28,6 36,10 28,14 10,14'], ['p', '2,4 10,7 10,13 2,16'], ['r', 16, 6, 2, 8]]),
  /* 25 88MM  */ W(40, 20, [['p', '2,17 6,12 20,12 24,17'], ['p', '7,12 8,7 18,7 19,12'], ['l', '16,9 38,2', 2.6]]),
  /* 26 DROP  */ W(40, 20, [['l', '14,1 20,4 26,1', 1.2], ['p', '9,5 31,5 32,10 8,10'], ['r', 11, 10, 4, 2.5], ['r', 25, 10, 4, 2.5], ['p', '16,13 24,13 20,19']]),   // (a vehicle on its cable, coming down)
  /* 27 BARREL */ W(40, 20, [['r', 9, 5, 12, 14], ['r', 8, 9, 14, 1.4], ['r', 8, 14, 14, 1.4], ['e', 'M29 19c-4 0-6-3-5-6 .6-2 2.600-3 2.400-7 3.600 2 3 5 4.200 6 1-.6 1-2 .8-3 2.600 2 3.600 4 3.200 6-.4 2.400-2.600 4-5.600 4Z']]),   // (a drum and its fire)
];

// ---- classes (24 x 24): the rifleman's cartridges, the medic's cross, the engineer's wrench ----
const CLASS_ICON = [
  W(24, 24, [['p', '5,9 7,4 9,9'], ['r', 5, 9, 4, 11], ['p', '10.5,9 12.5,4 14.5,9'], ['r', 10.5, 9, 4, 11], ['p', '16,9 18,4 20,9'], ['r', 16, 9, 4, 11]]),
  W(24, 24, [['e', 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z']]),
  W(24, 24, [['e', 'M16.5 2a5.5 5.5 0 0 0-5.2 7.3L2.6 18a2 2 0 0 0 2.8 2.8l8.7-8.7A5.5 5.5 0 0 0 21.6 7l-3.3 3.3-2.6-.6-.6-2.6L18.4 3.8A5.5 5.5 0 0 0 16.5 2Z']]),
];

// ---- vehicles (36 x 20, side on, facing right) ----
const VEH_ICON = [
  /* 0 tank      */ W(36, 20, [['p', '1,11 5,8 28,8 32,11 29,16 4,16'], ['p', '8,8 11,4 20,4 22,8'], ['r', 20, 5, 15, 1.8]]),
  /* 1 jeep      */ W(36, 20, [['p', '2,13 3,9 11,9 14,5 22,5 24,9 33,10 34,13'], ['c', 9, 14, 3.4], ['c', 27, 14, 3.4]]),
  /* 2 heli      */ W(36, 20, [['p', '6,8 18,7 24,9 24,13 14,14 6,12'], ['p', '18,9 34,10 34,12 22,12'], ['r', 1, 4, 30, 1.4], ['r', 14, 4, 2, 4], ['r', 32, 7, 1.5, 6], ['l', '9,14 8,17 20,17', 1.2]]),
  /* 3 cable car */ W(36, 20, [['l', '0,2 36,4', 1.2], ['r', 17, 3, 2, 5], ['e', 'M9 8h18l-2 11H11ZM12 10h4v4h-4ZM20 10h4v4h-4Z']]),
  /* 4 boat      */ W(36, 20, [['p', '1,11 33,11 36,8 30,16 5,16'], ['p', '12,11 14,6 22,6 24,11'], ['r', 28, 6, 1.4, 5]]),
  /* 5 IFV       */ W(36, 20, [['p', '1,12 4,7 30,7 34,10 31,16 4,16'], ['p', '12,7 14,4 21,4 22,7'], ['r', 21, 5, 11, 1.4]]),
  /* 6 AA        */ W(36, 20, [['p', '1,12 5,9 28,9 32,12 29,16 4,16'], ['p', '9,9 11,5 20,5 22,9'], ['l', '19,6 34,0.5', 1.6], ['l', '19,8 34,3', 1.6]]),
  /* 7 transport */ W(36, 20, [['p', '4,8 22,7 27,9 27,14 6,14 3,11'], ['p', '22,9 35,10 35,12 26,12'], ['r', 0, 4, 34, 1.4], ['r', 12, 4, 2, 3], ['r', 8, 9, 3, 2.5], ['r', 13, 9, 3, 2.5], ['l', '6,14 6,17 24,17', 1.2]]),
  /* 8 HMG nest  */ W(36, 20, [['e', 'M3 18a7 4 0 0 1 14 0ZM19 18a7 4 0 0 1 14 0Z'], ['r', 12, 6, 10, 4], ['r', 22, 7, 13, 1.6], ['l', '16,10 13,15', 1.4], ['l', '16,10 19,15', 1.4]]),
  /* 9 TOW       */ KW_ICON[22],
  /* 10 loco     */ W(36, 20, [['p', '2,15 2,7 8,4 26,4 26,15'], ['r', 26, 8, 8, 7], ['r', 4, 7, 4, 3], ['c', 8, 16, 2.4], ['c', 16, 16, 2.4], ['c', 24, 16, 2.4], ['c', 31, 16, 2.4]]),
  /* 11 wagon    */ W(36, 20, [['r', 2, 7, 32, 8], ['r', 12, 4, 10, 3], ['r', 20, 4.5, 12, 1.4], ['c', 7, 16, 2.4], ['c', 13, 16, 2.4], ['c', 23, 16, 2.4], ['c', 29, 16, 2.4]]),
  /* 12 bomber   */ W(36, 20, [['p', '2,9 28,8 35,10 28,12 2,11'], ['p', '12,9 20,9 14,2 11,2'], ['p', '12,11 20,11 14,18 11,18'], ['p', '2,9 6,9 3,4 1,4'], ['c', 16, 5, 1.6], ['c', 16, 15, 1.6]]),
  /* 13 flak pit */ W(36, 20, [['e', 'M2 18a16 5 0 0 1 32 0Z'], ['r', 13, 8, 8, 5], ['l', '18,9 33,1', 1.8], ['l', '18,11 33,4', 1.8]]),
  /* 14 heavy flak */ KW_ICON[25],
];

// ---- gadgets (24 x 24) ----
const GADGET_ICON = {
  SMOKE: W(24, 24, [['c', 8, 14, 5], ['c', 14, 10, 6], ['c', 17, 16, 4.5], ['r', 5, 15, 15, 5]]),
  KIT: W(24, 24, [['e', 'M4 7h16v13H4ZM9 4h6v3h-1.6V5.6h-2.8V7H9ZM10.5 10v2.5H8v3h2.5V18h3v-2.5H16v-3h-2.5V10Z']]),
  MINE: KW_ICON[19],
  BEACON: W(24, 24, [['p', '12,3 16,21 8,21'], ['o', 12, 5, 4, 1.4], ['o', 12, 5, 8, 1.2]]),
  GRENADE: KW_ICON[2],
  HEAD: W(20, 20, [['o', 10, 10, 6.5, 1.8], ['c', 10, 10, 2], ['r', 9.2, 0, 1.6, 5], ['r', 9.2, 15, 1.6, 5], ['r', 0, 9.2, 5, 1.6], ['r', 15, 9.2, 5, 1.6]]),
};

// ---- the wait states and a few marks (24 x 24) ----
const UI_ICON = {
  link: W(24, 24, [['r', 3, 15, 4, 6], ['r', 10, 10, 4, 11], ['r', 17, 4, 4, 17]]),
  lost: W(24, 24, [['r', 3, 15, 4, 6], ['r', 10, 10, 4, 11], ['r', 17, 4, 4, 17], ['l', '2,4 22,20', 2.4]]),
  map: W(24, 24, [['e', 'M2 5l6-2 8 3 6-2v15l-6 2-8-3-6 2ZM8 5.3v12.4l8 3V8.3Z']]),
  update: W(24, 24, [['e', 'M12 3a9 9 0 0 1 8.5 6H23l-4 5-4-5h2.3A6 6 0 0 0 6.4 9.8L3.9 8.4A9 9 0 0 1 12 3ZM12 21a9 9 0 0 1-8.5-6H1l4-5 4 5H6.7a6 6 0 0 0 10.9 1.2l2.5 1.4A9 9 0 0 1 12 21Z']]),
  full: W(24, 24, [['c', 7, 7, 3], ['c', 17, 7, 3], ['e', 'M1 19a6 6 0 0 1 12 0ZM11 19a6 6 0 0 1 12 0Z'], ['c', 12, 9, 3.4], ['e', 'M5 22a7 7 0 0 1 14 0Z']]),
  stop: W(24, 24, [['e', 'M8 2h8l6 6v8l-6 6H8l-6-6V8ZM11 6v8h2V6ZM11 16v2h2v-2Z']]),
  server: W(24, 24, [['e', 'M3 3h18v7H3ZM3 14h18v7H3ZM6 5.5v2h2v-2ZM6 16.5v2h2v-2Z']]),
  up: W(24, 24, [['p', '12,2 20,10 15,10 15,20 9,20 9,10 4,10']]),
};

const SETS = { kw: KW_ICON, class: CLASS_ICON, veh: VEH_ICON, gadget: GADGET_ICON, ui: UI_ICON };
const cache = new Map();
const f1 = (v) => (Math.round(v * 10) / 10).toString();

function body(def) {
  let s = '';
  for (const x of def.s) {
    if (x[0] === 'r') s += `<rect x="${f1(x[1])}" y="${f1(x[2])}" width="${f1(x[3])}" height="${f1(x[4])}"/>`;
    else if (x[0] === 'p') s += `<polygon points="${x[1]}"/>`;
    else if (x[0] === 'c') s += `<circle cx="${f1(x[1])}" cy="${f1(x[2])}" r="${f1(x[3])}"/>`;
    else if (x[0] === 'o') s += `<circle cx="${f1(x[1])}" cy="${f1(x[2])}" r="${f1(x[3])}" fill="none" stroke="currentColor" stroke-width="${f1(x[4])}"/>`;
    else if (x[0] === 'l') s += `<polyline points="${x[1]}" fill="none" stroke="currentColor" stroke-width="${f1(x[2])}" stroke-linecap="round" stroke-linejoin="round"/>`;
    else if (x[0] === 'e') s += `<path fill-rule="evenodd" d="${x[1]}"/>`;
  }
  return s;
}
const escAttr = (t) => String(t).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// does this kind have an icon for that id
export const hasIcon = (kind, id) => !!SETS[kind]?.[id];
export function icon(kind, id, { cls = '', title = '', h = 16 } = {}) {
  const def = SETS[kind]?.[id];
  if (!def) return '';
  const key = kind + ':' + id;
  let inner = cache.get(key);
  if (inner == null) cache.set(key, inner = body(def));
  const w = Math.round(h * def.w / def.h * 10) / 10;
  const t = title ? `<title>${escAttr(title)}</title>` : '';
  return `<svg class="ic ic-${kind}${cls ? ' ' + cls : ''}" viewBox="0 0 ${def.w} ${def.h}" width="${w}" height="${h}" fill="currentColor"${title ? ` role="img" aria-label="${escAttr(title)}"` : ' aria-hidden="true"'}>${t}${inner}</svg>`;
}
// every icon, for a sheet to look them over (the model lab or the console: BF.iconSheet())
export function iconSheet() {
  return Object.entries(SETS).map(([k, set]) => `<div class="icSheet"><h4>${k}</h4>${Object.keys(set).map((id) => `<span title="${k}:${id}">${icon(k, id, { h: 24 })}<small>${id}</small></span>`).join('')}</div>`).join('');
}

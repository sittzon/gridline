// The medals' looks (MEDALS in shared/constants.js is what earns them): each a striped service ribbon (the scoreboard's
// ribbon bar) and a medal hung from it (the toast and the round-end card): a ribbon drape, a medallion in its tier's
// metal - gold, silver or bronze, a sheen across it and a bevelled rim - in a shape of its own, with an engraved
// emblem. Inline SVG, made once per medal and size and kept.
const TIER = {
  gold: ['#fff3b0', '#f2c14e', '#a87412', '#5e3f05'],
  silver: ['#ffffff', '#c9d0d6', '#7d8890', '#3c4449'],
  bronze: ['#ffd9b0', '#c98a4b', '#7f4a1e', '#43230b'],
};
// emblems on a 24-unit square, centred on 12,12 (stroked or filled: f)
const ICON = {
  reticle: { d: 'M12 3v5M12 16v5M3 12h5M16 12h5M12 7a5 5 0 1 0 0.01 0', s: 1.8 },
  flame: { d: 'M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-3 2-4 2-6 1 1 1 3 3 3 0-3-1-5 0-7z', f: 1 },
  chevrons: { d: 'M5 14l7-6 7 6M5 19l7-6 7 6', s: 2.4 },
  bars: { d: 'M7 5v14M12 5v14M17 5v14', s: 2.6 },
  scope: { d: 'M12 4a8 8 0 1 0 0.01 0M12 1v6M12 17v6M1 12h6M17 12h6M12 11v2M11 12h2', s: 1.6 },
  knife: { d: 'M6 18l9-11c1-1 3-2 4-2-0 1-1 3-2 4L8 20zM6 18l-2 2 1 1 2-2', f: 1 },
  tank: { d: 'M4 15h16v3H4zM7 11h8v4H7zM15 12.5h6v1.2h-6zM5 18h14', f: 1 },
  cross: { d: 'M10 4h4v6h6v4h-6v6h-4v-6H4v-4h6z', f: 1 },
  heart: { d: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10zM12 9v6M9 12h6', f: 1, cut: 'M12 9v6M9 12h6' },
  wrench: { d: 'M15 4a4 4 0 0 0-3.8 5.3L4.5 16a1.8 1.8 0 0 0 2.5 2.5l6.7-6.7A4 4 0 0 0 19 8l-2.5 2.5-2-0.5-0.5-2z', f: 1 },
  ammo: { d: 'M6 9h3v11H6zM10.5 7h3v13h-3zM15 9h3v11h-3zM6 9l1.5-4L9 9M10.5 7L12 3l1.5 4M15 9l1.5-4L18 9', f: 1 },
  flag: { d: 'M6 3v18M6 4h11l-3 4 3 4H6', s: 2, fillPart: 'M6 4h11l-3 4 3 4H6z' },
  eye: { d: 'M2 12s4-6 10-6 10 6 10 6-4 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0.01 0', s: 1.8 },
  arrows: { d: 'M4 15l4-5 4 5M10 15l4-5 4 5M7 10l4-5 4 5', s: 2 },
  mast: { d: 'M12 3l-5 18M12 3l5 18M8.5 15h7M10 9h4M3 21h18', s: 1.8 },
  star: { d: 'M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z', f: 1 },
};
// per medal: tier, medallion shape (disc, star, cross, shield, hex), emblem and the ribbon's stripes (outside in,
// mirrored about the middle)
export const MEDAL_LOOK = {
  headhunter: { tier: 'silver', shape: 'disc', icon: 'reticle', stripes: ['#5b0f12', '#c62828', '#f5f5f5', '#c62828'] },
  rampage: { tier: 'bronze', shape: 'hex', icon: 'flame', stripes: ['#3b1d0a', '#e8803a', '#3b1d0a', '#f2c14e'] },
  unstoppable: { tier: 'gold', shape: 'star', icon: 'chevrons', stripes: ['#1a1a1a', '#f2c14e', '#e8803a', '#c62828'] },
  triple: { tier: 'silver', shape: 'hex', icon: 'bars', stripes: ['#2a0d33', '#8e3fb0', '#e0c0f0', '#8e3fb0'] },
  marksman: { tier: 'silver', shape: 'disc', icon: 'scope', stripes: ['#0e2a47', '#3d7fc4', '#e8e8e8', '#0e2a47'] },
  blade: { tier: 'silver', shape: 'shield', icon: 'knife', stripes: ['#202020', '#9aa3ab', '#202020', '#d8dde2'] },
  buster: { tier: 'bronze', shape: 'shield', icon: 'tank', stripes: ['#3a2a12', '#8f6b3e', '#c62828', '#8f6b3e'] },
  lifesaver: { tier: 'gold', shape: 'cross', icon: 'cross', stripes: ['#0d3b14', '#2e9b45', '#f5f5f5', '#c62828'] },
  medic: { tier: 'silver', shape: 'disc', icon: 'heart', stripes: ['#0d3b14', '#7fc97f', '#f5f5f5', '#7fc97f'] },
  mechanic: { tier: 'bronze', shape: 'hex', icon: 'wrench', stripes: ['#2a2f35', '#6c7a86', '#f2c14e', '#6c7a86'] },
  supplier: { tier: 'bronze', shape: 'disc', icon: 'ammo', stripes: ['#3d3410', '#c9b458', '#3d3410', '#e9dc9a'] },
  runner: { tier: 'silver', shape: 'shield', icon: 'flag', stripes: ['#0b2c45', '#4aa3df', '#f5f5f5', '#f2c14e'] },
  spotter: { tier: 'bronze', shape: 'disc', icon: 'eye', stripes: ['#3a2508', '#e0a43a', '#1a1a1a', '#e0a43a'] },
  teamplayer: { tier: 'silver', shape: 'hex', icon: 'arrows', stripes: ['#0b3534', '#5bc0be', '#f5f5f5', '#5bc0be'] },
  demolition: { tier: 'gold', shape: 'shield', icon: 'mast', stripes: ['#2b0f05', '#a0522d', '#f2c14e', '#1a1a1a'] },
  mvp: { tier: 'gold', shape: 'star', icon: 'star', stripes: ['#3b2a00', '#ffd700', '#c62828', '#ffd700'] },
};

let uid = 0;
const cache = new Map();
// the ribbon's stripes as rects across a width w (mirrored), each stripe's share by position
function stripeRects(st, x, y, w, h) {
  const all = [...st, ...st.slice(0, -1).reverse()], n = all.length, sw = w / n;
  return all.map((c, i) => `<rect x="${(x + i * sw).toFixed(2)}" y="${y}" width="${(sw + 0.05).toFixed(2)}" height="${h}" fill="${c}"/>`).join('');
}
// a service ribbon bar (w x h px): the stripes, a thread edge and a fine sheen; a small metal star on a gold one
export function ribbonBar(id, w = 30, h = 10) {
  const key = `r:${id}:${w}:${h}`;
  if (cache.has(key)) return cache.get(key);
  const L = MEDAL_LOOK[id]; if (!L) return '';
  const g = `rb${uid++}`, T = TIER[L.tier];
  const star = L.tier === 'gold' ? `<path transform="translate(${w / 2 - 3.2} ${h / 2 - 3.2}) scale(0.27)" d="${ICON.star.d}" fill="${T[1]}" stroke="${T[3]}" stroke-width="1.5"/>` : '';
  const svg = `<svg class="rbar" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".45" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".35"/></linearGradient></defs>`
    + stripeRects(L.stripes, 0, 0, w, h) + `<rect width="${w}" height="${h}" fill="url(#${g})"/><rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" fill="none" stroke="rgba(0,0,0,.55)"/>${star}</svg>`;
  cache.set(key, svg);
  return svg;
}
// the medallion's outline in a 64-unit box centred on 32,32
function shapePath(shape) {
  switch (shape) {
    case 'star': return 'M32 4l7.5 15.7 17.2 2.1-12.7 11.9 3.3 17L32 42.5 16.7 50.7l3.3-17L7.3 21.8l17.2-2.1z';
    case 'cross': return 'M24 6h16v14h14v16H40v20H24V36H10V20h14z';
    case 'shield': return 'M32 6l22 7v15c0 14-9 24-22 30C19 52 10 42 10 28V13z';
    case 'hex': return 'M32 5l23.4 13.5v27L32 59 8.6 45.5v-27z';
    default: return 'M32 6a26 26 0 1 0 0.01 0z';
  }
}
// a whole medal, `size` px wide: the ribbon drape folded to a point, a ring, the medallion with a rim, the emblem
// struck into it, and a sheen
export function medalSvg(id, size = 56) {
  const key = `m:${id}:${size}`;
  if (cache.has(key)) return cache.get(key);
  const L = MEDAL_LOOK[id]; if (!L) return '';
  const k = uid++, T = TIER[L.tier], I = ICON[L.icon];
  const ids = { met: `mm${k}`, rim: `mr${k}`, sh: `ms${k}`, clip: `mc${k}`, rb: `mb${k}` };
  const out = shapePath(L.shape);
  const icon = I.f
    ? `<path d="${I.d}" fill="${T[3]}" fill-rule="evenodd" opacity=".85"/><path d="${I.d}" fill="none" stroke="${T[0]}" stroke-width=".6" opacity=".5" transform="translate(-.4 -.4)"/>`
    : `<path d="${I.d}" fill="none" stroke="${T[3]}" stroke-width="${I.s}" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>${I.fillPart ? `<path d="${I.fillPart}" fill="${T[3]}" opacity=".85"/>` : ''}`;
  const svg = `<svg class="medal" width="${size}" height="${Math.round(size * 1.45)}" viewBox="0 0 64 93" aria-hidden="true"><defs>`
    + `<linearGradient id="${ids.met}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${T[0]}"/><stop offset=".35" stop-color="${T[1]}"/><stop offset=".75" stop-color="${T[2]}"/><stop offset="1" stop-color="${T[1]}"/></linearGradient>`
    + `<linearGradient id="${ids.rim}" x1="1" y1="1" x2="0" y2="0"><stop offset="0" stop-color="${T[0]}"/><stop offset=".5" stop-color="${T[2]}"/><stop offset="1" stop-color="${T[3]}"/></linearGradient>`
    + `<linearGradient id="${ids.sh}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`
    + `<linearGradient id="${ids.rb}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".3"/></linearGradient>`
    + `<clipPath id="${ids.clip}"><path d="${out}"/></clipPath></defs>`
    // the ribbon drape: a pentagon folded over a bar, its stripes running down it
    + `<g><clipPath id="${ids.clip}r"><path d="M17 0h30v26l-15 7-15-7z"/></clipPath><g clip-path="url(#${ids.clip}r)">${stripeRects(L.stripes, 17, 0, 30, 34)}<rect x="17" width="30" height="34" fill="url(#${ids.rb})"/></g>`
    + `<path d="M17 0h30v26l-15 7-15-7z" fill="none" stroke="rgba(0,0,0,.5)" stroke-width=".8"/></g>`
    // the ring and the medallion (shifted down under the drape)
    + `<circle cx="32" cy="32.5" r="3" fill="none" stroke="url(#${ids.rim})" stroke-width="1.8"/>`
    + `<g transform="translate(0 29)"><path d="${out}" fill="url(#${ids.rim})" stroke="${T[3]}" stroke-width="1"/>`
    + `<path d="${out}" fill="url(#${ids.met})" transform="translate(32 32) scale(.86) translate(-32 -32)"/>`
    + `<g transform="translate(15.8 15.8) scale(1.35)">${icon}</g>`
    + `<g clip-path="url(#${ids.clip})"><rect class="sheen" x="-40" y="0" width="28" height="64" fill="url(#${ids.sh})" transform="skewX(-20)"/></g></g></svg>`;
  cache.set(key, svg);
  return svg;
}

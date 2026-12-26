// The vehicles' and held weapons' texture sheets (tools/blender/vehicles/, weapons/: each modelled in full and baked onto one sheet for its
// three levels; the manifest's `sheets`: { name: { albedo, normal, albedoSmall, normalSmall, hash: { albedo, normal } } }),
// given to the renderer map by map (setSheet), which draws plain painted steel until they're in. By device, as the
// soldiers' maps are:
//   phones and tablets   the small maps alone (768 a side, a weapon's 1024): as the build compressed them (etc2: a quarter of the memory, no
//                        work on the phone), else the WebP
//   desktops             the half-size maps first, so the title has them early; the full ones (2048) once `due` (in a
//                        match, everything else down), by way of the soldiers' maps' worker (maps, charmaps.js: compressed
//                        there and kept, so a later load has them at once and fetches nothing)
import { fetchEtc2 } from './texcompress.js';
import { straightPicture } from '/fieldkit/assets/picture.js';

const picture = (url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.blob(); }).then(straightPicture);   // (their alpha is data: straight, in Safari too)

export class Sheets {
  constructor({ base = '/models/', small = false, etc2 = false, maps = null, due = null } = {}) { Object.assign(this, { base, small, etc2, maps, due, sheets: {} }); }
  // one map as the renderer uploads it; `finish` on it where the full-size one is still to come
  async map(S, kind) {
    const full = this.base + S[kind], half = S[kind + 'Small'] ? this.base + S[kind + 'Small'] : full;
    if (this.small) return this.etc2 && half !== full ? fetchEtc2(half.replace(/\.webp$/, '.etc2')).catch(() => picture(half)) : picture(half);
    if (this.maps) { try { return await this.maps.load(full, { small: half, hash: S.hash?.[kind] }); } catch (e) { console.warn('vehicle maps:', e.message); } }
    const img = await picture(half);
    return half === full ? img : Object.assign(img, { finish: () => picture(full) });
  }
  // every sheet of the manifest into this renderer (again after a lost context). Resolves with those to draw with now
  // in; the full-size ones follow on their own, one at a time
  async load(renderer, sheets = this.sheets) {
    this.sheets = sheets;
    const late = [];
    const gearFirst = Object.entries(sheets).sort((a, b) => (b[1].gear || 0) - (a[1].gear || 0));   // (a held weapon's: seen from the first moment, and closest)
    for (const [name, S] of gearFirst) for (const kind of ['albedo', 'normal']) {
      try {
        const img = await this.map(S, kind);
        await renderer.idle?.();   // (not into the middle of a shader being built)
        if (renderer.gone) return;
        renderer.setSheet(name, kind, img);
        if (img.finish) late.push([name, kind, img.finish]);
      } catch (e) { console.warn(`vehicle maps: ${name} ${kind}: ${e.message}`); }
    }
    this.finishing = this.finish(renderer, late);
  }
  async finish(renderer, late) {
    if (!late.length) return;
    await this.due;
    for (const [name, kind, more] of late) {
      try {
        const img = await more();
        await new Promise(requestAnimationFrame);
        if (renderer.gone || renderer.gl.isContextLost()) return;
        renderer.setSheet(name, kind, img);
      } catch (e) { if (renderer.gone) return; console.warn(`vehicle maps: ${name} ${kind}: ${e.message}`); }
    }
  }
}

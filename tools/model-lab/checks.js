#!/usr/bin/env node
// The model lab's automatic checks: everything in public/models/ read straight from the files the game loads
// (models.{json,bin}, characters.{json,bin}) and gone over for what a look in the lab might miss - triangle budgets,
// detail levels that barely reduce or lose pieces, broken triangles, unwelded meshes, skin weights, clips that pop
// or don't loop. Each asset (a vehicle, a weapon, a prop with its parts, a soldier class, a clip) gets its numbers and
// a list of findings: 'warn' (very likely wrong), 'note' (worth a look).
//
//   node tools/model-lab/checks.js [--json] [--only <id substring>] [--all] [--feedback]
//   node tools/model-lab/checks.js --resolve <asset id> [--why "what was done"]   a note dealt with: out of the open
//     feedback into out/resolved.json (notes.js) - do this after fixing what a note asks for
//   node tools/model-lab/checks.js --reopen <asset id>      the last note marked fixed back as open
//   node tools/model-lab/checks.js --resolved [--only <s>]  the notes marked fixed, with what was done
//     (default: the assets with findings or feedback; --all: every one; --feedback: only those the user wrote about.
//     The user's ratings, tags, notes and screenshots from the lab, out/notes.json, are printed under the findings.)
import { loadChars, measureGait } from './gait.js';
import { readModels } from '../blender/model-packs.js';
import { readNotes, readResolved, resolveNote, reopenNote } from './notes.js';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LOD_SUF = ['', '_l1', '_l2'];
// grouping: an asset is a set of meshes; these prefixes make one asset each (longest first wins)
const GROUPS = [
  ['veh', 'tank', 'Tank (Vael)', /^mbt_/], ['veh', 'tankb', 'Tank (Kessar)', /^mbtb_/],
  ['veh', 'jeep', 'Jeep (Vael)', /^jp_/], ['veh', 'jeepb', 'Jeep (Kessar)', /^jpb_/],
  ['veh', 'heli', 'Helicopter (Vael)', /^ah_/], ['veh', 'helib', 'Helicopter (Kessar)', /^ahb_/],
  ['veh', 'boat', 'Patrol boat', /^pb_/], ['veh', 'wheel', 'Jeep wheel', /^(hub|tyre)$/],
  // the newer vehicles (writeNewVehicle in models.js): the AA gun's chassis is the tank's (tank_*, counted there); the
  // HMG nest's gun is the jeep's, counted there (the TOW stands on its own tripod)
  ['veh', 'apc', 'IFV-6 (Vael)', /^ifv_/], ['veh', 'apcb', 'IFV-6 (Kessar)', /^ifvb_/],
  ['veh', 'aa', 'AA gun (Vael)', /^flak_/], ['veh', 'aab', 'AA gun (Kessar)', /^flakb_/],
  ['veh', 'theli', 'Transport heli (Vael)', /^hc_/], ['veh', 'thelib', 'Transport heli (Kessar)', /^hcb_/],
  ['veh', 'hmg', 'HMG nest', /^gn_nest/], ['veh', 'tow', 'TOW launcher', /^gn_(stand|tow)/], ['veh', 'hflak', 'Heavy flak', /^hf_/],
  ['weapon', 'rifle', 'Rifle', /^(rifle|mag|mag_round)(_|$)/], ['weapon', 'launcher', 'Launcher', /^(launcher|rocket)(_|$)/],
  ['weapon', 'knife', 'Knife', /^knife_/], ['weapon', 'grenade', 'Grenade', /^grenade/],
  ['weapon', 'carbine', 'C-5 Carbine', /^gun_carbine(_|$)/], ['weapon', 'smg', 'PX-9 SMG', /^gun_smg(_|$)/], ['weapon', 'lmg', 'KM-9 LMG', /^gun_lmg(_|$)/], ['weapon', 'dmr', 'SR-3 DMR', /^gun_dmr(_|$)/],
  ['weapon', 'shotgun', 'M-12 Shotgun', /^gun_shotgun(_|$)/], ['weapon', 'pistol', 'P-9 Pistol', /^gun_pistol(_|$)/],
  ['weapon', 'holo', 'Holo sight', /^att_holo(_|$)/], ['weapon', 'reflex', 'Reflex sight', /^att_reflex(_|$)/], ['weapon', 'scope3', '3x scope', /^att_scope3(_|$)/],
  ['weapon', 'vgrip', 'Vertical grip', /^att_vgrip(_|$)/], ['weapon', 'agrip', 'Angled grip', /^att_agrip(_|$)/], ['weapon', 'supp', 'Suppressor', /^att_supp(_|$)/],
  ['struct', 'oil', 'Oil field', /^(derrick|pumpjack|oil_tank|pipe_)/], ['struct', 'radar', 'Radar station', /^(radar|radome)/],
  ['struct', 'cable', 'Cable car', /^(gondola|cable_)/], ['struct', 'fort', 'Fort', /^fort_/],
  // the showpieces: the round start's transport plane (writePlane) and the archipelago's carrier (writeCarrier) with its jet
  ['show', 'plane', 'Transport plane', /^plane_/], ['show', 'jet', 'Carrier jet', /^carrier_jet(_|$)/], ['show', 'carrier', 'Aircraft carrier', /^carrier_/],
  ['show', 'atloco', 'Armoured locomotive', /^atr_(loco|bogie|axle)/], ['show', 'atwagon', 'Armoured wagon', /^atr_(wagon|mount|gun|pintle|mg|link)/],
  ['show', 'dam', 'Hydro dam', /^dam_/], ['show', 'plant', 'Power station', /^plant_/], ['show', 'refinery', 'Oil refinery', /^ref_/],
  ['show', 'launch', 'Rocket launch site', /^(lp_|lr_)/], ['show', 'wreck', 'Crashed airliner', /^aw_/], ['show', 'turbine', 'Wind turbine', /^wt_/], ['show', 'telescope', 'Radio telescope', /^rt_/], ['show', 'freighter', 'Freighter aground', /^fw_/], ['show', 'airship', 'Airship', /^as_/], ['show', 'railway', 'Viaduct and train', /^(vd_|tr_)/], ['show', 'port', 'Container crane', /^pt_/], ['show', 'skijump', 'Ski jump', /^sj_/], ['show', 'solar', 'Solar power tower', /^cs_/], ['show', 'castle', 'Castle', /^ca_/], ['show', 'oilrig', 'Oil platform', /^or_/], ['show', 'excavator', 'Bucket-wheel excavator', /^bx_/], ['show', 'yacht', 'Racing yacht', /^yt_/], ['show', 'balloon', 'Hot-air balloon', /^hb_/], ['show', 'howitzer', 'Howitzer', /^hz_/], ['show', 'bomber', 'Heavy bomber', /^sb_/], ['show', 'raider', 'Heavy bomber (the raids\')', /^bb_/],
  ['legacy', 'soldier', 'Primitive soldier parts', /^(head|scarf|helmet|torso|vest|thigh|shin|uarm|farm|boot|hand_grip|hand_fore)$/],
];
const TRI_BUDGET = { veh: 60000, weapon: 12000, struct: 40000, prop: 8000, legacy: 20000, show: 50000 };   // a whole asset at full detail
const NO_LODS_OVER = 1500;   // a mesh this heavy with no _l1 / _l2 is drawn whole at any distance

const r2 = (v) => Math.round(v * 100) / 100, pct = (v) => `${Math.round(v * 100)}%`;

function meshStats(name, m, bin) {
  const S = m.s || 7, V = new Float32Array(bin.buffer, bin.byteOffset + m.vo, m.vc * S);   // (floats a vertex: 9 with a texture sheet)
  const I = m.u32 ? new Uint32Array(bin.buffer, bin.byteOffset + m.io, m.ic) : new Uint16Array(bin.buffer, bin.byteOffset + m.io, m.ic);
  let degen = 0, outOfRange = 0, nonFinite = 0, badNormal = 0, area = 0;
  for (let i = 0; i < m.vc; i++) {
    const o = i * S;
    for (let k = 0; k < 7; k++) if (!Number.isFinite(V[o + k])) { nonFinite++; break; }
    const nl = Math.hypot(V[o + 3], V[o + 4], V[o + 5]);
    if (Math.abs(nl - 1) > 0.1) badNormal++;
  }
  const used = new Uint8Array(m.vc);
  for (let t = 0; t < m.ic; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (a >= m.vc || b >= m.vc || c >= m.vc) { outOfRange++; continue; }
    used[a] = used[b] = used[c] = 1;
    const ax = V[a * S], ay = V[a * S + 1], az = V[a * S + 2];
    const ux = V[b * S] - ax, uy = V[b * S + 1] - ay, uz = V[b * S + 2] - az, vx = V[c * S] - ax, vy = V[c * S + 1] - ay, vz = V[c * S + 2] - az;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, A = Math.hypot(cx, cy, cz) / 2;
    if (a === b || b === c || a === c || A < 1e-10) degen++;
    area += A;
  }
  let unused = 0; for (let i = 0; i < m.vc; i++) if (!used[i]) unused++;
  const size = m.max.map((v, k) => v - m.min[k]);
  return { name, tris: m.ic / 3, verts: m.vc, min: m.min, max: m.max, size: size.map(r2), diag: Math.hypot(...size), area, degen, outOfRange, nonFinite, badNormal, unused };
}

// meshes whose _l2 is drawn only by the shadow pass (drawShapesLow): the main pass always draws the mesh itself (track
// links in the near and middle bands, plain runs in the far one: trackLinks in models.js), so a far level that drops
// detail is the point
const SHADOW_ONLY = new Set(['tank_link']);
// (its levels leave out the guide horns, which run hidden between the road wheels' discs)
const HIDDEN_LOSS = new Set(['mbt_link', 'mbtb_link', 'ifv_link', 'ifvb_link']);
// how far a level's box strays from the full mesh's, as a share of the full mesh's diagonal (pieces dropped or grown).
// With `cover` (the box of the other meshes drawn in its frame, at that level), a side where the level shrinks counts
// only as far as it shrinks past what they still fill: a chapel's far stone dropping its window rim, a boat's kit its
// stern cleats, a water tower's frame its ladder all leave the prop's outline as it was (a mesh alone, those had read
// as 21-34% and warned)
const boxStray = (a, b, cover = null) => Math.max(...[0, 1, 2].flatMap((k) => {
  let lo = b.min[k] - a.min[k], hi = a.max[k] - b.max[k];   // (> 0: shrunk on that side; < 0: grown)
  if (cover && lo > 0) lo = Math.max(0, Math.min(lo, cover.min[k] - a.min[k]));
  if (cover && hi > 0) hi = Math.max(0, Math.min(hi, a.max[k] - cover.max[k]));
  return [Math.abs(lo), Math.abs(hi)];
})) / Math.max(a.diag, 1e-4);
// meshes drawn together in one frame (models.js), whose boxes cover each other's: every prop's meshes (one origin on
// the ground), and these of a vehicle's (the frame's key from the name)
const FRAMES = [
  [/^(tankb?|mbtb?|ifvb?|apcb?)_(hull|hull_gear|hull_stow|lamps|tail)$/, '$1 hull'],
  [/^(tankb?|mbtb?|apcb?|aab?)_(turret|turret_gear|stow|cans)$/, '$1 turret'],
  [/^(mbtb?|ifvb?)_(gun|barrel)$/, '$1 gun'],   // (the barrel slides in the mantlet's own frame)
  [/^(jeepb?|jpb?)_(body|chassis|seats|glass|kit|lamps|tail)$/, '$1 body'],
  [/^(helib?|thelib?|ahb?|hcb?)_(body|gear|glass|cabin)$/, '$1 body'],
  [/^pb_(body|glass|lamps)$/, 'boat hull'],
  [/^sb_(body|mark)$/, 'bomber body'], [/^hf_(turret|mark)$/, 'flak turret'], [/^hf_(gun|barrel)$/, 'flak gun'],
];
const frameOf = (a, n) => { if (a.kind === 'prop') return a.id; for (const [re, k] of FRAMES) if (re.test(n)) return n.replace(re, k); return null; };

export function checkMeshes(root = ROOT) {
  const pk = readModels(join(root, 'public/models'));   // (either layout: one binary, or the game's packs)
  const stats = {};
  for (const [name, m] of Object.entries(pk.meshes)) { const d = pk.data(name), bin = Buffer.concat([d.v, d.i]); stats[name] = meshStats(name, { ...m, vo: 0, io: d.v.length }, bin); }
  const bases = Object.keys(stats).filter((n) => !/_l[12]$/.test(n));
  const isBase = new Set(bases);
  const assets = new Map();
  const groupOf = (n) => {
    for (const [kind, id, label, re] of GROUPS) if (re.test(n)) return { kind, id, label };
    const parts = n.split('_');   // a prop and its parts: well, well_wood, well_water -> well
    for (let k = parts.length - 1; k >= 1; k--) { const p = parts.slice(0, k).join('_'); if (isBase.has(p)) return { kind: 'prop', id: p, label: p.replace(/_/g, ' ') }; }
    return { kind: 'prop', id: n, label: n.replace(/_/g, ' ') };
  };
  for (const n of bases) {
    const g = groupOf(n), key = `${g.kind}:${g.id}`;
    if (!assets.has(key)) assets.set(key, { id: key, kind: g.kind, name: g.label, meshes: [], findings: [] });
    assets.get(key).meshes.push(n);
  }
  for (const a of assets.values()) {
    const F = a.findings, tris = [0, 0, 0];
    // the box the frame's other meshes fill at each level (a mesh with no levels is drawn as it is at every one)
    const coverOf = (n, k) => {
      const fr = frameOf(a, n); if (!fr) return null;
      let c = null;
      for (const o of a.meshes) {
        if (o === n || frameOf(a, o) !== fr) continue;
        const l = stats[o + LOD_SUF[k]] || (!stats[o + '_l1'] && !stats[o + '_l2'] ? stats[o] : null); if (!l) continue;
        c = c ? { min: c.min.map((v, j) => Math.min(v, l.min[j])), max: c.max.map((v, j) => Math.max(v, l.max[j])) } : { min: [...l.min], max: [...l.max] };
      }
      return c;
    };
    a.parts = a.meshes.map((n) => {
      const s = stats[n], lv = LOD_SUF.map((suf) => stats[n + suf] || null);
      lv.forEach((l, k) => { tris[k] += (l || lv[k - 1] || lv[0]).tris; });
      const part = { name: n, tris: lv.map((l) => l?.tris ?? null), verts: lv.map((l) => l?.verts ?? null), size: s.size, min: s.min, max: s.max };
      for (const l of lv) {
        if (!l) continue;
        if (l.nonFinite) F.push({ sev: 'warn', mesh: l.name, text: `${l.nonFinite} vertices with NaN or infinite values` });
        if (l.outOfRange) F.push({ sev: 'warn', mesh: l.name, text: `${l.outOfRange} triangles index past the vertex list` });
        if (l.degen > Math.max(2, l.tris * 0.01)) F.push({ sev: 'note', mesh: l.name, text: `${l.degen} degenerate triangles (${pct(l.degen / l.tris)}) - zero area, drawn for nothing` });
        if (l.badNormal > l.verts * 0.01) F.push({ sev: 'warn', mesh: l.name, text: `${l.badNormal} normals far from unit length` });
        if (l.unused > l.verts * 0.05) F.push({ sev: 'note', mesh: l.name, text: `${l.unused} vertices no triangle uses` });
        if (l.verts > l.tris * 1.8 && l.tris > 4000) F.push({ sev: 'note', mesh: l.name, text: `${l.verts} vertices for ${l.tris} triangles: mostly unwelded, ${r2(l.verts / l.tris)} a triangle (heavy on vertex work)` });
      }
      const [l0, l1, l2] = lv;
      if (SHADOW_ONLY.has(n)) { /* its _l2 is the shadow pass's alone (never seen): no level rules */ }
      else if (l1 || l2) {
        if (!l1 || !l2) F.push({ sev: 'warn', mesh: n, text: `has ${l1 ? '_l1' : '_l2'} but not ${l1 ? '_l2' : '_l1'}` });
        if (l1 && l1.tris > l0.tris * 0.85 && l0.tris > 300) F.push({ sev: 'note', mesh: n, text: `_l1 keeps ${pct(l1.tris / l0.tris)} of the triangles (${l0.tris} -> ${l1.tris}): barely a step` });
        if (l2 && l1 && l2.tris > l1.tris * 0.85 && l1.tris > 400) F.push({ sev: 'note', mesh: n, text: `_l2 keeps ${pct(l2.tris / l1.tris)} of _l1's triangles (${l1.tris} -> ${l2.tris})` });
        if (l1 && l1.tris > l0.tris) F.push({ sev: 'warn', mesh: n, text: `_l1 has more triangles than the full mesh (${l1.tris} > ${l0.tris})` });
        if (l2 && l2.tris > (l1 || l0).tris) F.push({ sev: 'warn', mesh: n, text: `_l2 has more triangles than the level above it` });
        for (const [k, l, tol] of [[1, l1, 0.03], [2, l2, 0.08]]) {
          if (!l) continue;
          const s = boxStray(l0, l, coverOf(n, k));
          if (s > tol && !HIDDEN_LOSS.has(n)) F.push({ sev: s > tol * 2.5 ? 'warn' : 'note', mesh: n + LOD_SUF[k], text: `its box strays ${pct(s)} of the mesh's size from the full mesh's: pieces dropped or swollen (popping at the switch)` });
          if (l.area < l0.area * 0.6 && l0.tris > 100) F.push({ sev: 'note', mesh: n + LOD_SUF[k], text: `only ${pct(l.area / l0.area)} of the full mesh's surface area: holes or dropped pieces likely` });
        }
      } else if (l0.tris > NO_LODS_OVER) F.push({ sev: 'note', mesh: n, text: `${l0.tris} triangles and no _l1 / _l2: drawn whole at any distance` });
      return part;
    });
    a.tris = tris;
    const budget = TRI_BUDGET[a.kind];
    if (budget && tris[0] > budget) F.push({ sev: 'note', text: `${tris[0]} triangles at full detail, over the ${budget} budget for a ${a.kind}` });
  }
  return [...assets.values()];
}

// ---------------- characters and clips
const quatAngle = (q, o, p, s) => { const d = Math.abs(q[o] * p[s] + q[o + 1] * p[s + 1] + q[o + 2] * p[s + 2] + q[o + 3] * p[s + 3]); return 2 * Math.acos(Math.min(1, d)); };

export function checkCharacters(root = ROOT) {
  const man = JSON.parse(readFileSync(join(root, 'public/models/characters.json'), 'utf8')), bin = readFileSync(join(root, 'public/models/characters.bin'));
  const nb = man.boneNames.length, out = [];
  // a level marked body (build_characters.py bake_body) is animated on the body bones alone: any weight on a finger or
  // face bone would leave that part frozen in the bind pose
  const offBody = man.boneNames.map((b) => /^(index|middle|ring|pinky|thumb)_|^(jaw|lip_up|mouth_[lr]|cheek_[lr]|eye_[lr]|lid_(up|lo)_[lr]|brow_[lr])$/.test(b));
  for (const [name, c] of Object.entries(man.classes)) {
    const F = [], lods = c.lods.map((l, k) => {
      const V = new Uint8Array(bin.buffer, bin.byteOffset + l.vo, l.vc * 32), P = new DataView(bin.buffer, bin.byteOffset + l.vo, l.vc * 32);
      let badW = 0, badJ = 0, maxInf = 0, nonFinite = 0, area = 0, offW = 0;
      const byMat = new Map();   // surface per material (the normal's w), to see a level lose a whole one
      const I = l.u32 ? new Uint32Array(bin.buffer, bin.byteOffset + l.io, l.ic) : new Uint16Array(bin.buffer, bin.byteOffset + l.io, l.ic);
      const px = (i, a) => P.getFloat32(i * 32 + a * 4, true);
      for (let t = 0; t < l.ic; t += 3) {
        const a = I[t], b = I[t + 1], c = I[t + 2];
        const u = [0, 1, 2].map((k) => px(b, k) - px(a, k)), w = [0, 1, 2].map((k) => px(c, k) - px(a, k));
        const A = Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]) / 2, m = P.getInt8(a * 32 + 15);
        area += A; byMat.set(m, (byMat.get(m) || 0) + A);
      }
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < l.vc; i++) {
        const o = i * 32;
        for (let a = 0; a < 3; a++) { const v = P.getFloat32(o + a * 4, true); if (!Number.isFinite(v)) nonFinite++; else { mn[a] = Math.min(mn[a], v); mx[a] = Math.max(mx[a], v); } }
        let sum = 0, inf = 0;
        let off = false;
        for (let j = 0; j < 4; j++) { const w = V[o + 28 + j]; sum += w; if (w) { inf++; if (V[o + 24 + j] >= nb) badJ++; else if (offBody[V[o + 24 + j]] && w > 2) off = true; } }
        if (off) offW++;
        if (Math.abs(sum - 255) > 3) badW++;
        maxInf = Math.max(maxInf, inf);
      }
      if (nonFinite) F.push({ sev: 'warn', mesh: `lod${k}`, text: `${nonFinite} vertex coordinates NaN or infinite` });
      if (badW) F.push({ sev: 'warn', mesh: `lod${k}`, text: `${badW} vertices whose skin weights don't add up to 1 (they shrink or swell when posed)` });
      if (badJ) F.push({ sev: 'warn', mesh: `lod${k}`, text: `${badJ} vertices weighted to a bone the rig hasn't got` });
      if (l.body && offW) F.push({ sev: 'warn', mesh: `lod${k}`, text: `marked body (animated on the body bones alone) but ${offW} vertices are weighted to a finger or face bone: frozen in the game` });
      const size = mx.map((v, a) => v - mn[a]);
      return { body: !!l.body, tris: l.ic / 3, verts: l.vc, min: mn, max: mx, size: size.map(r2), diag: Math.hypot(...size), maxInfluences: maxInf, area, byMat };
    });
    for (let k = 1; k < lods.length; k++) {
      const s = boxStray(lods[0], lods[k]);
      if (s > 0.03) F.push({ sev: s > 0.08 ? 'warn' : 'note', mesh: `lod${k}`, text: `bind-pose box strays ${pct(s)} from lod0's (kit dropped or grown?)` });
      // a material that's a real part of the full soldier (skin, gloves, boots) gone from a level: torn or collapsed.
      // (The far level is a remeshed proxy without the hidden layers under the clothes, so it keeps less surface than
      // the decimated ones: only a big loss counts.)
      const lost = [...lods[0].byMat].filter(([m, A]) => A > lods[0].area * 0.015 && (lods[k].byMat.get(m) || 0) < A * 0.05);
      if (lost.length) F.push({ sev: 'warn', mesh: `lod${k}`, text: `${lost.length} material${lost.length > 1 ? 's' : ''} (ids ${lost.map(([m]) => m).join(', ')}) all but gone: ${lost.map(([m, A]) => `${Math.round(A / lods[0].area * 100)}%`).join(', ')} of lod0's surface each - torn or collapsed` });
      if (lods[k].area < lods[0].area * 0.45) F.push({ sev: 'warn', mesh: `lod${k}`, text: `only ${pct(lods[k].area / lods[0].area)} of lod0's surface: torn or collapsed` });
      const ratio = lods[k].tris / lods[k - 1].tris;
      if (ratio > 0.8) F.push({ sev: 'note', mesh: `lod${k}`, text: `keeps ${pct(ratio)} of lod${k - 1}'s triangles` });
    }
    if (lods[0].tris > 60000) F.push({ sev: 'note', text: `lod0 is ${lods[0].tris} triangles: up to two soldiers draw it at once` });
    out.push({ id: `char:${name}`, kind: 'char', name, label: `${(c.base || name).replace(/_k$/, '')} (${c.faction === 1 ? 'Kessar' : 'Vael'})`, height: c.height, bones: c.bones.length, tris: lods.map((l) => l.tris), lods: lods.map(({ byMat, ...l }) => ({ ...l, area: r2(l.area) })), findings: F });
  }
  // clips: rotation steps frame to frame per bone; a step far above the clip's usual is a pop, a loop's last frame back
  // to its first a seam. (Face bones are animated in the game, characters.js animateFace, and fingers only take the grip.)
  const skip = (b) => /^(jaw|eye|lid|brow|index|middle|ring|pinky|thumb)/.test(b);
  const gaitChars = { man, bin, nb };
  for (const [name, clip] of Object.entries(man.clips)) {
    const D = new Float32Array(bin.buffer, bin.byteOffset + clip.off, clip.frames * nb * 7), F = [];
    const at = (f, b) => (f * nb + b) * 7;
    let worst = { step: 0 }, seam = { step: 0 }, steps = [];
    for (let b = 0; b < nb; b++) {
      if (skip(man.boneNames[b])) continue;
      const bs = [];
      for (let f = 0; f + 1 < clip.frames; f++) bs.push(quatAngle(D, at(f, b) + 3, D, at(f + 1, b) + 3));
      steps.push(...bs);
      const sorted = [...bs].sort((x, y) => x - y), med = sorted[Math.floor(sorted.length * 0.75)] || 0;   // (the bone's usual: its upper quartile)
      bs.forEach((s, f) => { if (s > Math.max(med * 4, 0.14) && s > worst.step) worst = { step: s, med, bone: man.boneNames[b], frame: f }; });
      if (clip.loop && clip.frames > 2) {
        const s = quatAngle(D, at(clip.frames - 1, b) + 3, D, at(0, b) + 3), typical = Math.max(...bs);
        // the last frame either equals the first (a repeated end) or is one step before it
        if (s > 1e-3 && s > Math.max(typical * 2.5, 0.06) && s > seam.step) seam = { step: s, bone: man.boneNames[b], typical };
      }
    }
    // (a clip that doesn't loop may start with a snap out of the pose it's blended in from: only a note)
    if (worst.step) F.push({ sev: worst.step > 0.35 && (clip.loop || worst.frame > 0) ? 'warn' : 'note', frame: worst.frame, bone: worst.bone, text: `${worst.bone} turns ${Math.round(worst.step * 57.3)}° between frames ${worst.frame} and ${worst.frame + 1} (its usual step ${Math.round(worst.med * 57.3 * 10) / 10}°): a pop${!clip.loop && worst.frame === 0 ? ' at the start, where the game blends it in' : ''}` });
    if (seam.step) F.push({ sev: seam.step > 0.2 ? 'warn' : 'note', text: `loop seam: ${seam.bone} jumps ${Math.round(seam.step * 57.3)}° from the last frame back to the first (its largest step inside the clip ${Math.round(seam.typical * 57.3)}°)` });
    if (clip.loop) {   // the pelvis should come back where it started on an in-place loop
      const pi = man.boneNames.indexOf('pelvis');
      if (pi >= 0) {
        const a = at(0, pi), b = at(clip.frames - 1, pi), d = Math.hypot(D[a] - D[b], D[a + 1] - D[b + 1], D[a + 2] - D[b + 2]);
        let step = 0; for (let f = 0; f + 1 < clip.frames; f++) { const p = at(f, pi), q = at(f + 1, pi); step = Math.max(step, Math.hypot(D[p] - D[q], D[p + 1] - D[q + 1], D[p + 2] - D[q + 2])); }
        if (d > Math.max(0.02, step * 2.5)) F.push({ sev: 'warn', text: `the pelvis ends ${Math.round(d * 100)} cm from where it starts: the loop slides` });
      }
    }
    // a gait's feet (gait.js): while a foot is flat on the ground it should move back under the hips at the pace the
    // clip is played at - on the first class, at its own pace where the build measured one
    if (clip.loop && clip.speed > 0 && !/crawl|prone/.test(name)) {
      const g = measureGait(gaitChars, Object.keys(man.classes)[0], name);
      if (g && g.flat < 2) F.push({ sev: 'note', text: `no two frames with a foot flat on the ground: keyed in joint angles, its feet have no one pace and slide whatever it's played at (plays ${g.plays} m/s, the ball covering ${g.travel} m a contact)` });
      else if (g && g.slide > 0.1) F.push({ sev: 'warn', text: `its feet move at ${g.feet} m/s while on the ground but it plays at ${g.plays}: they slide ${g.slide} m/s` });
    }
    const peak = steps.length ? Math.max(...steps) : 0;
    out.push({ id: `clip:${name}`, kind: 'clip', name, frames: clip.frames, fps: clip.fps, secs: r2(clip.frames / clip.fps), loop: !!clip.loop, speed: clip.speed ?? null, peakStepDeg: Math.round(peak * 573) / 10, findings: F });
  }
  return out;
}

export function runChecks(root = ROOT) {
  const assets = [...checkCharacters(root), ...checkMeshes(root)];
  for (const a of assets) a.worst = a.findings.some((f) => f.sev === 'warn') ? 'warn' : a.findings.length ? 'note' : 'ok';
  return assets;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1] && notesCommand(process.argv.slice(2))) { /* done */ }
else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2), only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  let notes = {};   // the user's verdicts from the lab (server.js), beside the findings
  notes = readNotes();
  let assets = [...runChecks(), ...(await import('./fx.js')).fxAssets()];   // (and the effects, fx.js: their notes)
  if (only) assets = assets.filter((a) => a.id.includes(only));
  if (args.includes('--json')) console.log(JSON.stringify(assets.map((a) => ({ ...a, feedback: notes[a.id] ?? null })), null, 2));   // (no process.exit: it cut a piped write off at 64 KB)
  else report(assets, args, only, notes);
}
function report(assets, args, only, notes) {
  const shown = args.includes('--all') || only ? assets : args.includes('--feedback') ? assets.filter((a) => notes[a.id]) : assets.filter((a) => a.findings.length || notes[a.id]);
  for (const a of shown) {
    const t = a.tris ? `  tris ${a.tris.join(' / ')}` : a.kind === 'clip' ? `  ${a.frames} frames, ${a.secs} s${a.loop ? ', loops' : ''}` : '';
    console.log(`${a.worst === 'warn' ? '!!' : a.worst === 'note' ? ' ~' : '  '} ${a.id}${t}`);
    for (const f of a.findings) console.log(`     ${f.sev === 'warn' ? 'WARN' : 'note'} ${f.mesh ? f.mesh + ': ' : ''}${f.text}`);
    const n = notes[a.id];
    if (n) {
      const v = n.view || {};
      console.log(`     USER ${n.rating ? '★'.repeat(n.rating) + '☆'.repeat(5 - n.rating) + ' ' : ''}${n.tags?.length ? `[${n.tags.join(', ')}] ` : ''}${n.text || ''}`);
      if (n.view) console.log(`          seen at: detail ${v.lod}, ${v.dist} m${v.clip ? `, clip ${v.clip} frame ${v.frame}` : ''}${v.stance ? `, ${v.stance} at ${v.walk} m/s` : ''}, ${v.preset} preset, ${v.light}`);
      for (const s of n.shots || []) console.log(`          shot: tools/model-lab/out/${s.file}`);
    }
  }
  const n = (s) => assets.filter((a) => a.worst === s).length;
  console.log(`\n${assets.length} assets: ${n('warn')} with warnings, ${n('note')} with notes, ${n('ok')} clean`);
}

// --resolve / --reopen / --resolved (notes.js): true when the arguments were one of them
function notesCommand(args) {
  const arg = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  if (args.includes('--resolve')) {
    const id = arg('--resolve'), e = id && resolveNote(id, { why: arg('--why') || '', by: 'checks.js' });
    if (!e) { console.error(`no open note for "${id}" (open ones: ${Object.keys(readNotes()).join(', ') || 'none'})`); process.exitCode = 1; }
    else console.log(`marked fixed: ${id}${e.why ? ` (${e.why})` : ''}`);
    return true;
  }
  if (args.includes('--reopen')) {
    const id = arg('--reopen'), n = id && reopenNote(id);
    if (!n) { console.error(`nothing to reopen for "${id}" (it has no fixed note, or has an open one)`); process.exitCode = 1; }
    else console.log(`reopened: ${id}`);
    return true;
  }
  if (args.includes('--resolved')) {
    const only = arg('--only'), all = readResolved();
    for (const [id, list] of Object.entries(all)) {
      if (only && !id.includes(only)) continue;
      for (const r of list) console.log(`${r.resolvedAt.slice(0, 10)}  ${id}: ${r.text || r.tags?.join(', ') || '(rating / screenshots)'}${r.why ? `\n            fixed: ${r.why}` : ''}`);
    }
    return true;
  }
  return false;
}

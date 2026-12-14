// The physical fall's points (public/js/ragdoll.js): ragPoints takes the buffer a soldier's state keeps between
// frames, which is cleared to null when he's alive again - his next death had thrown there every frame (the picture
// halted for seconds while the game ran on, till he respawned).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ragPoints, Ragdoll } from '../public/js/ragdoll.js';

const rig = { world: Array.from({ length: 70 }, (_, i) => { const W = new Float32Array(16); W[0] = W[5] = W[10] = W[15] = 1; W[12] = i; W[13] = 1; return W; }), index: new Proxy({}, { get: (_, n) => n.length }) };

test('ragPoints: a null buffer (a soldier alive again, then killed) is made afresh, not written into', () => {
  const a = ragPoints(rig, null);
  assert.ok(a instanceof Float32Array && a.length > 0);
  assert.deepEqual(ragPoints(rig, undefined), a);
  const keep = new Float32Array(a.length);
  assert.equal(ragPoints(rig, keep), keep, 'a buffer given is filled in place');
});

// A small rig in the game's shape: bones with parents and rest-local matrices, the body's bones listed (rig.body), a
// finger off the left hand outside it. Posed at x = 50 (each bone's world its rest one moved there).
function smallRig() {
  const P = [['pelvis', -1, [0, 1, 0]], ['spine_01', 'pelvis', [0, 0.1, 0]], ['spine_02', 'spine_01', [0, 0.1, 0]], ['spine_03', 'spine_02', [0, 0.15, 0]],
    ['clavicle_l', 'spine_03', [0.05, 0.1, 0]], ['clavicle_r', 'spine_03', [-0.05, 0.1, 0]], ['neck_01', 'spine_03', [0, 0.15, 0]], ['head', 'neck_01', [0, 0.1, 0]],
    ['upperarm_l', 'clavicle_l', [0.15, 0, 0]], ['lowerarm_l', 'upperarm_l', [0.28, 0, 0]], ['hand_l', 'lowerarm_l', [0.25, 0, 0]], ['index_01_l', 'hand_l', [0.08, 0, 0]],
    ['upperarm_r', 'clavicle_r', [-0.15, 0, 0]], ['lowerarm_r', 'upperarm_r', [-0.28, 0, 0]], ['hand_r', 'lowerarm_r', [-0.25, 0, 0]],
    ['thigh_l', 'pelvis', [0.1, -0.05, 0]], ['calf_l', 'thigh_l', [0, -0.42, 0]], ['foot_l', 'calf_l', [0, -0.42, 0]], ['ball_l', 'foot_l', [0, -0.05, -0.12]],
    ['thigh_r', 'pelvis', [-0.1, -0.05, 0]], ['calf_r', 'thigh_r', [0, -0.42, 0]], ['foot_r', 'calf_r', [0, -0.42, 0]], ['ball_r', 'foot_r', [0, -0.05, -0.12]]];
  const index = Object.fromEntries(P.map((b, i) => [b[0], i])), parent = P.map((b) => (b[1] === -1 ? -1 : index[b[1]]));
  const bones = P.map(([name, , t]) => { const L = new Float32Array(16); L[0] = L[5] = L[10] = L[15] = 1; L[12] = t[0]; L[13] = t[1]; L[14] = t[2]; return { name, local: L }; });
  const world = bones.map(() => new Float32Array(16));
  bones.forEach((b, i) => { const W = world[i]; W.set(b.local); if (parent[i] >= 0) { const Pw = world[parent[i]]; W[12] += Pw[12]; W[13] += Pw[13]; W[14] += Pw[14]; } else W[12] += 50; });
  return { def: { bones }, nb: bones.length, index, parent, world, body: Int16Array.from(bones.flatMap((b, i) => (b.name.startsWith('index') ? [] : [i]))), reduced: false };
}

test('a body handed to the ragdoll at the middle level keeps its fingers on its hands when drawn up close', () => {
  const rig = smallRig(), f = rig.index.index_01_l, h = rig.index.hand_l;
  rig.reduced = true;                                    // (animated on the body's bones alone)
  rig.world[f][12] = 400; rig.world[f][13] = 300;        // (the finger's matrix another soldier's, far off)
  const rag = new Ragdoll(rig);
  rig.reduced = false;                                   // (drawn at full detail now)
  rag.apply(rig);
  const W = rig.world[f], H = rig.world[h];
  const d = Math.hypot(W[12] - H[12], W[13] - H[13], W[14] - H[14]);
  assert.ok(d < 0.1, `the finger ${d.toFixed(2)} m from its hand`);
});

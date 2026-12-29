// Where the governor settled, kept per device so the next session starts near it (a step below: the governor climbs
// back faster than it would find it, and a cold start is a dip). Keyed by what makes the numbers comparable: the
// device class, the GPU's name, the build. storage: anything with getItem / setItem (localStorage), failures ignored.

export function deviceProfile({ storage, key = 'quality.profile', id = '' } = {}) {
  const read = () => { try { return JSON.parse(storage?.getItem(key) || '{}'); } catch { return {}; } };
  return {
    load() { const all = read(); return all[id] || null; },
    save(state) {
      const all = read(); all[id] = { fps: Math.round(state.fps), gpu: state.gpu, cpu: state.cpu, ...(state.waits && Object.keys(state.waits).length ? { waits: state.waits } : {}), at: Date.now() };
      const ids = Object.keys(all).sort((a, b) => all[b].at - all[a].at).slice(0, 8);   // a few devices, the newest
      try { storage?.setItem(key, JSON.stringify(Object.fromEntries(ids.map((k) => [k, all[k]])))); } catch { /* full or blocked */ }
    },
  };
}

// The GPU's name where the browser gives it (WEBGL_debug_renderer_info, else the plain renderer string), asked once a context: Chrome has
// the answer from its graphics process, which on Direct3D waits for all that's queued at the card (~90 ms on a GTX 1080 kept busy)
const names = new WeakMap();
export function gpuString(gl) {
  let n = names.get(gl);
  if (n !== undefined) return n;
  try { const ext = gl.getExtension('WEBGL_debug_renderer_info'); n = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch { return ''; }
  if (n && !gl.isContextLost?.()) names.set(gl, n);   // (a lost one doesn't say)
  return n;
}
export const gpuName = (gl) => gpuString(gl).slice(0, 80);

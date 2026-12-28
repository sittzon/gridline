// The player's own maps on this server (server/own-maps.js): made in the level editor in their browser, kept there under their profile.
// Every request is signed for with the profile's key, as a join is (public/js/profile.js), so nobody else can list, open or change them.
//
//   ownMaps('list')                                  -> { ok, maps: [{ key, slug, name, time, shared, down }], each, stopped }
//   ownMaps('save', { slug, replace }, [map, project]) -> { ok, map }, or code 'exists' with the time to replace
//   ownMaps('share', { key, on: 1 | 0 })             -> { ok, map }: in everybody's list, or out of it
//   ownMaps('open', { key })                         -> { ok, bytes }: the project, as it was sent
//   ownMaps('remove', { key })                       -> as list
// and { ok: false, error } to show for whatever went wrong. sharedMaps(): everybody's, [{ key, name, by, tag, biome, size, flags }]
import { proofMessage } from '/shared/protocol.js';
import { profile } from './profile.js';

const b64u = (b) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function gzip(bytes) {   // (a browser without it sends them as they are: the server takes both)
  if (typeof CompressionStream === 'undefined') return bytes;
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

// the two in one body: u32 the map's length, the map, the project (server/own-maps.js parted)
async function together([map, project]) {
  const [a, b] = await Promise.all([gzip(map), gzip(project)]), out = new Uint8Array(4 + a.length + b.length);
  new DataView(out.buffer).setUint32(0, a.length, true); out.set(a, 4); out.set(b, 4 + a.length);
  return out;
}

export async function ownMaps(what, args = {}, files = null) {
  try {
    const c = await (await fetch('/api/maps/challenge', { cache: 'no-store', signal: AbortSignal.timeout(8000) })).json();
    if (!c.ok) return c;
    const pid = profile.ensure(), sig = b64u(await profile.sign(proofMessage(c.server, c.nonce)));
    const q = new URLSearchParams({ do: what, name: localStorage.getItem('bf.name') || '', ...Object.fromEntries(Object.entries(args).filter(([, v]) => v != null)) });
    const r = await fetch(`/api/maps?${q}`, { method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(90000), headers: { 'X-Gridline-Pid': pid, 'X-Gridline-Nonce': c.nonce, 'X-Gridline-Sig': sig }, body: files && await together(files) });
    if (what === 'open' && r.ok) return { ok: true, bytes: new Uint8Array(await r.arrayBuffer()) };
    return await r.json();
  } catch { return { ok: false, error: 'The server can’t be reached just now' }; }
}

export async function sharedMaps() {
  try { return (await (await fetch('/api/maps/shared', { cache: 'no-store', signal: AbortSignal.timeout(8000) })).json()).maps || []; } catch { return []; }
}

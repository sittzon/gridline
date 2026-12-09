// The game's test switches (?perf, ?frametest, ?telemetry=fast, ?hudlayers=0, ...): from the page's address, or - for
// the web app opened from a phone's home screen, which starts without an address of one's choosing and keeps storage
// of its own - from a saved setting, gl.dev.<name>, set in Web Inspector's console in that app (Develop > the phone >
// the app): localStorage['gl.dev.telemetry'] = 'fast', then reload; localStorage.removeItem('gl.dev.telemetry') to
// clear. A switch with no value is saved as '' (localStorage['gl.dev.frametest'] = ''). The address wins.
const Q = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

// the switch's value ('' when given without one), or null when it isn't set
export function devFlag(name) {
  if (Q?.has(name)) return Q.get(name);
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem('gl.dev.' + name); } catch { return null; }
}

export const hasDevFlag = (name) => devFlag(name) !== null;

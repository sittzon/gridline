// What device a player is on, from the facts the browser gives: the telemetry's batches carry them
// (public/js/telemetry.js `device()`), and so does C.HELLO (the history's sessions: server/history.js). One description
// for both, so a session in the history reads as the same device as its telemetry: npm run telemetry, the commanders.
//   d: { ua, touch (maxTouchPoints), cls ('phone' | 'tablet' | 'desktop', deviceClass), standalone, gpu, screen: [w, h], dpr }

// 'iPhone · iOS 26 · Safari (app) · Apple GPU · 390x844@3x'
export function deviceName(d) {
  const ua = d.ua || '';
  // Safari 26 on froze the OS version in the user agent (iPhone OS 18_7 on every later iOS): its own Version is the iOS one then
  const safariV = Number(/Version\/(\d+)/.exec(ua)?.[1] || 0);
  const os = /iPhone OS ([\d_]+)/.exec(ua)?.[1] ? (safariV >= 26 ? `iOS ${safariV}` : `iOS ${/iPhone OS ([\d_]+)/.exec(ua)[1].replace(/_/g, '.')}`)
    : /iPad|Macintosh/.test(ua) && d.touch > 1 ? `iPadOS ${/Version\/([\d.]+)/.exec(ua)?.[1] ?? ''}`.trim()
    : /Android ([\d.]+)/.exec(ua) ? `Android ${/Android ([\d.]+)/.exec(ua)[1]}` : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '?';
  const kind = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) || (/Macintosh/.test(ua) && d.touch > 1) ? 'iPad' : d.cls || '';
  const browser = /Electron\//.test(ua) ? 'desktop app' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '?';
  return `${kind} · ${os} · ${browser}${d.standalone ? ' (app)' : ''} · ${d.gpu || '?'} · ${d.screen?.join('x') ?? '?'}@${d.dpr}x`;
}

// phone, tablet or desktop: the device class the client worked out, else what the user agent says
export function deviceForm(d) {
  const ua = d.ua || '';
  if (d.cls === 'phone' || d.cls === 'tablet' || d.cls === 'desktop') return d.cls;
  if (/iPhone|Android.*Mobile/.test(ua)) return 'phone';
  if (/iPad|Android/.test(ua) || (/Macintosh/.test(ua) && d.touch > 1)) return 'tablet';
  return ua ? 'desktop' : null;
}

// The device facts a client sent (C.HELLO's trailing JSON), kept to the fields above and their sizes: it's the
// client's word, written to disk as it is. null when there's nothing usable.
export function cleanDevice(json) {
  let d;
  try { d = typeof json === 'string' ? JSON.parse(json) : json; } catch { return null; }
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const s = (v, n) => (typeof v === 'string' ? v.replace(/[\x00-\x1f\x7f]/g, '').slice(0, n) : '');
  const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? Math.round(v * 100) / 100 : 0);
  const out = {
    ua: s(d.ua, 400), touch: num(d.touch, 0, 64) | 0, cls: ['phone', 'tablet', 'desktop'].includes(d.cls) ? d.cls : '',
    standalone: d.standalone === true, gpu: s(d.gpu, 120), dpr: num(d.dpr, 0, 16),
    screen: Array.isArray(d.screen) && d.screen.length === 2 ? d.screen.map((v) => num(v, 0, 20000) | 0) : null,
  };
  return out.ua || out.cls ? out : null;
}

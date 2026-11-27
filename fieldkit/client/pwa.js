// The page side of the PWA: registering the service worker the static host builds, noticing a new build, and
// reloading onto one when the server says this client is out of date.

// Register the worker and check for a new build every `every` ms. onUpdate() runs when a new worker takes over a
// page that already had one (a deploy while it was open; not the first install): reload now, or tell the player.
export function registerWorker({ path = '/sw.js', every = 5 * 60 * 1000, onUpdate = null } = {}) {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register(path).then((reg) => { if (every) setInterval(() => reg.update().catch(() => {}), every); }).catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) onUpdate?.(); });
}

// The server runs a different version (a new build): fetch it and reload. The worker serves from its cache, so it is
// updated first (the new one installs, takes over, and its cache has the new build); the page reloads once it has,
// or after `timeout` ms regardless. A client newer than its server (the server not restarted yet) would reload for
// ever, so at most `maxTries` reloads a minute (counted in sessionStorage under `key`); past that onLimit() runs, the
// page reloads after `retryAfter` ms, and this returns false. Otherwise onStart() runs and it returns true.
export function reloadForUpdate({ key = 'engine.updateReload', maxTries = 2, retryAfter = 45000, timeout = 10000, onStart = null, onLimit = null } = {}) {
  let tries = [];
  try { tries = JSON.parse(sessionStorage.getItem(key) || '[]').filter((t) => Date.now() - t < 60000); } catch {}
  if (tries.length >= maxTries) {
    onLimit?.();
    setTimeout(() => { try { sessionStorage.removeItem(key); } catch {} location.reload(); }, retryAfter);
    return false;
  }
  try { sessionStorage.setItem(key, JSON.stringify([...tries, Date.now()])); } catch {}
  onStart?.();
  let done = false;
  const go = () => { if (!done) { done = true; location.reload(); } };
  if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
    navigator.serviceWorker.addEventListener('controllerchange', go);
    navigator.serviceWorker.getRegistration().then(async (reg) => {
      if (!reg) return go();
      try { await reg.update(); } catch {
        // the worker can't be updated (its script won't fetch: some embedded browsers never can), yet the server
        // just answered, so it is up: without this the old worker would serve the old build from its cache for ever
        await reg.unregister().catch(() => {});
        return go();
      }
      if (!reg.installing && !reg.waiting) go();   // nothing new to install: the cache already has this build
    }).catch(go);
    setTimeout(go, timeout);   // (an install that hangs)
  } else setTimeout(go, 300);
  return true;
}

// The browser's install prompt, held until the game shows its own install button: onAvailable(prompt) runs when it
// can be offered; calling prompt() shows it (once).
export function installPrompt(onAvailable) {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    let used = false;
    onAvailable(() => { if (used) return false; used = true; e.prompt(); return true; });
  });
}

// Gridline desktop: plays on the game's own server (server/index.js, run in an Electron utility process on a free
// loopback port) or connects to another Gridline server. It opens on the game's title from its own page host (home:
// the game's files, no game server behind them; the page sees gridlineApp.home and offers only JOIN SERVER, which
// opens the connect window); a server's own title has a Change server button.
//   npm start                      the title, no server yet
//   GRIDLINE_URL=http://host:8080  straight to that server
//   GRIDLINE_LAN=0 / 1             overrides Server > Allow LAN Players (on by default): whether the local server
//                                  listens on the network, so others can join it, or only on this computer
// Servers on the local network are found by themselves (discovery.cjs: a broadcast every 10 s, which every Gridline
// server that LAN players can join answers) and listed under Server > On the Network and in the connect window.
// Server > Connect to server… switches at any time; recent servers are kept in the user data folder (servers.json).
// Any of the server's env vars (BOTS, SEEDS, LEVEL, ...) pass through to the local one.
const { app, BrowserWindow, Menu, shell, utilityProcess, dialog, ipcMain, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const https = require('node:https');
const crypto = require('node:crypto');
const os = require('node:os');
const { startDiscovery } = require('./discovery.cjs');

// the game's files: beside this folder in a checkout, in the app's resources when packaged (pack.mjs stages them there)
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'game') : path.resolve(__dirname, '..');
const LOCAL = 'local';   // the server on this computer, as a choice

app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');   // the title's music plays at once

let server = null, localUrl = null, localPort = null, starting = null, win = null, connectWin = null, quitting = false, restarting = false;
let current = null;   // the origin the game window is on
let discovery = null;   // servers found on the network (discovery.cjs)
let homeUrl = null;   // the app's own page host (startHome)

// ---------------- remembered servers ----------------
const prefsFile = () => path.join(app.getPath('userData'), 'servers.json');
function readPrefs() {
  let p = {};
  try { p = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) || {}; } catch {}
  return { last: p.last || LOCAL, recent: Array.isArray(p.recent) ? p.recent.filter((u) => typeof u === 'string') : [], lan: p.lan !== false };
}
function writePrefs(p) { try { fs.mkdirSync(path.dirname(prefsFile()), { recursive: true }); fs.writeFileSync(prefsFile(), JSON.stringify(p, null, 2)); } catch {} }
function remember(choice) {
  const p = readPrefs();
  p.last = choice;
  if (choice !== LOCAL) p.recent = [choice, ...p.recent.filter((u) => u !== choice)].slice(0, 8);
  writePrefs(p);
  buildMenu();
}

// LAN players: the setting (default on), unless GRIDLINE_LAN pins it
const lanForced = () => (process.env.GRIDLINE_LAN === '0' ? false : process.env.GRIDLINE_LAN === '1' ? true : null);
const lanAllowed = () => lanForced() ?? readPrefs().lan;
// where others on the network reach the local server: http://<this machine's LAN address>:<port>
function lanUrls() {
  if (!localPort || !lanAllowed()) return [];
  // the machine's own network cards first: virtual machines' and containers' bridges aren't where friends are
  const all = Object.entries(os.networkInterfaces()).flatMap(([name, as]) => (as || []).map((a) => ({ name, ...a })))
    .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'));
  const virtual = /^(bridge|vnic|vmnet|vboxnet|utun|docker|br-|veth|virbr|tap|tun|vEthernet|VirtualBox|VMware)/i;
  const real = all.filter((a) => !virtual.test(a.name));
  return (real.length ? real : all).map((a) => `http://${a.address}:${localPort}`);
}

async function setLan(on) {
  if (lanForced() !== null) return;
  const p = readPrefs();
  if (p.lan === on) return;
  p.lan = on; writePrefs(p);
  // the server binds its address once: restart it if it runs (players on it reconnect to the new one)
  if (server) {
    const playing = current === localUrl;
    restarting = true;
    await new Promise((r) => { server.once('exit', r); server.kill(); });
    restarting = false;
    if (playing) await goFromMenu(LOCAL);
  }
  buildMenu();
  connectWin?.webContents.send('gl:changed');
}

// "example.com", "192.168.1.5:8080", "https://game.example.com/" -> an origin; a bare host gets :8080 (the server's default)
function normalise(input) {
  let s = String(input || '').trim();
  if (!s) throw new Error('Type a server address');
  if (!/^https?:\/\//i.test(s)) {
    s = `http://${s}`;
    const u = new URL(s);
    if (!u.port) u.port = '8080';
    return u.origin;
  }
  return new URL(s).origin;
}

// ---------------- the local server ----------------
// `want` if nothing holds it, else a free one. Tried on every address the server will use: the one it listens on
// (HOST) and loopback, where the window reaches it. On macOS 127.0.0.1:8080 binds even while another server holds
// *:8080 (a dev server left running), so testing loopback alone picked a taken port and the server then died on it.
function canListen(port, host) {
  return new Promise((done) => {
    const s = net.createServer();
    s.once('error', () => done(0));
    s.listen(port, host, () => { const p = s.address().port; s.close(() => done(p)); });
  });
}
async function freePort(want, host = '127.0.0.1') {
  const hosts = [...new Set([host, '127.0.0.1'])];
  const free = async (p) => { for (const h of hosts) if (!(await canListen(p, h))) return false; return true; };
  if (await free(want)) return want;
  for (let i = 0; i < 10; i++) { const p = await canListen(0, host); if (p && await free(p)) return p; }
  throw new Error('no free port for the local server');
}

// GET /healthz: the server is up (any Gridline server answers it)
function healthy(url, timeout = 1000) {
  return new Promise((done) => {
    const req = (url.startsWith('https:') ? https : http).get(`${url}/healthz`, (res) => { res.resume(); done(res.statusCode === 200); });
    req.on('error', () => done(false));
    req.setTimeout(timeout, () => { req.destroy(); done(false); });
  });
}

function startLocal() {
  if (localUrl) return Promise.resolve(localUrl);
  return starting ??= (async () => {
    const host = lanAllowed() ? '0.0.0.0' : '127.0.0.1';
    const port = await freePort(Number(process.env.PORT) || 8080, host);
    // the app bundle may not be writable: what the server writes goes to the user's data folder. The compressed copies
    // of the static files stay in the game's .static-cache: a checkout's own, or filled by pack.mjs when packaging.
    const data = app.getPath('userData');
    const env = {
      ...process.env,
      PORT: String(port),
      HOST: host,
      TELEMETRY_DIR: process.env.TELEMETRY_DIR || path.join(data, 'telemetry'),
      HISTORY_DIR: process.env.HISTORY_DIR || path.join(data, 'history'),
      PROFILES_DIR: process.env.PROFILES_DIR || path.join(data, 'profiles'),
      ADMIN_TOKEN: process.env.ADMIN_TOKEN || crypto.randomBytes(24).toString('hex'),
      SERVER_NAME: process.env.SERVER_NAME || computerName(),   // what others' apps list it as (server/discovery.js)
    };
    server = utilityProcess.fork(path.join(ROOT, 'server', 'index.js'), [], {
      env, cwd: ROOT, stdio: 'pipe', serviceName: 'Gridline server', execArgv: ['--max-semi-space-size=16'],
    });
    server.stdout.on('data', (b) => process.stdout.write(`[server] ${b}`));
    server.stderr.on('data', (b) => process.stderr.write(`[server] ${b}`));
    server.on('exit', (code) => {
      const wasPlaying = current === localUrl;
      server = null; localUrl = null; localPort = null; starting = null;
      buildMenu();
      if (quitting || restarting || !wasPlaying) return;
      dialog.showErrorBox('Gridline', `The game server on this computer stopped (exit code ${code}). See the terminal for its log.`);
      goHome();
    });
    const url = `http://127.0.0.1:${port}`;
    try {
      for (let i = 0; i < 1200; i++) {   // the first map is built (and any changed files compressed) before it listens
        if (await healthy(url)) { localPort = port; localUrl = url; buildMenu(); return url; }
        if (!server) throw new Error('it exited before it listened');
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('it did not answer within 2 minutes');
    } catch (e) { server?.kill(); starting = null; throw e; }
  })();
}

// the computer's own name as its owner set it ("Magnus's MacBook Pro"); elsewhere the server takes the host name
function computerName() {
  if (process.platform !== 'darwin') return '';
  try { return require('node:child_process').execFileSync('scutil', ['--get', 'ComputerName'], { encoding: 'utf8', timeout: 2000 }).trim(); } catch { return ''; }
}

function stopLocal() { server?.kill(); }

// ---------------- home: the game's page with no server behind it ----------------
// The game's static files from this process, on loopback (a port of its own, the same every launch where it's free,
// so the page's saved settings stay put); /api, /healthz, /maps and the socket get nothing, so the page draws the
// offline title. No service worker: one registered here would answer for a server later run on this origin.
async function startHome() {
  const { pathToFileURL } = require('node:url');
  const { createStaticHost } = await import(pathToFileURL(path.join(ROOT, 'fieldkit', 'server', 'static.js')).href);
  const { STATIC_MOUNTS, STATIC_DERIVE } = await import(pathToFileURL(path.join(ROOT, 'server', 'static-files.js')).href);
  const statics = createStaticHost({ mounts: STATIC_MOUNTS, derive: STATIC_DERIVE, dev: true, log: () => {} });
  const port = await freePort(47081);
  const host = http.createServer((req, res) => {
    let p;
    try { p = new URL(req.url, 'http://x').pathname; } catch { res.writeHead(400); return res.end(); }
    if (/^\/(api|healthz|maps|ws|sw\.js)\b/.test(p)) { res.writeHead(404); return res.end(); }
    statics.serve(req, res, p);
  });
  await new Promise((r) => host.listen(port, '127.0.0.1', r));
  homeUrl = `http://127.0.0.1:${port}`;
}

// ---------------- windows ----------------
function showGame(url, hash = '') {
  current = url;
  if (!win) {
    win = new BrowserWindow({
      width: 1600, height: 900, minWidth: 960, minHeight: 540,
      backgroundColor: '#11140f', title: 'Gridline', show: false,
      webPreferences: {
        contextIsolation: true, sandbox: true, spellcheck: false,
        preload: path.join(__dirname, 'game-preload.cjs'), additionalArguments: [`--gl-home=${homeUrl}`],
      },
    });
    win.once('ready-to-show', () => win.show());
    // links out of the game open in the system browser, not a new Electron window
    win.webContents.setWindowOpenHandler(({ url: u }) => { shell.openExternal(u); return { action: 'deny' }; });
    win.webContents.on('will-navigate', (e, u) => { if (!current || new URL(u).origin !== current) { e.preventDefault(); shell.openExternal(u); } });
    win.webContents.on('did-fail-load', (_e, code, desc, u, main) => {
      if (main && code !== -3) { dialog.showErrorBox('Gridline', `Couldn't load ${u}: ${desc}`); goHome(); }
    });
    win.on('closed', () => { win = null; current = null; if (!connectWin) app.quit(); });
  }
  win.loadURL(url + hash);
  win.setTitle(url === homeUrl ? 'Gridline' : `Gridline — ${url === localUrl ? 'this computer' : url}`);
  if (url !== localUrl) stopLocal();   // nobody plays on it now
  buildMenu();
}

function openConnect() {
  if (connectWin) { connectWin.focus(); return; }
  connectWin = new BrowserWindow({
    width: 480, height: 640, resizable: false, minimizable: false, fullscreenable: false,
    parent: win || undefined, modal: !!win, title: 'Connect to server', backgroundColor: '#11140f', show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'connect-preload.cjs') },
  });
  connectWin.once('ready-to-show', () => connectWin.show());
  connectWin.on('closed', () => { connectWin = null; if (!win) app.quit(); });
  connectWin.loadFile(path.join(__dirname, 'connect.html'));
  discovery?.scan();   // fresh answers while the window comes up
}

// The player's profile (docs/profile-plan.md): one for every server this app opens, kept in the user data folder
// (profile.json, sealed with the system's keychain where there is one). It is a profile code (shared/profile-code.js),
// and its key is made from the code. A page gets the public key and signatures (game-preload.cjs gridlineApp.profile);
// only the app's own pages - its home and the server on this computer - may see the code, use another or make a new
// one. Earlier keys (a replaced code, a profile from before codes) are kept to hand their records on (moves).
let codeLib = null;   // shared/profile-code.js, loaded as the app starts (an ES module)
let profileState = null, profileKeys = null;
const PKCS8 = Buffer.from('302e020100300506032b657004220420', 'hex');
const keyOf = (seed) => { const key = crypto.createPrivateKey({ key: Buffer.concat([PKCS8, Buffer.from(seed)]), format: 'der', type: 'pkcs8' }); return { key, pid: crypto.createPublicKey(key).export({ format: 'jwk' }).x }; };
const profileFile = () => path.join(app.getPath('userData'), 'profile.json');
function saveProfile(st) {
  const raw = JSON.stringify(st), sealed = safeStorage.isEncryptionAvailable();
  fs.writeFileSync(profileFile() + '.tmp', JSON.stringify(sealed ? { sealed: 2, data: safeStorage.encryptString(raw).toString('base64') } : { data: raw }), { mode: 0o600 });
  fs.renameSync(profileFile() + '.tmp', profileFile());
}
function profile() {
  if (profileKeys) return profileKeys;
  let st = null;
  try {
    const j = JSON.parse(fs.readFileSync(profileFile(), 'utf8'));
    if (j.seed) st = { old: [Buffer.from(j.sealed ? safeStorage.decryptString(Buffer.from(j.seed, 'base64')) : j.seed, 'base64').toString('base64url')] };   // (from before codes)
    else st = JSON.parse(j.sealed ? safeStorage.decryptString(Buffer.from(j.data, 'base64')) : j.data);
  } catch { /* none yet */ }
  if (!st?.code || !codeLib.normalCode(st.code)) { st = { code: codeLib.newCode(), old: st?.old || [] }; saveProfile(st); }
  profileState = st;
  const me = keyOf(codeLib.seedOf(st.code));
  const moves = (st.old || []).slice(0, 3).map((s) => ({ from: keyOf(Buffer.from(s, 'base64url')).pid, sig: new Uint8Array(crypto.sign(null, Buffer.from(`gridline-move\n${me.pid}`), keyOf(Buffer.from(s, 'base64url')).key)) }));
  return (profileKeys = { ...me, moves });
}
// a page the app itself serves: its home, or the server on this computer
const trusted = (e) => { try { const o = new URL(e.senderFrame.url).origin; return o === homeUrl || (!!localUrl && o === new URL(localUrl).origin); } catch { return false; } };
ipcMain.on('gl:profile-key', (e) => {
  try { const k = profile(); e.returnValue = { pid: k.pid, moves: k.moves, trusted: trusted(e) }; }
  catch (err) { console.warn(`[app] profile: ${err.message}`); e.returnValue = { pid: '', moves: [], trusted: false }; }
});
ipcMain.handle('gl:profile-sign', (_e, msg) => new Uint8Array(crypto.sign(null, Buffer.from(msg), profile().key)));
ipcMain.handle('gl:profile-code', (e) => (trusted(e) ? (profile(), profileState.code) : null));
ipcMain.handle('gl:profile-use', (e, text) => {
  const code = trusted(e) && codeLib.normalCode(text);
  if (!code) return false;
  profile();
  if (code !== profileState.code) { saveProfile({ code, old: [] }); profileKeys = null; }   // (this app's profile until now stays its own)
  return true;
});
ipcMain.handle('gl:profile-renew', (e) => {
  if (!trusted(e)) return false;
  profile();
  const was = codeLib.seedOf(profileState.code);
  saveProfile({ code: codeLib.newCode(), old: [Buffer.from(was).toString('base64url'), ...(profileState.old || [])].slice(0, 3) });
  profileKeys = null;
  return true;
});

// connect.html asks through connect-preload.cjs
// Friends on the network (docs/profile-plan.md step 5): every LAN_EVERY ms, each Gridline server found on the network -
// and the one on this computer while it runs - is asked which of this profile's friends are on it (server/index.js
// /api/presence: a challenge, signed as a join is; it answers only for mutual friends who aren't hidden). Shown in the
// connect window beside each server and on the app's own pages' Friends box, with a way to go there.
const LAN_EVERY = 15000;
let lanFriends = [], lanTimer = null, protoLib = null;   // [{ url, name, friends: [{ name, tag, on, matchName, team, squad }] }]
async function askFor(url, name) {
  try {
    const ch = await (await fetch(`${url}/api/presence/challenge`, { signal: AbortSignal.timeout(3000) })).json();
    if (typeof ch?.server !== 'string' || typeof ch?.nonce !== 'string') return null;
    const sig = crypto.sign(null, Buffer.from(protoLib.proofMessage(ch.server, ch.nonce)), profile().key).toString('base64url');
    const r = await fetch(`${url}/api/presence`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pid: profile().pid, nonce: ch.nonce, sig }), signal: AbortSignal.timeout(3000) });
    if (!r.ok) return null;
    const j = await r.json();
    return { url, name, friends: Array.isArray(j?.friends) ? j.friends.slice(0, 50) : [] };
  } catch { return null; }
}
async function pollLanFriends() {
  if (!protoLib || !codeLib) return;
  const targets = (discovery?.list() ?? []).map((f) => [f.url, f.name]);
  if (localUrl) targets.push([localUrl, 'This computer']);
  const got = (await Promise.all(targets.map(([u, n]) => askFor(u, n)))).filter(Boolean);
  const before = JSON.stringify(lanFriends);
  lanFriends = got;
  if (JSON.stringify(lanFriends) !== before) connectWin?.webContents.send('gl:changed');
}
ipcMain.handle('gl:lan-friends', (e) => (trusted(e) ? lanFriends.filter((s) => s.friends.length) : []));
ipcMain.handle('gl:go', async (e, url) => {   // (an app page's Go: to a server on the network a friend is on)
  if (!trusted(e)) return { ok: false };
  try { await go(normalise(String(url))); return { ok: true }; } catch (err) { return { ok: false, error: err.message }; }
});

ipcMain.handle('gl:servers', () => ({ ...readPrefs(), found: (discovery?.list() ?? []).map((f) => ({ ...f, friends: lanFriends.find((s) => s.url === f.url)?.friends ?? [] })), lan: lanAllowed(), lanLocked: lanForced() !== null, lanUrls: lanUrls(), current: current === localUrl ? LOCAL : current }));
ipcMain.handle('gl:lan', (_e, on) => setLan(!!on));
ipcMain.handle('gl:open-connect', () => openConnect());
// home's PLAY LOCALLY: the server on this computer, its page opening straight on the match list (#play)
// (musicAt: where the home page's score is, so the next page carries it on rather than starting it again)
ipcMain.handle('gl:play-local', async (_e, musicAt) => {
  const m = Number(musicAt) > 0 && Number(musicAt) < 3600 ? `&m=${Number(musicAt).toFixed(3)},${Date.now()}` : '';
  try { await go(LOCAL, '#play' + m); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('gl:forget', (_e, u) => { const p = readPrefs(); p.recent = p.recent.filter((r) => r !== u); writePrefs(p); buildMenu(); return p; });
ipcMain.handle('gl:connect', async (_e, input) => {
  try { await go(input === LOCAL ? LOCAL : normalise(input)); connectWin?.close(); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});

async function go(choice, hash = '') {
  let url;
  if (choice === LOCAL) {
    try { url = await startLocal(); } catch (e) { throw new Error(`Couldn't start the server on this computer: ${e.message}`); }
  } else {
    if (!(await healthy(choice, 4000))) throw new Error(`No Gridline server answers at ${choice}`);
    url = choice;
  }
  remember(choice);
  showGame(url, hash);
}

// from the menu: errors as a dialog
const goFromMenu = (choice) => go(choice).catch((e) => { dialog.showErrorBox('Gridline', e.message); });

// back to the app's own title (no server)
function goHome() { connectWin?.close(); showGame(homeUrl); }

function buildMenu() {
  const mac = process.platform === 'darwin';
  const { recent } = readPrefs();
  const lanAt = lanUrls();
  const found = discovery?.list() ?? [];
  const players = (f) => `${f.humans} ${f.humans === 1 ? 'player' : 'players'}`;
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: 'Server', submenu: [
      { label: 'Play on This Computer', accelerator: 'CmdOrCtrl+L', click: () => goFromMenu(LOCAL) },
      { label: 'Connect to Server…', accelerator: 'CmdOrCtrl+K', click: openConnect },
      { label: 'Disconnect', enabled: !!current && current !== homeUrl, click: goHome },
      { type: 'separator' },
      { label: 'Allow LAN Players', type: 'checkbox', checked: lanAllowed(), enabled: lanForced() === null,
        toolTip: 'Others on your network can join the game on this computer', click: (item) => setLan(item.checked) },
      ...lanAt.map((u) => ({ label: `Others join at ${u}`, enabled: false })),
      { type: 'separator' },
      { label: found.length ? 'On the Network' : 'On the Network: none found yet', enabled: false },
      ...found.map((f) => ({ label: `${f.name}  —  ${f.map || 'Gridline'} · ${players(f)}`, sublabel: f.url, type: 'checkbox', checked: current === f.url, click: () => goFromMenu(f.url) })),
      ...(recent.length ? [{ type: 'separator' }, { label: 'Recent', enabled: false }, ...recent.map((u) => ({ label: u, click: () => goFromMenu(u) }))] : []),
      ...(mac ? [] : [{ type: 'separator' }, { role: 'quit' }]),
    ] },
    { label: 'View', submenu: [
      { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' }, { type: 'separator' },
      { role: 'togglefullscreen', accelerator: mac ? 'Ctrl+Cmd+F' : 'F11' },
    ] },
    { role: 'windowMenu' },
  ]));
}

app.whenReady().then(async () => {
  codeLib = await import(require('node:url').pathToFileURL(path.join(ROOT, 'shared', 'profile-code.js')).href);   // (the profile code: one format everywhere)
  protoLib = await import(require('node:url').pathToFileURL(path.join(ROOT, 'shared', 'protocol.js')).href);   // (proofMessage: presence on the network)
  lanTimer = setInterval(pollLanFriends, LAN_EVERY); setTimeout(pollLanFriends, 3000);
  // our own local server answers too: leave it out (it's "Play on This Computer")
  const own = (addr) => addr === '127.0.0.1' || Object.values(os.networkInterfaces()).flat().some((a) => a && a.address === addr);
  discovery = startDiscovery({
    isOwn: (addr, port) => port === localPort && own(addr),
    onChange: () => { buildMenu(); connectWin?.webContents.send('gl:changed'); },
  });
  await startHome();
  buildMenu();
  // the title from home, or straight to GRIDLINE_URL's server
  let first = null;
  if (process.env.GRIDLINE_URL) { try { first = normalise(process.env.GRIDLINE_URL); } catch {} }
  if (first) { try { await go(first); } catch (e) { dialog.showErrorBox('Gridline', e.message); goHome(); } }
  else goHome();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) showGame(current || homeUrl); });
});

app.on('window-all-closed', () => app.quit());   // the game window is the app: closing it quits, on macOS too
app.on('before-quit', () => { quitting = true; discovery?.stop(); stopLocal(); });

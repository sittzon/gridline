// The Profile card (docs/profile-plan.md): on the title (#profileBox) and in the pause menu's Profile tab. It says who
// the player is here and what this server has kept of them, in plain words: their record on this server, and that
// each server keeps its own (/api/profile: server/profiles.js, the totals of their finished sessions). And their
// profile code (shared/profile-code.js): hidden until revealed, copied, carried to another device by a QR code
// (#profile=<code> on this server's address - its LAN address when this page is on the server's own machine), another
// device's code used here, or a new code made (the old one then stops working on each server once this device plays
// there). In the desktop app the code is the app's own, shown only on its own pages (public/js/profile.js canSeeCode).
import { profile } from './profile.js';
import { drawQr } from '/fieldkit/client/qr.js';
import { levelLabel } from '/shared/levels.js';

const CLASSES = ['Rifleman', 'Medic', 'Engineer'];
const COUNT_NAMES = { heads: 'Headshots', knife: 'Knife kills', vehicles: 'Vehicles destroyed', revives: 'Revives', healed: 'Health given', repaired: 'Repairs', resupplies: 'Ammo given', spots: 'Spots', masts: 'Masts toppled' };
const mapName = (k) => { try { return levelLabel(/^\d+$/.test(k) ? Number(k) : k); } catch { return String(k); } };

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let last = { at: 0, data: null };
const ui = { reveal: false, qr: false, use: false, renew: false, msg: '' };   // shared by the title's card and the menu's
let current = { name: '', home: false };

async function fetchRecord(pid, fresh = false) {
  if (!fresh && Date.now() - last.at < 20000 && last.pid === pid) return last.data;
  try {
    const r = await fetch(`/api/profile?pid=${encodeURIComponent(pid)}`, { cache: 'no-store' });
    const data = r.ok ? await r.json() : null;
    last = { at: Date.now(), pid, data };
    return data;
  } catch { return null; }
}
const loopback = () => /^(localhost|127\.|\[::1\]$)/.test(location.hostname);

// home: the desktop app's own title, with no server behind it
export async function renderProfileCards(name, { home = false, fresh = false } = {}) {
  current = { name, home };
  const cards = document.querySelectorAll('.profileCard');
  if (!cards.length) return;
  const pid = profile.ensure(), where = profile.app ? 'this app' : 'this browser';
  const head = `<div class="pcName">${esc(name || 'Soldier')}<span class="pcTag">·${esc(profile.tag)}</span></div>`;
  for (const c of cards) if (!c.innerHTML) c.innerHTML = `${head}<p class="note">…</p>`;
  const data = home ? null : await fetchRecord(pid, fresh), rec = data?.record;
  let body;
  if (home) body = '<p class="note">Play on a server to start your record there.</p>';
  else if (!data) body = '<p class="note">This server didn’t answer.</p>';
  else if (!data.kept) body = '<p class="note">This server doesn’t keep players’ records.</p>';
  else if (!rec || !rec.sessions) body = '<p class="note">Your record on this server starts with your first match.</p>';
  else {
    const kd = rec.deaths ? (rec.kills / rec.deaths).toFixed(2) : String(rec.kills);
    const since = new Date(rec.first).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const row = (k, v) => `<div class="pcRow"><span>${k}</span><b>${v}</b></div>`;
    const S = rec.standing;
    body = (S ? `<div class="pcLevel"><span class="lv">${S.level}</span>${esc(S.rank)}</div><div class="pcBar"><i style="width:${Math.round(S.into * 100)}%"></i></div><p class="note">${S.xp.toLocaleString()} XP · ${(S.to - S.xp).toLocaleString()} to level ${S.level + 1}</p>` : '')
      + '<div class="sect">On this server</div>'
      + row('Rounds', `${rec.rounds} · ${rec.wins} won · ${rec.losses} lost`)
      + row('Kills / deaths', `${rec.kills} / ${rec.deaths} · ${kd}`)
      + row('Score', `${rec.score} · best round ${rec.best?.score ?? 0}`)
      + row('Flags captured', rec.captures ?? 0)
      + row('Medals', rec.medals)
      + row('Played', `${rec.hours} h since ${since}`);
    // the career: how long as each class, the maps played most, what else they've done, their bests
    const cs = rec.classSecs || [], csum = cs.reduce((a, b) => a + b, 0);
    if (csum > 0) body += '<div class="sect">Classes</div>' + CLASSES.map((c, i) => row(c, `${Math.round((cs[i] || 0) / 360) / 10} h · ${Math.round(100 * (cs[i] || 0) / csum)}%`)).join('');
    const maps = Object.entries(rec.levels || {}).sort((a, b) => b[1] - a[1]).slice(0, 5);
    if (maps.length) body += '<div class="sect">Maps</div>' + maps.map(([k, n]) => row(esc(mapName(k)), `${n} round${n === 1 ? '' : 's'}`)).join('');
    const counts = Object.entries(rec.counts || {}).filter(([k, v]) => v > 0 && COUNT_NAMES[k]);
    if (counts.length) body += '<div class="sect">Service</div>' + counts.map(([k, v]) => row(COUNT_NAMES[k], v.toLocaleString())).join('');
    const b = rec.best || {};
    body += '<div class="sect">Bests</div>' + row('Round score', b.score || 0) + row('Kills in a round', b.kills || 0)
      + (b.longest ? row('Longest kill', `${Math.round(b.longest)} m`) : '') + (b.streak ? row('Kills in one life', b.streak) : '');
  }
  const code = await codeSection(data, home);
  const foot = `<p class="note">Your profile is kept in ${where}. Each server keeps its own record of you.</p>`;
  for (const c of cards) {
    c.innerHTML = head + body + code + foot;
    wire(c);
  }
}

async function codeSection(data, home) {
  if (!profile.canSeeCode) return '<div class="sect">Profile code</div><p class="note">Your profile code is on the app’s home screen, under Profile.</p>';
  const code = await profile.code();
  const shown = ui.reveal ? esc(code) : '••••-••••-••••-••';
  let out = '<div class="sect">Profile code</div>'
    + `<div class="pcCode"><code>${shown}</code><button class="ghost" data-act="reveal">${ui.reveal ? 'Hide' : 'Reveal'}</button><button class="ghost" data-act="copy">Copy</button></div>`
    + '<p class="note">Enter it on another device or server to play as yourself there. Keep it private: anyone with it can play as you.</p>';
  if (!home) {
    out += '<div class="pcActs"><button class="ghost" data-act="qr">Play on another device</button></div>';
    if (ui.qr) {
      const base = loopback() ? data?.lan?.[0]?.url : location.origin;
      out += base
        ? `<div class="pcQr"><canvas data-qr="${esc(`${base}/#profile=${code}`)}"></canvas><p class="note">Scan this with the other device’s camera: the game opens there as you. No camera? Type your code into its Profile card.</p></div>`
        : '<p class="note">Another device can’t reach this server: it only listens on this computer. Allow LAN players to play from another device.</p>';
    }
  }
  out += '<div class="pcActs"><button class="ghost" data-act="use">Use a code</button><button class="ghost" data-act="renew">New code</button></div>';
  if (ui.use) out += '<div class="pcUse"><input data-in="code" placeholder="XXXX-XXXX-XXXX-XX" autocomplete="off" spellcheck="false" maxlength="24"><button class="primary" data-act="useGo">Use</button></div><p class="note">This device will play as that profile from your next join.</p>';
  if (ui.renew) out += '<p class="note">Your old code stops working on each server the next time you play there from this device. Make a new code?</p><div class="pcActs"><button class="primary" data-act="renewGo">Yes, new code</button><button class="ghost" data-act="renewNo">Cancel</button></div>';
  if (ui.msg) out += `<p class="note pcMsg">${esc(ui.msg)}</p>`;
  return out;
}

function wire(card) {
  for (const cv of card.querySelectorAll('canvas[data-qr]')) { try { drawQr(cv, cv.dataset.qr, 4); } catch { cv.replaceWith('The address is too long for a QR code.'); } }
  for (const b of card.querySelectorAll('[data-act]')) b.addEventListener('click', (e) => { e.preventDefault(); act(b.dataset.act, card); });
  const input = card.querySelector('[data-in="code"]');
  input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); act('useGo', card); } e.stopPropagation(); });
}

// Copy text in the tap that asked for it, the old way: a selected text field and the browser's own copy command. It
// works where navigator.clipboard doesn't - a page over plain http (a LAN game: the clipboard API is for secure pages
// only) and iPhones - and leaves the page as it was. -> false if the browser refused
function copyNow(text) {
  const t = document.createElement('textarea');
  t.value = text; t.readOnly = true;
  t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';   // (16px: iOS doesn't zoom to it)
  document.body.append(t);
  let ok = false;
  try { t.focus(); t.select(); t.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

// the title's "Played before?": the card open at its code entry
export function openCodeEntry() { ui.use = true; ui.renew = false; ui.msg = ''; }

async function act(what, card) {
  const redraw = (fresh = false) => renderProfileCards(current.name, { home: current.home, fresh });
  ui.msg = '';
  if (what === 'reveal') ui.reveal = !ui.reveal;
  else if (what === 'qr') ui.qr = !ui.qr;
  else if (what === 'use') { ui.use = !ui.use; ui.renew = false; }
  else if (what === 'renew') { ui.renew = !ui.renew; ui.use = false; }
  else if (what === 'renewNo') ui.renew = false;
  else if (what === 'copy') {
    // (copied in the tap itself: Safari refuses a copy made after waiting on anything. A browser's code is at hand; the
    // app's is asked for, and the app's pages are allowed the clipboard anyway)
    const code = profile.app ? await profile.code() : profile.load().code;
    if (copyNow(code)) ui.msg = 'Copied.';
    else {
      try { await navigator.clipboard.writeText(code); ui.msg = 'Copied.'; }
      catch { ui.reveal = true; ui.msg = 'This browser won’t let the page copy: press and hold the code above to copy it.'; }
    }
  } else if (what === 'useGo') {
    const text = card.querySelector('[data-in="code"]')?.value ?? '';
    if (await profile.use(text)) { ui.use = false; ui.reveal = false; ui.qr = false; ui.msg = 'Done: you’ll play as that profile from your next join.'; return redraw(true); }
    ui.msg = 'That isn’t a profile code: check it for typos.';
  } else if (what === 'renewGo') {
    if (await profile.renew()) { ui.renew = false; ui.reveal = true; ui.qr = false; ui.msg = 'Your new code is above. Note it down.'; return redraw(true); }
    ui.msg = 'Couldn’t make a new code here.';
  }
  return redraw();
}

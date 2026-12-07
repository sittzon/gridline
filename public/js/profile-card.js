// The Profile card (docs/profile-plan.md): on the title (#profileBox) and in the pause menu's Profile tab. It says who
// the player is here and what this server has kept of them, in plain words: their record on this server, and that
// each server keeps its own (/api/profile: server/profiles.js, the totals of their finished sessions).
import { profile } from './profile.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let last = { at: 0, data: null };

async function fetchRecord(pid) {
  if (Date.now() - last.at < 20000 && last.pid === pid) return last.data;
  try {
    const r = await fetch(`/api/profile?pid=${encodeURIComponent(pid)}`, { cache: 'no-store' });
    const data = r.ok ? await r.json() : null;
    last = { at: Date.now(), pid, data };
    return data;
  } catch { return null; }
}

// home: the desktop app's own title, with no server behind it
export async function renderProfileCards(name, { home = false } = {}) {
  const cards = document.querySelectorAll('.profileCard');
  if (!cards.length) return;
  const pid = profile.ensure(), where = profile.app ? 'this app' : 'this browser';
  const head = `<div class="pcName">${esc(name || 'Soldier')}<span class="pcTag">·${esc(profile.tag)}</span></div>`;
  const foot = `<p class="note">Your profile is kept in ${where}. Each server keeps its own record of you.</p>`;
  if (home) { for (const c of cards) c.innerHTML = `${head}<p class="note">Play on a server to start your record there.</p>${foot}`; return; }
  for (const c of cards) if (!c.innerHTML) c.innerHTML = `${head}<p class="note">…</p>`;
  const data = await fetchRecord(pid), rec = data?.record;
  let body;
  if (!data) body = '<p class="note">This server didn’t answer.</p>';
  else if (!data.kept) body = '<p class="note">This server doesn’t keep players’ records.</p>';
  else if (!rec || !rec.sessions) body = '<p class="note">Your record on this server starts with your first match.</p>';
  else {
    const kd = rec.deaths ? (rec.kills / rec.deaths).toFixed(2) : String(rec.kills);
    const since = new Date(rec.first).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
    const row = (k, v) => `<div class="pcRow"><span>${k}</span><b>${v}</b></div>`;
    body = '<div class="sect">On this server</div>'
      + row('Rounds', `${rec.rounds} · ${rec.wins} won · ${rec.losses} lost`)
      + row('Kills / deaths', `${rec.kills} / ${rec.deaths} · ${kd}`)
      + row('Score', `${rec.score} · best round ${rec.best?.score ?? 0}`)
      + row('Flags captured', rec.captures ?? 0)
      + row('Medals', rec.medals)
      + row('Played', `${rec.hours} h since ${since}`);
  }
  for (const c of cards) c.innerHTML = head + body + foot;
}

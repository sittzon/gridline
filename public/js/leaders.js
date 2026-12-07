// The leaderboards (docs/profile-plan.md step 4; the server's half is server/leaders.js): the title's Leaderboards
// box and the pause menu's Ranks tab. Who (everyone here, or the player's friends), when (this week, this season,
// all time), what by (XP, score per hour, win rate, K/D, kills), and optionally one map or one class. The player's own
// row is marked, and shown under the list if they're further down. Each server ranks only those it has seen.
import { levelLabel } from '/shared/levels.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SORTS = { xp: 'XP', sph: 'Score per hour', win: 'Win rate', kd: 'K/D', kills: 'Kills' };
const WHEN = { week: 'This week', season: 'This season', all: 'All time' };
const CLASSES = ['Rifleman', 'Medic', 'Engineer'];
const mapName = (k) => { try { return levelLabel(/^\d+$/.test(k) ? Number(k) : k); } catch { return String(k); } };

export class LeadersUI {
  // pid(): the player's key; friends(): their friends' keys (public/js/friends.js)
  constructor({ pid, friends }) {
    this.pid = pid; this.friends = friends;
    this.q = { who: 'all', board: 'week', sort: 'xp', map: '', cls: '' };
    try { Object.assign(this.q, JSON.parse(localStorage.getItem('gl.leaders') || '{}')); } catch { /* defaults */ }
    this.data = null; this.loading = false; this.at = 0;
  }
  async load(force = false) {
    if (this.loading || (!force && Date.now() - this.at < 15000 && this.data)) return this.render();
    this.loading = true; this.render();
    const q = this.q, params = new URLSearchParams({ board: q.board, sort: q.sort, pid: this.pid() });
    if (q.map) params.set('map', q.map);
    if (q.cls !== '') params.set('cls', q.cls);
    if (q.who === 'friends') params.set('pids', this.friends().join(',') || '-');
    try { const r = await fetch(`/api/leaders?${params}`, { cache: 'no-store' }); this.data = r.ok ? await r.json() : null; }
    catch { this.data = null; }
    this.loading = false; this.at = Date.now();
    this.render();
  }
  render() {
    const html = this.html();
    for (const c of document.querySelectorAll('.leadersCard')) { c.innerHTML = html; this.wire(c); }
  }
  html() {
    const q = this.q, d = this.data, opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
    const maps = d?.maps || [];
    let out = '<div class="lbPick">'
      + `<select data-q="who">${opt('all', 'Everyone here', q.who)}${opt('friends', 'Friends', q.who)}</select>`
      + `<select data-q="board">${Object.entries(WHEN).map(([k, v]) => opt(k, v, q.board)).join('')}</select>`
      + `<select data-q="sort">${Object.entries(SORTS).map(([k, v]) => opt(k, v, q.sort)).join('')}</select>`
      + `<select data-q="map">${opt('', 'All maps', q.map)}${maps.map((m) => opt(m.key, mapName(m.key), q.map)).join('')}</select>`
      + `<select data-q="cls">${opt('', 'All classes', q.cls)}${CLASSES.map((c, i) => opt(i, c, q.cls)).join('')}</select>`
      + '</div>';
    if (!d) return out + `<p class="note">${this.loading ? 'Loading…' : 'This server didn’t answer.'}</p>`;
    if (q.board === 'season') out += `<p class="note">Season: ${esc(d.season)}.</p>`;
    if (!d.rows.length) return out + `<p class="note">${q.who === 'friends' ? 'None of your friends has played enough here yet.' : 'No one has played enough here yet.'}${d.min > 1 ? ` (At least ${d.min} rounds for this one.)` : ''}</p>`;
    const val = (r) => (q.sort === 'win' ? `${Math.round(r.value * 100)}%` : q.sort === 'sph' ? Math.round(r.value) : q.sort === 'kd' ? r.value.toFixed(2) : r.value);
    const me = this.pid(), tr = (r) => `<tr class="${r.pid === me ? 'me' : ''}"><td class="num">${r.place}</td><td><span class="lv" title="${esc(r.rank)}">${r.level}</span>${esc(r.name)}<span class="pcTag">·${esc(r.tag)}</span></td><td class="num">${val(r)}</td><td class="num dim">${r.rounds}</td></tr>`;
    out += `<table class="lbTable"><tr><th class="num">#</th><th>Player</th><th class="num">${esc(SORTS[q.sort])}</th><th class="num">Rounds</th></tr>${d.rows.map(tr).join('')}`;
    if (d.me) out += `<tr class="gap"><td colspan="4">…</td></tr>${tr(d.me)}`;
    out += '</table>';
    if (d.min > 1) out += `<p class="note">Players with at least ${d.min} rounds. Each server ranks only who has played on it.</p>`;
    else out += '<p class="note">Each server ranks only who has played on it.</p>';
    return out;
  }
  wire(card) {
    for (const s of card.querySelectorAll('select[data-q]')) s.addEventListener('change', () => {
      this.q[s.dataset.q] = s.value;
      try { localStorage.setItem('gl.leaders', JSON.stringify(this.q)); } catch { /* none */ }
      this.load(true);
    });
  }
}

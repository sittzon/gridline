// The lobby (docs/multi-match-plan.md, step 3): the matches running on the server, drawn like the deploy screen - the
// watched match's battlefield seen from above with no sheet over it (hud.drawLobby, main.js frames the camera
// with overheadCam), and a panel on the right with the list, a private code to join by and Create match (made with
// the server's default rules: its commander sets them in the match lobby, public/js/match-rules.js).
// Picking a match in the list makes the title's viewer watch it (the map swaps as at a round change); JOIN deploys
// into the match on screen, so its map is already here.
//
// The list comes from GET /api/matches (public matches only; never a code), polled while the lobby is open.
import { JOIN } from '/shared/protocol.js';
import { kbd } from './hud.js';
import { levelLabel } from '/shared/levels.js';
import { biome } from '/shared/biomes.js';

const POLL_MS = 3000;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const $ = (s) => document.querySelector(s);
const hhmm = (t) => (typeof t === 'number' ? `${String(Math.floor(t)).padStart(2, '0')}:${String(Math.floor((t % 1) * 60)).padStart(2, '0')}` : '--:--');
const label = (key) => { try { return levelLabel(key); } catch { return String(key).toUpperCase(); } };

export class LobbyScreen {
  // hooks: watched() -> the match the title's viewer is in (net.match), watch(id), deploy(join), back()
  constructor(hooks) {
    this.h = hooks;
    this.el = $('#lobby');
    this.list = [];
    this.selected = null;   // the match id picked in the list
    this.timer = null; this.key = '';
    this.loadingId = null;   // the match picked whose battlefield is loading (main.js switchWatch)
    this.rows = [];
    $('#lobbyBack').addEventListener('click', () => this.h.back());
    $('#lobbyJoin').addEventListener('click', () => this.joinSelected());
    $('#createMatch').addEventListener('click', () => this.create());
    $('#joinCodeBtn').addEventListener('click', () => this.joinCode());
    $('#joinCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
    $('#joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.joinCode(); } });
  }

  get isOpen() { return !this.el.hidden; }
  open() {
    this.el.hidden = false;
    this.message('');
    this.selected = this.h.watched()?.id ?? null;
    this.poll();
    clearInterval(this.timer); this.timer = setInterval(() => this.poll(), POLL_MS);
  }
  close() { this.el.hidden = true; clearInterval(this.timer); this.timer = null; }
  message(text, bad = false) { const el = $('#lobbyInfo'); el.textContent = text; el.classList.toggle('bad', bad); }

  async poll() {
    try {
      const r = await fetch('/api/matches', { cache: 'no-store' });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const j = await r.json();
      this.list = j.matches || [];
    } catch { this.list = []; this.message('Can’t reach the server', true); }
    this.render();
  }

  // the list: the watched match first in mind (the one the camera shows); a private match we are watching (joined
  // by its code) is listed too, though the server doesn't list it
  render() {
    const w = this.h.watched();
    const rows = [...this.list];
    if (w && !w.public && !rows.some((m) => m.id === w.id)) rows.unshift({ id: w.id, name: w.name, public: false, code: w.code, privateHere: true });
    if (this.selected === null || !rows.some((m) => m.id === this.selected)) this.selected = w?.id ?? rows[0]?.id ?? null;
    const humans = this.list.reduce((n, m) => n + (m.humans || 0), 0);
    $('#lobbyCount').textContent = `${this.list.length} running · ${humans} online`;
    this.rows = rows;
    const key = JSON.stringify(rows.map((m) => [m.id, m.name, m.level, m.humans, m.bots, m.maxPlayers, m.tickets, m.round, m.phase, m.starting, m.series, m.commander])) + '|' + this.selected + '|' + (w?.id ?? '') + '|' + this.loadingId;
    if (key !== this.key) {
      this.key = key;
      const el = $('#matchList');
      el.innerHTML = rows.map((m) => {
        if (m.privateHere) return `<button data-id="${m.id}" class="${m.id === this.selected ? 'on' : ''}"><span class="mname">${esc(m.name)}</span><span class="mtag">PRIVATE · ${esc(m.code)}</span></button>`;
        const full = m.humans >= m.maxPlayers, t = m.tickets || [0, 0];
        return `<button data-id="${m.id}" class="${m.id === this.selected ? 'on' : ''}${full ? ' full' : ''}${m.id === this.loadingId ? ' loading' : ''}">`
          + `<span class="mname">${esc(m.name)}${m.commander ? ` <small class="cmd">${esc(m.commander)} [CMD]</small>` : ''}</span>`
          + `<span class="mtag">${m.humans}/${m.maxPlayers}${m.bots ? ` +${m.bots} bots` : ''}</span>`
          + `<span class="mmap">${m.roundsToWin ? `${m.series[0]}–${m.series[1]} of ${m.roundsToWin} · ` : ''}${esc(label(m.level))} · ${esc(biome(m.biome).name.toLowerCase())}</span>`
          + `<span class="mscore">${m.phase === 2 ? (m.starting ? 'STARTING' : 'IN LOBBY') : m.phase === 1 ? 'ROUND OVER' : `<i class="n">${t[0]}</i> · <i class="s">${t[1]}</i>`}</span>`
          + `</button>`;
      }).join('') || '<p class="none">No matches running</p>';
      for (const b of el.querySelectorAll('button')) b.onclick = () => this.pick(Number(b.dataset.id));
    }
    const sel = rows.find((m) => m.id === this.selected);
    $('#lobbySheet').textContent = sel?.level !== undefined ? `SHEET ${label(sel.level)} · ${hhmm(sel.time)}` : '';
    const btn = $('#lobbyJoin');
    btn.disabled = !sel || (sel.humans >= sel.maxPlayers);
    btn.innerHTML = sel && sel.humans >= sel.maxPlayers ? 'FULL' : `JOIN MATCH ${kbd('Enter')}`;
  }

  // pick a match: the title's camera goes to watch it
  pick(id) {
    const from = this.rows.findIndex((m) => m.id === (this.h.watched()?.id ?? this.selected)), to = this.rows.findIndex((m) => m.id === id);
    this.selected = id; this.key = '';
    this.message('');
    if (this.h.watched()?.id !== id) this.h.watch(id, to >= from ? 1 : -1);   // (a match further down comes in from the right)
    this.render();
  }
  setLoading(id) { if (this.loadingId === id) return; this.loadingId = id; this.key = ''; if (this.isOpen) this.render(); }
  joinSelected() {
    const w = this.h.watched();
    if (this.selected === null) return;
    if (w && w.id === this.selected && !w.public && w.code) return this.h.deploy({ kind: JOIN.CODE, code: w.code });
    this.h.deploy({ kind: JOIN.ID, id: this.selected });
  }
  joinCode() {
    const code = $('#joinCode').value;
    if (code.length !== 4) return this.message('A code is 4 letters and digits', true);
    this.message('Joining…');
    this.h.deploy({ kind: JOIN.CODE, code });
  }

  // ---- making a match: with the server's default rules (server/rules.js DEFAULT_RULES); its maker commands it and
  // sets the rules in the match lobby before starting it
  create() {
    this.message('Making the match…');
    this.h.deploy({ kind: JOIN.CREATE, rules: {} });
  }
}

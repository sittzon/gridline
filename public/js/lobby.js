// The lobby (docs/multi-match-plan.md, step 3): the matches running on the server, drawn like the deploy screen - the
// watched match's battlefield seen from above with its map sheet over it (hud.drawLobby, main.js frames the camera
// with overheadCam), and a panel on the right with the list, a private code to join by and the form to make a match.
// Picking a match in the list makes the title's viewer watch it (the map swaps as at a round change); JOIN deploys
// into the match on screen, so its map is already here.
//
// The list comes from GET /api/matches (public matches only; never a code), polled while the lobby is open.
import { JOIN } from '/shared/protocol.js';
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
    this.list = []; this.levels = []; this.seedMax = 0;
    this.selected = null;   // the match id picked in the list
    this.timer = null; this.key = '';
    this.loadingId = null;   // the match picked whose battlefield is loading (main.js switchWatch)
    this.rows = [];
    this.picked = new Set();   // maps chosen for a new match (keys)
    $('#lobbyBack').addEventListener('click', () => this.h.back());
    $('#lobbyJoin').addEventListener('click', () => (this.creating ? this.create() : this.joinSelected()));   // (the form open: it makes the match)
    $('#joinCodeBtn').addEventListener('click', () => this.joinCode());
    $('#joinCode').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4); });
    $('#joinCode').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.joinCode(); } });
    $('#cmMaps').addEventListener('change', () => this.renderMapPicker());
    $('#cmAddSeed').addEventListener('click', () => this.addSeed());
    $('#cmSeed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.addSeed(); } });
    $('#createBox').addEventListener('toggle', () => { this.message(''); this.render(); });
  }

  get isOpen() { return !this.el.hidden; }
  get creating() { return $('#createBox').open; }   // the create form is open: the panel's button is CREATE & DEPLOY, not JOIN
  open() {
    this.el.hidden = false;
    $('#createBox').open = false;   // (the create form starts folded every time)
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
      this.list = j.matches || []; this.levels = j.levels || []; this.seedMax = j.seedMax || 0;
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
      }).join('') || '<p class="none">No battles running</p>';
      for (const b of el.querySelectorAll('button')) b.onclick = () => this.pick(Number(b.dataset.id));
    }
    const sel = rows.find((m) => m.id === this.selected);
    $('#lobbySheet').textContent = sel?.level !== undefined ? `SHEET ${label(sel.level)} · ${hhmm(sel.time)}` : '';
    const btn = $('#lobbyJoin');
    if (this.creating) { btn.disabled = false; btn.innerHTML = 'CREATE &amp; DEPLOY <kbd>Enter</kbd>'; }
    else {
      btn.disabled = !sel || (sel.humans >= sel.maxPlayers);
      btn.innerHTML = sel && sel.humans >= sel.maxPlayers ? 'FULL' : 'JOIN <kbd>Enter</kbd>';
    }
    if (this.levels.length && !$('#cmMapList').dataset.ready) this.renderMapPicker();
  }

  // pick a match: the title's camera goes to watch it, and the create form folds away (the panel's button is JOIN again)
  pick(id) {
    $('#createBox').open = false;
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

  // ---- making a match
  renderMapPicker() {
    const list = $('#cmMapList'), on = $('#cmMaps').value === 'list';
    list.hidden = !on;
    list.dataset.ready = '1';
    if (!on) return;
    const seeds = [...this.picked].filter((k) => typeof k === 'number' && !this.levels.some((l) => l.key === k));
    const all = [...this.levels.map((l) => ({ key: l.key, name: label(l.key), land: l.biome ? biome(l.biome).name : 'saved map' })), ...seeds.map((k) => ({ key: k, name: label(k), land: 'seed' }))];
    list.querySelector('.maps').innerHTML = all.map((l) => `<label class="row"><input type="checkbox" data-key="${esc(JSON.stringify(l.key))}"${this.picked.has(l.key) ? ' checked' : ''}> ${esc(l.name)} <small>${esc(l.land.toLowerCase())}</small></label>`).join('');
    for (const c of list.querySelectorAll('input[type=checkbox]')) c.onchange = () => { const k = JSON.parse(c.dataset.key); if (c.checked) this.picked.add(k); else this.picked.delete(k); };
    $('#cmSeed').max = this.seedMax || 100000;
  }
  addSeed() {
    const n = Number($('#cmSeed').value);
    if (!Number.isInteger(n) || n < 1 || (this.seedMax && n > this.seedMax)) return this.message(`Seeds go from 1 to ${this.seedMax || 'any'}`, true);
    this.picked.add(n); $('#cmSeed').value = '';
    this.renderMapPicker();
  }
  rules() {
    const bots = $('#cmBots').value;
    const r = {
      public: $('#cmPublic').value === '1',
      roundsToWin: Number($('#cmRounds').value),
      bots: bots === 'fill' || bots === 'none' ? bots : Number(bots),
      botDifficulty: Number($('#cmSkill').value),
      maxPlayers: Number($('#cmPlayers').value),
      maps: 'random',
    };
    if ($('#cmMaps').value === 'list') {
      const order = [...this.levels.map((l) => l.key), ...this.picked];   // the listed order, then seeds as added
      r.maps = [...new Set(order.filter((k) => this.picked.has(k)))];
      if (!r.maps.length) return null;
    }
    return r;
  }
  create() {
    const r = this.rules();
    if (!r) return this.message('Choose at least one map', true);
    this.message('Making the match…');
    this.h.deploy({ kind: JOIN.CREATE, rules: r });
  }
}

// The match lobby's settings (server/game.js phase 2; docs/multi-match-plan.md): a player-made match is made with the
// server's default rules (the title's Create match), and while it waits on the deploy screen its commander sets them
// here - visibility, maps, rounds to win, bots, bot skill, players. Each change goes to the server at once as C.CMD
// rules (server/lobby.js setRules checks and applies it, a new first map built off the loop), and the server sends the
// match's rules back to everyone in S.MATCH (net.match.rules): what the form shows is always the server's. Everyone
// else in the lobby sees the same form, read only; once the countdown starts it locks.
import { biome } from '/shared/biomes.js';
import { STRIKE } from '/shared/constants.js';
import { isOwnMap } from '/shared/levels.js';
import { ownMaps, sharedMaps } from './own-maps.js';
import { $, esc, mapName } from './page.js';

const MAPS_WAIT = 700;   // ms after the last map ticked before the list goes to the server (each change can load a map)

export class MatchRules {
  // net: the connection (net.match, net.sendCmd); say(text): a line to this player alone (the chat)
  constructor({ net, say }) {
    this.net = net; this.say = say;
    this.el = $('#matchRules');
    this.levels = null; this.seedMax = 0;
    this.own = null;           // this player's own maps on the server (own-maps.js), offered to them alone
    this.shared = null;        // and those others have shared, offered to everybody
    this.key = ''; this.locked = null;
    this.picked = new Set();   // the maps ticked (String(key)), sent MAPS_WAIT after the last change
    this.extra = [];           // seeds added by hand, beside the server's list
    this.listWanted = false;   // Other picked, nothing ticked yet: the server still plays the rotation or random maps
    this.mapsTimer = 0;
    const send = (c) => this.net.sendCmd({ cmd: 'rules', ...c });
    $('#mrPublic').addEventListener('change', (e) => { send({ public: e.target.value === '1' }); setTimeout(() => { this.key = ''; }, 1500); });   // (refused, with a player's own map in the list: the form goes back to what stands)
    $('#mrMode').addEventListener('change', (e) => send({ mode: e.target.value }));   // (strike: the server draws a rotation of big maps)
    $('#mrRounds').addEventListener('change', (e) => send({ roundsToWin: Number(e.target.value) }));
    $('#mrBots').addEventListener('change', (e) => { const v = e.target.value; send({ bots: v === 'fill' || v === 'none' ? v : Number(v) }); });
    $('#mrSkill').addEventListener('change', (e) => send({ botDifficulty: Number(e.target.value) }));
    $('#mrPlayers').addEventListener('change', (e) => send({ maxPlayers: Number(e.target.value) }));
    $('#mrMaps').addEventListener('change', (e) => {
      const v = e.target.value;
      if (v === 'rotation' || v === 'random') { this.listWanted = false; clearTimeout(this.mapsTimer); this.mapsTimer = 0; send({ maps: v }); }
      else { this.listWanted = true; this.picked.clear(); }
      this.renderMaps();
    });
    $('#mrAddSeed').addEventListener('click', () => this.addSeed());
    $('#mrSeed').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); this.addSeed(); } });
    this.sendMaps = () => {
      this.mapsTimer = 0;
      const order = [...[...this.picked].filter(isOwnMap), ...(this.levels || []).map((l) => l.key), ...this.extra];   // the listed order, then seeds as added
      const maps = [...new Set(order.filter((k) => this.picked.has(String(k))))];
      if (maps.length) send({ maps });
    };
  }

  // every frame the deploy screen is up. on: the match lobby of a match with rules; mine: this player commands it;
  // counting: the countdown to the battle has started (nothing changes now)
  update(on, mine, counting) {
    const rules = on ? this.net.match?.rules : null;
    if (this.el.hidden === !!rules) this.el.hidden = !rules;
    if (!rules) { this.key = ''; return; }
    if (!this.levels) this.loadLevels();
    if (!this.shared) this.loadShared();
    if (mine && !this.own) this.loadOwn();
    const locked = !mine || counting;
    if (locked !== this.locked) {
      this.locked = locked;
      for (const c of this.el.querySelectorAll('select, input, button')) c.disabled = locked;
      this.el.querySelector('.sect .by').textContent = counting ? 'SET' : mine ? 'YOURS TO SET' : 'THE COMMANDER’S';
    }
    const key = JSON.stringify([rules, this.net.match.public]);
    if (key === this.key) return;
    this.key = key;
    $('#mrPublic').value = this.net.match.public ? '1' : '0';
    $('#mrRounds').value = String(rules.roundsToWin);
    $('#mrMode').value = rules.mode || 'conquest'; this.mode = $('#mrMode').value;
    $('#mrBots').value = this.option($('#mrBots'), String(rules.bots), typeof rules.bots === 'number' ? `${rules.bots}` : null);
    $('#mrSkill').value = String(rules.botDifficulty);
    $('#mrPlayers').value = this.option($('#mrPlayers'), String(rules.maxPlayers), String(rules.maxPlayers));
    const list = Array.isArray(rules.maps);
    if (list) this.listWanted = false;
    if (!this.mapsTimer) {   // (ticking still to be sent: the form keeps what was ticked)
      this.picked = new Set(list ? rules.maps.map(String) : []);
      if (list) for (const k of rules.maps) if (typeof k === 'number' && !this.extra.includes(k) && !(this.levels || []).some((l) => String(l.key) === String(k))) this.extra.push(k);
    }
    $('#mrMaps').value = list || this.listWanted ? 'list' : rules.maps === 'random' ? 'random' : 'rotation';
    this.renderMaps();
  }
  // a value a select doesn't list (a number of bots or players made elsewhere) gets an option of its own
  option(sel, value, text) {
    if (text !== null && ![...sel.options].some((o) => o.value === value)) sel.add(new Option(text, value));
    return value;
  }

  // the maps a match can be played on: the server's list (GET /api/matches levels; seeds by hand up to its ceiling)
  async loadLevels() {
    this.levels = [];
    try {
      const j = await (await fetch('/api/matches', { cache: 'no-store' })).json();
      this.levels = j.levels || []; this.seedMax = j.seedMax || 0;
    } catch { /* the seeds by hand still work */ }
    this.renderMaps();
  }
  async loadOwn() {
    this.own = [];
    const r = await ownMaps('list');
    if (r.ok) { this.own = r.maps; this.renderMaps(); }
  }
  async loadShared() { this.shared = []; this.shared = await sharedMaps(); this.renderMaps(); }
  renderMaps() {
    const box = $('#mrMapList'), on = $('#mrMaps').value === 'list';
    box.hidden = !on;
    if (!on) return;
    const fits = (l) => this.mode !== 'strike' || l.size == null || l.size >= STRIKE.size;   // (strike: 600 m maps alone; a saved map not read yet is offered, the server checks it)
    const listed = (this.levels || []).filter(fits).map((l) => ({ key: l.key, name: mapName(l.key), land: l.biome ? biome(l.biome).name.toLowerCase() : 'saved map' }));
    const seeds = this.extra.filter((k) => !listed.some((l) => String(l.key) === String(k))).map((k) => ({ key: k, name: mapName(k), land: 'seed' }));
    // players' maps: this one's own, those others share, and the match's whoever's they are
    const mine = (this.own || []).map((m) => ({ key: m.key, name: mapName(m.key), land: m.shared ? 'shared' : '' })), has = (list, k) => list.some((m) => m.key === k);
    const theirs = (this.shared || []).filter((m) => !has(mine, m.key) && fits(m)).map((m) => ({ key: m.key, name: mapName(m.key), land: `by ${m.by}${m.biome ? ` · ${biome(m.biome).name.toLowerCase()}` : ''}` }));
    for (const k of this.picked) if (isOwnMap(k) && !has(mine, k) && !has(theirs, k)) theirs.unshift({ key: k, name: mapName(k), land: 'a player’s map' });
    const row = (l) => `<label class="row"><input type="checkbox" data-key="${esc(String(l.key))}"${this.picked.has(String(l.key)) ? ' checked' : ''}${this.locked ? ' disabled' : ''}> <span>${esc(l.name)}</span> <small>${esc(l.land)}</small></label>`;
    const group = (title, list) => (list.length ? `${mine.length || theirs.length ? `<p class="grp">${title}</p>` : ''}${list.map(row).join('')}` : '');
    box.querySelector('.maps').innerHTML = group('Your maps', mine) + group('This server’s', [...listed, ...seeds]) + group('Made by players', theirs);
    for (const c of box.querySelectorAll('input[type=checkbox]')) c.onchange = () => {
      if (c.checked) this.picked.add(c.dataset.key); else this.picked.delete(c.dataset.key);
      clearTimeout(this.mapsTimer); this.mapsTimer = setTimeout(this.sendMaps, MAPS_WAIT);
    };
    const played = [...this.picked].filter(isOwnMap), hidden = played.some((k) => !has(this.shared || [], k) && !(this.own || []).some((m) => m.key === k && m.shared));
    $('#mrOwnNote').hidden = !played.length;
    $('#mrOwnNote').textContent = `${hidden ? 'A map that isn’t shared: the match is private, and rounds' : 'A map a player made: rounds'} on it don’t count toward levels or leaderboards.`;
    $('#mrSeed').max = this.seedMax || 100000;
  }
  addSeed() {
    const n = Number($('#mrSeed').value);
    if (!Number.isInteger(n) || n < 1 || (this.seedMax && n > this.seedMax)) return this.say(this.seedMax ? `Seeds go from 1 to ${this.seedMax}` : 'A seed is a whole number from 1 up');
    if (!this.extra.includes(n)) this.extra.push(n);
    this.picked.add(String(n)); $('#mrSeed').value = '';
    this.renderMaps();
    clearTimeout(this.mapsTimer); this.mapsTimer = setTimeout(this.sendMaps, MAPS_WAIT);
  }
}

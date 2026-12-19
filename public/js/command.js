// The match commander's side of the game (docs/multi-match-plan.md, step 5; server/commands.js decides everything):
// the pause menu's Match tab (shown only to the commander), slash commands in chat (/help), and the card that offers
// command when the commander has left or hands it on (Y accept, N decline). The server answers each command with a
// chat line to the commander alone and announces what was done to everyone.
import { TEAM_NAMES, TEAM_WORD_RE, teamOfWord } from '/shared/constants.js';
import { levelLabel } from '/shared/levels.js';
import { kbd } from './hud.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const HOURS = { dawn: 6, morning: 9, noon: 12, afternoon: 15.5, dusk: 19, evening: 20.5, night: 23, midnight: 0 };
const WEATHERS = ['clear', 'overcast', 'rain', 'storm', 'dynamic', 'sandstorm', 'blizzard', 'snow', 'sand'];
export const CHAT_HELP = '/time 06:30 · /weather storm · /bots 0–100 · /map next|<map> · /reset · /teams · /kick /mute /team /handover <name> · /public · /private · /code · /end · /accept · /decline';

export class CommandUi {
  // ctx: { net, G, hud }
  constructor({ net, G, hud }) {
    this.net = net; this.G = G; this.hud = hud;
    this.offerUntil = 0; this.offerTimer = null; this.armed = new Map();   // two-press confirmations (End match, Kick)
    this.rosterKey = ''; this.levels = null;
    const send = (c) => this.net.sendCmd(c);
    $('#offerYes').addEventListener('click', () => this.answer(true));
    $('#offerNo').addEventListener('click', () => this.answer(false));
    $('#mcVis').addEventListener('click', () => send({ cmd: this.net.match?.public ? 'private' : 'public' }));
    $('#mcCode').addEventListener('click', () => send({ cmd: 'code' }));
    $('#mcTimeGo').addEventListener('click', () => send({ cmd: 'time', hour: Number($('#mcTime').value) }));
    $('#mcWeatherGo').addEventListener('click', () => send({ cmd: 'weather', mode: $('#mcWeather').value }));
    $('#mcSkillGo').addEventListener('click', () => send({ cmd: 'bots', difficulty: Number($('#mcSkill').value) }));
    $('#mcMapGo').addEventListener('click', () => { const v = $('#mcMap').value; send({ cmd: 'map', level: v === 'next' ? 'next' : JSON.parse(v) }); });
    $('#mcReset').addEventListener('click', () => this.confirm($('#mcReset'), 'Sure? Restart', () => send({ cmd: 'reset' })));
    $('#mcTeams').addEventListener('click', () => send({ cmd: 'teams' }));
    $('#mcEnd').addEventListener('click', () => this.confirm($('#mcEnd'), 'Sure? End the match', () => send({ cmd: 'end' })));
  }

  get isCommander() { const me = this.G.roster.get(this.G.myId); return !!me?.cmd; }
  get offering() { return this.offerUntil > performance.now(); }

  // every frame-ish (roster updates): the Match tab only for the commander, its player list kept current
  update() {
    const on = this.G.inGame && this.isCommander, btn = $('#matchTabBtn');
    if (btn.hidden === on) {
      btn.hidden = !on;
      if (!on && !$('#matchSheet').hidden) document.querySelector('#pause .tabs button[data-tab="settings"]')?.click();   // (lost command with the tab open)
      if (on) this.loadLevels();
    }
    if (!on) return;
    const m = this.net.match;
    $('#mcName').innerHTML = m ? `${esc(m.name.toUpperCase())}${m.code ? ` · CODE <b>${esc(m.code)}</b>` : ' · PUBLIC'}` : '';
    $('#mcVis').textContent = m?.public ? 'Make private' : 'Make public';
    $('#mcCode').hidden = !!m?.public;
    const list = [...this.G.roster.values()].filter((p) => p.id !== this.G.myId).sort((a, b) => a.team - b.team || a.bot - b.bot || a.base.localeCompare(b.base));
    const key = list.map((p) => `${p.id}:${p.base}:${p.team}:${p.bot}`).join(',');
    if (key === this.rosterKey) return;
    this.rosterKey = key;
    const el = $('#mcPlayers');
    el.innerHTML = list.map((p) => `<div class="pl" data-id="${p.id}"><span class="nm" style="color:${p.team ? 'var(--south)' : 'var(--north)'}">${esc(p.base)}${p.bot ? ' <small>BOT</small>' : ''}</span>`
      + `<button class="ghost" data-a="team">→ ${TEAM_NAMES[1 - p.team]}</button>${p.bot ? '' : '<button class="ghost" data-a="mute">Mute</button><button class="ghost" data-a="handover">Hand over</button>'}<button class="ghost danger" data-a="kick">Kick</button></div>`).join('') || '<p class="note">Nobody else here yet</p>';
    for (const b of el.querySelectorAll('button')) b.onclick = () => {
      const id = Number(b.closest('.pl').dataset.id), a = b.dataset.a;
      if (a === 'kick') this.confirm(b, 'Sure?', () => this.net.sendCmd({ cmd: 'kick', id }));
      else this.net.sendCmd({ cmd: a, id });
    };
  }
  // the maps a commander can switch to: the server's list (any other level it plays works too, from chat: /map 42)
  async loadLevels() {
    if (this.levels) return;
    try { this.levels = ((await (await fetch('/api/matches', { cache: 'no-store' })).json()).levels || []).filter((l) => !l.saved); } catch { this.levels = []; }   // (a saved map not read yet can't be switched to mid-match: a commander's command never reads a file)
    const label = (k) => { try { return levelLabel(k); } catch { return String(k); } };
    $('#mcMap').innerHTML = '<option value="next">Next in rotation</option>' + this.levels.map((l) => `<option value="${esc(JSON.stringify(l.key))}">${esc(label(l.key))}</option>`).join('');
  }
  confirm(btn, ask, act) {
    if (this.armed.get(btn)) { clearTimeout(this.armed.get(btn).t); btn.textContent = this.armed.get(btn).text; this.armed.delete(btn); act(); return; }
    const text = btn.textContent;
    this.armed.set(btn, { text, t: setTimeout(() => { btn.textContent = text; this.armed.delete(btn); }, 3000) });
    btn.textContent = ask;
  }

  // ---- the offer of command
  offer(secs, why) {
    const el = $('#offer');
    clearInterval(this.offerTimer);
    if (!secs) { this.offerUntil = 0; el.hidden = true; return; }
    this.offerUntil = performance.now() + secs * 1000;
    el.querySelector('.why').textContent = `${why}. Take command of the match?`;
    $('#offerYes').innerHTML = `ACCEPT ${kbd('Y')}`; $('#offerNo').innerHTML = `DECLINE ${kbd('N')}`;   // (key caps for the device in use)
    el.hidden = false;
    const tick = () => {
      const left = Math.ceil((this.offerUntil - performance.now()) / 1000);
      if (left <= 0 || !this.G.inGame) { clearInterval(this.offerTimer); el.hidden = true; this.offerUntil = 0; return; }
      el.querySelector('.left').textContent = `${left} s to answer`;
    };
    tick(); this.offerTimer = setInterval(tick, 250);
  }
  answer(yes) {
    if (!this.offering) return;
    this.net.sendOffer(yes);
    this.offer(0);
  }

  // ---- chat: "/..." is a command (true: handled, nothing goes to chat)
  chat(text) {
    if (!text.startsWith('/')) return false;
    const [c, ...rest] = text.slice(1).trim().split(/\s+/), arg = rest.join(' '), cmd = (c || '').toLowerCase();
    const say = (t) => this.hud.chat(null, 0, t);
    if (cmd === 'help' || !cmd) { say(CHAT_HELP); return true; }
    if (cmd === 'accept' || cmd === 'decline') { if (this.offering) this.answer(cmd === 'accept'); else say('No offer of command to answer'); return true; }
    if (!this.isCommander) { say('Only the match commander has commands'); return true; }
    const out = this.parse(cmd, arg, rest);
    if (typeof out === 'string') say(`✗ ${out}`);
    else this.net.sendCmd(out);
    return true;
  }
  parse(cmd, arg, rest) {
    const a = arg.toLowerCase();
    if (cmd === 'time') {
      const m = /^(\d{1,2})(?::(\d{2}))?$/.exec(a), h = a in HOURS ? HOURS[a] : m ? Number(m[1]) + (m[2] ? Number(m[2]) / 60 : 0) : Number(a);
      return a && Number.isFinite(h) && h >= 0 && h < 24 ? { cmd, hour: h } : '/time 06:30, 21.5 or dawn / noon / dusk / night';
    }
    if (cmd === 'weather') return WEATHERS.includes(a) ? { cmd, mode: a } : `/weather ${WEATHERS.slice(0, 5).join(' | ')}`;
    if (cmd === 'bots') { const v = Number(a.replace('%', '')); return a && v >= 0 && v <= 100 ? { cmd, difficulty: v } : '/bots 0–100'; }
    if (cmd === 'map') return a ? { cmd, level: a === 'next' ? 'next' : /^\d+$/.test(a) ? Number(a) : a } : '/map next, a seed or a map';
    if (['reset', 'teams', 'public', 'private', 'code', 'end'].includes(cmd)) return { cmd };
    if (['kick', 'mute', 'handover', 'team'].includes(cmd)) {
      let who = arg, team;
      if (cmd === 'team') { const m = TEAM_WORD_RE.exec(arg); if (m) { team = teamOfWord(m[1]); who = arg.slice(0, m.index); } }
      const p = this.find(who.trim());
      if (typeof p === 'string') return p;
      return { cmd, id: p.id, ...(team === undefined ? {} : { team }) };
    }
    return `Unknown command /${cmd} · /help`;
  }
  find(name) {
    if (!name) return 'Name a player';
    const all = [...this.G.roster.values()], n = name.toLowerCase();
    const exact = all.filter((p) => p.base.toLowerCase() === n), hits = exact.length ? exact : all.filter((p) => p.base.toLowerCase().startsWith(n));
    if (hits.length > 1) return `Which one? ${hits.map((p) => p.base).join(', ')}`;
    return hits[0] || `No player called ${name}`;
  }
}

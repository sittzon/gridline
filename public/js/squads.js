// The player's squad and side on the page: which one they're in, always in sight, and switching either - on the deploy
// screen and in the match lobby (#deploy .squadBox), in the pause menu while playing (#pause .squadBox, with a button to
// change sides) - and in play the squad under the minimap (#squadPanel): its soldiers and its leader's standing order.
// The server decides (server/game.js switchTeam, switchSquad) and says so in chat when a squad or side is full.
import { SQUAD_NAMES, SQUAD_SIZE, TEAM_NAMES, CALLOUT, CLASS_NAMES } from '/shared/constants.js';
import { icon } from './icons.js';
import { esc } from './page.js';

// A side's squads in the order they're offered: one's own, those with friends in them, those with the most players, the
// bots' (they make room for a player), then one empty one to start afresh. Each { id, name, mine, humans, bots, pals,
// full }: humans the roster's entries, the leader first; full: no place for another player.
export function squadList(roster, { team, squad, friends = null }) {
  const all = SQUAD_NAMES.map((name, id) => ({ id, name, mine: id === squad, humans: [], bots: 0, pals: 0, full: false }));
  for (const p of roster.values()) {
    const s = p.team === team && all[p.squad];
    if (!s) continue;
    if (p.bot) s.bots++; else { s.humans.push(p); if (friends?.has(p.id)) s.pals++; }
  }
  for (const s of all) { s.humans.sort((a, b) => b.leader - a.leader || a.base.localeCompare(b.base)); s.full = s.humans.length >= SQUAD_SIZE; }
  const empty = all.find((s) => !s.mine && !s.humans.length && !s.bots);
  return all.filter((s) => s.mine || s.humans.length || s.bots || s === empty)
    .sort((a, b) => b.mine - a.mine || b.pals - a.pals || b.humans.length - a.humans.length || !!b.bots - !!a.bots || a.id - b.id);
}

const ORDER = { [CALLOUT.GO]: 'MOVE TO THE MARK', [CALLOUT.DEFEND]: 'HOLD THE MARK' };

export class SquadUi {
  // ctx: { net, G, flags: () => the map's flags }
  constructor({ net, G, flags }) {
    this.net = net; this.G = G; this.flags = flags;
    this.key = ''; this.panelKey = ''; this.sureUntil = 0;
    this.boxes = [...document.querySelectorAll('.squadBox')].map((el) => {
      const side = el.dataset.side !== undefined;
      el.innerHTML = `<div class="sqBar"><div class="sqMine"><small>Your squad</small><b></b></div><div class="sqWho"></div><button class="ghost sqChange"${side ? '' : ' data-pad="15"'} aria-expanded="false">Change</button>${side ? '<button class="ghost sqSide"></button>' : ''}</div><div class="sqRows" role="listbox" aria-label="Squads" hidden></div>`;
      const b = { el, name: el.querySelector('b'), who: el.querySelector('.sqWho'), change: el.querySelector('.sqChange'), rows: el.querySelector('.sqRows'), side: el.querySelector('.sqSide') };
      b.change.addEventListener('click', () => this.show(b, b.rows.hidden));
      b.side?.addEventListener('click', () => this.otherSide());
      b.rows.addEventListener('click', (e) => { const r = e.target.closest('[data-sq]'); if (!r || r.disabled) return; if (Number(r.dataset.sq) !== G.squad) net.sendSquad(Number(r.dataset.sq)); this.show(b, false); });
      return b;
    });
    this.panel = document.querySelector('#squadPanel');
  }
  // the list of squads opened or folded in one of the boxes (on the deploy screen it stands in place of the spawn points)
  show(b, on) {
    b.rows.hidden = !on; b.change.textContent = on ? 'Close' : 'Change'; b.change.setAttribute('aria-expanded', String(on));
    b.el.parentElement.classList.toggle('squadOpen', on);
  }
  fold() { for (const b of this.boxes) if (!b.rows.hidden) this.show(b, false); }
  // the next squad with room, in the list's order (a pad's D-pad on the deploy screen)
  next() {
    const l = squadList(this.G.roster, { team: this.G.team, squad: this.G.squad }).filter((s) => !s.full || s.mine).sort((a, b) => a.id - b.id), i = l.findIndex((s) => s.mine);
    if (l.length > 1) this.net.sendSquad(l[(i + 1) % l.length].id);
  }
  // onto the other side: on the field it costs the soldier their life, so the button asks once more
  otherSide() {
    if (this.G.alive && performance.now() > this.sureUntil) { this.sureUntil = performance.now() + 3000; this.sides(); setTimeout(() => this.sides(), 3050); return; }
    this.sureUntil = 0; this.net.sendTeam(1 - this.G.team);
  }
  sides() {
    const to = TEAM_NAMES[1 - this.G.team];
    for (const b of this.boxes) if (b.side) { b.side.textContent = performance.now() < this.sureUntil ? 'Sure? You redeploy' : `Join ${to}`; }
    document.querySelector('#teamSwitch').textContent = `Join ${to}`;
  }

  // the roster came (or who's a friend changed)
  update() {
    const { G } = this, list = squadList(G.roster, { team: G.team, squad: G.squad, friends: G.friendIds });
    const key = `${G.team}|${G.myId}|` + list.map((s) => `${s.id}${s.mine ? '*' : ''}:${s.bots}:${s.humans.map((p) => `${p.id}${p.leader ? '*' : ''}${p.base}${G.friendIds?.has(p.id) ? '+' : ''}`)}`).join('|');
    if (key === this.key) return;
    this.key = key;
    const who = (s) => {
      const men = s.humans.map((p) => `<span class="${p.id === G.myId ? 'me' : G.friendIds?.has(p.id) ? 'pal' : ''}">${p.leader ? '★ ' : ''}${p.id === G.myId ? 'You' : esc(p.base)}</span>`);
      if (s.bots) men.push(`<i>${s.humans.length ? '+ ' : ''}${s.bots} ${s.bots === 1 ? 'bot' : 'bots'}</i>`);
      return men.join('') || '<i>Empty</i>';
    };
    const rows = list.map((s) => `<button role="option" aria-selected="${s.mine}" data-sq="${s.id}" class="sqRow${s.mine ? ' on' : ''}"${s.full && !s.mine ? ' disabled' : ''}><b>${s.name}</b><span class="sqWho">${who(s)}</span><em>${s.mine ? 'YOURS' : s.full ? 'FULL' : 'JOIN'}</em></button>`).join('');
    const mine = list.find((s) => s.mine);
    for (const b of this.boxes) { b.name.textContent = mine?.name ?? '—'; b.who.innerHTML = mine ? who(mine) : ''; b.rows.innerHTML = rows; }
    this.sides();
    this.panelKey = '';
  }

  // the squad under the minimap (a few times a second). pos: where the player is; an order past serverTick is over
  drawPanel(serverTick, pos) {
    const { G } = this, el = this.panel;
    let html = '';
    if (G.squad >= 0) {
      const men = [...G.roster.values()].filter((p) => p.team === G.team && p.squad === G.squad).sort((a, b) => b.leader - a.leader || a.bot - b.bot || a.id - b.id);
      const lead = men[0]?.id === G.myId && men[0].leader, order = G.marks.get('order');
      for (const p of men) {
        if (p.id === G.myId) continue;
        const r = G.remote.get(p.id), down = !r?.alive, v = !down && r.veh >= 0 ? G.vehicles.get(r.veh) : null;
        html += `<div class="m${down ? ' down' : ''}${p.bot ? ' bot' : ''}">${icon('class', p.cls, { h: 10, title: CLASS_NAMES[p.cls] })}${p.leader ? '★ ' : ''}${esc(p.base)}${v ? icon('veh', v.type, { h: 9 }) : ''}</div>`;
      }
      html = `<div class="h">${SQUAD_NAMES[G.squad]}${lead ? '<small>★ You lead</small>' : ''}</div>${html}`;
      if (order && order.expires > serverTick) {
        const flag = order.kind === CALLOUT.OBJECTIVE ? this.flags()[order.target] : null, d = Math.hypot(order.x - pos[0], order.z - pos[2]);
        html += `<div class="o">${flag ? `${G.flags[order.target]?.owner === G.team ? 'DEFEND' : 'TAKE'} ${esc(flag.name)}` : ORDER[order.kind] || 'ORDER'}<small>${Math.round(d / 5) * 5} m</small></div>`;
      }
    }
    if (html === this.panelKey) return;
    this.panelKey = html; el.innerHTML = html;
  }
}

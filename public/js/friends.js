// Friends on the page (docs/profile-plan.md step 3; the server's half is server/friends.js). The server sends who the
// player's friends are and where they are on it (S.FRIENDS), whenever that changes, to the title screen and in play
// alike; this draws it into every .friendsCard (the title's Friends box, the pause menu's Friends tab) and sends what
// the player does there (C.FRIEND): accept, decline, add a player in the match, add by callsign, remove, block,
// appear offline, make an invite link, and Join a friend - their match, their side and squad.
// An invite link is this server's address with #invite=<token> after the # (never sent to the server as part of the
// address): the page that opens it redeems the token once it's connected, and the two are friends at once.
import { SQUAD_NAMES, TEAM_NAMES } from '/shared/constants.js';
import { drawQr } from '/fieldkit/client/qr.js';
import { esc, copyNow } from './page.js';

const ago = (t) => {
  if (!t) return 'not seen here yet';
  const m = (Date.now() - t) / 60000;
  return m < 60 ? 'seen within the hour' : m < 1440 ? `seen ${Math.round(m / 60)} hours ago` : m < 2880 ? 'seen yesterday' : `seen ${Math.round(m / 1440)} days ago`;
};

export class FriendsUI {
  // send(op): to the server (C.FRIEND); join(friend): into their match; inGame(): whether the player is in a match;
  // notify(text): a line on screen in play (a request, a friend arriving)
  // home: the desktop app's own title (no server behind it); goTo(url): the app going to another server on the network
  constructor({ send, join, inGame, notify, home = false, goTo = null }) {
    this.send = send; this.joinFriend = join; this.inGame = inGame; this.notify = notify; this.home = home; this.goTo = goTo;
    this.lan = [];             // friends on other servers on the network (the desktop app: main.cjs lanFriends)
    this.data = null;          // the last S.FRIENDS
    this.open = new Set();     // friends whose Remove / Block show
    this.pending = [];         // acts waiting for the connection to have a profile (an invite opened at load)
    this.msg = ''; this.invite = null;
    this.asking = null;        // the last request by callsign: { text, busy } then the server's answer { text, ok, choices }
    this.seenRequests = null; this.seenHere = null;
  }
  // the ids in this match who are friends (the scoreboard and the squad picker mark them)
  get ids() { return new Set((this.data?.friends || []).filter((f) => f.here).map((f) => f.id)); }
  get count() { return (this.data?.friends || []).filter((f) => f.on).length; }

  update(d) {
    if (d.replaced) { this.data = null; this.replaced = true; return this.render(); }   // (this device's code was replaced on another)
    this.replaced = false;
    const first = !this.data;
    this.data = d;
    if (d.found) { clearTimeout(this.askT); this.asking = d.found; if (d.found.ok || d.found.choices) this.typed = d.found.ok ? '' : this.typed; }
    else if (d.note) this.msg = d.note;
    if (d.invite) this.invite = `${location.origin}/#invite=${d.invite}`;
    // the party's leader went into a match: on the title, follow them in (their side and squad)
    if (d.follow && !this.inGame()) { this.msg = `Following your party into ${d.follow.matchName}…`; this.joinFriend({ pid: d.follow.leader, match: d.follow.match, code: d.follow.code }); }
    // in play: a new request, or a friend come into this match, said on screen
    const req = new Set(d.requests.map((r) => r.pid)), here = new Set(d.friends.filter((f) => f.here).map((f) => f.pid));
    if (!first && this.inGame()) {
      for (const r of d.requests) if (!this.seenRequests?.has(r.pid)) this.notify(`${r.name} wants to be your friend: see Friends in the menu`);
      for (const f of d.friends) if (f.here && !this.seenHere?.has(f.pid)) this.notify(`${f.name} joined the match`);
    }
    this.seenRequests = req; this.seenHere = here;
    for (const op of this.pending.splice(0)) this.send(op);
    this.render();
  }
  // an act now, or once the connection has a profile (the first S.FRIENDS says it has)
  act(op) { if (this.data) this.send(op); else this.pending.push(op); }

  render() {
    const cards = document.querySelectorAll('.friendsCard');
    if (!cards.length) return;
    const html = this.html(), at = document.activeElement?.closest?.('.friendsCard') && document.activeElement.dataset.in === 'tag' ? document.activeElement : null;
    const caret = at?.selectionStart, card = at?.closest('.friendsCard');   // (a friend coming on redraws the card: what's being typed stays, and the caret in it)
    for (const c of cards) { c.innerHTML = html; this.wire(c); }
    const input = card?.querySelector('[data-in="tag"]');
    if (input) { input.focus(); input.setSelectionRange(caret, caret); }
    const asks = (this.data?.requests.length || 0) + (this.data?.partyInvites?.length || 0);
    for (const el of document.querySelectorAll('.friendsCount')) el.textContent = [asks ? `${asks} ${asks === 1 ? 'request' : 'requests'}` : '', this.count ? `${this.count} on` : ''].filter(Boolean).map((x) => `· ${x}`).join(' ');
  }

  // the app's word on friends elsewhere on the network: [{ url, name, friends }] (this server's own left out)
  setLan(list) {
    const here = location.origin, next = (list || []).filter((s) => s.url !== here && s.friends?.length);
    if (JSON.stringify(next) === JSON.stringify(this.lan)) return;
    this.lan = next; this.render();
  }
  lanHtml() {
    if (!this.lan.length) return '';
    let out = '<div class="sect">On other servers nearby</div>';
    for (const s of this.lan) for (const f of s.friends) {
      const where = f.on === 'play' && f.matchName ? `${esc(s.name)} · ${esc(f.matchName)}` : `${esc(s.name)} · on the title screen`;
      out += `<div class="frRow on"><span>${esc(f.name)}<span class="pcTag">·${esc(f.tag)}</span><small>${where}</small></span><span class="frBtns"><button class="ghost" data-op="goto" data-url="${esc(s.url)}">Go</button></span></div>`;
    }
    return out;
  }
  html() {
    const d = this.data;
    if (!d && this.replaced) return '<p class="note">This device’s profile code was replaced by a newer one on another device. Enter your new code under Profile to see your friends.</p>';
    if (!d) return this.lanHtml() + `<p class="note">${this.home ? (this.lan.length ? 'Join a server to see all your friends there and add more.' : 'Join a server to see your friends there and add more. Friends on servers nearby show here.') : 'Connecting…'}</p>`;
    const tag = (x) => `<span class="pcTag">·${esc(x.tag)}</span>`, title = !this.inGame();
    let out = '';
    // the party: invites to one, then the party itself - its members and where they are, those invited
    for (const i of d.partyInvites || []) out += `<div class="frRow"><span>${esc(i.from)}${tag(i)}<small>invites you to their party</small></span><span class="frBtns"><button class="ghost" data-op="party-accept" data-id="${i.id}">Accept</button><button class="ghost" data-op="party-decline" data-id="${i.id}">Decline</button></span></div>`;
    const party = d.party;
    if (party) {
      out += `<div class="sect">Party · ${party.members.length}/4</div>`;
      for (const m of party.members) {
        const where = m.on === 'title' ? 'on the title screen' : m.on === 'play' ? (m.here ? `in this match · ${TEAM_NAMES[m.team]} · ${SQUAD_NAMES[m.squad]}` : `${esc(m.matchName)} · ${TEAM_NAMES[m.team]} · ${SQUAD_NAMES[m.squad]}`) : 'away';
        const join = !m.you && m.on === 'play' && !m.here && title ? `<button class="ghost" data-op="join-member" data-pid="${m.pid}">Join</button>` : '';
        const kick = party.lead && !m.you ? `<button class="ghost" data-op="party-kick" data-pid="${m.pid}">Remove</button>` : '';
        out += `<div class="frRow${m.on ? ' on' : ''}"><span>${m.leader ? '★ ' : ''}${esc(m.name)}${tag(m)}${m.you ? ' <small class="you">you</small>' : ''}<small>${where}</small></span><span class="frBtns">${join}${kick}</span></div>`;
      }
      for (const m of party.pending) out += `<div class="frRow"><span>${esc(m.name)}${tag(m)}<small>invited</small></span></div>`;
      out += `<p class="note">${party.lead ? 'Your party follows you into matches, onto your side and into your squad.' : 'You follow your leader into matches, onto their side and into their squad.'}</p><div class="pcActs"><button class="ghost" data-op="party-leave">Leave party</button></div>`;
    }
    if (d.requests.length) {
      out += '<div class="sect">Requests</div>';
      for (const r of d.requests) out += `<div class="frRow"><span>${esc(r.name)}${tag(r)}</span><span class="frBtns"><button class="ghost" data-op="accept" data-pid="${r.pid}">Accept</button><button class="ghost" data-op="decline" data-pid="${r.pid}">Decline</button></span></div>`;
    }
    out += '<div class="sect">Friends</div>';
    if (!d.friends.length) out += '<p class="note">No friends yet. Add a player by callsign or from your match, or send an invite link.</p>';
    for (const f of d.friends) {
      let where = ago(f.last);
      if (f.on === 'title') where = 'on the title screen';
      else if (f.on === 'play') where = f.here ? `in this match · ${TEAM_NAMES[f.team]} · ${SQUAD_NAMES[f.squad]}` : `${esc(f.matchName)} · ${TEAM_NAMES[f.team]} · ${SQUAD_NAMES[f.squad]}`;
      const join = f.on === 'play' && !f.here && title ? `<button class="ghost" data-op="join" data-pid="${f.pid}">Join</button>` : '';
      const inParty = party && (party.members.some((m) => m.pid === f.pid) || party.pending.some((m) => m.pid === f.pid));
      const invite = f.on && !inParty && (!party || (party.lead && !party.full)) ? `<button class="ghost" data-op="party-invite" data-pid="${f.pid}">Party</button>` : '';
      out += `<div class="frRow${f.on ? ' on' : ''}"><span><button class="link frName" data-more="${f.pid}">${esc(f.name)}</button>${tag(f)}<small>${where}</small></span><span class="frBtns">${invite}${join}</span></div>`;
      if (this.open.has(f.pid)) out += `<div class="frMore"><button class="ghost" data-op="remove" data-pid="${f.pid}">Remove</button><button class="ghost danger" data-op="block" data-pid="${f.pid}">Block</button></div>`;
    }
    for (const a of d.asked) out += `<div class="frRow"><span>${esc(a.name)}${tag(a)}<small>request sent</small></span><span class="frBtns"><button class="ghost" data-op="remove" data-pid="${a.pid}">Cancel</button></span></div>`;
    if (d.here.length) {
      out += '<div class="sect">In this match</div>';
      for (const h of d.here) out += `<div class="frRow"><span>${esc(h.name)}${tag(h)}<small>${TEAM_NAMES[h.team]}</small></span><span class="frBtns"><button class="ghost" data-op="add" data-id="${h.id}">Add friend</button></span></div>`;
    }
    out += '<div class="sect">Add a friend</div>'
      + `<div class="pcUse"><input data-in="tag" placeholder="Callsign" aria-label="Their callsign" value="${esc(this.typed || '')}" autocomplete="off" spellcheck="false" maxlength="24"><button class="ghost" data-op="find">Add</button></div>`
      + this.askHtml()
      + '<div class="pcActs"><button class="ghost" data-op="invite">Invite link</button></div>';
    if (this.invite) out += `<div class="pcQr"><canvas data-qr="${esc(this.invite)}"></canvas></div><div class="pcCode"><code class="frLink">${esc(this.invite)}</code><button class="ghost" data-op="copyInvite">Copy</button></div><p class="note">Whoever opens this on this server becomes your friend. It works for a week.</p>`;
    if (d.blocked.length) {
      out += '<div class="sect">Blocked</div>';
      for (const b of d.blocked) out += `<div class="frRow"><span>${esc(b.name)}${tag(b)}</span><span class="frBtns"><button class="ghost" data-op="unblock" data-pid="${b.pid}">Unblock</button></span></div>`;
    }
    out += `<label class="frHide row"><input type="checkbox" data-op="hidden"${d.hidden ? ' checked' : ''}> Appear offline</label>`;
    out += this.lanHtml();
    if (this.msg) out += `<p class="note pcMsg">${esc(this.msg)}</p>`;
    return out;
  }

  // what came of a request by callsign, right under where it was typed
  askHtml() {
    const a = this.asking;
    if (!a) return '<p class="note">Someone who has played on this server.</p>';
    let out = `<p class="frAsk ${a.busy ? '' : a.ok ? 'ok' : a.choices ? 'pick' : 'no'}" role="status">${a.busy || a.choices ? '' : a.ok ? '✓ ' : '✗ '}${esc(a.text)}</p>`;
    for (const c of a.choices || []) out += `<div class="frRow"><span>${esc(c.name)}<span class="pcTag">·${esc(c.tag)}</span><small>${c.on ? 'on now' : ago(c.last)}</small></span><span class="frBtns"><button class="ghost" data-op="pick" data-pid="${esc(c.pid)}">Add</button></span></div>`;
    return out;
  }
  ask(op, text) {
    this.asking = { text, busy: true };
    clearTimeout(this.askT); this.askT = setTimeout(() => { this.asking = { ok: false, text: 'The server didn’t answer. Try again.' }; this.render(); }, 8000);
    this.act(op); this.render();
  }

  wire(card) {
    for (const cv of card.querySelectorAll('canvas[data-qr]')) { try { drawQr(cv, cv.dataset.qr, 4); } catch { cv.remove(); } }
    for (const b of card.querySelectorAll('[data-more]')) b.addEventListener('click', (e) => { e.preventDefault(); const p = b.dataset.more; if (this.open.has(p)) this.open.delete(p); else this.open.add(p); this.render(); });
    for (const b of card.querySelectorAll('button[data-op]')) b.addEventListener('click', (e) => { e.preventDefault(); this.click(b, card); });
    card.querySelector('input[data-op="hidden"]')?.addEventListener('change', (e) => this.act({ op: 'hidden', on: e.target.checked }));
    const input = card.querySelector('[data-in="tag"]');
    input?.addEventListener('input', () => { this.typed = input.value; });
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.click(card.querySelector('[data-op="find"]'), card); } e.stopPropagation(); });
  }

  click(b, card) {
    const op = b.dataset.op, pid = b.dataset.pid;
    this.msg = '';
    if (op === 'goto') { this.goTo?.(b.dataset.url); return; }
    if (op === 'join') { const f = this.data.friends.find((x) => x.pid === pid); if (f) this.joinFriend(f); return; }
    if (op === 'join-member') { const m = this.data.party?.members.find((x) => x.pid === pid); if (m) this.joinFriend(m); return; }
    if (op === 'party-accept' || op === 'party-decline') return this.act({ op, id: Number(b.dataset.id) });
    if (op === 'party-leave') return this.act({ op });
    if (op === 'copyInvite') { this.msg = copyNow(this.invite) ? 'Copied.' : 'Press and hold the link to copy it.'; return this.render(); }
    if (op === 'find') { const t = card.querySelector('[data-in="tag"]')?.value.trim(); if (t) this.ask({ op, tag: t }, `Looking for ${t}…`); return; }
    if (op === 'pick') return this.ask({ op: 'add', pid }, 'Sending…');
    if (op === 'add') return this.act({ op, id: Number(b.dataset.id) });
    if (op === 'invite') return this.act({ op });
    if (op === 'remove' || op === 'block') this.open.delete(pid);
    this.act({ op, pid });
  }
}

// An invite in the address (#invite=<token>, after the #): taken out of it at once, redeemed once connected
export function takeInviteFromAddress() {
  const m = /(?:^#|&)invite=([A-Za-z0-9_-]{6,32})/.exec(location.hash);
  if (!m) return null;
  const rest = location.hash.replace(/(^#|&)invite=[^&]+/, '').replace(/^#&/, '#');
  try { history.replaceState(null, '', location.pathname + location.search + (rest === '#' ? '' : rest)); } catch { /* ignore */ }
  return m[1];
}

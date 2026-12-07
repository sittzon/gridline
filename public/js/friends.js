// Friends on the page (docs/profile-plan.md step 3; the server's half is server/friends.js). The server sends who the
// player's friends are and where they are on it (S.FRIENDS), whenever that changes, to the title screen and in play
// alike; this draws it into every .friendsCard (the title's Friends box, the pause menu's Friends tab) and sends what
// the player does there (C.FRIEND): accept, decline, add a player in the match, add by name and tag, remove, block,
// appear offline, make an invite link, and Join a friend - their match, their side and squad.
// An invite link is this server's address with #invite=<token> after the # (never sent to the server as part of the
// address): the page that opens it redeems the token once it's connected, and the two are friends at once.
import { SQUAD_NAMES, TEAM_NAMES } from '/shared/constants.js';
import { drawQr } from '/fieldkit/client/qr.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ago = (t) => {
  if (!t) return 'not seen here yet';
  const m = (Date.now() - t) / 60000;
  return m < 60 ? 'seen within the hour' : m < 1440 ? `seen ${Math.round(m / 60)} h ago` : m < 2880 ? 'seen yesterday' : `seen ${Math.round(m / 1440)} days ago`;
};

export class FriendsUI {
  // send(op): to the server (C.FRIEND); join(friend): into their match; inGame(): whether the player is in a match;
  // notify(text): a line on screen in play (a request, a friend arriving)
  constructor({ send, join, inGame, notify }) {
    this.send = send; this.joinFriend = join; this.inGame = inGame; this.notify = notify;
    this.data = null;          // the last S.FRIENDS
    this.open = new Set();     // friends whose Remove / Block show
    this.pending = [];         // acts waiting for the connection to have a profile (an invite opened at load)
    this.msg = ''; this.invite = null; this.adding = false;
    this.seenRequests = null; this.seenHere = null;
  }
  // the ids in this match who are friends (the scoreboard and the squad picker mark them)
  get ids() { return new Set((this.data?.friends || []).filter((f) => f.here).map((f) => f.id)); }
  get count() { return (this.data?.friends || []).filter((f) => f.on).length; }

  update(d) {
    const first = !this.data;
    this.data = d;
    if (d.note) this.msg = d.note;
    if (d.invite) this.invite = `${location.origin}/#invite=${d.invite}`;
    // in play: a new request, or a friend come into this match, said on screen
    const req = new Set(d.requests.map((r) => r.pid)), here = new Set(d.friends.filter((f) => f.here).map((f) => f.pid));
    if (!first && this.inGame()) {
      for (const r of d.requests) if (!this.seenRequests?.has(r.pid)) this.notify(`${r.name} wants to be your friend: see the menu’s Friends tab`);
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
    const html = this.html();
    for (const c of cards) { c.innerHTML = html; this.wire(c); }
    for (const el of document.querySelectorAll('.friendsCount')) el.textContent = this.count ? `· ${this.count} on` : '';
  }

  html() {
    const d = this.data;
    if (!d) return '<p class="note">Connecting…</p>';
    const tag = (x) => `<span class="pcTag">·${esc(x.tag)}</span>`, title = !this.inGame();
    let out = '';
    if (d.requests.length) {
      out += '<div class="sect">Requests</div>';
      for (const r of d.requests) out += `<div class="frRow"><span>${esc(r.name)}${tag(r)}</span><span class="frBtns"><button class="ghost" data-op="accept" data-pid="${r.pid}">Accept</button><button class="ghost" data-op="decline" data-pid="${r.pid}">Decline</button></span></div>`;
    }
    out += '<div class="sect">Friends</div>';
    if (!d.friends.length) out += '<p class="note">No friends yet. Add a player in your match, ask for someone’s name and tag, or send an invite link.</p>';
    for (const f of d.friends) {
      let where = ago(f.last);
      if (f.on === 'title') where = 'on the title screen';
      else if (f.on === 'play') where = f.here ? `in this match · ${TEAM_NAMES[f.team]} · ${SQUAD_NAMES[f.squad]}` : `${esc(f.matchName)} · ${TEAM_NAMES[f.team]} · ${SQUAD_NAMES[f.squad]}`;
      const join = f.on === 'play' && !f.here && title ? `<button class="ghost" data-op="join" data-pid="${f.pid}">Join</button>` : '';
      out += `<div class="frRow${f.on ? ' on' : ''}"><span><button class="link frName" data-more="${f.pid}">${esc(f.name)}</button>${tag(f)}<small>${where}</small></span><span class="frBtns">${join}</span></div>`;
      if (this.open.has(f.pid)) out += `<div class="frMore"><button class="ghost" data-op="remove" data-pid="${f.pid}">Remove</button><button class="ghost danger" data-op="block" data-pid="${f.pid}">Block</button></div>`;
    }
    for (const a of d.asked) out += `<div class="frRow"><span>${esc(a.name)}${tag(a)}<small>request sent</small></span><span class="frBtns"><button class="ghost" data-op="remove" data-pid="${a.pid}">Cancel</button></span></div>`;
    if (d.here.length) {
      out += '<div class="sect">In this match</div>';
      for (const h of d.here) out += `<div class="frRow"><span>${esc(h.name)}${tag(h)}<small>${TEAM_NAMES[h.team]}</small></span><span class="frBtns"><button class="ghost" data-op="add" data-id="${h.id}">Add friend</button></span></div>`;
    }
    out += '<div class="sect">Add a friend</div>'
      + '<div class="pcUse"><input data-in="tag" placeholder="Name·a3f9" autocomplete="off" spellcheck="false" maxlength="24"><button class="ghost" data-op="find">Add</button></div>'
      + '<p class="note">Their name and the four characters after it, as their Profile shows it.</p>'
      + '<div class="pcActs"><button class="ghost" data-op="invite">Invite link</button></div>';
    if (this.invite) out += `<div class="pcQr"><canvas data-qr="${esc(this.invite)}"></canvas></div><div class="pcCode"><code class="frLink">${esc(this.invite)}</code><button class="ghost" data-op="copyInvite">Copy</button></div><p class="note">Whoever opens this on this server becomes your friend. It works for a week.</p>`;
    if (d.blocked.length) {
      out += '<div class="sect">Blocked</div>';
      for (const b of d.blocked) out += `<div class="frRow"><span>${esc(b.name)}${tag(b)}</span><span class="frBtns"><button class="ghost" data-op="unblock" data-pid="${b.pid}">Unblock</button></span></div>`;
    }
    out += `<label class="frHide row"><input type="checkbox" data-op="hidden"${d.hidden ? ' checked' : ''}> Appear offline</label>`;
    if (this.msg) out += `<p class="note pcMsg">${esc(this.msg)}</p>`;
    return out;
  }

  wire(card) {
    for (const cv of card.querySelectorAll('canvas[data-qr]')) { try { drawQr(cv, cv.dataset.qr, 4); } catch { cv.remove(); } }
    for (const b of card.querySelectorAll('[data-more]')) b.addEventListener('click', (e) => { e.preventDefault(); const p = b.dataset.more; if (this.open.has(p)) this.open.delete(p); else this.open.add(p); this.render(); });
    for (const b of card.querySelectorAll('button[data-op]')) b.addEventListener('click', (e) => { e.preventDefault(); this.click(b, card); });
    card.querySelector('input[data-op="hidden"]')?.addEventListener('change', (e) => this.act({ op: 'hidden', on: e.target.checked }));
    const input = card.querySelector('[data-in="tag"]');
    input?.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); this.click(card.querySelector('[data-op="find"]'), card); } e.stopPropagation(); });
  }

  click(b, card) {
    const op = b.dataset.op, pid = b.dataset.pid;
    this.msg = '';
    if (op === 'join') { const f = this.data.friends.find((x) => x.pid === pid); if (f) this.joinFriend(f); return; }
    if (op === 'copyInvite') { this.msg = copyNow(this.invite) ? 'Copied.' : 'Press and hold the link to copy it.'; return this.render(); }
    if (op === 'find') { const t = card.querySelector('[data-in="tag"]')?.value.trim(); if (t) this.act({ op, tag: t }); return; }
    if (op === 'add') return this.act({ op, id: Number(b.dataset.id) });
    if (op === 'invite') return this.act({ op });
    if (op === 'remove' || op === 'block') this.open.delete(pid);
    this.act({ op, pid });
  }
}

// copied in the tap itself (as the Profile card does: public/js/profile-card.js)
function copyNow(text) {
  const t = document.createElement('textarea');
  t.value = text; t.readOnly = true;
  t.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
  document.body.append(t);
  let ok = false;
  try { t.focus(); t.select(); t.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch { ok = false; }
  t.remove();
  return ok;
}

// An invite in the address (#invite=<token>, after the #): taken out of it at once, redeemed once connected
export function takeInviteFromAddress() {
  const m = /(?:^#|&)invite=([A-Za-z0-9_-]{6,32})/.exec(location.hash);
  if (!m) return null;
  const rest = location.hash.replace(/(^#|&)invite=[^&]+/, '').replace(/^#&/, '#');
  try { history.replaceState(null, '', location.pathname + location.search + (rest === '#' ? '' : rest)); } catch { /* ignore */ }
  return m[1];
}

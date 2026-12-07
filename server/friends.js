// Friends (docs/profile-plan.md step 3). A friendship is two players each wanting it: each one's profile document has
// the other as FRIEND (server/profiles.js; the map travels with the profile code, so a friendship made on one server
// holds on any other both play on). One asking alone is a request, shown to the other until they accept, decline
// (NONE, newer than the ask) or block (BLOCKED: no more requests, never shown them). Each server knows only who is
// connected to it: a player's friends here, where they are (a match, its side and squad, or the title screen), when
// it last saw the others - presence, sent as S.FRIENDS (long str JSON) to every connection with a profile, players and
// title-screen viewers alike, whenever what it says changes (checked every couple of seconds, and at once after an
// act). A player who appears offline (their document's `hidden`) is shown to no one.
// Acts come as C.FRIEND (long str JSON { op, ... }): add (a player in the same match by id, or a profile by key),
// accept, decline, remove, block, unblock, find (by name and tag: Magnus·a3f9, among the profiles this server has
// seen), hidden (appear offline), invite (a link's token: whoever opens it and this player are friends at once) and
// redeem (a token). What an act changes in a player's own document goes back to them as S.PROFILE, so their copy -
// the one that travels - has it.
import { S, Writer, writeLongStr } from '../shared/protocol.js';
import { FRIEND, NONE, BLOCKED, PID, tagOf } from './profiles.js';
import { SQUAD_SIZE } from '../shared/constants.js';

// Parties (step 5): friends grouped on this server - a squad's worth at most - who go into matches as one. Its leader
// invites (a friend on now, mutual), each answers; when the leader goes into a match, the members on the title follow
// at once (S.FRIENDS' one-off `follow`: the page joins that match with the leader as its friend to join, so into the
// leader's side and squad); members already playing elsewhere are told and get a Join. A member away longer than
// PARTY_AWAY leaves it; a leader who leaves hands it to the next member; one left alone with no invites out ends it.
// Parties are this server's alone and don't outlive it.
export const PARTY_MAX = SQUAD_SIZE, PARTY_AWAY = 120000;

const send = (conn, bytes) => { try { conn?.send(bytes); } catch { /* socket gone */ } };

export class Friends {
  constructor({ lobby, profiles, log = console.log }) {
    this.lobby = lobby; this.profiles = profiles; this.log = log;
    this.last = new WeakMap();    // conn -> the presence JSON it was sent last
    this.notes = new WeakMap();   // conn -> a one-off line for it ({ note }, { invite } or { follow })
    this.parties = new Map();     // id -> { id, leader, members: [pid], pending: Set(pid invited), away: Map(pid -> since) }
    this.partyOf = new Map();     // pid -> party id
    this.partyInvites = new Map();   // pid -> Map(party id -> { from, at })
    this.nextParty = 1;
  }

  // ---- parties
  partyFor(pid) { return this.parties.get(this.partyOf.get(pid)) ?? null; }
  leaveParty(pid) {
    const party = this.partyFor(pid);
    if (!party) return null;
    party.members = party.members.filter((m) => m !== pid);
    this.partyOf.delete(pid); party.away.delete(pid);
    if (party.leader === pid) party.leader = party.members[0] ?? null;
    if (!party.members.length || (party.members.length === 1 && !party.pending.size)) this.endParty(party);
    return party;
  }
  endParty(party) {
    for (const m of party.members) this.partyOf.delete(m);
    for (const i of party.pending) this.partyInvites.get(i)?.delete(party.id);
    this.parties.delete(party.id);
  }
  partyView(pid, on) {
    const party = this.partyFor(pid), invites = [...(this.partyInvites.get(pid) ?? [])].filter(([id]) => this.parties.has(id));
    const out = { party: null, partyInvites: invites.map(([id, i]) => ({ id, from: this.nameOf(i.from, '', on), tag: tagOf(i.from) })) };
    if (party) {
      const me = on.get(pid);
      out.party = {
        id: party.id, leader: party.leader, lead: party.leader === pid, full: party.members.length + party.pending.size >= PARTY_MAX,
        members: party.members.map((m) => {
          const o = on.get(m), item = { pid: m, name: this.nameOf(m, '', on), tag: tagOf(m), leader: m === party.leader, you: m === pid };
          if (o) { Object.assign(item, { on: o.playing ? 'play' : 'title', match: o.match.id, matchName: o.match.name }); if (o.match.code) item.code = o.match.code; if (o.playing) Object.assign(item, { team: o.p.team, squad: o.p.squad, here: !!me?.playing && me.match === o.match }); }
          return item;
        }),
        pending: [...party.pending].map((m) => ({ pid: m, name: this.nameOf(m, '', on), tag: tagOf(m) })),
      };
    }
    return out;
  }
  // a player went into a match (server/lobby.js enter): a party's leader takes the members along
  joined(pid, match) {
    const party = this.partyFor(pid);
    if (!party || party.leader !== pid) return;
    const on = this.online();
    for (const m of party.members) {
      if (m === pid) continue;
      const o = on.get(m);
      if (!o) continue;
      if (!o.playing) this.notes.set(o.p.conn, { ...this.notes.get(o.p.conn), follow: { leader: pid, match: match.id, code: match.code || null, matchName: match.name } });
      else if (o.match !== match) this.notes.set(o.p.conn, { note: `Your party’s leader went to ${match.name}: join them from the Friends box.` });
    }
    this.push(new Set(party.members));
  }

  // who is connected here with a profile: pid -> { match, p, playing }
  online() {
    const on = this.on = new Map();
    for (const m of this.lobby.matches.values()) {
      for (const p of m.game.players.values()) if (!p.bot && p.pid && p.conn) on.set(p.pid, { match: m, p, playing: true });
      for (const v of m.game.spectators) if (v.pid && v.conn && !v.passive && !on.has(v.pid)) on.set(v.pid, { match: m, p: v, playing: false });
    }
    return on;
  }
  // a player's name: as they're playing under it now if they're on, else as this server last knew it
  nameOf(pid, fallback = '', on = this.on) { const p = on?.get(pid)?.p; if (p?.name) return p.name; const r = this.profiles.get(pid); return r?.name || r?.doc?.name?.[0] || fallback || 'Soldier'; }

  // what a player is shown: their friends (where they are), the requests to them, theirs not answered yet, whom they
  // blocked, and the players beside them in their match they could ask
  view(pid, on) {
    const P = this.profiles, mine = P.friendsOf(pid), me = on.get(pid);
    const friends = [], asked = [], blocked = [], requests = [], here = [];
    for (const [f, e] of Object.entries(mine)) {
      if (e[2] === BLOCKED) { blocked.push({ pid: f, name: e[0] || this.nameOf(f), tag: tagOf(f) }); continue; }
      if (e[2] !== FRIEND) continue;
      if (P.friendsOf(f)[pid]?.[2] !== FRIEND) { asked.push({ pid: f, name: e[0] || this.nameOf(f), tag: tagOf(f) }); continue; }
      const rec = P.get(f), o = on.get(f), item = { pid: f, name: this.nameOf(f, e[0]), tag: tagOf(f), last: rec?.last ?? null };
      if (o && !rec?.doc?.hidden?.[0]) {
        Object.assign(item, { on: o.playing ? 'play' : 'title', match: o.match.id, matchName: o.match.name });
        if (o.match.code) item.code = o.match.code;   // (a private match: a friend may follow them in)
        if (o.playing) Object.assign(item, { team: o.p.team, squad: o.p.squad, here: !!me?.playing && me.match === o.match, id: o.p.id });
      }
      friends.push(item);
    }
    for (const r of P.wanting(pid)) {
      if (r === pid) continue;
      const m = mine[r], theirs = P.friendsOf(r)[pid];
      if (!theirs || theirs[2] !== FRIEND || m?.[2] === FRIEND || m?.[2] === BLOCKED || (m?.[2] === NONE && m[1] >= theirs[1])) continue;
      requests.push({ pid: r, name: this.nameOf(r), tag: tagOf(r) });
    }
    if (me?.playing) {
      for (const q of me.match.game.players.values()) {
        if (q.bot || !q.pid || q.pid === pid || !q.conn || mine[q.pid]?.[2] === FRIEND || mine[q.pid]?.[2] === BLOCKED) continue;
        if (requests.some((x) => x.pid === q.pid)) continue;
        here.push({ id: q.id, pid: q.pid, name: q.name, tag: tagOf(q.pid), team: q.team });
      }
    }
    friends.sort((a, b) => (!!b.on - !!a.on) || a.name.localeCompare(b.name));
    return { friends, asked, requests, blocked, here, hidden: !!P.get(pid)?.doc?.hidden?.[0], ...this.partyView(pid, on) };
  }

  // presence to every connection with a profile whose view changed (only: those named)
  push(only = null) {
    const on = this.online(), t = Date.now();
    for (const party of [...this.parties.values()]) for (const m of [...party.members]) {   // (members long gone leave)
      if (on.has(m)) { party.away.delete(m); continue; }
      if (!party.away.has(m)) party.away.set(m, t);
      else if (t - party.away.get(m) > PARTY_AWAY) { this.leaveParty(m); only?.add?.(party.leader); }
    }
    for (const [pid, o] of on) {
      if (only && !only.has(pid)) continue;
      const v = this.view(pid, on), extra = this.notes.get(o.p.conn);
      const json = JSON.stringify(extra ? { ...v, ...extra } : v);
      if (!extra && this.last.get(o.p.conn) === json) continue;
      this.notes.delete(o.p.conn);
      this.last.set(o.p.conn, extra ? '' : json);
      send(o.p.conn, writeLongStr(new Writer(1024).u8(S.FRIENDS), json).bytes());
    }
  }
  // a player's document as this server now has it, to their client (an act changed it here)
  sendDoc(pid, on) {
    const o = on.get(pid);
    if (o) send(o.p.conn, writeLongStr(new Writer(1024).u8(S.PROFILE), JSON.stringify(this.profiles.doc(pid))).bytes());
  }

  // an act (C.FRIEND) from player or viewer p in match
  op(p, match, text) {
    const pid = p.pid, P = this.profiles;
    if (!pid || typeof text !== 'string' || text.length > 512) return;
    let c; try { c = JSON.parse(text); } catch { return; }
    if (!c || typeof c !== 'object') return;
    const on = this.online(), touched = new Set([pid]), note = (t) => this.notes.set(p.conn, { note: t });
    const other = typeof c.pid === 'string' && PID.test(c.pid) && c.pid !== pid ? c.pid : null;
    const ask = (to, name) => { P.setFriend(pid, to, name, FRIEND); touched.add(to); };
    switch (c.op) {
      case 'add': {
        if (Number.isInteger(c.id)) {
          const q = match?.game.players.get(c.id);
          if (!q || q.bot || !q.pid || q.pid === pid) return note('They have no profile here to be friends with.');
          ask(q.pid, q.name); note(P.friendsOf(q.pid)[pid]?.[2] === FRIEND ? `You and ${q.name} are friends.` : `Friend request sent to ${q.name}.`);
        } else if (other) { const n = this.nameOf(other, c.name); ask(other, n); note(P.friendsOf(other)[pid]?.[2] === FRIEND ? `You and ${n} are friends.` : `Friend request sent to ${n}.`); }
        break;
      }
      case 'accept': if (other) { const n = this.nameOf(other); ask(other, n); note(`You and ${n} are friends.`); } break;
      case 'decline': case 'remove': case 'unblock': if (other) { P.setFriend(pid, other, this.nameOf(other), NONE); touched.add(other); } break;
      case 'block': if (other) { P.setFriend(pid, other, this.nameOf(other), BLOCKED); touched.add(other); note(`${this.nameOf(other)} can’t send you requests or see you online.`); } break;
      case 'find': {
        const m = /^(.{1,16}?)\s*[·.#]\s*([0-9a-f]{4})$/i.exec(String(c.tag || '').trim());
        if (!m) return note('Write their name and tag, like Magnus·a3f9.');
        const n0 = m[1].toLowerCase(), t0 = m[2].toLowerCase();   // (those on now, whether or not this server has a record of them yet, and those it has)
        const found = [...new Set([...[...on.keys()].filter((x) => tagOf(x) === t0 && this.nameOf(x, '', on).toLowerCase() === n0), ...P.byTag(m[1], m[2])])].filter((x) => x !== pid);
        if (found.length !== 1) return note(found.length ? 'More than one player has that name and tag here.' : `No one called ${m[1]}·${m[2]} has played on this server.`);
        const n = this.nameOf(found[0]); ask(found[0], n);
        note(P.friendsOf(found[0])[pid]?.[2] === FRIEND ? `You and ${n} are friends.` : `Friend request sent to ${n}.`);
        break;
      }
      case 'hidden': P.saveDoc(pid, { hidden: [!!c.on, Date.now()] }); break;
      case 'party-invite': {   // (a friend - mutual - on this server now)
        if (!other || !on.has(other) || P.friendsOf(pid)[other]?.[2] !== FRIEND || P.friendsOf(other)[pid]?.[2] !== FRIEND) return note('You can invite a friend who is on this server now.');
        let party = this.partyFor(pid);
        if (party && party.members.includes(other)) return note(`${this.nameOf(other, '', on)} is in your party already.`);
        if (!party) { party = { id: this.nextParty++, leader: pid, members: [pid], pending: new Set(), away: new Map() }; this.parties.set(party.id, party); this.partyOf.set(pid, party.id); }
        if (party.members.length + party.pending.size >= PARTY_MAX) return note(`A party is ${PARTY_MAX} at most: a squad.`);
        party.pending.add(other);
        let inv = this.partyInvites.get(other); if (!inv) this.partyInvites.set(other, (inv = new Map()));
        inv.set(party.id, { from: pid, at: Date.now() });
        for (const m of party.members) touched.add(m); touched.add(other);
        note(`Invited ${this.nameOf(other, '', on)} to your party.`);
        break;
      }
      case 'party-accept': case 'party-decline': {
        const id = Number(c.id), party = this.parties.get(id);
        this.partyInvites.get(pid)?.delete(id);
        if (!party) return note('That party has broken up.');
        party.pending.delete(pid);
        for (const m of party.members) touched.add(m);
        if (c.op === 'party-decline') { if (party.members.length === 1 && !party.pending.size) this.endParty(party); break; }
        if (party.members.length >= PARTY_MAX) return note('That party is full.');
        if (this.partyFor(pid) && this.partyFor(pid) !== party) for (const m of this.leaveParty(pid)?.members ?? []) touched.add(m);
        party.members.push(pid); this.partyOf.set(pid, party.id);
        note(`You joined ${this.nameOf(party.leader, '', on)}’s party.`);
        const lead = on.get(party.leader);   // (the leader in a match already: off after them)
        if (lead?.playing && !on.get(pid)?.playing) this.notes.set(p.conn, { ...this.notes.get(p.conn), follow: { leader: party.leader, match: lead.match.id, code: lead.match.code || null, matchName: lead.match.name } });
        break;
      }
      case 'party-leave': { const party = this.leaveParty(pid); for (const m of party?.members ?? []) touched.add(m); break; }
      case 'party-kick': {
        const party = this.partyFor(pid);
        if (!party || party.leader !== pid || !other || !party.members.includes(other)) return;
        this.leaveParty(other); for (const m of party.members) touched.add(m); touched.add(other);
        const o = on.get(other); if (o) this.notes.set(o.p.conn, { note: `${this.nameOf(pid, '', on)} took you out of their party.` });
        break;
      }
      case 'invite': { const token = P.invite(pid); if (token) this.notes.set(p.conn, { invite: token }); break; }
      case 'redeem': {
        const by = P.invitedBy(c.token);
        if (!by) return note('That invite has run out. Ask for a new one.');
        if (by === pid) return note('That’s your own invite.');
        const myName = p.name || this.nameOf(pid);
        P.setFriend(pid, by, this.nameOf(by), FRIEND); P.setFriend(by, pid, myName, FRIEND);   // (the invite was theirs to give)
        touched.add(by); note(`You and ${this.nameOf(by)} are friends.`);
        break;
      }
      default: return;
    }
    for (const t of touched) this.sendDoc(t, on);
    if (!this.notes.has(p.conn)) this.last.delete(p.conn);
    this.push(touched);
  }
}

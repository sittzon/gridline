// Sides and squads as players pick them (server/game.js switchTeam, switchSquad, assignSquad, fillSquads, gather; server/
// commands.js squad; server/friends.js parties and requests by callsign; public/js/squads.js the order they're listed in).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { registerHooks } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Game } from '../server/game.js';
import { MapFiles } from '../server/maps.js';
import { Friends } from '../server/friends.js';
import { createProfiles, tagOf } from '../server/profiles.js';
import { runCommand } from '../server/commands.js';
import { C, S, Reader, Writer, readLongStr } from '../shared/protocol.js';
import { SQUAD_SIZE, SQUAD_NAMES } from '../shared/constants.js';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
registerHooks({ resolve: (s, c, next) => next(/^\/(fieldkit|shared)\//.test(s) ? pathToFileURL(root + s).href : s, c) });
const { squadList } = await import('../public/js/squads.js');

const maps = new MapFiles();
const pid = () => randomBytes(32).toString('base64url');
// a player on a socket that goes nowhere, what it's told in chat kept in `said` (Game.say)
const sock = () => ({ open: true, bufferedAmount: 0, on() {}, off() {}, terminate() {}, close() {}, sent: [], send(b) { this.sent.push(b); } });
function match(bots = 24, opts = {}) {
  const game = new Game({ maps, seed: 1337, bots, log: () => {}, weather: 'clear', ...opts }), said = new Map(), say = game.say;
  game.say = function (p, text) { said.set(p, [...(said.get(p) || []), text]); say.call(this, p, text); };
  const join = (name, key = pid(), withPid = '') => game.attach(sock(), randomBytes(6).toString('hex'), name, 'x', '', key, withPid);
  const says = (p) => (said.get(p) || []).join(' | ');
  const people = (team, squad) => [...game.players.values()].filter((q) => q.team === team && (squad === undefined || q.squad === squad));
  const ask = (p, type, v) => game.onMessage(p, type, new Reader(new Writer(2).u8(v).bytes()));
  return { game, join, says, people, ask };
}
const place = (p) => [p.team, p.squad];

test('sides: four friends can all be on one, bots or none, whoever has more', () => {
  for (const bots of [0, 24]) {
    const { game, join, people, ask } = match(bots);
    const four = ['Ada', 'Bo', 'Cy', 'Di'].map((n) => join(n));
    for (const p of four) ask(p, C.TEAM, 1);
    assert.deepEqual(four.map((p) => p.team), [1, 1, 1, 1], `${bots} bots`);
    assert.equal(new Set(four.map((p) => p.squad)).size, 1, 'and beside each other');
    if (bots) assert.ok(Math.abs(people(0).length - people(1).length) <= 1, 'the bots even it out');
    ask(four[0], C.TEAM, 0); ask(four[0], C.TEAM, 1);
    assert.equal(four[0].team, 1, 'there and back');
    assert.equal(game.humans(), 4);
  }
});

test('sides: with a crowd on one, its bots go over to the other, and come back as the crowd goes', () => {
  const { game, join, people, ask } = match(24, { botsFixed: false });
  const bots = (t) => people(t).filter((q) => q.bot).length, gap = () => Math.abs(people(0).length - people(1).length);
  const crowd = Array.from({ length: 9 }, (_, i) => join(`P${i}`));
  for (const p of crowd) { ask(p, C.TEAM, 1); assert.ok(gap() <= 1, 'level after every switch'); }
  assert.equal(crowd.filter((p) => p.team === 1).length, 9);
  assert.ok(bots(0) >= bots(1) + 8, `${bots(0)} bots against the crowd, ${bots(1)} with it`);
  // far out of step (all of them moved at once): evened out in one go, not four at a time
  for (const q of people(0)) if (q.bot) game.assignSquad(q, 1);
  assert.ok(gap() > 8); game.balanceBots(); assert.ok(gap() <= 1);
  for (const p of crowd.slice(0, 6)) game.removePlayer(p);
  game.balanceBots(); assert.ok(gap() <= 1);
  // more players on a side than there are soldiers against them: every bot is on the other
  const few = match(3), four = ['A', 'B', 'C', 'D', 'E'].map((n) => few.join(n));
  for (const p of four) few.ask(p, C.TEAM, 0);
  assert.deepEqual([0, 1].map((t) => few.people(t).filter((q) => q.bot).length), [0, few.game.players.size - 5]);
});

test('sides: the bot that goes is one waiting to deploy, else one far from the players and not of their squad', () => {
  const { game, join, people } = match(24);
  const p = join('Ada'), mine = people(p.team).filter((q) => q.bot);
  game.spawn(p, 255); for (const b of mine) { game.spawn(b, 255); assert.ok(b.alive); }
  const mates = mine.filter((b) => b.squad === p.squad), others = mine.filter((b) => b.squad !== p.squad);
  assert.ok(mates.length && others.length > 1);
  mine.forEach((b, i) => { b.s.x = p.s.x + 5 + i; b.s.z = p.s.z; });
  mates[0].s.x = p.s.x + 300; others[1].s.x = p.s.x + 60;
  assert.equal(game.spareBot(p.team), others[1], 'the furthest, but for those of the squad');
  game.kill(mates.at(-1), null, 0, false, true);
  assert.equal(game.spareBot(p.team), mates.at(-1), 'one who is down goes before any on the field');
});

test('sides: a side full of bots makes room, one full of players says so', () => {
  const full = SQUAD_NAMES.length * SQUAD_SIZE, { game, join, people, says, ask } = match(full * 2, { maxPlayers: full * 2 });
  const p = join('Ada'), other = 1 - p.team;
  assert.equal(people(other).length, full);
  ask(p, C.TEAM, other);
  assert.equal(p.team, other);
  assert.ok(people(0).length <= full && people(1).length <= full);
  for (const q of people(p.team)) if (q !== p) { q.bot = null; q.pid = pid(); }
  const last = people(1 - p.team).find((q) => q.bot);
  last.bot = null; last.conn = sock();
  ask(last, C.TEAM, p.team);
  assert.equal(last.team, 1 - p.team);
  assert.match(says(last), /is full/);
});

test('squads: any with a place for a player can be picked, alive or not; a bot steps out of a full one', () => {
  const { game, join, people, says, ask } = match(24);
  const a = join('Ada');
  assert.equal(people(a.team, a.squad).length, SQUAD_SIZE, 'her squad is filled up with bots');
  const to = [0, 1, 2].find((i) => i !== a.squad), was = a.squad;
  assert.equal(people(a.team, to).length, SQUAD_SIZE, 'the other is full of bots');
  game.spawn(a, 255); assert.ok(a.alive);
  ask(a, C.SQUAD, to);
  assert.equal(a.squad, to); assert.ok(a.alive, 'nothing happens to her');
  for (const i of [was, to]) assert.equal(people(a.team, i).length, SQUAD_SIZE);
  // four players in one: a fifth is told, and stays where they are
  const more = ['Bo', 'Cy', 'Di'].map((n) => join(n));
  for (const p of more) { if (p.team !== a.team) ask(p, C.TEAM, a.team); ask(p, C.SQUAD, to); assert.equal(p.squad, to); }
  assert.match(says(a), /Bo joined your squad, /);
  const e = join('Ed'); if (e.team !== a.team) ask(e, C.TEAM, a.team);
  const at = e.squad;
  ask(e, C.SQUAD, to);
  assert.equal(e.squad, at); assert.match(says(e), new RegExp(`${SQUAD_NAMES[to]} is full`));
  assert.equal(people(a.team, to).filter((q) => q.bot).length, 0);
  ask(e, C.SQUAD, 200); assert.equal(e.squad, at, 'no such squad');
  for (const team of [0, 1]) for (let i = 0; i < SQUAD_NAMES.length; i++) assert.ok(people(team, i).length <= SQUAD_SIZE, 'none over its size');
});

test('squads: who has been in it longest leads, whatever their ids', () => {
  const { game, join, ask } = match(0);
  const x = join('X'), a = join('Ada'), b = join('Bo');
  for (const p of [a, b]) { if (p.team !== 0) ask(p, C.TEAM, 0); ask(p, C.SQUAD, 3); }
  game.removePlayer(x);
  const late = join('Late'); if (late.team !== 0) ask(late, C.TEAM, 0); ask(late, C.SQUAD, 3);
  assert.ok(late.id < a.id, 'a lower id');
  assert.equal(game.squadLeader(0, 3), a);
  ask(a, C.SQUAD, 4);
  assert.equal(game.squadLeader(0, 3), b);
});

test('the match commander puts a player in another squad; nobody else does', () => {
  const { game, join, says } = match(24);
  const cmd = join('Cmd'), p = join('Ada'), to = [0, 1, 2].find((i) => i !== p.squad), team = p.team;
  game.commandable = true; game.setCommander(cmd);
  assert.equal(runCommand(game, { cmd: 'squad', id: cmd.id, squad: to }, { by: p }).ok, false);
  assert.deepEqual(runCommand(game, { cmd: 'squad', id: p.id, squad: to }, { by: cmd }), { ok: true, msg: `Ada moved to ${SQUAD_NAMES[to]}` });
  assert.deepEqual(place(p), [team, to]);
  assert.match(says(p), /You were moved to/);
  assert.match(runCommand(game, { cmd: 'squad', id: p.id, squad: to }, { by: cmd }).msg, /already/);
  for (const c of [{ id: 999, squad: 1 }, { id: p.id, squad: 40 }, { id: p.id }]) assert.equal(runCommand(game, { cmd: 'squad', ...c }, { by: cmd }).ok, false);
});

// a lobby of one match, and its friends
function party(bots = 24) {
  const m = match(bots), profiles = createProfiles({ dir: null, enabled: false, log: () => {} }), M = { id: 1, name: 'Match', code: null, game: m.game };
  const friends = new Friends({ lobby: { matches: new Map([[1, M]]) }, profiles, log: () => {} });
  m.game.onMoved = (p) => friends.moved(p.pid);
  const join = (name) => { const p = m.join(name); profiles.saveDoc(p.pid, { name: [name, Date.now()] }); friends.joined(p.pid, M); return p; };
  const act = (p, op) => friends.op(p, M, JSON.stringify(op));
  const befriend = (a, b) => { act(a, { op: 'add', pid: b.pid }); act(b, { op: 'accept', pid: a.pid }); };
  const into = (lead, p) => { act(lead, { op: 'party-invite', pid: p.pid }); act(p, { op: 'party-accept', id: friends.partyFor(lead.pid).id }); };
  // what the server last sent a player of their friends that answers something they did
  const answer = (p) => { for (const b of [...p.conn.sent].reverse()) { const r = new Reader(b); if (r.u8() === S.FRIENDS) { const d = JSON.parse(readLongStr(r)); if (d.found) return d.found; } } return null; };
  return { ...m, friends, join, act, befriend, into, answer };
}

test('a party made in a match is one squad at once; its leader’s switches take it along, a member’s own stands', () => {
  const { game, join, befriend, into, ask, says, friends } = party();
  const a = join('Ada'), b = join('Bo'), c = join('Cy');
  ask(b, C.TEAM, 1 - a.team); ask(c, C.TEAM, a.team); ask(c, C.SQUAD, (a.squad + 1) % 3);
  befriend(a, b); befriend(a, c);
  into(a, c);
  assert.deepEqual(place(c), place(a), 'the same side: at once');
  into(a, b);
  assert.deepEqual(place(b), place(a), 'from the other side, not on the field');
  assert.match(says(b), /with your party/);
  ask(a, C.SQUAD, 5);
  assert.deepEqual([place(a), place(b), place(c)], [[a.team, 5], [a.team, 5], [a.team, 5]]);
  // Bo goes elsewhere, and is left there; Ada over to the other side: Cy, on the field, follows once he's down
  ask(b, C.SQUAD, 6); friends.push();
  assert.equal(b.squad, 6);
  game.spawn(c, 255); assert.ok(c.alive);
  ask(a, C.TEAM, 1 - a.team);
  assert.deepEqual(place(b), place(a), 'Bo, down, goes along');
  assert.notEqual(c.team, a.team); assert.ok(c.alive); assert.match(says(c), /when you’re next down/);
  game.kill(c, null, 0, false, true); friends.push();
  assert.deepEqual(place(c), place(a));
});

test('a party too many for the leader’s squad goes to another together', () => {
  const { game, join, befriend, into, ask } = party();
  const a = join('Ada'), b = join('Bo'), strangers = ['S1', 'S2', 'S3'].map(join);
  for (const p of [b, ...strangers]) if (p.team !== a.team) ask(p, C.TEAM, a.team);
  ask(b, C.SQUAD, 6); for (const s of strangers) { ask(s, C.SQUAD, a.squad); assert.equal(s.squad, a.squad); }
  befriend(a, b); into(a, b);
  assert.deepEqual(place(a), place(b));
  assert.notEqual(a.squad, strangers[0].squad);
});

test('friend requests by callsign: sent, nobody called that, several called that, asked or friends already', () => {
  const { join, act, answer } = party(0);
  const a = join('Ada'), b = join('Bo'), m1 = join('Magnus'), m2 = join('magnus');
  const find = (who) => { act(a, { op: 'find', tag: who }); return answer(a); };
  assert.deepEqual(find(' bo '), { ok: true, text: 'Friend request sent to Bo.' });
  assert.match(find('Bo').text, /asked Bo already/);
  act(b, { op: 'accept', pid: a.pid });
  assert.deepEqual(find('Bo'), { ok: true, text: 'You and Bo are friends already.' });
  assert.equal(find('Zed').ok, false); assert.match(find('Zed').text, /No player called Zed/);
  assert.equal(find('Ada').text, 'That’s you.'); assert.equal(find('').ok, false);
  const many = find('Magnus');
  assert.equal(many.ok, false); assert.match(many.text, /2 players are called/);
  assert.deepEqual(new Set(many.choices.map((c) => c.tag)), new Set([m1, m2].map((p) => tagOf(p.pid))));
  assert.deepEqual(find(`Magnus·${tagOf(m2.pid)}`), { ok: true, text: 'Friend request sent to magnus.' });
  act(a, { op: 'add', pid: m1.pid });   // (picked from the choices)
  assert.deepEqual(answer(a), { ok: true, text: 'Friend request sent to Magnus.' });
});

test('the list of squads: yours, friends’, the most players, bots’, one empty', () => {
  const roster = new Map(); let id = 0;
  const add = (squad, base, o = {}) => { id++; roster.set(id, { id, base, team: 0, squad, bot: 0, leader: 0, ...o }); return id; };
  add(0, 'b0', { bot: 1, leader: 1 }); add(0, 'b1', { bot: 1 });
  for (const n of ['P', 'Q', 'R', 'S']) add(1, n, { leader: +(n === 'R') });
  const pal = add(2, 'Pal', { leader: 1 }); add(2, 'b2', { bot: 1 });
  add(5, 'Me', { leader: 1 });
  add(3, 'Foe', { team: 1 });
  const l = squadList(roster, { team: 0, squad: 5, friends: new Set([pal]) });
  assert.deepEqual(l.map((s) => s.id), [5, 2, 1, 0, 3], 'and the other side’s are not in it');
  assert.deepEqual([l[0].mine, l[2].full, l[1].full, l[3].bots, l[4].humans.length + l[4].bots], [true, true, false, 2, 0]);
  assert.deepEqual(l[2].humans.map((p) => p.base), ['R', 'P', 'Q', 'S'], 'the leader first');
});

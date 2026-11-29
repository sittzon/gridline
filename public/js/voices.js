// Voice callouts (docs/aaa-plan.md 1c): short shouted lines from your own team over the squad radio, quiet, one at a
// time. The lines are files (sounds.json's vo_n_* for North, vo_s_* for South: two voices a team, Kokoro takes
// keyed through a radio, tools/sound/sources/recipe.json); a soldier keeps one of their team's two voices (by id). Nothing
// is synthesised in their place: without the files the radio is silent. main.js says() them from events it already
// has (throws, spots, kills, squad calls, flags, aid, damage; not reloads: too often).
//
// So it never becomes chatter: one line at a time (a line that comes while another plays is dropped, unless it
// matters more: `prio`), a gap after each, a line not repeated within its own cooldown, and each soldier heard at most
// once every few seconds. BF.voices: { off, level, say(line, team, who) }; ?voices=0 turns them off.
export const LINES = {   // id: [cooldown s, priority 1-3, chance]
  grenade: [6, 3, 1], man_down: [10, 3, 0.8], enemy_tank: [14, 3, 1], enemy_heli: [14, 3, 1],
  need_medic: [8, 2, 1], need_ammo: [10, 2, 1], taking_fire: [16, 2, 0.6], enemy_spotted: [12, 2, 0.7],
  flag_taken: [8, 2, 1], flag_lost: [8, 3, 1], capturing: [20, 1, 1], moving_up: [10, 2, 1],
  reviving: [8, 2, 1], smoke_out: [8, 1, 1], mine_down: [10, 1, 0.8], ammo_here: [16, 1, 1],
  thanks: [16, 1, 0.8],
};
const GAP = 0.35, SPEAKER = 4;   // s between lines; s before the same soldier speaks again

export class Voices {
  constructor(audio, { off = false } = {}) {
    this.audio = audio; this.off = off;
    this.level = 1;          // times the files' own gain (sounds.json: 0.35, low under the battle)
    this.busyUntil = 0; this.busyPrio = 0;
    this.lineAt = new Map(); this.speakerAt = new Map();
  }
  // team 0 North / 1 South; who: the soldier speaking (picks their voice); true when it was said
  say(line, team, who = 0) {
    const L = LINES[line], now = performance.now() / 1000;
    if (this.off || !L || (team !== 0 && team !== 1)) return false;
    const [cool, prio, chance] = L;
    if (now < (this.lineAt.get(line) ?? -1e9) + cool || now < (this.speakerAt.get(who) ?? -1e9) + SPEAKER) return false;
    if (now < this.busyUntil && prio <= this.busyPrio) return false;
    if (Math.random() > chance) { this.lineAt.set(line, now); return false; }   // (passed over: not again until its cooldown)
    const secs = this.audio.radio(`vo_${team ? 's' : 'n'}_${line}`, who & 1, this.level);
    if (!secs) return false;
    this.lineAt.set(line, now); this.speakerAt.set(who, now);
    this.busyUntil = now + secs + GAP; this.busyPrio = prio;
    this.lastSecs = secs;   // (how long it speaks: the speaker's face talks that long, faces.js)
    return true;
  }
}

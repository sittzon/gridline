// A bot under fire hides just past the far face of what's near it (BotBrain.findCover), however long it is: beside a
// crashed airliner's cabin (shared/wreck.js) shot at from across it, it crouches right behind the hull, out of sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../server/game.js';
import { WRECK } from '../shared/wreck.js';

test('cover behind a long wall: right behind it, hidden from the shooter', () => {
  let tried = 0;
  for (const seed of [6, 9, 19, 22, 31]) {
    const game = new Game({ seed, bots: 1, log: () => {} });
    const W = game.map.wreck;
    if (!W) continue;
    const bot = [...game.players.values()].find((p) => p.bot);
    const at = (u, v) => [W.x + W.c * u + W.s * v, W.z - W.s * u + W.c * v];
    for (const k of ['aft', 'fwd']) {
      const [u0, u1, v] = WRECK[k], um = (u0 + u1) / 2;
      // the bot 4 m off one side of the cabin, a third of the way along; the shooter 40 m off the other side
      const [bx, bz] = at(u0 + (u1 - u0) / 3, v - 4), [tx, tz] = at(um, v + 40);
      const by = game.map.heightAt(bx, bz), ty = game.map.heightAt(tx, tz) + 1.6;
      if (Math.abs(by - W.y[k]) > 1.2) continue;   // (the ground beside it not as low as the cabin's: leave it)
      Object.assign(bot.s, { x: bx, y: by, z: bz, alive: 1, veh: -1 });
      bot.bot.threat = [tx, ty, tz];
      const c = bot.bot.findCover();
      assert.ok(c, `${seed} ${k}: somewhere to hide`);
      const du = (c[0] - W.x) * W.c - (c[1] - W.z) * W.s, dv = (c[0] - W.x) * W.s + (c[1] - W.z) * W.c;
      assert.ok(Math.abs(dv - v) < WRECK.R + 2.5 && du > u0 - 2 && du < u1 + 2, `${seed} ${k}: right behind the cabin (u ${du.toFixed(1)}, v ${dv.toFixed(1)})`);
      tried++;
    }
    game.close?.();
  }
  assert.ok(tried >= 2, `tried beside ${tried} cabins`);
});

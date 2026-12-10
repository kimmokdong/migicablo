import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { createBot, botObserve, botInput, createCardBot, resolveOffer } from './bots';
const seed = process.argv[2] ?? 'b';
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed) });
const bot = createBot(sim, 'objective', seed), cb = createCardBot('balanced', seed);
let spd = 0, near = 0, n = 0, dmg = 0, inLen = 0;
for (let s = 0; s < 25 * 3600 && sim.player.alive; s++) {
  while (sim.pendingOffer) resolveOffer(cb, sim, false);
  const inp = botInput(bot, sim); inLen += Math.hypot(inp.moveX, inp.moveZ);
  sim.step(inp);
  const ev = sim.drainEvents(); botObserve(bot, ev);
  for (const e of ev) if (e.t === 'playerHit') dmg += e.amount;
  const p = sim.player; spd += Math.hypot(p.vx, p.vz); n++;
  const E = sim.enemies; for (let i = 0; i < E.count; i++) if (Math.hypot(E.x[i] - p.x, E.z[i] - p.z) < 4) near++;
  if (n === 600) { console.log(`t=${sim.time.toFixed(0)} spd=${(spd / n).toFixed(2)} input=${(inLen / n).toFixed(2)} near4m=${(near / n).toFixed(2)} dmg=${dmg.toFixed(0)} alive=${E.count} pos=${p.x.toFixed(0)},${p.z.toFixed(0)} lvl=${p.level}`); spd = near = n = dmg = inLen = 0; }
}

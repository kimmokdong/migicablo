import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { createBot, botObserve, botInput, createCardBot, scoreCard } from './bots';
const seed = process.argv[2] ?? 's6';
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed) });
const bot = createBot(sim, 'objective', seed), cb = createCardBot('balanced', seed);
console.log('pool', sim.elementPool.join(','));
let n = 0;
for (let s = 0; s < 8 * 3600 && sim.player.alive; s++) {
  let o; while ((o = sim.pendingOffer)) {
    const sc = o.cards.map(c => `${c.kind}:${c.id}=${scoreCard(cb, sim, c).toFixed(0)}`);
    let best = o.cards[0], bs = -1e9; for (const c of o.cards) { const v = scoreCard(cb, sim, c); if (v > bs) { bs = v; best = c; } }
    if (n++ < 30) console.log(sim.time.toFixed(0), o.reason, sc.join('  '), '->', best.id);
    sim.chooseOffer(best.key);
  }
  sim.step(botInput(bot, sim)); botObserve(bot, sim.drainEvents());
}

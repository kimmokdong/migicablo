import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { createBot, botInput, botObserve } from './bots';
const pol = (process.argv[2] ?? 'objective') as any;
const sim = createSim({ seed: 'a', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('a') });
const bot = createBot(sim, pol, 'a');
const inp = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
console.log('centroid', bot.cx, bot.cz, 'start', sim.player.x, sim.player.z);
for (let s = 0; s < 60 * 120; s++) {
  while (sim.pendingOffer) sim.chooseOffer(sim.pendingOffer.cards[0].key);
  botInput(bot, sim, inp); sim.step(inp); botObserve(bot, sim.drainEvents());
  if (s % 600 === 0) {
    const e = sim.enemies; let dmin = 1e9, sx = 0, sz = 0, n = 0;
    for (let i = 0; i < e.count; i++) { const d = Math.hypot(e.x[i] - sim.player.x, e.z[i] - sim.player.z); if (d < dmin) dmin = d; sx += e.x[i]; sz += e.z[i]; n++; }
    console.log(sim.time.toFixed(0), 'p', sim.player.x.toFixed(1), sim.player.z.toFixed(1), 'in', inp.moveX.toFixed(2), inp.moveZ.toFixed(2), 'n', n, 'dmin', dmin.toFixed(1), 'ecentroid', (sx / n).toFixed(1), (sz / n).toFixed(1), 'state0', e.state[0], 'vx0', e.vx[0]?.toFixed(2));
  }
}

import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { ENEMY_TYPES } from '../../src/data/enemies';
const sim = createSim({ seed: 'a', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('a') });
const inp = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
for (let s = 0; s < 60 * 120 && sim.player.alive; s++) {
  while (sim.pendingOffer) sim.chooseOffer(sim.pendingOffer.cards[0].key);
  sim.step(inp);
  for (const e of sim.drainEvents()) if (e.t === 'playerHit') {
    const E = sim.enemies; let best = -1, bd = 1e9;
    for (let i = 0; i < E.count; i++) { const d = Math.hypot(E.x[i] - sim.player.x, E.z[i] - sim.player.z); if (d < bd) { bd = d; best = i; } }
    console.log(sim.time.toFixed(2), 'hit', e.amount.toFixed(1), 'hp', sim.player.hp.toFixed(0), 'nearest', best >= 0 ? ENEMY_TYPES[E.type[best]].id + ' elite' + E.elite[best] + ' d' + bd.toFixed(1) : '-', 'n', E.count);
  }
}
console.log('end', sim.time.toFixed(1), sim.player.alive);

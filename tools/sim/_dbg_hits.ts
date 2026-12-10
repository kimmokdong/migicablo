import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import { createBot, botInput, botObserve, createCardBot, resolveOffer } from './bots';
import { ENEMY_TYPES } from '../../src/data/enemies';
import type { InputState } from '../../src/sim/api';
const seed = process.argv[2] ?? 'g1';
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: generateWorld(seed) });
const mb = createBot(sim, 'kite', seed), cb = createCardBot('balanced', seed);
const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
const by: Record<string, number> = {};
let steps = 0;
while (sim.player.alive && steps < 60 * 60 * 15) {
  if (sim.pendingOffer) { resolveOffer(cb, sim, false); continue; }
  botInput(mb, sim, input); sim.step(input); steps++;
  const ev = sim.drainEvents(); botObserve(mb, ev);
  for (const e of ev) if (e.t === 'playerHit') {
    // nearest enemy
    const E = sim.enemies; let b = -1, bd = 1e9;
    for (let i = 0; i < E.count; i++) { const d = Math.hypot(E.x[i] - e.x, E.z[i] - e.z); if (d < bd) { bd = d; b = i; } }
    const k = (b >= 0 && bd < 2.5 ? ENEMY_TYPES[E.type[b]].id + (E.elite[b] ? '*' : '') : 'ranged/zone') + (e.element ? ':' + e.element : '');
    by[k] = (by[k] ?? 0) + e.amount;
  }
}
console.log((steps / 60).toFixed(0), 's', Object.entries(by).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}=${Math.round(v)}`).join(' '));

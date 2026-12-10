// Debug: who damages the player? usage: tsx tools/sim/_dbg_death.ts <seed> [minutes]
import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { ENEMY_TYPES } from '../../src/data/enemies';
import { createBot, botObserve, botInput, createCardBot, resolveOffer } from './bots';
const seed = process.argv[2] ?? 'b', mins = Number(process.argv[3] ?? 25);
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed) });
const bot = createBot(sim, 'objective', seed), cb = createCardBot('balanced', seed);
const src: Record<string, number> = {};
const log: string[] = [];
for (let s = 0; s < mins * 3600 && sim.player.alive; s++) {
  while (sim.pendingOffer) resolveOffer(cb, sim, false);
  sim.step(botInput(bot, sim));
  const ev = sim.drainEvents(); botObserve(bot, ev);
  for (const e of ev) if (e.t === 'playerHit') {
    let tag = 'zone/fx';
    const E = sim.enemies; let bd = 1e9, bi = -1;
    for (let i = 0; i < E.count; i++) { const d = Math.hypot(E.x[i] - e.x, E.z[i] - e.z); if (d < bd) { bd = d; bi = i; } }
    if (bi >= 0 && bd < 0.5) tag = ENEMY_TYPES[E.type[bi]].id + (E.elite[bi] ? '*' + E.elite[bi] : '');
    else { let fk = ''; let fd = 1e9; for (const f of sim.fx) if (f.hostile) { const d = Math.hypot(f.x - e.x, f.z - e.z); if (d < fd) { fd = d; fk = f.kind; } } if (fd < 1) tag = fk; }
    src[tag] = (src[tag] ?? 0) + e.amount;
    log.push(`${sim.time.toFixed(1)} ${e.amount.toFixed(1)} ${tag} hp=${sim.player.hp.toFixed(0)} alive=${E.count} lvl=${sim.player.level}`);
  }
}
console.log('end', sim.time.toFixed(1), 'alive', sim.player.alive, 'level', sim.player.level);
console.log(Object.entries(src).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k}:${v.toFixed(0)}`).join(' '));
console.log(log.slice(-15).join('\n'));

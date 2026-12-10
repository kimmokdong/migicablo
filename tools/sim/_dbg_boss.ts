// Boss fight diagnostics (objective bot, generated world): boss hp % over time and player damage by source.
// usage: tsx tools/sim/_dbg_boss.ts <seed> [difficulty] [--god]
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import { createBot, botInput, botObserve, createCardBot, resolveOffer } from './bots';
import { ENEMY_TYPES } from '../../src/data/enemies';
import type { InputState } from '../../src/sim/api';
const seed = process.argv[2] ?? 'g1', diff = Number(process.argv[3] ?? 0) as 0 | 1 | 2;
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: diff, world: generateWorld(seed), dev: process.argv.includes('--god') ? { invincible: true } : undefined });
const mb = createBot(sim, 'objective', seed), cb = createCardBot('balanced', seed);
const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
const by: Record<string, number> = {};
let start = -1, steps = 0;
while (sim.player.alive && !sim.ctx.progress.runOver && steps < 60 * 60 * 30) {
  if (sim.pendingOffer) { resolveOffer(cb, sim, false); continue; }
  botInput(mb, sim, input); sim.step(input); steps++;
  const ev = sim.drainEvents(); botObserve(mb, ev);
  if (sim.bossActive && start < 0) { start = sim.time; console.log('boss start', start.toFixed(0), 'lvl', sim.player.level, 'hp', Math.round(sim.player.hp)); }
  if (start < 0) continue;
  for (const e of ev) {
    if (e.t === 'playerHit') {
      let src = 'contact?';
      let bd = 3;
      for (const f of sim.fx) if (f.hostile) { const d = Math.hypot(f.x - e.x, f.z - e.z); if (d < bd) { bd = d; src = f.kind; } }
      if (src === 'contact?') { const E = sim.enemies; for (let i = 0; i < E.count; i++) { const d = Math.hypot(E.x[i] - e.x, E.z[i] - e.z); if (d < 1) src = ENEMY_TYPES[E.type[i]].id; } }
      by[src] = (by[src] ?? 0) + e.amount;
    }
    if (e.t === 'boss') console.log((sim.time - start).toFixed(1), 's', JSON.stringify(e));
  }
  if (steps % 900 === 0) {
    const E = sim.enemies; let hp = '';
    for (let i = 0; i < E.count; i++) if (E.elite[i] === 3) hp = `${Math.round(100 * E.hp[i] / E.maxHp[i])}% (${Math.round(E.hp[i])})`;
    console.log(`+${(sim.time - start).toFixed(0)}s boss ${hp} player ${Math.round(sim.player.hp)} alive ${E.count}`);
  }
}
console.log('end', sim.time.toFixed(0), 'alive', sim.player.alive, 'fight', start >= 0 ? (sim.time - start).toFixed(0) + 's' : '-', JSON.stringify(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, Math.round(v)]))));

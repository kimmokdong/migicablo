// Diagnostic: objective bot on a generated world — does it reach a seal, and what do the seal events say?
//   npx tsx tools/sim/diag_seal.ts <seed> [minutes]
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import { createBot, botInput, botObserve, createCardBot, resolveOffer } from './bots';
const seed = process.argv[2] ?? 'ember-7', minutes = +(process.argv[3] ?? 6);
const world = generateWorld(seed);
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world, dev: { invincible: true } });
const bot = createBot(sim, 'objective', seed), cards = createCardBot('balanced', seed);
const seals = world.pois.filter((p) => String(p.kind).toLowerCase().includes('seal'));
console.log('pois kinds:', [...new Set(world.pois.map((p) => p.kind))].join(','), '| seals:', seals.map((p) => `#${p.id}(${p.x.toFixed(0)},${p.z.toFixed(0)})`).join(' '));
console.log('start:', sim.player.x.toFixed(1), sim.player.z.toFixed(1));
const counts: Record<string, number> = {}; let lastLog = -99; let minD = 1e9;
for (let i = 0; i < minutes * 3600; i++) {
  if (sim.pendingOffer) { resolveOffer(cards, sim, false); continue; }
  sim.step(botInput(bot, sim));
  const ev = sim.drainEvents(); botObserve(bot, ev);
  for (const e of ev) if (e.t === 'poi' || e.t === 'seal') { const k = e.t === 'seal' ? `seal.${e.stage}` : `poi.${e.state}`; counts[k] = (counts[k] ?? 0) + 1; if (e.t === 'poi' || e.stage !== 'progress') console.log(`  ${sim.time.toFixed(1)}s`, JSON.stringify(e)); }
  let d = 1e9; for (const s of seals) d = Math.min(d, Math.hypot(s.x - sim.player.x, s.z - sim.player.z)); minD = Math.min(minD, d);
  if (sim.time - lastLog >= 20) { lastLog = sim.time; console.log(`t=${sim.time.toFixed(0)} pos=(${sim.player.x.toFixed(1)},${sim.player.z.toFixed(1)}) nearestSeal=${d.toFixed(1)}m enemies=${sim.enemies.count}`); }
}
console.log('min distance to a seal:', minD.toFixed(1), 'event counts:', JSON.stringify(counts), 'seals', sim.sealsActivated, '/', sim.sealsRequired);

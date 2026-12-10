// Diagnose why the objective bot does not start the boss after 3 seals (gen world).
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import { createBot, botInput, botObserve, createCardBot, resolveOffer } from './bots';
import type { InputState } from '../../src/sim/api';
const seed = process.argv[2] ?? 'g4';
const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: generateWorld(seed), dev: process.argv.includes('--god') ? { invincible: true } : undefined });
const mb = createBot(sim, 'objective', seed), cb = createCardBot('balanced', seed);
const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
const core = sim.config.world.pois.find(p => p.kind === 'core');
console.log('core', core && { x: core.x.toFixed(1), z: core.z.toFixed(1) });
let steps = 0;
while (sim.player.alive && steps < 60 * 60 * 22 && !sim.ctx.progress.runOver) {
  if (sim.pendingOffer) { resolveOffer(cb, sim, false); continue; }
  botInput(mb, sim, input); sim.step(input); steps++;
  const ev = sim.drainEvents(); botObserve(mb, ev);
  for (const e of ev) if (e.t === 'seal' && e.stage === 'done' || e.t === 'boss' || (e.t === 'announce' && /core|collapse|boss/i.test(e.key))) console.log((sim.time).toFixed(1), JSON.stringify(e));
  if (steps % 600 === 0 && sim.time > 840 && core) console.log(sim.time.toFixed(0), 'd(core)=', Math.hypot(core.x - sim.player.x, core.z - sim.player.z).toFixed(1), 'open', sim.coreOpen, 'pos', sim.player.x.toFixed(1), sim.player.z.toFixed(1), 'move', input.moveX.toFixed(2), input.moveZ.toFixed(2), 'hp', Math.round(sim.player.hp));
}
console.log('end', sim.time.toFixed(0), 'alive', sim.player.alive);

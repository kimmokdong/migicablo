// In-run DPS of one spell (Lv given) next to the starter, kite bot, god mode, generated world, offers skipped.
// usage: tsx tools/sim/_dbg_spellrun.ts <level> <seconds> [seed]
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import { createBot, botInput, botObserve } from './bots';
import { BASE_SPELLS } from '../../src/data/spells';
import type { InputState } from '../../src/sim/api';
const lv = Number(process.argv[2] ?? 5), secs = Number(process.argv[3] ?? 240), seed = process.argv[4] ?? 'g1';
const world = generateWorld(seed);
const rows: string[] = [];
for (const d of BASE_SPELLS) {
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world, dev: { invincible: true, startSpells: d.id === 'emberBolt' ? [] : [{ id: d.id, level: lv }] } });
  sim.dev.grantSpell('emberBolt', lv);
  const mb = createBot(sim, 'kite', seed);
  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  let t = 0;
  while (t < secs * 60) {
    if (sim.pendingOffer) { sim.skipOffer(); continue; }
    botInput(mb, sim, input); sim.step(input); t++; botObserve(mb, sim.drainEvents());
  }
  const v = sim.player.spells.find(s => s.id === d.id)!, b = sim.player.spells.find(s => s.id === 'emberBolt')!;
  rows.push(`${d.id.padEnd(15)} Lv${lv} dps=${(v.damageDealt / secs).toFixed(1)}  (emberBolt alongside ${(b.damageDealt / secs).toFixed(1)})`);
}
console.log(rows.join('\n'));

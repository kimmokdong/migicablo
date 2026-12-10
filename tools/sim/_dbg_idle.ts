// Idle player (no movement, no casting: cast = 0) on a generated world — time of death per seed and difficulty.
import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import type { InputState } from '../../src/sim/api';
const diff = Number(process.argv[2] ?? 0) as 0 | 1 | 2;
for (const seed of process.argv.slice(3).length ? process.argv.slice(3) : ['fall-3', 'g1', 'g2']) {
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: diff, world: generateWorld(seed) });
  const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0 };
  let firstHit = -1;
  while (sim.player.alive && sim.time < 300) {
    if (sim.pendingOffer) { sim.skipOffer(); continue; }
    sim.step(inp);
    for (const e of sim.drainEvents()) if (e.t === 'playerHit' && firstHit < 0) firstHit = sim.time;
  }
  console.log(`idle ${seed} d${diff}: first hit ${firstHit.toFixed(1)} s, death ${sim.player.alive ? '>300' : sim.time.toFixed(1)} s`);
}

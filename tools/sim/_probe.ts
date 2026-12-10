import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
const sim = createSim({ seed: 'a', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('a') });
for (let s = 0; s < 600; s++) { while (sim.pendingOffer) sim.skipOffer(); sim.step({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false }); }
console.log('PROBE OK');

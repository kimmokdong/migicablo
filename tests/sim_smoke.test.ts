import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, simHash } from '../src/sim/sim';
import type { InputState } from '../src/sim/api';
import { makeArenaWorld } from '../src/world/testWorld';

function run(steps: number): { hash: string; time: number; maxStepMs: number; enemiesPeak: number; level: number; alive: boolean } {
  const sim = createSim({ seed: 'smoke', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('smoke') });
  const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  let maxStepMs = 0, enemiesPeak = 0;
  for (let s = 0; s < steps; s++) {
    if (sim.pendingOffer) { sim.chooseOffer(sim.pendingOffer.cards[0].key); }
    const a = s * 0.01;
    input.moveX = Math.cos(a); input.moveZ = Math.sin(a);
    input.dash = s % 240 === 120;
    input.ultimate = sim.player.ultCharge >= 1;
    input.interact = s % 30 === 0;
    const t0 = performance.now();
    sim.step(input);
    const dt = performance.now() - t0;
    if (s > 60 && dt > maxStepMs) maxStepMs = dt;
    if (sim.enemies.count > enemiesPeak) enemiesPeak = sim.enemies.count;
    sim.drainEvents();
  }
  return { hash: simHash(sim), time: sim.time, maxStepMs, enemiesPeak, level: sim.player.level, alive: sim.player.alive };
}

test('sim smoke: 60 s circling run, deterministic', () => {
  const a = run(3600);
  const b = run(3600);
  console.log(`smoke: time=${a.time.toFixed(2)} alive=${a.alive} level=${a.level} enemiesPeak=${a.enemiesPeak} maxStepMs=${a.maxStepMs.toFixed(2)} hash=${a.hash}`);
  // time ≈ 60 s unless the player died (the sim stops stepping once the run is over)
  assert.ok(Math.abs(a.time - 60) < 1e-6 || (!a.alive && a.time > 0), `time ${a.time}`);
  assert.equal(a.hash, b.hash);
});

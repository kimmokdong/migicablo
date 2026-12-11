// Bulwark frontal shield is beatable by a human (manual casting, 2026-12-11): frontal projectiles do 25 %, but
// ground eruptions (stoneSpires), lightning strikes (chainLightning) and hits from the flank (the shield turns at
// ≤ 1 rad/s) do full damage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState } from '../src/sim/api';

function setup(spell: string): { sim: Sim; id: number } {
  const sim = createSim({ seed: 'bulwark', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('bulwark'), dev: { noSpawn: true, invincible: true } });
  for (const s of sim.player.spells.slice()) sim.dev.removeSpell(s.id);
  sim.dev.grantSpell(spell, 1);
  sim.dev.spawnEnemy('bulwark', sim.player.x, sim.player.z + 8);
  const E = sim.enemies;
  return { sim, id: E.id[E.count - 1] };
}
function idx(sim: Sim, id: number): number { const E = sim.enemies; for (let i = 0; i < E.count; i++) if (E.id[i] === id) return i; return -1; }

/** Damage of ONE cast at the bulwark (held in place 8 m in front of the player). `flankAt`: teleport the player
 *  90° around the bulwark right before the cast. */
function oneCast(spell: string, flank = false): number {
  const { sim, id } = setup(spell);
  const p = sim.ctx.player;
  const bx = p.x, bz = p.z + 8;
  const hold = (k: number) => { const i = idx(sim, id); if (i >= 0) { sim.enemies.x[i] = bx; sim.enemies.z[i] = bz; } return i; };
  const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0, targetX: bx, targetZ: bz };
  for (let k = 0; k < 90; k++) { hold(k); sim.step(inp); sim.drainEvents(); }   // spawn-in finished, shield facing us
  if (flank) { p.x = bx + 6; p.z = bz + 3; }                          // dashed around to its side-back
  const i0 = hold(0); const hp0 = sim.enemies.hp[i0];
  inp.cast = 1;
  let cast = false;
  for (let k = 0; k < 90; k++) {
    hold(k); sim.step(inp);
    if (sim.drainEvents().some(e => e.t === 'cast')) { cast = true; inp.cast = 0; }
  }
  assert.ok(cast, `${spell} cast`);
  return hp0 - sim.enemies.hp[hold(0)];
}

test('bulwark: frontal projectile is mostly blocked; flank, ground eruption and lightning are not', () => {
  const front = oneCast('frostLances');
  const flank = oneCast('frostLances', true);
  const spire = oneCast('stoneSpires');
  const chain = oneCast('chainLightning');
  assert.ok(front > 0 && front < 4, `front frostLances ${front}`);
  assert.ok(flank > front * 2, `flank frostLances ${flank} vs front ${front}`);
  assert.ok(spire > 40, `stoneSpires ${spire}`);
  assert.ok(chain > 3, `chainLightning ${chain}`);          // 7 × armor 0.84 × guardian lightning resist; shielded would be < 1.5
});

// Print per-hit damage on a bulwark (shield flag, yaw) for one emberBolt cast, front vs flank.
import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { EF } from '../../src/sim/enemyStore';
for (const flank of [false, true]) {
  const sim = createSim({ seed: 'bulwark', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('bulwark'), dev: { noSpawn: true, invincible: true } });
  const p = sim.ctx.player; const bx = p.x, bz = p.z + 8;
  sim.dev.spawnEnemy('bulwark', bx, bz);
  const E = sim.enemies; const id = E.id[E.count - 1];
  const ix = () => { for (let i = 0; i < E.count; i++) if (E.id[i] === id) return i; return -1; };
  const inp = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0, targetX: bx, targetZ: bz };
  for (let k = 0; k < 90; k++) { const i = ix(); E.x[i] = bx; E.z[i] = bz; sim.step(inp); sim.drainEvents(); }
  if (flank) { p.x = bx + 6; p.z = bz + 3; }
  inp.cast = 1; let last = E.hp[ix()];
  for (let k = 0; k < 60; k++) {
    const i = ix(); E.x[i] = bx; E.z[i] = bz; sim.step(inp);
    if (sim.drainEvents().some(e => e.t === 'cast')) inp.cast = 0;
    const j = ix(); const hp = E.hp[j];
    if (hp !== last) { console.log(flank ? 'flank' : 'front', k, 'dmg', (last - hp).toFixed(2), 'shielded', (E as any).flags?.[j] & EF.Shielded, 'yaw', (E as any).yaw?.[j]?.toFixed(2), 'state', E.state[j]); last = hp; }
  }
}

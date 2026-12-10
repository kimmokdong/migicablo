import { createSim } from '../../src/sim/sim';
import { generateWorld } from '../../src/world/index';
import type { InputState } from '../../src/sim/api';
const seed = 'ttk';
const world = generateWorld(seed);
function ttk(ch: string, type: string, elite: number, minute: number, level = 1) {
  const sim = createSim({ seed, characterId: ch, difficulty: 0, world, dev: { noSpawn: true, invincible: true } });
  if (level > 1) sim.dev.grantSpell(sim.player.spells[0].id, level);
  sim.dev.setTime(minute * 60);
  const p = sim.player;
  sim.dev.spawnEnemy(type, p.x + 7, p.z, elite ? { elite } : undefined);
  const E = sim.enemies; const id = E.id[E.count - 1];
  let t = 0, casts = 0; const hp0 = E.hp[E.count - 1];
  const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 1 };
  while (t < 60 * 30) {
    let i = -1; for (let k = 0; k < E.count; k++) if (E.id[k] === id && E.state[k] !== 3) i = k;
    if (i < 0) break;
    inp.targetX = E.x[i]; inp.targetZ = E.z[i];
    sim.step(inp); t++;
    for (const e of sim.drainEvents()) if (e.t === 'cast') casts++;
    // keep the enemy from reaching the player: hold it in place
    if (i < E.count) { E.x[i] = p.x + 7; E.z[i] = p.z; }
  }
  return `${ch}/${sim.player.spells[0].id} Lv${level} vs ${type}${elite ? '*' : ''} @${minute}m hp=${Math.round(hp0)}: ${(t / 60).toFixed(2)}s, ${casts} casts`;
}
for (const ch of ['emberPilgrim', 'frostArchivist', 'stormWanderer']) {
  for (const [m, lv] of [[0, 1], [10, 3], [18, 5]] as const) {
    console.log(ttk(ch, 'shardling', 0, m, lv));
    console.log(ttk(ch, 'wisp', 0, m, lv));
    console.log(ttk(ch, 'dartling', 1, m, lv));
  }
}

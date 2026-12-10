import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { SPELL_IDS, SPELLS, CAST_PROFILES } from '../../src/data/spells';
import type { InputState } from '../../src/sim/api';
const SECS = Number(process.argv[2] ?? 30);
const SPREAD = Number(process.argv[3] ?? 1.8);
const rows: string[] = [];
for (const id of [...SPELL_IDS, 'emberBolt']) {
  for (const lv of [1, SPELLS[id].maxLevel]) {
    const sim = createSim({ seed: 'all', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('all'), dev: { noSpawn: true, invincible: true } });
    for (const s of sim.player.spells.slice()) sim.dev.removeSpell(s.id);
    sim.dev.grantSpell(id, lv);
    const p = sim.player;
    const cx = p.x + 7, cz = p.z;
    const spawn = () => { for (let k = 0; k < 12; k++) sim.dev.spawnEnemy('geode', cx + Math.cos(k) * SPREAD * (0.5 + (k % 3) / 3), cz + Math.sin(k) * SPREAD * (0.5 + (k % 3) / 3)); };
    spawn();
    const inp: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 1, targetX: cx, targetZ: cz };
    let casts = 0, manaSpent = 0;
    for (let t = 0; t < SECS * 60; t++) {
      const m0 = p.mana; sim.step(inp); if (p.mana < m0) manaSpent += m0 - p.mana + p.manaRegen / 60;
      for (const e of sim.drainEvents()) if (e.t === 'cast') casts++;
      const E = sim.enemies; for (let i = 0; i < E.count; i++) { E.hp[i] = Math.max(E.hp[i], 1e5); }
    }
    const v = sim.player.spells[0];
    rows.push(`${id.padEnd(15)} Lv${lv} ${String(v.castType).padEnd(6)} cd=${SPELLS[id].levels[lv - 1].cd.toFixed(2)} mana=${v.manaCost} range=${v.range} aoe=${(v.aoe ?? 0).toFixed(1)} casts=${casts} mana=${Math.round(manaSpent)} dps=${Math.round(v.damageDealt / SECS)}`);
  }
}
console.log(rows.join('\n'));
void CAST_PROFILES;

// Boss dummy (fifth pass, 2026-12-12): one spell, fired by a held button at the REAL Calamity entity (shatteredGuardian:
// hovering, EF.Boss, status diminishing returns) pinned at its core with every pattern and summon switched off.
// Mana is refilled each step, the player stands `range` m south of the boss and aims at it. Reports what the spell did
// to the boss: casts, hits, damage (direct / DoT / reactions it caused are all attributed by spellId).
//   npx tsx tools/sim/bossDummy.ts [--seconds 15] [--range 7] [--only a,b] [--adds]     (CLI: a table of every spell)
// Used by tests/bossDummy.test.ts (every spell must deal > 0 to the boss).
import { createSim, type Sim } from '../../src/sim/sim';
import type { InputState } from '../../src/sim/api';
import { makeArenaWorld } from '../../src/world/testWorld';
import { SPELLS } from '../../src/data/spells/index';
import { CALAMITY } from '../../src/data/director';

export interface DummyResult { id: string; casts: number; hits: number; dmg: number; direct: number; dot: number; reaction: number; dps: number; mana: number; bossHp: number }

export function bossDummy(id: string, opts: { seconds?: number; range?: number; seed?: string; adds?: boolean } = {}): DummyResult {
  const seconds = opts.seconds ?? 15, range = opts.range ?? 7, seed = opts.seed ?? 'boss-dummy';
  const def = SPELLS[id];
  const move0 = CALAMITY.moveSpeed;
  CALAMITY.moveSpeed = 0;                                       // pinned (restored below)
  try {
    const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 1, world: makeArenaWorld(seed),
      dev: { noSpawn: !opts.adds, invincible: true, startSpells: [{ id, level: def.maxLevel }] } }) as Sim;
    const ctx = sim.ctx;
    sim.dev.triggerBoss();
    const input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
    let slot = sim.player.spells.findIndex(v => v.id === id);
    const r: DummyResult = { id, casts: 0, hits: 0, dmg: 0, direct: 0, dot: 0, reaction: 0, dps: 0, mana: 0, bossHp: 0 };
    (ctx.hooks.onHit ??= []).push((c, i, spec, amount) => {
      if (c.enemies.elite[i] !== 3 || !(amount > 0) || spec.world) return;
      if (spec.spellId !== id) return;
      r.dmg += amount; r.hits++;
      if (spec.reaction) r.reaction += amount; else if (spec.dot) r.dot += amount; else r.direct += amount;
    });
    const steps = Math.round(seconds / ctx.dt);
    let c0 = -1, manaSpent = 0;
    for (let k = 0; k < steps + 120; k++) {
      const b = ctx.boss, e = ctx.enemies;
      if (b.active) { b.patternT = 99; b.summonT = 0; }
      const bi = b.active ? e.id.indexOf(b.enemyId) : -1;
      if (bi >= 0 && k >= 120) {                                 // after the 2 s intro: player south of the boss, aiming at it
        if (slot < 0) slot = sim.player.spells.findIndex(v => v.id === id);
        ctx.player.x = e.x[bi]; ctx.player.z = e.z[bi] - range; ctx.player.vx = ctx.player.vz = 0;
        if (c0 < 0) c0 = ctx.spells.slots[slot].castCount;
        input.cast = 1 << slot; input.targetX = e.x[bi]; input.targetZ = e.z[bi];
        const m0 = ctx.player.mana;
        ctx.player.mana = ctx.player.maxMana;
        manaSpent += Math.max(0, ctx.player.maxMana - m0);
        r.bossHp = e.hp[bi];
        if (adds(opts) && k % 120 === 0) sim.dev.spawnEnemy('shardling', e.x[bi] + 2, e.z[bi] - 2);
      } else { input.cast = 0; }
      if (k < 120) { r.dmg = r.hits = r.direct = r.dot = r.reaction = 0; }
      sim.step(input);
      sim.drainEvents();
    }
    r.casts = slot >= 0 ? ctx.spells.slots[slot].castCount - Math.max(0, c0) : 0;
    r.dps = r.dmg / seconds; r.mana = manaSpent;
    return r;
  } finally { CALAMITY.moveSpeed = move0; }
}
function adds(o: { adds?: boolean }): boolean { return !!o.adds; }

// ---- CLI
if (process.argv[1]?.replace(/\\/g, '/').endsWith('tools/sim/bossDummy.ts')) {
  const argv = process.argv.slice(2);
  const arg = (k: string, d: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
  const only = arg('--only', '').split(',').filter(Boolean);
  const ids = only.length ? only : Object.keys(SPELLS);
  const seconds = Number(arg('--seconds', '15')), range = Number(arg('--range', '7'));
  console.log('spell                 tier casts  hits     dmg   dps  direct%  dot%  rx%');
  for (const id of ids) {
    const r = bossDummy(id, { seconds, range, adds: argv.includes('--adds') });
    const p = (x: number) => r.dmg > 0 ? Math.round(100 * x / r.dmg).toString().padStart(6) : '     -';
    console.log(`${id.padEnd(22)}${String(SPELLS[id].tier).padStart(4)}${String(r.casts).padStart(6)}${String(r.hits).padStart(6)}${Math.round(r.dmg).toString().padStart(8)}${Math.round(r.dps).toString().padStart(6)}  ${p(r.direct)}${p(r.dot)}${p(r.reaction)}`);
  }
}

// [W3] Spell data + framework tests. Data checks are pure; behaviour checks run every spell at every level against a
// static dense pack in a minimal context (spatial grid, fx, statuses, environment — no AI/movement/deaths).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS, SPELL_IDS, BASE_SPELLS, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT } from '../src/data/spells';
import { ELEMENT_IDS, pairKey } from '../src/data/elements';
import { BEHAVIOURS } from '../src/sim/spells/behaviours/index';
import { createSpells, updateSpells, grantSpell, levelUpSpell, evolveSpell, fuseSpells, eligibleEvolutions, eligibleFusions, ultimateNova, MAX_SPELL_SLOTS } from '../src/sim/spells/index';
import { createEnemyStore, allocEnemy } from '../src/sim/enemyStore';
import { EnemyState, SIM_DT } from '../src/sim/api';
import { EventQueue } from '../src/sim/events';
import { FxPool, updateFx, getFxUpdater } from '../src/sim/fx';
import { createGrid, rebuildGrid } from '../src/sim/spatial';
import { createMods } from '../src/sim/mods';
import { createEnv, updateEnv, spawnPuddle, worldReaction } from '../src/sim/environment';
import { updateStatuses } from '../src/sim/statuses';
import { installCombatHooks } from '../src/sim/combat';
import { Rng } from '../src/core/rng';
import { makeArenaWorld } from '../src/world/testWorld';
import { ENEMY_INDEX } from '../src/data/enemies';
import type { SimCtx } from '../src/sim/ctx';

// ---------------------------------------------------------------------------------------------------------------
// Data

test('every SpellDef: levels.length === maxLevel, level lines present, behaviour module exists', () => {
  for (const id of SPELL_IDS) {
    const d = SPELLS[id];
    assert.equal(d.levels.length, d.maxLevel, `${id} levels`);
    assert.equal(d.maxLevel, d.tier === 0 ? 5 : 3, `${id} maxLevel`);
    assert.equal(d.levelLines.length, d.maxLevel, `${id} levelLines`);
    for (let i = 0; i < d.maxLevel; i++) assert.equal(d.levelLines[i][0], `spell.${id}.lv${i + 1}`);
    assert.ok(BEHAVIOURS[d.kind], `${id}: behaviour '${d.kind}'`);
    for (const lv of d.levels) assert.ok(lv.cd > 0 && lv.dmg > 0, `${id} cd/dmg`);
  }
});

test('ten base spells, one per element', () => {
  assert.equal(BASE_SPELLS.length, 10);
  for (const el of ELEMENT_IDS) assert.ok(BASE_SPELL_BY_ELEMENT[el], el);
});

test('every evolution/fusion target exists with the right tier', () => {
  for (const ev of EVOLUTIONS) {
    assert.equal(SPELLS[ev.from]?.tier, 0, ev.from);
    assert.equal(SPELLS[ev.to]?.tier, 1, ev.to);
  }
  for (const [key, f] of Object.entries(FUSIONS)) {
    assert.equal(key, pairKey(f.a, f.b));
    assert.equal(SPELLS[f.result]?.tier, 3, f.result);
    assert.deepEqual([...SPELLS[f.result].elements].sort(), [f.a, f.b].sort());
  }
});

test('every level changes behaviour (a non-dmg/cd parameter differs from the previous level)', () => {
  for (const id of SPELL_IDS) {
    const lv = SPELLS[id].levels;
    for (let i = 1; i < lv.length; i++) {
      const a = lv[i - 1], b = lv[i];
      const keys = new Set([...Object.keys(a), ...Object.keys(b)].filter(k => k !== 'dmg' && k !== 'cd'));
      const changed = [...keys].some(k => (a[k] ?? 0) !== (b[k] ?? 0));
      assert.ok(changed, `${id} Lv${i + 1} has no behaviour change`);
    }
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Minimal context

function makeCtx(seed = 'w3'): SimCtx {
  const world = makeArenaWorld(seed);
  const ctx = {
    cfg: { seed, characterId: 'emberPilgrim', difficulty: 0, world }, world,
    rng: { spawn: new Rng(seed + 's'), ai: new Rng(seed + 'a'), combat: new Rng(seed + 'c'), offers: new Rng(seed + 'o'), loot: new Rng(seed + 'l'), boss: new Rng(seed + 'b'), env: new Rng(seed + 'e'), ecology: new Rng(seed + 'y'), poi: new Rng(seed + 'p') },
    tick: 0, time: 0, dt: SIM_DT, events: new EventQueue(), enemies: createEnemyStore(), fx: new FxPool(),
    player: { x: 0, y: 0, z: 0, aimX: 0, aimZ: 1, ultActive: 0, level: 1, alive: true, castPulse: 0, hp: 100, maxHp: 100, spellViews: [], spells: [] },
    progress: { resonanceBoostT: 0, sealsActivated: 0, instability: 0 },
    stats: { damageBySpell: {}, statusCounts: {}, reactionCounts: {}, timeline: [] },
    hooks: { onKill: [], onPlayerHit: [], onDash: [], onLevelUp: [] },
    dev: { invincible: true, noSpawn: true },
    scratch: new Int32Array(2048), scratch2: new Int32Array(2048), scratch3: new Int32Array(2048), tmp: { x: 0, z: 0 }, tmp2: { x: 0, z: 0 },
  } as unknown as SimCtx;
  ctx.grid = createGrid(ctx);
  ctx.mods = createMods();
  ctx.spells = createSpells(ctx);
  ctx.env = createEnv(ctx);
  installCombatHooks(ctx);
  return ctx;
}

/** Dense pack: n immortal shardlings in a disc of radius r centred `dist` m in front (+Z) of the player. */
function spawnPack(ctx: SimCtx, n: number, r: number, dist: number): void {
  const e = ctx.enemies;
  const rng = new Rng('pack');
  for (let k = 0; k < n; k++) {
    const i = allocEnemy(e);
    const a = rng.next() * Math.PI * 2, d = Math.sqrt(rng.next()) * r;
    e.state[i] = EnemyState.Alive; e.type[i] = ENEMY_INDEX.shardling ?? 0;
    e.x[i] = Math.sin(a) * d; e.z[i] = dist + Math.cos(a) * d; e.radius[i] = 0.45; e.mass[i] = 1;
    e.hp[i] = e.maxHp[i] = 1e9; e.yaw[i] = Math.PI;
  }
}

function runSpell(id: string, level: number, seconds: number, seed = 'w3'): { dmg: number; ctx: SimCtx } {
  const ctx = makeCtx(seed);
  spawnPack(ctx, 30, 5, 7);
  assert.ok(grantSpell(ctx, id, level), `grant ${id}`);
  const steps = Math.round(seconds / SIM_DT);
  for (let s = 0; s < steps; s++) {
    ctx.events.beginStep(); ctx.tick++; ctx.time += SIM_DT;
    rebuildGrid(ctx); updateSpells(ctx); updateFx(ctx); updateStatuses(ctx); updateEnv(ctx);
    ctx.events.drain();
  }
  let dmg = 0;
  for (const v of Object.values(ctx.stats.damageBySpell)) dmg += v;
  return { dmg, ctx };
}

test('every spell at every level casts and damages a dense pack; deterministic', () => {
  const rows: string[] = [];
  for (const id of SPELL_IDS) {
    const d = SPELLS[id];
    const cells: string[] = [];
    for (let lv = 1; lv <= d.maxLevel; lv++) {
      const a = runSpell(id, lv, 8);
      assert.ok(a.dmg > 0, `${id} Lv${lv} dealt no damage`);
      assert.ok(Number.isFinite(a.dmg), `${id} Lv${lv} damage not finite`);
      for (const f of a.ctx.fx.active) assert.ok(getFxUpdater(f.beh), `${id}: fx '${f.beh}' has no updater`);
      if (lv === d.maxLevel) {
        const b = runSpell(id, lv, 8);
        assert.equal(a.dmg, b.dmg, `${id} not deterministic`);
      }
      cells.push((a.dmg / 8).toFixed(0).padStart(6));
    }
    rows.push(`${id.padEnd(16)}${cells.join('')}`);
  }
  if (process.env.W3_DPS) console.log('pack DPS (30 enemies, r5) per level\n' + rows.join('\n'));
});

// ---------------------------------------------------------------------------------------------------------------
// Ownership rules

test('grant / level / master / evolve / fuse rules', () => {
  const ctx = makeCtx();
  assert.ok(grantSpell(ctx, 'fireball', 1));
  assert.ok(!grantSpell(ctx, 'fireball', 1));
  for (let i = 0; i < 4; i++) assert.ok(levelUpSpell(ctx, 'fireball'));
  assert.ok(!levelUpSpell(ctx, 'fireball'));
  assert.ok(ctx.spells.slots[0].mastered);
  assert.deepEqual(eligibleEvolutions(ctx), [{ from: 'fireball', to: 'hellfire' }]);
  assert.ok(grantSpell(ctx, 'galeBlades', 5));
  assert.deepEqual(eligibleFusions(ctx), [{ a: 'fireball', b: 'galeBlades', result: 'infernoTornado' }]);
  assert.ok(!fuseSpells(ctx, 'fireball', 'galeBlades', 'thermalShock'));
  assert.ok(fuseSpells(ctx, 'fireball', 'galeBlades', 'infernoTornado'));
  assert.equal(ctx.spells.slots.length, 1);
  assert.equal(ctx.spells.slots[0].id, 'infernoTornado');
  assert.equal(ctx.spells.slots[0].level, 1);
  assert.equal(ctx.spells.slots[0].def.maxLevel, 3);
  assert.ok(grantSpell(ctx, 'chainLightning', 5));
  assert.ok(evolveSpell(ctx, 'chainLightning', 'thunderstorm'));
  assert.equal(ctx.spells.slots[1].id, 'thunderstorm');
  assert.equal(ctx.spells.slots[1].mastered, false);
  for (const id of ['frostLances', 'miasma', 'prismRay']) assert.ok(grantSpell(ctx, id, 1));
  assert.equal(ctx.spells.slots.length, MAX_SPELL_SLOTS);
  assert.ok(!grantSpell(ctx, 'umbralField', 1));
  assert.ok(ctx.stats.timeline.some(t => t.type === 'fuse' && t.id === 'infernoTornado'));
});

test('casting is held (no wasted cooldown) when nothing is in range', () => {
  const ctx = makeCtx();
  grantSpell(ctx, 'chainLightning', 1);
  for (let s = 0; s < 120; s++) { ctx.tick++; ctx.time += SIM_DT; rebuildGrid(ctx); updateSpells(ctx); }
  assert.equal(ctx.spells.slots[0].castCount, 0);
  assert.ok(ctx.spells.slots[0].cooldown <= 0);
  spawnPack(ctx, 3, 1, 5);
  ctx.tick++; rebuildGrid(ctx); updateSpells(ctx);
  assert.equal(ctx.spells.slots[0].castCount, 1);
});

test('ultimate nova hits everything within 9 m', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 20, 3, 4);
  rebuildGrid(ctx);
  ultimateNova(ctx);
  assert.ok((ctx.stats.damageBySpell.ultimate ?? 0) > 20 * 50);
});

test('reactions: wet + lightning electrocutes', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 12, 2, 6);
  const e = ctx.enemies;
  for (let i = 0; i < e.count; i++) e.wetT[i] = 3;
  grantSpell(ctx, 'chainLightning', 1);
  for (let s = 0; s < 30; s++) { ctx.tick++; ctx.time += SIM_DT; rebuildGrid(ctx); updateSpells(ctx); updateFx(ctx); updateStatuses(ctx); }
  assert.ok((ctx.stats.reactionCounts.electrocute ?? 0) > 0);
});

test('reactions: burn + water → steamBurst removes burn', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 8, 1.5, 5);
  const e = ctx.enemies;
  for (let i = 0; i < e.count; i++) { e.burnT[i] = 3; e.burnDps[i] = 3; }
  grantSpell(ctx, 'tidalWave', 1);
  for (let s = 0; s < 60; s++) { ctx.tick++; ctx.time += SIM_DT; rebuildGrid(ctx); updateSpells(ctx); updateFx(ctx); updateStatuses(ctx); }
  assert.ok((ctx.stats.reactionCounts.steamBurst ?? 0) > 0);
});

test('world reaction: puddle + lightning electrifies and damages enemies standing in it', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 4, 0.5, 6);
  rebuildGrid(ctx);
  spawnPuddle(ctx, 0, 6, 1.5, 6);
  const before = ctx.env.count;
  assert.ok(before >= 1);
  worldReaction(ctx, 0, 6, 1, 'lightning', 0);
  const ev = ctx.events.drain();
  assert.ok(ev.some(x => x.t === 'env' && x.kind === 'puddleElectrified'));
  for (let s = 0; s < 60; s++) { ctx.tick++; ctx.time += SIM_DT; updateFx(ctx); updateStatuses(ctx); updateEnv(ctx); }
  assert.ok((ctx.stats.damageBySpell.world ?? 0) > 0);
  assert.ok(ctx.fx.active.some(f => f.kind === 'puddleElectrified'));
});

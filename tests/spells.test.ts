// [W3] Spell data + framework tests. Data checks are pure; behaviour checks run every spell at every level against a
// static dense pack in a minimal context (spatial grid, fx, statuses, environment — no AI/movement/deaths).
import test from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS, SPELL_IDS, BASE_SPELLS, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT, CAST_PROFILES } from '../src/data/spells';
import { ELEMENT_IDS, pairKey } from '../src/data/elements';
import { BEHAVIOURS } from '../src/sim/spells/behaviours/index';
import { createSpells, updateSpells, grantSpell, levelUpSpell, evolveSpell, fuseSpells, eligibleEvolutions, eligibleFusions, MAX_SPELL_SLOTS } from '../src/sim/spells/index';
import { createEnemyStore, allocEnemy, EF } from '../src/sim/enemyStore';
import { EnemyState, SIM_DT } from '../src/sim/api';
import { EventQueue } from '../src/sim/events';
import { FxPool, updateFx, getFxUpdater } from '../src/sim/fx';
import { createGrid, rebuildGrid } from '../src/sim/spatial';
import { createMods } from '../src/sim/mods';
import { createEnv, updateEnv, spawnPuddle, worldReaction } from '../src/sim/environment';
import { updateStatuses, applyStatus, applyPull } from '../src/sim/statuses';
import { installCombatHooks, hitEnemy, elementMul, type HitSpec } from '../src/sim/combat';
import { Rng } from '../src/core/rng';
import { makeArenaWorld } from '../src/world/testWorld';
import { ENEMY_INDEX } from '../src/data/enemies';
import { STATUS } from '../src/data/reactions';
import type { SimCtx } from '../src/sim/ctx';

// ---------------------------------------------------------------------------------------------------------------
// Data

test('every SpellDef: levels.length === maxLevel, level lines present, behaviour module exists', () => {
  for (const id of SPELL_IDS) {
    const d = SPELLS[id];
    assert.equal(d.levels.length, d.maxLevel, `${id} levels`);
    assert.equal(d.maxLevel, d.tier === 0 ? 5 : 1, `${id} maxLevel`);   // evolved / fused: one complete form (2026-12-12)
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
    stats: { damageBySpell: {}, statusCounts: {}, reactionCounts: {}, timeline: [], kills: 0, killsByFamily: {}, killsByElement: {} },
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
    e.hp[i] = 1e6; e.maxHp[i] = 60; e.yaw[i] = Math.PI;   // immortal, realistic max HP for %-max-HP effects
  }
}

/** Reference common-enemy HP at each level's checkpoint (SPELL_DATABASE §0.4 H(t): Lv1 ≈ 1:00 … Lv5 ≈ 8:00). */
const H_LV = [22, 27, 33, 40, 47];

/** Doc benchmark pack (SPELL_DATABASE §0.4): 30 enemies in a 10 m disc, centred 7 m in front of the player. The dummies
 *  never die (no deaths pipeline in this minimal ctx), but once one has taken H(level) since its last "life" it is
 *  replaced in place by a fresh enemy (statuses cleared) — damage still counts in full, DoTs no longer pile up on
 *  immortal targets. */
function runSpell(id: string, level: number, seconds: number, seed = 'w3'): { dmg: number; ctx: SimCtx } {
  const ctx = makeCtx(seed);
  spawnPack(ctx, 30, 10, 7);
  assert.ok(grantSpell(ctx, id, level), `grant ${id}`);
  const life = H_LV[Math.min(4, level - 1)] * (SPELLS[id].tier === 0 ? 1 : 1.6);
  const e = ctx.enemies;
  const steps = Math.round(seconds / SIM_DT);
  // casting model v2: self-centred spells (aim 'none': blade storm, poison trail) need the player to walk through
  // the static pack; everyone else stands still at the origin.
  const walk = CAST_PROFILES[id]?.aim === 'none';
  for (let s = 0; s < steps; s++) {
    ctx.events.beginStep(); ctx.tick++; ctx.time += SIM_DT;
    if (walk) { ctx.player.x = 4 * Math.sin(ctx.time * 0.8); ctx.player.z = 7 + 3 * Math.cos(ctx.time * 0.5); }
    rebuildGrid(ctx); updateSpells(ctx); updateFx(ctx); updateStatuses(ctx); updateEnv(ctx);
    for (let i = 0; i < e.count; i++) {
      if (1e6 - e.hp[i] < life) continue;
      e.hp[i] = 1e6;
      e.burnT[i] = 0; e.burnDps[i] = 0; e.poisonN[i] = 0; e.poisonT[i] = 0; e.curseT[i] = 0; e.curseAmt[i] = 0;
      e.chillAmt[i] = 0; e.chillT[i] = 0; e.frozenT[i] = 0; e.shockT[i] = 0; e.wetT[i] = 0; e.airT[i] = 0; e.statusDR[i] = 0;
    }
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
  if (process.env.W3_DPS) console.log('pack DPS (30 enemies, r10) per level\n' + rows.join('\n'));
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
  assert.equal(ctx.spells.slots[0].def.maxLevel, 1);
  assert.ok(!levelUpSpell(ctx, 'infernoTornado'), 'a fusion has no levels');
  assert.ok(grantSpell(ctx, 'chainLightning', 5));
  assert.ok(evolveSpell(ctx, 'chainLightning', 'arcLash'));
  assert.equal(ctx.spells.slots[1].id, 'arcLash');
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

test('reactions: wet + lightning → conductiveSurge (consumes Wet)', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 12, 2, 6);
  const e = ctx.enemies;
  for (let i = 0; i < e.count; i++) e.wetT[i] = 3;
  grantSpell(ctx, 'chainLightning', 1);
  for (let s = 0; s < 30; s++) { ctx.tick++; ctx.time += SIM_DT; rebuildGrid(ctx); updateSpells(ctx); updateFx(ctx); updateStatuses(ctx); }
  assert.ok((ctx.stats.reactionCounts.conductiveSurge ?? 0) > 0);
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
  assert.ok(ev.some(x => x.t === 'env' && x.kind === 'puddleElectrify'));
  for (let s = 0; s < 60; s++) { ctx.tick++; ctx.time += SIM_DT; updateFx(ctx); updateStatuses(ctx); updateEnv(ctx); }
  assert.ok((ctx.stats.damageBySpell.world ?? 0) > 0);
  assert.ok(ctx.fx.active.some(f => f.kind === 'puddleElectrify'));
});

// ---------------------------------------------------------------------------------------------------------------
// Status rules (ELEMENTAL_INTERACTIONS §1)

function hit(ctx: SimCtx, i: number, el: string, amount: number, extra: Partial<HitSpec> = {}): number {
  return hitEnemy(ctx, i, { amount, elements: [el as never], spellId: 'test', slot: -1, noCrit: true, ...extra });
}

test('chill stacks freeze at 5 (elite 8), then 3 s immunity; bosses never freeze (cap 3)', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 3, 0.5, 30);
  const e = ctx.enemies;
  e.elite[1] = 1; e.flags[2] |= EF.Boss;
  for (let k = 0; k < 4; k++) applyStatus(ctx, 0, 'chill', 1, 3, 0);
  assert.equal(e.frozenT[0], 0);
  applyStatus(ctx, 0, 'chill', 1, 3, 0);
  assert.ok(e.frozenT[0] > 1.4);
  for (let k = 0; k < 7; k++) applyStatus(ctx, 1, 'chill', 1, 3, 0);
  assert.equal(e.frozenT[1], 0);
  applyStatus(ctx, 1, 'chill', 1, 3, 0);
  assert.ok(e.frozenT[1] > 0 && e.frozenT[1] <= 0.81, 'elite freeze 0.8 s');
  for (let k = 0; k < 10; k++) applyStatus(ctx, 2, 'chill', 1, 3, 0);
  assert.equal(e.frozenT[2], 0); assert.equal(e.chillAmt[2], 3);
  // immunity after thaw
  for (let s = 0; s < 100; s++) { ctx.tick++; ctx.time += SIM_DT; updateStatuses(ctx); }
  assert.equal(e.frozenT[0], 0);
  for (let k = 0; k < 6; k++) applyStatus(ctx, 0, 'chill', 1, 3, 0);
  assert.equal(e.frozenT[0], 0, 'freeze immunity');
});

test('tenacity: mini-boss control shrinks 1/(1+0.5T) and becomes immune at T = 4', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 1, 0.1, 30);
  const e = ctx.enemies;
  e.elite[0] = 2;
  const got: number[] = [];
  for (let k = 0; k < 5; k++) { e.staggerT[0] = 0; applyStatus(ctx, 0, 'stun', 1, 1, 0); got.push(e.staggerT[0]); }
  assert.ok(Math.abs(got[0] - 1) < 1e-6 && Math.abs(got[1] - 1 / 1.5) < 1e-6 && Math.abs(got[2] - 0.5) < 1e-6);
  assert.equal(got[4], 0, 'immune after 4 applications');
});

test('vulnerability bucket caps at +50 % (boss values +10 % each); allies are never damaged', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 3, 0.5, 30);
  const e = ctx.enemies;
  e.flags[1] |= EF.Boss; e.ally[2] = 1;
  rebuildGrid(ctx);
  for (const i of [0, 1]) { applyStatus(ctx, i, 'curse', 0.45, 5, 0); applyStatus(ctx, i, 'crush', 0.2, 5, 0); }
  const a = hit(ctx, 0, 'earth', 100), b = hit(ctx, 1, 'earth', 100);
  const m0 = elementMul(e.type[0], 'earth'), m1 = elementMul(e.type[1], 'earth');
  assert.ok(Math.abs(a / m0 - 150) < 1e-3, `cap 50 % (${a / m0})`);
  assert.ok(Math.abs(b / m1 - (100 + 100 * STATUS.curse.boss + 10)) < 1e-3, `boss: curse capped at STATUS.curse.boss + crush +10 % (${b / m1})`);
  assert.equal(hit(ctx, 2, 'fire', 100), 0);
});

test('groundOnly: floaters take 50 % unless Grounded; api channels grounded/stagger/shieldMax are filled', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 1, 0.1, 30);
  const e = ctx.enemies;
  e.flags[0] |= EF.Floating;
  const m = elementMul(e.type[0], 'water');
  const a = hit(ctx, 0, 'water', 100, { groundOnly: true });
  assert.ok(Math.abs(a / m - 50) < 1e-3);
  applyPull(ctx, 0, 0, 30, 3, 1);
  e.shield[0] = 40;
  ctx.tick++; updateStatuses(ctx);
  assert.equal(e.grounded![0], 1);
  assert.equal(e.shieldMax![0], 40);
  e.shield[0] = 0;
  const b = hit(ctx, 0, 'water', 100, { groundOnly: true });
  assert.ok(Math.abs(b / m - 100) < 1e-3, `grounded floater full damage (${b / m})`);
});

test('reaction priority: Shatter beats Thermal Crack on a frozen target hit by a heavy fire hit; one reaction per hit', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 4, 1, 30);
  rebuildGrid(ctx);
  const e = ctx.enemies;
  e.frozenT[0] = 1.5;
  hit(ctx, 0, 'fire', 30, { heavy: true });
  assert.equal(ctx.stats.reactionCounts.shatter ?? 0, 1);
  assert.equal(ctx.stats.reactionCounts.thermalCrack ?? 0, 0);
  // thermalShock is excluded from thermalCrack
  e.chillAmt[1] = 3; e.chillT[1] = 3;
  hitEnemy(ctx, 1, { amount: 10, elements: ['fire', 'ice'], spellId: 'thermalShock', slot: -1, noCrit: true });
  assert.equal(ctx.stats.reactionCounts.thermalCrack ?? 0, 0);
  e.chillAmt[2] = 3; e.chillT[2] = 3;
  // (another spell: the shatter shards above chilled enemy 2 with the 'test' spell — its own Chill, ownership rule)
  hit(ctx, 2, 'fire', 10, { spellId: 'other' });
  assert.equal(ctx.stats.reactionCounts.thermalCrack ?? 0, 1);
});

test('shock micro-stun is a staggerT pulse (STATUS.shock.stun) with an ICD', () => {
  const ctx = makeCtx();
  spawnPack(ctx, 1, 0.1, 30);
  const e = ctx.enemies;
  applyStatus(ctx, 0, 'shock', 1, 3, 0);
  assert.ok(Math.abs(e.staggerT[0] - STATUS.shock.stun) < 1e-6);
  e.staggerT[0] = 0;
  applyStatus(ctx, 0, 'shock', 1, 3, 0);
  assert.equal(e.staggerT[0], 0);
});

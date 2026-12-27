// Combat v3 Stages B + C (2026-12-12, docs/game/combat-v3-mana-reactions.md §4, §6): reactions consume their status and
// detonate the primed crowd (one event with `count`), the three new reactions (mudRoot · refraction · curseDischarge),
// elite wards broken by their matching reaction, pre-primed (innate) enemies, the heavy flag and the per-cast total row.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { SimEvent } from '../src/sim/api';
import { hitEnemy, type HitSpec } from '../src/sim/combat';
import { statusColumns, updateStatuses } from '../src/sim/statuses';
import { breakWard, pickWard, fireReaction, reactionHitMul, R } from '../src/sim/reactions';
import { grantPassive } from '../src/sim/mods';
import { EF } from '../src/sim/enemyStore';
import { REACTIONS, REACTION_PARAMS, REACTION_SCALE, STATUS } from '../src/data/reactions';
import { WEATHER } from '../src/data/environment';
import { readFileSync } from 'node:fs';
import { ENEMY_TYPES, INNATE } from '../src/data/enemies';
import { DIRECTOR } from '../src/data/director';
import { SPELLS, spellMakesHeavy } from '../src/data/spells';
import { spellStats } from '../src/sim/statRows';

function mk(seed: string, character = 'emberPilgrim'): Sim {
  return createSim({ seed, characterId: character, difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true } });
}
test('반응 촉매는 원래 타격을 보존하고 반응으로 추가된 배율만 증폭한다', () => {
  const { ctx } = mk('reaction-potency');
  const base = reactionHitMul(ctx, R.crystalConduct);
  assert.equal(base, REACTIONS[R.crystalConduct].hitMul);
  for (let i = 0; i < 3; i++) assert.ok(grantPassive(ctx, 'reactionCatalyst'));
  assert.equal(reactionHitMul(ctx, R.crystalConduct), 1 + 2 * (base - 1));
  assert.equal(reactionHitMul(ctx, R.shatter), 1);
  assert.equal(reactionHitMul(ctx, -1), 1);
});

/** n tough geodes in a tight row 6 m in front of the player. */
function pack(sim: Sim, n: number): void {
  const p = sim.ctx.player;
  for (let k = 0; k < n; k++) sim.dev.spawnEnemy('geode', p.x - 1.5 + k, p.z + 6);
  for (let k = 0; k < 40; k++) sim.step({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0 });   // past Spawning
  sim.drainEvents();
  const e = sim.ctx.enemies;
  for (let i = 0; i < e.count; i++) { e.hp[i] = e.maxHp[i] = 1e6; e.x[i] = p.x - 1.5 + i; e.z[i] = p.z + 6; }
}
const spec = (el: string, extra: Partial<HitSpec> = {}): HitSpec => ({ amount: 10, elements: [el as never], spellId: 'test', slot: -1, noCrit: true, ...extra });
const reactionEvents = (sim: Sim) => sim.drainEvents().filter((e): e is Extract<SimEvent, { t: 'reaction' }> => e.t === 'reaction');

test('송곳은 보스 추가 피해만 줄이고, 다음 독 폭발에는 원래 타격만 전달한다', () => {
  function measure(boss: boolean, pull: boolean, catalyst: boolean) {
    const sim = mk('spire-primer');
    sim.ctx.dev.neutralTrial = true;
    pack(sim, 1);
    if (catalyst) for (let i = 0; i < 3; i++) grantPassive(sim.ctx, 'reactionCatalyst');
    const e = statusColumns(sim.ctx.enemies);
    if (boss) e.flags[0] |= EF.Boss;
    if (pull) e.pullT[0] = 2;
    const hit = hitEnemy(sim.ctx, 0, spec('earth', {
      spellId: 'fungalColony', amount: 100, status: 'poison', statusPower: 3, statusDur: 5,
    }));
    hitEnemy(sim.ctx, 0, spec('fire', { spellId: 'plasmaOrb' }));
    const explosion = sim.stats.reactionDetails?.plasmaOrb?.toxicDetonation?.damage;
    assert.ok(explosion && explosion > 0);
    return { hit, explosion };
  }
  for (const boss of [false, true]) for (const catalyst of [false, true]) {
    const base = measure(boss, false, catalyst), boosted = measure(boss, true, catalyst);
    const mul = boss ? (catalyst ? 3 : 2) : (catalyst ? 9 : 5);
    assert.ok(Math.abs(boosted.hit / base.hit - mul) < 1e-5);
    assert.ok(Math.abs(boosted.explosion - base.explosion) < 1e-4);
  }
});

test('crowd detonation: one lightning hit on a wet pack consumes every Wet and emits ONE reaction event with count', () => {
  const sim = mk('v3b-surge');
  pack(sim, 4);
  const e = statusColumns(sim.ctx.enemies);
  for (let i = 0; i < 4; i++) e.wetT[i] = 5;
  hitEnemy(sim.ctx, 0, spec('lightning'));
  const ev = reactionEvents(sim).filter(r => r.kind === 'conductiveSurge');
  assert.equal(ev.length, 1, 'one event for the group');
  assert.equal(ev[0].count, 4, 'count = the struck enemy + 3 wet neighbours');
  for (let i = 0; i < 4; i++) assert.equal(e.wetT[i], 0, `wet consumed on ${i}`);
  assert.equal(sim.stats.reactionCounts.conductiveSurge, 1);
});

test('consume and re-prime: modifier reactions remove their status; per-target cooldowns', () => {
  const sim = mk('v3b-consume');
  pack(sim, 2);
  const e = statusColumns(sim.ctx.enemies);
  e.frozenT[0] = 2;
  hitEnemy(sim.ctx, 0, spec('lightning'));               // crystalConduct
  assert.equal(sim.stats.reactionCounts.crystalConduct, 1);
  assert.equal(e.frozenT[0], 0, 'freeze consumed');
  e.curseT[1] = 5; e.curseAmt[1] = 0.3;
  hitEnemy(sim.ctx, 1, spec('poison'));                  // blight
  assert.equal(sim.stats.reactionCounts.blight, 1);
  assert.equal(e.curseT[1], 0, 'curse consumed');
  const longer: Record<string, number> = { toxicDetonation: 1, purgingFlare: 1, overload: 0.8, thermalCrack: 1.4, curseDischarge: 0.7 };
  for (const r of REACTIONS) assert.equal(r.icd, longer[r.id] ?? 0.5, r.id);
});

test('열균열 재발동 간격과 연쇄 타격의 마나 중복 환급 방지', () => {
  const sim = mk('rx-mana');
  pack(sim, 2);
  const e = statusColumns(sim.ctx.enemies);
  sim.ctx.player.mana = 0;
  const trigger = (i: number, reaction = false) => {
    e.chillAmt[i] = 2; e.chillT[i] = 3;
    hitEnemy(sim.ctx, i, spec('fire', { reaction, depth: reaction ? 1 : 0 }));
    e.wetT[i] = 0; // 증발과 분리한다.
  };
  trigger(0);
  trigger(1, true);
  assert.equal(sim.stats.reactionCounts.thermalCrack, 2);
  assert.equal(sim.ctx.player.mana, 1);
  for (let k = 0; k < 60; k++) { sim.ctx.tick++; updateStatuses(sim.ctx); }
  trigger(0);
  assert.equal(sim.stats.reactionCounts.thermalCrack, 2);
  for (let k = 0; k < 30; k++) { sim.ctx.tick++; updateStatuses(sim.ctx); }
  trigger(0);
  assert.equal(sim.stats.reactionCounts.thermalCrack, 3);
});

test('독 폭발은 최초·연쇄 대상에 중독을 남기고 즉시 다시 폭발하지 않는다', () => {
  const sim = mk('rx-toxic');
  pack(sim, 3);
  const e = statusColumns(sim.ctx.enemies);
  for (const i of [0, 1]) { e.poisonT[i] = 4; e.poisonN[i] = 10; }
  hitEnemy(sim.ctx, 0, spec('fire'));
  assert.equal(e.poisonN[2], 2, '주변 적은 중독 두 겹을 받는다');
  hitEnemy(sim.ctx, 1, spec('fire'));
  assert.equal(sim.stats.reactionCounts.toxicDetonation, 1);
  for (const i of [0, 1]) {
    assert.equal(e.poisonN[i], 7);
    assert.equal(e.poisonT[i], 4);
  }
});

test('독 폭발의 보스 배율은 최초·연쇄·주변 피해를 받는 대상에게만 적용된다', () => {
  function detonate(boss: number) {
    const sim = mk('rx-toxic-boss');
    pack(sim, 4);
    const e = statusColumns(sim.ctx.enemies);
    if (boss >= 0) e.flags[boss] |= EF.Boss;
    for (const i of [0, 1]) { e.poisonT[i] = 4; e.poisonN[i] = 6; }
    sim.player.mana = 0;
    fireReaction(sim.ctx, R.toxicDetonation, 0, spec('fire'), 100);
    assert.equal(sim.player.mana, 4);
    return [0, 1, 2, 3].map(i => e.maxHp[i] - e.hp[i]);
  }
  const base = detonate(-1);
  assert.ok(base.every(d => d > 0));
  for (const boss of [0, 1, 2]) {
    const damage = detonate(boss);
    for (const [i, d] of damage.entries()) {
      assert.ok(Math.abs(d - base[i] * (i === boss ? 0.5 : 1)) < 0.1, `보스 ${boss}, 대상 ${i}`);
    }
  }
});

test('증기 폭발은 보스에게 45% 피해를 주고 대상당 마나 1을 환급한다', () => {
  const sim = mk('rx-steam-boss');
  pack(sim, 2);
  const e = statusColumns(sim.ctx.enemies);
  e.flags[1] |= EF.Boss;
  e.burnT[0] = 2; e.burnDps[0] = 5;
  sim.player.mana = 0;
  fireReaction(sim.ctx, R.steamBurst, 0, spec('water'), 100);
  const normal = e.maxHp[0] - e.hp[0], boss = e.maxHp[1] - e.hp[1];
  assert.ok(normal > 0 && Math.abs(boss - normal * 0.45) < 0.1);
  assert.equal(sim.player.mana, 2);
});

test('전파 대상이 없으면 중독과 연소를 유지하며 환급하지 않는다', () => {
  const sim = mk('rx-alone');
  pack(sim, 1);
  const e = statusColumns(sim.ctx.enemies);
  sim.ctx.player.mana = 0;
  e.poisonT[0] = 4; e.poisonN[0] = 6;
  hitEnemy(sim.ctx, 0, spec('water'));
  assert.equal(e.poisonN[0], 6);
  assert.equal(e.poisonT[0], 4);
  e.burnT[0] = 2; e.burnDps[0] = 5;
  hitEnemy(sim.ctx, 0, spec('wind'));
  assert.equal(e.burnT[0], 2);
  assert.equal(e.burnDps[0], 5);
  assert.equal(sim.ctx.player.mana, 0);
  assert.equal(reactionEvents(sim).length, 0);
});

test('한 겹인 중독도 부식 확산 후 원래 적과 젖은 적 모두에게 남는다', () => {
  const sim = mk('rx-spread-one');
  pack(sim, 2);
  const e = statusColumns(sim.ctx.enemies);
  e.poisonT[0] = 4; e.poisonN[0] = 1; e.wetT[1] = 3;
  hitEnemy(sim.ctx, 0, spec('water'));
  assert.deepEqual(Array.from(e.poisonN.slice(0, 2)), [1, 1]);
  assert.equal(e.poisonT[0], 4);
});

test('빛으로 보호막을 깨면 추가 피해 60이 한 번만 적용된다', () => {
  const sim = mk('rx-barrier');
  pack(sim, 1);
  const e = statusColumns(sim.ctx.enemies);
  e.armor[0] = 0;
  e.shield[0] = 20;
  hitEnemy(sim.ctx, 0, spec('light'));
  assert.equal(e.shield[0], 0);
  assert.equal(e.maxHp[0] - e.hp[0], 60);
  hitEnemy(sim.ctx, 0, spec('light'));
  assert.equal(e.maxHp[0] - e.hp[0], 70);
  assert.equal(sim.stats.reactionCounts.barrierBreak, 1);
});

test('역병은 발동 타격을 강화하고 효과가 지속되는 동안만 중독 피해를 2.5배로 만든다', () => {
  const sim = mk('rx-blight');
  pack(sim, 2);
  const e = statusColumns(sim.ctx.enemies);
  e.curseT[0] = 3; e.curseAmt[0] = 0;
  for (const i of [0, 1]) hitEnemy(sim.ctx, i, spec('poison', { amount: 100, status: 'poison', statusPower: 3, statusDur: 5 }));
  assert.ok(Math.abs((e.maxHp[0] - e.hp[0]) / (e.maxHp[1] - e.hp[1]) - 1.6) < 0.01);
  const tick = () => {
    const before = e.hp.slice(0, 2);
    for (let k = 0; k < 60; k++) { sim.ctx.tick++; updateStatuses(sim.ctx); }
    return [before[0] - e.hp[0], before[1] - e.hp[1]];
  };
  const [boosted, normal] = tick();
  assert.ok(normal > 0 && Math.abs(boosted - 2.5 * normal) < 0.2);
  tick(); tick();
  const [expired, reference] = tick();
  assert.ok(reference > 0 && Math.abs(expired - reference) < 0.2);
});

test('부식 확산은 원래 중독을 보존하고 젖은 적에게만 전파하며 냉풍은 습윤을 냉기 3겹으로 바꾼다', () => {
  const sim = mk('rx-spread');
  pack(sim, 3);
  const e = statusColumns(sim.ctx.enemies);
  e.poisonT[0] = 4; e.poisonN[0] = 6; e.wetT[1] = 3;
  hitEnemy(sim.ctx, 0, spec('water'));
  assert.deepEqual(Array.from(e.poisonN.slice(0, 3)), [6, 6, 0]);
  assert.equal(e.poisonT[0], 4);
  hitEnemy(sim.ctx, 1, spec('wind'));
  assert.equal(e.wetT[1], 0);
  assert.equal(e.chillAmt[1], 3);
});

test('new reactions: mudRoot (wet + earth), refraction (chill 2+ / freeze + light), curseDischarge (curse + lightning)', () => {
  const sim = mk('v3b-new');
  pack(sim, 3);
  const e = statusColumns(sim.ctx.enemies);
  for (let i = 0; i < 3; i++) e.wetT[i] = 5;
  hitEnemy(sim.ctx, 0, spec('earth'));
  assert.equal(sim.stats.reactionCounts.mudRoot, 1);
  for (let i = 0; i < 3; i++) { assert.equal(e.wetT[i], 0); assert.ok(e.rootT[i] > 0, `rooted ${i}`); }
  assert.equal(reactionEvents(sim).find(r => r.kind === 'mudRoot')?.count, 3);

  for (let i = 0; i < 3; i++) { e.rIcd.forEach(c => (c[i] = 0)); e.chillAmt[i] = 0; }
  e.chillAmt[0] = 2; e.chillT[0] = 3;
  hitEnemy(sim.ctx, 0, spec('light'));
  assert.equal(sim.stats.reactionCounts.refraction, 1);
  assert.equal(e.chillAmt[0], 0, 'chill consumed');
  assert.ok(e.dazzleT[1] > 0 && e.dazzleT[2] > 0, 'neighbours dazzled by the beams');

  for (let i = 0; i < 3; i++) e.rIcd.forEach(c => (c[i] = 0));
  e.curseT[0] = 5; e.curseAmt[0] = 0.3;
  hitEnemy(sim.ctx, 0, spec('lightning'));
  assert.equal(sim.stats.reactionCounts.curseDischarge, 1);
  assert.equal(e.curseT[0], 0, 'curse consumed');
  assert.ok(e.curseT[1] > 0 || e.curseT[2] > 0, 'the curse jumped to a neighbour');
});

test('elite ward: ×ward.mul damage; the matching reaction breaks it at once (wardBreak event); erosion breaks it slowly', () => {
  const sim = mk('v3b-ward');
  pack(sim, 2);
  const e = sim.ctx.enemies as typeof sim.ctx.enemies & { ward: Uint8Array };
  const k = REACTIONS.findIndex(r => r.id === 'conductiveSurge');
  e.ward[0] = k + 1;
  const hp0 = e.hp[0];
  hitEnemy(sim.ctx, 0, spec('fire', { amount: 100 }));
  const d = hp0 - e.hp[0];
  e.ward[1] = 0;
  const hp1 = e.hp[1];
  hitEnemy(sim.ctx, 1, spec('fire', { amount: 100 }));
  assert.ok(Math.abs(d / (hp1 - e.hp[1]) - REACTION_PARAMS.ward.mul) < 0.02, `warded ×${d / (hp1 - e.hp[1])}`);
  sim.drainEvents();
  statusColumns(e).wetT[0] = 5;
  hitEnemy(sim.ctx, 0, spec('lightning'));
  assert.equal(e.ward[0], 0, 'matching reaction tears the ward off');
  assert.ok(reactionEvents(sim).some(r => r.kind === 'wardBreak'));
  // erosion
  e.ward[1] = k + 1;
  e.hp[1] = e.maxHp[1] = 1000;
  for (let n = 0; n < 40 && e.ward[1]; n++) hitEnemy(sim.ctx, 1, spec('fire', { amount: 100 }));
  assert.equal(e.ward[1], 0, 'eroded after ward.erode × max HP');
  // pickWard only offers reactions the pool can make
  const rng = { v: 0.99, next() { return this.v; } };
  const w = pickWard(['water', 'lightning'], rng);
  assert.ok(w > 0 && ['conductiveSurge'].includes(REACTIONS[w - 1].id), REACTIONS[w - 1]?.id);
  assert.equal(pickWard(['fire'], rng), 0, 'no reaction possible → no ward');
  void breakWard;
});

test('innate status: a pre-primed enemy re-gains its status INNATE.reprime s after a reaction consumed it', () => {
  const sim = mk('v3b-innate');
  pack(sim, 1);
  const e = sim.ctx.enemies as typeof sim.ctx.enemies & { innate: Uint8Array; innateT: Float32Array };
  e.innate[0] = 1;
  e.innateT[0] = INNATE.reprime;
  sim.ctx.tick++; updateStatuses(sim.ctx);
  const c = statusColumns(e);
  assert.ok(c.wetT[0] > 0, 'arrives wet');
  hitEnemy(sim.ctx, 0, spec('lightning'));
  assert.equal(c.wetT[0], 0, 'consumed by the surge');
  const steps = Math.ceil(INNATE.reprime / (1 / 60)) + 2;
  for (let k = 0; k < steps; k++) { sim.ctx.tick++; updateStatuses(sim.ctx); }
  assert.ok(c.wetT[0] > 0, 'wet again');
});

test('tiers, elites at 2:00, perceptible statuses', () => {
  for (const d of ENEMY_TYPES) assert.ok(d.tier, `${d.id} has a tier`);
  assert.ok(ENEMY_TYPES.some(d => d.tier === 'mid' && !d.noSpawn && d.unlockTime <= 90), 'a mid tier from about 1:00');
  assert.equal(DIRECTOR.eliteFirst, 120);
  assert.ok(STATUS.wet.slow >= 0.25 && STATUS.wet.duration >= 6);
  assert.ok(STATUS.shock.stun >= 0.3 && STATUS.curse.mul >= 2 && STATUS.stagger.duration >= 0.6);
});

test('heavy flag: earth spells and heavy-hitting behaviours; per-cast total row for multi-projectile spells', () => {
  assert.ok(spellMakesHeavy('stoneSpires'));
  assert.ok(spellMakesHeavy('meteorFall'));
  assert.ok(!spellMakesHeavy('fireball'));
  const sim = mk('v3b-rows');
  const multi = Object.values(SPELLS).find(d => d.levels.some(l => (l.count ?? 1) !== (d.levels[0].count ?? 1)) && 'dmg' in d.levels[0]);
  assert.ok(multi, 'some spell has a count that changes with level');
  const rows = spellStats(sim.ctx, multi!.id, multi!.maxLevel)!.rows;
  const per = rows.find(r => r.key === 'dmgPerCast'), dmg = rows.find(r => r.key === 'dmg'), cnt = rows.find(r => r.key === 'count');
  assert.ok(per && dmg && cnt, multi!.id);
  const third = multi!.kind === 'galeBlades' || multi!.kind === 'eyeOfStorm' ? 1 / 3 : 1;   // blades: dmg × count / 3 per hit
  assert.ok(Math.abs(per!.value - dmg!.value * cnt!.value * third) < 1e-6);
});

test('reaction power: the flat part grows with the player level; the proportional part uses the stronger of primer and trigger', () => {
  const surge = (level: number, primer: number): number => {
    const sim = mk(`v3b-pow-${level}-${primer}`);
    pack(sim, 2);
    sim.ctx.player.level = level;
    const e = statusColumns(sim.ctx.enemies);
    e.wetT[0] = 5; e.wetT[1] = 5;
    (sim.ctx.enemies as unknown as { primeHit: Float32Array }).primeHit[0] = primer;
    const hp = sim.ctx.enemies.hp[1];
    hitEnemy(sim.ctx, 0, spec('lightning', { amount: 10 }));
    return hp - sim.ctx.enemies.hp[1];       // the wet neighbour takes the surge
  };
  const P = REACTION_PARAMS.conductiveSurge;
  const lo = surge(1, 0), hi = surge(11, 0), primed = surge(1, 100);
  const L11 = 1 + REACTION_SCALE.perLevel * 10;
  assert.ok(Math.abs((hi - lo) / lo - (P.base * (L11 - 1)) / (P.base + P.frac * 10)) < 0.05, `level ${lo} → ${hi}`);
  assert.ok(primed > lo * 3, `a strong primer (100) makes a weak trigger's surge strong: ${lo} → ${primed}`);
});

test('rain: a lightning spell hit may strike twice (WEATHER.rain.lightningDouble); the dimensional rift no longer claims to boost dark', () => {
  assert.ok(WEATHER.rain.lightningDouble! > 0);
  const src = readFileSync('src/sim/offers.ts', 'utf8');
  assert.ok(!src.includes('env.dimensionalRift.boostsDark'));
  const sim = mk('v3b-rain');
  pack(sim, 1);
  if (sim.ctx.env) (sim.ctx.env as { weather?: string }).weather = 'rain';
  let hits = 0;
  for (let k = 0; k < 200; k++) { hitEnemy(sim.ctx, 0, spec('lightning', { amount: 1 })); }
  for (const ev of sim.drainEvents()) if (ev.t === 'hit') hits++;
  assert.ok(hits > 200 && hits < 200 * (1 + 2 * WEATHER.rain.lightningDouble!), `${hits} hits from 200 strikes`);
});

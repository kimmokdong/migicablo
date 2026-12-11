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
import { breakWard, pickWard } from '../src/sim/reactions';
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

test('consume and re-prime: modifier reactions remove their status; per-target ICD is about 0.5 s', () => {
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
  for (const r of REACTIONS) assert.ok(r.icd <= 0.5, `${r.id} icd ${r.icd}`);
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

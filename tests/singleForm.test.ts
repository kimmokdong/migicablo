// Combat v3 (2026-12-12, user: "진화융합은 레벨없이"): evolved and fused spells are ONE complete form — no levels, no
// level-up cards; the form lists every old Lv1–3 line. Plus the two fusion floors added in the same retune
// (toxicCurrent seeds a small field by itself, toxicCondensate poisons what it holds).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { SPELLS, EVOLUTIONS, FUSIONS } from '../src/data/spells';
import { levelUpCandidates } from '../src/sim/offers';
import { statusColumns } from '../src/sim/statuses';
import { levelUpSpell } from '../src/sim/spells';
import { summonGuide } from '../src/ui/gallery/summons';

function mk(seed: string, spells: Array<{ id: string; level: number }>): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: spells } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
const slotOf = (sim: Sim, id: string) => sim.player.spells.findIndex(v => v.id === id);

test('전시장의 소환물 설명은 시연 레벨에 맞고 소환수와 설치물의 수치가 빠지지 않는다', () => {
  for (const d of Object.values(SPELLS)) {
    for (let level = 1; level <= d.levels.length; level++) {
      const guide = summonGuide(d.id, level);
      if (d.tags?.some(tag => tag === 'summon' || tag === 'construct')) assert.ok(guide, d.id);
      if (d.id === 'umbralField' || d.id === 'stoneSpires') assert.equal(!!guide, level >= 3);
      if (!guide) continue;
      assert.equal(!!guide.taunt, !!d.tags?.includes('ally'), d.id);
      assert.doesNotMatch(guide.rows.flat().join(' '), /undefined|NaN|null/, d.id);
    }
  }
  assert.equal(summonGuide('stoneSpires', 4)?.rows.length, 1);
  assert.equal(summonGuide('stoneSpires', 5)?.rows.length, 2);
});

test('every evolved and fused spell is one complete form listing all three old level lines', () => {
  const ids = [...EVOLUTIONS.map(e => e.to), ...Object.values(FUSIONS).map(f => f.result)];
  assert.equal(ids.length, 55);
  for (const id of ids) {
    const d = SPELLS[id];
    assert.equal(d.maxLevel, 1, id);
    assert.equal(d.levels.length, 1, id);
    assert.deepEqual(d.levelLines[0], [1, 2, 3].map(l => `spell.${id}.lv${l}`), id);
  }
  for (const d of Object.values(SPELLS)) if (d.tier === 0) assert.equal(d.maxLevel, 5, `${d.id} base keeps Lv1–5`);
});

test('no level-up card for an evolved / fused spell; a dev grant clamps to the form', () => {
  const sim = mk('sf-offers', [{ id: 'hellfire', level: 3 }, { id: 'stormDeluge', level: 2 }, { id: 'tidalWave', level: 2 }]);
  const lv = (id: string) => sim.player.spells.find(v => v.id === id)?.level;
  assert.equal(lv('hellfire'), 1); assert.equal(lv('stormDeluge'), 1);
  const cards = levelUpCandidates(sim.ctx).map(w => w.card);
  assert.ok(!cards.some(c => c.kind === 'spellLevel' && (c.id === 'hellfire' || c.id === 'stormDeluge')), 'no level card for tier ≥ 1');
  assert.equal(levelUpSpell(sim.ctx, 'hellfire'), false, 'cannot level a single form');
  assert.equal(levelUpSpell(sim.ctx, 'tidalWave'), true, 'base spells still level');
});

test('toxicCurrent on an unpoisoned pack seeds up to three enemies (its own field)', () => {
  const sim = mk('sf-tc', [{ id: 'toxicCurrent', level: 1 }]);
  const p = sim.ctx.player;
  for (let k = 0; k < 4; k++) sim.dev.spawnEnemy('geode', p.x + k * 1.5, p.z + 6);
  run(sim, inp(0), 60);
  for (let i = 0; i < sim.enemies.count; i++) { sim.enemies.maxHp[i] = 1e6; sim.enemies.hp[i] = 1e6; }   // survive the bolt
  const ev = run(sim, inp(1 << slotOf(sim, 'toxicCurrent'), p.x + 2, p.z + 6), 40);
  assert.equal(ev.filter(e => e.t === 'burst' && e.kind === 'toxicSeed').length, 3, 'target + 2 hops');
  const e = statusColumns(sim.ctx.enemies);
  let poisoned = 0; for (let i = 0; i < sim.ctx.enemies.count; i++) if (e.poisonN[i] > 0) poisoned++;
  assert.equal(poisoned, 3);
});

test('toxicCondensate poisons the enemies it holds even with no other poison on the field', () => {
  const sim = mk('sf-cond', [{ id: 'toxicCondensate', level: 1 }]);
  const p = sim.ctx.player;
  sim.dev.spawnEnemy('bulwark', p.x, p.z + 7);
  sim.enemies.maxHp[0] = 1e6; sim.enemies.hp[0] = 1e6;   // survive the (2026-12-12 stronger) core burst
  run(sim, inp(1 << slotOf(sim, 'toxicCondensate'), p.x, p.z + 7), 30);
  run(sim, inp(0), 60);
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(e.poisonN[0] >= 1, `stacks from the condenser itself (${e.poisonN[0]})`);
});

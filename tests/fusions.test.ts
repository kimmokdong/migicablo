// Casting model v2 — milestone M5 (2026-12-11): data-driven forced-fusion test. For EVERY registered recipe (FUSIONS ∩
// SPELLS) at F1 and F3: two Lv5 parents → catalyst crucible → fuse → 2 minutes against waves → idle tail. The shared
// harness (tools/sim/fusionHarness.ts) asserts: a slot is freed, both parents consumed, damage > 0, ≥ 2 casts, mana per
// cast (per second for channels) matches the CAST_PROFILES class, the rapid-loss rule matches the parents, no NaN /
// exception, no leaked fx or world objects after the effect ends. Plus determinism (same seed → same hash).
// New fusions are covered by registering them — nothing to add here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registeredFusions, runForcedFusion } from '../tools/sim/fusionHarness';

const ALL = registeredFusions();

test('fusion harness covers every registered fusion', () => {
  assert.ok(ALL.length >= 12, `${ALL.length} registered fusions`);
});

for (const r of ALL) {
  for (const lv of [1, 3]) {
    test(`forced fusion ${r.result} F${lv}: frees a slot, damages, spends its mana class, leaks nothing`, () => {
      const res = runForcedFusion(r, lv, { seconds: 120 });
      assert.deepEqual(res.failures, [], `${r.result} F${lv}: ${res.failures.join(' ; ')}`);
    });
  }
  test(`forced fusion ${r.result}: deterministic`, () => {
    const a = runForcedFusion(r, 1, { seconds: 20, idle: 2, seedTag: '-det' });
    const b = runForcedFusion(r, 1, { seconds: 20, idle: 2, seedTag: '-det' });
    assert.equal(a.hash, b.hash);
    assert.equal(a.damage, b.damage);
  });
}

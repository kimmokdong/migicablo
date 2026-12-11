// Shared body of the data-driven forced-fusion test (tests/fusions.test.ts, tests/fusions2.test.ts). For EVERY
// registered recipe (FUSIONS ∩ SPELLS) — its one complete form (2026-12-12; was F1 and F3): two Lv5 parents → catalyst crucible → fuse → play against waves →
// idle tail. The shared harness (tools/sim/fusionHarness.ts) asserts: a slot is freed, both parents consumed,
// damage > 0, ≥ 2 casts, mana per cast (per second for channels) matches the CAST_PROFILES class, the rapid-loss rule
// matches the parents, no NaN / exception, no leaked fx or world objects after the effect ends. Plus determinism (same
// seed → same hash). New fusions are covered by registering them — nothing to add here.
// M5b (2026-12-11), suite cost: play 120 s → 30 s, idle tail 40 s → 20 s, determinism 20 s → 10 s, and the recipes are
// split into shard files (by index) so node:test runs them in parallel; M5c (45 fusions): four shards
// (tests/fusions.test.ts, fusions2, fusions3, fusions4). Every check is unchanged: 30 s still gives
// ≥ 2 casts / ≥ 60 channel steps to the slowest cycle (a 12 s colony + 2 s cooldown) and 20 s outlasts the longest
// effect life. The full 2-minute sheet stays in tools/sim/fusions.ts (--minutes 2 default) and is run per batch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registeredFusions, runForcedFusion } from '../tools/sim/fusionHarness';

export const PLAY_S = 30, IDLE_S = 20, DET_S = 10;

export function fusionSuite(shard: number, shards: number): void {
  const ALL = registeredFusions();
  if (shard === 0) {
    test('fusion harness covers every registered fusion', () => {
      assert.ok(ALL.length >= 45, `${ALL.length} registered fusions`);
    });
  }
  ALL.forEach((r, k) => {
    if (k % shards !== shard) return;
    // one complete form since 2026-12-12 (no fusion levels)
    test(`forced fusion ${r.result}: frees a slot, damages, spends its mana class, leaks nothing`, () => {
      const res = runForcedFusion(r, 1, { seconds: PLAY_S, idle: IDLE_S });
      assert.deepEqual(res.failures, [], `${r.result}: ${res.failures.join(' ; ')}`);
    });
    test(`forced fusion ${r.result}: deterministic`, () => {
      const a = runForcedFusion(r, 1, { seconds: DET_S, idle: 1, seedTag: '-det' });
      const b = runForcedFusion(r, 1, { seconds: DET_S, idle: 1, seedTag: '-det' });
      assert.equal(a.hash, b.hash);
      assert.equal(a.damage, b.damage);
    });
  });
}

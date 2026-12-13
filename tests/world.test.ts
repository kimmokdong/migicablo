import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, worldHash, validateWorld } from '../src/world/index';
import { Walk } from '../src/world/types';
import { rollCrucibleCount, rollRewardCounts } from '../src/world/generator/rolls';

test('한 판의 탐험 보상 수는 종류별 범위 안에서 시드마다 달라진다', () => {
  const totals = new Set<number>();
  for (let i = 0; i < 1000; i++) {
    const seed = 'reward-' + i, counts = rollRewardCounts(seed);
    assert.equal(counts.altar, 2);
    assert.equal(counts.crucible, rollCrucibleCount(seed));
    assert.ok([0, 1].includes(counts.cursedAltar));
    for (const n of [counts.chest, counts.tablet, counts.resCrystal]) assert.ok([2, 3].includes(n));
    for (const n of [counts.guardedChest, counts.spring]) assert.ok([1, 2].includes(n));
    totals.add(Object.values(counts).reduce((sum, n) => sum + n, 0));
  }
  assert.ok(totals.size >= 7);
});

test('도가니 수는 50/40/10 확률로 정해지며 지도 재생성 중 유지된다', () => {
  const counts = [0, 0, 0];
  for (let i = 0; i < 10000; i++) {
    const seed = 'crucible-check-' + i, n = rollCrucibleCount(seed);
    if (counts[n]++ === 0) {
      const world = generateWorld(seed);
      assert.equal(world.pois.filter(p => p.kind === 'crucible').length, n);
      assert.ok(validateWorld(world).ok);
    }
  }
  [5000, 4000, 1000].forEach((expected, n) => assert.ok(Math.abs(counts[n] - expected) < 200));
});

const SEEDS = ['alpha', 'sheet-3', 'sheet-9', 'world-42', 'seed-777'];

test('same seed generates an identical world', () => {
  for (const s of SEEDS.slice(0, 3)) assert.equal(worldHash(generateWorld(s)), worldHash(generateWorld(s)), s);
});

test('different seeds generate different worlds', () => {
  const hashes = new Set(SEEDS.map((s) => worldHash(generateWorld(s))));
  assert.equal(hashes.size, SEEDS.length);
});

test('generated worlds pass validation and the shared contract check', () => {
  for (const s of SEEDS) {
    const w = generateWorld(s);
    const rep = validateWorld(w);
    assert.ok(rep.ok, `${s}: ${rep.issues.filter((i) => i.hard).map((i) => i.rule + ' ' + i.detail).join(' | ')}`);
    // land / walk consistency (same rule as testWorld.checkArenaWorld; its POI counts / box-as-circle reach are arena-specific)
    const n = w.cells, v = n + 1;
    let bad = 0, open = 0;
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const i = cz * n + cx, i0 = cz * v + cx, c = (w.land[i0] + w.land[i0 + 1] + w.land[i0 + v] + w.land[i0 + v + 1]) / 4;
      if ((w.walk[i] !== Walk.Void) !== (c > 0.6)) bad++;
      if (w.walk[i] === Walk.Open) open++;
    }
    assert.equal(bad, 0, `${s}: land/walk mismatch`);
    assert.equal(open, w.stats.walkableCells, `${s}: stats.walkableCells`);
    assert.equal(w.pois.filter((p) => p.kind === 'seal').length, 5);
    assert.equal(w.pois.filter((p) => p.kind === 'start').length, 1);
    assert.equal(w.pois.filter((p) => p.kind === 'core').length, 1);
    const start = w.pois.find(p => p.kind === 'start')!;
    const counts = rollRewardCounts(s);
    const rewards = w.pois.filter(p => p.kind in counts);
    for (const [kind, n] of Object.entries(counts)) assert.equal(rewards.filter(p => p.kind === kind).length, n);
    assert.equal(new Set(rewards.filter(p => p.kind === 'altar').map(p => p.element)).size, 2);
    const nearby = rewards.filter(p => Math.hypot(p.x - start.x, p.z - start.z) <= 40);
    assert.deepEqual(nearby.map(p => p.kind), ['chest']);
    assert.ok(rep.metrics.earlyReward >= 30 && rep.metrics.earlyReward <= 40);
    const major = rewards.filter(p => p.kind !== 'tablet' && p.kind !== 'resCrystal');
    assert.equal(major.length, new Set(major.map(p => p.nodeId)).size);
    const rare = major.filter(p => p.kind !== 'chest');
    const veryRare = rare.filter(p => p.kind === 'crucible' || p.kind === 'cursedAltar');
    for (const [group, gap] of [[rewards, 25], [rare, 45], [veryRare, 70]] as const) {
      for (const p of group) for (const q of group) {
        if (p !== q) assert.ok(Math.hypot(p.x - q.x, p.z - q.z) >= gap, `${s} ${p.kind}/${q.kind}`);
      }
    }
    assert.ok(w.props.length <= 2500 && w.colliders.length <= 1500);
    assert.ok(w.environment.shift?.weather, 'one telegraphed shift with a weather');
    assert.equal(w.elementPool?.length, 7);
  }
});

test('every POI stands on an open cell', () => {
  const w = generateWorld('sheet-3'), n = w.cells, half = (n * w.cell) / 2;
  for (const p of w.pois) {
    const i = Math.floor((p.z + half) / w.cell) * n + Math.floor((p.x + half) / w.cell);
    assert.equal(w.walk[i], Walk.Open, `${p.kind} @${p.x.toFixed(1)},${p.z.toFixed(1)}`);
  }
  for (const o of w.envObjects) {
    const i = Math.floor((o.z + half) / w.cell) * n + Math.floor((o.x + half) / w.cell);
    assert.equal(w.walk[i], Walk.Open, `env ${o.kind} @${o.x.toFixed(1)},${o.z.toFixed(1)}`);
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, worldHash, validateWorld } from '../src/world/index';
import { Walk } from '../src/world/types';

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

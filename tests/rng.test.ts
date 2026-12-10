import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng, RngStreams } from '../src/core/rng';

const seq = (r: Rng, n = 64) => Array.from({ length: n }, () => r.u32());

test('same seed gives the same sequence', () => {
  assert.deepEqual(seq(new Rng('황혼-첨탑-4821')), seq(new Rng('황혼-첨탑-4821')));
  const a = new RngStreams('s1').get('spawn'), b = new RngStreams('s1').get('spawn');
  assert.deepEqual(seq(a), seq(b));
});

test('different seeds differ', () => {
  assert.notDeepEqual(seq(new Rng('a')), seq(new Rng('b')));
  assert.notDeepEqual(seq(new RngStreams('s1').get('spawn')), seq(new RngStreams('s2').get('spawn')));
});

test('streams are independent', () => {
  const s1 = new RngStreams('run');
  const loot1 = s1.get('loot');
  const ref = seq(new RngStreams('run').get('loot'), 32);
  // consuming another stream must not perturb loot
  const spawn = s1.get('spawn');
  for (let i = 0; i < 1000; i++) spawn.next();
  assert.deepEqual(seq(loot1, 32), ref);
  assert.notDeepEqual(seq(new RngStreams('run').get('spawn'), 32), seq(new RngStreams('run').get('loot'), 32));
  assert.equal(s1.get('loot'), loot1, 'stream objects are cached per name');
});

test('ranges', () => {
  const r = new Rng('ranges');
  for (let i = 0; i < 2000; i++) {
    const v = r.next(); assert.ok(v >= 0 && v < 1);
    const k = r.int(3, 7); assert.ok(k >= 3 && k <= 7 && Number.isInteger(k));
  }
});

import { test } from 'node:test';
import assert from 'node:assert/strict';

const files = new Map<string, string>();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k: string) => files.get(k) ?? null, setItem: (k: string, v: string) => { files.set(k, v); }, removeItem: (k: string) => { files.delete(k); },
} });
(globalThis as any).__SIM_VERSION__ = 'new';
const { saveStore } = await import('../src/ui/saveStore');
const { savedRun, takeRunNotice, writeRun } = await import('../src/ui/runSave');

const sim: any = {
  config: { research: { starter: 1 }, memoryGoal: 'x' }, player: { shards: 6 }, snapshot: () => '전투',
  stats: { time: 480, level: 9, kills: 300, sealsActivated: 1 },
};
const options = { seed: 'qa-1', characterId: 'emberPilgrim', difficulty: 0 as const };
const memo = { discoveries: 2, fog: '01', revealed: [3] };

test('같은 버전의 저장은 그대로 열리고 이전 버전의 저장은 한 번만 정산한다', () => {
  assert.equal(savedRun(), null);
  assert.ok(writeRun(sim, options, memo));
  const save = savedRun()!;
  assert.deepEqual([save.options, save.memo, save.research, save.sim], [options, memo, { starter: 1 }, '전투']);

  (globalThis as any).__SIM_VERSION__ = 'newer';
  assert.equal(savedRun(), null);
  // 획득 6 + 봉인 5 + 처치 1 + 생존 2
  assert.equal(saveStore.meta.shards, 14);
  assert.equal(saveStore.meta.runs, 1);
  assert.match(takeRunNotice(), /\+14$/);
  assert.equal(savedRun(), null);
  assert.equal(saveStore.meta.shards, 14);
  assert.equal(takeRunNotice(), '');
});

for (const version of ['60e8819f62','cf2301ab6c']) test(`이전 모바일판 ${version}의 모험을 정산하지 않고 이어간다`, () => {
  const runs = saveStore.meta.runs;
  (globalThis as any).__SIM_VERSION__ = version;
  assert.ok(writeRun(sim, options, memo));
  (globalThis as any).__SIM_VERSION__ = '82a0d19028';
  assert.equal(savedRun()?.sim, '전투');
  assert.equal(takeRunNotice(), '');
  assert.equal(saveStore.meta.runs, runs);
  assert.ok(writeRun(sim, options, memo));
  assert.equal(savedRun()?.version, '82a0d19028');
  saveStore.clearRun();
});

test('게스트로 하던 모험은 새 계정으로 옮겨지고 게스트에는 남지 않는다', () => {
  assert.ok(writeRun(sim, options, memo));
  const guest = [...files.keys()].find((k) => k.endsWith(':run'))!;
  saveStore.useAccount('user-1');
  assert.equal(savedRun()?.options.seed, 'qa-1');
  assert.ok(!files.has(guest));
  saveStore.reset();
  assert.equal(savedRun(), null);
});

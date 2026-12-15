import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Frustum, Matrix4, Vector3 } from 'three';
import { AutoQuality, graphicsDevice, graphicsMode, initialQuality, QUALITY_LEVELS, resolutionScale, type Quality } from '../src/core/graphics';
import { QUALITY } from '../src/render/globals';
import { ParticlePool } from '../src/vfx/core/particles';
import { Decals } from '../src/vfx/core/decals';
import { DamageNumbers } from '../src/ui/damageNumbers';
import { shadowInView } from '../src/render/shadowBounds';
import { DEFAULT_SETTINGS } from '../src/ui/types';
import { saveStore } from '../src/ui/saveStore';

function play(auto: AutoQuality, q: Quality, fps: number, seconds: number): Quality {
  for (let i = 0; i < fps * seconds; ++i) q = auto.sample(1 / fps, q);
  return q;
}

test('자동으로 시작하고 기기와 화면 크기를 초기값에만 반영한다', () => {
  assert.equal(DEFAULT_SETTINGS.graphics, 'auto');
  assert.equal(initialQuality(2, 1280 * 720), 'very-low');
  assert.equal(initialQuality(8, 3840 * 2160), 'medium');
  assert.equal(initialQuality(8, 1920 * 1080), 'high');
  assert.equal(resolutionScale(NaN), 1);
  assert.equal(resolutionScale(0), .5);
  assert.equal(resolutionScale(2), 1);
});

test('잠깐의 끊김, 중간 프레임, 일시정지로는 품질을 내리지 않는다', () => {
  const auto = new AutoQuality();
  assert.equal(play(auto, 'high', 55, 20), 'high');
  assert.equal(auto.sample(3, 'high'), 'high');
  assert.equal(play(auto, 'high', 25, 2), 'high');
  auto.pause();
  assert.equal(play(auto, 'high', 25, 3), 'high');
  assert.equal(play(auto, 'high', 25, 2), 'medium');
});

test('저하가 지속되면 단계별로 내리고 반등 직후에는 재상승을 보류한다', () => {
  const auto = new AutoQuality();
  assert.equal(play(auto, 'ultra', 30, 5), 'high');
  assert.equal(play(auto, 'high', 60, 20), 'high');
  assert.equal(play(auto, 'high', 60, 30), 'ultra');
  assert.equal(play(auto, 'ultra', 30, 24), 'very-low');
});

test('안정적인 고프레임에서 Ultra까지 한 단계씩 올린다', () => {
  const auto = new AutoQuality();
  assert.equal(play(auto, 'very-low', 60, 14), 'low');
  assert.equal(play(auto, 'low', 60, 14), 'medium');
  assert.equal(play(auto, 'medium', 60, 14), 'high');
  assert.equal(play(auto, 'high', 60, 28), 'ultra');
});

test('UHD 770은 Very Low로 시작하고 60Hz에서 유지하며, 전투 부하가 커지면 해상도만 조절한다', () => {
  const auto = new AutoQuality(graphicsDevice('ANGLE (Intel, Intel(R) UHD Graphics 770 Direct3D11)'));
  assert.equal(auto.initial(20, 1920 * 1080), 'very-low');
  assert.equal(play(auto, 'very-low', 60, 50), 'very-low');
  assert.equal(auto.scale, 1);
  assert.equal(play(auto, 'very-low', 45, 5), 'very-low');
  assert.ok(auto.scale < 1);
  assert.equal(play(auto, 'very-low', 60, 25), 'very-low');
  assert.equal(auto.scale, 1);
  assert.equal(play(auto, 'very-low', 90, 35), 'medium');
});

test('내장 그래픽 자동 상한은 Medium이고 외장 그래픽은 Ultra까지 허용한다', () => {
  const intel = new AutoQuality(graphicsDevice('Intel Iris Xe Graphics'));
  assert.equal(intel.initial(16, 1920 * 1080), 'medium');
  assert.equal(play(intel, 'medium', 120, 30), 'medium');
  assert.equal(graphicsDevice('NVIDIA GeForce RTX'), 'standard');
  assert.equal(graphicsDevice('Intel Arc A770'), 'standard');
  assert.equal(graphicsDevice('AMD Radeon(TM) Graphics'), 'integrated');
});

test('전투 경량화는 Very Low와 Low에만 적용하고 기존 내부 해상도를 유지한다', () => {
  assert.deepEqual(QUALITY_LEVELS, ['very-low', 'low', 'medium', 'high', 'ultra']);
  assert.deepEqual(QUALITY['very-low'], { ...QUALITY.low, resScale: .7, combatDetail: 'very-low', vfx: .24 });
  assert.equal(QUALITY.low.combatDetail, 'low');
  for (const id of ['medium', 'high', 'ultra'] as const) assert.equal(QUALITY[id].combatDetail, undefined);
  assert.equal(play(new AutoQuality(), 'ultra', 120, 60), 'ultra');
  for (const id of ['low', 'medium'] as const) {
    assert.equal(graphicsMode(id), id);
    assert.equal(QUALITY[id].resScale, 1);
    assert.equal(QUALITY[id].ao, false);
    assert.equal(QUALITY[id].distortion, false);
  }
  assert.equal(QUALITY.low.shadowSize, 0);
  assert.equal(QUALITY.low.bloomLevels, 0);
  assert.equal(QUALITY.low.maxLights, 0);
  assert.equal(QUALITY.medium.fxaa, true);
  assert.equal(QUALITY.medium.shadowSize, 1024);
});

test('입자 버퍼는 필요할 때 늘어나고 품질 하락 시 기존 입자를 보존한다', () => {
  const pool = new ParticlePool(1, true);
  const slots = pool.capacity;
  pool.setCapacity(slots * 2);
  assert.equal(pool.mesh.children.length, 1);
  for (let i = 0; i < slots + 1; i++) {
    const offset = pool.alloc(0);
    pool.data[offset + 3] = 0;
    pool.data[offset + 7] = 1;
  }
  assert.equal(pool.mesh.children.length, 2);
  pool.setCapacity(slots);
  assert.equal(pool.liveCount(0), slots + 1);
  pool.flush(2);
  assert.equal(pool.drawn, 0);
});

test('발광 바닥 효과만 단순화하고 품질을 올리면 원래 격자를 복원한다', () => {
  const decals = new Decals(8, 8);
  const geo = decals.add.mesh.geometry;
  const original = geo.index!.array.slice();
  for (const [detail, cells] of [['very-low', 4], ['low', 8], [undefined, 16]] as const) {
    decals.add.setDetail(detail);
    decals.alpha.setDetail(detail);
    assert.equal(geo.drawRange.count, cells * cells * 6);
    assert.equal(decals.alpha.mesh.geometry.drawRange.count, Infinity);
    assert.deepEqual(decals.alpha.mesh.geometry.index!.array, original);
  }
  assert.deepEqual(geo.index!.array, original);
  const a = decals.add.alloc()!, b = decals.add.alloc()!;
  const instanced = geo as import('three').InstancedBufferGeometry;
  a.release();
  assert.equal(instanced.instanceCount, 2);
  b.release();
  assert.equal(instanced.instanceCount, 0);
});

test('피해 숫자는 같은 적의 연타를 합치고 품질별 표시 개수를 제한한다', () => {
  const doc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const win = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const ctx = { setTransform() {}, clearRect() {} };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ style: {}, clientWidth: 800, clientHeight: 600, getContext: () => ctx }),
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { devicePixelRatio: 1 } });
  try {
    for (const [detail, frame, max] of [['very-low', 4, 24], ['low', 7, 40], [undefined, 12, 90]] as const) {
      const numbers = new DamageNumbers();
      numbers.detail = detail;
      const hit = (enemy: number) => numbers.push({ t: 'hit', x: 0, y: 0, z: 0, amount: 1, enemy, flags: 0, element: 'fire' });
      hit(0); hit(0);
      assert.equal(numbers.count, 1);
      for (let i = 0; i < 10; i++) {
        for (let k = 1; k <= 16; k++) hit(i * 16 + k);
        if (!i) assert.equal(numbers.count, frame);
        numbers.update(0.01);
      }
      assert.equal(numbers.count, max);
      numbers.update(2);
      assert.equal(numbers.count, 0);
    }
  } finally {
    if (doc) Object.defineProperty(globalThis, 'document', doc); else Reflect.deleteProperty(globalThis, 'document');
    if (win) Object.defineProperty(globalThis, 'window', win); else Reflect.deleteProperty(globalThis, 'window');
  }
});

test('화면 밖의 물체도 그림자가 보이는 방향이면 남긴다', () => {
  const f = new Frustum().setFromProjectionMatrix(new Matrix4());
  const box = new Box3(new Vector3(5, 0, 0), new Vector3(6, 1, 1));
  assert.equal(shadowInView(box, f.planes, new Vector3(1, 0, 0)), true);
  assert.equal(shadowInView(box, f.planes, new Vector3(-1, 0, 0)), false);
  assert.equal(shadowInView(box, f.planes, new Vector3(0, 1, 0)), false);
  assert.equal(shadowInView(box, f.planes, new Vector3(1, 2, 0).normalize()), false);
  assert.equal(shadowInView(box, f.planes, new Vector3(1, .2, 0).normalize()), true);
});

test('기존 최저 옵션과 시험 옵션을 이전하고 이후 수동 선택과 해상도 배율을 유지한다', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let raw = '';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => raw, setItem: (_: string, v: string) => { raw = v; },
  } });
  try {
    for (const graphics of ['low', 'medium', 'high', 'ultra']) {
      raw = JSON.stringify({ version: 6, settings: { graphics, resolutionScale: .85 }, meta: { shards: 9 } });
      saveStore.load();
      assert.equal(saveStore.settings.graphics, graphics === 'high' ? 'auto' : graphics === 'low' ? 'very-low' : graphics);
      assert.equal(saveStore.settings.resolutionScale, .85);
      assert.equal(saveStore.meta.shards, 9);
    }
    for (const [before, after] of [['low', 'very-low'], ['new-low', 'low'], ['new-medium', 'medium'], ['high', 'high']]) {
      raw = JSON.stringify({ version: 7, settings: { graphics: before, resolutionScale: .85 } });
      saveStore.load();
      assert.equal(saveStore.settings.graphics, after);
    }
    for (const graphics of [...QUALITY_LEVELS, 'auto'] as const) {
      saveStore.setSettings({ graphics });
      saveStore.load();
      assert.equal(saveStore.settings.graphics, graphics);
      assert.equal(saveStore.settings.resolutionScale, .85);
    }
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

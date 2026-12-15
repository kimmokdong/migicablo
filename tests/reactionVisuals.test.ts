import test from 'node:test';
import assert from 'node:assert/strict';
import { REACTIONS } from '../src/data/reactions';
import { ImpactEffects } from '../src/render/impactEffects';
import { hitEnemy } from '../src/sim/combat';
import { createSim } from '../src/sim/sim';
import { applyStatus } from '../src/sim/statuses';
import { makeArenaWorld } from '../src/world/testWorld';
import { Budget } from '../src/vfx/core/budget';
import { LightningBolt } from '../src/vfx/core/lightning';
import { Ribbons, type Ribbon } from '../src/vfx/core/ribbons';
import { MAX_LINKS, ReactionWave, reactionQuality } from '../src/vfx/spells/reactionWave';

test('전도 방전의 모든 좌표 쌍을 한 번씩 연결하고 출발점과 겹치는 선을 거른다', () => {
  const max = REACTIONS.find(r => r.id === 'conductiveSurge')!.maxTargets;
  assert.ok(MAX_LINKS >= max);
  const points = [0, 1, 0, 0, 1, 0];
  for (let i = max; i > 0; i--) points.push(0, 1, 0, i * 0.5, 1, 0);
  const wave = new ReactionWave();
  wave.links(points);
  assert.equal(wave.count, max);
  for (let i = 0; i < max; i++) {
    assert.equal(wave.offsets[i], (max - i) * 6);
    if (i) assert.ok(wave.delays[i] > wave.delays[i - 1]);
  }
  wave.links([0, 1, 0, 3, 1]);
  assert.equal(wave.count, 0);
});

test('젖은 적 전원의 피격 좌표와 방전 경로가 일치하고 별도의 방사형 번개가 겹치지 않는다', () => {
  const sim = createSim({ seed: 'surge', characterId: 'emberPilgrim', difficulty: 0,
    world: makeArenaWorld('surge'), dev: { noSpawn: true, invincible: true } });
  const max = REACTIONS.find(r => r.id === 'conductiveSurge')!.maxTargets;
  const p = sim.player;
  sim.dev.setDummies(true);
  sim.dev.spawnEnemy('shardling', p.x, p.z - 2);
  for (let i = 0; i < max; i++) {
    const a = 2 * Math.PI * i / max;
    sim.dev.spawnEnemy('shardling', p.x + Math.cos(a) * 5, p.z - 2 + Math.sin(a) * 5);
  }
  for (let i = 0; i < 55; i++) sim.step({ moveX: 0, moveZ: 0, cast: 0, dash: false, interact: false, ultimate: false });
  sim.drainEvents();
  const e = sim.ctx.enemies;
  for (let i = 0; i < e.count; i++) {
    e.hp[i] = e.maxHp[i] = 1e6;
    applyStatus(sim.ctx, i, 'wet', 1, 5, 0);
  }
  hitEnemy(sim.ctx, 0, { amount: 8, elements: ['lightning'], spellId: 'chainLightning', slot: -1, noCrit: true });
  const events = sim.drainEvents();
  const burst = events.find(v => v.t === 'reaction' && v.kind === 'conductiveSurge');
  const chain = events.find(v => v.t === 'chain' && v.kind === 'conductiveSurge');
  assert.ok(burst?.t === 'reaction' && burst.targets && chain?.t === 'chain');
  assert.equal(burst.count, max + 1);
  assert.equal(burst.targets.length, 4 * (max + 1));
  assert.equal(chain.points.length, 6 * max);
  for (let i = 0; i < max; i++) {
    assert.equal(chain.points[6 * i + 3], burst.targets[4 * i + 5]);
    assert.equal(chain.points[6 * i + 5], burst.targets[4 * i + 7]);
  }
  const impact = new ImpactEffects(() => 0);
  impact.update(0.1, sim, [burst], 1);
  assert.equal(impact.root.visible, false);
});

test('먼 적이 먼저 들어와도 가까운 적의 선과 적중 효과부터 재생한다', () => {
  const wave = new ReactionWave(), hits = new ReactionWave();
  const targets = [9, 1, 1, 1, 7, 4, 1, 5, 3, 0, 1, 1, 8, 2, 1, 1];
  const original = [...targets];
  hits.targets(targets, 1, 1);
  wave.links([1, 1, 1, 4, 1, 5, 1, 1, 1, 0, 1, 1, 1, 1, 1, 2, 1, 1]);
  assert.equal(hits.count, 3);
  assert.deepEqual(Array.from(hits.offsets.slice(0, 3), j => targets[j]), [3, 8, 7]);
  assert.deepEqual(wave.delays, hits.delays);
  assert.deepEqual(targets, original);
  wave.links([8, 2, 0, 9, 2, 0]);
  assert.equal(wave.delays[0], hits.delays[0]);
});

test('낮은 품질은 중심선을 보강하고 잔가지와 입체 파편을 순차적으로 줄인다', () => {
  const a = reactionQuality(), b = reactionQuality('low'), c = reactionQuality('very-low');
  assert.ok(a.width < b.width && b.width < c.width);
  for (const key of ['richLinks', 'soloArcs', 'splashes', 'pieces', 'clouds', 'pops'] as const) {
    assert.ok(a[key] > b[key] && b[key] > c[key], key);
  }
  assert.ok(c.soloArcs >= 2 && c.pieces >= 1);
});

class TestRibbons extends Ribbons {
  readonly lines: Ribbon[] = [];
  override alloc(...args: Parameters<Ribbons['alloc']>): Ribbon {
    const line = super.alloc(...args);
    this.lines.push(line);
    return line;
  }
}

test('전류가 반복해서 꺾여도 수면 밑으로 내려가지 않고 다음 일반 번개에 설정이 남지 않는다', () => {
  const ribbons = new TestRibbons(8, 1, new Budget());
  const bolt = new LightningBolt(ribbons);
  bolt.strike(0, 0.25, 0, 9, 0.25, 0, 0, 0.3, 42, { grounded: true, roughness: 0.24, forks: 2 }, 0);
  for (let i = 0; i < 4; i++) {
    bolt.update(0.064);
    for (const line of ribbons.lines) {
      assert.ok(line.n > 1);
      for (let j = 0; j < line.n; j++) assert.ok(line.pts[3 * j + 1] >= 0.25);
    }
  }
  bolt.update(0.1);
  assert.equal(ribbons.used, 0);
  bolt.strike(0, 1, 0, 3, 1, 1, 1, 0.25, 14);
  assert.equal(bolt.style.grounded, false);
  bolt.release();
  assert.equal(ribbons.used, 0);
});

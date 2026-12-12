import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WORLD_LAWS, type WorldLawId } from '../src/data/worldLaws';
import { EnemyState } from '../src/sim/api';
import { createSim } from '../src/sim/sim';
import { rebuildGrid } from '../src/sim/spatial';
import { killEnemy } from '../src/sim/deaths';
import { spawnPuddle, updateEnv, worldReaction } from '../src/sim/environment';
import { applyStatus, updateStatuses } from '../src/sim/statuses';
import { hitEnemy } from '../src/sim/combat';
import { makeArenaWorld } from '../src/world/testWorld';

function arena(...laws: WorldLawId[]) {
  const seed = 'seal-laws';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed),
    dev: { noSpawn: true, invincible: true } });
  const ctx = sim.ctx, e = ctx.enemies;
  ctx.env.weather = 'clear';
  ctx.env.objs = [];
  ctx.env.count = 0;
  ctx.offers.laws.push(...laws);
  for (const dx of [4, 5, 12]) {
    sim.dev.spawnEnemy('geode', ctx.player.x + dx, ctx.player.z);
    const i = e.count - 1;
    e.state[i] = EnemyState.Alive;
    e.hp[i] = 10000;
  }
  rebuildGrid(ctx);
  return sim;
}

test('봉인 5개를 해제하면 서로 다른 법칙이 누적되고 같은 시드에서는 선택지가 같다', () => {
  function draft() {
    const sim = arena();
    assert.deepEqual(sim.worldLaws, []);
    const history: string[][] = [];
    for (let i = 0; i < 5; i++) {
      sim.dev.forceOffer('seal');
      const offer = sim.pendingOffer!;
      const ids = offer.cards.map(c => c.id as WorldLawId);
      assert.equal(ids.length, 3);
      assert.equal(new Set(ids).size, 3);
      assert.ok(ids.every(id => !sim.worldLaws.includes(id)));
      assert.ok(ids.some(id => WORLD_LAWS[id].free));
      history.push(ids);
      const key = offer.cards[0].key;
      sim.rerollOffer();
      sim.banishOffer(key);
      sim.skipOffer();
      assert.equal(sim.pendingOffer, offer);
      sim.chooseOffer(key);
      sim.chooseOffer(key);
      assert.equal(sim.worldLaws.length, i + 1);
      assert.equal(sim.worldLaws[i], ids[0]);
      assert.equal(sim.pendingOffer, null);
    }
    return history;
  }
  assert.deepEqual(draft(), draft());
});

test('전도하는 대지의 웅덩이는 연속 처치 시 한 번만 생기고 6m 밖까지 전류를 전달한다', () => {
  const { ctx } = arena('conductive');
  const e = ctx.enemies;
  killEnemy(ctx, 0, null);
  killEnemy(ctx, 1, null);
  assert.equal(ctx.env.objs.length, 1);
  const p = ctx.env.objs[0];
  const other = spawnPuddle(ctx, p.x + p.r + 7, p.z, 1, 5)!;
  worldReaction(ctx, e.x[0], e.z[0], 0.1, 'lightning', 0);
  assert.equal(other.stateKind, 'puddleElectrify');
});

test('젖은 적이 남긴 빙판은 물웅덩이와 겹치지 않고 불에 녹는다', () => {
  const { ctx } = arena('permafrost', 'conductive');
  applyStatus(ctx, 0, 'wet', 1, 3, 0);
  killEnemy(ctx, 0, null);
  assert.equal(ctx.env.objs.length, 1);
  const p = ctx.env.objs[0];
  assert.equal(p.stateKind, 'puddleFreeze');
  worldReaction(ctx, p.x, p.z, 0.1, 'fire', 0);
  assert.equal(p.stateKind, '');
});

test('화상과 중독으로 남은 장판이 전투에 작용하고 독구름은 폭발한다', () => {
  const { ctx } = arena('wildfire', 'spores');
  applyStatus(ctx, 0, 'burn', 5, 3, 0);
  applyStatus(ctx, 0, 'poison', 1, 3, 0);
  killEnemy(ctx, 0, null);
  const cloud = ctx.env.objs.find(o => o.kind === 'poisonCloud')!;
  assert.ok(cloud);
  assert.ok(ctx.env.objs.some(o => o.stateKind === 'flammableIgnite'));
  updateEnv(ctx);
  assert.ok(ctx.enemies.hp[1] < 10000);
  worldReaction(ctx, cloud.x, cloud.z, 0.1, 'fire', 0);
  assert.ok(!cloud.alive || cloud.consumed > 0);
});

test('붕괴와 검은 달은 사망 지점 주변의 적에게만 작용한다', () => {
  const { ctx } = arena('collapse', 'eclipse');
  killEnemy(ctx, 0, null);
  const e = ctx.enemies;
  assert.ok(e.pullT[1] > 0 && e.curseT[1] > 0);
  assert.equal(e.pullX[1], e.x[0]);
  assert.equal(e.pullT[2] + e.curseT[2], 0);
});

test('상승 기류와 얕은 중력이 함께 작동하고 착지 시 주변 적이 경직된다', () => {
  const { ctx } = arena('updraft', 'feather');
  const e = ctx.enemies;
  updateEnv(ctx);
  assert.ok(Math.abs(e.airT[0] - 1.2) < 0.01);
  assert.equal(e.airT[2], 0);
  e.airT[0] = 0.001;
  updateStatuses(ctx);
  assert.ok(e.staggerT[1] > 0);
  assert.equal(e.staggerT[2], 0);
});

test('뇌우는 5초마다 발동하고 마력 전염은 원소 반응을 복제하지 않고 감전만 전달한다', () => {
  const sim = arena('tempest');
  for (const t of [0, 1, 4.9, 5]) { sim.dev.setTime(t); updateEnv(sim.ctx); }
  assert.equal(sim.drainEvents().filter(e => e.t === 'chain' && e.kind === 'manaStrike').length, 2);
  const other = arena('echo'), ctx = other.ctx;
  applyStatus(ctx, 0, 'wet', 1, 3, 0);
  hitEnemy(ctx, 0, { amount: 5, elements: ['fire'], spellId: 'fireball', slot: 0 });
  assert.ok(ctx.enemies.shockT[1] > 0);
  assert.equal(ctx.enemies.shockT[2], 0);
  assert.equal(other.drainEvents().filter(e => e.t === 'reaction').length, 1);
});

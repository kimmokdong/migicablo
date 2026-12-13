import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld, validateWorld } from '../src/world/index';
import { SEAL_ARENAS, Walk, Surface, type SealArena } from '../src/world/types';
import { createSim } from '../src/sim/sim';
import { EnemyState, PickupKind } from '../src/sim/api';
import { EF } from '../src/sim/enemyStore';
import { updatePois } from '../src/sim/pois';
import { worldReaction } from '../src/sim/environment';
import { integrateEnemies } from '../src/sim/movement';
import { enemyColumns } from '../src/sim/director';
import { killEnemy } from '../src/sim/deaths';
import { spawnPickup, updatePickups } from '../src/sim/pickups';
import { hitEnemy } from '../src/sim/combat';
import { matchesArena } from '../src/ui/sealGuide';
import { SPELLS } from '../src/data/spells/index';

const world = generateWorld('seed-0');
const seal = (kind: SealArena) => world.pois.find(p => p.arena?.kind === kind)!;
const make = () => createSim({ world, seed: world.seed, characterId: 'emberPilgrim', difficulty: 0 });
const index = (x: number, z: number) => Math.floor(z + world.cells / 2) * world.cells + Math.floor(x + world.cells / 2);

test('기본 지형과 관계없이 다섯 전장이 중복 없이 나오고 모두 접근 가능하다', () => {
  const orders = new Set<string>();
  for (const i of [0, 1, 2, 4, 10]) {
    const w = generateWorld('seed-' + i);
    const kinds = w.pois.filter(p => p.kind === 'seal').map(p => p.arena?.kind);
    assert.deepEqual(new Set(kinds), new Set(SEAL_ARENAS));
    assert.ok(validateWorld(w).ok);
    orders.add(kinds.join());
    for (const p of w.pois) {
      const near = (q: {x: number; z: number}) => Math.hypot(q.x - p.x, q.z - p.z) < 9;
      if (p.arena?.kind === 'prism') assert.equal(w.props.filter(q => q.module === 'Crystal_M_B' && near(q)).length, 3);
      if (p.arena?.kind === 'pass') assert.equal(w.props.filter(q => q.module === 'Boulder_C' && near(q)).length, 6);
    }
  }
  assert.ok(orders.size > 1);
});

test('침수 유적의 물길은 번개가 전도되고 수정 정원은 빛을 굴절한다', () => {
  const { ctx } = make();
  const wet = seal('flood'), prism = seal('prism');
  const pools = ctx.env.objs.filter(o => o.kind === 'puddle' && Math.hypot(o.x - wet.x, o.z - wet.z) < 8);
  assert.equal(pools.length, 4);
  for (const o of pools) assert.equal(world.surface[index(o.x, o.z)], Surface.Water);
  worldReaction(ctx, pools[0].x, pools[0].z, 0.1, 'lightning', 0);
  assert.ok(pools.filter(p => p.stateKind === 'puddleElectrify').length >= 3);
  const crystals = ctx.env.objs.filter(o => o.kind === 'crystal' && Math.hypot(o.x - prism.x, o.z - prism.z) < 8);
  assert.equal(crystals.length, 3);
  worldReaction(ctx, crystals[0].x - 1, crystals[0].z, 0.1, 'light', 0);
  assert.equal(crystals[0].stateKind, 'crystalRefract');
});

test('협곡의 첫 공격과 다음 증원은 반대편 입구에서 등장한다', () => {
  const { ctx } = make(), p = seal('pass'), yaw = p.arena!.yaw;
  ctx.player.x = p.x; ctx.player.z = p.z + 2;
  const input = { moveX: 0, moveZ: 0, cast: 0, dash: false, ultimate: false, interact: true };
  updatePois(ctx, input);
  const e = ctx.enemies, first = e.count;
  ctx.pois.trickleT[p.id] = 0;
  ctx.pois.progress[p.id] = 2.5;
  updatePois(ctx, { ...input, interact: false });
  let sealed = 0;
  for (let i = 0; i < e.count; i++) {
    if (!(e.flags[i] & EF.Seal)) continue;
    const dx = e.x[i] - p.x, dz = e.z[i] - p.z;
    assert.ok((dx * Math.sin(yaw) + dz * Math.cos(yaw)) * (i < first ? 1 : -1) > 9);
    sealed++;
  }
  assert.equal(sealed, 6);
});

test('절벽에 붙은 지상 적은 밀려 떨어지고 일반 이동은 경계에서 멈춘다', () => {
  const sim = make(), { ctx } = sim, e = ctx.enemies, p = seal('rift');
  const dx = Math.sin(p.arena!.yaw), dz = Math.cos(p.arena!.yaw);
  assert.equal(world.walk[index(p.x + dx * 10, p.z + dz * 10)], Walk.Void);
  sim.dev.spawnEnemy('shardling', p.x + dx * 4, p.z + dz * 4);
  e.state[0] = EnemyState.Alive;
  e.wantVx[0] = dx * 4; e.wantVz[0] = dz * 4;
  for (let i = 0; i < 65; i++) integrateEnemies(ctx);
  assert.equal(e.flags[0] & EF.Falling, 0);
  hitEnemy(ctx, 0, { amount: 1, elements: ['wind'], spellId: 'galeBlades', slot: -1, knock: 5, knockX: dx, knockZ: dz });
  assert.ok(Math.hypot(e.kx[0], e.kz[0]) > 5);
  for (let i = 0; i < 12; i++) integrateEnemies(ctx);
  assert.ok(e.flags[0] & EF.Falling);
  const { safeX, safeZ, xp } = enemyColumns(e);
  for (let i = 0; i < 90; i++) integrateEnemies(ctx);
  assert.equal(sim.stats.kills, 1);
  assert.equal(ctx.pickups.x[0], safeX[0]);
  assert.equal(ctx.pickups.z[0], safeZ[0]);
  assert.equal(ctx.pickups.value[0], xp[0]);
  assert.equal(ctx.pickups.attract[0], 0);
});

test('비행 적이 허공에서 죽으면 멀리서도 경험치를 회수하고 지상 드롭은 그대로 둔다', () => {
  const sim = make(), { ctx } = sim, p = seal('rift'), e = enemyColumns(ctx.enemies);
  const dx = Math.sin(p.arena!.yaw), dz = Math.cos(p.arena!.yaw);
  ctx.player.x = p.x - dx * 3; ctx.player.z = p.z - dz * 3; ctx.player.xpNext = Infinity;
  sim.dev.spawnEnemy('wisp', p.x + dx * 10, p.z + dz * 10);
  assert.ok(e.flags[0] & EF.Floating);
  assert.equal(world.walk[index(e.x[0], e.z[0])], Walk.Void);
  killEnemy(ctx, 0, null);
  assert.ok(ctx.pickups.attract[0] > 0);
  for (let i = 0; i < 180; i++) updatePickups(ctx);
  assert.equal(ctx.player.xp, e.xp[0]);
  const plaza = seal('plaza');
  sim.dev.spawnEnemy('wisp', plaza.x, plaza.z + 3);
  const next = ctx.pickups.count;
  killEnemy(ctx, 1, null);
  assert.equal(ctx.pickups.attract[next], 0);
  // 봉인 기둥 위에서 처치하면 장애물 속에 보상이 남지 않는다.
  sim.dev.spawnEnemy('wisp', plaza.x, plaza.z);
  const overPillar = ctx.pickups.count;
  killEnemy(ctx, 2, null);
  assert.ok(ctx.pickups.attract[overPillar] > 0);
});

test('걸을 수 있어도 연결된 길이 없는 섬의 보상은 한 번씩만 회수된다', () => {
  const walk = world.walk.slice(), start = world.pois.find(p => p.kind === 'start')!;
  const x = start.x + 12, z = start.z;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    walk[index(x + a, z + b)] = a || b ? Walk.Void : Walk.Open;
  }
  const { ctx } = createSim({ world: { ...world, walk, colliders: [] }, seed: world.seed, characterId: 'emberPilgrim', difficulty: 0 });
  assert.equal(ctx.flow.solid[index(x, z)], 0);
  const p = ctx.player, shards = p.shards;
  p.hp -= 10;
  spawnPickup(ctx, PickupKind.XpBig, x, z, 3);
  spawnPickup(ctx, PickupKind.Shard, x, z, 2);
  spawnPickup(ctx, PickupKind.Heal, x, z, 5);
  for (let i = 0; i < 180; i++) updatePickups(ctx);
  assert.equal(ctx.pickups.count, 0);
  assert.equal(p.xp, 3);
  assert.equal(p.shards, shards + 2);
  assert.equal(p.hp, p.maxHp - 5);
});

function startWarden(kind: SealArena) {
  const sim = make(), { ctx } = sim, poi = seal(kind), e = enemyColumns(ctx.enemies);
  const idle = { moveX: 0, moveZ: 0, cast: 0, dash: false, ultimate: false, interact: false };
  ctx.player.x = poi.x; ctx.player.z = poi.z + 3;
  ctx.pois.guardSpawned.fill(255);
  ctx.director.nextElite = ctx.director.nextPack = ctx.director.nextWave = Infinity;
  updatePois(ctx, { ...idle, interact: true });
  const w = e.sealPoi.indexOf(world.pois.indexOf(poi) + 1);
  assert.ok(w >= 0);
  const id = e.id[w];
  e.state[w] = EnemyState.Alive; e.speed[w] = e.aiCd[w] = 0;
  e.x[w] = poi.x - 5; e.z[w] = poi.z + 3;
  function step(n: number) {
    for (let j = 0; j < n; j++) { sim.step(idle); sim.drainEvents(); }
  }
  const effects = (type: string) => ctx.fx.active.filter(f => f.owner === id && f.kind === type);
  step(1);
  return { ctx, e, w, step, effects };
}

test('광장 감시자는 예고한 곳에 경험치 없는 파편충을 소환하며 사망하면 예고가 취소된다', () => {
  for (const cancel of [false, true]) {
    const { ctx, e, w, effects, step } = startWarden('plaza');
    const marks = effects('telegraphCircle').map(f => [f.x, f.z]);
    assert.equal(marks.length, 3);
    if (cancel) killEnemy(ctx, w, null);
    step(68);
    const adds = Array.from({ length: e.count }, (_, i) => i).filter(i => e.flags[i] & EF.Summoned);
    assert.equal(adds.length, cancel ? 0 : marks.length);
    for (const i of adds) {
      assert.ok(e.flags[i] & EF.NoXp);
      assert.ok(marks.some(([x, z]) => Math.hypot(e.x[i] - x, e.z[i] - z) < 0.1));
    }
  }
});

test('절벽 충격파는 피격된 플레이어를 바깥으로 민다', () => {
  const { ctx, effects, step } = startWarden('rift');
  assert.equal(effects('telegraphRing').length, 1);
  const x = ctx.player.x;
  step(115);
  assert.ok(ctx.player.x - x > 2);
  assert.equal(world.walk[index(ctx.player.x, ctx.player.z)], Walk.Open);
});

test('침수 유적의 순차 폭발은 예고 중 얼린 물웅덩이를 건너뛴다', () => {
  const { ctx, effects, step } = startWarden('flood');
  const marks = effects('telegraphCircle');
  assert.equal(marks.length, 4);
  assert.ok(marks.every((f, i) => !i || f.life > marks[i - 1].life));
  worldReaction(ctx, marks[0].x, marks[0].z, 0.1, 'ice', 0);
  step(1);
  assert.ok(!effects('telegraphCircle').includes(marks[0]));
  assert.equal(effects('telegraphCircle').length, 3);
});

test('수정 정원은 두 수정을 거쳐 조준하고 파괴된 수정의 광선만 취소된다', () => {
  const { ctx, effects, step } = startWarden('prism');
  const lines = effects('telegraphLine');
  assert.equal(lines.length, 4);
  assert.ok(Math.abs(lines[0].x + lines[0].dx * lines[0].length - lines[1].x) < 0.01);
  worldReaction(ctx, lines[1].x, lines[1].z, 0.1, 'earth', 0);
  step(68);
  assert.equal(effects('enemyBeam').length, 2);
});

test('협곡은 돌진이 끝난 실제 위치에 강타를 예고한다', () => {
  const { e, w, effects, step } = startWarden('pass');
  assert.equal(effects('telegraphLine').length, 1);
  // 돌진이 끝나면 겹침 해소로 몸은 밀려도, 예고와 판정은 마지막 돌진 좌표에 고정된다.
  let x = e.x[w], z = e.z[w];
  for (let i = 0; i < 120 && !effects('telegraphCircle').length; i++) {
    x = e.x[w]; z = e.z[w];
    step(1);
  }
  const [slam] = effects('telegraphCircle');
  assert.ok(slam && slam.dmg > 0 && slam.phase === 0);
  assert.equal(slam.x, x); assert.equal(slam.z, z);
  step(12);
  assert.equal(slam.x, x); assert.equal(slam.z, z);
});

test('보유 마법의 공격 방식과 융합 원소에 맞춰 전장을 추천한다', () => {
  for (const [kind, id] of [['pass','frostLances'], ['rift','galeBlades'], ['flood','crystalConductor'],
    ['plaza','umbralField'], ['prism','prismRay']] as const) assert.ok(matchesArena(kind, SPELLS[id]));
  assert.equal(matchesArena('rift', SPELLS.fireball), false);
  assert.equal(matchesArena('prism', SPELLS.rainbowLens), false);
  assert.ok(matchesArena('flood', SPELLS.rainbowLens));
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { bossDummy } from '../tools/sim/bossDummy';
import { conditionalRun } from '../tools/sim/conditionalSpells';
import { setupTrial, trial } from '../tools/sim/spellTrial';
import { EnemyState } from '../src/sim/api';
import { statusColumns } from '../src/sim/statuses';
import { EF } from '../src/sim/enemyStore';
import { Walk, cellIndex } from '../src/world/types';
import { resolveCircle } from '../src/sim/worldQuery';

test('결정 전도체의 첫 충돌은 직격과 주변 대상을 각각 한 번만 때린다', () => {
  const sim = setupTrial([{ id: 'crystalConductor', level: 1 }], 'crystal-impact');
  const { player: p, enemies: e } = sim.ctx;
  for (const dx of [0, 1.65, 4.5]) {
    sim.dev.spawnEnemy('geode', p.x + dx, p.z + 6, { ward: 0, innate: 0 });
    const i = e.count - 1;
    e.state[i] = EnemyState.Alive;
    e.hp[i] = e.maxHp[i] = 10000;
  }
  const hits = [0, 0, 0];
  sim.ctx.hooks.onHit ??= [];
  sim.ctx.hooks.onHit.push((_, i) => hits[i]++);
  for (let n = 0; n < 60 && !hits[0]; n++) {
    sim.step({ moveX: 0, moveZ: 0, dash: false, interact: false, ultimate: false,
      cast: 1, targetX: p.x, targetZ: p.z + 6 });
    sim.drainEvents();
  }
  assert.deepEqual(hits, [1, 1, 0]);
});

function conductorTrial(seed: string) {
  const sim = setupTrial([{ id: 'crystalConductor', level: 1 }], seed);
  const p = sim.ctx.player;
  const fire = (cast = 1) => {
    sim.step({ moveX: 0, moveZ: 0, dash: false, interact: false, ultimate: false, cast, targetX: p.x, targetZ: p.z + 8 });
    return sim.drainEvents();
  };
  const towers = () => sim.fx.filter(f => f.kind === 'conductorPylon');
  return { sim, fire, towers };
}

test('결정 전도체는 사격을 쉬어도 세 칸을 유지하고 네 번째 창이 멈출 때만 설치한다', () => {
  const { sim, fire, towers } = conductorTrial('crystal-charge');
  const slot = sim.ctx.spells.slots[0];
  for (let i = 0; i < 100 && slot.castCount < 3; i++) fire();
  for (let i = 0; i < 90; i++) fire(0);
  assert.equal(sim.player.spells[0].crystalCharge, 3);
  assert.equal(towers().length, 0);
  fire();
  assert.equal(slot.castCount, 4);
  assert.equal(sim.fx.find(f => f.kind === 'crystalShard')?.data[0], 1);
  assert.equal(sim.player.spells[0].crystalCharge, 0);
  assert.equal(towers().length, 0);
  for (let i = 0; i < 35; i++) fire(0);
  assert.equal(towers().length, 1);
});

test('결정 전도체 자동 칸도 4회마다 충전되며 메아리는 일반 창만 추가한다', () => {
  const sim = setupTrial(['fireball', 'miasma', 'gravityWell', 'crystalConductor'].map(id => ({ id, level: 1 })), 'crystal-auto', 0);
  const { player: p, mods } = sim.ctx;
  mods.rules.add('echoCast');
  let primaries = 0, echoes = 0;
  for (let i = 0; i < 900; i++) {
    sim.step({ moveX: 0, moveZ: 0, dash: false, interact: false, ultimate: false, cast: 0, targetX: p.x, targetZ: p.z + 8 });
    const casts = sim.drainEvents().filter(ev => ev.t === 'cast' && ev.spellId === 'crystalConductor').length;
    if (!casts) continue;
    primaries++;
    echoes += casts - 1;
    assert.equal(sim.player.spells[3].crystalCharge, primaries % 4);
    const newShots = sim.fx.filter(f => f.kind === 'crystalShard' && f.age <= sim.ctx.dt);
    assert.equal(newShots.length, casts);
    assert.equal(newShots.filter(f => f.data[0]).length, primaries % 4 === 0 ? 1 : 0);
  }
  assert.ok(primaries >= 8 && echoes > 0);
});

test('결정 전도체는 고정 보스에게 융합 중앙값 이상, 두 배 미만의 피해를 준다', () => {
  const { dps } = bossDummy('crystalConductor', { seconds: 20 });
  const baseline = 400; // 7m 고정 보스, 잡몹 없이 융합 45종 중앙값
  assert.ok(dps >= baseline && dps < baseline * 2, String(dps));
});

test('결정 전도체는 같은 무리에 6초 연사하면 탑 3개 이상을 연결하고 같은 시드에서 재현된다', () => {
  function run() {
    const { sim, fire, towers } = conductorTrial('crystal-pack');
    const { player: p, enemies: e } = sim.ctx;
    for (let i = 0; i < 10; i++) {
      sim.dev.spawnEnemy('geode', p.x + i % 5 - 2, p.z + 8 + Math.floor(i / 5), { ward: 0, innate: 0 });
      e.hp[i] = e.maxHp[i] = 1e6;
      e.speed[i] = 0;
    }
    let feeds = 0;
    for (let t = 0; t < 360; t++) {
      for (const ev of fire()) if (ev.t === 'chain' && ev.kind === 'crystalFeed') feeds++;
    }
    const web = sim.fx.find(f => f.kind === 'conductorWeb');
    assert.ok(feeds > 0 && web && web.data[0] >= 3);
    assert.ok(towers().length >= 3);
    return { positions: towers().map(f => [f.x, f.z]), links: web.data.slice(0, 1 + web.data[0] * 4), feeds };
  }
  assert.deepEqual(run(), run());
});

test('결정 전도체는 5개 탑의 10줄과 빙결 연결을 모두 표시하고 틱당 일반 2회·보스 1회로 제한한다', () => {
  const { sim, fire, towers } = conductorTrial('crystal-cap');
  sim.ctx.dev.noCooldown = true;
  sim.ctx.dev.infiniteMana = true;
  for (let t = 0; t < 360 && towers().length < 5; t++) fire();
  fire(0);
  const web = sim.ctx.fx.active.find(f => f.kind === 'conductorWeb')!;
  assert.equal(towers().length, 5);
  assert.equal(web.data[0], 10);
  const { x, z } = towers()[0], e = sim.ctx.enemies;
  for (let i = 0; i < 6; i++) {
    sim.dev.spawnEnemy('geode', x + 0.1 * i, z, { ward: 0, innate: 0 });
    e.state[i] = EnemyState.Alive;
    e.hp[i] = e.maxHp[i] = 1e6;
    e.frozenT[i] = 2;
  }
  e.flags[0] |= EF.Boss;
  const counts = new Array(6).fill(0);
  (sim.ctx.hooks.onHit ??= []).push((_, i, spec) => { if (spec.chain) counts[i]++; });
  // 이질적인 빙결은 번개 반응으로 소모되므로 피해 틱 전에 연결을 확인한다.
  web.tickT = 0.1;
  fire(0);
  assert.equal(web.data[0], 10 + 6 + 15);
  assert.ok(web.data.slice(1, 125).every(Number.isFinite) && web.data.length >= 125);
  web.tickT = 0;
  fire(0);
  assert.deepEqual(counts, [1, 2, 2, 2, 2, 2]);
});

test('결정 전도체는 코앞의 벽과 낭떠러지를 피해 플레이어와 2m 이상 떨어진 곳을 고른다', () => {
  const { sim, fire, towers } = conductorTrial('crystal-edge');
  const { player: p, world } = sim.ctx;
  // setupTrial의 공유 지형을 바꾸지 않도록 이 시뮬레이션만 복제한다.
  sim.ctx.world = { ...world, walk: world.walk.slice() };
  sim.ctx.world.walk[cellIndex(world, p.x, p.z + 1.13)] = Walk.Blocked;
  sim.ctx.world.walk[cellIndex(world, p.x - 2.8, p.z + 0.7)] = Walk.Void;
  for (let i = 0; i < 108; i++) fire();
  assert.equal(towers().length, 1);
  const { x, z, radius } = towers()[0];
  assert.ok(Math.hypot(x - p.x, z - p.z) >= 2);
  assert.equal(resolveCircle(sim.ctx, x, z, radius, false, false, { x: 0, z: 0 }), false);
});

test('맹독 허리케인은 먼저 쌓은 중독을 활용하고 8중첩에서 직접 피해가 최대가 된다', () => {
  function firstHit(stacks: number) {
    const sim = setupTrial([{ id: 'venomHurricane', level: 1 }], 'hurricane-stacks');
    const p = sim.ctx.player, e = statusColumns(sim.ctx.enemies);
    sim.dev.spawnEnemy('geode', p.x + 6, p.z, { ward: 0, innate: 0 });
    e.state[0] = EnemyState.Alive;
    e.hp[0] = e.maxHp[0] = 10000;
    e.poisonN[0] = stacks;
    e.poisonT[0] = stacks ? 5 : 0;
    for (let n = 0; n < 60; n++) {
      sim.step({ moveX: 0, moveZ: 0, dash: false, interact: false, ultimate: false, cast: 1 });
      for (const event of sim.drainEvents()) if (event.t === 'hit' && event.amount > 0) return event.amount;
    }
    assert.fail('회오리가 표적을 맞히지 못함');
  }
  const base = firstHit(0);
  assert.ok(Math.abs(firstHit(4) - 2 * base) < 0.1);
  assert.ok(Math.abs(firstHit(8) - 3 * base) < 0.1);
  assert.equal(firstHit(12), firstHit(8));
});

test('수정 빙하가 보스 하나를 30초 안에 처치하지 않는다', () => {
  const result = trial('boss', 1, [{ id: 'crystalGlacier', level: 1 }]);
  assert.ok(result.hp > 0 && !result.cleared);
});

function castAtPoint(id: string, seconds: number) {
  const seed = 'balance-cadence';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed),
    dev: { noSpawn: true, invincible: true, startSpells: [{ id, level: 1 }] } });
  const input = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false,
    cast: 2, targetX: sim.player.x + 3, targetZ: sim.player.z };
  let casts = 0, crests = 0;
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(input);
    for (const e of sim.drainEvents()) {
      if (e.t === 'cast' && e.spellId === id) casts++;
      if (e.t === 'burst' && e.kind === 'tidalCrest') crests++;
    }
  }
  return { casts, crests };
}

test('중력장은 10초 안에 두 번 시전할 수 있다', () => {
  assert.equal(castAtPoint('gravityWell', 10).casts, 2);
});

test('조석 고정 한 번에 종료 전 물마루가 세 번 나온다', () => {
  assert.deepEqual(castAtPoint('tidalLock', 6), { casts: 1, crests: 3 });
});

test('뇌조 떼는 고정 보스에게 유효하며 기존 융합 중앙값의 두 배를 넘지 않는다', () => {
  const baseline = 416.88;
  const { dps } = bossDummy('thunderRavens', { seconds: 20 });
  assert.ok(dps > baseline && dps < 2 * baseline, String(dps));
});

test('역병 노예는 처치 기회에 따라 소환 횟수와 유지 시간이 달라진다', () => {
  const tough = conditionalRun('plagueThralls', 'a', 24, undefined, 12);
  const normal = conditionalRun('plagueThralls', 'a', 1, undefined, 12);
  assert.equal(tough.triggers, 0);
  assert.ok(normal.triggers > 0 && normal.uptime > 0 && normal.uptime <= 1);
  assert.ok(normal.peak <= 12);
});

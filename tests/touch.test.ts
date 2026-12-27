import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TouchInput } from '../src/ui/touch';
import { createSim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { EnemyState, type SpellSlotView } from '../src/sim/api';

const point = { input: 'tap', aim: 'point', range: 16 } as SpellSlotView;
const rapid = { input: 'rapid', aim: 'direction', range: 14 } as SpellSlotView;

test('왼쪽으로 이동한 뒤 적이 없으면 왼쪽, 적이 있으면 가까운 적, 드래그하면 지정 방향을 조준한다', () => {
  const seed = 'touch-aim';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true } });
  const p = sim.player;
  const idle = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0 };
  sim.step({ ...idle, moveX: -1 });
  sim.step(idle);
  assert.ok(p.aimX < -.99);
  sim.dev.spawnEnemy('geode', p.x, p.z + 9);
  sim.dev.spawnEnemy('geode', p.x + 4, p.z);
  sim.step(idle);
  assert.ok(p.aimX < -.99); // 등장 연출 중에는 아직 공격 대상에 포함되지 않는다.
  for (let i = 0; i < 60 && sim.enemies.state[1] === EnemyState.Spawning; i++) sim.step(idle);
  assert.equal(sim.enemies.state[1], EnemyState.Alive);
  sim.step({ ...idle, moveX: -1, cast: 1 });
  assert.ok(p.aimX > .99);
  sim.step({ ...idle, cast: 1, targetX: p.x, targetZ: p.z - 8 });
  assert.ok(p.aimZ < -.99);
});

test('두 번 밀고 즉시 손을 떼도 두 번째 방향으로 한 번만 대시한다', () => {
  const input = new TouchInput();
  input.move(1, 40, 0, 35, 0);
  input.release(1, false, 64);
  input.move(2, 0, 0, 35, 135);
  input.move(2, 36, 12, 35, 180);
  input.release(2, false, 189);
  assert.ok(input.dash && input.dash.x > .9 && input.dash.y > .3);
  input.stepped();
  assert.equal(input.dash, undefined);
});

test('스틱을 돌리거나 반대로 밀거나 느리게 다시 밀면 대시하지 않는다', () => {
  const input = new TouchInput();
  input.move(1, 40, 0, 35, 0);
  input.move(1, 30, 30, 35, 50);
  input.move(1, 0, 40, 35, 100);
  input.move(1, 0, 3, 35, 120);
  input.move(1, 0, -40, 35, 160);
  input.move(1, 0, 0, 35, 200);
  input.move(1, 0, -40, 35, 480);
  assert.equal(input.dash, undefined);
  input.release(1, true, 490);
  input.move(2, 0, -40, 35, 500);
  assert.equal(input.dash, undefined);
});

test('연사를 유지하면서 스틱을 중앙으로 당겼다가 다시 밀어 대시한다', () => {
  const input = new TouchInput();
  input.press(2, 0, rapid, 500, 210, 0);
  input.move(1, -32, 0, 32, 0);
  input.move(1, -5, 0, 32, 1300);
  input.move(1, -35, 0, 32, 1400);
  input.sample(1401);
  assert.deepEqual(input.dash, {x: -1, y: 0});
  assert.equal(input.cast, 1);
  input.stepped();
  input.move(1, -37, 0, 32, 1450);
  assert.equal(input.dash, undefined);
  input.clear();
  input.move(1, -37, 0, 32, 1460);
  assert.equal(input.dash, undefined);
});

test('스틱은 첫 손가락만 추적하고 대각선 속도를 제한한다', () => {
  const input = new TouchInput();
  input.move(1, 3, 3, 36);
  assert.equal(input.moveX, 0);
  input.move(1, 42, 56, 36);
  assert.equal(input.moveX, .6);
  assert.ok(Math.abs(input.moveY - .8) < 1e-10);
  assert.equal(input.move(2, -42, 0, 36), false);
  input.release(2, false);
  assert.equal(input.moveX, .6);
  input.release(1, true);
  assert.equal(input.moveY, 0);
});

test('지점 주문은 드래그로 사거리를 정하고 놓은 뒤 첫 시뮬레이션까지 조준과 시전을 보존한다', () => {
  const input = new TouchInput();
  input.press(2, 2, point, 90, 90, 0);
  input.drag(2, 90, 55);
  input.sample(300);
  assert.equal(input.cast, 0);
  assert.equal(input.aim?.dy, -8);
  input.drag(2, 190, 90);
  input.release(2, false);
  input.sample(320);
  input.sample(325);
  assert.equal(input.aim?.dx, 16);
  assert.equal(input.cast, 4);
  input.stepped();
  input.sample(330);
  assert.equal(input.cast, 0);
  assert.equal(input.aim, undefined);
});

test('이동하며 연사·집중을 유지하고 다른 손가락으로 단발 주문을 탭할 수 있다', () => {
  const input = new TouchInput();
  input.move(1, -50, 0, 34);
  input.press(2, 0, rapid, 200, 250, 0);
  input.sample(10);
  assert.equal(input.cast, 0);
  input.drag(2, 200, 150);
  input.sample(26);
  assert.ok(Math.abs(input.aim!.dy + 14) < 1e-10);
  assert.equal(input.cast, 1);
  input.stepped();
  input.press(3, 1, point, 20, 20, 28);
  input.release(3, false);
  input.sample(50);
  assert.equal(input.cast, 3);
  assert.equal(input.moveX, -1);
  input.stepped();
  input.release(2, false);
  input.press(4, 3, { ...rapid, input:'channel' }, 0, 0, 90);
  input.sample(202);
  assert.equal(input.cast, 8);
  input.stepped();
  input.release(4, true);
  input.sample(220);
  assert.equal(input.cast, 0);
  assert.equal(input.moveX, -1);
});

test('짧은 탭은 근처 적을 겨누고 취소·화면 전환 시 미발동 입력을 버린다', () => {
  const input = new TouchInput();
  input.press(1, 0, rapid, 80, 40, 0);
  input.drag(1, 83, 38);
  input.release(1, false);
  input.press(2, 1, point, 20, 20, 12);
  input.release(2, true);
  input.sample(30);
  assert.equal(input.cast, 1);
  assert.equal(input.aim, undefined);
  input.move(4, 10, 25, 36);
  input.clear();
  input.sample(200);
  assert.equal(input.cast, 0);
  assert.equal(input.moveX, 0);
  assert.equal(input.moveY, 0);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENEMY_INDEX, ENEMY_TYPES } from '../src/data/enemies';
import { EnemyState } from '../src/sim/api';
import { EF } from '../src/sim/enemyStore';
import { killEnemy } from '../src/sim/deaths';
import { setupTrial } from '../tools/sim/spellTrial';

const def = ENEMY_TYPES[ENEMY_INDEX.warden], p = def.params;
const idle = { moveX: 0, moveZ: 0, cast: 0, dash: false, ultimate: false, interact: false };

function arena(seal = false) {
  const sim = setupTrial([], 'warden-rotation');
  const { ctx } = sim, e = ctx.enemies;
  sim.dev.setInvincible(true);
  sim.dev.spawnEnemy('warden', -6, 0, { elite: 2, flags: seal ? EF.Seal : 0, ward: 0 });
  e.state[0] = EnemyState.Alive;
  // 추격만 정지시켜 매번 같은 거리에서 예고와 실제 돌진을 비교한다.
  e.speed[0] = 0;
  function step(n = 1) {
    for (let j = 0; j < n; j++) { sim.step(idle); sim.drainEvents(); }
  }
  function until(check: () => boolean) {
    const start = ctx.tick;
    while (!check() && ctx.tick - start < 600) step();
    assert.ok(check(), '10초 안에 예상한 패턴에 도달하지 못했습니다.');
    return (ctx.tick - start) * ctx.dt;
  }
  function warning(kind: string) {
    return until(() => ctx.fx.active.some(f => f.kind === kind && f.phase === 0));
  }
  return { sim, ctx, e, step, until, warning };
}

test('감시자는 충격파 뒤 예고선을 따라 돌진하고 플레이어가 옆으로 피하면 방향을 바꾸지 않는다', () => {
  const { sim, ctx, e, warning, until, step } = arena();
  assert.equal(def.hp, 720);
  assert.equal(def.speed, 2.5);
  assert.equal(def.contactDamage, 12.6);
  assert.equal(p.damage, 20);
  warning('telegraphRing');
  until(() => ctx.fx.active.some(f => f.kind === 'ringShock'));
  warning('telegraphLine');
  const line = ctx.fx.active.find(f => f.kind === 'telegraphLine')!;
  const endX = line.x + line.dx * line.length, endZ = line.z + line.dz * line.length;
  ctx.player.z = 4;
  sim.dev.setInvincible(false);
  step(Math.floor(p.chargeWarning / ctx.dt) - 1);
  assert.equal(e.x[0], -6);
  until(() => e.x[0] > -6);
  until(() => e.aiState[0] === 0);
  assert.ok(Math.hypot(e.x[0] - endX, e.z[0] - endZ) < 0.01);
  assert.equal(ctx.player.hp, ctx.player.maxHp);
  warning('telegraphRing');
  warning('telegraphCircle');
});

test('체력 절반에서 후속 공격을 한 번만 연결하고 봉인 감시자는 두 공격 사이에 여유를 둔다', () => {
  for (const seal of [false, true]) {
    const { ctx, e, warning, until, step } = arena(seal);
    const cooldown = seal ? p.sealCooldown : p.cooldown;
    assert.ok(Math.abs(warning('telegraphRing') - (cooldown / 4 + 0.05)) < ctx.dt * 2);
    until(() => e.aiState[0] === 0);
    step(10);
    e.hp[0] = e.maxHp[0] / 2;
    const delay = warning('telegraphLine');
    assert.ok(Math.abs(delay - (seal ? p.sealComboDelay : p.comboDelay)) < ctx.dt * 3);
    until(() => e.aiState[0] === 0);
    assert.ok(Math.abs(warning('telegraphRing') - cooldown) < ctx.dt * 2);
  }
  assert.ok(p.sealCooldown > p.cooldown && p.sealComboDelay > p.comboDelay);
});

test('대지 붕괴는 중앙과 양옆을 고정한 뒤 순차적으로 타격한다', () => {
  const { sim, ctx, warning, until } = arena();
  warning('telegraphLine');
  warning('telegraphRing');
  warning('telegraphCircle');
  const circles = ctx.fx.active.filter(f => f.kind === 'telegraphCircle');
  assert.equal(circles.length, 3);
  assert.equal(new Set(circles.map(f => f.x + ',' + f.z)).size, 3);
  assert.ok(circles.every(f => f.hostile && f.phase === 0));
  const start = ctx.tick;
  sim.dev.setInvincible(false);
  for (const [j, f] of circles.entries()) {
    ctx.player.x = f.x; ctx.player.z = f.z;
    until(() => f.phase === 1);
    const elapsed = (ctx.tick - start + 1) * ctx.dt;
    assert.ok(Math.abs(elapsed - p.ruptureWarning - j * p.ruptureInterval) < ctx.dt * 2);
    if (j === 0) assert.ok(ctx.player.hp < ctx.player.maxHp);
  }
});

test('경직은 예고 중인 돌진을 끊고 감시자 처치 시 남은 폭발은 취소된다', () => {
  const a = arena();
  a.warning('telegraphLine');
  a.e.staggerT[0] = 1;
  a.step(60);
  assert.equal(a.e.x[0], -6);
  assert.ok(!a.ctx.fx.active.some(f => f.kind === 'telegraphLine'));
  const b = arena();
  b.warning('telegraphLine');
  b.warning('telegraphRing');
  b.warning('telegraphCircle');
  b.sim.dev.setInvincible(false);
  killEnemy(b.ctx, 0, null, { noDrop: true });
  b.step(120);
  assert.ok(!b.ctx.fx.active.some(f => f.kind === 'telegraphCircle'));
  assert.equal(b.ctx.player.hp, b.ctx.player.maxHp);
});

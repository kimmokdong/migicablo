import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CRITICAL_HP, hitFeedback, trailProgress, warningOpacity } from '../src/core/hitFeedback';
import { createSim } from '../src/sim/sim';
import { damagePlayer } from '../src/sim/player';
import { makeArenaWorld } from '../src/world/testWorld';

test('보호막 흡수량을 전달하고 실제 체력 피해로 반동 강도를 결정한다', () => {
  const seed = 'hit-feedback';
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed) });
  const p = sim.player;
  sim.drainEvents();
  for (const [shield, expected] of [[35, .85], [21, .62], [20, 1], [5, 1.35]]) {
    p.hp = p.maxHp;
    p.invuln = 0;
    p.shield = shield;
    assert.ok(damagePlayer(sim.ctx, 30, undefined, -2, 1, 'contact'));
    assert.equal(damagePlayer(sim.ctx, 30, undefined, -2, 1, 'contact'), false);
    const events = sim.drainEvents().filter(e => e.t === 'playerHit');
    assert.equal(events.length, 1);
    const hit = events[0];
    assert.equal(hit.absorbed, Math.min(shield, 30));
    assert.equal(hit.amount - hit.absorbed, p.maxHp - p.hp);
    const feedback = hitFeedback(hit, p.maxHp);
    assert.equal(feedback.blocked, shield >= 30);
    assert.equal(feedback.force, expected);
  }
});

test('체력이 30% 이하일 때만 가장자리가 붉어지고 15%부터 맥동한다', () => {
  assert.equal(warningOpacity(.301), 0);
  assert.ok(warningOpacity(.30) > 0);
  assert.equal(CRITICAL_HP, .15);
  assert.ok(warningOpacity(.15) > warningOpacity(.30));
  assert.ok(warningOpacity(.05) > warningOpacity(.15));
  assert.equal(warningOpacity(0), 0);
});

test('체력 잔상은 0.17초 유지되고 0.42초에 걸쳐 줄어든다', () => {
  assert.equal(trailProgress(.17), 0);
  assert.ok(Math.abs(trailProgress(.38) - .5) < 1e-6);
  assert.equal(trailProgress(.6), 1);
});

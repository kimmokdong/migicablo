// Manual casting — CASTING MODEL v2 (2026-12-11): input models (rapid / tap / channel / sustained), aim types, earned
// slot-bound auto slots (an auto slot = a held button), mana economy (combat v3: regen + reactions only), no
// ultimate, characters start with their element's base spell, castFail rising edge, aim clamp, legacy mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { cooldownFraction, type InputState, type SimEvent } from '../src/sim/api';
import { MANA, SPELLS } from '../src/data/spells';
import { grantPassive } from '../src/sim/mods';
import { fxSpec } from '../src/sim/spells/common';
import { hitEnemy } from '../src/sim/combat';
import { killEnemy } from '../src/sim/deaths';

function mk(seed: string, character = 'emberPilgrim', extra: Array<{ id: string; level: number }> = [], difficulty: 0 | 1 | 2 = 0): Sim {
  return createSim({ seed, characterId: character, difficulty, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
const casts = (ev: SimEvent[], id?: string) => ev.filter(e => e.t === 'cast' && (!id || e.spellId === id)).length;
const mana = (sim: Sim) => sim.ctx.player.mana;
/** Freeze mana regen (and keep it frozen through updatePlayer) so gains can be counted exactly. */
function noRegen(sim: Sim): void { sim.ctx.mods.manaRegen = -MANA.regen; }
/** Keep enemy `id` alive and in place (big HP, fixed position). */
function pin(sim: Sim, id: number, x: number, z: number): number {
  const e = sim.enemies;
  for (let i = 0; i < e.count; i++) if (e.id[i] === id) { e.x[i] = x; e.z[i] = z; e.hp[i] = 1e6; return i; }
  return -1;
}
function spawnAt(sim: Sim, type: string, x: number, z: number): number {
  sim.dev.spawnEnemy(type, x, z);
  return sim.enemies.id[sim.enemies.count - 1];
}

test('characters start with their element base spell; slot views carry the v2 fields; no ultimate', () => {
  const start: Record<string, string> = { emberPilgrim: 'fireball', frostArchivist: 'frostLances', stormWanderer: 'chainLightning' };
  for (const ch of Object.keys(start)) {
    const sim = mk('mc-views', ch);
    assert.equal(sim.player.spells.length, 1, ch);
    const v = sim.player.spells[0];
    assert.equal(v.id, start[ch], ch);
    assert.ok(v.input && v.aim && v.shape && v.castType && v.castType !== 'target', ch);
    assert.ok((v.range ?? 0) > 0, ch);
    assert.equal(v.autoCapable, false, 'slot 0 is never an auto slot');
    assert.ok(sim.player.mana === 100 && sim.player.maxMana === 100 && sim.player.manaRegen === MANA.regen);
  }
  assert.equal(SPELLS.emberBolt, undefined, 'emberBolt removed');
  assert.equal(mk('x', 'emberPilgrim').player.spells[0].input, 'rapid', 'combat v3: fireball is the fire rapid spell');
  assert.equal(mk('x', 'stormWanderer').player.spells[0].input, 'tap', 'combat v3: chainLightning is a tap');
  assert.equal(mk('x', 'stormWanderer').player.spells[0].aim, 'direction');
  // no ultimate: the input is ignored, nothing charges, no event
  const sim = mk('mc-noult', 'frostArchivist');
  sim.ctx.player.ultCharge = 1;
  const ev = run(sim, { ...inp(0), ultimate: true }, 30);
  assert.equal(ev.some(e => e.t === 'ultimate'), false);
  assert.equal(sim.player.ultCharge, 0);
  assert.equal(sim.player.ultActive, 0);
  sim.dev.killAll();
  assert.equal(sim.player.ultCharge, 0);
});

test('rapid: held bit casts and repeats; no bit = no cast; each cast costs its small mana (combat v3)', () => {
  const sim = mk('mc-held', 'frostArchivist');
  noRegen(sim);
  sim.dev.spawnEnemy('geode', sim.player.x, sim.player.z + 8);
  assert.equal(casts(run(sim, inp(0, 0, 8), 120)), 0);
  const n = casts(run(sim, inp(1, sim.player.x, sim.player.z + 8), 120));      // cd 0.40 s → ~5 casts in 2 s
  assert.ok(n >= 4 && n <= 6, `casts ${n}`);
  assert.ok(Math.abs(mana(sim) - (100 - n * sim.player.spells[0].manaCost!)) < 1e-6, `mana ${mana(sim)} after ${n} casts`);
  assert.equal(sim.player.spells[0].manaCost, 3);
});

test('tap: chainLightning spends mana; castFail once per press', () => {
  const sim = mk('mc-mana', 'stormWanderer');
  noRegen(sim);
  sim.dev.spawnEnemy('geode', sim.player.x, sim.player.z + 10);
  const ev = run(sim, inp(1, sim.player.x, sim.player.z + 10), 60 * 6);          // hold slot 0 for 6 s
  const fired = casts(ev, 'chainLightning');
  assert.ok(fired >= 4 && fired <= 6, `chainLightning casts ${fired} (cd 1.2 s)`);
  assert.ok(Math.abs(mana(sim) - (100 - fired * sim.player.spells[0].manaCost!)) < 1e-6, `mana ${mana(sim)}`);
  assert.equal(ev.filter(e => e.t === 'castFail').length, 0, 'holding never spams castFail');
  run(sim, inp(0), 1);
  sim.ctx.player.mana = 1;
  const ev2 = run(sim, inp(1, sim.player.x, sim.player.z + 10), 150);
  const fails = ev2.filter(e => e.t === 'castFail');
  assert.equal(fails.length, 1);
  assert.deepEqual(fails[0], { t: 'castFail', slot: 0, reason: 'mana' });
});

test('channel: drains mana per second while held, needs MANA.channelMin to start, stops at 0 and on release', () => {
  const sim = mk('mc-chan', 'emberPilgrim', [{ id: 'prismRay', level: 1 }]);
  const p = sim.ctx.player;
  const tx = p.x, tz = p.z + 8;
  // starts, slows the player, drains (combat v3: 11/s − regen 6/s ≈ 5/s net)
  run(sim, inp(2, tx, tz), 30);
  assert.ok(sim.fx.some(f => f.kind === 'prismRay' && f.phase === 1), 'beam alive while held');
  assert.ok(p.channelT > 0, 'player slowed while channelling');
  assert.ok((sim.player.spells[1].active ?? 0) > 0 && (sim.player.spells[1].manaPerSec ?? 0) > 0);
  const m0 = mana(sim);
  run(sim, inp(2, tx, tz), 120);
  const spent = m0 - mana(sim);
  assert.ok(spent > 7 && spent < 13, `net drain over 2 s: ${spent}`);
  assert.equal(sim.player.spells[1].cooldown, 0, 'channels have no cooldown');
  // release → beam ends
  run(sim, inp(0, tx, tz), 20);
  assert.equal(sim.fx.some(f => f.kind === 'prismRay'), false, 'beam gone after release');
  assert.equal(p.channelT, 0);
  // below the minimum: no start, one castFail
  p.mana = MANA.channelMin - 3;
  const ev = run(sim, inp(2, tx, tz), 5);
  assert.equal(sim.fx.some(f => f.kind === 'prismRay'), false);
  assert.deepEqual(ev.filter(e => e.t === 'castFail'), [{ t: 'castFail', slot: 1, reason: 'mana' }]);
  // runs dry: stops at 0 while still held
  run(sim, inp(0), 1);
  p.mana = 15;
  let stoppedAt = -1;
  for (let k = 0; k < 240 && stoppedAt < 0; k++) {
    run(sim, inp(2, tx, tz), 1);
    if (k > 2 && !sim.fx.some(f => f.kind === 'prismRay' && f.phase === 1)) stoppedAt = k;
  }
  assert.ok(stoppedAt > 0, 'channel stopped');
  assert.ok(mana(sim) < MANA.channelMin, `stopped at low mana (${mana(sim)})`);
});

test('channelling does not block other slots', () => {
  const sim = mk('mc-chan2', 'emberPilgrim', [{ id: 'umbralField', level: 1 }]);
  const p = sim.player;
  sim.dev.spawnEnemy('geode', p.x, p.z + 9);
  const ev = run(sim, inp(1 | 2, p.x, p.z + 9), 150);
  assert.ok(sim.fx.some(f => f.kind === 'umbralField' && f.phase === 1), 'field held');
  assert.ok(casts(ev, 'fireball') >= 2, `fireball casts while channelling: ${casts(ev, 'fireball')}`);
});

test('sustained: cooldown starts when the effect ends (no re-cast while active)', () => {
  const sim = mk('mc-sus', 'emberPilgrim', [{ id: 'galeBlades', level: 1 }]);
  const ev = run(sim, inp(2), 60);
  assert.equal(casts(ev, 'galeBlades'), 1);
  const v = sim.player.spells[1];
  assert.ok((v.active ?? 0) > 4 && (v.activeMax ?? 0) > 5, `active ${v.active}/${v.activeMax}`);
  assert.ok(v.cooldown > 11.9, `cooldown frozen at full during the effect (${v.cooldown})`);
  assert.ok(sim.fx.some(f => f.kind === 'galeStorm'));
  const ev2 = run(sim, inp(2), 60 * 6);          // effect (6 s) ends ≈ 6.25 s; cooldown 12 s from then
  assert.equal(casts(ev2, 'galeBlades'), 0);
  assert.ok(sim.player.spells[1].cooldown < 12 && sim.player.spells[1].cooldown > 10, `cooldown ticking (${sim.player.spells[1].cooldown})`);
  const ev3 = run(sim, inp(2), 60 * 11);
  assert.equal(casts(ev3, 'galeBlades'), 0, 'still cooling');
  const ev4 = run(sim, inp(2), 60 * 2);
  assert.equal(casts(ev4, 'galeBlades'), 1, 're-cast after effect + cooldown');
});

test('마력 가속은 마나 소모와 재사용 대기를 함께 줄인다', () => {
  const sim = mk('mc-haste');
  const v = sim.player.spells[0];
  const cost = v.manaCost!, cd = v.cooldownMax;
  for (let i = 0; i < 3; i++) assert.ok(grantPassive(sim.ctx, 'arcaneHaste'));
  run(sim, inp(0), 20);
  const before = mana(sim);
  assert.equal(casts(run(sim, inp(1, sim.player.x, sim.player.z + 10), 1)), 1);
  assert.ok(Math.abs(before - mana(sim) - cost * 0.82) < 0.001);
  assert.ok(Math.abs(sim.player.spells[0].cooldownMax - cd * 0.76) < 0.001);
});

test('분열 술식 75%는 4회 시전마다 3발을 더하며 기본탄을 보존한다', () => {
  const sim = mk('mc-split');
  for (let i = 0; i < 3; i++) assert.ok(grantPassive(sim.ctx, 'multicast'));
  const base = SPELLS.fireball.levels[0].dmg;
  for (let k = 0; k < 4; k++) {
    run(sim, inp(0), k === 0 ? 20 : 110);
    run(sim, inp(1, sim.player.x, sim.player.z + 10), 1);
    const balls = sim.ctx.fx.active.filter(f => f.alive && f.beh === 'fireball');
    const damage = balls.map(f => fxSpec(f).amount).sort((a, b) => b - a);
    assert.deepEqual(damage, k ? [base, base * 0.65] : [base]);
  }
});

test('분열 술식과 연쇄 공명을 완성하면 매번 기본 발사 수와 관통 횟수가 두 배가 된다', () => {
  const sim = mk('mc-double', 'frostArchivist');
  sim.dev.grantSpell('frostLances', 5);
  for (const id of ['multicast', 'resonantChain']) {
    for (let i = 0; i < 4; i++) assert.ok(grantPassive(sim.ctx, id));
    assert.equal(grantPassive(sim.ctx, id), false);
  }
  const p = SPELLS.frostLances.levels[4];
  assert.ok(p.pierce > 0);
  for (let i = 0; i < 2; i++) {
    run(sim, inp(0), 110);
    run(sim, inp(1, sim.player.x, sim.player.z + 10), 1);
    const lances = sim.ctx.fx.active.filter(f => f.alive && f.kind === 'frostLance');
    assert.equal(lances.length, 2 * p.count);
    assert.ok(lances.every(f => f.pierce === 2 * p.pierce));
  }
});

test('지속의 인장은 효과를 연장하되 연장 구간에는 대기 시간이 흐른다', () => {
  const sim = mk('mc-seal', 'emberPilgrim', [{ id: 'galeBlades', level: 1 }]);
  for (let i = 0; i < 3; i++) assert.ok(grantPassive(sim.ctx, 'persistence'));
  assert.equal(casts(run(sim, inp(2), 60 * 7), 'galeBlades'), 1);
  const v = sim.player.spells[1];
  assert.ok((v.active ?? 0) > 0 && v.cooldown < v.cooldownMax);
  assert.equal(casts(run(sim, inp(2), 60 * 12), 'galeBlades'), 1);
});

test('확장 술식은 증기 간헐천의 룬을 흩뜨리지 않는다', () => {
  function runes(expanded: boolean) {
    const sim = mk('mc-geyser', 'emberPilgrim', [{ id: 'steamGeyser', level: 1 }]);
    if (expanded) for (let i = 0; i < 3; i++) assert.ok(grantPassive(sim.ctx, 'expansion'));
    run(sim, inp(2, sim.player.x, sim.player.z + 7), 25);
    return sim.fx.filter(f => f.kind === 'geyserRune').map(f => [f.x, f.z]);
  }
  const base = runes(false);
  assert.ok(base.length >= 4);
  assert.deepEqual(runes(true), base);
});

test('확장 술식은 전격 폭우가 넓어질 때 낙뢰 수도 늘린다', () => {
  function bolts(expanded: boolean) {
    const sim = mk('mc-storm', 'emberPilgrim', [{ id: 'stormDeluge', level: 1 }]);
    if (expanded) for (let i = 0; i < 3; i++) assert.ok(grantPassive(sim.ctx, 'expansion'));
    const x = sim.player.x, z = sim.player.z + 5;
    const enemy = spawnAt(sim, 'geode', x, z);
    run(sim, inp(0), 45);
    const events = run(sim, inp(2), 60 * 5, () => pin(sim, enemy, x, z));
    return events.filter(e => e.t === 'chain' && e.kind === 'stormBolt').length;
  }
  const base = bolts(false);
  assert.ok(base > 0 && bolts(true) > base);
});

test('남은 시간 게이지가 지속 시간과 쿨다운의 겹치는 부분을 중복 계산하지 않는다', () => {
  const sim = mk('mc-meter');
  const spell = sim.player.spells[0];
  assert.equal(cooldownFraction({ ...spell, cooldown: 2, cooldownMax: 4 }), .5);
  const s = { ...spell, input: 'sustained' as const, activeMax: 6, cooldownOverlap: 2, cooldownMax: 4 };
  assert.equal(cooldownFraction({ ...s, active: 6, cooldown: 4 }), 1);
  assert.equal(cooldownFraction({ ...s, active: 2, cooldown: 4 }), .5);
  assert.equal(cooldownFraction({ ...s, active: 1, cooldown: 3 }), .375);
  assert.equal(cooldownFraction({ ...s, active: 0, cooldown: 0 }), 0);
});

test('쿨다운 중에는 조준 슬롯을 바꾸지 않고 누른 채 재시전에 성공하면 바꾼다', () => {
  const sim = mk('mc-focus', 'emberPilgrim', [{ id: 'stoneSpires', level: 1 }]);
  run(sim, inp(0), 30); // 새로 획득한 마법의 초기 대기 시간을 넘긴다.
  const press = (bits: number, steps = 1) => run(sim, inp(bits, sim.player.x, sim.player.z + 5), steps)
    .flatMap(e => e.t === 'cast' && e.manualSlot !== undefined ? [e.manualSlot] : []);
  assert.deepEqual(press(2), [1]);
  assert.deepEqual(press(1), [0]);
  assert.ok(sim.player.spells[1].cooldown > 0);
  assert.deepEqual(press(2), []);
  assert.deepEqual(press(2, Math.ceil(sim.player.spells[1].cooldown * 60) + 1), [1]);
  sim.ctx.player.mana = 0;
  assert.deepEqual(press(1), []);
});

test('auto slot = held button: fires with no enemy and spends mana down', () => {
  const sim = mk('mc-auto', 'emberPilgrim', [{ id: 'frostLances', level: 1 }, { id: 'prismRay', level: 1 }, { id: 'stoneSpires', level: 1 }]);
  assert.equal(sim.player.autoSlots, 1, 'difficulty 0: one auto slot');
  assert.equal(sim.player.spells[3].id, 'stoneSpires');
  assert.equal(sim.player.spells[3].auto, true, 'a newly unlocked auto slot starts ON');
  assert.equal(sim.player.spells[2].autoCapable, false);
  let low = Infinity;
  const ev = run(sim, inp(0, sim.player.x, sim.player.z + 6), 60 * 4, () => { low = Math.min(low, mana(sim)); });
  assert.ok(casts(ev, 'stoneSpires') >= 3, `auto casts ${casts(ev, 'stoneSpires')}`);
  assert.equal(casts(ev) - casts(ev, 'stoneSpires'), 0, 'only the auto slot casts');
  assert.ok(ev.every(e => e.t !== 'cast' || e.manualSlot === undefined), '자동 시전은 조준 슬롯을 바꾸지 않는다');
  assert.ok(low < 75, `mana spent down (${low})`);   // third pass: stoneSpires costs 16 (was 28) per 1.3 s
  assert.equal(ev.filter(e => e.t === 'castFail').length, 0, 'auto slots never emit castFail');
  // switched off → stops
  sim.setAutoCast(3, false);
  assert.equal(sim.player.spells[3].auto, false);
  assert.equal(casts(run(sim, inp(0), 120)), 0);
});

test('auto flags stay with the slot positions through swapSlots; setAutoCast only on unlocked positions', () => {
  const sim = mk('mc-swap', 'emberPilgrim', [{ id: 'frostLances', level: 1 }, { id: 'prismRay', level: 1 }, { id: 'stoneSpires', level: 1 }]);
  sim.swapSlots(0, 3);
  assert.equal(sim.player.spells[0].id, 'stoneSpires');
  assert.equal(sim.player.spells[3].id, 'fireball');
  assert.equal(sim.player.spells[0].auto, false);
  assert.equal(sim.player.spells[3].auto, true, 'the flag stayed on position 3');
  sim.setAutoCast(0, true);
  assert.equal(sim.player.spells[0].auto, false, 'position 0 is not an auto slot');
  sim.setAutoCast(3, false);
  sim.swapSlots(2, 3);
  assert.equal(sim.player.spells[3].auto, false);
  assert.equal(sim.player.spells[3].id, 'prismRay');
});

test('auto slot count: difficulty 0 → 1, else 0; + passive autoCast level (2 levels), max 2, from the last slot back', () => {
  const s1 = mk('mc-cnt1', 'emberPilgrim', [], 1);
  assert.equal(s1.player.autoSlots, 0);
  assert.ok(grantPassive(s1.ctx, 'autoCast'));
  run(s1, inp(0), 1);
  assert.equal(s1.player.autoSlots, 1);
  assert.equal(s1.ctx.spells.autoOn[3], true, 'unlocked position 3 starts ON');
  assert.ok(grantPassive(s1.ctx, 'autoCast'));
  run(s1, inp(0), 1);
  assert.equal(s1.player.autoSlots, 2);
  assert.equal(grantPassive(s1.ctx, 'autoCast'), false, 'autoCast has 2 levels');
  const s0 = mk('mc-cnt0');
  assert.ok(grantPassive(s0.ctx, 'autoCast'));
  assert.equal(grantPassive(s0.ctx, 'autoCast'), false);
  run(s0, inp(0), 1);
  assert.equal(s0.player.autoSlots, 2);
  assert.deepEqual(s0.ctx.spells.autoOn, [false, false, true, true]);
  const s2 = mk('mc-cnt2', 'emberPilgrim', [], 2);
  assert.equal(s2.player.autoSlots, 0);
});

test('mana gains (combat v3): no mana on hit or kill; a reaction refunds per enemy it affected, ≤ the per-second cap', () => {
  // hits restore nothing (rapid or tap)
  const sim = mk('mc-gain', 'frostArchivist');
  noRegen(sim);
  const p = sim.ctx.player;
  const id = spawnAt(sim, 'geode', p.x, p.z + 6);
  run(sim, inp(0), 40, () => pin(sim, id, p.x, p.z + 6));
  p.mana = 50;
  const ev = run(sim, inp(1, p.x, p.z + 6), 120, () => pin(sim, id, p.x, p.z + 6));
  const n = casts(ev, 'frostLances');
  assert.ok(n >= 3 && ev.some(e => e.t === 'hit'), `casts ${n}`);
  assert.ok(Math.abs(mana(sim) - (50 - n * 3)) < 1e-6, `mana ${mana(sim)} after ${n} hitting casts: only the cost`);
  assert.equal(sim.stats.manaIn!.hit, 0);
  // one reaction on a crowd: wet + lightning → conductive surge to every wet enemy nearby (affected = 1 + jumps)
  const r = mk('mc-react', 'frostArchivist');
  noRegen(r);
  const rp = r.ctx.player;
  for (let k = 0; k < 4; k++) r.dev.spawnEnemy('geode', rp.x - 3 + k * 2, rp.z + 6);
  run(r, inp(0), 40);
  r.ctx.player.mana = 20;
  const e = r.ctx.enemies;
  for (let i = 0; i < e.count; i++) { e.wetT[i] = 3; e.hp[i] = 1e6; }
  hitEnemy(r.ctx, 0, { amount: 1, elements: ['lightning'], spellId: 'test', slot: -1, noCrit: true });
  assert.equal(r.stats.reactionCounts.conductiveSurge, 1);
  assert.ok(Math.abs(mana(r) - (20 + Math.min(MANA.reactionCapPerSec, MANA.reactionPerEnemy * e.count))) < 1e-6, `one surge on ${e.count} enemies → ${mana(r)}`);
  // many reactions in one second: capped at MANA.reactionCapPerSec
  for (let i = 0; i < e.count; i++) { e.wetT[i] = 3; for (const ic of statusIcds(r)) ic[i] = 0; }
  for (let i = 0; i < e.count; i++) hitEnemy(r.ctx, i, { amount: 1, elements: ['lightning'], spellId: 'test', slot: -1, noCrit: true });
  assert.ok(Math.abs(mana(r) - (20 + MANA.reactionCapPerSec)) < 1e-6, `cap per second → ${mana(r)}`);
  // a reaction without a player spell (world / enemy) restores nothing; kills restore nothing
  r.ctx.player.mana = 20;
  const alive = r.enemies.count;
  for (let i = 0; i < alive; i++) killEnemy(r.ctx, i, null, { noDrop: true });
  assert.equal(mana(r), 20);
  assert.equal(r.stats.manaIn!.kill, 0);
});

/** The per-reaction ICD columns (so the same enemies can react again inside one test step). */
function statusIcds(sim: Sim): Float32Array[] { return (sim.ctx.enemies as unknown as { rIcd: Float32Array[] }).rIcd; }

test('chainLightning runs along the aim line to the first enemy; nothing on the line → still fires, hits nothing', () => {
  const sim = mk('mc-line', 'stormWanderer');
  const p = sim.ctx.player;
  const px = p.x, pz = p.z;
  const onLine = spawnAt(sim, 'geode', px, pz + 10);
  const offLine = spawnAt(sim, 'geode', px + 9, pz + 2);    // nearer to the player, far off the line
  const hold = () => { pin(sim, onLine, px, pz + 10); pin(sim, offLine, px + 9, pz + 2); p.x = px; p.z = pz; };
  run(sim, inp(0), 40, hold);
  const ev = run(sim, inp(1, px, pz + 14), 1, hold);
  const ev2 = ev.concat(run(sim, inp(0), 1, hold));
  assert.equal(casts(ev2), 1);
  const hitIds = new Set(ev2.filter(e => e.t === 'hit').map(e => (e as { enemy: number }).enemy));
  assert.ok(hitIds.has(onLine), 'the enemy on the aim line is struck');
  assert.ok(!hitIds.has(offLine), 'the nearer enemy off the line is not');
  // aim at empty ground: casts (cooldown spent), a bolt event to max range, no hits
  run(sim, inp(0), 80, hold);                                // tap cooldown 1.2 s
  const miss = run(sim, inp(1, px - 12, pz - 2), 1, hold);
  assert.equal(casts(miss), 1);
  assert.equal(miss.filter(e => e.t === 'hit').length, 0);
  assert.ok(miss.some(e => e.t === 'chain' && e.kind === 'chainLightning'), 'bolt shown');
  assert.ok(sim.player.spells[0].cooldown > 0, 'cooldown spent');
});

test('aim point is clamped to the spell range; ground telegraph appears there', () => {
  const sim = mk('mc-clamp', 'emberPilgrim', [{ id: 'stoneSpires', level: 1 }]);
  let tel;
  for (let k = 0; k < 30 && !tel; k++) { run(sim, inp(2, 0, 40), 1); tel = sim.fx.find(f => f.kind === 'spireTelegraph'); }
  assert.ok(tel, 'telegraph spawned');
  const r = sim.player.spells[1].range!;
  assert.ok(Math.abs(Math.hypot(tel.x - sim.player.x, tel.z - sim.player.z) - r) < 0.2);
});

test('legacy callers (no cast field): every slot held at the nearest enemy, no mana spent; idle without enemies', () => {
  const sim = mk('mc-legacy', 'emberPilgrim', [{ id: 'frostLances', level: 1 }]);
  const idle = run(sim, { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false }, 60);
  assert.equal(casts(idle), 0, 'nothing cast with no enemy in range');
  sim.dev.spawnEnemy('geode', sim.player.x, sim.player.z + 8);
  const ev = run(sim, { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false }, 120);
  assert.ok(casts(ev, 'frostLances') >= 3);
  assert.ok(casts(ev, 'fireball') >= 1);
  assert.equal(mana(sim), 100, 'legacy casting is free');
});

test('point spell at void: snaps to walkable ground within 2 m, else castFail invalid without mana', () => {
  const seed = 'mc-void';
  const world = makeArenaWorld(seed);
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world, dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'stoneSpires', level: 1 }] } });
  const p = sim.ctx.player, n = world.cells, half = (n * world.cell) / 2;
  const tx = p.x, tz = p.z + 8;
  const setVoid = (r: number) => {
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const x = (cx + 0.5) * world.cell - half, z = (cz + 0.5) * world.cell - half;
      if (Math.hypot(x - tx, z - tz) <= r) world.walk[cz * n + cx] = 0;
    }
  };
  setVoid(3.5);
  const mana0 = p.mana;
  const ev = run(sim, inp(2, tx, tz), 60);
  const fails = ev.filter(e => e.t === 'castFail');
  assert.equal(casts(ev, 'stoneSpires'), 0);
  assert.equal(fails.length, 1);
  assert.deepEqual(fails[0], { t: 'castFail', slot: 1, reason: 'invalid' });
  assert.ok(p.mana >= mana0 - 1e-6, 'no mana spent');
  // only a small hole: the cast lands on the nearest walkable ground (≤ 2 m away)
  const sim2 = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'stoneSpires', level: 1 }] } });
  const w2 = sim2.config.world;
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const x = (cx + 0.5) * w2.cell - half, z = (cz + 0.5) * w2.cell - half;
    if (Math.hypot(x - tx, z - tz) <= 1.2) w2.walk[cz * n + cx] = 0;
  }
  let tel;
  for (let k = 0; k < 40 && !tel; k++) { run(sim2, inp(2, tx, tz), 1); tel = sim2.fx.find(f => f.kind === 'spireTelegraph'); }
  assert.ok(tel, 'cast happened');
  const d = Math.hypot(tel.x - tx, tel.z - tz);
  assert.ok(d > 1 && d <= 2.01, `snapped ${d}`);
});

test('bulwark bash: telegraphed cone wind-up (~0.45 s); stepping out of it avoids the hit', () => {
  for (const dodge of [false, true]) {
    const sim = mk('mc-bash');
    const p = sim.ctx.player;
    sim.dev.spawnEnemy('bulwark', p.x, p.z + 2.2);
    let tele = -1, hit = -1;
    for (let k = 0; k < 240 && hit < 0; k++) {
      sim.ctx.dev.invincible = false;
      run(sim, inp(0, p.x, p.z + 2), 1);
      if (tele < 0 && sim.fx.some(f => f.kind === 'telegraphCone' && f.hostile)) tele = sim.time;
      if (dodge && tele >= 0 && sim.time - tele > 0.15) { p.x = p.x + 0; p.z = p.z - 6; }
      if (p.hp < p.maxHp) hit = sim.time;
      if (dodge && tele >= 0 && sim.time - tele > 0.8) break;
    }
    assert.ok(tele >= 0, 'telegraph shown');
    if (!dodge) assert.ok(hit - tele >= 0.4, `hit ${hit} after telegraph ${tele}`);
    else assert.equal(hit, -1, 'dodged');
  }
});

test('autoCast is offered within the first 4 level-up offers when not owned', () => {
  for (const seed of ['ac-1', 'ac-2', 'ac-3', 'ac-4', 'ac-5']) {
    const sim = mk(seed, 'emberPilgrim', [], 1);
    let seenAt = -1;
    for (let k = 1; k <= 4 && seenAt < 0; k++) {
      sim.dev.forceOffer('levelUp');
      sim.step(inp(0));
      const o = sim.pendingOffer;
      assert.ok(o && o.reason === 'levelUp', `${seed}: level-up offer ${k}`);
      if (o.cards.some(c => c.id === 'autoCast')) seenAt = k;
      sim.skipOffer();
    }
    assert.ok(seenAt >= 1 && seenAt <= 4, `${seed}: autoCast shown at level-up ${seenAt}`);
  }
});

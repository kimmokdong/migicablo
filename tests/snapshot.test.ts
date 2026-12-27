import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, simHash, type Sim } from '../src/sim/sim';
import { saveCtx } from '../src/sim/snapshot';
import type { InputState, RunConfig } from '../src/sim/api';
import { generateWorld } from '../src/world/index';
import { makeArenaWorld } from '../src/world/testWorld';
import { SPELLS } from '../src/data/spells';
import { createBot, createCardBot, botInput, resolveOffer } from '../tools/sim/bots';

// 이어하기: 저장본을 새 전투에 덮어쓴 뒤 같은 입력을 주면 원래 전투와 한 틱도 다르지 않아야 한다.
const input = (): InputState => ({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false });
const config = (seed: string, extra: Partial<RunConfig> = {}): RunConfig => ({ seed, world: generateWorld(seed, { startElement: 'fire' }), characterId: 'emberPilgrim', difficulty: 0, ...extra });

type Log = { inp: InputState; card?: string; hash: string }[];
function play(sim: Sim, seconds: number, seed: string): Log {
  const bot = createBot(sim, 'objective', seed), cards = createCardBot('balanced', seed), inp = input(), log: Log = [];
  for (let i = 0; i < seconds * 60; i++) {
    const card = sim.pendingOffer?.cards[0].key;
    if (card) sim.chooseOffer(card);
    if (sim.pendingOffer) resolveOffer(cards, sim, false);
    botInput(bot, sim, inp);
    sim.step(inp); sim.drainEvents();
    log.push({ inp: { ...inp }, card, hash: simHash(sim) });
  }
  return log;
}
/** 원래 전투의 입력을 그대로 따라 한다. 전역 버퍼를 함께 쓰지 않도록 두 전투를 번갈아 돌리지 않는다. */
function follow(sim: Sim, log: Log): void {
  log.forEach(({ inp, card, hash }, i) => {
    if (card) sim.chooseOffer(card);
    sim.step(inp); sim.drainEvents();
    assert.equal(simHash(sim), hash, `${(i / 60).toFixed(1)}초 뒤 달라짐`);
  });
}
function reopen(sim: Sim, cfg: RunConfig): Sim {
  const text = sim.snapshot();
  assert.ok(text.length < 400_000, `저장본이 너무 큼: ${text.length}`);
  // 새로고침한 것처럼 세계도 시드로 다시 만든다.
  const next = createSim({ ...cfg, world: cfg.world.seed.startsWith('arena') ? cfg.world : generateWorld(cfg.seed, { startElement: 'fire' }) });
  next.restore(text);
  assert.equal(next.snapshot(), text, '복원 직후의 상태가 저장본과 다름');
  return next;
}

test('각인 개편 전의 흡인석 3단계와 선택 대기 중인 3단계 카드를 각각 변환한다', () => {
  const seed = 'arena-passive-upgrade';
  const cfg = { seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 2 as const };
  const sim = createSim(cfg);
  const previous = () => saveCtx(sim.ctx, { timeOffset:0, starters:[], visited:[] });
  sim.dev.grantPassive!('lodestone');
  sim.dev.grantPassive!('lodestone');
  sim.ctx.offers.passives[0].level = 3;
  sim.ctx.progress.sealsRequired = 3;
  const next = createSim(cfg);
  next.restore(previous());
  assert.equal(next.sealsRequired, 3);
  assert.equal(next.player.passives[0].level, 2);
  assert.ok(next.ctx.mods.rules.has('levelVacuum'));
  assert.equal(next.dev.grantPassive!('lodestone'), false);
  reopen(next,cfg);

  sim.ctx.offers.passives[0].level = 2;
  sim.dev.forceOffer('levelUp');
  const cards = sim.pendingOffer!.cards;
  cards[0] = {key:'passiveLevel:lodestone',kind:'passiveLevel',id:'lodestone',fromLevel:2,toLevel:3,rarity:1,elements:[],lines:[]};
  next.restore(previous());
  const updated = next.pendingOffer!.cards;
  assert.deepEqual(updated.slice(1).map(c=>c.key), cards.slice(1).map(c=>c.key));
  assert.equal(updated.length, cards.length);
  assert.ok(!updated.some(c=>c.id==='lodestone'));
  next.chooseOffer(updated[0].key);
  assert.equal(next.pendingOffer, null);
});

test('탐험 중인 전투를 저장했다 열면 똑같이 이어진다', () => {
  const cfg = config('ember-7'), sim = createSim(cfg);
  play(sim, 100, 'ember-7');
  const next = reopen(sim, cfg);
  assert.equal(next.stats.exploredPct, sim.stats.exploredPct);
  follow(next, play(sim, 25, 'ember-7'));
  assert.deepEqual(next.stats, sim.stats);
  assert.deepEqual(next.ctx.rng, sim.ctx.rng);
});

for (const type of ['shatteredGuardian', 'elementalEngine', 'rampantSun', 'dimensionalCollapse', 'echoCore']) test(`보스전 도중에도 이어진다: ${type}`, () => {
  const cfg = config('LAMP-100', { dev: { invincible: true } }), sim = createSim(cfg);
  sim.dev.setTime(900); sim.dev.setLevel(20); sim.dev.setSlot!(1, 'chainLightning', 3);
  sim.dev.triggerBoss(undefined, undefined, type);
  play(sim, 9, 'LAMP-100');
  assert.ok(sim.bossActive);
  const next = reopen(sim, cfg);
  assert.ok(next.bossActive);
  follow(next, play(sim, 8, 'LAMP-100'));
});

test('시작 마법과 카드를 고르는 중에 꺼도 같은 후보가 다시 나온다', () => {
  const cfg = config('qa-1', { chooseStarter: true }), sim = createSim(cfg);
  let next = reopen(sim, cfg);
  assert.deepEqual(next.starterChoices, sim.starterChoices);
  assert.ok(next.chooseStarter(sim.starterChoices[0]));
  play(next, 5, 'qa-1');
  for (const reason of ['levelUp', 'chest', 'seal'] as const) {
    next.dev.forceOffer(reason);
    const again = reopen(next, cfg);
    assert.deepEqual(again.pendingOffer, next.pendingOffer);
    again.chooseOffer(again.pendingOffer!.cards[0].key);
    assert.equal(again.pendingOffer, null);
    next = again;
    play(next, 1, 'qa-1');
  }
});

test('모든 마법은 시전 도중에 저장해도 오류 없이 이어진다', () => {
  const world = makeArenaWorld('arena-save');
  for (const id of Object.keys(SPELLS)) {
    const cfg: RunConfig = { seed: 'arena-save', world, characterId: 'emberPilgrim', difficulty: 0, dev: { invincible: true, noSpawn: true } }, sim = createSim(cfg);
    sim.dev.setSlot!(0, id, SPELLS[id].maxLevel); sim.dev.setInfiniteMana!(true);
    for (let i = 0; i < 12; i++) sim.dev.spawnEnemy('crystalling', sim.player.x + 5 + (i % 4), sim.player.z - 2 + Math.floor(i / 4) * 2);
    const inp = { ...input(), cast: 1, targetX: sim.player.x + 6, targetZ: sim.player.z };
    for (let i = 0; i < 100; i++) { sim.step(inp); sim.drainEvents(); }
    const next = reopen(sim, cfg);
    next.dev.setInfiniteMana!(true);
    for (let i = 0; i < 60; i++) { next.step(inp); next.drainEvents(); }
    assert.ok(Number.isFinite(next.player.hp) && next.player.alive, id);
  }
});

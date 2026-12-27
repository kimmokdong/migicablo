// Interactable objects (2026-12-11, docs/FX_CONTRACT.md §9.4): a seal starts only on a deliberate interact within
// sealStartRadius (no auto-start by walking onto it); pause / resume keep progress and emit explicit events; poiViews()
// mirrors the internal POI state at every step and never changes the sim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, simHash, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, PoiView, SimEvent } from '../src/sim/api';
import { DIRECTOR, OBJECTIVES } from '../src/data/director';
import { enemyColumns, updateDirector } from '../src/sim/director';
import { killEnemy } from '../src/sim/deaths';
import { ENEMY_INDEX } from '../src/data/enemies';
import { MutationFlag } from '../src/data/defs';
import { EnemyState } from '../src/sim/api';
import { ELEMENT_IDS } from '../src/data/elements';
import { PS_CHANNEL, PS_DONE, PS_IDLE, PS_PAUSED } from '../src/sim/pois';
import { grantPassive, grantRelic } from '../src/sim/mods';
import { updatePickups } from '../src/sim/pickups';
import { hitEnemy } from '../src/sim/combat';
import { chainReset, chainStrike } from '../src/sim/spells/common';
import { rebuildGrid } from '../src/sim/spatial';
import { botInput, createBot } from '../tools/sim/bots';

function mk(seed: string): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true } });
}

test('난이도별 적 체력은 3~8분에 올라가며 이전에 나온 적의 체력은 그대로다', () => {
  const seed = 'difficulty-curve';
  const sims = ([0, 1, 2] as const).map(difficulty =>
    createSim({ seed, difficulty, characterId: 'emberPilgrim', world: makeArenaWorld(seed), dev: { noSpawn: true } }));
  assert.deepEqual(sims.map(s => s.sealsRequired), [3, 3, 4]);
  assert.deepEqual(DIRECTOR.difficulties.map(d => d.bossInterval), [1.3, 0.92, 0.85]);
  for (const [minute, trial, collapse] of [[0, 1.5, 2], [3, 1.5, 2], [5.5, 1.6, 2.275], [8, 1.7, 2.55], [15, 1.7, 2.55]]) {
    const hp = sims.map(sim => {
      sim.dev.setTime(minute * 60);
      const e = sim.ctx.enemies, first = e.maxHp[0];
      sim.dev.spawnEnemy('sentinel', 1, 1);
      if (minute > 0) assert.equal(e.maxHp[0], first);
      return e.maxHp[e.count - 1];
    });
    assert.ok(Math.abs(hp[1] / hp[0] - trial) < 1e-5);
    assert.ok(Math.abs(hp[2] / hp[0] - collapse) < 1e-5);
  }
});

test('필드 무리는 5분까지 같은 목표 수를 쓰고 10분에 난이도별 목표 수에서 충원을 멈춘다', () => {
  const seed = 'difficulty-packs';
  for (const difficulty of [0, 1, 2] as const) {
    for (const [minute, target] of [[5, 27], [10, [32, 36, 39][difficulty]]]) {
      for (const count of [target - 1, target]) {
        const sim = createSim({ seed, difficulty, characterId: 'emberPilgrim', world: makeArenaWorld(seed) });
        const { ctx } = sim, d = ctx.director;
        ctx.time = minute * 60;
        d.nextWave = d.nextElite = Infinity;
        d.wardenIndex = DIRECTOR.wardenAt.length;
        d.surgeIndex = DIRECTOR.surges.length;
        for (let i = 0; i < count; i++) sim.dev.spawnEnemy('sentinel', 1, 1);
        updateDirector(ctx);
        assert.equal(ctx.enemies.count > count, count < target, `난이도 ${difficulty} · ${minute}분 · ${count}마리`);
      }
    }
  }
});

test('공세는 30초 전에 한 번 예고하고 정기 웨이브를 대체한다. 보스전에는 공세와 붕괴가 없다', () => {
  for (const bossActive of [false, true]) {
    const sim = createSim({ seed: 'surge', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('surge') });
    const ctx = sim.ctx, d = ctx.director;
    ctx.progress.bossActive = bossActive;
    d.nextPack = d.nextElite = d.nextWave = Infinity;
    d.wardenIndex = DIRECTOR.wardenAt.length;
    for (const wave of DIRECTOR.surges) {
      ctx.time = wave.at - 30;
      updateDirector(ctx);
      updateDirector(ctx);
      assert.equal(sim.drainEvents().filter(e => e.t === 'announce' && e.key === 'announce.surge').length, bossActive ? 0 : 1);
      const before = ctx.enemies.count;
      ctx.time = wave.at;
      if (!bossActive) d.nextWave = ctx.time;
      updateDirector(ctx);
      updateDirector(ctx);
      assert.equal(ctx.enemies.count - before, bossActive ? 0 : wave.size);
      d.nextWave = Infinity;
    }
    ctx.time = DIRECTOR.collapseAt;
    updateDirector(ctx);
    assert.equal(ctx.progress.collapse, !bossActive);
    assert.equal(d.wraithWave, bossActive ? 0 : 1);
  }
});
const input = (interact = false, mx = 0, mz = 0): InputState => ({ moveX: mx, moveZ: mz, dash: false, ultimate: false, interact });
function step(sim: Sim, inp: InputState, n: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < n; k++) {
    sim.step(inp);
    while (sim.pendingOffer) {
      if (sim.pendingOffer.canSkip) sim.skipOffer();
      else sim.chooseOffer(sim.pendingOffer.cards[0].key);
    }
    ev.push(...sim.drainEvents());
    each?.();
  }
  return ev;
}
/** Puts the player `d` m from the seal's centre, on the side facing the start plaza (open ground). */
function place(sim: Sim, k: number, d: number): void {
  const s = sim.ctx.world.pois[k], p = sim.ctx.player, st = sim.ctx.world.pois.find(q => q.kind === 'start')!;
  const ox = st.x - s.x, oz = st.z - s.z, len = Math.hypot(ox, oz) || 1;
  p.x = s.x + (ox / len) * d; p.z = s.z + (oz / len) * d;
}
const distTo = (sim: Sim, k: number) => Math.hypot(sim.ctx.world.pois[k].x - sim.ctx.player.x, sim.ctx.world.pois[k].z - sim.ctx.player.z);
const sealIdx = (sim: Sim) => sim.ctx.world.pois.findIndex(p => p.kind === 'seal');

test('새 정예와 감시자의 체력만 봉인 4개까지 추가 성장한다. 경험치·피해·일반 적은 기존 보정을 유지한다', () => {
  const sim = mk('warden-growth'), { ctx } = sim, e = ctx.enemies;
  sim.dev.setTime(600);
  const eliteHp = [1, 1.125, 1.25, 1.375, 1.5, 1.5];
  const wardenHp = [1, 1.25, 1.5, 1.75, 2, 2];
  for (let n = 0; n <= 5; n++) {
    ctx.progress.instability = ctx.progress.sealsActivated = n;
    const i = e.count;
    sim.dev.spawnEnemy('warden', 1, 1, { elite: 2 });
    sim.dev.spawnEnemy('sentinel', 1, 1, { elite: 1 });
    sim.dev.spawnEnemy('sentinel', 1, 1);
    assert.ok(Math.abs(e.maxHp[i] - 1044 * (1 + 0.25 * n) * wardenHp[n]) < 0.001);
    assert.ok(e.maxHp[i] > e.maxHp[i + 1]);
    assert.ok(Math.abs(e.maxHp[i + 1] / e.maxHp[i + 2] - 2.6 * eliteHp[n]) < 1e-5);
    assert.ok(Math.abs(e.maxHp[i + 2] / e.maxHp[2] - (1 + 0.1 * n)) < 1e-5);
    for (const j of [0, 1, 2]) {
      assert.equal(e.hp[i + j], e.maxHp[i + j]);
      assert.equal(e.xp[i + j], e.xp[j]);
      assert.ok(Math.abs(e.dmgMul[i + j] / e.dmgMul[j] - (1 + 0.1 * n)) < 1e-5);
    }
  }
  ctx.progress.sealsActivated = 1;
  ctx.progress.instability = 2; // 저주받은 제단의 불안정 +1은 추가 봉인으로 세지 않는다.
  sim.dev.spawnEnemy('warden', 1, 1, { elite: 2 });
  assert.equal(e.maxHp[e.count - 1], 1044 * 1.35 * 1.25);
  sim.dev.spawnEnemy('sentinel', 1, 1, { elite: 1, mutation: MutationFlag.shielded });
  const last = e.count - 1;
  assert.ok(Math.abs(e.maxHp[last] / e.maxHp[1] - 1.2 * 1.125) < 1e-5);
  assert.ok(Math.abs(e.shield[last] / e.maxHp[last] - 0.3) < 1e-5);
  assert.equal(e.maxHp[0], 1044);
});

test('선택 봉인은 필드 불안정만 높이고 재앙의 결계를 벗긴다. 제단의 대가는 남는다', () => {
  function measure(seals: number, curse = 0) {
    const sim = mk('optional-seals'), { ctx } = sim;
    ctx.world.calamity.wards = ['a', 'b'];
    ctx.progress.instability = curse;
    const indices = ctx.world.pois.flatMap((p, k) => p.kind === 'seal' ? [k] : []);
    for (const k of indices.slice(0, seals)) {
      place(sim, k, 2);
      ctx.pois.progress[k] = OBJECTIVES.sealSeconds - ctx.dt / 2;
      step(sim, input(true), 1);
    }
    assert.equal(ctx.progress.instability, seals + curse);
    assert.equal(ctx.progress.coreOpen, true);
    assert.equal(ctx.progress.wardsRemoved, seals - 3);
    assert.equal(new Set(ctx.offers.laws).size, seals);
    sim.dev.triggerBoss();
    const e = enemyColumns(ctx.enemies), i = ctx.boss.hint;
    return { hp: e.maxHp[i], contact: e.dmgMul[i], pattern: ctx.boss.dmgMul };
  }
  const three = measure(3), four = measure(4), five = measure(5);
  assert.deepEqual([three.hp, four.hp, five.hp], [37908, 36504, 35100]);
  for (const result of [four, five]) {
    assert.equal(result.contact, three.contact);
    assert.equal(result.pattern, three.pattern);
  }
  const cursed = measure(5, 1);
  assert.ok(cursed.hp > five.hp && cursed.contact > five.contact && cursed.pattern > five.pattern);
});
test('모험 봇은 붕괴에서만 네 번째 봉인을 필수 목표로 삼는다', () => {
  const seed = 'fourth-seal-route';
  for (const difficulty of [0, 1, 2] as const) {
    const sim = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty });
    sim.dev.setTime(900);
    sim.ctx.progress.sealsActivated = 3;
    sim.ctx.progress.coreOpen = sim.sealsRequired === 3;
    const bot = createBot(sim, 'objective', seed);
    const k = sealIdx(sim);
    // 남은 봉인 바로 앞에 서고, 주변의 다른 보상은 이미 사용한 것으로 둔다.
    sim.ctx.world.pois.forEach((p, i) => { if (i !== k) bot.poiDone.set(p.id, true); });
    place(sim, k, 2);
    assert.equal(botInput(bot, sim).interact, difficulty === 2);
  }
});

test('붕괴는 세 번째 봉인에서 결계를 공개하고 네 번째에 선택한 결계를 벗기며 기관을 연다', () => {
  const seed = 'collapse-ward-choice';
  const sim = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 2, dev: { noSpawn: true, invincible: true } });
  const { ctx } = sim;
  ctx.world.calamity.wards = ['hasteSigil', 'regenCore'];
  const keys = ctx.world.pois.flatMap((p, k) => p.kind === 'seal' ? [k] : []);
  function activate(k: number) {
    place(sim, k, 2);
    ctx.pois.progress[k] = OBJECTIVES.sealSeconds - ctx.dt / 2;
    step(sim, input(true), 1);
  }
  assert.equal(sim.sealsRequired, 4);
  keys.slice(0, 3).forEach(activate);
  assert.equal(sim.coreOpen, false);
  const first = { key: 'hasteSigil', seal: ctx.world.pois[keys[3]].id };
  assert.deepEqual(sim.bossWards, [first, { key: 'regenCore', seal: ctx.world.pois[keys[4]].id }]);
  activate(keys[4]);
  assert.equal(sim.coreOpen, true);
  assert.deepEqual(sim.bossWards, [first]);
  activate(keys[3]);
  assert.deepEqual(sim.bossWards, []);
  assert.equal(ctx.progress.wardsRemoved, 2);
});

test('네 번째 봉인은 직접 고른 장치의 능력만 제거한다', () => {
  const sim=mk('target-ward'),ctx=sim.ctx;
  ctx.world.calamity.wards=['hasteSigil','regenCore'];
  const keys=ctx.world.pois.flatMap((p,k)=>p.kind==='seal'?[k]:[]);
  for(const k of [keys[0],keys[1],keys[2],keys[4]]){
    place(sim,k,2); ctx.pois.progress[k]=OBJECTIVES.sealSeconds-ctx.dt/2;
    step(sim,input(true),1);
  }
  assert.deepEqual(sim.bossWards,[{key:'hasteSigil',seal:ctx.world.pois[keys[3]].id}]);
  sim.dev.triggerBoss();
  assert.deepEqual([...ctx.boss.wardKeys],['hasteSigil']);
});

const sealEvents = (ev: SimEvent[], id: number) => ev.filter(e => (e.t === 'seal' || e.t === 'poi') && e.poi === id)
  .map(e => e.t === 'seal' ? `seal.${e.stage}` : `poi.${(e as { state: string }).state}`).filter(s => s !== 'seal.progress');

/** The view of POI k must equal the internal runtime state. */
function checkView(sim: Sim, k: number): PoiView {
  const v = sim.poiViews!()[k], s = sim.ctx.pois, st = s.state[k];
  assert.equal(v.id, sim.ctx.world.pois[k].id);
  const want = st === PS_DONE ? 'done' : st === PS_CHANNEL ? 'channel' : st === PS_PAUSED ? 'paused' : 'idle';
  assert.equal(v.state, want);
  const prog = st === PS_DONE ? 1 : Math.min(1, s.progress[k] / OBJECTIVES.sealSeconds);
  assert.ok(Math.abs(v.progress - prog) < 1e-9, `progress ${v.progress} vs ${prog}`);
  assert.ok(Math.abs(v.secondsLeft - (st === PS_DONE ? 0 : OBJECTIVES.sealSeconds - s.progress[k])) < 1e-6);
  assert.equal(v.secondsTotal, OBJECTIVES.sealSeconds);
  assert.equal(v.ringRadius, OBJECTIVES.sealRadius);
  assert.equal(v.interactRadius, OBJECTIVES.sealStartRadius);
  assert.equal(v.autoRadius, 0);
  assert.equal(v.usable, st === PS_IDLE);
  const f = s.fx[k];
  assert.ok(f && f.alive, 'sealField fx alive');
  assert.ok(Math.abs(f.power - v.progress) < 1e-6, `fx power ${f.power} = progress ${v.progress}`);
  assert.equal(f.phase, st === PS_DONE ? 3 : st === PS_CHANNEL ? 1 : st === PS_PAUSED ? 2 : 0);
  return v;
}

test('seal: walking through it never starts it; interact outside the start radius does nothing', () => {
  const sim = mk('poi-a'); const k = sealIdx(sim); const id = sim.ctx.world.pois[k].id;
  step(sim, input(), 5);
  // walk from 12 m straight through the device and out the other side, no interact
  place(sim, k, 12);
  const s = sim.ctx.world.pois[k], p = sim.ctx.player;
  let minD = Infinity;
  const ev: SimEvent[] = [];
  for (let n = 0; n < 60 * 6; n++) {
    const dx = s.x - p.x, dz = s.z - p.z, l = Math.hypot(dx, dz) || 1;
    ev.push(...step(sim, n < 60 * 3 ? input(false, dx / l, dz / l) : input(), 1));
    minD = Math.min(minD, distTo(sim, k));
  }
  place(sim, k, 0.5); ev.push(...step(sim, input(), 60)); minD = Math.min(minD, distTo(sim, k));
  assert.ok(minD <= OBJECTIVES.interactRadius, `reached ${minD.toFixed(2)} m (old touch start was ${OBJECTIVES.interactRadius} m)`);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE);
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(checkView(sim, k).state, 'idle');
  // interact at 5 m (inside the 9 m ring, outside the 4 m start radius): nothing
  place(sim, k, OBJECTIVES.sealStartRadius + 1);
  const ev2 = step(sim, input(true), 30);
  assert.ok(distTo(sim, k) > OBJECTIVES.sealStartRadius);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE);
  assert.deepEqual(sealEvents(ev2, id), []);
  assert.equal(sim.ctx.pois.progress[k], 0);
});

test('seal: interact inside the start radius starts it; pause / resume keep progress; view matches to done', () => {
  const sim = mk('poi-b'); const k = sealIdx(sim); const id = sim.ctx.world.pois[k].id;
  step(sim, input(), 5);
  place(sim, k, 3);
  assert.equal(checkView(sim, k).usable, true);
  let ev = step(sim, input(true), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.channel', 'seal.start']);
  assert.equal(sim.ctx.pois.state[k], PS_CHANNEL);
  // pressing interact again while channelling changes nothing
  ev = step(sim, input(true), 60 * 8, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), []);
  const v = checkView(sim, k);
  assert.ok(Math.abs(v.progress - (8 + 1 / 60) / OBJECTIVES.sealSeconds) < 1e-3, `${v.progress}`);
  assert.equal(v.reason, 'poi.sealActive');
  // leave the ring: paused, progress frozen
  place(sim, k, OBJECTIVES.sealRadius + 3);
  ev = step(sim, input(), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.paused', 'seal.pause']);
  const frozen = sim.ctx.pois.progress[k];
  ev = step(sim, input(), 60 * 5, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(sim.ctx.pois.progress[k], frozen, 'paused progress is kept, not reset');
  assert.equal(checkView(sim, k).state, 'paused');
  // come back (no interact needed to resume): resumes from the same progress
  place(sim, k, 5);
  ev = step(sim, input(), 1, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.channel', 'seal.resume']);
  const pr = ev.find(e => e.t === 'seal' && e.stage === 'resume') as { count: number };
  assert.equal(pr.count, Math.round((frozen / OBJECTIVES.sealSeconds) * 100));
  ev = step(sim, input(), 60 * 20, () => checkView(sim, k));
  assert.deepEqual(sealEvents(ev, id), ['poi.done', 'seal.done']);
  const done = checkView(sim, k);
  assert.equal(done.state, 'done'); assert.equal(done.progress, 1); assert.equal(done.usable, false); assert.equal(done.reason, 'poi.sealDone');
  assert.equal(sim.sealsActivated, 1);
  assert.equal(sim.worldLaws.length, 1);
  assert.equal(sim.player.relics.length, 0);
  // the done state is held: walking away / interacting again keeps phase 3, no more events
  place(sim, k, 20); ev = step(sim, input(true), 60, () => checkView(sim, k));
  place(sim, k, 2); ev.push(...step(sim, input(true), 60, () => checkView(sim, k)));
  assert.deepEqual(sealEvents(ev, id), []);
  assert.equal(sim.ctx.pois.fx[k]!.phase, 3);
});

test('poiViews: one view per POI with each kind\'s real interact / auto radius and state', () => {
  const sim = mk('poi-c');
  step(sim, input(), 2);
  const views = sim.poiViews!();
  const pois = sim.ctx.world.pois, O = OBJECTIVES, foot = sim.ctx.pois.foot;
  assert.equal(views.length, pois.length);
  assert.equal(sim.poiViews!(), views, 'same array reused');
  const first = views[0];
  sim.poiViews!(); assert.equal(sim.poiViews!()[0], first, 'same objects reused');
  for (let k = 0; k < pois.length; k++) {
    const v = views[k], kind = pois[k].kind;
    assert.equal(v.kind, kind); assert.equal(v.x, pois[k].x); assert.equal(v.z, pois[k].z);
    if (kind === 'seal') continue;
    if (kind === 'start') { assert.equal(v.interactRadius, 0); assert.equal(v.usable, false); continue; }
    assert.equal(v.interactRadius, Math.max(kind === 'core' ? O.coreRadius : 0, foot[k] + O.interactRadius), kind);
    assert.equal(v.autoRadius, 0, kind);
    if (kind === 'core') {
      assert.equal(v.state, 'locked'); assert.equal(v.usable, false); assert.equal(v.reason, 'poi.coreLocked');
    } else {
      assert.equal(v.state, 'idle');
      if (kind === 'crucible') {
        // nothing to evolve / fuse with the starting spell → not usable
        assert.equal(v.usable, false); assert.equal(v.reason, 'poi.crucibleEmpty');
      } else if (kind === 'spring') {
        assert.equal(v.usable, false); assert.equal(v.reason, 'poi.springFull');
      } else assert.equal(v.usable, true, kind);
    }
    if (kind === 'altar') assert.ok(v.element);
  }
  // 보관함은 지나가도 남고 상호작용으로 열린다.
  const c = pois.findIndex(p => p.kind === 'chest');
  sim.ctx.player.x = pois[c].x; sim.ctx.player.z = pois[c].z;
  step(sim, input(), 2);
  assert.equal(sim.poiViews()[c].state, 'idle');
  const ev = step(sim, input(true), 1);
  assert.ok(ev.some(e => e.t === 'poi' && e.poi === pois[c].id && e.state === 'used'));
  assert.equal(sim.poiViews!()[c].state, 'used'); assert.equal(sim.poiViews!()[c].usable, false); assert.equal(sim.poiViews!()[c].reason, 'poi.used');
  // the core opens with the required seals
  sim.ctx.progress.sealsActivated = sim.ctx.progress.sealsRequired - 1;
  const k = sealIdx(sim);
  place(sim, k, 2); step(sim, input(true), 1); step(sim, input(), 60 * 26);
  const core = pois.findIndex(p => p.kind === 'core');
  assert.equal(sim.ctx.progress.coreOpen, true);
  const cv = sim.poiViews!()[core];
  assert.equal(cv.state, 'open'); assert.equal(cv.usable, true); assert.equal(cv.reason, '');
  place(sim, core, 1);
  step(sim, input(), 2);
  assert.equal(sim.bossActive, false);
  step(sim, input(true), 1);
  assert.equal(sim.bossActive, true);
});

test('마력 샘은 생명력·마나가 모두 가득 차면 보존하고, 둘 중 하나라도 부족하면 각각 최대치의 35%까지 회복한다', () => {
  for (const [hp, mana] of [[20, 10], [90, 100], [100, 10]]) {
    const sim = mk('spring'), p = sim.ctx.player;
    const k = sim.ctx.world.pois.findIndex(o => o.kind === 'spring');
    place(sim, k, 0);
    step(sim, input(true), 1);
    assert.equal(sim.poiViews()[k].reason, 'poi.springFull');
    p.hp = hp; p.mana = mana;
    sim.step({ ...input(), cast: 0 });
    assert.equal(sim.poiViews()[k].usable, true);
    const beforeHp = p.hp, beforeMana = p.mana, regen = p.manaRegen * sim.ctx.dt;
    sim.step({ ...input(true), cast: 0 });
    assert.ok(Math.abs(p.hp - Math.min(p.maxHp, beforeHp + DIRECTOR.difficulties[0].regen * sim.ctx.dt + p.maxHp * 0.35)) < 1e-6);
    assert.ok(Math.abs(p.mana - Math.min(p.maxMana, beforeMana + regen + p.maxMana * 0.35)) < 1e-6);
    assert.equal(sim.poiViews()[k].state, 'used');
    p.hp = p.mana = 1;
    sim.step({ ...input(true), cast: 0 });
    assert.ok(p.hp < 2 && p.mana < 2);
  }
});

test('석판과 공명 수정은 지나쳐도 남으며 상호작용 한 번으로 한 곳만 소모된다', () => {
  const sim = mk('manual-pois'), { ctx } = sim;
  const a = ctx.world.pois.findIndex(o => o.kind === 'tablet');
  const b = ctx.world.pois.findIndex(o => o.kind === 'resCrystal');
  const tab = ctx.world.pois[a];
  Object.assign(ctx.world.pois[b], { x: tab.x + 0.4, z: tab.z });
  place(sim, a, 0);
  step(sim, input(), 2);
  assert.equal(sim.poiViews()[a].state, 'idle');
  assert.equal(sim.poiViews()[b].state, 'idle');
  step(sim, input(true), 1);
  assert.equal(sim.poiViews()[a].state, 'used');
  assert.equal(ctx.progress.resonanceBoostT, 0);
  step(sim, input(true), 1);
  assert.equal(ctx.progress.resonanceBoostT, OBJECTIVES.resonanceSeconds);
  assert.equal(sim.poiViews()[b].state, 'used');
});

test('석판·수정은 초반 보상을 보장하고 한 레벨 비용에 비례한 결정을 한 번만 지급한다', () => {
  for (const kind of ['tablet', 'resCrystal'] as const) {
    for (const level of [1, 10, 20, 35]) {
      const sim = mk(kind + level), { ctx } = sim, p = ctx.player;
      const k = ctx.world.pois.findIndex(o => o.kind === kind);
      sim.dev.setLevel(level);
      place(sim, k, 2);
      const expected = kind === 'tablet' ? Math.max(12, Math.round(p.xpNext * .4)) : Math.max(22, Math.round(p.xpNext * .3));
      assert.equal(sim.poiViews()[k].xpReward, expected);
      const cost = p.xpNext;
      p.xp = cost - 1;
      const ev = step(sim, input(true), 1);
      assert.ok(ev.some(e => e.t === 'announce' && e.params?.xp === expected));
      assert.equal(sim.poiViews()[k].xpReward, undefined);
      assert.equal(ctx.pickups.count, 4);
      assert.ok(ctx.pickups.attract.slice(0,4).every(x => x > 0));
      step(sim, input(true), 60);
      assert.equal(p.level, level + 1);
      assert.equal(p.xp, expected - 1);
      assert.equal(ctx.pickups.count, 0);
    }
  }
});

test('탐험 보상은 난이도·연구·각인·유물 배율을 한 번 적용하고 결정 한도가 차도 사라지지 않는다', () => {
  for (const difficulty of [0, 1, 2] as const) {
    const seed = 'tablet-bonus' + difficulty;
    const sim = createSim({ seed, difficulty, world: makeArenaWorld(seed), characterId: 'emberPilgrim',
      research: { experience: 3 }, dev: { noSpawn: true } });
    const { ctx } = sim, k = ctx.world.pois.findIndex(o => o.kind === 'tablet');
    sim.dev.setLevel(20);
    place(sim, k, 1);
    grantPassive(ctx, 'lodestone');
    grantRelic(ctx, 'pilgrimLantern');
    const expected = 1120 * [1, 1.3, 1.55][difficulty] * (1 + .15 + .12 + .12);
    assert.ok(Math.abs(sim.poiViews()[k].xpReward! - expected) < 1e-8);
    ctx.pickups.capacity = 2;
    sim.step(input(true));
    for (let i = 0; i < 60; i++) updatePickups(ctx);
    assert.ok(Math.abs(ctx.player.xp - expected) < 1e-8);
  }
});

test('공명 수정 강화 중 번개가 한 번 더 옮겨 가고 빛의 처치 굴절광 피해가 두 배가 된다', () => {
  function measure(resonance: 'lightning' | 'light', boost: number) {
    const seed = 'res-' + resonance;
    const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0,
      world: makeArenaWorld(seed, { environment: { resonance, weather: 'clear' } }), dev: { noSpawn: true } });
    const { ctx } = sim, e = ctx.enemies, p = ctx.player;
    const spellId = resonance === 'lightning' ? 'chainLightning' : 'prismRay';
    sim.dev.setSlot(0, spellId, 1);
    ctx.progress.resonanceBoostT = boost;
    for (let i = 0; i < 3; i++) {
      sim.dev.spawnEnemy('shardling', p.x, p.z + 3 + i * 2, { ward: 0, innate: 0 });
      e.state[i] = EnemyState.Alive;
      e.hp[i] = e.maxHp[i] = 100;
    }
    rebuildGrid(ctx);
    if (resonance === 'lightning') {
      chainReset();
      return chainStrike(ctx, 0, { spellId, elements: ['lightning'], amount: 1, slot: 0, noCrit: true },
        { kind: spellId, elements: ['lightning'], jumps: 1, jumpR: 5, falloff: .9, fork: 0, fromX: p.x, fromY: 1, fromZ: p.z });
    }
    hitEnemy(ctx, 0, { spellId, elements: ['light'], amount: 2000, slot: 0, noCrit: true });
    return 100 - e.hp[1];
  }
  assert.equal(measure('lightning', 0), 2);
  assert.equal(measure('lightning', 20), 3);
  const base = measure('light', 0);
  assert.ok(base > 0 && Math.abs(measure('light', 20) - 2 * base) < .001);
});

test('보스전에도 공명 수정 강화가 만료된다', () => {
  const sim = mk('crystal-boss');
  place(sim, sim.ctx.world.pois.findIndex(o => o.kind === 'resCrystal'), 1);
  step(sim, input(true), 1);
  assert.equal(sim.ctx.progress.resonanceBoostT, OBJECTIVES.resonanceSeconds);
  sim.dev.triggerBoss(sim.player.x + 9, sim.player.z);
  step(sim, input(), 60 * OBJECTIVES.resonanceSeconds + 1);
  assert.ok(sim.bossActive);
  assert.equal(sim.ctx.progress.resonanceBoostT, 0);
});

function guarded(kind: 'guardedChest' | 'altar' | 'crucible' | 'cursedAltar') {
  const seed = 'guard-' + kind, world = makeArenaWorld(seed);
  const start = world.pois.find(o => o.kind === 'start')!;
  const target = world.pois.find(o => o.kind === kind)!;
  world.pois = [start, target];  // id와 배열 인덱스가 다른 경우도 검증한다.
  world.ecology.dominant = ['construct', 'rift'];
  world.ecology.minor = ['guardian'];
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world, dev: { invincible: true } });
  sim.ctx.offers.pool = [...ELEMENT_IDS];
  if (kind === 'crucible') sim.dev.grantSpell('fireball', 5);
  place(sim, 1, 0);
  return sim;
}

for (const [kind, ranks] of [
  ['guardedChest', [1, 0, 0]], ['altar', [0, 0, 0]], ['cursedAltar', [2]], ['crucible', [1, 1]],
] as const) {
  test(`${kind} 수호자를 전부 처치하고 다시 상호작용해야 열린다`, () => {
    const sim = guarded(kind), ctx = sim.ctx, e = ctx.enemies;
    const press = (interact = true) => sim.step({ ...input(interact), cast: 0 });
    assert.equal(sim.poiViews()[1].reason, 'poi.guarded');
    press();
    assert.equal(sim.pendingOffer, null);
    assert.equal(e.count, ranks.length);
    assert.deepEqual(Array.from(e.elite.slice(0, e.count)), ranks);
    if (kind === 'cursedAltar') {
      assert.equal(e.type[0], ENEMY_INDEX.warden);
      assert.ok(e.mutation[0] & MutationFlag.corrosiveHull);
    }
    sim.dev.spawnEnemy('shardling', ctx.player.x, ctx.player.z);
    killEnemy(ctx, e.count - 1, null, { noDrop: true });
    for (let i = 0; i < ranks.length; i++) {
      assert.equal(e.guardPoi[i], 2);
      press();
      assert.equal(sim.poiViews()[1].guardsLeft, ranks.length - i);
      assert.equal(sim.pendingOffer, null);
      killEnemy(ctx, i, null, { noDrop: true });
    }
    press(false);
    assert.equal(sim.pendingOffer, null);
    assert.equal(sim.poiViews()[1].usable, true);
    press();
    assert.equal(sim.pendingOffer?.reason, kind === 'guardedChest' ? 'chest' : kind);
    sim.skipOffer();
    assert.equal(sim.poiViews()[1].state, kind === 'crucible' ? 'idle' : 'used');
  });
}

test('적 상한에 막힌 수호자는 남은 자리만 재시도하고, 멀어져도 소속과 처치 수를 유지한다', () => {
  const sim = guarded('guardedChest'), { ctx } = sim, e = ctx.enemies;
  const press = () => sim.step({ ...input(true), cast: 0 });
  for (let j = 0; j < DIRECTOR.cap - 2; j++) sim.dev.spawnEnemy('shardling', 0, 0);
  press();
  assert.equal(ctx.pois.guardSpawned[1], 1);
  killEnemy(ctx, e.count - 1, null, { noDrop: true });
  assert.equal(sim.poiViews()[1].guardsLeft, 2);
  killEnemy(ctx, 0, null, { noDrop: true });
  press();
  assert.equal(ctx.pois.guardSpawned[1], 3);
  assert.equal(sim.pendingOffer, null);
  place(sim, 0, 0);
  for (let j = 0; j < 60; j++) sim.step({ ...input(), cast: 0 });
  const assigned = () => Array.from({ length: e.count }, (_, i) => i).filter(i => e.guardPoi[i] === 2 && e.state[i] !== EnemyState.Dying);
  assert.equal(assigned().length, 2);
  place(sim, 1, 0);
  press();
  assert.equal(assigned().length, 2);
  for (const i of assigned()) killEnemy(ctx, i, null, { noDrop: true });
  press();
  assert.equal(sim.pendingOffer?.reason, 'chest');
});

test('poiViews never changes the sim: same hash and RNG with and without calling it every step', () => {
  const play = (query: boolean): string => {
    const sim = createSim({ seed: 'poi-det', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('poi-det') });
    const k = sealIdx(sim);
    for (let n = 0; n < 60 * 40; n++) {
      if (n === 60 * 2) place(sim, k, 3);
      if (n === 60 * 20) place(sim, k, 14);
      if (n === 60 * 25) place(sim, k, 4);
      if (query) sim.poiViews!();
      sim.step(input(n === 60 * 2 + 1, n > 60 * 30 ? Math.sin(n / 50) : 0, n > 60 * 30 ? Math.cos(n / 70) : 0));
      while (sim.pendingOffer) { if (query) sim.poiViews!(); sim.chooseOffer(sim.pendingOffer.cards[0].key); }
      sim.drainEvents();
    }
    const r = sim.ctx.rng;
    return `${simHash(sim)}|${r.poi.next()}|${r.combat.next()}|${r.offers.next()}|${r.spawn.next()}|${sim.ctx.pois.progress[k]}|${sim.ctx.pois.state[k]}`;
  };
  const a = play(true);
  assert.equal(a, play(false));
  assert.ok(!a.endsWith('|0'), 'the seal was actually started in this run');
});

test('crucible: an empty press does not consume it (rate-limited notice); after mastering a valid pair it gives the offer', () => {
  const sim = mk('poi-cru');
  sim.ctx.offers.pool = [...ELEMENT_IDS];   // the run's pool may lack ice: allow every recipe here
  step(sim, input(), 2);
  const pois = sim.ctx.world.pois, k = pois.findIndex(p => p.kind === 'crucible'), id = pois[k].id;
  sim.ctx.player.x = pois[k].x; sim.ctx.player.z = pois[k].z;
  // hold interact for 5 s with nothing to evolve / fuse
  const ev = step(sim, input(true), 60 * 5);
  assert.equal(sim.ctx.pois.state[k], PS_IDLE, 'not consumed');
  assert.ok(!ev.some(e => e.t === 'poi' && e.poi === id), 'no poi event');
  assert.equal(sim.pendingOffer, null);
  const notices = ev.filter(e => e.t === 'announce' && e.key === 'announce.crucibleEmpty').length;
  assert.equal(notices, Math.ceil(5 / OBJECTIVES.crucibleEmptyNoticeEvery), `rate-limited notices (${notices})`);
  let v = sim.poiViews!()[k];
  assert.equal(v.state, 'idle'); assert.equal(v.usable, false); assert.equal(v.reason, 'poi.crucibleEmpty');
  // master a valid fusion pair: the same crucible becomes usable and opens the evolve / fuse offer
  sim.dev.grantSpell('fireball', 5); sim.dev.grantSpell('frostLances', 5);
  v = sim.poiViews!()[k];
  assert.equal(v.usable, true); assert.equal(v.reason, '');
  sim.step(input(true));
  sim.ctx.player.hp = 40;
  sim.chooseOffer('invalid');
  sim.skipOffer();
  assert.equal(sim.ctx.player.hp, 40);
  assert.equal(sim.poiViews!()[k].usable, true);
  assert.ok(!sim.drainEvents().some(e => e.t === 'poi' && e.poi === id && e.state === 'used'));
  sim.step(input(true));
  const offer = (sim as Sim).pendingOffer;
  assert.equal(offer?.reason, 'crucible');
  const level = sim.player.level;
  sim.chooseOffer(offer!.cards.find(c => c.kind === 'fuse')!.key);
  assert.equal(sim.player.level, level);
  assert.equal(sim.drainEvents().filter(e => e.t === 'poi' && e.poi === id && e.state === 'used').length, 1);
  assert.equal(sim.poiViews!()[k].state, 'used');
});

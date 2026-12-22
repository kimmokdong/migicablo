import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buyResearch, RESEARCH, researchIds, researchLevels, type Research } from '../src/data/research';
import { awardRun } from '../src/ui/progression';
import { installOrnament, workshopState } from '../src/data/ornaments';
import { investedShards, nearestSite, plazaHeight, siteIds, walkable, RESTORE_PATH, RESTORATION, siteLevel, restorationHint } from '../src/data/sanctuary';
import { saveStore } from '../src/ui/saveStore';
import { createSim } from '../src/sim/sim';
import { grantPassive, grantRelic, recomputeMods } from '../src/sim/mods';
import { addXp } from '../src/sim/player';
import { PickupKind, SIM_DT } from '../src/sim/api';
import { spawnPickup, updatePickups, vacuumXp } from '../src/sim/pickups';
import { makeArenaWorld } from '../src/world/testWorld';
import { xpNext } from '../src/data/balance';
import { trial } from '../tools/sim/spellTrial';

test('순례 기본 재생은 초당 0.2, 시련·붕괴는 0이며 생명의 샘 각인은 별도로 더한다', () => {
  for (const difficulty of [0, 1, 2] as const) {
    const seed = 'regen-' + difficulty;
    const sim = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty, dev: { noSpawn: true } });
    const base = difficulty === 0 ? 0.2 : 0;
    for (const extra of [0, 0.15, 0.32, 0.55]) {
      if (extra) grantPassive(sim.ctx, 'vitality');
      sim.ctx.player.hp = 50;
      for (let t = 0; t < 1 / SIM_DT; t++) sim.step({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false });
      assert.ok(Math.abs(sim.player.hp - 50 - base - extra) < 1e-6, `difficulty ${difficulty}, bonus ${extra}`);
    }
  }
});

test('기억 연구는 보유량과 상한을 지키며 실패하면 파편을 소모하지 않는다', () => {
  const meta = { shards: 0, research: {} as Research };
  assert.equal(buyResearch(meta, 'health'), false);
  assert.deepEqual(meta.research, {});
  for (const id of researchIds) {
    for (const cost of RESEARCH[id].costs) {
      meta.shards = cost;
      assert.ok(buyResearch(meta, id));
      assert.equal(meta.shards, 0);
    }
    meta.shards = 500;
    assert.equal(buyResearch(meta, id), false);
    assert.equal(meta.shards, 500);
  }
  assert.equal(researchLevels({ starter: 100 }).starter, 1);
  assert.equal(researchLevels({ damage: -1 }).damage, 0);
});

test('이전 저장의 시련과 누적 파편은 유지하고 새 기록은 순례로 시작한다', () => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let value = JSON.stringify({ version: 1, meta: { shards: 67, runs: 9, unlockedDifficulties: [0, 1, 2] } });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => value, setItem: (_: string, v: string) => { value = v; }, removeItem: () => {},
  } });
  try {
    saveStore.load();
    assert.deepEqual(saveStore.meta.unlockedDifficulties, [0, 1, 2]);
    assert.equal(saveStore.meta.runs, 9);
    saveStore.updateMeta(m => { assert.ok(buyResearch(m, 'starter')); });
    saveStore.load();
    assert.equal(saveStore.meta.shards, 2);
    assert.equal(saveStore.meta.research.starter, 1);
    value = JSON.stringify({ version: 2, meta: { shards: 2, research: { catalyst: 1, starter: 1 } } });
    saveStore.load();
    assert.equal(saveStore.meta.shards, 57);
    assert.ok(!('catalyst' in saveStore.meta.research));
    assert.equal(saveStore.meta.research.starter, 1);
    assert.equal(JSON.parse(value).version, 7);
    assert.deepEqual(saveStore.meta.workshop, { owned: ['dawn'], equipped: 'dawn' });
    saveStore.load();
    assert.equal(saveStore.meta.shards, 57);
      value = JSON.stringify({ version: 3, meta: { shards: 68, research: { starter: 1 }, runs: 17 } });
      saveStore.load();
      assert.equal(saveStore.meta.runs, 17);
      assert.equal(saveStore.meta.research.starter, 1);
      assert.deepEqual(saveStore.meta.workshop, { owned: ['dawn'], equipped: 'dawn' });
      saveStore.updateMeta(m => { assert.ok(installOrnament(m, 'moon')); });
      saveStore.load();
      assert.equal(saveStore.meta.shards, 33);
      assert.deepEqual(saveStore.meta.workshop, { owned: ['dawn', 'moon'], equipped: 'moon' });
    value = JSON.stringify({version:4,meta:{shards:33,research:{mana:1},workshop:{owned:['dawn','moon'],equipped:'moon'}}});
    saveStore.load();
    assert.equal(saveStore.meta.memoryGoal,undefined);
    saveStore.updateMeta(m=>{m.memoryGoal='fire+gravity';});
    saveStore.load();
    assert.equal(saveStore.meta.memoryGoal,'fire+gravity');
    assert.equal(saveStore.meta.shards,33);
    assert.equal(saveStore.meta.research.mana,1);
    assert.equal(saveStore.meta.workshop.equipped,'moon');
    saveStore.updateMeta(m=>{m.memoryGoal='constructor';});
    saveStore.load();
    assert.equal(saveStore.meta.memoryGoal,undefined);
    saveStore.reset();
    assert.deepEqual(saveStore.meta.unlockedDifficulties, [0]);
    assert.equal(saveStore.meta.shards, 0);
  } finally {
    if (old) Object.defineProperty(globalThis, 'localStorage', old);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});

test('성역은 연구에 투자한 비용을 사용하며 시작점에서 모든 시설에 도달할 수 있다', () => {
  assert.equal(investedShards({}), 0);
  assert.equal(investedShards({ health: 2, mana: 1 }), 50);
  assert.equal(nearestSite(0, 4.35), 'crystal');
  assert.equal(nearestSite(8.2, 4.35), 'portal');
  assert.equal(plazaHeight(0, -15), 0);
  assert.equal(plazaHeight(0, -22), 2.6);
  assert.equal(walkable(0, 0), false);
  assert.equal(walkable(0, 17), false);
  assert.equal(walkable(-14, -14), false);
  const queue = [[0, 4.5]], visited = new Set<string>(), sites = new Set<string>();
  for (const [x, z] of queue) {
    const key = x + ',' + z;
    if (visited.has(key) || !walkable(x, z)) continue;
    visited.add(key);
    const site = nearestSite(x, z);
    if (site) sites.add(site);
    queue.push([x - .5, z], [x + .5, z], [x, z - .5], [x, z + .5]);
  }
  assert.deepEqual(sites, new Set(siteIds));
});

test('공방 장식은 첫 제작 때만 파편을 쓰고 연구 진행도와 독립적으로 교체된다', () => {
  const meta = { shards: 19, workshop: workshopState(), research: { health: 1 } };
  assert.equal(installOrnament(meta, 'sun'), false);
  assert.equal(meta.shards, 19);
  assert.equal(meta.workshop.equipped, 'dawn');
  meta.shards = 20;
  assert.ok(installOrnament(meta, 'sun'));
  assert.ok(installOrnament(meta, 'dawn'));
  assert.ok(installOrnament(meta, 'sun'));
  assert.deepEqual(meta.workshop, { owned: ['dawn','sun'], equipped: 'sun' });
  assert.equal(meta.shards, 0);
  assert.equal(investedShards(meta.research), 10);
  assert.equal(workshopState({ owned: ['dawn'], equipped: 'moon' }).equipped, 'dawn');
});

test('전투 파편과 정산 보너스를 합치고 난이도만 한 번씩 해금한다', () => {
  const meta = { ...saveStore.meta, unlockedDifficulties: [0], unlockedCharacters: ['emberPilgrim'], shards: 0 };
  const run = { difficulty: 0, victory: false, collected: 7, kills: 301, seconds: 479, seals: 3, hasIce: true };
  const result = awardRun(meta, run);
  assert.deepEqual(result.unlocked, []);
  assert.equal(result.shards, 24);
  assert.equal(meta.shards, 24);
  assert.match(result.summary, /봉인 15/);
  run.victory = true;
  assert.deepEqual(awardRun(meta, run).unlocked, ['diff.1']);
  assert.deepEqual(awardRun(meta, run).unlocked, []);
  run.difficulty = 1; run.seals = 5;
  assert.deepEqual(awardRun(meta, run).unlocked, ['diff.2']);
  assert.deepEqual(meta.unlockedCharacters, ['emberPilgrim']);
  assert.deepEqual(meta.unlockedDifficulties, [0, 1, 2]);
});

test('시작 후보를 유지하고 연구를 출발 시점에 고정해 재계산해도 중복 적용하지 않는다', () => {
  const seed = 'memory-run';
  const cfg = { seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 0 as const, chooseStarter: true };
  const empty = createSim(cfg);
  const research: Research = Object.fromEntries(researchIds.map(id => [id, 10]));
  const s = createSim({ ...cfg, research });
  research.starter = 0; research.health = 0;
  assert.equal(new Set(s.starterChoices).size, 4);
  assert.deepEqual(s.starterChoices.slice(0, 3), empty.starterChoices);
  const id = s.starterChoices[3];
  assert.ok(s.chooseStarter(id));
  assert.equal(s.player.spells[0].level, 2);
  assert.equal(s.player.level, 1);
  assert.equal(empty.player.maxHp, 100);
  for (let i = 0; i < 2; i++) {
    recomputeMods(s.ctx);
    assert.equal(s.player.maxHp, 130);
    assert.equal(s.player.maxMana, 120);
    assert.equal(s.player.manaRegen, 6.9);
    assert.equal(s.ctx.mods.xpGain, 0.15);
    assert.equal(s.ctx.mods.damage, 0.15);
    assert.equal(s.ctx.mods.cooldown, 0.08);
    assert.deepEqual([s.player.rerolls, s.player.banishes], [4, 4]);
  }
});

test('운명의 프리즘은 처음 획득할 때만 다시 뽑기 3회를 준다', () => {
  const seed = 'fate-prism';
  const { ctx } = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 0 });
  const before = ctx.player.rerolls;
  assert.ok(grantRelic(ctx, 'fatePrism'));
  assert.equal(grantRelic(ctx, 'fatePrism'), false);
  recomputeMods(ctx);
  assert.equal(ctx.player.rerolls, before + 3);
});

test('난이도 경험치 배율은 봉인 수와 무관하며 수집과 상태창에 같은 값이 쓰인다', () => {
  const expected = [1, 1.3, 1.55];
  for (const difficulty of [0,1,2] as const) {
    const seed = 'xp-rate-' + difficulty;
    const sim = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty });
    const { ctx } = sim;
    const rate = expected[difficulty];
    for (let seals = 0; seals <= 5; seals++) {
      ctx.progress.sealsActivated = seals;
      ctx.player.xp = 0;
      addXp(ctx, 5);
      assert.equal(ctx.player.xp, 5 * rate);
      assert.equal(sim.playerStats().find(r => r.key === 'difficultyXp')?.value, rate);
    }
  }
});

test('봉인으로 흡수한 결정에도 난이도 배율과 연구·각인·유물 보너스는 한 번만 곱한다', () => {
  const seed = 'xp-seal-vacuum';
  const { ctx } = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 1, research: { experience: 3 } });
  assert.ok(grantPassive(ctx,'lodestone'));
  assert.ok(grantRelic(ctx,'pilgrimLantern'));
  const p = ctx.player;
  spawnPickup(ctx, PickupKind.Xp, p.x + 8, p.z, 2);
  spawnPickup(ctx, PickupKind.XpBig, p.x - 8, p.z, 3);
  ctx.progress.sealsActivated = 1;
  vacuumXp(ctx);
  for(let i = 0; i < 180; i++) updatePickups(ctx);
  assert.equal(ctx.pickups.count, 0);
  assert.ok(Math.abs(p.xp - 5 * 1.30 * (1 + 0.15 + 0.06 + 0.12)) < 1e-8);
});

test('첫 융합 구간의 경험치 부담을 줄이고 후반 비용은 유지한다', () => {
  assert.equal(Array.from({ length: 10 }, (_, i) => xpNext(i + 1)).reduce((a,b) => a+b), 2411);
  for (let i = 15; i <= 45; i++) assert.equal(xpNext(i), Math.round(15 + 12 * (i - 1) ** 1.85));
});

test('보스 중첩·정예 즉사와 무한 전염이 재발하지 않는다', () => {
  const boss = trial('boss', 1, [{ id: 'thunderDiscs', level: 1 }]);
  assert.ok(boss.hp > 0 && !boss.cleared);
  const colony = trial('boss', 15, [{ id: 'fungalColony', level: 1 }]);
  assert.ok(colony.hp > 0 && colony.hp < colony.pool && !colony.cleared);
  const elite = trial('elite', 1, [{ id: 'plagueThralls', level: 1 }]);
  assert.ok(elite.cleared && elite.seconds > 1);
  const horde = trial('horde', 1, [{ id: 'blackFlame', level: 1 }]);
  assert.ok(horde.kills > 150 && horde.kills < 1000, String(horde.kills));
});

test('성역 다섯 시설은 연구 누적액에 따라 순차적으로 복원되며 기존 완공 기준을 보존한다', () => {
  const full = Object.fromEntries(researchIds.map(id => [id, RESEARCH[id].costs.length]));
  const total = investedShards(full);
  assert.equal(RESTORATION.length,16);
  for (const site of siteIds) {
    const path = RESTORE_PATH[site];
    assert.equal(siteLevel(site,0),1);
    path.forEach(([cost],i) => {
      if (i) assert.equal(siteLevel(site,cost-1),i);
      assert.equal(siteLevel(site,cost),i+1);
    });
    assert.equal(siteLevel(site,total),path.length);
  }
  assert.equal(siteLevel('crystal',10),2);
  assert.equal(siteLevel('library',50),3);
  assert.equal(siteLevel('workshop',120),3);
  assert.equal(siteLevel('tower',240),4);
  assert.match(restorationHint(49), /대서고 3단계/);
  assert.equal(restorationHint(total),'성역 복원 완료');
});

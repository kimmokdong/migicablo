import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENEMY_INDEX as E, ENEMY_TYPES } from '../src/data/enemies';
import { OBJECTIVES } from '../src/data/director';
import { generateWorld } from '../src/world/index';
import { SEAL_ARENAS, type SealArena } from '../src/world/types';
import { createSim } from '../src/sim/sim';
import { EF } from '../src/sim/enemyStore';
import { PS_DONE, PS_PAUSED, updatePois } from '../src/sim/pois';
import { sealEnemy } from '../src/sim/sealEnemies';

const world = generateWorld('seed-0');

// 이동·처치를 생략하고 봉인 진행과 생성만 실행한다. 이미 소환된 지원형은 계속 살아 있다.
function defend(kind: SealArena, time: number, difficulty: 0 | 1 | 2, pause = false) {
  const { ctx } = createSim({ world, seed: world.seed, characterId: 'emberPilgrim', difficulty });
  const p = world.pois.find(q => q.arena?.kind === kind)!;
  ctx.player.x = p.x; ctx.player.z = p.z + 2;
  const input = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  for (let tick = 0; tick < 1600 && ctx.pois.state[p.id] !== PS_DONE; tick++) {
    ctx.tick++;
    ctx.time = time + tick * ctx.dt;
    input.interact = tick === 0;
    if (pause && tick === 360) {
      const count = ctx.enemies.count;
      ctx.player.z = p.z + 11;
      for (let j = 0; j < 180; j++) updatePois(ctx, input);
      assert.equal(ctx.pois.state[p.id], PS_PAUSED);
      assert.equal(ctx.enemies.count, count);
      ctx.player.z = p.z + 2;
    }
    updatePois(ctx, input);
  }
  assert.equal(ctx.pois.state[p.id], PS_DONE);
  const e = ctx.enemies, escorts: number[] = [], normal: number[] = [], bosses: number[] = [];
  for (let i = 0; i < e.count; i++) {
    if (!(e.flags[i] & EF.Seal)) continue;
    (e.elite[i] === 2 ? bosses : e.elite[i] === 1 ? escorts : normal).push(e.type[i]);
  }
  assert.deepEqual(bosses, [E.warden]);
  assert.equal(escorts.length, OBJECTIVES.sealElites);
  assert.equal(normal.length, OBJECTIVES.sealSeconds / OBJECTIVES.sealTrickleEvery * OBJECTIVES.sealTrickleCount);
  assert.ok([...escorts, ...normal].every(i => !ENEMY_TYPES[i].noSpawn));
  return { escorts, normal };
}

test('순례 초반부터 다섯 봉인의 호위와 일반 증원이 서로 다르다', () => {
  const escorts = new Set<string>(), packs = new Set<string>();
  for (const kind of SEAL_ARENAS) {
    const group = defend(kind, 30, 0);
    escorts.add(group.escorts.join());
    packs.add([...group.normal].sort().join());
    const ids = group.normal;
    if (kind === 'plaza') assert.ok(ids.includes(E.shardling) && ids.includes(E.wisp) && ids.includes(E.hexwisp));
    if (kind === 'rift') assert.ok(ids.includes(E.dartling) && ids.includes(E.geode));
    if (kind === 'flood') assert.ok(ids.includes(E.splitter) && ids.includes(E.bloomwisp));
    if (kind === 'prism') assert.ok(ids.includes(E.geode) && ids.includes(E.hexwisp) && ids.includes(E.bloomwisp));
    if (kind === 'pass') assert.ok(ids.includes(E.bulwark) && ids.includes(E.dartling));
    // 홀수 차수의 선두 외에는 난이도별 일반 해금 시점을 지킨다.
    ids.forEach((id, i) => { if (i % 6 !== 0) assert.equal(ENEMY_TYPES[id].unlockTime, 0); });
  }
  assert.equal(escorts.size, 5);
  assert.equal(packs.size, 5);
});

test('후반에도 절벽·협곡은 지상형만, 침수 유적은 지원형 외에 지상형만 생성한다', () => {
  for (const kind of SEAL_ARENAS) {
    const { escorts, normal } = defend(kind, 900, 2);
    const defs = [...escorts, ...normal].map(i => ENEMY_TYPES[i]);
    assert.ok(defs.filter(d => d.role === 'support').length <= 1);
    if (kind === 'rift' || kind === 'pass') assert.ok(defs.every(d => !d.floating));
    if (kind === 'rift') assert.ok(defs.filter(d => d.mass <= 1).length >= 28);
    if (kind === 'pass') assert.equal(normal.filter(id => id === E.bulwark).length, 2);
    if (kind === 'flood') assert.ok(defs.every(d => !d.floating || d.role === 'support'));
  }
});

test('시드와 진행도가 같으면 중단 후에도 같은 차수부터 이어서 나온다', () => {
  assert.deepEqual(defend('pass', 600, 1, true), defend('pass', 600, 1));
});

test('월드 생태계를 반영하고 해당 지형에 맞는 적이 없으면 추적형으로 채운다', () => {
  const { ctx } = createSim({ world: { ...world, ecology: { ...world.ecology, dominant: ['wisp'], minor: [] } },
    seed: world.seed, characterId: 'emberPilgrim', difficulty: 1 });
  ctx.time = 600;
  for (const wave of [1, 2, 3, 4, 6, 7, 8, 9, 10]) {
    assert.equal(ENEMY_TYPES[sealEnemy(ctx, 'plaza', wave, 2)].family, 'wisp');
    assert.equal(sealEnemy(ctx, 'rift', wave, 2), E.shardling);
  }
});

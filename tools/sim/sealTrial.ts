// 같은 무장으로 봉인 안쪽을 돌며 가까운 적을 조준한다. 피격량을 끝까지 재기 위해 체력만 복구한다.
import { createSim } from '../../src/sim/sim';
import { enemyColumns } from '../../src/sim/director';
import { EnemyState } from '../../src/sim/api';
import { EF } from '../../src/sim/enemyStore';
import { generateWorld } from '../../src/world/index';
import { SEAL_ARENAS, type Poi, type WorldData } from '../../src/world/types';

const builds = [['fireball', 'frostLances'], ['chainLightning', 'galeBlades']];
const count = Number(process.argv[2] ?? 6);
const difficulty = Number(process.argv[3] ?? 1);
if (!Number.isInteger(count) || count < 1 || (difficulty !== 0 && difficulty !== 1 && difficulty !== 2)) throw Error('시드 수와 난이도(0, 1, 2)를 확인하세요.');

function trial(world: WorldData, seal: Poi, spells: string[], difficulty: 0 | 1 | 2) {
  const sim = createSim({ world, seed: world.seed, characterId: 'emberPilgrim', difficulty });
  const { ctx } = sim, p = ctx.player, e = enemyColumns(ctx.enemies);
  sim.dev.removeSpell('fireball');
  for (const spell of spells) sim.dev.grantSpell(spell, 3);
  sim.dev.setTime(300);
  p.xpNext = Infinity;
  p.x = seal.x; p.z = seal.z + 3;
  // 일반 필드 무리와 주변 보상 수호자는 빼고 봉인에서 생성한 적만 비교한다.
  ctx.director.nextElite = ctx.director.nextPack = ctx.director.nextWave = Infinity;
  ctx.pois.guardSpawned.fill(255);
  let damage = 0, warden = 0, summoned = 0, ticks = 0;
  ctx.hooks.onDamageProbe = (_, lost, _kind, owner) => {
    damage += lost;
    if (owner === warden) wardenDamage += lost;
  };
  let wardenDamage = 0;
  ctx.hooks.onSpawnProbe = (_, i) => {
    if (e.elite[i] === 2) warden = e.id[i];
    if (e.flags[i] & EF.Summoned) summoned++;
  };
  for (; ticks < 2100 && !sim.sealsActivated; ticks++) {
    p.hp = p.maxHp;
    let target = -1, best = Infinity;
    for (let i = 0; i < e.count; i++) {
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Falling)) continue;
      const d = (e.x[i] - p.x) ** 2 + (e.z[i] - p.z) ** 2;
      if (d < best) { best = d; target = i; }
    }
    const a = ticks * ctx.dt * 1.25;
    const dx = seal.x + Math.sin(a) * 4.6 - p.x, dz = seal.z + Math.cos(a) * 4.6 - p.z;
    const n = Math.max(1, Math.hypot(dx, dz));
    sim.step({ interact: ticks === 0, moveX: dx / n, moveZ: dz / n, dash: false,
      cast: target < 0 ? 0 : 3, targetX: e.x[target], targetZ: e.z[target] });
    sim.drainEvents();
    if (sim.pendingOffer && !sim.sealsActivated) throw Error('예상 밖의 보상 선택');
  }
  if (!warden || !sim.sealsActivated) throw Error(world.seed + ' ' + seal.arena?.kind + ' 봉인 미완료');
  return { kind: seal.arena!.kind, damage, wardenDamage, summoned, kills: sim.stats.kills, build: spells[0] };
}

const rows: ReturnType<typeof trial>[] = [];
for (let i = 0; i < count; i++) {
  const world = generateWorld('seed-' + i);
  for (const p of world.pois) if (p.arena) for (const build of builds) rows.push(trial(world, p, build, difficulty));
}
console.log('난이도', difficulty, '시드', count, '전투', rows.length, '마법 두 개씩 3레벨, 5분 시점, 대시 없음');
for (const kind of SEAL_ARENAS) {
  const group = rows.filter(r => r.kind === kind);
  const avg = (key: 'damage' | 'wardenDamage' | 'summoned' | 'kills', sample = group) =>
    (sample.reduce((sum, r) => sum + r[key], 0) / sample.length).toFixed(1);
  console.log(kind, '평균 피해', avg('damage'), '감시자 피해', avg('wardenDamage'), '처치', avg('kills'), '소환', avg('summoned'),
    ...builds.map(([id]) => id + ' ' + avg('damage', group.filter(r => r.build === id))));
}

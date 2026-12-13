import { DIRECTOR } from '../data/director';
import { ENEMY_TYPES } from '../data/enemies';
import { SEAL_PACKS } from '../data/sealPacks';
import type { SealArena } from '../world/types';
import { EnemyState } from './api';
import type { SimCtx } from './ctx';
import { pickEnemyType } from './director';
import { EF } from './enemyStore';

function hasSealSupport(ctx: SimCtx): boolean {
  const e = ctx.enemies;
  for (let i = 0; i < e.count; i++) {
    if ((e.flags[i] & EF.Seal) && e.state[i] !== EnemyState.Dying && ENEMY_TYPES[e.type[i]].role === 'support') return true;
  }
  return false;
}

// 웨이브 번호는 봉인 안에서 누적한 시간으로 계산한다. 중단 후 복귀해도 편성이 이어진다.
export function sealEnemy(ctx: SimCtx, kind: SealArena, wave: number, slot: number): number {
  const pack = SEAL_PACKS[kind], rng = ctx.rng.poi;
  // 순례 초반에는 지상 추적형이 파편충뿐이다. 홀수 차수 선두 한 자리에는
  // 기존 호위의 해금 기준만 적용한다. 체력과 피해는 실제 진행 시간을 따른다.
  const featured = wave === 0 || (slot === 0 && wave % 2 === 1);
  const time = featured ? Math.max(ctx.time, 240) : ctx.time;
  const unlock = DIRECTOR.difficulties[ctx.cfg.difficulty].unlock;
  const available = (type: number) => {
    const def = ENEMY_TYPES[type];
    return !def.noSpawn && def.unlockTime * unlock <= time &&
      (def.role !== 'support' || !hasSealSupport(ctx));
  };
  const follower = () => rng.pick(pack.followers);
  if (wave === 0) {
    const escort = pack.escorts[slot % pack.escorts.length];
    return available(escort) ? escort : follower();
  }

  // 10회 × 3자리 중 전장 고유 18, 월드 생태계 9, 변칙 3. 특수 적이 한꺼번에 몰리지 않게 분산한다.
  const turn = (wave - 1) % 10;
  if (slot === 0) {
    const lead = pack.leads[turn % pack.leads.length];
    return available(lead) ? lead : follower();
  }
  if (slot === 1 && turn !== 2 && turn !== 7) return follower();
  if (slot === 2 && turn !== 4) {
    // 월드 계열에서도 지형을 무시하는 적은 제외한다. 협곡의 중장갑 돌진은 변칙 자리에만 둔다.
    const type = pickEnemyType(ctx, rng, undefined, 0, def => {
      if (def.role === 'summoner' || def.role === 'support') return false;
      if (kind === 'rift') return !def.floating && def.mass <= 1;
      if (kind === 'pass') return !def.floating && def.role !== 'teleporter' && def.mass <= 1;
      if (kind === 'flood') return !def.floating;
      return true;
    });
    return type < 0 ? follower() : type;
  }
  const options = pack.surprises.filter(available);
  return options.length ? rng.pick(options) : follower();
}

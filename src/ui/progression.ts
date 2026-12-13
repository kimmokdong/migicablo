import type { MetaSave } from './types';

export interface RunOutcome {
  victory: boolean;
  difficulty: number;
  seals: number;
  kills: number;
  seconds: number;
  collected: number;
  hasIce: boolean;
}

// 전투 중 획득한 파편과 결과 보너스를 함께 정산한다. 이미 해금한 항목은 다시 알리지 않는다.
export function awardRun(meta: MetaSave, run: RunOutcome) {
  const shards = run.collected + run.seals * 10 + (run.victory ? 60 : 0)
    + Math.floor(run.kills / 150) + Math.floor(run.seconds / 120);
  meta.shards += shards;
  const unlocked: string[] = [];
  for (const tier of [1, 2]) {
    if (run.victory && run.difficulty >= tier - 1 && !meta.unlockedDifficulties.includes(tier)) {
      meta.unlockedDifficulties.push(tier);
      unlocked.push('diff.' + tier);
    }
  }
  return { shards, unlocked };
}

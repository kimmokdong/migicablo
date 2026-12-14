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
  const base = run.collected + run.seals * 5 + (run.victory ? 30 : 0)
    + Math.floor(run.kills / 300) + Math.floor(run.seconds / 240);
  const shards = Math.floor(base * ([1, 1.4, 1.8][run.difficulty] ?? 1));
  meta.shards += shards;
  const unlocked: string[] = [];
  for (const tier of [1, 2]) {
    if (run.victory && run.difficulty >= tier - 1 && !meta.unlockedDifficulties.includes(tier)) {
      meta.unlockedDifficulties.push(tier);
      unlocked.push('diff.' + tier);
    }
  }
  return { shards, unlocked, summary: `획득 ${run.collected} · 봉인 ${run.seals * 5} · 처치 ${Math.floor(run.kills / 300)} · 생존 ${Math.floor(run.seconds / 240)}${run.victory ? ' · 승리 30' : ''}  × ${[1,1.4,1.8][run.difficulty] ?? 1}` };
}

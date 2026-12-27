import { DIRECTOR } from './director';

export const RANK_BOARDS = { score:'종합 점수', time:'최단 정화', full:'완전 정화', legacy:'개편 전' } as const;
export type RankBoard = keyof typeof RANK_BOARDS;
export const RANK_RULES = 1;

// 1초당 5점. 서버의 magica.run_score와 같은 정수 연산을 사용한다.
export function rankPoints(difficulty:number, elapsed:number, kills:number, seals:number) {
  const required = DIRECTOR.difficulties[difficulty]?.requiredSeals;
  if (!required || seals < required || seals > 5 || elapsed <= 0) return null;
  const time = Math.floor(elapsed / 200);
  const bonus = (required < 4 && seals >= 4 ? 225 : 0) + (seals === 5 ? 275 : 0);
  const combat = Math.min(300, Math.floor(120000 * kills / elapsed));
  return {time, bonus, combat, score:Math.max(0, 10000 - time + bonus + combat)};
}

interface Candidate {
  difficulty:number; elapsed:number; kills:number; build:{seals:number};
}

/** 한 판이 여러 부문에서 최고여도 서명은 한 번만 제출한다. */
export function bestCandidates<T extends Candidate>(runs:T[]):T[] {
  const winners = new Map<string,T>();
  const score = (r:T) => rankPoints(r.difficulty,r.elapsed,r.kills,r.build.seals)?.score ?? -1;
  for (const run of runs) {
    if (score(run) < 0) continue;
    for (const kind of ['score','time','full']) {
      if (kind === 'full' && run.build.seals !== 5) continue;
      const key = run.difficulty + kind;
      const prev = winners.get(key);
      const diff = prev && kind === 'score' ? score(run) - score(prev) : 0;
      if (!prev || diff > 0 || (diff === 0 && run.elapsed < prev.elapsed)) winners.set(key,run);
    }
  }
  const selected = new Set(winners.values());
  return runs.filter(r=>selected.has(r));
}

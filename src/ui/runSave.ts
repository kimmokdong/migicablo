import { saveStore } from './saveStore';
import { awardRun } from './progression';
import { recordReturn } from '../data/echoes';
import { runTicket } from './cloud';
import type { SimApi } from '../sim/api';
import type { StartRunOptions } from './types';

// 진행 중인 모험의 이어하기 저장. 저장된 모험이 있으면 새 모험은 시작할 수 없고, 쓰러지거나 승리하거나 포기하면 지운다.
// 이 기기의 브라우저에만 남는다. 클라우드에는 끝난 모험의 결과만 올라간다.
/** 전투 밖에서 화면이 기억하던 것: 첫 발견 보상 수와 밝혀진 지도. */
export interface RunMemo { discoveries: number; fog: string; revealed: number[] }
export interface RunSave {
  version: string;
  options: StartRunOptions & { seed: string };
  /** 출발할 때의 연구. 성역에서 연구를 바꿔도 진행 중인 모험에는 영향을 주지 않는다. */
  research: typeof saveStore.meta.research;
  memoryGoal?: string;
  ticket: ReturnType<typeof runTicket>;
  memo: RunMemo;
  /** 화면 표시와, 이어할 수 없게 된 저장의 정산에 쓴다. */
  summary: { time: number; level: number; kills: number; seals: number; shards: number };
  sim: string;
}

/** 저장하지 못하면(저장 공간 부족, 저장이 막힌 창) false. */
export function writeRun(sim: SimApi & { snapshot(): string }, options: RunSave['options'], memo: RunMemo): boolean {
  const { config, stats, player } = sim;
  const save: RunSave = {
    version: __SIM_VERSION__, options, research: config.research ?? {}, memoryGoal: config.memoryGoal, ticket: runTicket(), memo,
    summary: { time: stats.time, level: stats.level, kills: stats.kills, seals: stats.sealsActivated, shards: player.shards },
    sim: sim.snapshot(),
  };
  return saveStore.writeRun(JSON.stringify(save));
}

/** 이어할 수 있는 모험. 게임이 바뀌어 이어할 수 없는 저장은 여기서 정산한다. */
export function savedRun(): RunSave | null {
  const text = saveStore.readRun();
  if (!text) return null;
  try {
    const save = JSON.parse(text) as RunSave;
    if (save.version === __SIM_VERSION__) return save;
    // 모바일판에서 시작한 모험은 저장 구조가 같고 당시 필수 봉인 수도 전투에 들어 있다.
    // 검증한 두 버전 사이에서만 허용한다. 새로 저장할 때 현재 버전으로 바뀐다.
    if (save.version === '60e8819f62' && __SIM_VERSION__ === 'cf2301ab6c') return save;
    settleRun(save, '게임이 업데이트되어 진행 중이던 모험을 정산했습니다');
  } catch { saveStore.clearRun(); }
  return null;
}

let notice = '';
/** 쓰러진 것과 같게 정산하고 저장을 지운다. 안내는 다음 타이틀 화면에 한 번 보인다. */
export function settleRun(save: RunSave, reason: string): void {
  const { time, level, kills, seals, shards } = save.summary, { seed, characterId, difficulty } = save.options;
  saveStore.updateMeta((m) => {
    const earned = awardRun(m, { victory: false, difficulty, seals, kills, seconds: time, collected: shards, hasIce: false }).shards;
    recordReturn(m, '', false);
    m.runs++; m.totalKills += kills;
    m.history.unshift({ seed, characterId, difficulty, victory: false, time, level, kills, date: Date.now() });
    m.history.length = Math.min(m.history.length, 20);
    notice = `${reason} · 기억의 파편 +${earned}`;
  });
  saveStore.clearRun();
}
export function takeRunNotice(): string { const text = notice; notice = ''; return text; }

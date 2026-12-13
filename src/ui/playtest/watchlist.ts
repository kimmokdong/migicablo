// Playtest panel (dev / QA builds only) — 점검 목록: spells flagged for attention after the balance passes.
// Edit freely: one row per entry. `partner` = a base spell that sets up a reaction with it (goes in slot 3);
// `level` = level of a BASE spell entry and its partner (evolved / fused forms have no levels); `scenarios` = which
// load buttons the row shows (trash pack ×12 · mid pack ×6 · boss); `manaOff` = turn 마나 무한 off for this test.
import { SPELLS } from '../../data/spells/index';

export type Scenario = 'trash' | 'mid' | 'boss';
export interface WatchEntry { id: string; reason: string; partner?: string; level?: number; scenarios: Scenario[]; manaOff?: boolean }
export interface WatchGroup { title: string; entries: WatchEntry[] }

export const WATCH_LIST: WatchGroup[] = [
  {
    title: '보스 상대로 약함',
    entries: [
      { id: 'plagueSpores', reason: '보스 상대 초당 피해가 낮게 나옴 — 보스에게 직접 써 보기', partner: 'tidalWave', scenarios: ['boss'] },
      { id: 'rimeSkimmer', reason: '보스 상대 초당 피해가 낮게 나옴 — 보스에게 직접 써 보기', partner: 'stoneSpires', scenarios: ['boss'] },
      { id: 'toxicRadiance', reason: '보스 상대 초당 피해가 낮게 나옴 — 보스에게 직접 써 보기', partner: 'umbralField', scenarios: ['boss'] },
      { id: 'blackFlame', reason: '보스 상대 초당 피해가 낮게 나옴 — 보스에게 직접 써 보기', partner: 'chainLightning', scenarios: ['boss'] },
    ],
  },
  {
    title: '수치를 크게 바꿈 — 손맛 확인',
    entries: [
      { id: 'crystalConductor', reason: '4발마다 세워지는 전도탑과 울타리 확인 · 보스는 한 번에 1줄만 피해', partner: 'tidalWave', scenarios: ['mid', 'boss'] },
      { id: 'whiteout', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'stasisHex', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'stoneSpires', scenarios: ['mid'] },
      { id: 'plasmaOrb', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'meteorFall', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'galeBlades', scenarios: ['mid'] },
      { id: 'stormDeluge', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'frostLances', scenarios: ['mid'] },
      { id: 'emSingularity', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'thunderDiscs', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'flashRail', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'frostLances', scenarios: ['mid'] },
      { id: 'thunderRavens', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'toxicCurrent', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'telluricSurge', reason: '수치를 크게 바꿈 — 실제 손맛이 의도와 맞는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
    ],
  },
  {
    title: '구조를 고침',
    entries: [
      { id: 'toxicCurrent', reason: '동작 구조를 고침 — 의도대로 맞고 퍼지는지 확인', partner: 'tidalWave', scenarios: ['mid'] },
      { id: 'toxicCondensate', reason: '동작 구조를 고침 — 의도대로 맞고 퍼지는지 확인', partner: 'galeBlades', scenarios: ['mid'] },
      { id: 'flashRail', reason: '동작 구조를 고침 — 의도대로 맞고 퍼지는지 확인', partner: 'frostLances', scenarios: ['mid'] },
      { id: 'cometOrbit', reason: '동작 구조를 고침 — 무리와 보스 양쪽에서 확인', partner: 'galeBlades', scenarios: ['mid', 'boss'] },
      { id: 'steamGeyser', reason: '동작 구조를 고침 — 무리와 보스 양쪽에서 확인', partner: 'chainLightning', scenarios: ['mid', 'boss'] },
    ],
  },
  {
    title: '기본 마법 중 튀는 것',
    entries: [
      { id: 'chainLightning', reason: '기본 마법 중 피해가 높게 튐', partner: 'tidalWave', level: 5, scenarios: ['trash'] },
      { id: 'galeBlades', reason: '기본 마법 중 피해가 낮게 튐', level: 5, scenarios: ['trash'] },
      { id: 'gravityWell', reason: '기본 마법 중 피해가 낮게 튐', partner: 'galeBlades', level: 5, scenarios: ['trash'] },
      { id: 'tidalWave', reason: '기본 마법 중 피해가 낮게 튐', partner: 'chainLightning', level: 5, scenarios: ['trash'] },
    ],
  },
  {
    title: '연사 체감 — 마나와 쿨타임',
    entries: [
      { id: 'fireball', reason: '누르고 있을 때 마나가 버티는지, 연사 간격이 답답하지 않은지', level: 1, scenarios: ['trash'], manaOff: true },
      { id: 'frostLances', reason: '누르고 있을 때 마나가 버티는지, 연사 간격이 답답하지 않은지', level: 1, scenarios: ['trash'], manaOff: true },
    ],
  },
];

/** Every id / partner must exist in SPELLS. Returns the problems (empty = fine). */
export function checkWatchList(): string[] {
  const bad: string[] = [];
  for (const g of WATCH_LIST) for (const e of g.entries) {
    if (!SPELLS[e.id]) bad.push(`${g.title}: 없는 마법 id "${e.id}"`);
    if (e.partner && !SPELLS[e.partner]) bad.push(`${g.title}: ${e.id}의 짝 마법 id "${e.partner}" 없음`);
    if (e.partner && SPELLS[e.partner] && SPELLS[e.partner].tier !== 0) bad.push(`${g.title}: 짝 마법 "${e.partner}"은 기본 마법이어야 함`);
  }
  return bad;
}

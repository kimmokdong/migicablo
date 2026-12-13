// 기억의 파편으로 공유하는 영구 연구. 비용은 단계별이며 전투 중에는 출발할 때의 단계만 사용한다.
export const RESEARCH = {
  health:    { name: '생명력', effect: '최대 체력 +10%', costs: [10, 25, 50] },
  mana:      { name: '마나 저장', effect: '최대 마나 +10', costs: [15, 35] },
  regen:     { name: '마나 순환', effect: '기본 마나 회복 +5%', costs: [15, 30, 55] },
  damage:    { name: '마법 위력', effect: '피해 보너스 +5%', costs: [20, 45, 80] },
  move:      { name: '가벼운 발걸음', effect: '이동 속도 +4%', costs: [15, 35] },
  cooldown:  { name: '시전 숙련', effect: '재사용 시간 감소 +4%', costs: [30, 65] },
  pickup:    { name: '흡인력', effect: '수집 범위 +15%', costs: [5, 20] },
  experience:{ name: '통찰', effect: '경험치 획득량 +5%', costs: [15, 35, 60] },
  reroll:    { name: '기억의 재구성', effect: '다시 뽑기 +1회', costs: [10, 30] },
  banish:    { name: '마법 봉인', effect: '카드 제외 +1회', costs: [10, 25] },
  choice:    { name: '마법 탐색', effect: '시작 마법 후보 3개 → 4개', costs: [45] },
  starter:   { name: '기초 마법', effect: '선택한 시작 마법 Lv.1 → Lv.2', costs: [65] },
} as const;
export type ResearchId = keyof typeof RESEARCH;
export type Research = Partial<Record<ResearchId, number>>;
export const researchIds = Object.keys(RESEARCH) as ResearchId[];

export function researchLevels(saved?: Research): Required<Research> {
  const levels = {} as Required<Research>;
  for (const id of researchIds) {
    const n = saved?.[id] ?? 0;
    levels[id] = Number.isInteger(n) ? Math.max(0, Math.min(n, RESEARCH[id].costs.length)) : 0;
  }
  return levels;
}

export function buyResearch(meta: { shards: number; research: Research }, id: ResearchId): boolean {
  if (!Object.hasOwn(RESEARCH, id)) return false;
  const level = researchLevels(meta.research)[id], cost = RESEARCH[id].costs[level];
  if (cost === undefined || !Number.isFinite(meta.shards) || meta.shards < cost) return false;
  meta.research[id] = level + 1;
  meta.shards -= cost;
  return true;
}

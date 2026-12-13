// 성역의 장식품. 연구나 전투 수치와 무관하며 처음 제작할 때만 비용을 낸다.
export const ORNAMENTS = {
  dawn: { name: '기억의 고리', cost: 0, color: 0xba79ff, detail: '보랏빛 수정과 복원 단계에 따라 깨어나는 황동 고리' },
  sun: { name: '태양의 관', cost: 20, color: 0xff9b36, detail: '호박빛 수정을 감싸는 열두 갈래의 황금 햇살' },
  moon: { name: '달의 요람', cost: 35, color: 0x70d8ff, detail: '푸른 수정 아래에 걸린 은빛 초승달과 별 세 개' },
  stars: { name: '별의 천구', cost: 50, color: 0x49ffd2, detail: '비취빛 수정 주위를 서로 다른 각도로 도는 별자리' },
} as const;
export type Ornament = keyof typeof ORNAMENTS;
export const ornamentIds = Object.keys(ORNAMENTS) as Ornament[];
export interface Workshop { owned: Ornament[]; equipped: Ornament }

export function workshopState(saved?: Partial<Workshop>): Workshop {
  const owned = ornamentIds.filter(id => id === 'dawn' || (Array.isArray(saved?.owned) && saved.owned.includes(id)));
  const equipped = saved?.equipped && owned.includes(saved.equipped) ? saved.equipped : 'dawn';
  return { owned, equipped };
}

export function installOrnament(meta: { shards: number; workshop?: Workshop }, id: Ornament): boolean {
  if (!Object.hasOwn(ORNAMENTS, id)) return false;
  const state = workshopState(meta.workshop);
  if (!state.owned.includes(id)) {
    const { cost } = ORNAMENTS[id];
    if (!Number.isFinite(meta.shards) || meta.shards < cost) return false;
    meta.shards -= cost;
    state.owned.push(id);
  }
  meta.workshop = { owned: state.owned, equipped: id };
  return true;
}

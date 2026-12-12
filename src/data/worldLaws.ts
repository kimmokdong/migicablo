import type { ElementId } from './elements';
import type { OfferCard } from '../sim/api';

// 봉인마다 적어도 하나는 특정 마법이나 상태 이상 없이도 작동하는 법칙을 제시한다.
// interval은 전장 전체에서 공유하는 발동 간격(초). 0이면 조건이 맞을 때마다 발동한다.
export const WORLD_LAWS = {
  conductive: { element: 'water', free: true, interval: 0.6 },
  collapse:   { element: 'gravity', free: true, interval: 1 },
  tempest:    { element: 'lightning', free: true, interval: 5 },
  updraft:    { element: 'wind', free: true, interval: 8 },
  eclipse:    { element: 'dark', free: true, interval: 2 },
  permafrost: { element: 'ice', free: false, interval: 1 },
  wildfire:   { element: 'fire', free: false, interval: 1 },
  spores:     { element: 'poison', free: false, interval: 1.5 },
  feather:    { element: 'gravity', free: false, interval: 0.3 },
  echo:       { element: 'lightning', free: false, interval: 0.5 },
} as const satisfies Record<string, { element: ElementId; free: boolean; interval: number }>;

export type WorldLawId = keyof typeof WORLD_LAWS;
export const LAW_IDS = Object.keys(WORLD_LAWS) as WorldLawId[];

export function lawCard(id: WorldLawId, index: number): OfferCard {
  const law = WORLD_LAWS[id];
  return {
    key: `law:${index}:${id}`, kind: 'worldLaw', id, elements: [law.element], fromLevel: 0, toLevel: 1, rarity: 2,
    lines: [`law.${id}.d`, `law.interval|n=${law.interval}`],
  };
}

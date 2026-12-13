import type { ElementId } from './elements';
import type { OfferCard } from '../sim/api';
import type { ReactionRule } from './reactions';

// 봉인마다 적어도 하나는 특정 마법이나 상태 이상 없이도 작동하는 법칙을 제시한다.
// interval은 전장 전체에서 공유하는 발동 간격(초). 0이면 조건이 맞을 때마다 발동한다.
// element는 카드의 색과 문양(효과의 계열)일 뿐이다: 법칙은 플레이어 마법이 아니며 보유 마법의 원소와 무관하게 작동한다.
// leaves는 법칙이 적에게 남기는 상태(원소 반응의 재료). 마법이 묻힌 상태가 아니므로 어떤 마법이든 그 상태를 터뜨릴 수 있다.
export const WORLD_LAWS = {
  conductive: { element: 'water', free: true, interval: 0.6, leaves: ['wet'] },
  collapse:   { element: 'gravity', free: true, interval: 1, leaves: ['groundedPull'] },
  tempest:    { element: 'lightning', free: true, interval: 5, leaves: ['shock'] },
  updraft:    { element: 'wind', free: true, interval: 8, leaves: ['airborne'] },
  eclipse:    { element: 'dark', free: true, interval: 2, leaves: ['curse'] },
  permafrost: { element: 'ice', free: false, interval: 1, leaves: ['chill2OrFreeze'] },
  wildfire:   { element: 'fire', free: false, interval: 1, leaves: ['burn'] },
  spores:     { element: 'poison', free: false, interval: 1.5, leaves: ['poison', 'poison3'] },
  feather:    { element: 'gravity', free: false, interval: 0.3, leaves: [] },
  echo:       { element: 'lightning', free: false, interval: 0.5, leaves: ['shock'] },
} as const satisfies Record<string, { element: ElementId; free: boolean; interval: number; leaves: readonly ReactionRule['status'][] }>;

export type WorldLawId = keyof typeof WORLD_LAWS;
export const LAW_IDS = Object.keys(WORLD_LAWS) as WorldLawId[];

export function lawCard(id: WorldLawId, index: number): OfferCard {
  const law = WORLD_LAWS[id];
  return {
    key: `law:${index}:${id}`, kind: 'worldLaw', id, elements: [law.element], fromLevel: 0, toLevel: 1, rarity: 2,
    lines: [`law.${id}.d`, `law.interval|n=${law.interval}`],
  };
}

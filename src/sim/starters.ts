import { Rng } from '../core/rng';
import type { ElementId } from '../data/elements';
import { BASE_SPELL_BY_ELEMENT, CAST_PROFILES, SPELLS } from '../data/spells';
import type { EnvironmentRoll, Weather } from '../world/types';

// 레벨 1에서 실제로 이득을 받는 원소. 모든 원소가 차례로 강화되는 마력 폭풍은 연쇄 보너스만 반영한다.
export const STARTER_BOOSTS: Record<Weather, readonly ElementId[]> = {
  clear: ['light'], rain: ['water', 'lightning', 'ice', 'fire', 'wind'],
  gale: ['fire', 'wind', 'poison', 'earth'], coldSnap: ['ice', 'wind'], heatWave: ['fire', 'poison'],
  fog: ['dark', 'poison'], lowGravity: ['wind', 'gravity', 'water', 'fire', 'earth'], manaStorm: ['lightning'],
  crystalResonance: ['light', 'lightning'], dimensionalRift: ['gravity'],
};

/** 맵과 레벨업 난수에 영향을 주지 않는다. 재도전과 브리핑 재열람 시에도 같은 후보를 제시한다. */
export function starterDraft(seed: string, pool: readonly ElementId[], env: EnvironmentRoll, extra = false): string[] {
  const rng = new Rng(`${seed}/starter`);
  const ids = rng.shuffle(pool.map(el => BASE_SPELL_BY_ELEMENT[el]!));
  const fit = ids.find(id => SPELLS[id].elements[0] === env.resonance) ?? ids[0];
  const different = ids.filter(id => CAST_PROFILES[id].input !== CAST_PROFILES[fit].input);
  const other = different.find(id => STARTER_BOOSTS[env.weather].includes(SPELLS[id].elements[0])) ?? different[0];
  const rest = ids.filter(id => id !== fit && id !== other);
  // 해일처럼 저렴해도 재사용이 긴 마법이 있어 첫 레벨의 실제 시전 간격까지 확인한다.
  const steady = (id: string) => CAST_PROFILES[id].mana[0] <= 11 &&
    (CAST_PROFILES[id].input === 'channel' || SPELLS[id].levels[0].cd <= 1.5);
  const third = steady(fit) || steady(other) ? rest[0] : rest.find(steady) ?? rest[0];
  const picks = rng.shuffle([fit, other, third]);
  const fourth = rest.find(id => id !== third);
  if (extra && fourth) picks.push(fourth);
  return picks;
}

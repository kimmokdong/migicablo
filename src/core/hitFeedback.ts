import type { SimEvent } from '../sim/api';

export const LOW_HP = .30;
export const CRITICAL_HP = .15;

// 경계에서도 경고가 보이도록 최소 농도를 두고 체력이 줄수록 진하게 한다.
export function warningOpacity(hpFraction: number): number {
  if (hpFraction <= 0 || hpFraction > LOW_HP) return 0;
  return Math.round((.42 + .58 * (1 - hpFraction / LOW_HP)) * 100) / 100;
}

export function hitFeedback(hit: Extract<SimEvent, { t: 'playerHit' }>, maxHp: number) {
  const damage = hit.amount - hit.absorbed;
  const blocked = damage <= 0;
  const fraction = damage / Math.max(1, maxHp);
  const force = blocked ? .85 : fraction < .10 ? .62 : fraction < .25 ? 1 : 1.35;
  return { blocked, force, rate: blocked ? 1 : 1.17 - .25 * force };
}

// 피해 직전의 체력 위치를 잠시 유지한 뒤 0.42초 동안 현재 위치로 줄인다.
export function trailProgress(age: number): number {
  return Math.min(1, Math.max(0, (age - .17) / .42));
}

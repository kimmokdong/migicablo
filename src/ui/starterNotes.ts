import { ENEMY_TYPES } from '../data/enemies';
import { CAST_PROFILES, SPELLS } from '../data/spells';
import { WEATHER } from '../data/environment';
import { t, has } from '../i18n/index';
import type { EnvObjectKind, WorldData } from '../world/types';
import { weatherParams } from './weatherParams';

export function terrainObjects(world: WorldData): EnvObjectKind[] {
  const counts = new Map<EnvObjectKind, number>();
  for (const o of world.envObjects) counts.set(o.kind, (counts.get(o.kind) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1]).map(([kind]) => kind);
}

/** 현재 맵에서 확인할 수 있는 조건만 표시한다. 후반 변이와 향후 날씨는 합산하지 않는다. */
export function starterNotes(id: string, world: WorldData, objects = terrainObjects(world)) {
  const { weather, resonance } = world.environment;
  const el = SPELLS[id].elements[0], rule = WEATHER[weather];
  const params = weatherParams(weather);
  const good: string[] = [], bad: string[] = [];
  if (resonance === el) good.push(el === 'earth' ? t('starter.resEarth') :
    t('starter.res', { element: el, effect: t(`resonance.${el}`) }));
  for (const side of ['good', 'bad'] as const) {
    const key = `starter.${side}.${weather}.${el}`;
    if (!has(key)) continue;
    if (weather === 'crystalResonance' && !objects.includes('crystal')) continue;
    if (weather === 'heatWave' && el === 'water' && resonance === 'water') continue;
    (side === 'good' ? good : bad).push(`${t(`weather.${weather}`)} · ${t(key, params)}`);
  }
  if (weather === 'manaStorm') good.push(t('starter.phase', params));
  if (rule.targetRangeCap && CAST_PROFILES[id].range > rule.targetRangeCap) bad.push(t('starter.bad.fog.range', params));

  const groups = new Map<number, string[]>();
  for (const family of [...world.ecology.dominant, ...world.ecology.minor]) {
    const mul = ENEMY_TYPES.find(enemy => enemy.family === family)?.elementMul[el] ?? 1;
    if (mul === 1) continue;
    if (!groups.has(mul)) groups.set(mul, []);
    groups.get(mul)!.push(t(`family.${family}`));
  }
  for (const [mul, names] of groups) {
    const delta = Math.round((mul - 1) * 100);
    (mul > 1 ? good : bad).push(t('starter.match', { family: names.join('·'), delta: delta > 0 ? '+' + delta : '−' + Math.abs(delta) }));
  }
  const obj = objects.find(kind => has(`starter.object.${el}.${kind}`));
  if (obj && good.length < 3) good.push(t(`starter.object.${el}.${obj}`));
  if (!good.length) good.push(t('starter.neutral'));
  if (!bad.length) bad.push(t('starter.noPenalty'), t(`starter.tip.${el}`));
  return { good, bad };
}

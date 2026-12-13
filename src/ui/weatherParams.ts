import { WEATHER, MANA_PHASE } from '../data/environment';
import { spellName } from '../i18n/index';

/** 브리핑·마법 선택·도움말에서 같은 전투 수치와 마법 이름을 쓴다. */
export function weatherParams(w: string): Record<string, string | number> {
  const rule = (WEATHER as Record<string, Record<string, number>>)[w] ?? {};
  const p: Record<string, string | number> = {
    prism: spellName('prismRay'), tidal: spellName('tidalWave'), miasma: spellName('miasma'), umbral: spellName('umbralField'),
    well: spellName('gravityWell'), spires: spellName('stoneSpires'),
    phaseCdPct: Math.round((1 - MANA_PHASE.cooldown) * 100), phaseDmgPct: Math.round((MANA_PHASE.damage - 1) * 100),
    double: Math.round((rule.lightningDouble ?? 0) * 100),
  };
  for (const [k, v] of Object.entries(rule)) { p[k] = v; p[`${k}Pct`] = Math.round(Math.abs(v - 1) * 100); p[`${k}Abs`] = Math.abs(v); }
  return p;
}

// [W3] Spell registry. Pure data shared by the simulation and the offer UI.
import type { SpellDef, SpellLevel, EvolutionDef, FusionDef } from '../defs';
import { pairKey, type ElementId } from '../elements';
import { BASE_SPELLS } from './base';
import { EVOLVED_SPELLS, EVOLUTION_RECIPES } from './evolutions';
import { FUSED_SPELLS, FUSION_RECIPES } from './fusions';
import { DESIGNED_ROWS, MANUAL_LEVELS, REPLACE_LEVELS, baseProfile, genericCooldown, genericProfile, type CastProfile } from './cast';

export { BASE_SPELLS, EVOLVED_SPELLS, FUSED_SPELLS };
export { MANA, type CastProfile } from './cast';
import { HEAVY_KINDS } from './scaling';

/** Manual-casting conversion (casting model v2, 2026-12-11): spells re-cut for v2 take their REPLACE_LEVELS rows; the
 *  designed spells get MANUAL_LEVELS merged over the authored rows (every other key survives); every other spell keeps
 *  its rows with a shortened cooldown (genericCooldown — mana is its limiter). The authored auto-cast cooldowns are kept
 *  in AUTO_COOLDOWNS for reference/tests. */
function toManual(def: SpellDef): SpellDef {
  const rep = REPLACE_LEVELS[def.id];
  if (rep) return { ...def, levels: rep.map(r => ({ ...r })) };
  if (DESIGNED_ROWS.has(def.id)) return { ...def, levels: def.levels.map(r => ({ ...r })) };   // authored as manual numbers
  const man = MANUAL_LEVELS[def.id];
  const levels = def.levels.map((row, i) => man ? { ...row, ...man[i] } as SpellLevel : { ...row, cd: genericCooldown(row.cd) });
  return { ...def, levels };
}
const ALL_AUTO = [...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS];
export const AUTO_COOLDOWNS: Record<string, number[]> = Object.fromEntries(ALL_AUTO.map(d => [d.id, d.levels.map(l => l.cd)]));

// 단독 전투 6종과 마법 두 개의 조합 화력을 비교했다. 제어율과 피격 감소가 높은 마법은 낮은 화력을 허용한다.
const POWER_BALANCE: Readonly<Record<string, number>> = {
  // 제어와 보스·다수전의 역할을 보존하면서 단독 화력의 극단값만 완화한다.
  frostLances: 1.06, sanctumPrisms: 0.95, steamGeyser: 0.84, rimeSkimmer: 1.09,
  // 기본
  fireball: 0.92, chainLightning: 0.95, miasma: 0.91, galeBlades: 0.92, stoneSpires: 1.08,
  umbralField: 0.96, gravityWell: 1.15,
  // 진화
  hellfire: 0.98, greatTsunami: 1.10, arcLash: 1.13, plagueSpores: 1.05, eyeOfStorm: 0.87,
  singularity: 0.82,
  // 융합
  stormDeluge: 0.75, plasmaOrb: 0.81, rainbowLens: 0.94, solarFocus: 0.94,
  blazingBile: 0.95, plagueFlood: 0.97, thermalShock: 0.97, venomHurricane: 1.07,
  artificialSun: 0.75, crystalConductor: 0.82, duneWake: 0.75, telluricSurge: 0.89,
  thunderDiscs: 0.86, graveGrasp: 0.78, whiteout: 1.12, emSingularity: 1.10, crystalGlacier: 0.94,
  eventHorizon: 1.15, frozenTide: 1.14, abyssGate: 1.07, toxicRadiance: 1.15, wailingGale: 1.11,
  blackFlame: 1.09, stasisHex: 1.03, tidalLock: 1.03, sanctuaryMonolith: 1.03, plagueThralls: 1.15,
  meteorFall: 1.09, eclipse: 0.85, auroraVeil: 0.96,
};

function balancedSpell(def: SpellDef): SpellDef {
  const spell = toManual(def);
  const factor = POWER_BALANCE[def.id];
  // toManual이 복제한 레벨에만 적용해 원본과 기존 레벨별 피해 배율을 보존한다.
  if (factor !== undefined) {
    for (const row of spell.levels) row.pw = (row.pw ?? 1) * factor;
  }
  return spell;
}

export const SPELLS: Record<string, SpellDef> = Object.assign(Object.create(null) as Record<string, SpellDef>,
  Object.fromEntries(ALL_AUTO.map(def => [def.id, balancedSpell(def)] as const)));

/** Cast profile per spell id (input model, aim, shape, range, aoe, mana per level, sustained anchor). */
export const CAST_PROFILES: Record<string, CastProfile> = Object.fromEntries(ALL_AUTO.map(def => {
  const prof = baseProfile(def.id);
  return [def.id, prof ?? genericProfile(def.id, AUTO_COOLDOWNS[def.id], def.range)];
}));
/** Combat v3: the spell's hits can be heavy (→ 파쇄 Shatter on Frozen): earth spells always, others when their behaviour
 *  code makes heavy hits (HEAVY_KINDS, generated from the behaviour sources by tools/sim/genSpellScaling.ts). */
export function spellMakesHeavy(id: string): boolean {
  const d = SPELLS[id];
  return !!d && (d.elements.includes('earth') || HEAVY_KINDS.includes(d.kind));
}
export const SPELL_IDS: string[] = [...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS].map(d => d.id);
export const BASE_SPELL_BY_ELEMENT: Partial<Record<ElementId, string>> = Object.fromEntries(
  BASE_SPELLS.map(def => [def.elements[0], def.id]),
);
export const EVOLUTIONS: EvolutionDef[] = EVOLUTION_RECIPES;
/** Fusion recipes keyed by pairKey(a, b). */
export const FUSIONS: Record<string, FusionDef> = Object.fromEntries(
  FUSION_RECIPES.map(recipe => [pairKey(recipe.a, recipe.b), recipe]),
);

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

export const SPELLS: Record<string, SpellDef> = Object.assign(Object.create(null) as Record<string, SpellDef>,
  Object.fromEntries(ALL_AUTO.map(def => [def.id, toManual(def)] as const)));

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

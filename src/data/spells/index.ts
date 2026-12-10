// [W3] Spell registry. Pure data shared by the simulation and the offer UI.
import type { SpellDef, SpellLevel, EvolutionDef, FusionDef } from '../defs';
import { pairKey, type ElementId } from '../elements';
import { BASE_SPELLS } from './base';
import { EVOLVED_SPELLS, EVOLUTION_RECIPES } from './evolutions';
import { FUSED_SPELLS, FUSION_RECIPES } from './fusions';
import { EMBER_BOLT_LEVELS, MANUAL_LEVELS, genericCooldown, genericProfile, prototypeProfile, type CastProfile } from './cast';

export { BASE_SPELLS, EVOLVED_SPELLS, FUSED_SPELLS };
export { MANA, type CastProfile } from './cast';

/** Manual-casting conversion (control redesign 2026-12-11): prototype spells get their designed absolute level rows
 *  (MANUAL_LEVELS, merged over the authored rows so every other key survives); every other spell keeps its rows with a
 *  shortened cooldown (genericCooldown — mana becomes its limiter). The authored auto-cast cooldowns are kept in
 *  AUTO_COOLDOWNS for reference/tests. */
function toManual(def: SpellDef): SpellDef {
  const man = MANUAL_LEVELS[def.id];
  const levels = def.levels.map((row, i) => man ? { ...row, ...man[i] } as SpellLevel : { ...row, cd: genericCooldown(row.cd) });
  return { ...def, levels };
}
const ALL_AUTO = [...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS];
export const AUTO_COOLDOWNS: Record<string, number[]> = Object.fromEntries(ALL_AUTO.map(d => [d.id, d.levels.map(l => l.cd)]));

/** Character starter spells that are not in the offer pool / SPELL_IDS (0-mana rapid attacks). */
export const STARTER_SPELLS: SpellDef[] = [
  {
    id: 'emberBolt', nameKo: '불씨 탄', i18n: 'spell.emberBolt', elements: ['fire'], tier: 0, kind: 'fireball', fxKind: 'fireball',
    maxLevel: EMBER_BOLT_LEVELS.length, targeting: 'aim', range: 14, groundOnly: false, statuses: ['burn'], levels: EMBER_BOLT_LEVELS,
    levelLines: EMBER_BOLT_LEVELS.map((_, i) => [`spell.emberBolt.lv${i + 1}`]), tags: ['projectile', 'starter'],
  },
];

export const SPELLS: Record<string, SpellDef> = Object.assign(Object.create(null) as Record<string, SpellDef>,
  Object.fromEntries([...ALL_AUTO.map(def => [def.id, toManual(def)] as const), ...STARTER_SPELLS.map(d => [d.id, d] as const)]));

/** Cast profile per spell id (castType, range, aoe, mana per level, auto-cast guard area, channel). */
export const CAST_PROFILES: Record<string, CastProfile> = Object.fromEntries([...ALL_AUTO, ...STARTER_SPELLS].map(def => {
  const proto = prototypeProfile(def.id);
  return [def.id, proto ?? genericProfile(def.id, AUTO_COOLDOWNS[def.id], def.range)];
}));
export const SPELL_IDS: string[] = [...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS].map(d => d.id);
export const BASE_SPELL_BY_ELEMENT: Partial<Record<ElementId, string>> = Object.fromEntries(
  BASE_SPELLS.map(def => [def.elements[0], def.id]),
);
export const EVOLUTIONS: EvolutionDef[] = EVOLUTION_RECIPES;
/** Fusion recipes keyed by pairKey(a, b). */
export const FUSIONS: Record<string, FusionDef> = Object.fromEntries(
  FUSION_RECIPES.map(recipe => [pairKey(recipe.a, recipe.b), recipe]),
);

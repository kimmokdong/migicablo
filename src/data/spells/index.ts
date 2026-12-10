// [W3] Spell registry. Pure data shared by the simulation and the offer UI.
import type { SpellDef, EvolutionDef, FusionDef } from '../defs';
import { pairKey, type ElementId } from '../elements';
import { BASE_SPELLS } from './base';
import { EVOLVED_SPELLS, EVOLUTION_RECIPES } from './evolutions';
import { FUSED_SPELLS, FUSION_RECIPES } from './fusions';

export { BASE_SPELLS, EVOLVED_SPELLS, FUSED_SPELLS };

export const SPELLS: Record<string, SpellDef> = Object.assign(Object.create(null) as Record<string, SpellDef>,
  Object.fromEntries([...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS].map(def => [def.id, def])));
export const SPELL_IDS: string[] = [...BASE_SPELLS, ...EVOLVED_SPELLS, ...FUSED_SPELLS].map(d => d.id);
export const BASE_SPELL_BY_ELEMENT: Partial<Record<ElementId, string>> = Object.fromEntries(
  BASE_SPELLS.map(def => [def.elements[0], def.id]),
);
export const EVOLUTIONS: EvolutionDef[] = EVOLUTION_RECIPES;
/** Fusion recipes keyed by pairKey(a, b). */
export const FUSIONS: Record<string, FusionDef> = Object.fromEntries(
  FUSION_RECIPES.map(recipe => [pairKey(recipe.a, recipe.b), recipe]),
);

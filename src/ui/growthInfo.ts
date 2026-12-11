// Spell growth for the UI (combat v3, FX_CONTRACT §9.8): base spells have Lv1–5; evolved and fused spells are ONE
// complete form (tier ≥ 1, no levels). Pure data queries — what comes next for a base spell, and what an evolution
// gives up (an evolved spell can no longer fuse).
import { SPELLS, EVOLUTIONS, FUSIONS, BASE_SPELL_BY_ELEMENT } from '../data/spells/index';
import { pairKey, type ElementId } from '../data/elements';
import { t, spellName } from '../i18n/index';

/** Evolved / fused / legendary spells: one complete form, no levels. */
export function isCompleteForm(id: string): boolean { return (SPELLS[id]?.tier ?? 0) >= 1; }

/** The evolution of a base spell (only one that exists in the data), if any. */
export function evolutionOf(baseId: string): string | undefined {
  return EVOLUTIONS.find((e) => e.from === baseId && SPELLS[e.to])?.to;
}

export interface OwnedLite { id: string; level: number; tier?: number }
/** Fusions a base spell can still make in this run: the other base element is in the run's element pool and its base
 *  spell has not been evolved (an evolved spell cannot fuse). `ready` = that partner is owned at max level (Lv5) now. */
export function fusionPartners(baseId: string, pool: readonly ElementId[] | undefined, owned: OwnedLite[]): Array<{ partner: string; result: string; ready: boolean }> {
  const def = SPELLS[baseId];
  if (!def || def.tier !== 0) return [];
  const ea = def.elements[0] as ElementId;
  const out: Array<{ partner: string; result: string; ready: boolean }> = [];
  for (const [e, partner] of Object.entries(BASE_SPELL_BY_ELEMENT) as Array<[ElementId, string]>) {
    if (e === ea || (pool && !pool.includes(e))) continue;
    const r = FUSIONS[pairKey(ea, e)];
    if (!r || !SPELLS[r.result] || owned.some((o) => o.id === r.result)) continue;
    const evo = evolutionOf(partner);
    if (evo && owned.some((o) => o.id === evo)) continue;            // the partner was evolved: no fusion with it
    const p = owned.find((o) => o.id === partner);
    out.push({ partner, result: r.result, ready: !!p && p.level >= (SPELLS[partner]?.maxLevel ?? 5) });
  }
  return out;
}

/** "다음 단계" line for a base spell at (or reaching) max level: 진화 가능 · 융합 가능: <partners that are ready>. */
export function nextStepText(baseId: string, pool: readonly ElementId[] | undefined, owned: OwnedLite[]): string {
  const parts: string[] = [];
  const evo = evolutionOf(baseId);
  if (evo && !owned.some((o) => o.id === evo)) parts.push(t('grow.canEvolve', { name: spellName(evo) }));
  const ready = fusionPartners(baseId, pool, owned).filter((f) => f.ready);
  if (ready.length) parts.push(t('grow.canFuse', { list: ready.map((f) => spellName(f.partner)).join(', ') }));
  return parts.join(' · ');
}

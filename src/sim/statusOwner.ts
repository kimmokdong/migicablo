// Combat v3 reaction ownership (2026-12-12, docs/game/combat-v3-mana-reactions.md §2): "a reaction needs two different
// spells". Every reaction status on an enemy remembers who applied it: a spell's status-source index (> 0, see
// statuses.ts statusSourceIndex) while only that spell has put it there, or 0 = SHARED (applied or refreshed by two
// different sources, or by a source that is no spell: environment, weather, innate, passives, relics, reactions'
// world parts). A hit from spell X never fires a reaction whose status(es) on that enemy are owned exclusively by X.
//
// OWNER.cur is the status source of the code that is running: set by hitEnemy (the hit's spell), around every spell
// cast (spells/index.ts castSlot) and around every spell fx update (fx.ts updateFx), so a behaviour's direct
// applyStatus calls, its zones, summons and delayed parts all count as that spell. 0 everywhere else.
// This module is dependency-free on purpose (fx.ts and statuses.ts both import it).
export const OWNER = { cur: 0 };

/** Reaction status kinds that carry an owner (column names on the enemy store: o<Kind>). */
export const OWNED_KINDS = ['burn', 'wet', 'chill', 'freeze', 'shock', 'poison', 'curse', 'air', 'pull'] as const;
export type OwnedKind = typeof OWNED_KINDS[number];

/** Intern a spell id as a status source (1-based, 0 = none). Same table as statuses.ts statusSourceIndex. */
export function ownerIndex(names: string[], spellId: string): number {
  if (!spellId) return 0;
  const k = names.indexOf(spellId);
  if (k >= 0) return k + 1;
  if (names.length >= 254) return 0;
  names.push(spellId);
  return names.length;
}

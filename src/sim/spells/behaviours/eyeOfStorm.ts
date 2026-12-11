// eyeOfStorm 폭풍의 눈 — galeBlades evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as galeBlades: sustained × none (anchor 'galeStorm'; the cooldown starts when the storm ends; high mana).
// The blade storm around the player (galeBlades machinery: hits inside the radius, knockback, wind world reaction)
// GROWS over its life (`grow`) and every `throwEvery` s THROWS `throwN` blades outward in all directions (fx
// 'stormBlade': `throwDmg`, pierce `throwPierce`, `throwRange` m). ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: 7 s, r3.6 → +40 %, 6 blades every 1.5 s (9 m, pierce 2).
// Lv2: Lift (Airborne 0.8 s) inside the storm; 8 blades.
// Lv3: blades every 1.0 s, pierce 4, and a cyclone stays where the storm ends (galeBlades Lv5 rule).
import type { SpellBehaviour } from '../common';
import { galeBlades } from './galeBlades';

export const eyeOfStorm: SpellBehaviour = {
  kind: 'eyeOfStorm',
  cast(ctx, slot, p, t) { galeBlades.cast(ctx, slot, p, t); },
};

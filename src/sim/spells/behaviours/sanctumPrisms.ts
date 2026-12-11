// sanctumPrisms 성광의 프리즘 — prismRay evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as prismRay: channel × direction, mana PER SECOND, no cooldown. While held, the beam runs to a PRISM
// `prismAt` m ahead of the player and splits there into `beams` thinner beams fanned over ±`prism` rad around the aim
// (the prismRay machinery per beam: turn-rate cap, Purge + ×2 vs shields, light world reactions along each beam).
// ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: prism at 2.5 m, 3 beams ±0.3 rad, each 0.6 wide, 14 m.
// Lv2: each beam refracts at its first hit (prismRay refraction: ±30°, 8 m, 50 %).
// Lv3: 5 beams, 16 m.
// fx 'prismRay' × beams (x,z = the prism point, data[6] = own offset); fx 'sanctumPrism' (new, visual node at the
//   prism point, dx,dz = centre direction, radius 0.5; dies with its beam).
import type { SpellBehaviour } from '../common';
import { prismRay } from './prismRay';

export const sanctumPrisms: SpellBehaviour = {
  kind: 'sanctumPrisms',
  cast(ctx, slot, p, t) { prismRay.cast(ctx, slot, p, t); },
  steer(ctx, slot, f, t, k) { prismRay.steer!(ctx, slot, f, t, k); },
};

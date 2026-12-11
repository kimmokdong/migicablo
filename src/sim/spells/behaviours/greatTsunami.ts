// greatTsunami 대해일 — tidalWave evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as tidalWave: tap × direction, limited by its long cooldown (low mana). A wider, taller wall travels farther
// and carries enemies farther (the tidalWave machinery: Wet, sweep, puddles in the wake, water world reactions); when it
// reaches its end a BACKWASH runs back toward the caster for `backwash` m, hitting again (dmg × backDmg) and dragging
// what it meets back along the path (the Apex whirlpool of §0.6 is left for the Apex). ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: wall half-width 4.5, 24 m, carry 8 m; backwash 10 m (50 %, carry 5 m).
// Lv2: the backwash leaves puddles too (`backPuddles`), carry 10 m.
// Lv3: a second wall 0.6 s later (no backwash of its own) and the walls are tall (floaters take full damage).
// fx 'tidalWave' (beh 'tidalWave'): layout as tidalWave (FX_CONTRACT §9.2); data[2] = 0 primary, 1 second wall,
//   2 BACKWASH (travels back toward the caster).
import { wave } from './tidalWave';
import type { SpellBehaviour } from '../common';

export const greatTsunami: SpellBehaviour = {
  kind: 'greatTsunami',
  cast(ctx, slot, p, t) {
    wave(ctx, slot, p, t.dx, t.dz, false);
  },
};

// singularity 특이점 — gravityWell evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as gravityWell: sustained × point (anchor 'gravityWell'; the cooldown starts when the well ends; mid mana).
// A thrown well (gravityWell machinery: pull + Grounded, tick damage, implosion heavy + Grounded, gravity world reaction)
// with a LONGER, STRONGER pull and a bigger implosion; `orbit` debris pieces circle it while it pulls and hit what they
// pass (fx 'debrisShard', beh 'orbitDebris'). ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: pull 4 s at 4 m/s, r6, implosion r3.5; 4 orbiting debris (r3.5).
// Lv2: 6 debris; implosion hits are Crushed (+20 % taken, 3 s).
// Lv3: at the implosion the debris is flung outward as shards (`fling`, debrisDmg, pierce 2) and a repulse wave follows.
import type { SpellBehaviour } from '../common';
import { gravityWell } from './gravityWell';

export const singularity: SpellBehaviour = {
  kind: 'singularity',
  cast(ctx, slot, p, t) { gravityWell.cast(ctx, slot, p, t); },
};

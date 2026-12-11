// tectonicShift 지각 변동 — stoneSpires evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as stoneSpires: tap × point, the expensive aimed strike (high mana). After `delay` s a big spire erupts at the
// aim point, then a FAULT LINE of smaller spires runs out of it to both sides along the aim direction (`lineLen` m each
// way, one spire every `spacing` m, 0.05 s apart outward). The two end spires of each line leave RUBBLE (the env
// 'rubble' object: gravity pulls it for shrapnel; env cap 6 alive). The stoneSpire machinery does the hits (heavy →
// Shatter, Stagger, [G], earth world reactions); every enemy is hit once per pass by the whole cast.
// ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: centre r3 + one fault line (2 × 6 m).
// Lv2: + a ring of 8 spires around the centre.
// Lv3: a second fault line across the first (an X), and the whole pattern re-erupts 0.5 s later at 50 % (aftershock).
// fx 'spireTelegraph' (radius = lineLen), 'stoneSpire' (FX_CONTRACT §2.7 / §9.2); stoneSpire data[3] = 1 on a spire that
//   leaves rubble when it erupts (env event 'rubbleSpawn').
import { isVoid } from '../../worldQuery';
import { weatherMul } from '../../environment';
import { CAST, rot, spawnSpellFx, V, type SpellBehaviour } from '../common';
import { spire } from './stoneSpires';

const ERUPT_T = 0.3;
const STEP_T = 0.05;

export const tectonicShift: SpellBehaviour = {
  kind: 'tectonicShift',
  cast(ctx, slot, p, t) {
    const x0 = t.x, z0 = t.z;
    if (isVoid(ctx, x0, z0)) return;
    const wm = weatherMul(ctx, 'earthDamage');
    const r = (p.radius ?? 3) * CAST.area;
    const delay = p.delay ?? 0.45;
    const len = (p.lineLen ?? 6) * CAST.area, spacing = p.spacing ?? 1.3;
    const count = Math.max(1, Math.floor(len / spacing));
    const lastDelay = delay + 0.08 + count * STEP_T;
    const after = p.aftershock ? lastDelay + 0.5 : 0;
    const life = (d: number) => Math.max(d, after) + ERUPT_T + 0.05;
    const tel = spawnSpellFx(ctx, slot, { kind: 'spireTelegraph', x: x0, y: 0, z: z0, dx: t.dx, dz: t.dz, radius: len, life: delay, dmg: 0, phase: 0 });
    if (tel) { tel.data[0] = delay; tel.data[1] = r; }
    const lead = spire(ctx, slot, x0, z0, t.dx, t.dz, r, p.dmg * wm, delay, after, life(lastDelay), false, 0, null, -1);
    if (!lead) return;
    const li = lead.n[2];
    let idx = 1;
    const lines = p.cross ? 2 : 1;
    const lr = (p.lineR ?? 1.1) * CAST.area, ld = (p.lineDmg ?? p.dmg * 0.45) * wm;
    for (let L = 0; L < lines; L++) {
      rot(t.dx, t.dz, L * Math.PI / 2, V);
      const dx = V.x, dz = V.z;
      for (const side of [1, -1]) {
        for (let k = 1; k <= count; k++) {
          const d = r * 0.6 + k * spacing;
          const x = x0 + dx * d * side, z = z0 + dz * d * side;
          if (isVoid(ctx, x, z)) break;
          const dl = delay + 0.08 + k * STEP_T;
          const f = spire(ctx, slot, x, z, dx * side, dz * side, lr, ld, dl, after, life(dl), false, idx++, lead, li);
          if (f && k === count && p.rubble) f.data[3] = 1;
        }
      }
    }
    const ringN = p.ring ?? 0;
    if (ringN > 0) {
      const rr = (p.ringR ?? 1.1) * CAST.area, rd = r + rr * 0.6;
      for (let k = 0; k < ringN; k++) {
        rot(t.dx, t.dz, (k + 0.5) * (Math.PI * 2 / ringN), V);
        const x = x0 + V.x * rd, z = z0 + V.z * rd;
        if (isVoid(ctx, x, z)) continue;
        spire(ctx, slot, x, z, V.x, V.z, rr, (p.ringDmg ?? ld) * wm, delay + 0.08, after, life(delay + 0.08), false, idx++, lead, li);
      }
    }
  },
};

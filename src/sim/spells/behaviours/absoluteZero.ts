// [W3] absoluteZero 절대 영도 (frostLances evolution, tier 1) — expanding freezing ring nova from the player: freezes
// everything it passes; targets already frozen are shattered (HitSpec.shatter). L2 two rings (the 2nd shatters what the
// 1st froze), L3 leaves a frost field that keeps chilling.
// fx 'absoluteZeroRing': centre fixed at the cast point; phase 0 waiting (age < data[1]), 1 expanding; radius = current
// outer ring radius, length = ring thickness, data[0] = max radius. fx 'frostField': zone; radius.
import { registerFx } from '../../fx';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, hitRing, spawnSpellFx, envelope, type SpellBehaviour } from '../common';

const RING_GAP = 0.45;

export const absoluteZero: SpellBehaviour = {
  kind: 'absoluteZero',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const n = p.count ?? 1;
    const maxR = p.radius * CAST.area;
    const speed = p.speed * CAST.speed;
    for (let k = 0; k < n; k++) {
      const delay = k * RING_GAP;
      const f = spawnSpellFx(ctx, slot, { kind: 'absoluteZeroRing', x: pl.x, y: 0.2, z: pl.z, radius: 0.3, length: p.width * CAST.area, life: delay + maxR / speed + 0.1, dmg: p.dmg, phase: 0 });
      if (!f) continue;
      f.data[0] = maxR; f.data[1] = delay; f.n[0] = speed;
    }
    if (p.field) {
      spawnSpellFx(ctx, slot, { kind: 'frostField', x: pl.x, y: 0, z: pl.z, radius: maxR * 0.6, life: p.field * CAST.dur, dmg: p.dmg * 0.06, phase: 1 });
    }
  },
};

registerFx('absoluteZeroRing', (ctx, f) => {
  const delay = f.data[1];
  if (f.age < delay) { f.phase = 0; f.power = 0; return; }
  f.phase = 1;
  const prev = f.radius;
  f.radius = Math.min(f.data[0], 0.3 + f.n[0] * (f.age - delay));
  f.power = envelope(f.age - delay, f.life - delay, 0.05, 0.15);
  const s = fxSpec(f);
  s.status = 'freeze'; s.statusDur = f.params?.freeze ?? 1.5; s.shatter = true;
  hitRing(ctx, f.x, f.z, Math.min(prev, f.radius) - f.length, f.radius, 0, 1, -2, s, f);
  if (Math.floor(prev / 2) !== Math.floor(f.radius / 2)) worldReaction(ctx, f.x, f.z, f.radius, 'ice', f.depth);
});

registerFx('frostField', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.3, 0.6);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'chill'; s.statusPower = 0.25; s.statusDur = 1.5;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
});

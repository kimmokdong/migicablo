// [W3] hellfire 지옥불 (fireball evolution, tier 1) — a falling meteor cluster around the densest cluster that leaves a
// spreading fire field. L2 more meteors, L3 the field pulses every 1 s and burns everything inside.
// fx 'hellfireMeteor': phase 0 waiting (age < data[0] = fall start), 1 falling (y from 14 → 0 over data[1] s);
// x,z = impact point, dx,dz = fall slant; radius = impact radius. Impact = burst 'hellfireImpact'.
// fx 'fireField': phase 0 pending (age < data[0]), 1 burning; radius grows ×1.0 → ×1.4 over its life ("spreading");
// data[1] = pulse timer 0..1 (L3: 1 at a pulse, decays) — pulses also emit burst 'fireFieldPulse'.
import type { SimCtx } from '../../ctx';
import { registerFx, type FxRt } from '../../fx';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, type SpellBehaviour } from '../common';

const FALL_T = 0.55;
const STAGGER = 0.12;
const FALL_H = 14;

export const hellfire: SpellBehaviour = {
  kind: 'hellfire',
  cast(ctx, slot, p, t) {
    const n = (p.count ?? 3) + CAST.extra;
    const r = p.radius * CAST.area;
    const spread = r * 1.1;
    const rng = ctx.rng.combat;
    for (let k = 0; k < n; k++) {
      const a = rng.next() * Math.PI * 2, d = k === 0 ? 0 : spread * (0.4 + 0.6 * rng.next());
      const x = t.x + Math.sin(a) * d, z = t.z + Math.cos(a) * d;
      const delay = k * STAGGER;
      const f = spawnSpellFx(ctx, slot, { kind: 'hellfireMeteor', x, y: FALL_H, z, dx: 0.35, dz: 0.94, radius: r, life: delay + FALL_T + 0.05, dmg: p.dmg, phase: 0 });
      if (f) { f.data[0] = delay; f.data[1] = FALL_T; }
    }
    const fr = r * 1.4;
    const f = spawnSpellFx(ctx, slot, { kind: 'fireField', x: t.x, y: 0, z: t.z, radius: fr, life: FALL_T + p.life * CAST.dur, dmg: p.dmg * 0.15, phase: 0 });
    if (f) { f.data[0] = FALL_T; f.n[0] = fr; f.n[1] = 0; }
  },
};

function impact(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  ctx.events.push({ t: 'burst', kind: 'hellfireImpact', x: f.x, y: 0.4, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const s = fxSpec(f);
  s.status = 'burn'; s.statusPower = p?.burn ?? 6; s.statusDur = 3; s.knock = 3; s.originX = f.x; s.originZ = f.z;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
}

registerFx('hellfireMeteor', (ctx, f) => {
  const delay = f.data[0];
  if (f.age < delay) { f.phase = 0; f.power = 0; return; }
  f.phase = 1;
  const u = Math.min(1, (f.age - delay) / f.data[1]);
  f.y = FALL_H * (1 - u);
  f.power = 1;
  if (u >= 1) { impact(ctx, f); ctx.fx.kill(f); }
});

registerFx('fireField', (ctx, f) => {
  const p = f.params;
  const start = f.data[0];
  if (f.age < start) { f.phase = 0; f.power = 0; return; }
  f.phase = 1;
  const t = f.age - start, life = f.life - start;
  f.radius = f.n[0] * (1 + 0.4 * Math.min(1, t / life));
  f.power = envelope(t, life, 0.2, 0.5);
  if (f.data[1] > 0) f.data[1] = Math.max(0, f.data[1] - ctx.dt * 3);
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.5;
    const s = fxSpec(f);
    s.noCrit = true; s.groundOnly = true; s.status = 'burn'; s.statusPower = (p?.burn ?? 6) * 0.5; s.statusDur = 2;
    hitCircle(ctx, f.x, f.z, f.radius, s, null);
  }
  if (p?.pulse) {
    f.n[1] -= ctx.dt;
    if (f.n[1] <= 0) {
      f.n[1] += 1;
      f.data[1] = 1;
      ctx.events.push({ t: 'burst', kind: 'fireFieldPulse', x: f.x, y: 0.2, z: f.z, radius: f.radius, elements: f.elements, power: 0.8 });
      const s = fxSpec(f, f.dmg * 2.3);
      s.status = 'burn'; s.statusPower = p.burn ?? 6; s.statusDur = 3;
      hitCircle(ctx, f.x, f.z, f.radius, s, null);
      worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
    }
  }
});

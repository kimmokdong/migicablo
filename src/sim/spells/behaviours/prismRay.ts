// [W3] prismRay 프리즘 광선 — sweeping piercing beam from the player (purge; ×3 vs shields). Lv2 wider beam, Lv3 sweep
// 60° → 100°, Lv4 refracts into 2 side beams at the first hit, Lv5 twin rays sweeping in opposite directions.
// Light resonance: hits ignore frontal shields (combat).
// fx 'prismRay': origin = player (x,z follow the player), dx,dz = current beam direction, length = beam length,
// radius = beam half-width; data[0] = start angle, data[1] = end angle, data[2] = current angle (yaw rad, 0 = +Z),
// data[3] = sweep progress 0..1. Each enemy is hit once per sweep.
// fx 'prismRefract': static side beam from the refraction point; dx,dz direction, length, radius; hits once on spawn.
import { type FxRt } from '../../fx';
import type { SimCtx } from '../../ctx';
import { EnemyState } from '../../api';
import { fxCanHit } from '../../fx';
import { hitEnemy } from '../../combat';
import { queryCapsule } from '../../spatial';
import { worldReactionLine } from '../../environment';
import { CAST, fxSpec, hitCapsule, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const REFRACT_LEN = 8;
const REFRACT_ANG = 0.5;

export const prismRay: SpellBehaviour = {
  kind: 'prismRay',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const aim = Math.atan2(t.dx, t.dz);
    const arc = p.arc;
    const rays = p.rays ?? 1;
    for (let k = 0; k < rays; k++) {
      const a0 = k === 0 ? aim - arc / 2 : aim + arc / 2;
      const a1 = k === 0 ? aim + arc / 2 : aim - arc / 2;
      const f = spawnSpellFx(ctx, slot, {
        kind: 'prismRay', x: pl.x, y: 1.3, z: pl.z, dx: Math.sin(a0), dz: Math.cos(a0), radius: p.radius * CAST.area,
        length: p.reach * Math.sqrt(CAST.area), life: p.life, dmg: p.dmg,
      });
      if (!f) continue;
      f.data[0] = a0; f.data[1] = a1; f.data[2] = a0; f.data[3] = 0;
      f.n[0] = p.refract ?? 0;
    }
  },
};

function refract(ctx: SimCtx, f: FxRt, x: number, z: number): void {
  const base = Math.atan2(f.dx, f.dz);
  const n = f.n[0];
  for (let k = 0; k < n; k++) {
    const a = base + (n === 1 ? 0 : (k === 0 ? -REFRACT_ANG : REFRACT_ANG));
    const dx = Math.sin(a), dz = Math.cos(a);
    const c = spawnChildFx(ctx, f, { kind: 'prismRefract', x, y: 1.3, z, dx, dz, radius: f.radius * 0.8, length: REFRACT_LEN, life: 0.25, dmg: f.dmg * 0.5 });
    if (!c) continue;
    const s = fxSpec(c);
    s.purge = true; s.status = 'purge';
    hitCapsule(ctx, x + dx * 0.3, z + dz * 0.3, x + dx * REFRACT_LEN, z + dz * REFRACT_LEN, c.radius, s, c);
  }
}

registerSpellFx('prismRay', (ctx, f) => {
  const pl = ctx.player;
  f.x = pl.x; f.z = pl.z;
  const u = Math.min(1, f.age / Math.max(0.05, f.life - 0.08));
  const a = f.data[0] + (f.data[1] - f.data[0]) * u;
  f.data[2] = a; f.data[3] = u;
  f.dx = Math.sin(a); f.dz = Math.cos(a);
  f.power = envelope(f.age, f.life, 0.05, 0.1);
  const x0 = f.x + f.dx * 0.4, z0 = f.z + f.dz * 0.4;
  const x1 = f.x + f.dx * f.length, z1 = f.z + f.dz * f.length;
  const n = queryCapsule(ctx, x0, z0, x1, z1, f.radius, Q);
  const e = ctx.enemies;
  if (n > 0) {
    const s = fxSpec(f);
    s.purge = true; s.status = 'purge';
    let firstX = NaN, firstZ = NaN, best = Infinity;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      const d = (e.x[i] - f.x) * f.dx + (e.z[i] - f.z) * f.dz;
      if (d < best) { best = d; firstX = e.x[i]; firstZ = e.z[i]; }
      hitEnemy(ctx, i, s);
    }
    if (f.n[0] > 0 && f.n[1] === 0 && !Number.isNaN(firstX)) { f.n[1] = 1; refract(ctx, f, firstX, firstZ); }
  }
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) { f.tickT += 0.1; worldReactionLine(ctx, x0, z0, x1, z1, f.radius, 'light', f.depth); }
});

registerSpellFx('prismRefract', (_ctx, f) => { f.power = envelope(f.age, f.life, 0, 0.15); });

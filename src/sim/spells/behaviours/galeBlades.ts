// [W3] galeBlades 바람 칼날 — boomerang blades out and back (knockback). Lv2 +1 blade, Lv3 blades lift enemies
// (airborne), Lv4 blades orbit the player once before vanishing, Lv5 every 2nd cast spawns a roaming cyclone.
// Wind resonance: +1 blade. Blades follow the player (the path is relative to the player's current position).
// fx 'galeBlade': radius = blade radius; data[0] = launch angle (yaw rad), data[1] = pass (0 out, 1 back, 2 orbit),
// data[2] = reach. n[0..1] launch dir, n[2] reach, n[3] out+back time, n[4] orbit flag, n[5] orbit start angle.
// fx 'cyclone': radius = hit radius; roams toward the densest cluster; data[0] = spin angle.
import type { SimCtx } from '../../ctx';
import { registerFx, fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { applyPull } from '../../statuses';
import { densestPoint, queryCapsule, queryCircle } from '../../spatial';
import { resonanceAmt, windDrift, worldReaction } from '../../environment';
import { CAST, fxSpec, rot, spawnSpellFx, envelope, V, V2, Q, type SpellBehaviour } from '../common';

const ORBIT_R = 2.5;
const SPREAD = 0.6;

export const galeBlades: SpellBehaviour = {
  kind: 'galeBlades',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 2) + CAST.extra + Math.round(resonanceAmt(ctx, 'wind', 'blades'));
    const outT = p.orbit ? 0.95 : p.life;
    const life = p.life;
    for (let k = 0; k < n; k++) {
      const a = (k - (n - 1) / 2) * SPREAD;
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, {
        kind: 'galeBlade', x: pl.x, y: 1, z: pl.z, dx: V.x, dz: V.z, radius: p.radius * CAST.area, life, dmg: p.dmg, hitEvery: 0.35,
      });
      if (!f) continue;
      f.n[0] = V.x; f.n[1] = V.z; f.n[2] = p.reach * Math.sqrt(CAST.area); f.n[3] = outT; f.n[4] = p.orbit ? 1 : 0;
      f.n[5] = Math.atan2(V.x, V.z);
      f.data[0] = f.n[5]; f.data[2] = f.n[2];
    }
    if (p.cyclone && slot.castCount % 2 === 0) {
      let cx = pl.x + t.dx * 6, cz = pl.z + t.dz * 6;
      if (t.idx >= 0) { cx = ctx.enemies.x[t.idx]; cz = ctx.enemies.z[t.idx]; }
      const c = spawnSpellFx(ctx, slot, { kind: 'cyclone', x: cx, y: 0, z: cz, radius: 2.2 * CAST.area, life: p.cyclone * CAST.dur, dmg: p.dmg * 0.5, hitEvery: 1.2 });
      if (c) { c.n[0] = cx; c.n[1] = cz; }
    }
  },
};

function bladePos(ctx: SimCtx, f: FxRt, out: { x: number; z: number }): number {
  const pl = ctx.player;
  const outT = f.n[3];
  if (f.age <= outT || !f.n[4]) {
    const u = Math.min(1, f.age / outT);
    const d = f.n[2] * Math.sin(Math.PI * u);
    out.x = pl.x + f.n[0] * d; out.z = pl.z + f.n[1] * d;
    return u < 0.5 ? 0 : 1;
  }
  const v = (f.age - outT) / Math.max(0.05, f.life - outT);
  const a = f.n[5] + v * Math.PI * 2;
  out.x = pl.x + Math.sin(a) * ORBIT_R; out.z = pl.z + Math.cos(a) * ORBIT_R;
  return 2;
}

registerFx('galeBlade', (ctx, f) => {
  const x0 = f.x, z0 = f.z;
  const pass = bladePos(ctx, f, V2);
  f.x = V2.x; f.z = V2.z; f.data[1] = pass;
  const dx = f.x - x0, dz = f.z - z0; const l = Math.hypot(dx, dz);
  if (l > 1e-4) { f.dx = dx / l; f.dz = dz / l; }
  f.power = envelope(f.age, f.life, 0.05, 0.1);
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const p = f.params;
  const s = fxSpec(f);
  const pl = ctx.player;
  s.knock = p?.knock ?? 5; s.originX = pl.x; s.originZ = pl.z;
  if (pass === 0) { s.knockX = f.n[0]; s.knockZ = f.n[1]; }
  if (p?.lift) { s.status = 'airborne'; s.statusDur = p.lift; }
  const e = ctx.enemies;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
    hitEnemy(ctx, i, s);
  }
  if ((ctx.tick + f.id) % 10 === 0) worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth);
});

const DP = { x: 0, z: 0 };
registerFx('cyclone', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.25, 0.4);
  f.data[0] += ctx.dt * 9;
  // retarget toward the densest cluster nearby every 0.5 s
  f.n[2] -= ctx.dt;
  if (f.n[2] <= 0) {
    f.n[2] = 0.5;
    if (densestPoint(ctx, f.x, f.z, 10, 3, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
  }
  windDrift(ctx, V);
  const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
  const sp = 3;
  if (l > 0.3) { V.x += dx / l * sp; V.z += dz / l * sp; }
  f.x += V.x * ctx.dt; f.z += V.z * ctx.dt;
  // pull inward (every step, cheap)
  const pr = f.radius * 1.5;
  const n = queryCircle(ctx, f.x, f.z, pr, Q);
  for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, 3, 0.1);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.status = 'airborne'; s.statusDur = 0.8; s.noCrit = true;
  const m = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const e = ctx.enemies;
  for (let j = 0; j < m; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (!fxCanHit(f, e.id[i], ctx.time)) { s.status = undefined; hitEnemy(ctx, i, s); s.status = 'airborne'; continue; }
    hitEnemy(ctx, i, s);
  }
  worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth);
});


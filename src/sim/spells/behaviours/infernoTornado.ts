// [W3] infernoTornado 지옥불 토네이도 (fire+wind fusion, tier 3) — roaming fire vortex wandering toward enemy clusters
// (densestPoint retarget every 0.5 s), pulls light enemies (mass < 2), burns, throws embers that leave ember patches.
// L2 bigger/longer, L3 two tornados. Split fire/wind damage.
// fx 'infernoTornado': radius = damage radius (pull reaches 1.6 × radius); data[0] = spin angle (rad);
// n[0..1] = roam target. fx 'emberShot': lobbed ember (n[0..1] target, n[2..3] start, 0.5 s) → 'emberPatch' zone.
import type { SimCtx } from '../../ctx';
import { registerFx, type FxRt } from '../../fx';
import { applyPull } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { windDrift, worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, V, Q, type SpellBehaviour } from '../common';

const EMBER_T = 0.5;

export const infernoTornado: SpellBehaviour = {
  kind: 'infernoTornado',
  cast(ctx, slot, p, t) {
    const n = (p.count ?? 1) + Math.min(1, CAST.extra);
    for (let k = 0; k < n; k++) {
      const x = t.x + (k === 0 ? 0 : t.dz * 4), z = t.z + (k === 0 ? 0 : -t.dx * 4);
      const f = spawnSpellFx(ctx, slot, { kind: 'infernoTornado', x, y: 0, z, radius: p.radius * CAST.area, life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.n[0] = x; f.n[1] = z; f.n[2] = 0; f.n[3] = p.ember ?? 0.8;
    }
  },
};

const DP = { x: 0, z: 0 };
function throwEmber(ctx: SimCtx, f: FxRt): void {
  const rng = ctx.rng.combat;
  const a = rng.next() * Math.PI * 2, d = 3 + 3 * rng.next();
  const tx = f.x + Math.sin(a) * d, tz = f.z + Math.cos(a) * d;
  const c = spawnChildFx(ctx, f, { kind: 'emberShot', x: f.x, y: 2.5, z: f.z, dx: Math.sin(a), dz: Math.cos(a), radius: 0.25, life: EMBER_T + 0.05, dmg: f.dmg * 0.35, elements: FIRE });
  if (!c) return;
  c.n[0] = tx; c.n[1] = tz; c.n[2] = f.x; c.n[3] = f.z;
}
const FIRE: ['fire'] = ['fire'];

registerFx('infernoTornado', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, 0.5);
  f.data[0] += ctx.dt * 8;
  f.n[2] -= ctx.dt;
  if (f.n[2] <= 0) {
    f.n[2] = 0.5;
    if (densestPoint(ctx, f.x, f.z, 10, 3, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
  }
  windDrift(ctx, V);
  const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
  const sp = p?.chase ?? 4;
  if (l > 0.3) { const st = Math.min(l, sp * ctx.dt); f.x += dx / l * st; f.z += dz / l * st; }
  f.x += V.x * ctx.dt; f.z += V.z * ctx.dt;
  // pull light enemies
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius * 1.6, Q);
  const pull = p?.pull ?? 9;
  for (let j = 0; j < n; j++) { const i = Q[j]; if ((e.mass[i] || 1) < 2) applyPull(ctx, i, f.x, f.z, pull, 0.1); }
  // embers
  f.n[3] -= ctx.dt;
  if (f.n[3] <= 0) { f.n[3] += p?.ember ?? 0.8; throwEmber(ctx, f); }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.45;
  const s = fxSpec(f);
  s.status = 'burn'; s.statusPower = 4; s.statusDur = 3;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, (ctx.tick & 1) ? 'fire' : 'wind', f.depth);
});

registerFx('emberShot', (ctx, f) => {
  const u = Math.min(1, f.age / EMBER_T);
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u; f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.y = 2.5 * (1 - u) + 2 * 4 * u * (1 - u);
  if (u >= 1) {
    spawnChildFx(ctx, f, { kind: 'emberPatch', x: f.x, y: 0, z: f.z, radius: 1.2, life: 2, dmg: f.dmg, hitEvery: 0.5, elements: FIRE });
    ctx.fx.kill(f);
  }
});

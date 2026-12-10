// [W3] galeBlades 바람 칼날 — SPELL_DATABASE §1.6. Boomerang blades launched around Aim: out at 12 m/s to `reach`, then
// back to the player's CURRENT position at 14 m/s; pierce ∞, each enemy hit once per pass; knockback on the outbound
// pass only. Lv1 2 blades at Aim ±30° · Lv2 3 blades evenly at 120° (offset rotates 40° per cast), out 8 m · Lv3 spiral
// path (≈2× swept area) — enemies hit by both the out and back pass become Airborne `lift` s · Lv4 4 blades; returning
// blades orbit the player at r2.5 for 0.8 s (orbitDmg, knock 2 m) · Lv5 every `cycloneEvery` s a Cyclone (r2.5) spawns
// 8 m toward Densest and roams toward Densest at 4 m/s for 4 s (12 dmg / 0.5 s abs, pull 1.5 m/s, Airborne); blades
// passing through it are flung at 2× speed and +50 % damage for the rest of their path.
// fx 'galeBlade': radius = blade r; data[0] path type (0 line, 1 spiral), data[1] pass (0 out, 1 back, 2 orbit).
//   n[0..1] launch origin, n[2] launch yaw, n[3] distance travelled, n[4] speed mul, n[5] damage mul, n[6] orbit start,
//   n[7] reach. Hit memory: hitIds/hitTimes used as per-enemy pass bitmask (1 out, 2 back, 4 orbit).
// fx 'cyclone': radius = hit radius; data[0] spin angle. n[0..1] roam target, n[2] retarget timer.
import type { SimCtx } from '../../ctx';
import { FX_HIT_MEMORY, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { applyPull } from '../../statuses';
import { densestPoint, queryCapsule, queryCircle } from '../../spatial';
import { windDrift, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, V, type SpellBehaviour, registerSpellFx } from '../common';

// own query buffer: nested hitEnemy → death rules may use common.Q
const Q = new Int32Array(2048);

const OUT_SPEED = 12;
const ORBIT_R = 2.5, ORBIT_T = 0.8;
const KNOCK_K = 2.5;                    // metres → impulse (m/s)
const CYC_R = 2.5, CYC_LIFE = 4, CYC_SPEED = 4, CYC_PULL = 1.5, CYC_SPAWN = 8;
const DEG30 = Math.PI / 6;

/** Per-enemy pass bitmask in the fx hit memory; returns the previous bits and sets `bit`. */
function markBits(f: FxRt, id: number, bit: number): number {
  const n = f.hitN < FX_HIT_MEMORY ? f.hitN : FX_HIT_MEMORY;
  for (let k = 0; k < n; k++) {
    if (f.hitIds[k] === id) { const b = f.hitTimes[k] | 0; f.hitTimes[k] = b | bit; return b; }
  }
  const s = f.hitN % FX_HIT_MEMORY;
  f.hitIds[s] = id; f.hitTimes[s] = bit; f.hitN++;
  return 0;
}

const DP = { x: 0, z: 0 };

export const galeBlades: SpellBehaviour = {
  kind: 'galeBlades',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 2) + CAST.extra;
    const aim = Math.atan2(t.dx, t.dz);
    // Lv1: two blades at Aim ±30°; Lv2+: evenly spread, offset rotating 40° per cast
    const even = n >= 3;
    const off = even ? slot.castCount * (40 * Math.PI / 180) : 0;
    const reach = (p.reach ?? 7) * Math.sqrt(CAST.area);
    for (let k = 0; k < n; k++) {
      const a = even ? aim + off + k * (Math.PI * 2 / n) : aim + (n === 1 ? 0 : -DEG30 + k * (2 * DEG30 / (n - 1)));
      const f = spawnSpellFx(ctx, slot, {
        kind: 'galeBlade', x: pl.x, y: 1, z: pl.z, dx: Math.sin(a), dz: Math.cos(a), radius: (p.radius ?? 0.6) * CAST.area,
        life: 6, dmg: p.dmg,
      });
      if (!f) continue;
      f.n[0] = pl.x; f.n[1] = pl.z; f.n[2] = a; f.n[3] = 0; f.n[4] = 1; f.n[5] = 1; f.n[7] = reach;
      f.data[0] = p.spiral ? 1 : 0; f.data[1] = 0;
    }
    // Lv5 cyclone, time-gated (slot.state[0] = time of the last cyclone)
    if (p.cycloneEvery && ctx.time - slot.state[0] >= p.cycloneEvery - 1e-6) {
      slot.state[0] = ctx.time;
      let tx = pl.x + t.dx * CYC_SPAWN, tz = pl.z + t.dz * CYC_SPAWN;
      if (densestPoint(ctx, pl.x, pl.z, 16, 3, DP) > 0) {
        const dx = DP.x - pl.x, dz = DP.z - pl.z, l = Math.hypot(dx, dz);
        if (l > 1e-3) { const d = Math.min(CYC_SPAWN, l); tx = pl.x + dx / l * d; tz = pl.z + dz / l * d; }
      }
      const c = spawnSpellFx(ctx, slot, { kind: 'cyclone', x: tx, y: 0, z: tz, radius: CYC_R * CAST.area, life: CYC_LIFE * CAST.dur, dmg: p.cycloneDmg ?? 12 });
      if (c) { c.n[0] = tx; c.n[1] = tz; c.n[2] = 0; c.tickT = 0.1; }
    }
  },
};

function cycloneAt(ctx: SimCtx, f: FxRt): boolean {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const c = a[k];
    if (!c.alive || c.kind !== 'cyclone' || c.spellId !== f.spellId) continue;
    const dx = c.x - f.x, dz = c.z - f.z, r = c.radius + f.radius;
    if (dx * dx + dz * dz <= r * r) return true;
  }
  return false;
}

registerSpellFx('galeBlade', (ctx, f) => {
  const pl = ctx.player;
  const dt = ctx.dt;
  const x0 = f.x, z0 = f.z;
  const pass = f.data[1];
  const reach = f.n[7];
  if (pass === 0) {
    f.n[3] = Math.min(reach, f.n[3] + OUT_SPEED * f.n[4] * dt);
    const d = f.n[3];
    // spiral: the heading swings out and back (±35°) as the blade travels → wider swept band (≈2× area)
    const a = f.n[2] + (f.data[0] === 1 ? Math.sin((d / reach) * Math.PI) * 0.6 : 0);
    f.x = f.n[0] + Math.sin(a) * d; f.z = f.n[1] + Math.cos(a) * d;
    if (d >= reach) f.data[1] = 1;
  } else if (pass === 1) {
    const back = (f.params?.back ?? 14) * f.n[4];
    const dx = pl.x - f.x, dz = pl.z - f.z, l = Math.hypot(dx, dz);
    const st = back * dt;
    if (l <= Math.max(0.5, st)) {
      f.x = pl.x; f.z = pl.z;
      if (f.params?.orbit) { f.data[1] = 2; f.n[6] = f.age; }
      else { ctx.fx.kill(f); return; }
    } else {
      // spiral blades curve on the way back too
      let ux = dx / l, uz = dz / l;
      if (f.data[0] === 1 && l > 1.5) { const c = Math.cos(0.5), s = Math.sin(0.5); const rx = ux * c + uz * s; uz = -ux * s + uz * c; ux = rx; }
      f.x += ux * st; f.z += uz * st;
    }
  } else {
    const u = (f.age - f.n[6]) / ORBIT_T;
    if (u >= 1) { ctx.fx.kill(f); return; }
    const a = f.n[2] + u * Math.PI * 2;
    f.x = pl.x + Math.sin(a) * ORBIT_R; f.z = pl.z + Math.cos(a) * ORBIT_R;
  }
  const mx = f.x - x0, mz = f.z - z0, ml = Math.hypot(mx, mz);
  if (ml > 1e-4) { f.dx = mx / ml; f.dz = mz / ml; }
  f.power = envelope(f.age, f.life, 0.05, 0);
  const p = f.params;
  // flung by a cyclone: 2× speed, +50 % damage for the rest of the path
  if (p?.cycloneEvery && f.n[4] === 1 && (ctx.tick + f.id) % 3 === 0 && cycloneAt(ctx, f)) { f.n[4] = 2; f.n[5] = 1.5; }
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n > 0) {
    const cur = f.data[1];
    const bit = cur === 0 ? 1 : cur === 1 ? 2 : 4;
    const s = fxSpec(f, (cur === 2 ? (p?.orbitDmg ?? f.dmg) : f.dmg) * f.n[5]);
    s.originX = pl.x; s.originZ = pl.z;
    if (cur === 0) { s.knock = (p?.knock ?? 1.5) * KNOCK_K; s.knockX = f.dx; s.knockZ = f.dz; }
    else if (cur === 2) s.knock = 2 * KNOCK_K;
    const e = ctx.enemies;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const prev = markBits(f, e.id[i], bit);
      if (prev & bit) continue;
      s.status = undefined;
      if (p?.lift && ((bit === 2 && (prev & 1)) || (bit === 1 && (prev & 2)))) { s.status = 'airborne'; s.statusPower = 1; s.statusDur = p.lift; }
      hitEnemy(ctx, i, s);
    }
  }
  if ((ctx.tick + f.id) % 10 === 0) worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth);
});

registerSpellFx('cyclone', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.25, 0.4);
  f.data[0] += ctx.dt * 9;
  // roam toward Densest (re-evaluated every 0.25 s); weather wind adds drift
  f.n[2] -= ctx.dt;
  if (f.n[2] <= 0) {
    f.n[2] = 0.25;
    if (densestPoint(ctx, f.x, f.z, 12, 3, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
  }
  windDrift(ctx, V);
  const dx = f.n[0] - f.x, dz = f.n[1] - f.z, l = Math.hypot(dx, dz);
  if (l > 0.3) { const sp = Math.min(CYC_SPEED, l / ctx.dt); V.x += dx / l * sp; V.z += dz / l * sp; }
  f.x += V.x * ctx.dt; f.z += V.z * ctx.dt;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, CYC_PULL, 0.1);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'airborne'; s.statusPower = 1; s.statusDur = 0.8;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
  worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth);
});

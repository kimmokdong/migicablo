// [W3] galeBlades 바람 칼날 — CASTING MODEL v2 (2026-12-11): sustained × none (가끔, cooldown 12 s after the effect).
// One press: for `dur` s blades whirl around the player. Every 0.25 s each enemy inside `radius` (around the player's
// CURRENT position) may be hit — at most once per `rehit` s per enemy — for dmg × count / 3, knocked `knock` m outward.
// Lv2 longer · Lv3 more damage + Lift: a hit makes the enemy Airborne `lift` s, at most once per enemy per 2.5 s (no
// instant lock) · Lv4 5 blades · Lv5 when the storm ends a Cyclone stays where it ended for `cyclone` s (r2.5, roams
// toward Densest 4 m/s, cycloneDmg per 0.5 s, pull 1.5 m/s, Airborne 0.8 s). Wind world reaction every 0.5 s.
// fx 'galeStorm' (beh 'galeStorm', the SUSTAINED ANCHOR: its life = the effect): x,z = player; radius = whirl radius;
//   data[0] = spin angle (rad), data[1] = blade count. n[0] tick timer, n[1] world reaction timer.
//   Per-enemy memory: hitIds / hitTimes = last damage time; second memory in n-free arrays (LIFT) for the lift lockout.
// fx 'galeBlade' (beh 'galeOrbit', visual only, no damage): blades orbiting the player at the whirl radius; dx,dz =
//   tangent; radius 0.6; data[0] = blade index, data[1] = blade count; same life as the storm.
// fx 'cyclone': radius = hit radius; data[0] spin angle. n[0..1] roam target, n[2] retarget timer.
import type { SimCtx } from '../../ctx';
import { FX_HIT_MEMORY, fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { applyPull } from '../../statuses';
import { densestPoint, queryCapsule, queryCircle } from '../../spatial';
import { windDrift, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx } from '../common';

// own query buffer: nested hitEnemy → death rules may use common.Q
const Q = new Int32Array(2048);

const TICK = 0.25;
const SPIN = 7;                         // rad/s
const KNOCK_K = 2.5;                    // metres → impulse (m/s)
const LIFT_LOCK = 2.5;                  // s between two lifts of the same enemy
const CYC_R = 2.5, CYC_SPEED = 4, CYC_PULL = 1.5;
const DP = { x: 0, z: 0 };

/** 서로 다른 전투의 이펙트 번호가 같아도 띄우기 제한 시간을 공유하지 않는다. */
const LIFT = new WeakMap<FxRt, { ids: Int32Array; t: Float32Array; n: number }>();
function liftOk(f: FxRt, id: number, now: number): boolean {
  let m = LIFT.get(f);
  if (!m) { m = { ids: new Int32Array(FX_HIT_MEMORY), t: new Float32Array(FX_HIT_MEMORY), n: 0 }; LIFT.set(f, m); }
  const n = Math.min(m.n, FX_HIT_MEMORY);
  for (let k = 0; k < n; k++) if (m.ids[k] === id) { if (now - m.t[k] < LIFT_LOCK) return false; m.t[k] = now; return true; }
  const s = m.n % FX_HIT_MEMORY; m.ids[s] = id; m.t[s] = now; m.n++;
  return true;
}

export const galeBlades: SpellBehaviour = {
  kind: 'galeBlades',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const count = (p.count ?? 3);
    const life = (p.dur ?? 6) * CAST.dur;
    const scale = slot.id === 'eyeOfStorm' ? Math.sqrt(CAST.area) : CAST.area;
    const r = (p.radius ?? 3.2) * scale;
    const f = spawnSpellFx(ctx, slot, {
      kind: 'galeStorm', beh: 'galeStorm', x: pl.x, y: 0.9, z: pl.z, radius: r, life, dmg: p.dmg * count / 3,
      hitEvery: p.rehit ?? 0.5, phase: 1,
    });
    if (!f) return;
    LIFT.delete(f); // 풀에서 재사용된 이펙트
    f.data[1] = count; f.n[0] = 0; f.n[1] = 0; f.n[3] = r; f.n[5] = scale; f.n[4] = (p.throwEvery ?? 0) * 0.5;
    for (let k = 0; k < count; k++) {
      const b = spawnChildFx(ctx, f, { kind: 'galeBlade', beh: 'galeOrbit', x: pl.x, y: 1, z: pl.z, radius: 0.6, life, dmg: 0 });
      if (b) { b.data[0] = k; b.data[1] = count; b.targetId = f.id; }
    }
  },
};

registerSpellFx('galeStorm', (ctx, f) => {
  const pl = ctx.player;
  const p = f.params;
  f.x = pl.x; f.z = pl.z;
  f.data[0] += SPIN * ctx.dt;
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  // M3 eyeOfStorm: the storm grows over its life (`grow` = extra radius fraction at the end) and throws `throwN` blades
  // outward in all directions every `throwEvery` s. Base galeBlades rows have neither key.
  if (p?.grow && f.n[3] > 0) f.radius = f.n[3] * (1 + p.grow * Math.min(1, f.age / f.life));
  if (p?.throwEvery) {
    f.n[4] -= ctx.dt;
    if (f.n[4] <= 0) { f.n[4] += p.throwEvery; throwBlades(ctx, f, p); }
  }
  // Lv5: a cyclone stays where the storm ends
  if (f.age + ctx.dt >= f.life && p?.cyclone && f.n[2] === 0) {
    f.n[2] = 1;
    const c = spawnChildFx(ctx, f, { kind: 'cyclone', x: f.x, y: 0, z: f.z, radius: CYC_R * CAST.area, life: p.cyclone * CAST.dur, dmg: p.cycloneDmg ?? 12 });
    if (c) { c.n[0] = f.x; c.n[1] = f.z; c.n[2] = 0; c.tickT = 0.1; }
    LIFT.delete(f);
  }
  f.n[1] -= ctx.dt;
  if (f.n[1] <= 0) { f.n[1] += 0.5; worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth); }
  f.n[0] -= ctx.dt;
  if (f.n[0] > 0) return;
  f.n[0] += TICK;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const s = fxSpec(f);
  s.originX = f.x; s.originZ = f.z;
  s.knock = (p?.knock ?? 1.2) * KNOCK_K;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    // per-enemy rate limit (hitEvery = rehit)
    if (!canHit(f, e.id[i], ctx.time)) continue;
    s.status = undefined;
    if (p?.lift && (e.flags[i] & EF.Boss) === 0 && liftOk(f, e.id[i], ctx.time)) { s.status = 'airborne'; s.statusPower = 1; s.statusDur = p.lift; }
    hitEnemy(ctx, i, s);
  }
});

const BLADE_SPEED = 14;
function throwBlades(ctx: SimCtx, f: FxRt, p: Readonly<Record<string, number>>): void {
  const n = (p.throwN ?? 6);
  const off = f.data[0];
  const range = p.throwRange ?? 9;
  for (let k = 0; k < n; k++) {
    const a = off + k * (Math.PI * 2 / n);
    const dx = Math.sin(a), dz = Math.cos(a);
    const b = spawnChildFx(ctx, f, {
      kind: 'stormBlade', beh: 'stormBlade', x: f.x + dx * f.radius * 0.8 / f.n[5], y: 1, z: f.z + dz * f.radius * 0.8 / f.n[5], dx, dz,
      radius: 0.5, length: 1.2, life: range / BLADE_SPEED, dmg: p.throwDmg ?? 10, pierce: p.throwPierce ?? 2, hitEvery: 0,
    });
    if (b) b.n[0] = BLADE_SPEED;
  }
}

/** M3 thrown storm blade: flies straight out, hits each enemy once (pierce), knocks it outward, wind world reaction. */
registerSpellFx('stormBlade', (ctx, f) => {
  const x0 = f.x, z0 = f.z;
  f.x += f.dx * f.n[0] * ctx.dt; f.z += f.dz * f.n[0] * ctx.dt;
  f.power = envelope(f.age, f.life, 0, 0.1);
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const s = fxSpec(f);
  s.knock = KNOCK_K; s.knockX = f.dx; s.knockZ = f.dz;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
    hitEnemy(ctx, i, s);
    if (f.pierce-- <= 0) { worldReaction(ctx, f.x, f.z, 1, 'wind', f.depth); ctx.fx.kill(f); return; }
  }
});

function canHit(f: FxRt, id: number, now: number): boolean {
  const n = f.hitN < FX_HIT_MEMORY ? f.hitN : FX_HIT_MEMORY;
  for (let k = 0; k < n; k++) {
    if (f.hitIds[k] === id) {
      if (now - f.hitTimes[k] >= f.hitEvery) { f.hitTimes[k] = now; return true; }
      return false;
    }
  }
  const s = f.hitN % FX_HIT_MEMORY;
  f.hitIds[s] = id; f.hitTimes[s] = now; f.hitN++;
  return true;
}

/** Visual blades orbiting the player at the storm radius (no damage; the storm does the hitting). */
registerSpellFx('galeOrbit', (ctx, f) => {
  const pl = ctx.player;
  let storm: FxRt | null = null;
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].id === f.targetId) { storm = a[k]; break; }
  if (!storm) { ctx.fx.kill(f); return; }
  const ang = storm.data[0] + f.data[0] * (Math.PI * 2 / Math.max(1, f.data[1]));
  const r = storm.radius * 0.85;
  const x = pl.x + Math.sin(ang) * r, z = pl.z + Math.cos(ang) * r;
  const mx = x - f.x, mz = z - f.z, ml = Math.hypot(mx, mz);
  if (ml > 1e-4) { f.dx = mx / ml; f.dz = mz / ml; }
  f.x = x; f.z = z;
  f.power = storm.power;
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

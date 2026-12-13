// CASTING MODEL v2 (2026-12-11): sustained × point (가끔). Thrown at the aim point; pull `life` 3 s → implosion. The
// 'gravityWell' fx is the sustained anchor: the 8 s cooldown starts when the last well of the cast ends. Behaviour as below.
// [W3] gravityWell 중력장 — SPELL_DATABASE §1.10. Thrown singularity (0.5 s) onto Densest(5) → pull zone (radius × weather
// gravityRadius, `pull` m/s via applyPull: elite/mini-boss/boss scaling + Grounded) for `life` s with tickDmg per 0.5 s
// → implosion (r implR × weather implosionRadius): dmg + perEnemy per enemy inside (bonus ≤ +100 %), heavy, Grounded 1 s.
// Hits floaters fully. Lv2 pull r6, implosion r3 · Lv3 Debris: the implosion throws `debris` shards outward (6 m,
// debrisDmg, pierce 2, Stagger) · Lv4 2 wells [+N]; wells ≤ 10 m apart are tethered (enemies ≤ 1 m from the line take
// tetherDps; −50 % via the 'slow' status) · Lv5 a repulse wave r6 0.4 s after the implosion
// (knockback 4 m, Stagger); implosion hits are Crushed (`crush` s, +20 % taken).
// Gravity resonance: pulled enemies touching another take 10 (boosted 20) per tick (≤ 5 per pull); floaters within 6 m
// are Grounded for good (re-applied every tick).
// fx 'gravityWell': phase 0 thrown, 1 pull, 2 implode, 3 repulse. radius = pull radius; data[0] = implosion radius,
//   data[1] = repulse radius (0 = none). n[0..1] landing point, n[2..3] throw origin, n[4] implode time, n[5] repulsed flag.
// fx 'debrisShard': projectile outward (dx,dz), radius 0.35, pierce = remaining extra targets.
// fx 'wellTether': capsule between two wells: x,z = well A, dx,dz unit dir to well B, length = distance, radius 1.
import type { SimCtx } from '../../ctx';
import { fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { applyPull, applyStatus } from '../../statuses';
import { queryCapsule, queryCircle } from '../../spatial';
import { RESONANCE } from '../../../data/environment';
import { resonanceFactor, weatherMul, worldReaction } from '../../environment';
import { CAST, splitPower, fxSpec, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const THROW_T = 0.5, IMPLODE_T = 0.3, REPULSE_DELAY = 0.4, REPULSE_T = 0.3;
const DEBRIS_RANGE = 6, DEBRIS_SPEED = 16, DEBRIS_PIERCE = 2;
const TETHER_MAX = 10, TETHER_W = 1;
const KNOCK_K = 2.5;
const SECOND_MIN = 6;
const Q = new Int32Array(2048);
const QC = new Int32Array(2048);
const DP = { x: 0, z: 0 };
const ORBIT_SPIN = 3, ORBIT_REHIT = 0.5;

function densestAway(ctx: SimCtx, px: number, pz: number, range: number, r: number, ax: number, az: number, minD: number, out: { x: number; z: number }): boolean {
  const e = ctx.enemies;
  const n = queryCircle(ctx, px, pz, range, Q);
  const step = Math.max(1, Math.floor(n / 24));
  let best = -1, bc = 0;
  for (let j = 0; j < n; j += step) {
    const i = Q[j];
    const dx = e.x[i] - ax, dz = e.z[i] - az;
    if (dx * dx + dz * dz < minD * minD) continue;
    const c = queryCircle(ctx, e.x[i], e.z[i], r, QC);
    if (c > bc) { bc = c; best = i; }
  }
  if (best < 0) return false;
  out.x = e.x[best]; out.z = e.z[best];
  return true;
}

export const gravityWell: SpellBehaviour = {
  kind: 'gravityWell',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + CAST.extra;
    const r = (p.radius ?? 5) * CAST.area * weatherMul(ctx, 'gravityRadius');
    const ir = (p.implR ?? 2.5) * CAST.area * weatherMul(ctx, 'implosionRadius');
    const life = (p.life ?? 2.5) * CAST.dur;
    const tail = IMPLODE_T + (p.repulse ? REPULSE_DELAY + REPULSE_T : 0);
    const wells: FxRt[] = [];
    for (let k = 0; k < n; k++) {
      let x = t.x, z = t.z;
      if (k > 0) {
        if (densestAway(ctx, pl.x, pl.z, CAST.range, p.dr ?? 5, t.x, t.z, SECOND_MIN, DP)) { x = DP.x; z = DP.z; }
        else { const s = k % 2 ? 1 : -1; x = t.x + t.dz * SECOND_MIN * s; z = t.z - t.dx * SECOND_MIN * s; }
      }
      const f = spawnSpellFx(ctx, slot, {
        splitPower: splitPower(ctx, k, n, 0.4),
        kind: 'gravityWell', x: pl.x, y: 1.2, z: pl.z, radius: r, life: THROW_T + life + tail, dmg: p.dmg, phase: 0,
      });
      if (!f) continue;
      f.n[0] = x; f.n[1] = z; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = THROW_T + life; f.n[5] = 0;
      f.data[0] = ir; f.data[1] = p.repulse ? p.repulse * CAST.area : 0;
      f.tickT = 0.5;
      wells.push(f);
      // M3 singularity: `orbit` debris pieces circle the well (r `orbitR`) while it pulls, hitting what they pass
      for (let o = 0; o < (p.orbit ?? 0); o++) {
        const d = spawnChildFx(ctx, f, {
          kind: 'debrisShard', beh: 'orbitDebris', x: pl.x, y: 1, z: pl.z, radius: 0.45, life: f.life, dmg: p.orbitDmg ?? 8,
          hitEvery: ORBIT_REHIT, pierce: DEBRIS_PIERCE,
        });
        if (d) { d.targetId = f.id; d.data[0] = o * (Math.PI * 2 / p.orbit!); d.data[1] = (p.orbitR ?? 3.5) * CAST.area; }
      }
    }
    // Lv4 tethers between wells ≤ 10 m apart (active while pulling)
    if (p.tether && wells.length >= 2) {
      for (let a = 0; a + 1 < wells.length; a++) {
        const A = wells[a], B = wells[a + 1];
        const dx = B.n[0] - A.n[0], dz = B.n[1] - A.n[1], l = Math.hypot(dx, dz);
        if (l > TETHER_MAX || l < 0.5) continue;
        const tf = spawnChildFx(ctx, A, {
          kind: 'wellTether', x: A.n[0], y: 0.6, z: A.n[1], dx: dx / l, dz: dz / l, length: l, radius: TETHER_W,
          life: THROW_T + life, dmg: (p.tetherDps ?? 6) * 0.5,
        });
        if (tf) tf.tickT = THROW_T + 0.5;
      }
    }
  },
};

function implode(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const r = f.data[0];
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, r, Q);
  let alive = 0;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) alive++;
  const bonus = Math.min(f.dmg, (p?.perEnemy ?? 2) * alive);
  ctx.events.push({ t: 'burst', kind: 'gravityImplode', x: f.x, y: f.y, z: f.z, radius: r, elements: f.elements, power: Math.min(1, 0.5 + alive / 16) });
  const s = fxSpec(f, f.dmg + bonus);
  s.heavy = true; s.status = 'grounded'; s.statusPower = 1; s.statusDur = 1;
  if (p?.crush) { s.status2 = 'crush'; s.status2Power = 0.2; s.status2Dur = p.crush; }
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
  worldReaction(ctx, f.x, f.z, f.radius, 'gravity', f.depth, true);
  // Lv3 debris
  const nd = p?.debris ?? 0;
  for (let k = 0; k < nd; k++) {
    const a = (k + 0.5) * (Math.PI * 2 / nd) + f.seed * Math.PI;
    const dx = Math.sin(a), dz = Math.cos(a);
    const c = spawnChildFx(ctx, f, {
      kind: 'debrisShard', x: f.x, y: 0.8, z: f.z, dx, dz, radius: 0.35, life: DEBRIS_RANGE / DEBRIS_SPEED,
      dmg: p?.debrisDmg ?? 10, pierce: DEBRIS_PIERCE,
    });
    if (c) { c.vx = dx * DEBRIS_SPEED; c.vz = dz * DEBRIS_SPEED; }
  }
}

function repulse(ctx: SimCtx, f: FxRt): void {
  const r = f.data[1];
  const e = ctx.enemies;
  ctx.events.push({ t: 'burst', kind: 'gravityRepulse', x: f.x, y: f.y, z: f.z, radius: r, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, r, Q);
  const km = 4 * KNOCK_K * weatherMul(ctx, 'knock');
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || e.ally[i]) continue;
    if ((e.flags[i] & EF.Boss) === 0) {
      let dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
      if (l > 1e-3) { dx /= l; dz /= l; } else { dx = 0; dz = 1; }
      const m = (e.elite[i] === 1 ? 0.33 : e.elite[i] === 2 ? 0.15 : 1) / Math.max(0.25, e.mass[i] || 1);
      e.kx[i] += dx * km * m; e.kz[i] += dz * km * m;
    }
    applyStatus(ctx, i, 'stagger', 1, 0.4, f.depth);
  }
}

registerSpellFx('gravityWell', (ctx, f) => {
  const p = f.params;
  if (f.phase === 0) {
    const u = Math.min(1, f.age / THROW_T);
    f.x = f.n[2] + (f.n[0] - f.n[2]) * u; f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
    f.n[Y_OFF] = 1.2 + 2.5 * 4 * u * (1 - u);
    f.power = 0.4;
    if (u >= 1) { f.phase = 1; f.n[Y_OFF] = 1; f.x = f.n[0]; f.z = f.n[1]; }
    return;
  }
  if (f.phase === 1) {
    f.power = envelope(f.age - THROW_T, f.n[4] - THROW_T, 0.2, 0);
    const e = ctx.enemies;
    const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
    const str = p?.pull ?? 3;
    for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, str, 0.12);
    f.tickT -= ctx.dt;
    if (f.tickT <= 0) {
      f.tickT += 0.5;
      const s = fxSpec(f, p?.tickDmg ?? 2);
      s.noCrit = true;
      for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
      const rf = resonanceFactor(ctx, 'gravity');
      if (rf > 0) resonanceTick(ctx, f, rf);
    }
    if (f.age >= f.n[4]) { f.phase = 2; f.n[Y_OFF] = 0.8; implode(ctx, f); }
    return;
  }
  if (f.phase === 2) {
    f.power = 1 - Math.min(1, (f.age - f.n[4]) / IMPLODE_T);
    if (f.data[1] > 0 && f.n[5] === 0 && f.age >= f.n[4] + REPULSE_DELAY) { f.phase = 3; f.n[5] = 1; repulse(ctx, f); }
    return;
  }
  f.power = envelope(f.age - f.n[4] - REPULSE_DELAY, REPULSE_T, 0, REPULSE_T);
});

/** Gravity resonance: collision damage between pulled enemies; floaters within 6 m are permanently Grounded. */
function resonanceTick(ctx: SimCtx, f: FxRt, rf: number): void {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, Math.max(f.radius, RESONANCE.gravity.groundedRange), Q);
  const s = fxSpec(f, rf >= 2 ? 20 : 10);
  s.noCrit = true;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if ((e.flags[i] & EF.Floating) !== 0) applyStatus(ctx, i, 'grounded', 1, 60, f.depth);
    if (e.pullT[i] <= 0) continue;
    // touching another pulled enemy → collision (≤ 1 per tick, ≤ 5 ticks per pull)
    const m = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] * 2 + 0.1, QC);
    for (let k = 0; k < m; k++) {
      const o = QC[k];
      if (o !== i && e.pullT[o] > 0) { hitEnemy(ctx, i, s); break; }
    }
  }
}

registerSpellFx('debrisShard', (ctx, f) => {
  const x0 = f.x, z0 = f.z;
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  f.n[Y_OFF] = 0.8;
  f.power = envelope(f.age, f.life, 0, 0.1);
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const s = fxSpec(f);
  s.status = 'stagger'; s.statusPower = 1; s.statusDur = 0.4; s.knock = 2; s.knockX = f.dx; s.knockZ = f.dz;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || !onceHit(f, e.id[i])) continue;
    hitEnemy(ctx, i, s);
    if (f.pierce-- <= 0) { ctx.fx.kill(f); return; }
  }
});

/** M3 singularity orbiting debris. data[0] = angle (rad), data[1] = orbit radius. Rides the thrown well, circles it while
 *  it pulls (hits each enemy at most every 0.5 s); when the well implodes it is flung outward as a 'debrisShard'
 *  projectile (Lv3 `fling`) or vanishes. */
registerSpellFx('orbitDebris', (ctx, f) => {
  const a = ctx.fx.active;
  let w: FxRt | null = null;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].id === f.targetId) { w = a[k]; break; }
  if (!w || w.phase >= 2) {
    if (w && f.params?.fling) {
      const dx = Math.sin(f.data[0]), dz = Math.cos(f.data[0]);
      f.beh = 'debrisShard'; f.dx = dx; f.dz = dz; f.vx = dx * DEBRIS_SPEED; f.vz = dz * DEBRIS_SPEED;
      f.life = f.age + DEBRIS_RANGE / DEBRIS_SPEED; f.hitN = 0; f.dmg = f.params.debrisDmg ?? f.dmg;
      return;
    }
    ctx.fx.kill(f); return;
  }
  f.power = w.power;
  if (w.phase === 0) { f.x = w.x; f.z = w.z; f.n[Y_OFF] = 1.2; return; }
  f.data[0] += ORBIT_SPIN * ctx.dt;
  const x0 = f.x, z0 = f.z;
  f.x = w.x + Math.sin(f.data[0]) * f.data[1]; f.z = w.z + Math.cos(f.data[0]) * f.data[1];
  f.dx = Math.cos(f.data[0]); f.dz = -Math.sin(f.data[0]);
  f.n[Y_OFF] = 1;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const s = fxSpec(f);
  s.noCrit = true; s.knock = 1; s.knockX = f.dx; s.knockZ = f.dz;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] === EnemyState.Alive && fxCanHit(f, e.id[i], ctx.time)) hitEnemy(ctx, i, s);
  }
});

registerSpellFx('wellTether', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.6, 0.2);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'slow'; s.statusPower = 0.5; s.statusDur = 0.6;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
});

function onceHit(f: FxRt, id: number): boolean {
  const n = f.hitN < f.hitIds.length ? f.hitN : f.hitIds.length;
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) return false;
  f.hitIds[f.hitN % f.hitIds.length] = id; f.hitN++;
  return true;
}

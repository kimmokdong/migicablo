// [W3] emSingularity 전자기 특이점 (Lightning 70 / Gravity 30, SPELL_DATABASE §3 #6) — tether network + yank-discharge.
// A stationary Magnetic Core on Densest(5) tethers the nearest untethered enemy within `reach` every 0.25 s (max
// `tethers`, 마력 폭풍 +4). Tethered: dmg per 0.25 s + Shock, reeled toward the core at `reel` m/s (Grounded; 저중력
// +50 %). Each tether line burns non-tethered enemies it touches (w0.6, lineDmg per 0.25 s). After `flip` s the
// polarity flips: tethered enemies are yanked in (0.3 s) and the core Discharges r3 (discharge + perTether each, cap
// perCap; Shock + Stagger); every snapped tether arcs once (snap) to a neighbour ≤ 4 m. F2: second-order tethers
// (tethered enemies tether their nearest neighbour ≤ 4 m, max 16). F3: Magnetar — the core stays `magnetar` s, pulling
// r8 and absorbing enemy projectiles within r3.
// fx 'emSingularity': radius = tether reach, length = discharge radius; phase 1 tethering, 2 yank, 3 magnetar;
//   data[0] = tether count, data[1] = discharge flash 0..1; n[0] attach timer, n[1] state timer, n[2] tether count.
// chain events: 'emTether' (pairs anchor → enemy, every 0.25 s), 'emSnap' (snap arcs). burst 'emDischarge'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { fxCanHit } from '../../fx';
import { resolveEnemy } from '../../enemyStore';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull } from '../../statuses';
import { queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const MAX_T = 20;
const YANK_T = 0.3;
const DISCHARGE_R = 3;
/** Tether tables per fx id (allocated at cast; at most a few alive). ids[k] = enemy id, par[k] = parent tether (−1 core). */
interface Tethers { ids: Int32Array; par: Int32Array; hint: Int32Array }
const TETHERS = new Map<number, Tethers>();
const POOL: Tethers[] = [];

export const emSingularity: SpellBehaviour = {
  kind: 'emSingularity',
  cast(ctx, slot, p, t) {
    const extra = (p.magnetar ?? 0);
    const f = spawnSpellFx(ctx, slot, { kind: 'emSingularity', x: t.x, y: 1.2, z: t.z, radius: p.reach * CAST.area, length: DISCHARGE_R * CAST.area, life: p.flip + YANK_T + extra + 0.35, dmg: p.dmg, phase: 1, hitEvery: 0.25 });
    if (!f) return;
    const tb = POOL.pop() ?? { ids: new Int32Array(MAX_T).fill(-1), par: new Int32Array(MAX_T).fill(-1), hint: new Int32Array(MAX_T).fill(-1) };
    TETHERS.set(f.id, tb);
    f.n[0] = 0; f.n[1] = 0; f.n[2] = 0;
    f.tickT = 0.25;
  },
};

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const L: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

function maxTethers(ctx: SimCtx, f: FxRt): number {
  const p = f.params;
  let m = (p?.tethers ?? 8) + (ctx.env?.weather === 'manaStorm' ? 4 : 0);
  if (p?.second) m = Math.max(m, 16);
  return Math.min(MAX_T, m);
}
function isTethered(ctx: SimCtx, tb: Tethers, n: number, idx: number): boolean {
  const id = ctx.enemies.id[idx];
  for (let k = 0; k < n; k++) if (tb.ids[k] === id) return true;
  return false;
}
/** Resolve enemy index of tether k (−1 if gone). `hint` caches the last index per tether. */
function idxOf(ctx: SimCtx, tb: Tethers, k: number): number {
  const id = tb.ids[k];
  if (id < 0) return -1;
  const e = ctx.enemies;
  const i = resolveEnemy(e, id, tb.hint[k]);
  if (i < 0 || e.state[i] !== EnemyState.Alive) return -1;
  tb.hint[k] = i;
  return i;
}

function nearestUntethered(ctx: SimCtx, tb: Tethers, n: number, x: number, z: number, r: number): number {
  const e = ctx.enemies;
  const m = queryCircle(ctx, x, z, r, Q2);
  let best = -1, bd = Infinity;
  for (let j = 0; j < m; j++) {
    const i = Q2[j];
    if (e.state[i] !== EnemyState.Alive || isTethered(ctx, tb, n, i)) continue;
    const dx = e.x[i] - x, dz = e.z[i] - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function attach(ctx: SimCtx, f: FxRt, tb: Tethers): void {
  let n = f.n[2];
  const cap = maxTethers(ctx, f);
  const primaryCap = Math.min(cap, (f.params?.tethers ?? 8) + (ctx.env?.weather === 'manaStorm' ? 4 : 0));
  // one primary tether from the core
  let prim = 0;
  for (let k = 0; k < n; k++) if (tb.par[k] < 0) prim++;
  if (n < cap && prim < primaryCap) {
    const i = nearestUntethered(ctx, tb, n, f.x, f.z, f.radius);
    if (i >= 0) { tb.ids[n] = ctx.enemies.id[i]; tb.par[n] = -1; tb.hint[n] = i; n++; }
  }
  // F2: one second-order tether per primary without a child
  if (f.params?.second) {
    const e = ctx.enemies;
    const n0 = n;
    for (let k = 0; k < n0 && n < cap; k++) {
      if (tb.par[k] >= 0) continue;
      let hasChild = false;
      for (let c = 0; c < n; c++) if (tb.par[c] === k) { hasChild = true; break; }
      if (hasChild) continue;
      const pi = idxOf(ctx, tb, k);
      if (pi < 0) continue;
      const i = nearestUntethered(ctx, tb, n, e.x[pi], e.z[pi], 4);
      if (i >= 0) { tb.ids[n] = e.id[i]; tb.par[n] = k; tb.hint[n] = i; n++; }
    }
  }
  f.n[2] = n; f.data[0] = n;
}

function tick(ctx: SimCtx, f: FxRt, tb: Tethers): void {
  const e = ctx.enemies;
  const n = f.n[2];
  const p = f.params;
  const reel = (p?.reel ?? 2) * (ctx.env?.weather === 'lowGravity' ? 1.5 : 1);
  const cy = gy(ctx, f.x, f.z) + 1.2;
  const pts: number[] = [];
  Object.assign(S, fxSpec(f));
  S.status = 'shock'; S.statusPower = 1; S.statusDur = 3; S.chain = true;
  Object.assign(L, fxSpec(f, p?.lineDmg ?? 20));
  L.status = 'shock'; L.statusPower = 1; L.statusDur = 3; L.noCrit = true;
  for (let k = 0; k < n; k++) {
    const i = idxOf(ctx, tb, k);
    if (i < 0) continue;
    const par = tb.par[k];
    const pi = par >= 0 ? idxOf(ctx, tb, par) : -1;
    const ax = pi >= 0 ? e.x[pi] : f.x, az = pi >= 0 ? e.z[pi] : f.z, ay = pi >= 0 ? e.y[pi] + 1 : cy;
    pts.push(ax, ay, az, e.x[i], e.y[i] + 1, e.z[i]);
    applyPull(ctx, i, f.x, f.z, reel, 0.3);
    // line contact (non-tethered enemies touching the tether)
    const m = queryCapsule(ctx, ax, az, e.x[i], e.z[i], 0.3, Q);
    for (let j = 0; j < m; j++) {
      const t = Q[j];
      if (t === i || t === pi || e.state[t] !== EnemyState.Alive || isTethered(ctx, tb, n, t)) continue;
      if (fxCanHit(f, e.id[t], ctx.time)) hitEnemy(ctx, t, L);
    }
    hitEnemy(ctx, i, S);
  }
  if (pts.length) ctx.events.push({ t: 'chain', kind: 'emTether', points: pts, elements: f.elements, power: Math.min(1, 0.4 + n / 12) });
}

function discharge(ctx: SimCtx, f: FxRt, tb: Tethers): void {
  const e = ctx.enemies;
  const p = f.params;
  const n = f.n[2];
  let alive = 0;
  for (let k = 0; k < n; k++) if (idxOf(ctx, tb, k) >= 0) alive++;
  const bonus = Math.min(p?.perCap ?? 120, (p?.perTether ?? 12) * alive);
  const cy = gy(ctx, f.x, f.z) + 1.2;
  f.data[1] = 1;
  ctx.events.push({ t: 'burst', kind: 'emDischarge', x: f.x, y: cy, z: f.z, radius: f.length, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, (p?.discharge ?? 40) + bonus));
  S.status = 'shock'; S.statusPower = 1; S.statusDur = 3; S.status2 = 'stagger'; S.status2Power = 1; S.status2Dur = 0.4;
  S.heavy = true; S.originX = f.x; S.originZ = f.z;
  const m = queryCircle(ctx, f.x, f.z, f.length, Q);
  for (let j = 0; j < m; j++) hitEnemy(ctx, Q[j], S);
  // snapped tethers arc once to a non-tethered neighbour ≤ 4 m
  Object.assign(L, fxSpec(f, p?.snap ?? 30));
  L.chain = true; L.noCrit = true; L.status = 'shock'; L.statusPower = 1; L.statusDur = 3;
  const pts: number[] = [];
  for (let k = 0; k < n; k++) {
    const i = idxOf(ctx, tb, k);
    if (i < 0) continue;
    const t = nearestUntethered(ctx, tb, n, e.x[i], e.z[i], 4);
    if (t < 0) continue;
    pts.push(e.x[i], e.y[i] + 1, e.z[i], e.x[t], e.y[t] + 1, e.z[t]);
    hitEnemy(ctx, t, L);
  }
  if (pts.length) ctx.events.push({ t: 'chain', kind: 'emSnap', points: pts, elements: f.elements, power: 0.8 });
  worldReaction(ctx, f.x, f.z, f.length, 'lightning', f.depth);
  worldReaction(ctx, f.x, f.z, f.length, 'gravity', f.depth, true);
  f.n[2] = 0; f.data[0] = 0;
  tb.ids.fill(-1); tb.par.fill(-1);
}

function release(f: FxRt): void {
  const tb = TETHERS.get(f.id);
  if (!tb) return;
  TETHERS.delete(f.id);
  tb.ids.fill(-1); tb.par.fill(-1); tb.hint.fill(-1);
  POOL.push(tb);
}

registerSpellFx('emSingularity', (ctx, f) => {
  const tb = TETHERS.get(f.id);
  if (!tb) { ctx.fx.kill(f); return; }
  const p = f.params;
  const dt = ctx.dt;
  if (f.data[1] > 0) f.data[1] = Math.max(0, f.data[1] - dt * 3);
  f.n[1] += dt;
  if (f.age + dt >= f.life) { release(f); return; }
  const flip = p?.flip ?? 3;
  if (f.phase === 1) {
    f.power = envelope(f.age, f.life, 0.25, 0);
    f.n[0] -= dt;
    if (f.n[0] <= 0) { f.n[0] += 0.25; attach(ctx, f, tb); if (f.n[2] > 0) worldReaction(ctx, f.x, f.z, f.radius, 'gravity', f.depth); }
    f.tickT -= dt;
    if (f.tickT <= 0) { f.tickT += 0.25; tick(ctx, f, tb); }
    if (f.n[1] >= flip) { f.phase = 2; f.n[1] = 0; }
    return;
  }
  if (f.phase === 2) {
    // yank: strong pull into the core, then discharge
    for (let k = 0; k < f.n[2]; k++) { const i = idxOf(ctx, tb, k); if (i >= 0) applyPull(ctx, i, f.x, f.z, 20, 0.1); }
    if (f.n[1] >= YANK_T) {
      discharge(ctx, f, tb);
      f.n[1] = 0;
      if ((p?.magnetar ?? 0) > 0) f.phase = 3;
      else { f.life = f.age + 0.35; f.phase = 4; }
    }
    return;
  }
  if (f.phase === 3) {
    // magnetar: pull r8 and absorb enemy projectiles within r3
    f.power = 1;
    const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
    for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, 2, 0.1);
    const a = ctx.fx.active;
    if ((ctx.tick & 3) === 0) {
      for (let k = 0; k < a.length; k++) {
        const o = a[k];
        if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;   // projectiles only (never telegraphs/zones/seal fields)
        const dx = o.x - f.x, dz = o.z - f.z;
        if (dx * dx + dz * dz <= 9) ctx.fx.kill(o);
      }
    }
    if (f.n[1] >= (p?.magnetar ?? 2)) { f.life = f.age + 0.35; f.phase = 4; }
    return;
  }
  f.power = envelope(f.age, f.life, 0, 0.35);
});

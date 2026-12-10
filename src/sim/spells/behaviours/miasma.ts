// [W3] miasma 독안개 — SPELL_DATABASE §1.5. Lobbed vial (0.7 s) → impact (r3) → poison cloud (tick 0.5 s, +stacks per
// tick, hits floaters). The cloud drifts 0.6 m/s toward the enemy centroid within 8 m (gale: the weather wind instead)
// and is an env 'poisonCloud' (fire → gas explosion, wind → push, light → burn-off).
// Lv2 r3.6, 2 vials at the two densest clusters ≥ 6 m apart · Lv3 Contagion: enemies dying with ≥ 3 stacks spawn a
// mini-cloud (r1.5, 2.5 s, cap 8 alive) · Lv4 Merge: overlapping clouds merge (r = larger + 0.5 ≤ 5, life = sum of
// remaining ≤ 10 s), stack cap 15 · Lv5 Pulse every 2 s (ring r+1, +2 stacks); on expiry Burst: 3 × stacks, −30 % stacks.
// fx 'miasmaVial': n[0..1] target, n[2..3] start, n[4] flight time, n[5] cloud r, n[6] cloud life.
// fx 'miasmaCloud' / 'miasmaMini' (beh 'miasmaCloud'): radius = cloud r; data[0] stack-pulse timer (0→1 over the
//   2 s pulse period, 0 when no pulse), data[1] merged count; n[0..1] drift velocity, n[2] drift re-eval timer,
//   n[3] pulse timer, n[4] burst done, n[5] mini flag.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { queryCircle } from '../../spatial';
import { addDynamicEnv, windDrift, weatherMul } from '../../environment';
import { applyStatus, registerDeathRule, setStatusSource, statusSourceIndex, STATUS_OVR } from '../../statuses';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const VIAL_T = 0.7;
const IMPACT_R = 3;
const MERGE_MAX_R = 5, MERGE_MAX_LIFE = 10;
const MINI_R = 1.5, MINI_LIFE = 2.5, MINI_CAP = 8;
const PULSE_STACKS = 2, BURST_KEEP = 0.7;
const QM = new Int32Array(2048);
const QS = new Int32Array(2048);
const P2 = { x: 0, z: 0, n: 0 };

/** Densest cluster (most enemies within r of an enemy) among enemies within range of the player that is ≥ minSep from
 *  (ax,az). Samples up to 24 candidates. Result in P2 (n = 0 when none). */
function densestAway(ctx: SimCtx, range: number, r: number, ax: number, az: number, minSep: number): void {
  const e = ctx.enemies, pl = ctx.player;
  const n = queryCircle(ctx, pl.x, pl.z, range, QM);
  P2.n = 0;
  const step = Math.max(1, Math.floor(n / 24));
  for (let j = 0; j < n; j += step) {
    const i = QM[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const dx = e.x[i] - ax, dz = e.z[i] - az;
    if (dx * dx + dz * dz < minSep * minSep) continue;
    const c = queryCircle(ctx, e.x[i], e.z[i], r, QS);
    if (c > P2.n) { P2.n = c; P2.x = e.x[i]; P2.z = e.z[i]; }
  }
}

export const miasma: SpellBehaviour = {
  kind: 'miasma',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + CAST.extra;
    const radius = p.radius * CAST.area * weatherMul(ctx, 'cloudRadius');
    const life = p.life * CAST.dur * weatherMul(ctx, 'cloudLife');
    let px = t.x, pz = t.z;
    for (let k = 0; k < n; k++) {
      let tx = t.x, tz = t.z;
      if (k > 0) {
        densestAway(ctx, CAST.range, p.dr ?? 3, px, pz, 6);
        if (P2.n > 0) { tx = P2.x; tz = P2.z; } else { const a = k * 2.4; tx = t.x + Math.sin(a) * 6; tz = t.z + Math.cos(a) * 6; }
        px = tx; pz = tz;
      }
      const f = spawnSpellFx(ctx, slot, { kind: 'miasmaVial', x: pl.x, y: 1.3, z: pl.z, radius: 0.25, life: VIAL_T + 0.2, dmg: p.dmg });
      if (!f) continue;
      f.n[0] = tx; f.n[1] = tz; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = VIAL_T; f.n[5] = radius; f.n[6] = life;
      const d = Math.hypot(tx - pl.x, tz - pl.z);
      if (d > 1e-4) { f.dx = (tx - pl.x) / d; f.dz = (tz - pl.z) / d; }
    }
  },
};

function land(ctx: SimCtx, v: FxRt): void {
  const p = v.params!;
  ctx.events.push({ t: 'burst', kind: 'miasmaSplash', x: v.x, y: gy(ctx, v.x, v.z) + 0.2, z: v.z, radius: IMPACT_R, elements: v.elements, power: 0.6 });
  const s = fxSpec(v);
  s.groundOnly = false;
  s.status = 'poison'; s.statusPower = p.stacks ?? 1; s.statusDur = 5;
  STATUS_OVR.poisonCap = p.stackCap ?? 0;
  hitCircle(ctx, v.x, v.z, IMPACT_R * CAST.area, s, null);
  STATUS_OVR.poisonCap = 0;
  const c = spawnChildFx(ctx, v, { kind: 'miasmaCloud', beh: 'miasmaCloud', x: v.x, y: 0, z: v.z, radius: v.n[5], life: v.n[6], dmg: 0, hitEvery: 0, phase: 1 });
  if (!c) return;
  addDynamicEnv(ctx, 'poisonCloud', c.x, c.z, c.radius, c.life, c);
}

registerSpellFx('miasmaVial', (ctx, f) => {
  const u = Math.min(1, f.age / f.n[4]);
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u;
  f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.n[Y_OFF] = 1.3 * (1 - u) + 3 * 4 * u * (1 - u);
  if (u >= 1) { land(ctx, f); ctx.fx.kill(f); }
});

/** Lv4 merge: this cloud is absorbed by an older overlapping (> 30 %) cloud of the same spell. */
function tryMerge(ctx: SimCtx, f: FxRt): boolean {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (o === f || !o.alive || o.beh !== 'miasmaCloud' || o.spellId !== f.spellId || o.id > f.id || o.n[5] || f.n[5]) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    const minR = Math.min(o.radius, f.radius);
    // overlap depth along the centre line ≥ 30 % of the smaller cloud's diameter
    if (o.radius + f.radius - d < 0.6 * minR) continue;
    o.radius = Math.min(MERGE_MAX_R, Math.max(o.radius, f.radius) + 0.5);
    const remain = Math.min(MERGE_MAX_LIFE, (o.life - o.age) + (f.life - f.age));
    o.life = o.age + remain;
    o.data[1] += 1;
    ctx.events.push({ t: 'burst', kind: 'miasmaMerge', x: (o.x + f.x) / 2, y: gy(ctx, (o.x + f.x) / 2, (o.z + f.z) / 2) + 0.3, z: (o.z + f.z) / 2, radius: o.radius, elements: f.elements, power: 0.5 });
    f.n[4] = 1;                          // merged away: no expiry burst
    ctx.fx.kill(f);
    return true;
  }
  return false;
}

/** Lv5 expiry burst: enemies inside take burst × their stacks (Poison) and lose 30 % of their stacks. */
function burst(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  if (!p?.burst || f.n[4]) return;
  f.n[4] = 1;
  const e = ctx.enemies;
  ctx.events.push({ t: 'burst', kind: 'miasmaBurst', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, f.radius, QM);
  const s = fxSpec(f);
  s.groundOnly = false; s.noCrit = true;
  for (let j = 0; j < n; j++) {
    const i = QM[j];
    if (e.state[i] !== EnemyState.Alive || e.poisonN[i] <= 0) continue;
    const stacks = e.poisonN[i];
    e.poisonN[i] = Math.floor(stacks * BURST_KEEP);
    s.amount = p.burst * stacks;
    hitEnemy(ctx, i, s);
  }
}

registerSpellFx('miasmaCloud', (ctx, f) => {
  const p = f.params;
  const mini = f.n[5] > 0;
  f.power = envelope(f.age, f.life, 0.3, 0.6);
  // ---- drift: gale → weather wind; else 0.6 m/s toward the enemy centroid within 8 m (re-evaluated every 0.25 s)
  const env = ctx.env;
  if (env && env.weather === 'gale') { windDrift(ctx, V); f.n[0] = V.x; f.n[1] = V.z; }
  else if (!mini) {
    f.n[2] -= ctx.dt;
    if (f.n[2] <= 0) {
      f.n[2] += 0.25;
      const e = ctx.enemies;
      const n = queryCircle(ctx, f.x, f.z, 8, QM);
      let cx = 0, cz = 0, c = 0;
      for (let j = 0; j < n; j++) { const i = QM[j]; if (e.state[i] !== EnemyState.Alive) continue; cx += e.x[i]; cz += e.z[i]; c++; }
      f.n[0] = 0; f.n[1] = 0;
      if (c > 0) {
        const dx = cx / c - f.x, dz = cz / c - f.z, l = Math.hypot(dx, dz);
        if (l > 0.3) { const sp = p?.drift ?? 0.6; f.n[0] = dx / l * sp; f.n[1] = dz / l * sp; }
      }
    }
  }
  f.x += f.n[0] * ctx.dt; f.z += f.n[1] * ctx.dt;
  // ---- Lv5 pulse: every `pulse` s a ring r+1 adds +2 stacks
  if (p?.pulse && !mini) {
    f.n[3] += ctx.dt;
    f.data[0] = f.n[3] / p.pulse;
    if (f.n[3] >= p.pulse) {
      f.n[3] -= p.pulse;
      ctx.events.push({ t: 'burst', kind: 'miasmaPulse', x: f.x, y: gy(ctx, f.x, f.z) + 0.3, z: f.z, radius: f.radius + 1, elements: f.elements, power: 0.6 });
      const n = queryCircle(ctx, f.x, f.z, f.radius + 1, QM);
      STATUS_OVR.poisonCap = p.stackCap ?? 0;
      const prev = setStatusSource(statusSourceIndex(ctx, f.spellId));
      for (let j = 0; j < n; j++) applyStatus(ctx, QM[j], 'poison', PULSE_STACKS, 5, f.depth);
      setStatusSource(prev);
      STATUS_OVR.poisonCap = 0;
    }
  }
  if (f.age + ctx.dt >= f.life) burst(ctx, f);
  // ---- tick: +stacks inside
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.5;
  const n = queryCircle(ctx, f.x, f.z, f.radius, QM);
  STATUS_OVR.poisonCap = p?.stackCap ?? 0;
  const prev = setStatusSource(statusSourceIndex(ctx, f.spellId));
  for (let j = 0; j < n; j++) applyStatus(ctx, QM[j], 'poison', p?.stacks ?? 1, 5, f.depth);
  setStatusSource(prev);
  STATUS_OVR.poisonCap = 0;
  if (p?.merge && !mini) tryMerge(ctx, f);
});

// ---- Lv3 Contagion: enemies dying with ≥ 3 stacks (miasma-sourced) spawn a mini-cloud (cap 8 alive).
registerDeathRule('miasma', (ctx, i, cause, p) => {
  if (cause !== 'poison' || !p.contagion) return;
  const e = ctx.enemies;
  if (e.poisonN[i] < 3) return;
  const a = ctx.fx.active;
  let alive = 0;
  let parent: FxRt | null = null;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || o.beh !== 'miasmaCloud' || o.spellId !== 'miasma') continue;
    if (o.n[5]) alive++; else parent ??= o;
  }
  if (alive >= MINI_CAP) return;
  const x = e.x[i], z = e.z[i];
  const sp = { kind: 'miasmaMini', beh: 'miasmaCloud', x, y: 0, z, radius: MINI_R * CAST.area, life: MINI_LIFE, dmg: 0, hitEvery: 0, phase: 1 };
  const slot = ctx.spells.slots.find(s => s.id === 'miasma');
  const c = parent ? spawnChildFx(ctx, parent, sp) : slot ? spawnSpellFx(ctx, slot, { ...sp, owner: ctx.spells.slots.indexOf(slot) }) : null;
  if (!c) return;
  c.n[5] = 1;
  addDynamicEnv(ctx, 'poisonCloud', x, z, c.radius, c.life, c);
});

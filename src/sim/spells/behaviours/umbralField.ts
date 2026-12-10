// [W3] umbralField 저주의 장 — SPELL_DATABASE §1.9. Curse zone on Densest(3.5) (radius × weather darkRadius), fade-in
// 0.4 s, tick 0.5 s: dmg per tick + Curse (+15 % taken) while inside and `linger` 2 s after; Dark damage to Cursed
// enemies heals 3 % (combat, cap 2 HP/s). Hits floaters.
// Lv2 r4.2, −20 % move speed inside ('slow' status refreshed every tick) · Lv3 Wraiths: enemies dying
// inside release a homing wraith (9 m/s, 3 s, 12 dmg + Curse; cap 6 alive) · Lv4 2 fields [+N] (2nd at the next
// densest ≥ 6 m away) · Lv5 Collapse: on expiry each enemy that was inside ≥ 1 s takes `collapse` (20 %) of all damage it
// received while inside (any source) as Dark (cap 80 + 8/min; elites ×3).
// fx 'umbralField': zone; radius; phase 1 active, 2 collapse (last update). data[0] = collapse flash power.
// fx 'wraith': homing projectile (targetId), radius 0.4, hits once then dies.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { registerDeathRule } from '../../statuses';
import { nearestEnemy, queryCircle } from '../../spatial';
import { weatherMul, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const WRAITH_SPEED = 9, WRAITH_LIFE = 3, WRAITH_DMG = 12, WRAITH_CAP = 6, WRAITH_RANGE = 10;
const SECOND_MIN = 6;
const COLLAPSE_CAP = 80, COLLAPSE_PER_MIN = 8, ELITE_CAP_MUL = 3;
const TRACK_N = 64;
const Q = new Int32Array(2048);
const QC = new Int32Array(2048);

// ---- per-field damage tracking for the Lv5 collapse (pooled; keyed by fx id)
interface Track { n: number; ids: Int32Array; hint: Int32Array; inside: Uint8Array; time: Float32Array; acc: Float32Array; last: Float32Array }
const TRACKS = new Map<number, Track>();
const POOL: Track[] = [];
function track(id: number): Track {
  let t = TRACKS.get(id);
  if (!t) {
    t = POOL.pop() ?? { n: 0, ids: new Int32Array(TRACK_N), hint: new Int32Array(TRACK_N), inside: new Uint8Array(TRACK_N), time: new Float32Array(TRACK_N), acc: new Float32Array(TRACK_N), last: new Float32Array(TRACK_N) };
    t.n = 0;
    TRACKS.set(id, t);
  }
  return t;
}
function release(id: number): void {
  const t = TRACKS.get(id);
  if (t) { TRACKS.delete(id); if (POOL.length < 16) POOL.push(t); }
}

/** Densest point at least `minD` from (ax,az): samples enemies in range, scores neighbours within r. */
const DP = { x: 0, z: 0 };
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

export const umbralField: SpellBehaviour = {
  kind: 'umbralField',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + CAST.extra;
    const r = (p.radius ?? 3.5) * CAST.area * weatherMul(ctx, 'darkRadius');
    let fx0 = t.x, fz0 = t.z;
    for (let k = 0; k < n; k++) {
      let x = t.x, z = t.z;
      if (k > 0) {
        if (!densestAway(ctx, pl.x, pl.z, CAST.range, p.dr ?? 3.5, fx0, fz0, SECOND_MIN * k, DP)) continue;
        x = DP.x; z = DP.z;
      }
      const f = spawnSpellFx(ctx, slot, { kind: 'umbralField', x, y: 0, z, radius: r, life: (p.life ?? 4) * CAST.dur, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      if (k === 0) { fx0 = x; fz0 = z; }
      f.tickT = 0.4;                         // first tick after the fade-in
      if (p.collapse) { if (TRACKS.size > 64) TRACKS.clear(); track(f.id).n = 0; }
      worldReaction(ctx, x, z, f.radius, 'dark', 0);
    }
  },
};

function collapse(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const t = TRACKS.get(f.id);
  if (!p?.collapse || !t) return;
  const e = ctx.enemies;
  const cap = COLLAPSE_CAP + COLLAPSE_PER_MIN * ctx.time / 60;
  ctx.events.push({ t: 'burst', kind: 'umbralCollapse', x: f.x, y: f.y + 0.4, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const s = fxSpec(f, 0);
  s.noCrit = true; s.groundOnly = false;
  for (let k = 0; k < t.n; k++) {
    if (t.time[k] < 1 || t.acc[k] <= 0) continue;
    const i = resolveEnemy(e, t.ids[k], t.hint[k]);
    if (i < 0 || e.state[i] !== EnemyState.Alive) continue;
    s.amount = Math.min(cap * (e.elite[i] > 0 ? ELITE_CAP_MUL : 1), p.collapse * t.acc[k]);
    hitEnemy(ctx, i, s);
  }
  release(f.id);
}

registerSpellFx('umbralField', (ctx, f) => {
  const p = f.params;
  const last = f.age + 1e-9 >= f.life;
  f.power = envelope(f.age, f.life, 0.4, 0.5);
  if (last) { f.phase = 2; f.data[0] = 1; collapse(ctx, f); return; }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  const tick = p?.tick ?? 0.5;
  f.tickT += tick;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  // collapse bookkeeping (before this tick's damage)
  const t = p?.collapse ? TRACKS.get(f.id) : undefined;
  if (t) {
    for (let k = 0; k < t.n; k++) t.inside[k] = (t.inside[k] & 1) << 1;      // bit1 = was inside last tick
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const id = e.id[i], cur = e.hp[i] + e.shield[i];
      let k = 0;
      while (k < t.n && t.ids[k] !== id) k++;
      if (k === t.n) {
        if (t.n >= TRACK_N) continue;
        t.n++; t.ids[k] = id; t.time[k] = 0; t.acc[k] = 0; t.inside[k] = 0; t.last[k] = cur;
      } else if (t.inside[k] & 2) {
        t.acc[k] += Math.max(0, t.last[k] - cur); t.time[k] += tick;
      }
      t.hint[k] = i; t.last[k] = cur; t.inside[k] |= 1;
    }
  }
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'curse'; s.statusPower = p?.curse ?? 0.15; s.statusDur = (p?.linger ?? 2) + tick;
  if (p?.slow) { s.status2 = 'slow'; s.status2Power = p.slow; s.status2Dur = tick + 0.1; }
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
});

// ---- Lv3 wraiths: enemies dying inside a field (any cause) release a homing wraith
let lastWraithKey = -1;
function insideField(ctx: SimCtx, x: number, z: number): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const f = a[k];
    if (!f.alive || f.kind !== 'umbralField' || !f.params?.wraiths) continue;
    const dx = x - f.x, dz = z - f.z;
    if (dx * dx + dz * dz <= f.radius * f.radius) return f;
  }
  return null;
}
registerDeathRule('umbralField', (ctx, i, _cause, params, depth) => {
  if (!params.wraiths || depth > 2) return;
  const e = ctx.enemies;
  const key = e.id[i] * 4096 + (ctx.tick & 4095);
  if (key === lastWraithKey) return;                   // same death reported for 'kill' and 'curse'
  lastWraithKey = key;
  const field = insideField(ctx, e.x[i], e.z[i]);
  if (!field) return;
  let alive = 0;
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].kind === 'wraith' && a[k].spellId === field.spellId) alive++;
  if (alive >= WRAITH_CAP) return;
  const w = ctx.fx.spawn(ctx.rng.combat.next(), {
    kind: 'wraith', beh: 'wraith', spellId: field.spellId, elements: field.elements, level: field.level, tier: field.tier,
    x: e.x[i], y: e.y[i] + 1.1, z: e.z[i], radius: 0.4, life: WRAITH_LIFE, owner: field.owner, ownerId: field.ownerId,
    dmg: WRAITH_DMG, depth: Math.min(2, depth), params: field.params,
  });
  if (w) { w.n[Y_OFF] = 1.1; w.targetId = -1; }
});

registerSpellFx('wraith', (ctx, f) => {
  const e = ctx.enemies;
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0) {
    i = nearestEnemy(ctx, f.x, f.z, WRAITH_RANGE);
    if (i < 0) { f.power = envelope(f.age, f.life, 0.1, 0.3); return; }
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
  const st = WRAITH_SPEED * ctx.dt;
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  f.n[Y_OFF] = 1.1;
  if (l <= st + e.radius[i] * 0.6) {
    if (e.state[i] === EnemyState.Alive) {
      const s = fxSpec(f);
      s.status = 'curse'; s.statusPower = f.params?.curse ?? 0.15; s.statusDur = 2;
      hitEnemy(ctx, i, s);
    }
    ctx.events.push({ t: 'burst', kind: 'wraithHit', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 0.8, elements: f.elements, power: 0.6 });
    ctx.fx.kill(f);
    return;
  }
  f.dx = dx / l; f.dz = dz / l;
  f.x += f.dx * st; f.z += f.dz * st;
});


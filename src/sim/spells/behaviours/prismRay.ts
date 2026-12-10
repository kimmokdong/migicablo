// [W3] prismRay 프리즘 광선 — SPELL_DATABASE §1.8. A beam from the player (length `reach` × weather beamLength, width 0.8,
// chest height) centred on Best line(14, 0.8), sweeping `sweep` over 0.5 s (dmg once per enemy per sweep), then holding
// 0.5 s at the end angle (holdDmg per 0.1 s). Every hit Purges (Light ×2 vs shields in combat).
// Lv2 sweep 70°, 18 m · Lv3 Refraction: once per sweep the beam splits at the first elite/shielded enemy or crystal it
// touches into 2 sub-beams ±30°, 8 m, 50 % · Lv4 Twin Rays: a mirrored beam sweeps the opposite arc · Lv5 the hold
// becomes a Verdict lance on the Strongest in range (1.2 s, verdictDmg per 0.1 s, +5 % per tick, Purge); enemies killed
// by Prism burst into 3 homing prism shards (8 m, 10 dmg). Light resonance: kills refract one 6 m ray at 50 %.
// fx 'prismRay': x,z follow the player; dx,dz = current beam direction; length; radius = half-width.
//   phase 0 sweep, 1 hold, 2 verdict. data[0] start angle, data[1] end angle (yaw rad, 0 = +Z), data[2] sweep t 0..1,
//   data[3..4] refraction point x,z, data[5] refraction count (0/1; sub-beams at beam yaw ±30°, 8 m),
//   data[6] verdict ramp (ticks). n[0] verdict target id, n[1] target idx hint, n[2] hold/verdict tick timer, n[3] 1 = Verdict beam, n[4] full beam length.
// fx 'prismShard': homing shard (targetId), radius 0.3, hits once.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { registerDeathRule } from '../../statuses';
import { nearestEnemy, queryCapsule, queryCircle, strongestEnemy } from '../../spatial';
import { resonanceFactor, weatherMul, worldReactionLine } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const SWEEP_T = 0.5, HOLD_T = 0.5, VERDICT_T = 1.2, TICK = 0.1;
const REFRACT_ANG = Math.PI / 6, REFRACT_LEN = 8, REFRACT_MUL = 0.5;
const SHARD_RANGE = 8, SHARD_DMG = 10, SHARD_SPEED = 14;
const RES_RAY = 6;
const Q = new Int32Array(2048);
const QD = new Int32Array(256);
const RS: HitSpec = { amount: 0, elements: ['light'], spellId: 'prismRay', slot: -1, purge: true, noCrit: true };

export const prismRay: SpellBehaviour = {
  kind: 'prismRay',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const aim = Math.atan2(t.dx, t.dz);
    const sweep = p.sweep ?? 0.698;
    const len = (p.reach ?? 14) * Math.sqrt(CAST.area) * weatherMul(ctx, 'beamLength');
    const tail = p.verdict ? VERDICT_T : (p.hold ?? HOLD_T);
    const beams = p.twin ? 2 : 1;
    for (let k = 0; k < beams; k++) {
      const c = k === 0 ? aim : aim + Math.PI;
      // the twin mirrors the sweep: opposite arc, opposite rotation
      const a0 = k === 0 ? c - sweep / 2 : c + sweep / 2;
      const a1 = k === 0 ? c + sweep / 2 : c - sweep / 2;
      const f = spawnSpellFx(ctx, slot, {
        kind: 'prismRay', x: pl.x, y: 1.3, z: pl.z, dx: Math.sin(a0), dz: Math.cos(a0), radius: (p.width ?? 0.8) * 0.5 * CAST.area,
        length: len, life: (p.sweepT ?? SWEEP_T) + (k === 0 ? tail : (p.hold ?? HOLD_T)), dmg: p.dmg, phase: 0,
      });
      if (!f) continue;
      f.data[0] = a0; f.data[1] = a1; f.data[2] = 0; f.n[0] = -1; f.n[2] = 0;
      f.n[3] = k === 0 && p.verdict ? 1 : 0; f.n[4] = len;     // only the primary beam becomes the Verdict lance
    }
  },
};

function crystalTouched(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number, r: number, out: { x: number; z: number }): boolean {
  const objs = ctx.env?.objs;
  if (!objs) return false;
  const vx = x1 - x0, vz = z1 - z0, l2 = vx * vx + vz * vz;
  for (let k = 0; k < objs.length; k++) {
    const o = objs[k];
    if (!o.alive || o.consumed > 0 || (o.kind !== 'crystal' && o.stateKind !== 'puddleFreeze')) continue;
    let u = l2 > 0 ? ((o.x - x0) * vx + (o.z - z0) * vz) / l2 : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const dx = o.x - (x0 + vx * u), dz = o.z - (z0 + vz * u), rr = r + o.r;
    if (dx * dx + dz * dz <= rr * rr) { out.x = o.x; out.z = o.z; return true; }
  }
  return false;
}

const CP = { x: 0, z: 0 };

function refract(ctx: SimCtx, f: FxRt, x: number, z: number): void {
  f.data[3] = x; f.data[4] = z; f.data[5] = 1;
  const base = Math.atan2(f.dx, f.dz);
  const s = fxSpec(f, f.dmg * REFRACT_MUL);
  s.purge = true; s.status = 'purge'; s.originX = x; s.originZ = z;
  const e = ctx.enemies;
  for (let k = -1; k <= 1; k += 2) {
    const a = base + k * REFRACT_ANG;
    const dx = Math.sin(a), dz = Math.cos(a);
    const n = queryCapsule(ctx, x + dx * 0.3, z + dz * 0.3, x + dx * REFRACT_LEN, z + dz * REFRACT_LEN, f.radius, Q);
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
    worldReactionLine(ctx, x, z, x + dx * REFRACT_LEN, z + dz * REFRACT_LEN, f.radius, 'light', f.depth);
  }
}

registerSpellFx('prismRay', (ctx, f) => {
  const pl = ctx.player;
  const p = f.params;
  f.x = pl.x; f.z = pl.z;
  f.n[Y_OFF] = 1.3;
  const sweepT = p?.sweepT ?? SWEEP_T;
  const e = ctx.enemies;
  f.power = envelope(f.age, f.life, 0.05, 0.1);
  if (f.age < sweepT) {
    // ---- sweep: once per enemy
    f.phase = 0;
    const u = f.age / sweepT;
    const a = f.data[0] + (f.data[1] - f.data[0]) * u;
    f.data[2] = u;
    f.dx = Math.sin(a); f.dz = Math.cos(a);
    const x0 = f.x + f.dx * 0.4, z0 = f.z + f.dz * 0.4, x1 = f.x + f.dx * f.length, z1 = f.z + f.dz * f.length;
    const n = queryCapsule(ctx, x0, z0, x1, z1, f.radius, Q);
    if (n > 0) {
      const s = fxSpec(f);
      s.purge = true; s.status = 'purge';
      let rx = NaN, rz = NaN, best = Infinity;
      for (let j = 0; j < n; j++) {
        const i = Q[j];
        if (e.state[i] !== EnemyState.Alive || !fxCanHitOnce(f, e.id[i])) continue;
        if (p?.refract && f.data[5] === 0 && (e.elite[i] > 0 || e.shield[i] > 0 || (e.flags[i] & EF.Shielded) !== 0)) {
          const d = (e.x[i] - f.x) * f.dx + (e.z[i] - f.z) * f.dz;
          if (d < best) { best = d; rx = e.x[i]; rz = e.z[i]; }
        }
        hitEnemy(ctx, i, s);
      }
      if (!Number.isNaN(rx)) refract(ctx, f, rx, rz);
    }
    if (p?.refract && f.data[5] === 0 && crystalTouched(ctx, x0, z0, x1, z1, f.radius, CP)) refract(ctx, f, CP.x, CP.z);
    if ((ctx.tick + f.id) % 6 === 0) worldReactionLine(ctx, x0, z0, x1, z1, f.radius, 'light', f.depth);
    return;
  }
  f.data[2] = 1;
  f.n[2] -= ctx.dt;
  if (p?.verdict && f.n[3] === 1) {
    // ---- Verdict lance on the Strongest in range (kept while it lives)
    f.phase = 2;
    let i = f.n[0] >= 0 ? resolveEnemy(e, f.n[0], f.n[1] | 0) : -1;
    if (i < 0) {
      i = strongestEnemy(ctx, pl.x, pl.z, f.n[4]);
      if (i < 0) { f.power = Math.min(f.power, 0.3); return; }
      f.n[0] = e.id[i];
    }
    f.n[1] = i;
    const dx = e.x[i] - pl.x, dz = e.z[i] - pl.z, l = Math.hypot(dx, dz);
    if (l > 1e-3) { f.dx = dx / l; f.dz = dz / l; }
    if (f.n[2] > 0) return;
    f.n[2] += TICK;
    const s = fxSpec(f, (p.verdictDmg ?? 6) * (1 + 0.05 * f.data[6]));
    s.purge = true; s.status = 'purge'; s.noCrit = true;
    f.data[6]++;
    // single-target lance (the anti-elite part of the kit); length tracks the target for the renderer
    f.length = Math.min(f.n[4], l + 0.5);
    hitEnemy(ctx, i, s);
    return;
  }
  // ---- hold at the end angle: holdDmg per 0.1 s
  f.phase = 1;
  const a = f.data[1];
  f.dx = Math.sin(a); f.dz = Math.cos(a);
  if (f.n[2] > 0) return;
  f.n[2] += TICK;
  const s = fxSpec(f, p?.holdDmg ?? 3);
  s.purge = true; s.status = 'purge'; s.noCrit = true;
  const n = queryCapsule(ctx, f.x + f.dx * 0.4, f.z + f.dz * 0.4, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
});

/** Once-per-sweep memory (hitEvery 0 semantics of fxCanHit, inlined to avoid importing the time argument). */
function fxCanHitOnce(f: FxRt, id: number): boolean {
  const n = f.hitN < f.hitIds.length ? f.hitN : f.hitIds.length;
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) return false;
  f.hitIds[f.hitN % f.hitIds.length] = id; f.hitN++;
  return true;
}

// ---- death rule: Lv5 prism shards, light-resonance refraction ray
function slotOf(ctx: SimCtx): { slot: SpellSlotRt; idx: number } | null {
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === 'prismRay') return { slot: slots[k], idx: k };
  return null;
}

registerDeathRule('prismRay', (ctx, i, cause, params, depth) => {
  if (cause !== 'kill' || depth >= 2) return;
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const so = slotOf(ctx);
  if (!so) return;
  if (params.shards) {
    const n = queryCircle(ctx, x, z, SHARD_RANGE, QD);
    let made = 0;
    for (let j = 0; j < n && made < params.shards; j++) {
      const k = QD[j];
      if (k === i || e.state[k] !== EnemyState.Alive) continue;
      const f = spawnSpellFx(ctx, so.slot, {
        kind: 'prismShard', x, y: 1.2, z, radius: 0.3, life: 1.2, dmg: SHARD_DMG, owner: so.idx, depth,
      });
      if (!f) break;
      f.targetId = e.id[k]; f.targetIdx = k;
      made++;
    }
  }
  if (resonanceFactor(ctx, 'light') > 0) {
    // one 6 m refraction ray along player → corpse, 50 % of the beam damage
    const pl = ctx.player;
    let dx = x - pl.x, dz = z - pl.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const x1 = x + dx * RES_RAY, z1 = z + dz * RES_RAY;
    ctx.events.push({ t: 'chain', kind: 'prismRefract', points: [x, e.y[i] + 1.3, z, x1, e.y[i] + 1.3, z1], elements: so.slot.def.elements, power: 0.6 });
    const n = queryCapsule(ctx, x, z, x1, z1, 0.4, QD);
    RS.amount = params.dmg * 0.5; RS.slot = so.idx; RS.depth = depth;
    for (let j = 0; j < n; j++) if (QD[j] !== i && e.state[QD[j]] === EnemyState.Alive) hitEnemy(ctx, QD[j], RS);
  }
});

registerSpellFx('prismShard', (ctx, f) => {
  const e = ctx.enemies;
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0) {
    i = nearestEnemy(ctx, f.x, f.z, SHARD_RANGE);
    if (i < 0) { ctx.fx.kill(f); return; }
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
  const st = SHARD_SPEED * ctx.dt;
  f.power = 1;
  if (l <= st + e.radius[i] * 0.6) {
    if (e.state[i] === EnemyState.Alive) {
      const s = fxSpec(f);
      s.purge = true; s.status = 'purge'; s.noCrit = true;
      hitEnemy(ctx, i, s);
    }
    ctx.fx.kill(f);
    return;
  }
  f.dx = dx / l; f.dz = dz / l;
  f.x += f.dx * st; f.z += f.dz * st;
  f.n[Y_OFF] = 1.2;
});


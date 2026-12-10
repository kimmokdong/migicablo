// [W3] fireball 화염구 — SPELL_DATABASE §1.1. Homing orb(s) (14 m/s, arc apex 2.5 m, max flight 1.4 s) → circle blast
// (hits floaters fully) + Burn. Orb k targets the k-th nearest enemy. If the target dies in flight the orb re-homes once
// to the nearest enemy within 4 m of it, else detonates at the last point.
// Lv3 Kindling (death rule: burning enemies dying burst r2, cap 8/s per spell) · Lv4 Ember Pool [G] r2 3 s ·
// Lv5 every 4th cast one Great Orb (r5, 80 abs) leaving a Fire Ring [G] (annulus 4.5–5.0, 4 s, ringDps + Burn).
// fx 'fireball' / 'fireballGreat' (beh 'fireball'): phase 0 flight, 1 burst (0.25 s); n[0..1] target point,
//   n[2..3] start, n[4] flight time, n[5] arc height, n[6] duration mult, n[7] great flag, n[8] re-homed flag;
//   data[0..1] target point, data[2] flight time.
// fx 'emberPool' (r2, [G]) · 'fireRing' (radius = outer 5.0, length = ring width 0.5, [G]).
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import type { ElementId } from '../../../data/elements';
import { type FxRt } from '../../fx';
import { resolveEnemy } from '../../enemyStore';
import { EnemyState } from '../../api';
import { nearestEnemy, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { registerDeathRule } from '../../statuses';
import { hitEnemy, type HitSpec } from '../../combat';
import { CAST, fxSpec, hitCircle, hitRing, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, type Target, registerSpellFx, gy, Y_OFF } from '../common';

const ARC_H = 2.5;
const START_Y = 1.3;
const MAX_FLIGHT = 1.4;
const QN = new Int32Array(2048);
const NEAR = new Int32Array(8);
const NEAR_D = new Float64Array(8);
const ST_GREAT = 0;            // slot.state[0] = casts counted for the Great Orb

/** k nearest alive enemies within r of the player → NEAR[0..n). */
function kNearest(ctx: SimCtx, r: number, k: number): number {
  const e = ctx.enemies, p = ctx.player;
  const n = queryCircle(ctx, p.x, p.z, r, QN);
  let c = 0;
  for (let j = 0; j < n; j++) {
    const i = QN[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const dx = e.x[i] - p.x, dz = e.z[i] - p.z, d = dx * dx + dz * dz;
    let pos = c < k ? c : k;
    while (pos > 0 && NEAR_D[pos - 1] > d) { if (pos < k) { NEAR[pos] = NEAR[pos - 1]; NEAR_D[pos] = NEAR_D[pos - 1]; } pos--; }
    if (pos < k) { NEAR[pos] = i; NEAR_D[pos] = d; if (c < k) c++; }
  }
  return c;
}

function launch(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, tx: number, tz: number, tIdx: number, k: number, great: boolean): void {
  const pl = ctx.player;
  const dist = Math.hypot(tx - pl.x, tz - pl.z);
  const speed = p.speed * CAST.speed;
  const T = Math.min(MAX_FLIGHT, Math.max(0.2, dist / speed));
  const radius = (great ? p.greatR : p.radius) * CAST.area;
  const f = spawnSpellFx(ctx, slot, {
    kind: great ? 'fireballGreat' : 'fireball', beh: 'fireball', x: pl.x, y: START_Y, z: pl.z, radius, life: T + 1,
    dmg: great ? p.greatDmg : p.dmg, dx: dist > 0 ? (tx - pl.x) / dist : 0, dz: dist > 0 ? (tz - pl.z) / dist : 1, phase: 0,
  });
  if (!f) return;
  f.n[0] = tx; f.n[1] = tz; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = T; f.n[5] = ARC_H * (k % 2 === 0 ? 1 : 0.8);
  f.n[6] = CAST.dur; f.n[7] = great ? 1 : 0;
  if (tIdx >= 0) { f.targetIdx = tIdx; f.targetId = ctx.enemies.id[tIdx]; }
  f.data[0] = tx; f.data[1] = tz; f.data[2] = T;
}

export const fireball: SpellBehaviour = {
  kind: 'fireball',
  cast(ctx, slot, p, t: Target) {
    const n = (p.count ?? 1) + CAST.extra;
    let great = false;
    if (p.greatEvery) {
      slot.state[ST_GREAT] += 1;
      if (slot.state[ST_GREAT] >= p.greatEvery) { slot.state[ST_GREAT] = 0; great = true; }
    }
    const m = kNearest(ctx, CAST.range, Math.min(8, n));
    const e = ctx.enemies;
    for (let k = 0; k < n; k++) {
      const g = great && k === 0;
      if (m === 0) { launch(ctx, slot, p, t.x + k * 1.2, t.z, t.idx, k, g); continue; }
      const i = NEAR[k % m];
      launch(ctx, slot, p, e.x[i], e.z[i], i, k, g);
    }
  },
};

function explode(ctx: SimCtx, f: FxRt): void {
  const p = f.params!;
  const x = f.x, z = f.z, r = f.radius;
  const great = f.n[7] > 0;
  ctx.events.push({ t: 'burst', kind: great ? 'fireballGreat' : 'fireballExplosion', x, y: gy(ctx, x, z) + 0.6, z, radius: r, elements: f.elements, power: great ? 1 : 0.7 });
  const s = fxSpec(f);
  s.groundOnly = false;                                   // the blast hits floaters fully
  s.status = 'burn'; s.statusPower = p.burn; s.statusDur = 3; s.originX = x; s.originZ = z; s.knock = great ? 4 : 2;
  hitCircle(ctx, x, z, r, s, null);
  worldReaction(ctx, x, z, r, 'fire', f.depth);
  const dur = f.n[6] || 1;
  if (p.pool) spawnChildFx(ctx, f, { kind: 'emberPool', x, z, radius: 2 * CAST.area, life: p.pool * dur, dmg: p.poolDps * 0.5, hitEvery: 0 });
  if (great && p.ring) spawnChildFx(ctx, f, { kind: 'fireRing', x, z, radius: 5 * CAST.area, length: 0.5 * CAST.area, life: p.ring * dur, dmg: p.ringDps * 0.5, hitEvery: 0 });
}

registerSpellFx('fireball', (ctx, f) => {
  if (f.phase === 1) { f.power = envelope(f.age, f.life, 0, 0.25); return; }
  // home on the target while it lives; on death re-home once to the nearest enemy within 4 m of it
  if (f.targetId >= 0) {
    const i = resolveEnemy(ctx.enemies, f.targetId, f.targetIdx);
    if (i >= 0) { f.targetIdx = i; f.n[0] = ctx.enemies.x[i]; f.n[1] = ctx.enemies.z[i]; }
    else {
      f.targetId = -1;
      if (f.n[8] === 0) {
        f.n[8] = 1;
        const j = nearestEnemy(ctx, f.n[0], f.n[1], 4);
        if (j >= 0) { f.targetIdx = j; f.targetId = ctx.enemies.id[j]; f.n[0] = ctx.enemies.x[j]; f.n[1] = ctx.enemies.z[j]; }
      }
    }
  }
  const T = f.n[4];
  const u = Math.min(1, f.age / T);
  const px = f.x, pz = f.z;
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u;
  f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.n[Y_OFF] = START_Y * (1 - u) + 0.4 * u + f.n[5] * 4 * u * (1 - u);
  const dx = f.x - px, dz = f.z - pz; const l = Math.hypot(dx, dz);
  if (l > 1e-4) { f.dx = dx / l; f.dz = dz / l; }
  f.data[0] = f.n[0]; f.data[1] = f.n[1]; f.data[2] = T;
  f.power = 1;
  if (u >= 1) {
    explode(ctx, f);
    f.phase = 1; f.n[Y_OFF] = 0.6; f.life = f.age + 0.25;
  }
});

/** Ember Pool [G]: 6 dps (tick 0.5 s) + Burn; ignites flammables. */
registerSpellFx('emberPool', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.15, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.groundOnly = true; s.noCrit = true; s.status = 'burn'; s.statusPower = f.params?.burn ?? 4; s.statusDur = 3;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  if (f.age < 0.6) worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
});

/** Fire Ring [G]: annulus (radius − length … radius), 10 dps + Burn to anyone crossing. */
registerSpellFx('fireRing', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.6);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.groundOnly = true; s.noCrit = true; s.status = 'burn'; s.statusPower = f.params?.burn ?? 4; s.statusDur = 3;
  hitRing(ctx, f.x, f.z, f.radius - f.length - 0.3, f.radius + 0.3, 0, 1, -2, s, null);
});

// ---- Lv3 Kindling: a Burning enemy that dies bursts (r2, kindleDmg, Burn). Rate cap 8 bursts/s per spell.
const KS: HitSpec = { amount: 0, elements: ['fire'], spellId: 'fireball', slot: -1 };
const QK = new Int32Array(512);
const FIRE: ElementId[] = ['fire'];
registerDeathRule('fireball', (ctx, i, cause, p, depth) => {
  if (cause !== 'burn' || !p.kindling) return;
  const slot = ctx.spells.slots.find(s => s.id === 'fireball');
  if (!slot) return;
  const sec = Math.floor(ctx.time);                       // state[1] = second stamp, state[2] = bursts this second
  if (slot.state[1] !== sec + 1) { slot.state[1] = sec + 1; slot.state[2] = 0; }
  if (slot.state[2] >= 8) return;
  slot.state[2]++;
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  ctx.events.push({ t: 'burst', kind: 'kindling', x, y: gy(ctx, x, z) + 0.5, z, radius: 2, elements: FIRE, power: 0.5 });
  KS.amount = p.kindleDmg ?? 10; KS.depth = depth; KS.noCrit = true; KS.originX = x; KS.originZ = z;
  KS.status = 'burn'; KS.statusPower = p.burn ?? 4; KS.statusDur = 3;
  const n = queryCircle(ctx, x, z, 2, QK);
  for (let j = 0; j < n; j++) if (QK[j] !== i) hitEnemy(ctx, QK[j], KS);
});

// [W3] tidalWave 해일 — SPELL_DATABASE §1.2. Expanding annulus sector [G] toward Densest(4): leading edge from 1 m to
// reach at 12 m/s, thickness 1.5 m; each enemy hit once per pass; knockback, Wet; puddles at max range on the arc.
// Lv2 110°/12 m/2 puddles · Lv3 Undertow: returns to 3 m at 10 m/s, 60 % dmg, drags hit enemies sideways toward the
// arc's centre line · Lv4 Twin tide (opposite wave), puddles r2 ×3 · Lv5 every 3rd cast a 360° Spring Tide (14 m,
// ×1.4, knock 4) leaving 6 puddles on a 10 m ring; puddles 8 s, Wet 6 s. Weather: waterSize scales the wave.
// fx 'tidalWave' / 'springTide' (beh 'tidalWave'): origin (n[0],n[1]); radius = current edge distance; length = thickness;
//   data[0] arc (rad, 2π ring), data[1] current edge distance, data[2] returning 0/1; dx,dz = arc centre direction.
//   n[2] speed, n[3] reach, n[4] puddles, n[5] dur mult, n[6] dmg mult (spring), n[7] knock m, n[8] puddle r,
//   n[9] undertow fraction, n[10] spring flag.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import { fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { queryRing } from '../../spatial';
import { worldReaction, spawnPuddle, weatherMul } from '../../environment';
import { CAST, fxSpec, hitRing, spawnSpellFx, envelope, Q, type SpellBehaviour, registerSpellFx } from '../common';

const START_R = 1;
const RETURN_R = 3;
const RETURN_SPEED = 10;
const KNOCK_PER_M = 2.5;       // knockback impulse (m/s) per metre of push
const ST_SPRING = 0;           // slot.state[0] = casts counted for the Spring Tide

function wave(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, dx: number, dz: number, spring: boolean): void {
  const pl = ctx.player;
  const size = CAST.area * weatherMul(ctx, 'waterSize');
  const reach = (spring ? p.springReach : p.reach) * size;
  const speed = p.speed * CAST.speed;
  const out = (reach - START_R) / speed;
  const under = !spring && p.undertow ? p.undertow : 0;
  const life = out + (under ? (reach - RETURN_R) / RETURN_SPEED : 0) + 0.05;
  const f = spawnSpellFx(ctx, slot, {
    kind: spring ? 'springTide' : 'tidalWave', beh: 'tidalWave', x: pl.x, z: pl.z, dx, dz, radius: START_R,
    length: p.width * size, life, dmg: p.dmg * (spring ? p.springMul : 1), hitEvery: 0,
  });
  if (!f) return;
  const arc = spring ? Math.PI * 2 : p.arc;
  f.n[0] = pl.x; f.n[1] = pl.z; f.n[2] = speed; f.n[3] = reach;
  f.n[4] = spring ? 6 : (p.puddles ?? 0) + (p.puddles ? CAST.extra : 0);
  f.n[5] = CAST.dur; f.n[7] = spring ? p.springKnock : p.knock; f.n[8] = p.puddleR ?? 1.5; f.n[9] = under; f.n[10] = spring ? 1 : 0;
  f.data[0] = arc; f.data[1] = START_R; f.data[2] = 0;
}

export const tidalWave: SpellBehaviour = {
  kind: 'tidalWave',
  cast(ctx, slot, p, t) {
    let spring = false;
    if (p.springEvery) {
      slot.state[ST_SPRING] += 1;
      if (slot.state[ST_SPRING] >= p.springEvery) { slot.state[ST_SPRING] = 0; spring = true; }
    }
    if (spring) { wave(ctx, slot, p, t.dx, t.dz, true); return; }
    wave(ctx, slot, p, t.dx, t.dz, false);
    if (p.twin) wave(ctx, slot, p, -t.dx, -t.dz, false);
  },
};

/** Puddles at max range: spread over the arc (spring: 6 on a 10 m ring). */
function puddles(ctx: SimCtx, f: FxRt): void {
  const n = f.n[4];
  if (n <= 0) return;
  const p = f.params!;
  const arc = f.data[0];
  const full = f.n[10] > 0 || arc >= 6.28;
  const dist = full ? 10 * CAST.area : f.n[3];
  const base = Math.atan2(f.dx, f.dz);
  const life = (p.puddleLife ?? 6) * (f.n[5] || 1);
  for (let k = 0; k < n; k++) {
    const a = full ? base + k * (Math.PI * 2 / n) : base + (n === 1 ? 0 : (k / (n - 1) - 0.5) * arc * 0.8);
    spawnPuddle(ctx, f.n[0] + Math.sin(a) * dist, f.n[1] + Math.cos(a) * dist, f.n[8], life);
  }
}

registerSpellFx('tidalWave', (ctx, f) => {
  const p = f.params!;
  const ox = f.n[0], oz = f.n[1];
  const arc = f.data[0];
  const cosHalf = arc >= 6.28 ? -2 : Math.cos(arc / 2);
  const outT = (f.n[3] - START_R) / f.n[2];
  f.power = envelope(f.age, f.life, 0.08, 0.15);
  if (f.age < outT || f.n[9] <= 0) {
    // ---- outbound pass
    const prev = f.radius;
    f.radius = Math.min(f.n[3], START_R + f.n[2] * f.age);
    f.data[1] = f.radius;
    const s = fxSpec(f);
    s.status = 'wet'; s.statusPower = 1; s.statusDur = p.wet ?? 4;
    s.knock = f.n[7] * KNOCK_PER_M; s.originX = ox; s.originZ = oz;
    hitRing(ctx, ox, oz, Math.min(prev, f.radius) - f.length, f.radius, f.dx, f.dz, cosHalf, s, f);
    f.tickT -= ctx.dt;
    if (f.tickT <= 0) {
      f.tickT += 0.15;
      worldReaction(ctx, ox + f.dx * f.radius, oz + f.dz * f.radius, Math.max(1.5, f.radius * (arc >= 6.28 ? 1 : Math.sin(Math.min(1.5, arc / 2)))), 'water', f.depth);
    }
    if (f.radius >= f.n[3] - 1e-6 && f.n[11] === 0) { f.n[11] = 1; puddles(ctx, f); }
    return;
  }
  // ---- Lv3 undertow: return pass (fresh hit memory), 60 % damage, drag sideways toward the centre line
  if (f.data[2] === 0) { f.data[2] = 1; f.hitN = 0; f.phase = 1; }
  const prev = f.radius;
  f.radius = Math.max(RETURN_R, f.n[3] - RETURN_SPEED * (f.age - outT));
  f.data[1] = f.radius;
  const s = fxSpec(f, f.dmg * f.n[9]);
  s.status = 'wet'; s.statusPower = 1; s.statusDur = p.wet ?? 4;
  const n = queryRing(ctx, ox, oz, Math.max(0, f.radius - f.length), prev + 0.01, Q);
  const e = ctx.enemies;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const ex = e.x[i] - ox, ez = e.z[i] - oz; const l = Math.hypot(ex, ez);
    if (cosHalf > -1 && l > 1e-4 && (ex * f.dx + ez * f.dz) / l < cosHalf) continue;
    if (!fxCanHit(f, e.id[i], ctx.time)) continue;
    // perpendicular offset from the centre line → drag 2 m toward it
    const side = ex * f.dz - ez * f.dx;                   // >0: right of the line
    const sg = side > 0.05 ? -1 : side < -0.05 ? 1 : 0;
    s.knock = sg !== 0 ? 2 * KNOCK_PER_M : 0; s.knockX = f.dz * sg; s.knockZ = -f.dx * sg;
    hitEnemy(ctx, i, s);
  }
});

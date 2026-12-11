// [W3] infernoTornado 지옥불 토네이도 (Fire 60 / Wind 40, SPELL_DATABASE §3 #1) — a roaming firestorm.
// CASTING MODEL v2 M4 (2026-12-11): sustained × direction. With `lane` (all v2 rows) the tornado is LAUNCHED from 2.5 m
// in front of the player and runs `lane` m straight along the aim at `roam` m/s, then holds at the lane end; with `seek`
// (II-2) it chases Densest after the lane. Feeding only with `feed` (II-2). n[9] = 1 once the lane end is reached.
// The text below describes the original roaming behaviour (rows without `lane`).
// Spawns 6 m toward Densest(5); roams toward Densest at params.roam m/s (re-target 1 s, 강풍 ×1.4 + wind drift), never
// within 3 m of the player. Core: dmg per 0.25 s + Burn + Airborne; pull r5; burning trail [G] segments; Feeding
// (consumes Burn of enemies in the core to grow). F2: 2 tornadoes, binary orbit lock ≤ 5 m (2 s, +30 %). F3: life 8,
// ember-bolt ejection + trail flare on expiry. Its own wind never triggers Wildfire (core exclusion).
// fx 'infernoTornado': radius = core radius (grows with feeding), length = pull radius; data[0] = spin angle (rad),
//   data[1] = feed level 0..1, data[2] = binary lock 0/1; n[0..1] roam target, n[2] retarget timer, n[3] trail timer,
//   n[4] feed count, n[5] lock timer, n[6] lock-cooldown, n[7] orbit angle, n[8] duration multiplier.
// fx 'tornadoTrail' [G]: burning trail segment (radius 1 = width 2 m), data[0] = flare 0/1.
// fx 'emberBolt': ejected ember (dx,dz direction, 20 m/s, 0.5 s).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { fxCanHit } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { windDrift, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, V, Q, type SpellBehaviour, registerSpellFx } from '../common';

const TRAIL_EVERY = 0.4;
const BINARY_R = 5;

export const infernoTornado: SpellBehaviour = {
  kind: 'infernoTornado',
  cast(ctx, slot, p, t) {
    const n = (p.count ?? 1) + Math.min(1, CAST.extra);
    const pl = ctx.player;
    for (let k = 0; k < n; k++) {
      // first: 6 m toward Densest; second: 8 m off to the side (next cluster)
      let x = pl.x + t.dx * (p.lane ? 2.5 : 6), z = pl.z + t.dz * (p.lane ? 2.5 : 6);
      if (k === 1) { x += t.dz * 8; z -= t.dx * 8; if (densestPoint(ctx, x, z, 6, p.dr ?? 5, DP) > 0) { x = DP.x; z = DP.z; } }
      const f = spawnSpellFx(ctx, slot, { kind: 'infernoTornado', x, y: 0, z, radius: p.core * CAST.area, length: p.pullR * CAST.area, life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.n[0] = t.x; f.n[1] = t.z; f.n[2] = 1; f.n[3] = 0; f.n[7] = k * Math.PI; f.n[8] = CAST.dur;
      if (p.lane) { f.n[0] = x + t.dx * p.lane; f.n[1] = z + t.dz * p.lane; f.n[2] = 1e9; f.n[9] = 0; f.dx = t.dx; f.dz = t.dz; }
      f.tickT = 0.05;
    }
  },
};

const DP = { x: 0, z: 0 };
const CORE: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const TRAIL: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const BOLT: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

function feed(ctx: SimCtx, f: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies);
  if (e.burnT[i] <= 0 || f.n[4] >= 10) return;
  e.burnT[i] = 0; e.burnDps[i] = 0; e.heat[i] = 0;
  f.n[4]++;
  f.radius += 0.15;
  f.data[1] = f.n[4] / 10;
}

/** Find a sibling tornado of the same spell within BINARY_R (cheap: scanned on damage ticks only). */
function sibling(ctx: SimCtx, f: FxRt): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (o === f || !o.alive || o.beh !== 'infernoTornado' || o.spellId !== f.spellId) continue;
    const dx = o.x - f.x, dz = o.z - f.z;
    if (dx * dx + dz * dz <= BINARY_R * BINARY_R) return o;
  }
  return null;
}

function expire(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const nb = p?.eject ?? 0;
  if (nb <= 0) return;
  for (let b = 0; b < nb; b++) {
    const a = f.data[0] + b * (Math.PI * 2 / nb);
    spawnChildFx(ctx, f, { kind: 'emberBolt', x: f.x, y: 1.5, z: f.z, dx: Math.sin(a), dz: Math.cos(a), radius: 0.5, life: 0.5, dmg: p?.ejectDmg ?? 30 });
  }
  // trail flare ×2 for 1 s
  const act = ctx.fx.active;
  for (let k = 0; k < act.length; k++) {
    const o = act[k];
    if (o.alive && o.beh === 'tornadoTrail' && o.spellId === f.spellId) { o.data[0] = 1; o.n[0] = o.age + 1; }
  }
}

registerSpellFx('infernoTornado', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  f.power = envelope(f.age, f.life, 0.3, 0.5);
  f.data[0] += dt * 8;
  if (f.age + dt >= f.life) { expire(ctx, f); return; }
  const env = ctx.env;
  const gale = env?.weather === 'gale';
  // ---- movement: binary orbit while locked, else roam toward Densest
  if (f.n[6] > 0) f.n[6] -= dt;
  if (f.n[5] > 0) {
    f.n[5] -= dt;
    f.n[7] += dt * 2;
    const cx = f.n[0], cz = f.n[1];
    f.x = cx + Math.sin(f.n[7]) * 2.2; f.z = cz + Math.cos(f.n[7]) * 2.2;
    f.data[2] = f.n[5] > 0 ? 1 : 0;
    if (f.n[5] <= 0) { f.n[6] = 3; f.n[2] = 0; }
  } else {
    // v2 lane: straight out along the aim, then hold (or, with `seek`, start chasing Densest)
    if (p?.lane && f.n[9] === 0 && Math.hypot(f.n[0] - f.x, f.n[1] - f.z) <= 0.3) { f.n[9] = 1; if (p.seek) f.n[2] = 0; }
    f.n[2] -= dt;
    if (f.n[2] <= 0) {
      f.n[2] = 1;
      if (densestPoint(ctx, f.x, f.z, 14, p?.dr ?? 5, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
    }
    const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
    const sp = (p?.roam ?? 4) * (gale ? 1.4 : 1);
    if (l > 0.3) { const st = Math.min(l, sp * dt); f.x += dx / l * st; f.z += dz / l * st; }
    windDrift(ctx, V);
    f.x += V.x * dt; f.z += V.z * dt;
  }
  // repelled from the player (never within 3 m)
  const pl = ctx.player;
  const px = f.x - pl.x, pz = f.z - pl.z, pd = Math.hypot(px, pz);
  if (pd < 3) { const k = pd > 1e-3 ? 3 / pd : 0; f.x = pl.x + (pd > 1e-3 ? px * k : 3); f.z = pl.z + (pd > 1e-3 ? pz * k : 0); }
  // ---- pull
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.length, Q);
  const pull = p?.pull ?? 2;
  for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, pull, 0.1);
  // ---- trail segments [G]
  f.n[3] -= dt;
  if (f.n[3] <= 0) {
    f.n[3] += TRAIL_EVERY;
    const life = (p?.trailLife ?? 3) * (f.n[8] || 1) * (env?.weather === 'rain' ? 0.5 : env?.weather === 'heatWave' ? 1.5 : 1);
    spawnChildFx(ctx, f, { kind: 'tornadoTrail', x: f.x, y: 0.05, z: f.z, radius: 1, life, dmg: (p?.trailDps ?? 15) * 0.5, hitEvery: 0.5 });
  }
  // ---- core damage tick
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.25;
  // binary lock (F2)
  if (p?.binary && f.n[5] <= 0 && f.n[6] <= 0) {
    const o = sibling(ctx, f);
    if (o && o.n[5] <= 0 && o.n[6] <= 0) {
      const mx = (f.x + o.x) / 2, mz = (f.z + o.z) / 2;
      for (const t of [f, o]) { t.n[5] = 2; t.n[0] = mx; t.n[1] = mz; t.n[7] = Math.atan2(t.x - mx, t.z - mz); t.data[2] = 1; }
      ctx.events.push({ t: 'burst', kind: 'tornadoBinary', x: mx, y: f.y + 2, z: mz, radius: BINARY_R, elements: f.elements, power: 1 });
    }
  }
  const mul = (1 + 0.05 * f.n[4]) * (f.n[5] > 0 ? 1.3 : 1);
  const s = Object.assign(CORE, fxSpec(f, f.dmg * mul));
  s.status = 'burn'; s.statusPower = 4; s.statusDur = 3;
  s.status2 = 'airborne'; s.status2Power = 1; s.status2Dur = p?.air ?? 0.5;
  const nc = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < nc; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (!p?.lane || p.feed) feed(ctx, f, i);
    hitEnemy(ctx, i, s);
  }
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
  worldReaction(ctx, f.x, f.z, f.radius, 'wind', f.depth);
});

registerSpellFx('tornadoTrail', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.15, 0.6);
  if (f.data[0] > 0 && f.age >= f.n[0]) f.data[0] = 0;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = Object.assign(TRAIL, fxSpec(f, f.dmg * (f.data[0] > 0 ? 2 : 1)));
  s.groundOnly = true; s.noCrit = true;
  s.status = 'burn'; s.statusPower = p?.trailBurn ?? 8; s.statusDur = 3;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) hitEnemy(ctx, Q[j], s);
  if (f.age < 0.1) worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
});

registerSpellFx('emberBolt', (ctx, f) => {
  f.x += f.dx * 20 * ctx.dt; f.z += f.dz * 20 * ctx.dt;
  f.power = envelope(f.age, f.life, 0, 0.1);
  const s = Object.assign(BOLT, fxSpec(f));
  s.elements = FIRE; s.split = undefined;
  s.status = 'burn'; s.statusPower = 4; s.statusDur = 3;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) { const i = Q[j]; if (fxCanHit(f, e.id[i], ctx.time)) hitEnemy(ctx, i, s); }
});
const FIRE: ['fire'] = ['fire'];

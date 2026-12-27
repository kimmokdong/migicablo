// whiteout 백색 폭풍 (Ice 60 / Wind 40, SPELL_DATABASE §3.1 #3) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × DIRECTION (§0.6 index "moving front"): one press launches a Blizzard Front along the aim; the effect
// lasts while the front travels (anchor 'whiteoutFront'; the cooldown starts when it is gone). Mana MID: it consumes the
// ice rapid, and it is a control spell limited by its cooldown ("가끔"), not a damage nuke.
// §3.1 aimed at Densest; v2 aims it with the cursor direction. ALL NUMBERS ARE PLACEHOLDERS.
// The front: a band `width` m wide (perpendicular to the aim) and `depth` m deep, spawned `start` m ahead, travels `travel`
// m at `speed` m/s. Inside it non-elites are BULLDOZED forward at the band speed (elites `elitePush`, bosses not), every
// 0.5 s take dmg + 1 Chill (Frozen ones +50 %), enemy projectiles in it are destroyed, ranged enemies inside or within
// `blindAhead` m ahead are Blinded (`blind` s; voidVeil's blind column). An enemy pushed against a wall (blocked ground
// right ahead) is PINNED: `pinned` once per enemy per front. Ice + wind world reactions along the band every 0.5 s
// (puddles freeze, fire goes out, clouds are pushed).
// F1: 18 × 4 m band, 22 m at 5 m/s. F2: 22 m wide; leaves SNOWDRIFT behind (−40 % speed, 3 s; ≤ 12 alive).
// F3: at the end the front implodes into an ICE SQUALL (r6, `squall` dmg, Chilled ≥ 3 non-elites freeze); a second front
//     (half size) sweeps the other way behind the player.
// fx 'whiteoutFront': x,z = band centre, dx,dz = travel direction, radius = half width, length = depth; data[0] = metres
//   travelled, data[1] = travel length, data[2] = 1 for the F3 back front; phase 1 moving. fx 'snowdrift' [G]: x,z centre,
//   dx,dz = travel dir, radius = half width, length = depth (2 m), life 3 s. Bursts 'whiteoutSquall' (r6), 'whiteoutPin'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReactionLine } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { ENEMY_TYPES } from '../../../data/enemies';
import { CAST, queueWaves, waveDue, spawnExtraWave, fxSpec, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const DRIFT_MAX = 12;
const ICE: ['ice'] = ['ice'];
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QW = new Int32Array(2048);

function front(ctx: SimCtx, slot: Parameters<SpellBehaviour['cast']>[1], p: Readonly<Record<string, number>>, x: number, z: number, dx: number, dz: number, scale: number, back: boolean): FxRt | null {
  const travel = (p.travel ?? 22) * scale * (ctx.env?.weather === 'gale' ? 1.3 : 1);
  const speed = p.speed ?? 5;
  const f = spawnSpellFx(ctx, slot, {
    kind: 'whiteoutFront', x, y: 0, z, dx, dz, radius: (p.width ?? 18) * 0.5 * scale * CAST.area, length: (p.depth ?? 4) * scale,
    life: travel / speed + 0.3, dmg: p.dmg * (back ? 0.5 : 1), phase: 1, hitEvery: 1e9,
  });
  if (!f) return null;
  f.data[0] = 0; f.data[1] = travel; f.data[2] = back ? 1 : 0;
  f.tickT = 0.05; f.n[0] = 0;
  if (!back) { queueWaves(f); f.n[1] = x; f.n[2] = z; }
  return f;
}

export const whiteout: SpellBehaviour = {
  kind: 'whiteout',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const st = p.start ?? 4;
    front(ctx, slot, p, pl.x + t.dx * st, pl.z + t.dz * st, t.dx, t.dz, 1, false);
    if (p.backFront) front(ctx, slot, p, pl.x - t.dx * 2, pl.z - t.dz * 2, -t.dx, -t.dz, 0.5, true);
  },
};

/** Index list of enemies inside the band (rectangle) → QW, returns count. */
function inBand(ctx: SimCtx, f: FxRt, extraAhead: number): number {
  const e = ctx.enemies;
  const hd = f.length * 0.5;
  const n = queryCircle(ctx, f.x + f.dx * extraAhead * 0.5, f.z + f.dz * extraAhead * 0.5, Math.hypot(f.radius, hd + extraAhead * 0.5) + 1, Q);
  let w = 0;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const rx = e.x[i] - f.x, rz = e.z[i] - f.z;
    const along = rx * f.dx + rz * f.dz, perp = Math.abs(rx * f.dz - rz * f.dx);
    if (perp <= f.radius + e.radius[i] && along >= -hd - e.radius[i] && along <= hd + extraAhead + e.radius[i]) QW[w++] = i;
  }
  return w;
}

function squall(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const r = 6 * CAST.area;
  const e = statusColumns(ctx.enemies);
  ctx.events.push({ t: 'burst', kind: 'whiteoutSquall', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: r, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, r, QW);
  Object.assign(S, fxSpec(f, p?.squall ?? 70));
  S.status = 'chill'; S.statusPower = 1; S.statusDur = 3; S.originX = f.x; S.originZ = f.z;
  for (let j = 0; j < n; j++) {
    const i = QW[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const freeze = e.chillAmt[i] >= 3 && e.elite[i] === 0 && (e.flags[i] & EF.Boss) === 0 && ctx.env?.weather !== 'heatWave';
    hitEnemy(ctx, i, S);
    if (freeze && e.state[i] === EnemyState.Alive) applyStatus(ctx, i, 'freeze', 1, 1.5, f.depth);
  }
}

registerSpellFx('whiteoutFront', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  const e = statusColumns(ctx.enemies);
  const speed = p?.speed ?? 5;
  f.power = envelope(f.age, f.life, 0.2, 0.25);
  if (waveDue(f)) {
    const wave = spawnExtraWave(ctx, f, { kind: 'whiteoutFront', x: f.n[1], y: 0, z: f.n[2], dx: f.dx, dz: f.dz,
      radius: f.radius, length: f.length, life: f.life, dmg: f.dmg, phase: 1, hitEvery: 1e9 });
    if (wave) { wave.data[1] = f.data[1]; wave.tickT = 0.05; }
  }
  const done = f.data[0] >= f.data[1];
  if (!done) {
    const st = Math.min(speed * dt, f.data[1] - f.data[0]);
    f.x += f.dx * st; f.z += f.dz * st; f.data[0] += st;
    if (f.data[0] >= f.data[1] - 1e-6) {
      if (!f.splitPower && p?.squall && f.data[2] === 0) squall(ctx, f);
      f.life = Math.min(f.life, f.age + 0.25);
    }
  }
  // ---- bulldoze (every step) + projectile wipe
  const n = inBand(ctx, f, 0);
  for (let j = 0; j < n; j++) {
    const i = QW[j];
    if ((e.flags[i] & EF.Boss) !== 0) continue;
    const push = e.elite[i] > 0 ? (p?.elitePush ?? 1.5) : speed;
    const along = e.kx[i] * f.dx + e.kz[i] * f.dz;
    if (along < push) { e.kx[i] += f.dx * (push - along); e.kz[i] += f.dz * (push - along); }
  }
  if ((ctx.tick & 1) === 0) {
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;
      const rx = o.x - f.x, rz = o.z - f.z;
      if (Math.abs(rx * f.dx + rz * f.dz) <= f.length * 0.5 && Math.abs(rx * f.dz - rz * f.dx) <= f.radius) ctx.fx.kill(o);
    }
  }
  // ---- F2 snowdrift every 2 m
  if (!f.splitPower && p?.drift && f.data[0] - f.n[0] >= 2 && !done) {
    f.n[0] = f.data[0];
    let alive = 0, oldest: FxRt | null = null;
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.kind === 'snowdrift' && o.spellId === f.spellId) { alive++; if (!oldest || o.age > oldest.age) oldest = o; } }
    if (alive >= DRIFT_MAX && oldest) ctx.fx.kill(oldest);
    const d = spawnChildFx(ctx, f, { kind: 'snowdrift', x: f.x - f.dx * f.length * 0.5, y: 0.02, z: f.z - f.dz * f.length * 0.5, dx: f.dx, dz: f.dz, radius: f.radius, length: 2, life: 3, dmg: 0, phase: 1 });
    if (d) d.tickT = 0.1;
  }
  // ---- damage tick
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const cold = ctx.env?.weather === 'coldSnap' ? 1 : 0;
  const m = inBand(ctx, f, p?.blindAhead ?? 8);
  const hd = f.length * 0.5;
  for (let j = 0; j < m; j++) {
    const i = QW[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const along = (e.x[i] - f.x) * f.dx + (e.z[i] - f.z) * f.dz;
    const inside = along <= hd + e.radius[i];
    const ranged = ENEMY_TYPES[e.type[i]]?.role === 'ranged';
    if (ranged && (e.flags[i] & EF.Boss) === 0) { const until = ctx.time + (p?.blind ?? 3); if (e.blindT[i] < until) e.blindT[i] = until; }
    if (!inside) continue;
    Object.assign(S, fxSpec(f, f.dmg * (e.frozenT[i] > 0 ? 1.5 : 1)));
    S.status = 'chill'; S.statusPower = 1 + cold; S.statusDur = 3; S.noCrit = true;
    hitEnemy(ctx, i, S);
    // pinned: blocked ground right ahead of a pushed enemy
    if (e.state[i] === EnemyState.Alive && (e.flags[i] & EF.Boss) === 0) {
      const ax = e.x[i] + f.dx * (e.radius[i] + 0.8), az = e.z[i] + f.dz * (e.radius[i] + 0.8);
      if (walkAt(ctx.world, ax, az) === Walk.Blocked && fxCanHitOnce(f, e.id[i], ctx.time)) {
        Object.assign(S, fxSpec(f, p?.pinned ?? 25));
        S.heavy = true; S.noCrit = true;
        ctx.events.push({ t: 'burst', kind: 'whiteoutPin', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 1, elements: ICE, power: 0.8 });
        hitEnemy(ctx, i, S);
      }
    }
  }
  const px = f.dz * f.radius, pz = -f.dx * f.radius;
  worldReactionLine(ctx, f.x - px, f.z - pz, f.x + px, f.z + pz, hd, 'ice', f.depth);
  worldReactionLine(ctx, f.x - px, f.z - pz, f.x + px, f.z + pz, hd, 'wind', f.depth);
});

/** The front's hit memory is used for the once-per-front pin (hitEvery 1e9). */
function fxCanHitOnce(f: FxRt, id: number, now: number): boolean {
  const n = Math.min(f.hitN, f.hitIds.length);
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) return false;
  const s = f.hitN % f.hitIds.length;
  f.hitIds[s] = id; f.hitTimes[s] = now; f.hitN++;
  return true;
}

registerSpellFx('snowdrift', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, Math.hypot(f.radius, f.length * 0.5) + 0.5, QW);
  for (let j = 0; j < n; j++) {
    const i = QW[j];
    if (e.state[i] !== EnemyState.Alive || hovers(e, i)) continue;
    const rx = e.x[i] - f.x, rz = e.z[i] - f.z;
    if (Math.abs(rx * f.dx + rz * f.dz) > f.length * 0.5 + e.radius[i] || Math.abs(rx * f.dz - rz * f.dx) > f.radius) continue;
    applyStatus(ctx, i, 'slow', f.params?.driftSlow ?? 0.4, 0.6, f.depth);
  }
});

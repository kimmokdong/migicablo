// [W1] Enemy integration: wantV (AI) × slowMul + knockback/pull, world collision (Blocked/colliders; floating ignore low
// obstacles), Void (never walk in; knocked → Falling → killEnemy with drop at the edge), soft separation via the grid,
// y from heightfield + hover, yaw, anim phase, state timers (Spawning→Alive).
//
// Falling semantic (renderer): EF.Falling enemies keep their x/z momentum and `y` drops with gravity (fallGravity)
// for fallTime s, then killEnemy(…, { fell: true }) turns them Dying while they keep falling until reaped.
// If W2's director columns `safeX/safeZ` exist, they are updated to the last Open position (edge drop point).
import type { SimCtx, Vec2 } from './ctx';
import { EnemyState } from './api';
import { EF, SPAWNING_TIME, type EnemyRt } from './enemyStore';
import { BALANCE } from '../data/balance';
import { Walk, WORLD_CELLS, type WorldData } from '../world/types';
import { groundY, resolveCircle } from './worldQuery';
import { rebuildGrid } from './spatial';
import { killEnemy } from './deaths';

const tmpA: Vec2 = { x: 0, z: 0 };
const GRID_CELL = 2;
const GRID_SIDE = WORLD_CELLS / GRID_CELL;
const GHALF = WORLD_CELLS / 2;
const SMALL_R = 1;

type Ext = EnemyRt & { safeX?: Float32Array; safeZ?: Float32Array };

/** Per-world "clear" bitmap: 1 where every cell within ±2 is Open and no collider AABB (+2 m) touches the cell, so a
 *  circle of radius ≤ 1 centred there needs no collision resolution. Built once per world. */
const clearMaps = new WeakMap<WorldData, Uint8Array>();
function clearMap(w: WorldData): Uint8Array {
  let m = clearMaps.get(w);
  if (m) return m;
  const n = w.cells, half = (n * w.cell) / 2;
  m = new Uint8Array(n * n);
  for (let cz = 2; cz < n - 2; cz++) for (let cx = 2; cx < n - 2; cx++) {
    let ok = 1;
    for (let dz = -2; dz <= 2 && ok; dz++) for (let dx = -2; dx <= 2; dx++) if (w.walk[(cz + dz) * n + cx + dx] !== Walk.Open) { ok = 0; break; }
    m[cz * n + cx] = ok;
  }
  for (const c of w.colliders) {
    const ext = (c.t === 'circle' ? c.r : Math.hypot(c.hx, c.hz)) + 2;
    const x0 = Math.max(0, Math.floor((c.x - ext + half) / w.cell)), x1 = Math.min(n - 1, Math.floor((c.x + ext + half) / w.cell));
    const z0 = Math.max(0, Math.floor((c.z - ext + half) / w.cell)), z1 = Math.min(n - 1, Math.floor((c.z + ext + half) / w.cell));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) m[cz * n + cx] = 0;
  }
  clearMaps.set(w, m);
  return m;
}
function clearAt(w: WorldData, m: Uint8Array, x: number, z: number): boolean {
  const half = (w.cells * w.cell) / 2;
  const cx = Math.floor((x + half) / w.cell), cz = Math.floor((z + half) / w.cell);
  return cx >= 0 && cz >= 0 && cx < w.cells && cz < w.cells && m[cz * w.cells + cx] === 1;
}

function walkCell(ctx: SimCtx, x: number, z: number): number {
  const w = ctx.world, half = (w.cells * w.cell) / 2;
  const cx = Math.floor((x + half) / w.cell), cz = Math.floor((z + half) / w.cell);
  if (cx < 0 || cz < 0 || cx >= w.cells || cz >= w.cells) return Walk.Void;
  return w.walk[cz * w.cells + cx];
}

function angleLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function integrateEnemies(ctx: SimCtx): void {
  const e = ctx.enemies as Ext, dt = ctx.dt;
  const knockDecay = Math.exp(-BALANCE.knockDecay * dt);
  const yawT = Math.min(1, 10 * dt);
  const safeX = e.safeX, safeZ = e.safeZ;
  const clear = clearMap(ctx.world);
  const n = e.count;
  for (let i = 0; i < n; i++) {
    const st = e.state[i];
    e.stateTime[i] += dt;
    if (e.hitFlash[i] > 0) { e.hitFlash[i] *= 0.85; if (e.hitFlash[i] < 0.01) e.hitFlash[i] = 0; }
    const flags = e.flags[i];

    // ---- falling into the Void (also continues while Dying)
    if (flags & EF.Falling) {
      e.fallT[i] += dt;
      e.x[i] += e.kx[i] * dt; e.z[i] += e.kz[i] * dt;
      e.kx[i] *= 0.98; e.kz[i] *= 0.98;
      e.vx[i] = e.kx[i]; e.vz[i] = e.kz[i];
      const t = e.fallT[i];
      e.y[i] -= BALANCE.fallGravity * t * dt;
      e.anim[i] += dt;
      if (st !== EnemyState.Dying && t >= BALANCE.fallTime) killEnemy(ctx, i, null, { fell: true });
      continue;
    }
    if (st === EnemyState.Dying) { e.vx[i] = 0; e.vz[i] = 0; continue; }

    if (st === EnemyState.Spawning) {
      if (e.stateTime[i] >= SPAWNING_TIME) { e.state[i] = EnemyState.Alive; e.stateTime[i] = 0; }
      e.vx[i] = 0; e.vz[i] = 0;
      e.y[i] = groundY(ctx, e.x[i], e.z[i]) + e.hoverY[i];
      continue;
    }

    // ---- velocity
    const floating = (flags & EF.Floating) !== 0;
    const immobile = e.frozenT[i] > 0 || e.staggerT[i] > 0;
    const slow = e.slowMul[i];
    let vx = immobile ? 0 : e.wantVx[i] * slow;
    let vz = immobile ? 0 : e.wantVz[i] * slow;
    const kx = e.kx[i], kz = e.kz[i];
    vx += kx; vz += kz;
    if (e.pullT[i] > 0 && e.pullStr[i] > 0) {
      const px = e.pullX[i] - e.x[i], pz = e.pullZ[i] - e.z[i], pd = Math.hypot(px, pz);
      if (pd > 1e-3) {
        const s = Math.min(e.pullStr[i], pd / dt);
        vx += (px / pd) * s; vz += (pz / pd) * s;
      }
    }
    e.kx[i] = kx * knockDecay; e.kz[i] = kz * knockDecay;
    if (Math.abs(e.kx[i]) < 0.01) e.kx[i] = 0;
    if (Math.abs(e.kz[i]) < 0.01) e.kz[i] = 0;

    const ox = e.x[i], oz = e.z[i], r = e.radius[i];
    if (vx !== 0 || vz !== 0) {
      const nx = ox + vx * dt, nz = oz + vz * dt;
      if (r <= 1 && clearAt(ctx.world, clear, nx, nz)) { e.x[i] = nx; e.z[i] = nz; }
      else if (floating) {
        resolveCircle(ctx, nx, nz, r, true, true, tmpA);
        e.x[i] = tmpA.x; e.z[i] = tmpA.z;
      } else {
        const wk = walkCell(ctx, nx, nz);
        // 일반 충돌 보정은 중심을 경계에서 반지름만큼 밀어낸다. 절벽 봉인에서는
        // 넉백 방향의 앞쪽 끝이 먼저 벼랑을 넘는 순간을 검사한다.
        const rift = ctx.pois?.rift;
        const speed = Math.hypot(kx, kz);
        const overRim = rift && speed > BALANCE.knockFallSpeed &&
          (nx - rift.x) ** 2 + (nz - rift.z) ** 2 <= 12 ** 2 &&
          walkCell(ctx, nx + kx * r / speed, nz + kz * r / speed) === Walk.Void;
        if ((wk === Walk.Void || overRim) && speed > BALANCE.knockFallSpeed) {
          // knocked over the edge
          e.x[i] = nx; e.z[i] = nz;
          e.flags[i] |= EF.Falling; e.fallT[i] = 0;
          e.vx[i] = vx; e.vz[i] = vz;
          e.kx[i] = vx; e.kz[i] = vz;
          continue;
        }
        resolveCircle(ctx, nx, nz, r, false, false, tmpA);
        if (walkCell(ctx, tmpA.x, tmpA.z) === Walk.Open) { e.x[i] = tmpA.x; e.z[i] = tmpA.z; }
        // else: stay put (rare deep corner case)
      }
    }
    const mvx = (e.x[i] - ox) / dt, mvz = (e.z[i] - oz) / dt;
    e.vx[i] = mvx; e.vz[i] = mvz;
    if (!floating && safeX && safeZ && walkCell(ctx, e.x[i], e.z[i]) === Walk.Open) { safeX[i] = e.x[i]; safeZ[i] = e.z[i]; }

    // ---- facing, animation, height
    const sp = Math.hypot(mvx, mvz);
    // a frontal-shield bearer (bulwark) turns its shield itself (enemyAI, limited turn rate) — not toward its motion
    if (sp > 0.2 && !immobile && (e.flags[i] & EF.Shielded) === 0) e.yaw[i] = angleLerp(e.yaw[i], Math.atan2(mvx, mvz), yawT);
    if (e.frozenT[i] <= 0) {
      const base = e.speed[i] > 0.1 ? e.speed[i] : 1;
      const rate = 0.6 + 0.4 * Math.min(2.5, sp / base);
      e.anim[i] += dt * rate;
    }
    e.y[i] = groundY(ctx, e.x[i], e.z[i]) + e.hoverY[i] + 1.5 * e.airborne[i];
  }

  // ---- soft separation (grid must index this step's positions)
  rebuildGrid(ctx);
  separate(ctx);
}

/** Positional, mass-weighted, Jacobi-style (accumulate then apply): deterministic and order-independent. */
function separate(ctx: SimCtx): void {
  const e = ctx.enemies, g = ctx.grid;
  const sepX = g.separateX, sepZ = g.separateZ;
  const k = BALANCE.separationStiffness, cap = BALANCE.separationPushCap;
  const px = ctx.player.x, pz = ctx.player.z, pr = BALANCE.playerRadius;
  const n = e.count;
  for (let i = 0; i < n; i++) {
    sepX[i] = 0; sepZ[i] = 0;
    if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Falling)) continue;
    const xi = e.x[i], zi = e.z[i], ri = e.radius[i], mi = e.mass[i] > 0 ? e.mass[i] : 1;
    const fi = e.flags[i] & EF.Floating;
    let ax = 0, az = 0;
    // small neighbours from the grid
    const reach = ri + SMALL_R;
    let cx0 = Math.floor((xi - reach + GHALF) / GRID_CELL), cx1 = Math.floor((xi + reach + GHALF) / GRID_CELL);
    let cz0 = Math.floor((zi - reach + GHALF) / GRID_CELL), cz1 = Math.floor((zi + reach + GHALF) / GRID_CELL);
    if (cx0 < 0) cx0 = 0; if (cz0 < 0) cz0 = 0;
    if (cx1 >= GRID_SIDE) cx1 = GRID_SIDE - 1; if (cz1 >= GRID_SIDE) cz1 = GRID_SIDE - 1;
    for (let cz = cz0; cz <= cz1; cz++) {
      const row = cz * GRID_SIDE;
      const s = g.cellStart[row + cx0], t = g.cellStart[row + cx1 + 1];
      for (let q = s; q < t; q++) {
        const j = g.items[q];
        if (j === i || e.radius[j] > SMALL_R) continue;
        if ((e.flags[j] & EF.Floating) !== fi) continue;
        pushPair(e, i, j, xi, zi, ri, mi);
        ax += pushOutX; az += pushOutZ;
      }
    }
    // large enemies (brute force list)
    for (let q = 0; q < g.largeCount; q++) {
      const j = g.large[q];
      if (j === i || j >= n) continue;
      if ((e.flags[j] & EF.Floating) !== fi) continue;
      pushPair(e, i, j, xi, zi, ri, mi);
      ax += pushOutX; az += pushOutZ;
    }
    ax *= k; az *= k;
    const lim = cap * ri, l = Math.hypot(ax, az);
    if (l > lim) { ax *= lim / l; az *= lim / l; }
    // keep out of the player's body (enemies only)
    const dx = xi - px, dz = zi - pz, d = Math.hypot(dx, dz), minD = ri + pr;
    if (d < minD) {
      if (d > 1e-4) { ax += (dx / d) * (minD - d) * 0.5; az += (dz / d) * (minD - d) * 0.5; }
      else { ax += minD * 0.5; }
    }
    sepX[i] = ax; sepZ[i] = az;
  }
  for (let i = 0; i < n; i++) {
    const ax = sepX[i], az = sepZ[i];
    if (ax === 0 && az === 0) continue;
    const nx = e.x[i] + ax, nz = e.z[i] + az;
    if (!(e.flags[i] & EF.Floating)) {
      if (walkCell(ctx, nx, nz) !== Walk.Open) continue;
    } else {
      const half = WORLD_CELLS / 2 - 0.5;
      if (nx < -half || nx > half || nz < -half || nz > half) continue;
    }
    e.x[i] = nx; e.z[i] = nz;
  }
}

let pushOutX = 0, pushOutZ = 0;
/** i's share of the separation push from j (written to pushOutX/Z). */
function pushPair(e: EnemyRt, i: number, j: number, xi: number, zi: number, ri: number, mi: number): number {
  pushOutX = 0; pushOutZ = 0;
  if (e.state[j] !== EnemyState.Alive) return 0;
  const dx = xi - e.x[j], dz = zi - e.z[j];
  const rr = ri + e.radius[j];
  const d2 = dx * dx + dz * dz;
  if (d2 >= rr * rr) return 0;
  const mj = e.mass[j] > 0 ? e.mass[j] : 1;
  const share = mj / (mi + mj);
  if (d2 < 1e-8) {
    // coincident: deterministic nudge from the (min,max) index pair, opposite for each side
    const a = i < j ? i : j, b = i < j ? j : i;
    const h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663)) >>> 0;
    const ang = ((h & 1023) / 1024) * Math.PI * 2;
    const sgn = i < j ? 1 : -1;
    pushOutX = Math.cos(ang) * rr * share * sgn; pushOutZ = Math.sin(ang) * rr * share * sgn;
    return 1;
  }
  const d = Math.sqrt(d2), ov = rr - d;
  pushOutX = (dx / d) * ov * share; pushOutZ = (dz / d) * ov * share;
  return 1;
}

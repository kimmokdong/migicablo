// [W1] Uniform grid (cell 2 m) over ALIVE enemies, rebuilt once per step (counting sort, typed arrays, no allocation).
// All queries return enemy INDICES (valid until reapEnemies at end of step) into `out` and the count.
// Overlap tests include the enemy's own radius (a 0.5 m enemy at 3.4 m is inside a 3 m circle).
import type { SimCtx, Vec2 } from './ctx';
import type { Rng } from '../core/rng';
import { EnemyState } from './api';
import { WORLD_CELLS } from '../world/types';

const CELL_SIZE = 2;
const SIDE = WORLD_CELLS / CELL_SIZE;
const CELLS = SIDE * SIDE;
const HALF = WORLD_CELLS / 2;
const SMALL_RADIUS = 1;

export interface SpatialGrid {
  cellSize: number;
  cellStart: Uint32Array;
  items: Int32Array;
  cursor: Uint32Array;
  enemyCells: Int32Array;
  large: Int32Array;
  largeCount: number;
  candidates: Int32Array;
  matches: Int32Array;
  separateX: Float32Array;
  separateZ: Float32Array;
}

export function createGrid(ctx: SimCtx): SpatialGrid {
  const capacity = ctx.enemies.capacity;
  return {
    cellSize: CELL_SIZE,
    cellStart: new Uint32Array(CELLS + 1),
    items: new Int32Array(capacity),
    cursor: new Uint32Array(CELLS),
    enemyCells: new Int32Array(capacity),
    large: new Int32Array(capacity),
    largeCount: 0,
    candidates: new Int32Array(capacity),
    matches: new Int32Array(capacity),
    separateX: new Float32Array(capacity),
    separateZ: new Float32Array(capacity),
  };
}

function coord(value: number): number {
  return Math.max(0, Math.min(SIDE - 1, Math.floor((value + HALF) / CELL_SIZE)));
}

export function rebuildGrid(ctx: SimCtx): void {
  const { grid: g, enemies: e } = ctx;
  const starts = g.cellStart, cursor = g.cursor;
  cursor.fill(0);
  g.largeCount = 0;
  for (let i = 0; i < e.count; i++) {
    if (e.state[i] !== EnemyState.Alive || e.ally[i] !== 0 || (e.flags[i] & 128) !== 0) {   // allies are never targeted by player spells; 128 = EF.Sunk (M5b)
      g.enemyCells[i] = -1;
      continue;
    }
    const cell = coord(e.z[i]) * SIDE + coord(e.x[i]);
    g.enemyCells[i] = cell;
    cursor[cell]++;
    if (e.radius[i] > SMALL_RADIUS) g.large[g.largeCount++] = i;
  }
  let start = 0;
  for (let c = 0; c < CELLS; c++) {
    const count = cursor[c];
    starts[c] = cursor[c] = start;
    start += count;
  }
  starts[CELLS] = start;
  for (let i = 0; i < e.count; i++) {
    const cell = g.enemyCells[i];
    if (cell >= 0) g.items[cursor[cell]++] = i;
  }
}

const enum Shape { Circle, Capsule, Cone, Ring }

function segmentDistSq(x: number, z: number, dx: number, dz: number, invLengthSq: number): number {
  const t = Math.min(1, Math.max(0, (x * dx + z * dz) * invLengthSq));
  const ex = x - t * dx, ez = z - t * dz;
  return ex * ex + ez * ez;
}

function query(
  ctx: SimCtx, shape: Shape, x: number, z: number, r: number, out: Int32Array,
  dx = 0, dz = 0, innerOrCos = 0,
): number {
  const { grid: g, enemies: e } = ctx;
  const margin = r + SMALL_RADIUS;
  const minX = coord(x + Math.min(0, shape === Shape.Capsule ? dx : 0) - margin);
  const maxX = coord(x + Math.max(0, shape === Shape.Capsule ? dx : 0) + margin);
  const minZ = coord(z + Math.min(0, shape === Shape.Capsule ? dz : 0) - margin);
  const maxZ = coord(z + Math.max(0, shape === Shape.Capsule ? dz : 0) + margin);
  const lengthSq = dx * dx + dz * dz;
  const invLengthSq = lengthSq > 0 ? 1 / lengthSq : 0;
  const sinHalf = shape === Shape.Cone ? Math.sqrt(Math.max(0, 1 - innerOrCos * innerOrCos)) : 0;
  let n = 0;
  for (let row = minZ; row <= maxZ + 1; row++) {
    const large = row > maxZ;
    const base = row * SIDE;
    const items = large ? g.large : g.items;
    const start = large ? 0 : g.cellStart[base + minX];
    const end = large ? g.largeCount : g.cellStart[base + maxX + 1];
    for (let j = start; j < end; j++) {
      const i = items[j], er = e.radius[i];
      if (i >= e.count || e.state[i] !== EnemyState.Alive || (!large && er > SMALL_RADIUS)) continue;
      const ex = e.x[i] - x, ez = e.z[i] - z;
      const distSq = ex * ex + ez * ez;
      const reach = r + er;
      if (shape === Shape.Capsule) {
        if (segmentDistSq(ex, ez, dx, dz, invLengthSq) > reach * reach) continue;
      } else {
        if (distSq > reach * reach) continue;
        if (shape === Shape.Ring) {
          const inner = Math.max(0, innerOrCos - er);
          if (distSq < inner * inner) continue;
        } else if (shape === Shape.Cone) {
          const forward = ex * dx + ez * dz;
          if (forward < Math.sqrt(distSq) * innerOrCos) {
            const side = dx * ez - dz * ex < 0 ? -1 : 1;
            const bx = r * (dx * innerOrCos - side * dz * sinHalf);
            const bz = r * (dz * innerOrCos + side * dx * sinHalf);
            if (segmentDistSq(ex, ez, bx, bz, r > 0 ? 1 / (r * r) : 0) > er * er) continue;
          }
        }
      }
      out[n++] = i;
      if (n === out.length) return n;
    }
  }
  return n;
}
/** enemies whose circle intersects circle (x,z,r) */
export function queryCircle(ctx: SimCtx, x: number, z: number, r: number, out: Int32Array): number {
  return out.length ? query(ctx, Shape.Circle, x, z, r, out) : 0;
}
/** enemies whose circle intersects the capsule segment (x0,z0)-(x1,z1) with radius r (beams, lines, sweeps) */
export function queryCapsule(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number, r: number, out: Int32Array): number {
  return out.length ? query(ctx, Shape.Capsule, x0, z0, r, out, x1 - x0, z1 - z0) : 0;
}
/** enemies inside a cone: apex (x,z), unit dir (dx,dz), cos of half-angle, range */
export function queryCone(ctx: SimCtx, x: number, z: number, dx: number, dz: number, cosHalf: number, range: number, out: Int32Array): number {
  return out.length ? query(ctx, Shape.Cone, x, z, range, out, dx, dz, cosHalf) : 0;
}
/** enemies whose circle intersects the annulus r0..r1 */
export function queryRing(ctx: SimCtx, x: number, z: number, r0: number, r1: number, out: Int32Array): number {
  return out.length ? query(ctx, Shape.Ring, x, z, r1, out, 0, 0, r0) : 0;
}
/** nearest alive enemy index within maxR (skipId = enemy id to ignore), or -1 */
export function nearestEnemy(ctx: SimCtx, x: number, z: number, maxR: number, skipId?: number): number {
  const { grid: g, enemies: e } = ctx;
  const n = queryCircle(ctx, x, z, maxR, g.matches);
  let best = -1, bestDist = Infinity;
  for (let j = 0; j < n; j++) {
    const i = g.matches[j];
    if (e.id[i] === skipId) continue;
    const dx = e.x[i] - x, dz = e.z[i] - z;
    const dist = dx * dx + dz * dz;
    if (dist < bestDist || (dist === bestDist && i < best)) {
      best = i;
      bestDist = dist;
    }
  }
  return best;
}
/** centre of the densest cluster (clusterR) among enemies within maxR of (x,z); writes out, returns member count (0 = none) */
export function densestPoint(ctx: SimCtx, x: number, z: number, maxR: number, clusterR: number, out: Vec2): number {
  const { grid: g, enemies: e } = ctx;
  const count = queryCircle(ctx, x, z, maxR, g.candidates);
  const samples = Math.min(48, count);
  let largest = 0;
  for (let j = 0; j < samples; j++) {
    const i = g.candidates[Math.floor(j * count / samples)];
    const n = queryCircle(ctx, e.x[i], e.z[i], clusterR, g.matches);
    if (n <= largest) continue;
    let sx = 0, sz = 0;
    for (let k = 0; k < n; k++) {
      sx += e.x[g.matches[k]];
      sz += e.z[g.matches[k]];
    }
    out.x = sx / n;
    out.z = sz / n;
    largest = n;
  }
  return largest;
}
/** uniformly random alive enemy within r, or -1 */
export function randomEnemy(ctx: SimCtx, rng: Rng, x: number, z: number, r: number): number {
  const matches = ctx.grid.matches;
  const n = queryCircle(ctx, x, z, r, matches);
  return n ? matches[rng.int(0, n - 1)] : -1;
}
/** highest current-hp alive enemy within r (elites/bosses first), or -1 */
export function strongestEnemy(ctx: SimCtx, x: number, z: number, r: number): number {
  const { grid: g, enemies: e } = ctx;
  const n = queryCircle(ctx, x, z, r, g.matches);
  let best = -1, bestElite = false, bestHp = -Infinity;
  for (let j = 0; j < n; j++) {
    const i = g.matches[j], elite = e.elite[i] > 0, hp = e.hp[i];
    if ((elite && !bestElite) || (elite === bestElite && (hp > bestHp || (hp === bestHp && i < best)))) {
      best = i;
      bestElite = elite;
      bestHp = hp;
    }
  }
  return best;
}

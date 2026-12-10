// [W1] Flow field toward the player: Dial (bucket-queue Dijkstra, costs 10 straight / 14 diagonal, 8-connected, no
// corner cutting) over WorldData.walk in a 96×96 m window around the player, recomputed ~6 Hz (every 10 steps) or
// immediately when the player changes cell after ≥ 5 steps. Solid = walk !== Open OR covered by any static collider
// (rasterised once at creation). Directions are stored as Int8 pairs (×127). No allocation after creation.
import type { SimCtx, Vec2 } from './ctx';
import { Walk } from '../world/types';
import { cellHasCollider } from './worldQuery';

const W = 96;                 // window cells per side (1 m cells)
const N = W * W;
const RECENTER = 16;          // re-centre when the player is farther than this from the window centre (m)
const PERIOD = 10;            // steps between recomputes
const MIN_PERIOD = 5;         // earliest recompute after the player changes cell
const INF = 0x3fffffff;
const BUCKETS = 16;           // > max edge cost (14)
const DIRECT_R = 3;           // always seek directly this close
const LOS_R = 8;              // direct seek with clear line within this range

export interface FlowField {
  windowSize: number;
  solid: Uint8Array;          // cells² static solid bitmap (Void/Blocked/collider)
  ox: number; oz: number;     // window origin in world cell coords
  dist: Int32Array; dirX: Int8Array; dirZ: Int8Array;
  bucketHead: Int32Array; entryNode: Int32Array; entryNext: Int32Array;
  srcX: number; srcZ: number; // player cell (world cell coords) at the last compute
  stepsSince: number;
  valid: boolean;
}

export function createFlow(ctx: SimCtx): FlowField {
  const w = ctx.world, n = w.cells;
  const solid = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) solid[i] = w.walk[i] === Walk.Open ? 0 : 1;
  const half = (n * w.cell) / 2;
  for (const c of w.colliders) {
    const ext = c.t === 'circle' ? c.r : Math.hypot(c.hx, c.hz);
    const x0 = Math.max(0, Math.floor((c.x - ext + half) / w.cell)), x1 = Math.min(n - 1, Math.floor((c.x + ext + half) / w.cell));
    const z0 = Math.max(0, Math.floor((c.z - ext + half) / w.cell)), z1 = Math.min(n - 1, Math.floor((c.z + ext + half) / w.cell));
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const idx = cz * n + cx;
      if (solid[idx]) continue;
      if (cellHasCollider(w, (cx + 0.5) * w.cell - half, (cz + 0.5) * w.cell - half)) solid[idx] = 1;
    }
  }
  const maxEntries = N * 8 + 16;
  return {
    windowSize: W, solid, ox: 0, oz: 0,
    dist: new Int32Array(N).fill(INF), dirX: new Int8Array(N), dirZ: new Int8Array(N),
    bucketHead: new Int32Array(BUCKETS).fill(-1), entryNode: new Int32Array(maxEntries), entryNext: new Int32Array(maxEntries),
    srcX: -9999, srcZ: -9999, stepsSince: PERIOD, valid: false,
  };
}

function playerCell(ctx: SimCtx, out: Vec2): void {
  const w = ctx.world, half = (w.cells * w.cell) / 2;
  out.x = Math.floor((ctx.player.x + half) / w.cell);
  out.z = Math.floor((ctx.player.z + half) / w.cell);
}

const pc: Vec2 = { x: 0, z: 0 };

export function updateFlow(ctx: SimCtx): void {
  const f = ctx.flow;
  f.stepsSince++;
  playerCell(ctx, pc);
  const changed = pc.x !== f.srcX || pc.z !== f.srcZ;
  // re-centre?
  const cx = f.ox + W / 2, cz = f.oz + W / 2;
  const recenter = !f.valid || Math.abs(pc.x - cx) > RECENTER || Math.abs(pc.z - cz) > RECENTER;
  if (!recenter && !(f.stepsSince >= PERIOD) && !(changed && f.stepsSince >= MIN_PERIOD)) return;
  if (recenter) { f.ox = pc.x - W / 2; f.oz = pc.z - W / 2; }
  compute(ctx, pc.x, pc.z);
}

function solidAt(f: FlowField, n: number, wx: number, wz: number): boolean {
  return wx < 0 || wz < 0 || wx >= n || wz >= n || f.solid[wz * n + wx] === 1;
}

const NX = [1, -1, 0, 0, 1, 1, -1, -1];
const NZ = [0, 0, 1, -1, 1, -1, 1, -1];
const NC = [10, 10, 10, 10, 14, 14, 14, 14];

function compute(ctx: SimCtx, sx: number, sz: number): void {
  const f = ctx.flow, n = ctx.world.cells;
  const dist = f.dist, head = f.bucketHead, eNode = f.entryNode, eNext = f.entryNext;
  dist.fill(INF); head.fill(-1);
  f.dirX.fill(0); f.dirZ.fill(0);
  f.srcX = sx; f.srcZ = sz; f.stepsSince = 0; f.valid = true;
  const lx0 = sx - f.ox, lz0 = sz - f.oz;
  if (lx0 < 0 || lz0 < 0 || lx0 >= W || lz0 >= W) return;
  let nEntries = 0, pending = 0;
  const src = lz0 * W + lx0;
  dist[src] = 0;
  eNode[0] = src; eNext[0] = -1; head[0] = 0; nEntries = 1; pending = 1;
  let cur = 0;
  const ox = f.ox, oz = f.oz;
  while (pending > 0) {
    let b = cur % BUCKETS;
    let guard = 0;
    while (head[b] < 0 && guard++ < BUCKETS) { cur++; b = cur % BUCKETS; }
    const e = head[b];
    head[b] = eNext[e]; pending--;
    const node = eNode[e];
    const d = dist[node];
    if (d !== cur) continue;          // stale entry
    const lx = node % W, lz = (node - lx) / W;
    const wx = lx + ox, wz = lz + oz;
    for (let k = 0; k < 8; k++) {
      const nx = lx + NX[k], nz = lz + NZ[k];
      if (nx < 0 || nz < 0 || nx >= W || nz >= W) continue;
      if (solidAt(f, n, wx + NX[k], wz + NZ[k])) continue;
      if (k >= 4 && (solidAt(f, n, wx + NX[k], wz) || solidAt(f, n, wx, wz + NZ[k]))) continue;   // no corner cutting
      const ni = nz * W + nx, nd = d + NC[k];
      if (nd < dist[ni]) {
        dist[ni] = nd;
        if (nEntries >= eNode.length) continue;   // cannot happen (bounded by 8 relaxations per node)
        const nb = nd % BUCKETS;
        eNode[nEntries] = ni; eNext[nEntries] = head[nb]; head[nb] = nEntries; nEntries++; pending++;
      }
    }
  }
  // ---- directions: steepest descent among valid neighbours
  for (let lz = 0; lz < W; lz++) {
    for (let lx = 0; lx < W; lx++) {
      const i = lz * W + lx, d = dist[i];
      if (d >= INF || d === 0) continue;
      const wx = lx + ox, wz = lz + oz;
      let best = d, bx = 0, bz = 0;
      for (let k = 0; k < 8; k++) {
        const nx = lx + NX[k], nz = lz + NZ[k];
        if (nx < 0 || nz < 0 || nx >= W || nz >= W) continue;
        const nd = dist[nz * W + nx];
        if (nd >= best) continue;
        if (k >= 4 && (solidAt(f, n, wx + NX[k], wz) || solidAt(f, n, wx, wz + NZ[k]))) continue;
        best = nd; bx = NX[k]; bz = NZ[k];
      }
      if (bx !== 0 && bz !== 0) { f.dirX[i] = bx * 90; f.dirZ[i] = bz * 90; }
      else { f.dirX[i] = bx * 127; f.dirZ[i] = bz * 127; }
    }
  }
}

/** Clear straight line (0.5 m samples) over the static solid bitmap. */
function clearLine(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number): boolean {
  const f = ctx.flow, w = ctx.world, n = w.cells, half = (n * w.cell) / 2;
  const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
  const steps = Math.ceil(len / 0.5);
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const cx = Math.floor((x0 + dx * t + half) / w.cell), cz = Math.floor((z0 + dz * t + half) / w.cell);
    if (solidAt(f, n, cx, cz)) return false;
  }
  return true;
}

/** Unit direction a GROUND enemy at (x,z) should walk. Returns false if outside the window/unreachable (caller seeks directly). */
export function sampleFlow(ctx: SimCtx, x: number, z: number, out: Vec2): boolean {
  const p = ctx.player;
  const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
  if (d < DIRECT_R || (d < LOS_R && clearLine(ctx, x, z, p.x, p.z))) {
    if (d < 1e-6) return false;
    out.x = dx / d; out.z = dz / d;
    return true;
  }
  const f = ctx.flow;
  if (!f.valid) return false;
  const w = ctx.world, half = (w.cells * w.cell) / 2;
  // continuous window coords relative to cell centres
  const gx = (x + half) / w.cell - 0.5 - f.ox, gz = (z + half) / w.cell - 0.5 - f.oz;
  const ix = Math.floor(gx), iz = Math.floor(gz);
  if (ix < -1 || iz < -1 || ix >= W || iz >= W) return false;
  const tx = gx - ix, tz = gz - iz;
  let sx = 0, sz = 0, wsum = 0;
  let nearest = -1, nearestW = -1;
  for (let k = 0; k < 4; k++) {
    const cx = ix + (k & 1), cz = iz + (k >> 1);
    if (cx < 0 || cz < 0 || cx >= W || cz >= W) continue;
    const i = cz * W + cx;
    if (f.dist[i] >= INF) continue;
    const wt = ((k & 1) ? tx : 1 - tx) * ((k >> 1) ? tz : 1 - tz);
    const vx = f.dirX[i], vz = f.dirZ[i];
    if (vx === 0 && vz === 0) continue;  // source cell
    sx += vx * wt; sz += vz * wt; wsum += wt;
    if (wt > nearestW) { nearestW = wt; nearest = i; }
  }
  if (wsum <= 0 || nearest < 0) return false;
  let l = Math.hypot(sx, sz);
  if (l < 1e-3 * wsum) { sx = f.dirX[nearest]; sz = f.dirZ[nearest]; l = Math.hypot(sx, sz); }
  out.x = sx / l; out.z = sz / l;
  return true;
}

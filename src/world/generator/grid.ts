// Grid algorithms shared by generation and validation: collider rasterisation, flood fill, chamfer distance transform,
// geodesic (path) distance. All integer / IEEE-exact, iteration order fixed.
import { Walk, type Collider } from '../types';
import { dcos, dsin } from './dmath';

export interface GridLike { n: number; half: number; walk: Uint8Array; colliders: Collider[] }

/** 1 where a cell centre lies inside a collider grown by `inflate` metres. */
export function colliderMask(g: GridLike, inflate: number, minH = 0): Uint8Array {
  const { n, half } = g, out = new Uint8Array(n * n);
  for (const c of g.colliders) {
    if (c.h <= minH) continue;
    const ext = c.t === 'circle' ? c.r + inflate : Math.sqrt(c.hx * c.hx + c.hz * c.hz) + inflate;
    const x0 = Math.max(0, Math.floor(c.x - ext + half)), x1 = Math.min(n - 1, Math.floor(c.x + ext + half));
    const z0 = Math.max(0, Math.floor(c.z - ext + half)), z1 = Math.min(n - 1, Math.floor(c.z + ext + half));
    let cos = 1, sin = 0;
    if (c.t === 'box') { cos = cosOf(c.rot); sin = sinOf(c.rot); }
    for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
      const dx = cx + 0.5 - half - c.x, dz = cz + 0.5 - half - c.z;
      let inside: boolean;
      if (c.t === 'circle') inside = dx * dx + dz * dz < (c.r + inflate) * (c.r + inflate);
      else {
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        inside = Math.abs(lx) < c.hx + inflate && Math.abs(lz) < c.hz + inflate;
      }
      if (inside) out[cz * n + cx] = 1;
    }
  }
  return out;
}
// colliders store `rot`; generation computes cos/sin with the deterministic helpers and caches them here
const trig = new Map<number, [number, number]>();
function cosOf(r: number): number { let t = trig.get(r); if (!t) { t = [dcos(r), dsin(r)]; if (trig.size > 4096) trig.clear(); trig.set(r, t); } return t[0]; }
function sinOf(r: number): number { let t = trig.get(r); if (!t) { t = [dcos(r), dsin(r)]; if (trig.size > 4096) trig.clear(); trig.set(r, t); } return t[1]; }

/** Passable mask for the player: Open, not under a collider (grown by `inflate`), eroded by `erode` cells from Void/Blocked. */
export function passableMask(g: GridLike, inflate = 0.3, erode = 1): Uint8Array {
  const { n, walk } = g, col = colliderMask(g, inflate, 0.25);
  let m = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) m[i] = walk[i] === Walk.Open ? 1 : 0;
  for (let e = 0; e < erode; e++) {
    const o = new Uint8Array(n * n);
    for (let z = 1; z < n - 1; z++) for (let x = 1; x < n - 1; x++) {
      const i = z * n + x;
      o[i] = m[i] && m[i - 1] && m[i + 1] && m[i - n] && m[i + n] ? 1 : 0;
    }
    m = o;
  }
  for (let i = 0; i < n * n; i++) if (col[i]) m[i] = 0;
  return m;
}

/** 8-neighbour flood fill (diagonal step needs one free orthogonal). Returns 1 for reached cells. */
export function flood(n: number, mask: Uint8Array, starts: number[]): Uint8Array {
  const seen = new Uint8Array(n * n), q = new Int32Array(n * n);
  let qh = 0, qt = 0;
  for (const s of starts) if (s >= 0 && mask[s] && !seen[s]) { seen[s] = 1; q[qt++] = s; }
  while (qh < qt) {
    const i = q[qh++], x = i % n, z = (i - x) / n;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const j = nz * n + nx; if (seen[j] || !mask[j]) continue;
      if (dx && dz && !mask[z * n + nx] && !mask[nz * n + x]) continue;
      seen[j] = 1; q[qt++] = j;
    }
  }
  return seen;
}

/** Chamfer (3-4) distance in metres from each mask cell to the nearest non-mask cell. */
export function distanceTransform(n: number, mask: Uint8Array): Float32Array {
  const INF = 1 << 28, d = new Int32Array(n * n);
  for (let i = 0; i < n * n; i++) d[i] = mask[i] ? INF : 0;
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const i = z * n + x; if (!d[i]) continue;
    let v = d[i];
    if (x > 0) v = Math.min(v, d[i - 1] + 3); else v = Math.min(v, 3);
    if (z > 0) { v = Math.min(v, d[i - n] + 3); if (x > 0) v = Math.min(v, d[i - n - 1] + 4); if (x < n - 1) v = Math.min(v, d[i - n + 1] + 4); } else v = Math.min(v, 3);
    d[i] = v;
  }
  for (let z = n - 1; z >= 0; z--) for (let x = n - 1; x >= 0; x--) {
    const i = z * n + x; if (!d[i]) continue;
    let v = d[i];
    if (x < n - 1) v = Math.min(v, d[i + 1] + 3); else v = Math.min(v, 3);
    if (z < n - 1) { v = Math.min(v, d[i + n] + 3); if (x < n - 1) v = Math.min(v, d[i + n + 1] + 4); if (x > 0) v = Math.min(v, d[i + n - 1] + 4); } else v = Math.min(v, 3);
    d[i] = v;
  }
  const out = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = d[i] / 3;
  return out;
}

/** Geodesic path distance (m, 8-neighbour, costs 1 / 1.4) from the start cells over the mask. Unreached = Infinity. */
export function geodesic(n: number, mask: Uint8Array, starts: number[]): Float32Array {
  const INF = 0x7fffffff, d = new Int32Array(n * n).fill(INF);
  // Dial's bucket queue with integer costs 10 / 14
  const B = 15, buckets: number[][] = Array.from({ length: B }, () => []);
  let cur = 0, pending = 0;
  for (const s of starts) if (s >= 0 && mask[s] && d[s] !== 0) { d[s] = 0; buckets[0].push(s); pending++; }
  while (pending > 0) {
    const bucket = buckets[cur % B];
    while (bucket.length) {
      const i = bucket.pop()!; pending--;
      if (d[i] !== cur) continue;
      const x = i % n, z = (i - x) / n;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx, nz = z + dz; if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
        const j = nz * n + nx; if (!mask[j]) continue;
        if (dx && dz && !mask[z * n + nx] && !mask[nz * n + x]) continue;
        const nd = cur + (dx && dz ? 14 : 10);
        if (nd < d[j]) { d[j] = nd; buckets[nd % B].push(j); pending++; }
      }
    }
    cur++;
  }
  const out = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) out[i] = d[i] === INF ? Infinity : d[i] / 10;
  return out;
}

export function cellOf(n: number, half: number, x: number, z: number): number {
  const cx = Math.floor(x + half), cz = Math.floor(z + half);
  if (cx < 0 || cz < 0 || cx >= n || cz >= n) return -1;
  return cz * n + cx;
}
/** Nearest mask cell to (x, z) within `r` metres (spiral by rings), or -1. */
export function nearestCell(n: number, half: number, mask: Uint8Array, x: number, z: number, r: number): number {
  const c0 = cellOf(n, half, x, z); if (c0 >= 0 && mask[c0]) return c0;
  const cx = Math.floor(x + half), cz = Math.floor(z + half);
  for (let k = 1; k <= r; k++) {
    let best = -1, bd = 1e9;
    for (let dz = -k; dz <= k; dz++) for (let dx = -k; dx <= k; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== k) continue;
      const nx = cx + dx, nz = cz + dz; if (nx < 0 || nz < 0 || nx >= n || nz >= n) continue;
      const j = nz * n + nx; if (!mask[j]) continue;
      const ex = nx + 0.5 - half - x, ez = nz + 0.5 - half - z, d = ex * ex + ez * ez;
      if (d < bd) { bd = d; best = j; }
    }
    if (best >= 0) return best;
  }
  return -1;
}

// Prop placement with footprint tests: occupancy (no overlaps), keep-clear masks (link corridors, arenas, decks),
// ground checks (no floating / buried props: max height variation under the footprint) and collider emission from the
// manifest collider specs transformed by the instance placement (rotY, uniform scale).
import type { Rng } from '../../core/rng';
import { Walk, type Collider } from '../types';
import { spec } from './catalogue';
import { dcos, dsin } from './dmath';
import type { Gen } from './plan';

export interface PlaceOpts {
  y?: number; yOff?: number; sink?: number;
  ground?: 'open' | 'land' | 'any' | 'void';
  keepOk?: number;           // highest keep level the colliders may touch (default 0)
  tol?: number;              // max height variation under the footprint (m)
  overlap?: boolean;         // skip the occupancy test
  occupy?: number;           // occupancy written (default 2 with colliders, 1 without, 0 = none)
  shrink?: number;           // footprint shrink factor
  noColliders?: boolean;
  nodeId?: number;
  deck?: boolean;            // walkable module: mark keep = 3 under it (nothing else may go there)
  arenaOk?: boolean;         // tall camera blockers may stand in keep = 2 areas
  openFrac?: number;         // for ground 'open': required fraction of Open cells (default 1)
}

export function cellH(g: Gen, i: number): number {
  const s = g.s, cx = i % g.n, cz = (i - cx) / g.n, v = cz * s + cx, h = g.height;
  return (h[v] + h[v + 1] + h[v + s] + h[v + s + 1]) / 4;
}

/** Cells whose centre lies in the oriented rectangle. */
function rectCells(g: Gen, x: number, z: number, hx: number, hz: number, c: number, s: number, out: number[]): void {
  out.length = 0;
  const { n, half } = g, ext = Math.sqrt(hx * hx + hz * hz);
  const x0 = Math.max(0, Math.floor(x - ext + half)), x1 = Math.min(n - 1, Math.floor(x + ext + half));
  const z0 = Math.max(0, Math.floor(z - ext + half)), z1 = Math.min(n - 1, Math.floor(z + ext + half));
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
    const dx = cx + 0.5 - half - x, dz = cz + 0.5 - half - z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= hx && Math.abs(lz) <= hz) out.push(cz * n + cx);
  }
  if (!out.length) { const cx = Math.floor(x + half), cz = Math.floor(z + half); if (cx >= 0 && cz >= 0 && cx < n && cz < n) out.push(cz * n + cx); }
}

const cells: number[] = [], ccells: number[] = [];

/** World colliders of a module instance. */
export function moduleColliders(name: string, x: number, z: number, rotY: number, scale: number): Collider[] {
  const sp = spec(name); if (!sp) return [];
  const c = dcos(rotY), s = dsin(rotY), out: Collider[] = [];
  for (const k of sp.colliders) {
    const wx = x + (k.x * c + k.z * s) * scale, wz = z + (-k.x * s + k.z * c) * scale;
    if (k.t === 'circle') out.push({ t: 'circle', x: r3(wx), z: r3(wz), r: r3(k.r * scale), h: r3(k.h * scale) });
    else out.push({ t: 'box', x: r3(wx), z: r3(wz), hx: r3(k.hx * scale), hz: r3(k.hz * scale), rot: r4(rotY), h: r3(k.h * scale) });
  }
  return out;
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export function place(g: Gen, rng: Rng, name: string, x: number, z: number, rotY: number, scale: number, o: PlaceOpts = {}): number {
  const sp = spec(name); if (!sp) return -1;
  const { n, half, walk, keep, occ } = g;
  const cx = Math.floor(x + half), cz = Math.floor(z + half);
  if (cx < 1 || cz < 1 || cx >= n - 1 || cz >= n - 1) { if (o.ground !== 'void' && o.ground !== 'any') return -1; }
  const c = dcos(rotY), s = dsin(rotY), shrink = o.shrink ?? 0.85;
  const hx = (sp.size[0] / 2) * scale * shrink, hz = (sp.size[2] / 2) * scale * shrink;
  rectCells(g, x, z, hx, hz, c, s, cells);
  const cols = o.noColliders ? [] : moduleColliders(name, x, z, rotY, scale);
  // ground + occupancy + deck
  let open = 0, hmin = 1e9, hmax = -1e9;
  for (const i of cells) {
    if (keep[i] === 3 && !o.deck) return -1;
    if (!o.overlap && occ[i] >= 1) return -1;
    if (o.ground === 'open' || o.ground === 'land' || o.ground === undefined) {
      if (walk[i] === Walk.Void) return -1;
      if (walk[i] === Walk.Open) open++;
    }
    if (o.ground !== 'void' && walk[i] !== Walk.Void) { const h = cellH(g, i); if (h < hmin) hmin = h; if (h > hmax) hmax = h; }
  }
  if ((o.ground ?? 'open') === 'open' && open < cells.length * (o.openFrac ?? 1)) return -1;
  if (o.y === undefined && o.ground !== 'void' && hmax - hmin > (o.tol ?? 0.6)) return -1;
  // colliders vs keep-clear
  if (cols.length) {
    const keepOk = o.keepOk ?? 0;
    for (const col of cols) {
      if (col.t === 'circle') rectCells(g, col.x, col.z, col.r + 0.3, col.r + 0.3, 1, 0, ccells);
      else rectCells(g, col.x, col.z, col.hx + 0.3, col.hz + 0.3, dcos(col.rot), dsin(col.rot), ccells);
      for (const i of ccells) if (keep[i] > keepOk && keep[i] !== 3) return -1;
      if (!o.deck) for (const i of ccells) if (keep[i] === 3) return -1;
    }
  }
  if (sp.blocksCamera && !o.arenaOk) for (const i of cells) if (keep[i] === 2) return -1;
  // commit
  const y = o.y !== undefined ? o.y : (hmin < 1e8 ? hmin : 0) - (o.sink ?? 0.04) + (o.yOff ?? 0);
  const idx = g.props.length;
  g.props.push({
    module: name, variant: 0, x: r3(x), y: r3(y), z: r3(z), rotY: r4(rotY), scale: r3(scale),
    tint: Math.round(rng.next() * 1000) / 1000, nodeId: o.nodeId ?? -1,
    ...(sp.blocksCamera ? { fadeWhenOccluding: true } : {}),
  });
  const ci: number[] = [];
  for (const col of cols) { ci.push(g.colliders.length); g.colliders.push(col); }
  g.propColliders.push(ci);
  const occV = o.occupy ?? (cols.length ? 2 : 1);
  if (occV) for (const i of cells) if (occ[i] < occV) occ[i] = occV;
  if (o.deck) for (const i of cells) keep[i] = 3;
  return idx;
}

/** Remove props (and their colliders) by index; compacts the arrays. */
export function removeProps(g: Gen, drop: Set<number>): void {
  if (!drop.size) return;
  const dropCol = new Set<number>();
  for (const i of drop) for (const c of g.propColliders[i] ?? []) dropCol.add(c);
  const colMap = new Map<number, number>(), colliders: Collider[] = [];
  g.colliders.forEach((c, i) => { if (!dropCol.has(i)) { colMap.set(i, colliders.length); colliders.push(c); } });
  const props = [], pc: number[][] = [];
  for (let i = 0; i < g.props.length; i++) {
    if (drop.has(i)) continue;
    props.push(g.props[i]);
    pc.push((g.propColliders[i] ?? []).map((c) => colMap.get(c)!).filter((c) => c !== undefined));
  }
  g.props = props; g.colliders = colliders; g.propColliders = pc;
}

/** Mark cells (circle) in the keep-clear mask. */
export function keepDisc(g: Gen, x: number, z: number, r: number, level: number): void {
  const { n, half, keep } = g;
  for (let cz = Math.max(0, Math.floor(z - r + half)); cz <= Math.min(n - 1, Math.floor(z + r + half)); cz++)
    for (let cx = Math.max(0, Math.floor(x - r + half)); cx <= Math.min(n - 1, Math.floor(x + r + half)); cx++) {
      const dx = cx + 0.5 - half - x, dz = cz + 0.5 - half - z;
      if (dx * dx + dz * dz <= r * r) { const i = cz * n + cx; if (keep[i] < level) keep[i] = level; }
    }
}
/** Mark a capsule (segment + half width) in the keep-clear mask. */
export function keepSegment(g: Gen, ax: number, az: number, bx: number, bz: number, hw: number, level: number): void {
  const { n, half, keep } = g;
  const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - hw + half)), x1 = Math.min(n - 1, Math.floor(Math.max(ax, bx) + hw + half));
  const z0 = Math.max(0, Math.floor(Math.min(az, bz) - hw + half)), z1 = Math.min(n - 1, Math.floor(Math.max(az, bz) + hw + half));
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  for (let cz = z0; cz <= z1; cz++) for (let cx = x0; cx <= x1; cx++) {
    const px = cx + 0.5 - half, pz = cz + 0.5 - half;
    let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = ax + dx * t - px, ez = az + dz * t - pz;
    if (ex * ex + ez * ez <= hw * hw) { const i = cz * n + cx; if (keep[i] < level) keep[i] = level; }
  }
}

// Stage b — layout graph. Seeded world outline → pattern template sites (+ Poisson-disk fill) → Gabriel candidate edges →
// MST + loop edges → 2-connectivity repair (no cut vertex among the major nodes, so start → seals always has two
// vertex-disjoint routes) → islands (void gaps) → node kinds → elevations (with per-link slope limits) → link kinds
// (ground / ramp / stairs / bridge / causeway) and stair plans → fill triangles (solid landmasses).
import type { Rng } from '../../core/rng';
import type { NodeKind } from '../types';
import { firstAvailable } from './catalogue';
import { TAU, PI, clamp, dcos, dsin, len, segDist, segmentsCross, yawTo } from './dmath';
import type { FillTri, GLink, GNode, Outline, OutlineKind, PatternParams, Plan } from './plan';

const BOUND = 166;

// ---- outline --------------------------------------------------------------------------------------------------------
export function makeOutline(rng: Rng, kind: OutlineKind): Outline & { axis: number } {
  const th = rng.range(0, TAU), c = dcos(th), s = dsin(th);
  const rot = (x: number, z: number): [number, number] => [x * c - z * s, x * s + z * c];
  let f: (x: number, z: number) => number;
  switch (kind) {
    case 'elongated': {
      const R = rng.range(112, 120), a = Math.min(R * 1.42, 162), b = R * rng.range(0.6, 0.68);
      f = (x, z) => { const [u, v] = rot(x, z); return (1 - Math.sqrt((u * u) / (a * a) + (v * v) / (b * b))) * b; };
      break;
    }
    case 'crescent': {
      const R = rng.range(134, 146), Ri = R * rng.range(0.58, 0.66), d = R * rng.range(0.74, 0.82);
      const ox = c * d, oz = s * d;
      f = (x, z) => Math.min(R - len(x, z), len(x - ox, z - oz) - Ri);
      break;
    }
    case 'ring': {
      const R = rng.range(138, 150), Ri = R * rng.range(0.26, 0.33);
      f = (x, z) => { const d = len(x, z); return Math.min(R - d, d - Ri); };
      break;
    }
    case 'clusters': {
      const k = rng.int(3, 4), discs: Array<[number, number, number]> = [];
      for (let i = 0; i < k; i++) {
        const a = th + (i / k) * TAU + rng.range(-0.25, 0.25), d = rng.range(62, 78);
        discs.push([dsin(a) * d, dcos(a) * d, rng.range(56, 68)]);
      }
      f = (x, z) => { let v = -999; for (const [dx, dz, r] of discs) v = Math.max(v, r - len(x - dx, z - dz)); return v; };
      break;
    }
    default: {
      const R = rng.range(126, 140), e = rng.range(0, 0.12), a = R * (1 + e), b = R * (1 - e);
      f = (x, z) => { const [u, v] = rot(x, z); return (1 - Math.sqrt((u * u) / (a * a) + (v * v) / (b * b))) * Math.min(a, b); };
    }
  }
  const value = (x: number, z: number) => Math.min(f(x, z), BOUND - Math.abs(x), BOUND - Math.abs(z));
  // centroid of the deep interior
  let sx = 0, sz = 0, sn = 0;
  for (let z = -160; z <= 160; z += 8) for (let x = -160; x <= 160; x += 8) if (value(x, z) > 18) { sx += x; sz += z; sn++; }
  const cx = sn ? sx / sn : 0, cz = sn ? sz / sn : 0;
  // major axis (direction in which the outline extends furthest through the centroid)
  let best = 0, axis = th;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * PI; let ext = 0;
    for (let d = -170; d <= 170; d += 4) if (value(cx + dsin(a) * d, cz + dcos(a) * d) > 10) ext++;
    if (ext > best) { best = ext; axis = a; }
  }
  return { kind, value, cx, cz, axis };
}

// ---- sites ------------------------------------------------------------------------------------------------------------
interface Site { x: number; z: number; r: number; kind?: NodeKind; role?: GNode['role']; island?: number; tags: string[]; shape?: GNode['shape']; ax?: number; az?: number }
interface Blob { x: number; z: number; r: number; site: number }

function fits(sites: Site[], x: number, z: number, r: number, gap: number): boolean {
  for (const s of sites) { const d = len(x - s.x, z - s.z); if (d < r + s.r + gap) return false; }
  return true;
}
function poisson(rng: Rng, o: Outline, sites: Site[], count: number, rMin: number, rMax: number, gMin: number, gMax: number, bigFirst = 0, tries = 2600): number {
  let added = 0;
  for (let t = 0; t < tries && added < count; t++) {
    const x = rng.range(-BOUND, BOUND), z = rng.range(-BOUND, BOUND);
    const r = added < bigFirst ? rng.range(Math.max(rMin, 12), rMax) : rng.range(rMin, rMax);
    if (o.value(x, z) < r * 0.6 + 4) continue;
    if (!fits(sites, x, z, r, rng.range(gMin, gMax))) continue;
    sites.push({ x, z, r, tags: [] }); added++;
  }
  return added;
}
/** Deepest interior point of the outline near (tx, tz). */
function interiorPoint(o: Outline, tx: number, tz: number, minVal: number): [number, number] {
  let best = -1e9, bx = tx, bz = tz;
  for (let z = -150; z <= 150; z += 5) for (let x = -150; x <= 150; x += 5) {
    const v = o.value(x, z); if (v < minVal) continue;
    const score = -len(x - tx, z - tz) + Math.min(v, minVal + 8) * 0.5;
    if (score > best) { best = score; bx = x; bz = z; }
  }
  return [bx, bz];
}
function placeAround(rng: Rng, o: Outline, sites: Site[], cx: number, cz: number, dMin: number, dMax: number, r: number, prefer: number, spread = PI): [number, number] | null {
  for (let k = 0; k < 64; k++) {
    const a = prefer + (k === 0 ? 0 : rng.range(-spread, spread) * Math.min(1, 0.25 + k / 24));
    const d = rng.range(dMin, dMax);
    const x = cx + dsin(a) * d, z = cz + dcos(a) * d;
    if (o.value(x, z) >= r * 0.75 + 5 && fits(sites, x, z, r, 8)) return [x, z];
  }
  return null;
}

function templateSites(rng: Rng, p: PatternParams, o: Outline & { axis: number }): { sites: Site[]; edges: Array<[number, number, number?]> | null; blobs: Blob[] } {
  const sites: Site[] = [], blobs: Blob[] = [];
  const dom = p.dominant;
  if (dom === 'canyon') return { ...canyonSites(rng, p, o, blobs), blobs };
  if (dom === 'centralPlaza') {
    const [hx, hz] = interiorPoint(o, o.cx, o.cz, 36);
    const hr = rng.range(25, 30);
    sites.push({ x: hx, z: hz, r: hr, kind: 'plaza', role: 'start', tags: ['hub'] });
    const cr = rng.range(19, 23);
    const cp = placeAround(rng, o, sites, hx, hz, hr + cr + 10, hr + cr + 17, cr, PI + rng.range(-0.5, 0.5), PI * 0.8);
    if (cp) sites.push({ x: cp[0], z: cp[1], r: cr, kind: 'core', role: 'core', tags: [] });
    poisson(rng, o, sites, p.nodeCount - sites.length, 10.5, 18, 9, 30, 7);
  } else if (dom === 'splitIsles') {
    let isl: Site[] = [];
    const want = Math.max(7, p.islandTarget + 2);
    const gap = 2 * p.margin + p.minVoid;
    for (let pass = 0; pass < 4 && isl.length < want - 1; pass++) {
      const k = 1 - pass * 0.12, cur: Site[] = [];
      for (let t = 0; t < 3000 && cur.length < want; t++) {
        const R = (cur.length < 3 ? rng.range(33, 41) : rng.range(26, 35)) * k;
        const x = rng.range(-BOUND, BOUND), z = rng.range(-BOUND, BOUND);
        if (o.value(x, z) < R * 0.3) continue;
        // islands keep a bridgeable gap: not closer than `gap`, and within bridge reach of one (first tries: two) islands
        if (!fits(cur, x, z, R, gap + rng.range(0, 6))) continue;
        const near = cur.filter((s) => len(s.x - x, s.z - z) - s.r - R < gap + 24).length;
        if (cur.length && near < (cur.length >= 2 && t < 2000 ? 2 : 1)) continue;
        cur.push({ x, z, r: R, tags: [] });
      }
      if (cur.length > isl.length) isl = cur;
    }
    // start island: big island near the centroid; core island: farthest big island from it
    let si = 0, bs = -1e9;
    isl.forEach((s, i) => { const sc = s.r * 2 - len(s.x - o.cx, s.z - o.cz) * 0.4; if (s.r >= 24 && sc > bs) { bs = sc; si = i; } });
    let ci = -1, bc = -1;
    isl.forEach((s, i) => { if (i === si || s.r < 22) return; const d = len(s.x - isl[si].x, s.z - isl[si].z); if (d > bc) { bc = d; ci = i; } });
    isl.forEach((I, i) => {
      const first = sites.length;
      if (i === si) sites.push({ x: I.x, z: I.z, r: rng.range(15, 17), kind: 'plaza', role: 'start', island: i, tags: [] });
      else if (i === ci) sites.push({ x: I.x, z: I.z, r: clamp(I.r * 0.72, 18, 22), kind: 'core', role: 'core', island: i, tags: [] });
      const k = (I.r >= 32 ? 4 : I.r >= 26 ? 3 : 2) - (sites.length > first ? 1 : 0);
      for (let t = 0, added = 0; t < 500 && added < k; t++) {
        const r = added === 0 && sites.length === first ? rng.range(12, 15) : rng.range(9.5, 13);
        const a = rng.range(0, TAU), d = rng.range(0, Math.max(0, I.r - r * 0.35));
        const x = I.x + dsin(a) * d, z = I.z + dcos(a) * d;
        if (o.value(x, z) < r * 0.3) continue;
        if (!fits(sites, x, z, r, rng.range(2, 5))) continue;
        sites.push({ x, z, r, island: i, tags: [] }); added++;
      }
      if (sites.length === first) sites.push({ x: I.x, z: I.z, r: I.r * 0.6, island: i, tags: [] });
      blobs.push({ x: I.x, z: I.z, r: I.r * rng.range(0.9, 1.0), site: first });
    });
  } else {
    // openRuins / crystalDense: core near the centroid, start 70–105 m away, Poisson fill
    const [cx, cz] = interiorPoint(o, o.cx, o.cz, 28);
    const cr = rng.range(19, 23);
    sites.push({ x: cx, z: cz, r: cr, kind: 'core', role: 'core', tags: [] });
    const sr = rng.range(15, 17);
    const sp = placeAround(rng, o, sites, cx, cz, 72, 105, sr, rng.range(0, TAU), PI);
    if (sp) sites.push({ x: sp[0], z: sp[1], r: sr, kind: 'plaza', role: 'start', tags: [] });
    const open = dom === 'openRuins';
    poisson(rng, o, sites, p.nodeCount - sites.length, open ? 12 : 10.5, open ? 20 : 17, open ? 6 : 10, open ? 16 : 32, 7);
  }
  return { sites, edges: null, blobs };
}

function canyonSites(rng: Rng, p: PatternParams, o: Outline & { axis: number }, blobs: Blob[]): { sites: Site[]; edges: Array<[number, number, number?]> } {
  const ax = dsin(o.axis), az = dcos(o.axis), px = az, pz = -ax;
  const at = (u: number, v: number): [number, number] => [o.cx + ax * u + px * v, o.cz + az * u + pz * v];
  const range = (v: number, need: number): [number, number] => {
    let u0 = 1e9, u1 = -1e9;
    for (let u = -180; u <= 180; u += 2) { const [x, z] = at(u, v); if (o.value(x, z) >= need) { u0 = Math.min(u0, u); u1 = Math.max(u1, u); } }
    return [u0, u1];
  };
  // lane count from the outline width
  let width = 0; for (let v = -100; v <= 100; v += 2) { const [x, z] = at(0, v); if (o.value(x, z) > 14) width += 2; }
  const lanes = width > 108 ? 3 : 2;
  const sp = lanes === 3 ? rng.range(40, 47) : rng.range(48, 56);
  const offs = lanes === 3 ? [-sp, 0, sp] : [-sp / 2, sp / 2];
  const [U0, U1] = range(0, 22);
  const sites: Site[] = [], edges: Array<[number, number, number?]> = [];
  const flip = rng.chance(0.5) ? 1 : -1;
  const sU = flip > 0 ? U0 + 18 : U1 - 18, cU = flip > 0 ? U1 - 22 : U0 + 22;
  const [sx, sz] = at(sU, 0), [cx, cz] = at(cU, 0);
  sites.push({ x: sx, z: sz, r: rng.range(16, 17.5), kind: 'plaza', role: 'start', tags: [] });
  sites.push({ x: cx, z: cz, r: rng.range(19, 22), kind: 'core', role: 'core', tags: [] });
  const laneNodes: number[][] = [];
  for (const v of offs) {
    const [l0, l1] = range(v, 14);
    const list: number[] = [];
    const lo = Math.max(l0 + 8, Math.min(sU, cU) + 26), hi = Math.min(l1 - 8, Math.max(sU, cU) - 30);
    let u = lo + rng.range(0, 4);
    while (u <= hi) {
      const r = rng.range(12.5, 16);
      const [x, z] = at(u, v + rng.range(-5, 5));
      if (o.value(x, z) >= r * 0.5 + 2 && fits(sites, x, z, r, 3)) {
        list.push(sites.length);
        sites.push({ x, z, r, kind: 'canyon', tags: ['lane'], shape: 'capsule', ax, az });
      }
      u += rng.range(26, 34);
    }
    if (flip < 0) list.reverse();
    laneNodes.push(list);
  }
  for (const list of laneNodes) {
    if (!list.length) continue;
    edges.push([0, list[0], rng.range(16, 19)]);
    for (let i = 0; i + 1 < list.length; i++) edges.push([list[i], list[i + 1], rng.range(18, 23)]);
    edges.push([list[list.length - 1], 1, rng.range(16, 19)]);
  }
  // cross links between adjacent lanes (1–2 each)
  for (let l = 0; l + 1 < laneNodes.length; l++) {
    const A = laneNodes[l], B = laneNodes[l + 1];
    if (A.length < 3 || B.length < 3) continue;
    const k = rng.chance(0.55) ? 2 : 1, used = new Set<number>();
    for (let c = 0; c < k; c++) {
      const i = rng.int(1, A.length - 2);
      if (used.has(i)) continue; used.add(i);
      let bj = B[1], bd = 1e9;
      for (const j of B.slice(1, -1)) { const d = len(sites[A[i]].x - sites[j].x, sites[A[i]].z - sites[j].z); if (d < bd) { bd = d; bj = j; } }
      edges.push([A[i], bj, rng.range(11, 14)]);
      sites[A[i]].kind = 'crossroads'; sites[bj].kind = 'crossroads';
    }
  }
  // rock mass between neighbouring lanes (becomes Blocked ridge walls): filler blobs along the mid-lines
  for (let l = 0; l + 1 < offs.length; l++) {
    const vm = (offs[l] + offs[l + 1]) / 2, A = laneNodes[l], B = laneNodes[l + 1];
    if (!A.length || !B.length) continue;
    const us = [...A, ...B].map((i) => ax * (sites[i].x - o.cx) + az * (sites[i].z - o.cz));
    for (let u = Math.min(...us); u <= Math.max(...us); u += 14) {
      const [x, z] = at(u, vm);
      if (o.value(x, z) >= 8) blobs.push({ x, z, r: sp * 0.42, site: 0 });
    }
  }
  // lane-side alcoves (terraces / temples) for variety
  for (const list of laneNodes) for (const i of list) {
    if (sites[i].kind !== 'canyon' || !rng.chance(0.4)) continue;
    sites[i].kind = undefined; sites[i].shape = 'circle'; sites[i].r = Math.max(sites[i].r, rng.range(13, 15));
  }
  return { sites, edges };
}

// ---- graph helpers ---------------------------------------------------------------------------------------------------
class DSU { p: number[]; constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); }
  f(i: number): number { while (this.p[i] !== i) { this.p[i] = this.p[this.p[i]]; i = this.p[i]; } return i; }
  u(a: number, b: number): boolean { a = this.f(a); b = this.f(b); if (a === b) return false; if (a < b) this.p[b] = a; else this.p[a] = b; return true; } }

/** Articulation points of the subgraph induced by `active` nodes. */
export function articulationPoints(n: number, edges: Array<[number, number]>, active: (i: number) => boolean): number[] {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) if (active(a) && active(b)) { adj[a].push(b); adj[b].push(a); }
  const disc = new Array(n).fill(-1), low = new Array(n).fill(0), out = new Set<number>();
  let time = 0;
  const dfs = (u: number, parent: number) => {
    disc[u] = low[u] = time++; let children = 0;
    for (const v of adj[u]) {
      if (disc[v] < 0) { children++; dfs(v, u); low[u] = Math.min(low[u], low[v]); if (parent >= 0 && low[v] >= disc[u]) out.add(u); }
      else if (v !== parent) low[u] = Math.min(low[u], disc[v]);
    }
    if (parent < 0 && children > 1) out.add(u);
  };
  for (let i = 0; i < n; i++) if (active(i) && disc[i] < 0) dfs(i, -1);
  return [...out].sort((a, b) => a - b);
}
function components(n: number, edges: Array<[number, number]>, active: (i: number) => boolean): number[] {
  const d = new DSU(n);
  for (const [a, b] of edges) if (active(a) && active(b)) d.u(a, b);
  return Array.from({ length: n }, (_, i) => (active(i) ? d.f(i) : -1));
}

// ---- main ------------------------------------------------------------------------------------------------------------
export function buildLayout(rng: Rng, p: PatternParams, noiseSeed: number): Plan {
  const outline = makeOutline(rng, p.outline);
  const { sites, edges: fixedEdges, blobs: siteBlobs } = templateSites(rng, p, outline);
  // guarantee a start and a core even if a template ran out of room
  if (!sites.some((s) => s.role === 'start')) {
    const big = sites.filter((s) => !s.role).sort((a, b) => b.r - a.r)[0];
    if (big) { big.role = 'start'; big.kind = 'plaza'; big.r = Math.max(big.r, 14); } else { const [x, z] = interiorPoint(outline, outline.cx, outline.cz, 20); sites.push({ x, z, r: 15, kind: 'plaza', role: 'start', tags: [] }); }
  }
  if (!sites.some((s) => s.role === 'core')) {
    const st = sites.find((s) => s.role === 'start')!;
    let best: Site | undefined, bd = -1;
    for (const s of sites) if (!s.role && s.r >= 12) { const d = len(s.x - st.x, s.z - st.z); if (d > bd) { bd = d; best = s; } }
    if (best) { best.role = 'core'; best.kind = 'core'; best.r = Math.max(best.r, 17); }
  }
  // secret spur nodes near the outer edge
  const nSecret = rng.int(1, 2);
  let secrets = 0;
  for (let t = 0; t < 40 && secrets < nSecret; t++) {
    const host = rng.pick(sites);
    if (host.role || host.tags.includes('secretHost')) continue;
    const ox = host.x - outline.cx, oz = host.z - outline.cz, ol = len(ox, oz) || 1;
    const a = yawTo(ox / ol, oz / ol) + rng.range(-0.9, 0.9);
    const r = rng.range(6.5, 8), d = host.r + r + rng.range(8, 13);
    const x = host.x + dsin(a) * d, z = host.z + dcos(a) * d;
    if (outline.value(x, z) < r * 0.6 + 2 || !fits(sites, x, z, r, 6)) continue;
    host.tags.push('secretHost');
    sites.push({ x, z, r, kind: 'secret', role: 'secret', island: host.island, tags: ['secret', 'host:' + sites.indexOf(host)] });
    secrets++;
  }

  const N = sites.length;
  const nodes: GNode[] = sites.map((s, id) => ({
    id, kind: s.kind ?? 'plaza', x: s.x, z: s.z, radius: s.r, elevation: 0, island: -1, tags: [...s.tags],
    shape: s.shape ?? 'circle', ax: s.ax ?? 0, az: s.az ?? 1, hl: 0, hw: s.r, role: s.role ?? '', linkDirs: [],
  }));
  const kindSet = sites.map((s) => s.kind !== undefined);
  const isSecret = (i: number) => nodes[i].role === 'secret';
  const gapOf = (a: number, b: number) => len(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z) - nodes[a].radius - nodes[b].radius;
  const throughOther = (a: number, b: number) => {
    for (let k = 0; k < N; k++) if (k !== a && k !== b && segDist(nodes[k].x, nodes[k].z, nodes[a].x, nodes[a].z, nodes[b].x, nodes[b].z) < nodes[k].radius + 9) return true;
    return false;
  };
  const edges: Array<[number, number]> = [], widths = new Map<string, number>(), loops = new Set<string>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const hasEdge = (a: number, b: number) => widths.has(key(a, b));
  const addEdge = (a: number, b: number, w: number, loop: boolean) => { if (a === b || hasEdge(a, b)) return; edges.push(a < b ? [a, b] : [b, a]); widths.set(key(a, b), w); if (loop) loops.add(key(a, b)); };
  const crossesExisting = (a: number, b: number) => edges.some(([c, d]) => c !== a && c !== b && d !== a && d !== b &&
    segmentsCross(nodes[a].x, nodes[a].z, nodes[b].x, nodes[b].z, nodes[c].x, nodes[c].z, nodes[d].x, nodes[d].z));
  const lw = () => rng.range(p.linkWidth[0], p.linkWidth[1]);
  const maxGap = p.dominant === 'splitIsles' ? 72 : 62;

  // candidate edges: Gabriel graph over non-secret nodes
  const cand: Array<{ a: number; b: number; w: number }> = [];
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
    if (isSecret(a) || isSecret(b)) continue;
    const mx = (nodes[a].x + nodes[b].x) / 2, mz = (nodes[a].z + nodes[b].z) / 2;
    const ex = nodes[a].x - nodes[b].x, ez = nodes[a].z - nodes[b].z, r2 = (ex * ex + ez * ez) / 4;
    let ok = true;
    for (let k = 0; k < N && ok; k++) {
      if (k === a || k === b || isSecret(k)) continue;
      const kx = nodes[k].x - mx, kz = nodes[k].z - mz;
      if (kx * kx + kz * kz < r2) ok = false;
    }
    const g = gapOf(a, b);
    if (!ok || g > maxGap || throughOther(a, b)) continue;
    cand.push({ a, b, w: g + rng.range(0, 6) });
  }
  cand.sort((x, y) => x.w - y.w || x.a - y.a || x.b - y.b);
  if (fixedEdges) {
    for (const [a, b, w] of fixedEdges) addEdge(a, b, w ?? lw(), false);
  } else {
    const dsu = new DSU(N);
    const hub = nodes.findIndex((n) => n.tags.includes('hub'));
    if (hub >= 0) for (const c of cand) if ((c.a === hub || c.b === hub) && dsu.u(c.a, c.b)) addEdge(c.a, c.b, lw() + 2, false);
    for (const c of cand) if (dsu.u(c.a, c.b)) addEdge(c.a, c.b, lw(), false);
    for (const c of cand) if (!hasEdge(c.a, c.b) && rng.chance(p.loopRatio) && !crossesExisting(c.a, c.b)) addEdge(c.a, c.b, lw(), true);
  }
  // connect any leftover component to its nearest neighbour
  for (let guard = 0; guard < N; guard++) {
    const comp = components(N, edges, (i) => !isSecret(i));
    const root = comp[nodes.findIndex((n) => n.role === 'start')];
    let best: [number, number] | null = null, bd = 1e9;
    for (let a = 0; a < N; a++) if (comp[a] === root) for (let b = 0; b < N; b++) if (comp[b] >= 0 && comp[b] !== root) {
      const g = gapOf(a, b); if (g < bd && !throughOther(a, b)) { bd = g; best = [a, b]; }
    }
    if (!best) break;
    addEdge(best[0], best[1], lw(), false);
  }
  // 2-connectivity repair over the major (non-secret) nodes
  for (let guard = 0; guard < 16; guard++) {
    const aps = articulationPoints(N, edges, (i) => !isSecret(i));
    if (!aps.length) break;
    let added = false;
    for (const v of aps) {
      const comp = components(N, edges, (i) => !isSecret(i) && i !== v);
      let best: [number, number] | null = null, bd = 1e9;
      for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) {
        if (comp[a] < 0 || comp[b] < 0 || comp[a] === comp[b] || hasEdge(a, b)) continue;
        const g = gapOf(a, b);
        if (g > maxGap * 1.35 || g >= bd || throughOther(a, b) || crossesExisting(a, b)) continue;
        bd = g; best = [a, b];
      }
      if (best) { addEdge(best[0], best[1], lw(), true); added = true; break; }
    }
    if (!added) break;
  }
  // secret spurs
  for (const n of nodes) if (n.role === 'secret') {
    const host = +(n.tags.find((t) => t.startsWith('host:'))!.slice(5));
    addEdge(n.id, host, rng.range(6, 7.5), false);
  }

  // ---- islands --------------------------------------------------------------------------------------------------------
  const isl = new DSU(N);
  const needGap = 2 * p.margin + p.minVoid;
  if (p.dominant === 'splitIsles') {
    for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) if (sites[a].island !== undefined && sites[a].island === sites[b].island) isl.u(a, b);
    for (const n of nodes) if (n.role === 'secret') { const h = +(n.tags.find((t) => t.startsWith('host:'))!.slice(5)); if (gapOf(n.id, h) < needGap) isl.u(n.id, h); }
  } else {
    // cut the (islandTarget-1) widest tree edges that leave room for a void gap
    const tree = new DSU(N), treeEdges: Array<[number, number, number]> = [];
    const sorted = [...edges].sort((x, y) => gapOf(x[0], x[1]) - gapOf(y[0], y[1]) || x[0] - y[0] || x[1] - y[1]);
    for (const [a, b] of sorted) if (tree.u(a, b)) treeEdges.push([a, b, gapOf(a, b)]);
    const cuttable = treeEdges.filter((e) => e[2] >= needGap + 3).sort((x, y) => y[2] - x[2] || x[0] - y[0]);
    const cut = new Set(cuttable.slice(0, Math.max(0, p.islandTarget - 1)).map((e) => key(e[0], e[1])));
    for (const [a, b] of treeEdges) if (!cut.has(key(a, b))) isl.u(a, b);
  }
  // merge islands whose shapes would touch (blobs count as shapes of their island)
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++) if (isl.f(a) !== isl.f(b) && gapOf(a, b) < needGap) isl.u(a, b);
  for (const b1 of siteBlobs) for (let k = 0; k < N; k++) if (isl.f(b1.site) !== isl.f(k) && len(b1.x - nodes[k].x, b1.z - nodes[k].z) - b1.r - nodes[k].radius < needGap) isl.u(b1.site, k);
  for (let i = 0; i < siteBlobs.length; i++) for (let j = i + 1; j < siteBlobs.length; j++) {
    const A = siteBlobs[i], B = siteBlobs[j];
    if (isl.f(A.site) !== isl.f(B.site) && len(A.x - B.x, A.z - B.z) - A.r - B.r < needGap) isl.u(A.site, B.site);
  }
  const islandIds = new Map<number, number>();
  for (const n of nodes) { const r = isl.f(n.id); if (!islandIds.has(r)) islandIds.set(r, islandIds.size); n.island = islandIds.get(r)!; }
  const islandCount = islandIds.size;
  const islandSize = new Array(islandCount).fill(0); for (const n of nodes) islandSize[n.island]++;

  // ---- kinds ----------------------------------------------------------------------------------------------------------
  const signature: NodeKind = p.dominant === 'crystalDense' ? 'crystalField' : p.dominant === 'openRuins' ? 'ruinPlaza' : p.dominant === 'canyon' ? 'canyon' : p.dominant === 'splitIsles' ? 'islet' : 'plaza';
  const kw: Partial<Record<NodeKind, number>> = { ...p.kindWeights };
  const order = nodes.filter((n) => !kindSet[n.id] && !n.role).sort((a, b) => b.radius - a.radius || a.id - b.id);
  for (const n of order) {
    const single = islandSize[n.island] === 1;
    const nearEdge = outline.value(n.x, n.z) < n.radius + 16;
    const kinds = Object.keys(kw) as NodeKind[];
    const weight = (k: NodeKind) => {
      let w = kw[k] ?? 0;
      if (k === 'temple' && n.radius < 13) return 0;
      if ((k === 'plaza' || k === 'colonnade') && n.radius < 11.5) return 0;
      if (k === 'ruinPlaza' && n.radius < 10) return 0;
      if (k === 'islet') w = single ? w * 3 + 1 : 0;
      if (k === 'cliffEdge') w = nearEdge ? w * 1.5 : 0;
      if (k === 'canyon') w *= 0.4;
      return w;
    };
    if (!kinds.some((k) => weight(k) > 0)) { n.kind = 'highland'; continue; }
    n.kind = rng.weighted(kinds, weight);
    kw[n.kind] = (kw[n.kind] ?? 0) * (n.kind === signature ? 0.9 : 0.6);
  }
  if (!nodes.some((n) => n.kind === 'temple')) {
    const t = nodes.filter((n) => !n.role && n.radius >= 13 && n.kind !== signature).sort((a, b) => b.radius - a.radius || a.id - b.id)[0];
    if (t) t.kind = 'temple';
  }
  for (const n of nodes) {
    if (n.kind === 'colonnade') n.shape = 'capsule';
    if (n.shape === 'capsule') { n.hl = n.kind === 'colonnade' ? n.radius * 0.55 : n.radius * 0.7; n.hw = n.kind === 'colonnade' ? n.radius * 0.72 : n.radius; }
  }

  // ---- elevations -----------------------------------------------------------------------------------------------------
  const A = p.elevAmp;
  const islandBase = Array.from({ length: islandCount }, () => Math.round(rng.range(-0.5, 1) * A * 2) / 2);
  const startId = nodes.findIndex((n) => n.role === 'start');
  islandBase[nodes[startId].island] = 0;
  for (const n of nodes) {
    let off: number;
    switch (n.kind) {
      case 'highland': off = Math.max(2.5, rng.range(0.8, 1.3) * A); break;
      case 'terrace': off = Math.max(1.8, rng.range(0.6, 1.0) * A); break;
      case 'core': off = p.dominant === 'canyon' ? rng.range(0, 1) : Math.max(1.6, rng.range(0.5, 1) * A); break;
      case 'temple': off = rng.range(0.2, 0.5) * A; break;
      case 'basin': off = -Math.max(1.2, rng.range(0.4, 0.7) * A); break;
      case 'shallows': off = -rng.range(0.2, 0.4) * A; break;
      case 'cliffEdge': off = rng.range(0, 0.4) * A; break;
      case 'canyon': case 'crossroads': off = rng.range(-0.3, 0.3); break;
      default: off = rng.range(-0.25, 0.35) * A;
    }
    n.elevation = n.role === 'start' ? 0 : islandBase[n.island] + off;
  }
  const inter = (a: number, b: number) => nodes[a].island !== nodes[b].island;
  const dmax = (a: number, b: number) => inter(a, b) ? 1.0 : clamp((gapOf(a, b) - 4) / 2.3, 0.25, 6);
  // also constrain touching same-island pairs that are not linked (their floors would meet in a crease)
  const pairs: Array<[number, number]> = edges.map(([a, b]) => [a, b]);
  for (let a = 0; a < N; a++) for (let b = a + 1; b < N; b++)
    if (!inter(a, b) && gapOf(a, b) < 7 && !edges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) pairs.push([a, b]);
  for (let it = 0; it < 40; it++) {
    let worst = 0;
    for (const [a, b] of pairs) {
      const d = nodes[b].elevation - nodes[a].elevation, m = dmax(a, b), ex = Math.abs(d) - m;
      if (ex <= 1e-4) continue;
      worst = Math.max(worst, ex);
      const s = d > 0 ? 1 : -1;
      if (a === startId) nodes[b].elevation -= s * ex;
      else if (b === startId) nodes[a].elevation += s * ex;
      else { nodes[a].elevation += s * ex / 2; nodes[b].elevation -= s * ex / 2; }
    }
    if (worst < 1e-3) break;
  }
  for (const n of nodes) n.elevation = Math.round(n.elevation * 100) / 100;

  // ---- links ----------------------------------------------------------------------------------------------------------
  const links: GLink[] = [];
  for (const [a, b] of edges) {
    const na = nodes[a], nb = nodes[b];
    const L = len(nb.x - na.x, nb.z - na.z);
    const link: GLink = { id: links.length, a, b, kind: 'ground', width: widths.get(key(a, b))!, loop: loops.has(key(a, b)), inter: na.island !== nb.island, len: L };
    if (link.inter) {
      // bridge vs natural causeway; raster converts bridges whose real void span is too short / too long
      link.kind = rng.chance(p.bridgePref) && firstAvailable('Bridge_A') ? 'bridge' : 'causeway';
      link.width = link.kind === 'bridge' ? 4.3 : rng.range(7.5, 9.5);
    } else {
      const dh = Math.abs(na.elevation - nb.elevation), Lb = gapOf(a, b);
      if (dh >= 1.4 && Lb >= 2.15 * dh + 2.5) {
        const wide = link.width >= 10 || na.role === 'core' || nb.role === 'core';
        const mod = wide ? firstAvailable('StairsWide_A', 'Stairs_A') : firstAvailable('Stairs_A', 'StairsWide_A');
        if (mod) {
          const n = Math.max(1, Math.ceil(dh / 2.5)), sc = dh / (2 * n), run = 4 * sc * n;
          const modW = (mod === 'StairsWide_A' ? 9.42 : 5.65) * sc;
          const hiIsB = nb.elevation > na.elevation;
          const rHi = hiIsB ? nb.radius : na.radius;
          const topD = rHi - 0.8;                         // distance of the stair top from the high node centre
          const tTop = hiIsB ? 1 - topD / L : topD / L;
          const tBot = hiIsB ? tTop - run / L : tTop + run / L;
          link.kind = 'stairs'; link.stairModule = mod; link.stairN = n; link.stairScale = sc;
          link.s0 = Math.min(tTop, tBot); link.s1 = Math.max(tTop, tBot);
          link.width = Math.max(modW + 1.2, Math.min(link.width, modW + 4));
        } else link.kind = 'ramp';
      } else if (dh >= 0.5) link.kind = 'ramp';
    }
    links.push(link);
    na.linkDirs.push(yawTo(nb.x - na.x, nb.z - na.z)); nb.linkDirs.push(yawTo(na.x - nb.x, na.z - nb.z));
  }
  // colonnade capsule axes follow their first link
  for (const n of nodes) if (n.shape === 'capsule' && n.kind === 'colonnade' && n.linkDirs.length) { n.ax = dsin(n.linkDirs[0]); n.az = dcos(n.linkDirs[0]); }

  // ---- fill triangles -------------------------------------------------------------------------------------------------
  const fills: FillTri[] = [];
  const adj: Set<number>[] = Array.from({ length: N }, () => new Set());
  for (const l of links) if (!l.inter) { adj[l.a].add(l.b); adj[l.b].add(l.a); }
  for (const l of links) {
    if (l.inter) continue;
    const a = Math.min(l.a, l.b), b = Math.max(l.a, l.b);
    for (const c of [...adj[a]].sort((x, y) => x - y)) {
      if (c <= b || !adj[b].has(c)) continue;
      const e = Math.max(len(nodes[a].x - nodes[b].x, nodes[a].z - nodes[b].z), len(nodes[a].x - nodes[c].x, nodes[a].z - nodes[c].z), len(nodes[b].x - nodes[c].x, nodes[b].z - nodes[c].z));
      if (e > p.fillMaxEdge || isSecret(a) || isSecret(b) || isSecret(c)) continue;
      fills.push({ a, b, c, island: nodes[a].island });
    }
  }
  for (const n of nodes) { if (n.role) n.tags.push(n.role); }
  return {
    params: p, outline, nodes, links, fills, islands: islandCount,
    blobs: siteBlobs.map((b) => ({ x: b.x, z: b.z, r: b.r, island: nodes[b.site].island })),
    start: startId, core: nodes.findIndex((n) => n.role === 'core'), noiseSeed,
  };
}

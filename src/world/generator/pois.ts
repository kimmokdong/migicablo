// Stage e — POIs. Seal nodes are chosen on the real walk grid (geodesic distance from the start): 5 seals on distinct
// landmarks, nearest 60–110 m, farthest ≥ 180 m when the world allows, spread over islands / terrain kinds. Then the
// Core, a chest/altar within ~40 m of the start, chests (some guarded), elemental altars from the run's pool,
// crucibles (far, guarded), cursed altars, springs, tablets and resonance crystals. Each POI gets its landmark module.
import type { Rng } from '../../core/rng';
import type { ElementId } from '../../data/elements';
import { Walk, type Poi, type PoiKind } from '../types';
import { has } from './catalogue';
import { PI, TAU, dcos, dsin, len, yawTo } from './dmath';
import { geodesic, nearestCell } from './grid';
import type { GNode, Gen } from './plan';
import { keepDisc, place } from './placer';

export function hAt(g: Gen, x: number, z: number): number {
  const s = g.s; let fx = x + g.half, fz = z + g.half;
  fx = Math.min(g.n - 0.0001, Math.max(0, fx)); fz = Math.min(g.n - 0.0001, Math.max(0, fz));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, h = g.height;
  return (h[iz * s + ix] * (1 - tx) + h[iz * s + ix + 1] * tx) * (1 - tz) + (h[(iz + 1) * s + ix] * (1 - tx) + h[(iz + 1) * s + ix + 1] * tx) * tz;
}

const MODULE: Partial<Record<PoiKind, string[]>> = {
  seal: ['SealDevice_A'], core: ['CoreEngine_A'], chest: ['Chest_A'], guardedChest: ['ChestGuarded_A', 'Chest_A'], altar: ['Altar_A'],
  cursedAltar: ['AltarCursed_A', 'Altar_A'], crucible: ['Crucible_A'], spring: ['ManaSpring_A'], tablet: ['EchoTablet_A', 'EchoTablet_B'], resCrystal: ['ResonanceCrystal_A'],
};

export interface PoiContext { geo: Float32Array; nodeDist: number[] }

/** Geodesic distance from the start over the bare walk grid; per-node distance at the nearest walkable cell. */
export function poiContext(g: Gen): PoiContext {
  const { n, half, walk, plan } = g;
  const mask = new Uint8Array(n * n); for (let i = 0; i < n * n; i++) mask[i] = walk[i] === Walk.Open ? 1 : 0;
  const st = plan.nodes[plan.start];
  const geo = geodesic(n, mask, [nearestCell(n, half, mask, st.x, st.z, 12)]);
  const nodeDist = plan.nodes.map((nd) => { const c = nearestCell(n, half, mask, nd.x, nd.z, 10); return c >= 0 ? geo[c] : Infinity; });
  return { geo, nodeDist };
}

/** Choose the 5 seal nodes (marks role 'seal'). */
export function chooseSeals(g: Gen, rng: Rng, ctx: PoiContext): number[] {
  const nodes = g.plan.nodes;
  const ring = (nd: GNode) => {
    let pts = 0;
    for (let r = 22; r <= 30; r += 4) for (let k = 0; k < 32; k++) {
      const a = (k / 32) * TAU, X = Math.floor(nd.x + dsin(a) * r + g.half), Z = Math.floor(nd.z + dcos(a) * r + g.half);
      if (X >= 0 && Z >= 0 && X < g.n && Z < g.n && Number.isFinite(ctx.geo[Z * g.n + X])) pts++;
    }
    return pts;
  };
  const ok = (nd: GNode, rmin: number) => !nd.role && nd.radius >= rmin && Number.isFinite(ctx.nodeDist[nd.id]) && ctx.nodeDist[nd.id] >= 35 && ring(nd) >= 24;
  let cand = nodes.filter((nd) => ok(nd, 10));
  if (cand.length < 5) cand = nodes.filter((nd) => ok(nd, 7.5));
  if (cand.length <= 5) { for (const c of cand) c.role = 'seal'; return cand.map((c) => c.id); }
  const maxD = Math.max(...cand.map((c) => ctx.nodeDist[c.id]));
  const st = nodes[g.plan.start];
  let best: GNode[] = [], bs = -1e9;
  for (let t = 0; t < 320; t++) {
    const set = rng.shuffle([...cand]).slice(0, 5);
    const d = set.map((s) => ctx.nodeDist[s.id]).sort((a, b) => a - b);
    let score = 0;
    score -= d[0] < 62 ? 60 + (62 - d[0]) * 4 : d[0] > 108 ? 60 + (d[0] - 108) * 4 : 0;
    if (maxD >= 188) score -= Math.max(0, 184 - d[4]) > 0 ? 60 + (184 - d[4]) * 3 : 0;
    let minPair = 1e9;
    for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) minPair = Math.min(minPair, len(set[i].x - set[j].x, set[i].z - set[j].z));
    score -= Math.max(0, 48 - minPair) * 2;
    const nk = new Set(set.map((s) => s.kind)).size, ni = new Set(set.map((s) => s.island)).size;
    score += nk * 9 + Math.min(3, ni) * 8;
    if (nk < 2 && ni < 2) score -= 200;            // hard: ≥ 2 terrain types or ≥ 2 islands
    const sectors = new Set(set.map((s) => Math.floor(((yawTo(s.x - st.x, s.z - st.z) + PI) / TAU) * 6) % 6)).size;
    score += sectors * 4;
    for (const s of set) score += s.kind === 'temple' || s.kind === 'ruinPlaza' || s.kind === 'crystalField' || s.kind === 'highland' ? 2 : 0;
    score += rng.next() * 0.01;
    if (score > bs) { bs = score; best = set; }
  }
  best.sort((a, b) => ctx.nodeDist[a.id] - ctx.nodeDist[b.id] || a.id - b.id);
  for (const s of best) { s.role = 'seal'; if (!s.tags.includes('seal')) s.tags.push('seal'); }
  return best.map((s) => s.id);
}

export function placePois(g: Gen, rng: Rng, ctx: PoiContext, sealIds: number[], pool: ElementId[]): void {
  const { nodes } = g.plan;
  const pois = g.pois;
  const add = (kind: PoiKind, x: number, z: number, rotY: number, nodeId: number, extra: Partial<Poi> = {}) => {
    const p: Poi = { id: pois.length, kind, x: r3(x), y: r3(hAt(g, x, z)), z: r3(z), rotY: r4(rotY), nodeId, ...extra };
    pois.push(p);
    const mod = (MODULE[kind] ?? []).find(has);
    if (mod) place(g, rng, mod, x, z, rotY, 1, { nodeId, keepOk: 3, overlap: true, arenaOk: true, tol: 3, ground: 'any', y: p.y - 0.03 });
    return p;
  };
  const used = new Map<number, number>();    // node → minor POI count
  const taken: Array<[number, number, number]> = [];
  const free = (x: number, z: number, sep: number) => taken.every(([tx, tz, r]) => len(tx - x, tz - z) >= Math.max(sep, r));
  /** Find a spot in node `nd` between radius fractions; must be Open, off corridors/arenas, clear around. */
  const spot = (nd: GNode, f0: number, f1: number, clear: number, sep = 7): [number, number] | null => {
    for (let t = 0; t < 40; t++) {
      const a = rng.range(0, TAU), r = nd.radius * (f0 + (f1 - f0) * rng.next());
      const x = nd.x + dsin(a) * r, z = nd.z + dcos(a) * r;
      if (!free(x, z, sep) || !clearAround(g, x, z, clear)) continue;
      return [x, z];
    }
    return null;
  };
  // start, core, seals at node centres (arenas kept clear)
  const st = nodes[g.plan.start];
  add('start', st.x, st.z, st.linkDirs[0] ?? 0, st.id); taken.push([st.x, st.z, 13.5]);
  keepDisc(g, st.x, st.z, 12.5, 2);
  const core = nodes[g.plan.core];
  if (core) {
    keepDisc(g, core.x, core.z, Math.min(core.radius - 2, 15), 2);
    add('core', core.x, core.z, yawTo(st.x - core.x, st.z - core.z), core.id, { data: { arena: Math.round(Math.min(core.radius - 2, 15)) } });
    taken.push([core.x, core.z, 16]);
  }
  sealIds.forEach((id, k) => {
    const nd = nodes[id];
    keepDisc(g, nd.x, nd.z, 10, 2);
    add('seal', nd.x, nd.z, yawTo(st.x - nd.x, st.z - nd.z), id, { data: { order: k, ring: 9 } });
    taken.push([nd.x, nd.z, 11.5]);
  });
  const byDist = nodes.filter((nd) => Number.isFinite(ctx.nodeDist[nd.id])).sort((a, b) => ctx.nodeDist[a.id] - ctx.nodeDist[b.id] || a.id - b.id);
  const minorOk = (nd: GNode, cap = 2) => (used.get(nd.id) ?? 0) < cap && nd.role !== 'core';
  const put = (kind: PoiKind, nd: GNode, extra: Partial<Poi> = {}, f0 = 0.25, f1 = 0.85): boolean => {
    const centred = nd.role === '' || nd.role === 'secret';
    const p = spot(nd, centred ? f0 : Math.max(f0, 0.62), f1, kind === 'crucible' ? 4.2 : 2.4, kind === 'crucible' ? 10 : 7);
    if (!p) return false;
    add(kind, p[0], p[1], yawTo(nd.x - p[0], nd.z - p[1]), nd.id, extra);
    taken.push([p[0], p[1], kind === 'crucible' ? 10 : 7]);
    keepDisc(g, p[0], p[1], kind === 'crucible' ? 5 : 2.6, 2);
    used.set(nd.id, (used.get(nd.id) ?? 0) + 1);
    return true;
  };
  /** Spread pick: node far from the given points, within a distance window. */
  const spread = (lo: number, hi: number, pref: (nd: GNode) => number, cap = 2): GNode | undefined => {
    let best: GNode | undefined, bs = -1e9;
    for (const nd of byDist) {
      const d = ctx.nodeDist[nd.id]; if (d < lo || d > hi || !minorOk(nd, cap)) continue;
      let m = 1e9; for (const [tx, tz] of taken) m = Math.min(m, len(tx - nd.x, tz - nd.z));
      const s = Math.min(m, 60) + pref(nd) * 12 + rng.next() * 6;
      if (s > bs) { bs = s; best = nd; }
    }
    return best;
  };
  // 1) early reward: chest (or altar) within ~40 m of the start
  const nearStart = st.radius + 4 <= 40 ? st : undefined;
  let early = false;
  if (nearStart) {
    for (let t = 0; t < 30 && !early; t++) {
      const a = rng.range(0, TAU), r = rng.range(13.2, Math.max(13.4, st.radius + 1));
      const x = st.x + dsin(a) * r, z = st.z + dcos(a) * r;
      if (!free(x, z, 6) || !clearAround(g, x, z, 2.2)) continue;
      add('chest', x, z, yawTo(st.x - x, st.z - z), st.id); taken.push([x, z, 7]); keepDisc(g, x, z, 2.6, 2); early = true;
    }
  }
  if (!early) for (const nd of byDist) { if (ctx.nodeDist[nd.id] > 40 || nd.id === st.id) continue; if (put('chest', nd)) { early = true; break; } }
  // 2) secret nodes always hide a chest
  for (const nd of nodes) if (nd.role === 'secret') put('chest', nd, {}, 0, 0.45);
  // 3) chests (some guarded)
  const nChest = rng.int(6, 9), nGuard = rng.int(2, 3);
  let chests = pois.filter((p) => p.kind === 'chest').length, guards = 0;
  for (let t = 0; t < 30 && guards < nGuard; t++) { const nd = spread(90, 1e9, (x) => (x.role === 'seal' ? -1 : 0.4)); if (!nd || !put('guardedChest', nd, { data: { guarded: 1 } })) break; guards++; }
  for (let t = 0; t < 40 && chests + guards < nChest; t++) { const nd = spread(28, 1e9, (x) => (x.kind === 'ruinPlaza' || x.kind === 'basin' ? 0.5 : 0)); if (!nd) break; if (put('chest', nd)) chests++; }
  // 4) elemental altars (distinct pool elements)
  const elems = rng.shuffle([...pool]), nAltar = rng.int(3, 4);
  for (let k = 0, t = 0; k < nAltar && t < 20; t++) {
    const nd = spread(30, 170, (x) => (x.kind === 'temple' || x.kind === 'terrace' || x.kind === 'highland' ? 1 : 0)); if (!nd) break;
    if (put('altar', nd, { element: elems[k % elems.length] })) k++;
  }
  // 5) crucibles: far (top third of distances), guarded
  const far = [...byDist].map((nd) => ctx.nodeDist[nd.id]).filter(Number.isFinite);
  const farCut = far.length ? far[Math.floor(far.length * 0.62)] : 120;
  const nCru = rng.int(1, 2);
  for (let k = 0, t = 0; k < nCru && t < 12; t++) { const nd = spread(Math.max(110, farCut), 1e9, (x) => (x.role === 'seal' ? -1 : 0), 1) ?? spread(farCut * 0.8, 1e9, () => 0, 1); if (!nd) break; if (put('crucible', nd, { data: { guarded: 1 } }, 0, 0.7)) k++; }
  // 6) cursed altars, springs, tablets, resonance crystals
  const nCur = rng.int(1, 2);
  for (let k = 0, t = 0; k < nCur && t < 10; t++) { const nd = spread(60, 1e9, (x) => (x.kind === 'basin' || x.kind === 'highland' || x.kind === 'secret' ? 1 : 0)); if (!nd) break; if (put('cursedAltar', nd)) k++; }
  const nSpring = rng.int(2, 3);
  for (let k = 0, t = 0; k < nSpring && t < 10; t++) { const nd = k === 0 ? spread(60, 130, () => 0) ?? spread(30, 1e9, () => 0) : spread(40, 1e9, (x) => (x.kind === 'shallows' ? 1 : 0)); if (!nd) break; if (put('spring', nd)) k++; }
  const nTab = rng.int(3, 5);
  for (let k = 0, t = 0; k < nTab && t < 14; t++) { const nd = spread(20, 1e9, (x) => (x.kind === 'ruinPlaza' || x.kind === 'temple' || x.kind === 'colonnade' ? 1 : 0)); if (!nd) break; if (put('tablet', nd, { data: { lore: k } })) k++; }
  const nRes = rng.int(3, 5);
  for (let k = 0, t = 0; k < nRes && t < 14; t++) { const nd = spread(25, 1e9, (x) => (x.kind === 'crystalField' ? 1.2 : 0)); if (!nd) break; if (put('resCrystal', nd)) k++; }
}

/** All cells within r of (x, z) are Open and unoccupied, and none are corridor / arena / deck cells. */
export function clearAround(g: Gen, x: number, z: number, r: number): boolean {
  const { n, half, walk, keep, occ } = g;
  for (let cz = Math.floor(z - r + half); cz <= Math.floor(z + r + half); cz++) for (let cx = Math.floor(x - r + half); cx <= Math.floor(x + r + half); cx++) {
    if (cx < 0 || cz < 0 || cx >= n || cz >= n) return false;
    const dx = cx + 0.5 - half - x, dz = cz + 0.5 - half - z; if (dx * dx + dz * dz > r * r) continue;
    const i = cz * n + cx;
    if (walk[i] !== Walk.Open || keep[i] || occ[i]) return false;
  }
  return true;
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r4 = (v: number) => Math.round(v * 10000) / 10000;

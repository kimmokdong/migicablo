// Stage e — POIs. Seal nodes are chosen on the real walk grid (geodesic distance from the start): 5 seals on distinct
// landmarks, nearest 60–110 m, farthest ≥ 180 m when the world allows, spread over islands / terrain kinds. Then the
// Core, a single chest 30–40 m of the start, chests (some guarded), elemental altars from the run's pool,
// crucibles (far, guarded), cursed altars, springs, tablets and resonance crystals. Each POI gets its landmark module.
import type { Rng } from '../../core/rng';
import type { ElementId } from '../../data/elements';
import { Walk, type Poi, type PoiKind } from '../types';
import { has } from './catalogue';
import { PI, TAU, dcos, dsin, len, yawTo } from './dmath';
import { geodesic, nearestCell } from './grid';
import type { GNode, Gen } from './plan';
import { keepDisc, place } from './placer';
import { rollRewardCounts, type RewardKind } from './rolls';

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
    score -= d[0] < 65 ? 60 + (65 - d[0]) * 4 : d[0] > 105 ? 60 + (d[0] - 105) * 4 : 0;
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

export const FIRST_CHEST = { min: 30, max: 40 };
export const REWARD_GAP: Record<RewardKind, number> = {
  chest: 25, tablet: 25, resCrystal: 25, guardedChest: 45, altar: 45, spring: 45, cursedAltar: 70, crucible: 70,
};
export const isMajorReward = (kind: RewardKind) => kind !== 'tablet' && kind !== 'resCrystal';

interface Site { x: number; z: number; node: GNode; distance: number }

/** 시작 지점 근처는 1m, 나머지는 3m 간격으로 빈 땅을 찾는다. 길과 봉인 전투 구역은 비워 둔다. */
function rewardSites(g: Gen, ctx: PoiContext, rng: Rng): { first?: Site; sites: Site[] } {
  const { n, half, plan } = g, start = plan.nodes[plan.start];
  const sites: Site[] = [];
  let first: Site | undefined, best = -Infinity;
  for (let i = 0; i < ctx.geo.length; i++) {
    const distance = ctx.geo[i];
    if (!Number.isFinite(distance) || distance < FIRST_CHEST.min) continue;
    const cx = i % n, cz = (i - cx) / n;
    if (distance > FIRST_CHEST.max && (cx % 3 || cz % 3)) continue;
    const x = cx + 0.5 - half, z = cz + 0.5 - half, node = plan.nodes[g.region[i]];
    if (!node || node.role === 'core' || !clearAround(g, x, z, 2.4)) continue;
    const radius = len(x - start.x, z - start.z);
    if (radius > FIRST_CHEST.max && distance > FIRST_CHEST.max) {
      sites.push({ x, z, node, distance });
    } else if (radius >= FIRST_CHEST.min && radius <= FIRST_CHEST.max && distance <= FIRST_CHEST.max) {
      // 장식물 때문에 실제 이동 거리가 늘어날 여유를 둔다.
      const score = rng.next() * 4 - Math.abs(distance - 34);
      if (score > best) { first = { x, z, node, distance }; best = score; }
    }
  }
  return { first, sites };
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
  // start, core, seals at node centres (arenas kept clear)
  const st = nodes[g.plan.start];
  add('start', st.x, st.z, st.linkDirs[0] ?? 0, st.id);
  keepDisc(g, st.x, st.z, 12.5, 2);
  const core = nodes[g.plan.core];
  if (core) {
    keepDisc(g, core.x, core.z, Math.min(core.radius - 2, 15), 2);
    add('core', core.x, core.z, yawTo(st.x - core.x, st.z - core.z), core.id, { data: { arena: Math.round(Math.min(core.radius - 2, 15)) } });
  }
  sealIds.forEach((id, k) => {
    const nd = nodes[id];
    keepDisc(g, nd.x, nd.z, 10, 2);
    add('seal', nd.x, nd.z, yawTo(st.x - nd.x, st.z - nd.z), id, { data: { order: k, ring: 9 } });
  });
  const counts = rollRewardCounts(g.seed), elems = rng.shuffle([...pool]);
  const { first, sites } = rewardSites(g, ctx, rng);
  const occupied = new Set<number>();
  const rewards: Array<{ kind: RewardKind; x: number; z: number }> = [];
  const put = (kind: RewardKind, site: Site, index: number) => {
    const { x, z, node } = site;
    const extra: Partial<Poi> = {};
    if (kind === 'altar') extra.element = elems[index];
    if (kind === 'guardedChest' || kind === 'altar' || kind === 'cursedAltar' || kind === 'crucible') extra.data = { guarded: 1 };
    if (kind === 'tablet') extra.data = { lore: index };
    add(kind, x, z, yawTo(node.x - x, node.z - z), node.id, extra);
    keepDisc(g, x, z, kind === 'crucible' ? 5 : 2.6, 2);
    rewards.push({ kind, x, z });
    if (isMajorReward(kind)) occupied.add(node.id);
  };
  if (first) put('chest', first, 0);
  // 넓은 공간이 필요한 희귀 보상부터 배치한다. 석판과 수정은 주요 보상과 구역을 공유할 수 있다.
  const order: RewardKind[] = ['crucible', 'cursedAltar', 'guardedChest', 'altar', 'spring', 'chest', 'tablet', 'resCrystal'];
  for (const kind of order) {
    for (let k = kind === 'chest' ? 1 : 0; k < counts[kind]; k++) {
      let best: Site | undefined, score = -Infinity;
      candidate: for (const site of sites) {
        const { x, z, node, distance } = site;
        if (isMajorReward(kind) && occupied.has(node.id)) continue;
        if (kind === 'crucible' && !clearAround(g, x, z, 4.2)) continue;
        let gap = 80;
        for (const p of rewards) {
          const d = len(x - p.x, z - p.z);
          if (d < Math.min(REWARD_GAP[kind], REWARD_GAP[p.kind])) continue candidate;
          gap = Math.min(gap, d);
        }
        // 분산을 기본으로 하되 도가니는 먼 곳, 첫 샘은 초중반, 일반 상자는 비밀 구역을 선호한다.
        let s = gap + rng.next() * 20;
        if (kind === 'crucible') s += Math.min(distance, 250) * 0.5;
        if (kind === 'guardedChest' && distance < 90) s -= 60;
        if (kind === 'cursedAltar' && distance < 60) s -= 60;
        if (kind === 'altar' && distance > 170) s -= 40;
        if (kind === 'spring' && k === 0 && distance >= 60 && distance <= 130) s += 60;
        if (node.role === 'secret') s += kind === 'chest' ? 80 : -20;
        if (node.role === 'seal') s -= 12;
        if (kind === 'altar' && ['temple', 'terrace', 'highland'].includes(node.kind)) s += 12;
        if (kind === 'tablet' && ['ruinPlaza', 'temple', 'colonnade'].includes(node.kind)) s += 12;
        if (kind === 'resCrystal' && node.kind === 'crystalField') s += 15;
        if (s > score) { score = s; best = site; }
      }
      if (!best) break; // 수량이 모자라면 검증 단계에서 같은 수량으로 재배치
      put(kind, best, k);
    }
  }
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

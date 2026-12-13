// World validation — runs on the public WorldData (walk grid + colliders + props + POIs + graph). Every rule returns
// machine-readable issues so generateWorld() can repair locally, re-roll a stage or re-roll the world.
// Rules (docs/WORLD_GENERATION.md §Validation): reach, poi-clear, start-clear, combat, link-width, choke, spawn,
// seal-dist, early-reward, seal-variety, poi-count, poi-spacing, overlap, ground, camera, islands, budget.
import { SEAL_ARENAS, Walk, heightAt, type PropInstance, type WorldData } from './types';
import { spec } from './generator/catalogue';
import { distanceTransform, flood, geodesic, nearestCell, passableMask, colliderMask } from './generator/grid';
import { dcos, dsin } from './generator/dmath';
import { rollRewardCounts, type RewardKind } from './generator/rolls';
import { FIRST_CHEST, isMajorReward, REWARD_GAP } from './generator/pois';

export interface ValidationIssue { rule: string; detail: string; poi?: number; link?: number; prop?: number; node?: number; hard: boolean }
export interface ValidationMetrics {
  walkableArea: number; reachableFrac: number; combatDiscs: number; startClear: number; minLinkClear: number; minBridgeClear: number;
  sealDists: number[]; nearestSeal: number; farthestSeal: number; maxReach: number; disjointSeals: number; earlyReward: number;
  occlusion: number; props: number; colliders: number; floating: number; buried: number; overlaps: number; islands: number; spawnFail: number;
}
export interface ValidationReport { ok: boolean; issues: ValidationIssue[]; metrics: ValidationMetrics }

export const RULES = {
  playerInflate: 0.3, erodeCells: 1,
  startClear: 12, combatDiscR: 9, combatDiscs: 5,
  // chamfer clearance at the corridor centre (cell-centre distance; a free band of W cells reads ≈ (W + 1) / 2):
  // 2.5 ⇒ ≥ 5 m corridors; bridges 1.3 ⇒ the 3.5 m deck between the rails (thin rail boxes discretise conservatively)
  linkClearGround: 2.5, linkClearBridge: 1.3,
  sealNearest: [60, 110] as [number, number], sealFarthest: 180, earlyReward: FIRST_CHEST.max,
  occlusionMax: 0.08, occlusionDist: 6, tallH: 3,
  maxProps: 2500, maxColliders: 1500, area: [18000, 45000] as [number, number],
  spawnRing: [22, 30] as [number, number],
};

const NOT_GROUNDED = /^(FloatRock|DistantIsle|IslandUnder|CliffChunk|Vine|Roots|CrystalFloat|Bridge|Stairs)/;

export function validateWorld(w: WorldData): ValidationReport {
  const n = w.cells, half = (n * w.cell) / 2;
  const issues: ValidationIssue[] = [];
  const hard = (rule: string, detail: string, extra: Partial<ValidationIssue> = {}) => issues.push({ rule, detail, hard: true, ...extra });
  const soft = (rule: string, detail: string, extra: Partial<ValidationIssue> = {}) => issues.push({ rule, detail, hard: false, ...extra });
  const G = { n, half, walk: w.walk, colliders: w.colliders };
  const pass = passableMask(G, RULES.playerInflate, RULES.erodeCells);
  const start = w.pois.find((p) => p.kind === 'start');
  const startCell = start ? nearestCell(n, half, pass, start.x, start.z, 8) : -1;
  if (startCell < 0) hard('reach', 'no passable start cell');
  const reach = flood(n, pass, [startCell]);
  let open = 0, reached = 0;
  for (let i = 0; i < n * n; i++) { if (w.walk[i] === Walk.Open) open++; if (reach[i]) reached++; }
  let passN = 0; for (let i = 0; i < n * n; i++) if (pass[i]) passN++;
  // ---- POI reachability -------------------------------------------------------------------------------------------------
  const R: Record<string, number> = { seal: 8, core: 10, crucible: 4.5, spring: 3.5 };
  for (const p of w.pois) {
    if (p.kind === 'start') continue;
    if (nearestCell(n, half, reach, p.x, p.z, Math.ceil(R[p.kind] ?? 3)) < 0) hard('reach', `${p.kind} #${p.id} unreachable`, { poi: p.id });
  }
  // ---- clearance ---------------------------------------------------------------------------------------------------------
  const col0 = colliderMask(G, 0, 0.25), openMask = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) openMask[i] = w.walk[i] === Walk.Open && !col0[i] ? 1 : 0;
  const dt = distanceTransform(n, openMask);
  const localMax = (x: number, z: number, r: number) => {
    let m = 0; const cx = Math.floor(x + half), cz = Math.floor(z + half);
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const X = cx + dx, Z = cz + dz; if (X >= 0 && Z >= 0 && X < n && Z < n) m = Math.max(m, dt[Z * n + X]); }
    return m;
  };
  const startClear = startCell >= 0 ? dt[startCell] : 0;
  if (startClear < RULES.startClear) hard('start-clear', `start clearance ${startClear.toFixed(1)} m`);
  // 자동 보정으로 바위나 수정이 없어졌다면 장식을 다시 배치한다.
  const arenas = w.pois.filter(p => p.kind === 'seal');
  if (!SEAL_ARENAS.every(kind => arenas.some(p => p.arena?.kind === kind))) hard('seal-variety', 'missing arena');
  for (const p of w.pois) if (p.kind === 'seal') {
    const kind = p.arena?.kind;
    const near = (q: { x: number; z: number }) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < 81;
    if (kind === 'pass' && w.props.filter(q => q.module === 'Boulder_C' && near(q)).length < 6)
      hard('seal-variety', 'incomplete pass', { poi: p.id });
    if (kind === 'prism' || kind === 'flood') {
      const objects = w.envObjects.filter(o => o.kind === (kind === 'prism' ? 'crystal' : 'puddle') && near(o));
      if (objects.length < (kind === 'prism' ? 3 : 4) || objects.some(o =>
        w.walk[Math.floor(o.z + half) * n + Math.floor(o.x + half)] !== Walk.Open ||
        (kind === 'prism' && !w.props.some(q => q.module === 'Crystal_M_B' && q.x === o.x && q.z === o.z))))
        hard('seal-variety', 'missing reaction site', { poi: p.id });
    }
    let tot = 0, ok = 0;
    for (let dz = -9; dz <= 9; dz++) for (let dx = -9; dx <= 9; dx++) {
      if (dx * dx + dz * dz > 81) continue;
      const X = Math.floor(p.x + half) + dx, Z = Math.floor(p.z + half) + dz; if (X < 0 || Z < 0 || X >= n || Z >= n) { tot++; continue; }
      tot++; if (reach[Z * n + X]) ok++;
    }
    if (ok < tot * 0.78) hard('poi-clear', `seal #${p.id} ring only ${Math.round((ok / tot) * 100)}% open`, { poi: p.id, node: p.nodeId });
  }
  // combat discs (greedy, suppression 2R)
  const cand: number[] = [];
  for (let i = 0; i < n * n; i++) if (reach[i] && dt[i] >= RULES.combatDiscR) cand.push(i);
  cand.sort((a, b) => dt[b] - dt[a] || a - b);
  const discs: number[] = [];
  for (const i of cand) {
    const x = i % n, z = (i - x) / n;
    if (discs.every((j) => { const jx = j % n, jz = (j - jx) / n; return (jx - x) * (jx - x) + (jz - z) * (jz - z) >= 4 * RULES.combatDiscR * RULES.combatDiscR; })) discs.push(i);
    if (discs.length >= 40) break;
  }
  if (discs.length < RULES.combatDiscs) hard('combat', `only ${discs.length} open discs of r ${RULES.combatDiscR}`);
  // ---- links: realised + clear width -----------------------------------------------------------------------------------
  const nodes = w.nodes, links = w.links;
  const realised = links.map(() => true);
  let minLink = 99, minBridge = 99;
  links.forEach((l, li) => {
    const A = nodes[l.a], B = nodes[l.b];
    const L = Math.sqrt((B.x - A.x) * (B.x - A.x) + (B.z - A.z) * (B.z - A.z));
    const t0 = A.radius / L, t1 = 1 - B.radius / L;
    let worst = 99, wx = 0, wz = 0;
    for (let t = t0; t <= t1; t += 1.5 / L) {
      const x = A.x + (B.x - A.x) * t, z = A.z + (B.z - A.z) * t;
      const c = nearestCell(n, half, reach, x, z, Math.max(2, Math.ceil(l.width / 2)));
      if (c < 0) { realised[li] = false; wx = x; wz = z; break; }
      const m = localMax(x, z, 2); if (m < worst) { worst = m; wx = x; wz = z; }
    }
    const at = `@${wx.toFixed(0)},${wz.toFixed(0)}`;
    if (!realised[li]) { soft('link', `link ${l.a}-${l.b} (${l.kind}) not walkable ${at}`, { link: li }); return; }
    if (l.kind === 'bridge') { minBridge = Math.min(minBridge, worst); if (worst < RULES.linkClearBridge) hard('link-width', `bridge ${l.a}-${l.b} clear ${(worst * 2).toFixed(1)} m ${at}`, { link: li }); }
    else { minLink = Math.min(minLink, worst); if (worst < RULES.linkClearGround) hard('link-width', `${l.kind} ${l.a}-${l.b} clear ${(worst * 2).toFixed(1)} m ${at}`, { link: li }); }
  });
  // ---- chokepoints: vertex-disjoint routes start → seals over realised links --------------------------------------------
  const startNode = nodes.findIndex((nd) => nd.tags.includes('start'));
  const sealNodes = w.pois.filter((p) => p.kind === 'seal').map((p) => p.nodeId);
  let disjoint = 0;
  for (const s of sealNodes) if (startNode >= 0 && disjointRoutes(nodes.length, links.filter((_, i) => realised[i]).map((l) => [l.a, l.b]), startNode, s) >= 2) disjoint++;
  if (disjoint < Math.min(3, sealNodes.length)) {
    // allowed: a single but wide (≥ 10 m) route
    const wide = links.filter((l, i) => realised[i] && l.width >= 10).map((l) => [l.a, l.b] as [number, number]);
    let wideOk = 0; for (const s of sealNodes) if (disjointRoutes(nodes.length, wide, startNode, s) >= 1) wideOk++;
    if (wideOk < 3) hard('choke', `only ${disjoint} seals with 2 disjoint routes`);
  }
  // ---- seal distances & early reward -------------------------------------------------------------------------------------
  const geo = geodesic(n, reach, [startCell]);
  let maxReach = 0; for (let i = 0; i < n * n; i++) if (reach[i] && geo[i] > maxReach && Number.isFinite(geo[i])) maxReach = geo[i];
  const poiDist = (x: number, z: number, r: number) => { const c = nearestCell(n, half, reach, x, z, r); return c >= 0 ? geo[c] : Infinity; };
  const sealD = w.pois.filter((p) => p.kind === 'seal').map((p) => poiDist(p.x, p.z, 8)).sort((a, b) => a - b);
  const nearest = sealD[0] ?? Infinity, farthest = sealD[sealD.length - 1] ?? 0;
  if (sealD.length !== 5) hard('poi-count', `${sealD.length} seals`);
  if (!(nearest >= RULES.sealNearest[0] && nearest <= RULES.sealNearest[1])) hard('seal-dist', `nearest seal ${nearest.toFixed(0)} m`);
  // "when the world allows": some landmark node (not start / core / secret) lies ≥ 190 m away along paths
  let maxNode = 0;
  for (const nd of nodes) if (!nd.tags.includes('start') && !nd.tags.includes('core') && !nd.tags.includes('secret') && nd.radius >= 10) maxNode = Math.max(maxNode, poiDist(nd.x, nd.z, 8) === Infinity ? 0 : poiDist(nd.x, nd.z, 8));
  if (maxNode >= RULES.sealFarthest + 10 && farthest < RULES.sealFarthest) hard('seal-dist', `farthest seal ${farthest.toFixed(0)} m (a landmark lies ${maxNode.toFixed(0)} m away)`);
  const rewards = w.pois.filter((p): p is typeof p & { kind: RewardKind } => p.kind in REWARD_GAP);
  const early = Math.min(...rewards.filter(p => p.kind === 'chest').map(p => poiDist(p.x, p.z, 3)));
  const nearby = rewards.filter(p => start && (p.x - start.x) ** 2 + (p.z - start.z) ** 2 <= FIRST_CHEST.max ** 2);
  if (nearby.length !== 1 || nearby[0].kind !== 'chest' || early < FIRST_CHEST.min || early > RULES.earlyReward)
    hard('early-reward', `first chest ${early.toFixed(1)} m from start, ${nearby.length} nearby rewards`);
  const occupied = new Set<number>();
  for (const [i, p] of rewards.entries()) {
    if (isMajorReward(p.kind)) {
      if (occupied.has(p.nodeId)) hard('poi-spacing', `multiple major rewards at node ${p.nodeId}`);
      occupied.add(p.nodeId);
    }
    for (let j = 0; j < i; j++) {
      const q = rewards[j], gap = Math.min(REWARD_GAP[p.kind], REWARD_GAP[q.kind]);
      if ((p.x - q.x) ** 2 + (p.z - q.z) ** 2 < gap ** 2) hard('poi-spacing', `${p.kind} #${p.id} and ${q.kind} #${q.id} within ${gap} m`);
    }
  }
  const sealKinds = new Set(sealNodes.map((i) => nodes[i]?.kind)), sealIsl = new Set(sealNodes.map((i) => nodes[i]?.island));
  if (sealKinds.size < 2 && sealIsl.size < 2) hard('seal-variety', 'seals on one terrain type and one island');
  const elements = new Set(rewards.filter(p => p.kind === 'altar').map(p => p.element));
  if (elements.size !== 2 || elements.has(undefined)) hard('poi-count', 'expected two different altar elements');
  const count = (k: string) => w.pois.filter((p) => p.kind === k).length;
  if (count('core') !== 1) hard('poi-count', 'core missing');
  for (const [kind, expected] of Object.entries(rollRewardCounts(w.seed))) {
    if (count(kind) !== expected) hard('poi-count', `${count(kind)} ${kind}, expected ${expected}`);
  }
  // ---- spawn feasibility -------------------------------------------------------------------------------------------------
  let spawnFail = 0;
  const spawnOk = (x: number, z: number) => {
    let pts = 0; const sectors = new Set<number>();
    for (let r = RULES.spawnRing[0]; r <= RULES.spawnRing[1]; r += 4) for (let k = 0; k < 32; k++) {
      const a = (k / 32) * 6.283185307179586, X = Math.floor(x + dsin(a) * r + half), Z = Math.floor(z + dcos(a) * r + half);
      if (X >= 0 && Z >= 0 && X < n && Z < n && reach[Z * n + X]) { pts++; sectors.add(k >> 2); }
    }
    return pts >= 10 && sectors.size >= 2;
  };
  for (const p of w.pois) if ((p.kind === 'start' || p.kind === 'seal' || p.kind === 'core') && !spawnOk(p.x, p.z)) { spawnFail++; hard('spawn', `${p.kind} #${p.id}: no spawn ring`, { poi: p.id }); }
  for (const nd of nodes) if (!spawnOk(nd.x, nd.z)) spawnFail++;
  // ---- props: overlap, grounding, camera ---------------------------------------------------------------------------------
  let floating = 0, buried = 0, overlaps = 0;
  w.props.forEach((p, pi) => {
    if (NOT_GROUNDED.test(p.module) || p.x * p.x + p.z * p.z > 200 * 200) return;
    const sp = spec(p.module); if (!sp) return;
    const hx = (sp.size[0] / 2) * p.scale * 0.8, hz = (sp.size[2] / 2) * p.scale * 0.8, c = dcos(p.rotY), s = dsin(p.rotY);
    let lo = 1e9, hi = -1e9;
    for (const [lx, lz] of [[0, 0], [hx, hz], [-hx, hz], [hx, -hz], [-hx, -hz]]) {
      const h = heightAt(w, p.x + lx * c + lz * s, p.z - lx * s + lz * c); lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (p.y > lo + 0.45) { floating++; soft('ground', `${p.module} floats ${(p.y - lo).toFixed(2)} m`, { prop: pi }); }
    if (p.y < hi - Math.max(0.9, sp.size[1] * p.scale * 0.45)) { buried++; soft('ground', `${p.module} buried`, { prop: pi }); }
  });
  overlaps = countOverlaps(w.props, issues);
  // camera occlusion: open combat cells with a tall camera blocker within 6 m to the south (+Z)
  const occl = new Uint8Array(n * n);
  w.props.forEach((p) => {
    const sp = spec(p.module); if (!sp?.blocksCamera || sp.size[1] * p.scale <= RULES.tallH) return;
    const hw = Math.max(sp.size[0], sp.size[2]) * p.scale * 0.5;
    for (let z = Math.floor(p.z - RULES.occlusionDist + half); z < Math.floor(p.z + half); z++) for (let x = Math.floor(p.x - hw + half); x <= Math.floor(p.x + hw + half); x++)
      if (x >= 0 && z >= 0 && x < n && z < n) occl[z * n + x] = 1;
  });
  let combat = 0, occ = 0;
  for (let i = 0; i < n * n; i++) if (reach[i] && dt[i] >= 4) { combat++; if (occl[i]) occ++; }
  const occlusion = combat ? occ / combat : 0;
  if (occlusion > RULES.occlusionMax) hard('camera', `occlusion ${(occlusion * 100).toFixed(1)}%`);
  // ---- islands + budgets -------------------------------------------------------------------------------------------------
  const islands = new Set(nodes.map((nd) => nd.island)).size;
  const unders = w.props.filter((p) => p.module.startsWith('IslandUnder')).length;
  if (unders < islands) soft('islands', `${unders} undersides for ${islands} islands`);
  if (w.props.length > RULES.maxProps) hard('budget', `${w.props.length} props`);
  if (w.colliders.length > RULES.maxColliders) hard('budget', `${w.colliders.length} colliders`);
  if (open < RULES.area[0] || open > RULES.area[1]) hard('area', `walkable ${open} m²`);
  return {
    ok: !issues.some((i) => i.hard), issues,
    metrics: {
      walkableArea: open, reachableFrac: open ? reached / Math.max(1, passN) : 0, combatDiscs: discs.length, startClear,
      minLinkClear: minLink, minBridgeClear: minBridge, sealDists: sealD.map((d) => Math.round(d)), nearestSeal: nearest, farthestSeal: farthest,
      maxReach, disjointSeals: disjoint, earlyReward: early, occlusion, props: w.props.length, colliders: w.colliders.length,
      floating, buried, overlaps, islands, spawnFail,
    },
  };
}

/** Max number of vertex-disjoint paths s → t (unit node capacities, Edmonds–Karp on the split graph). */
export function disjointRoutes(N: number, edges: Array<[number, number]>, s: number, t: number): number {
  if (s === t) return 2;
  const V = 2 * N, cap = new Map<number, number>(), adj: number[][] = Array.from({ length: V }, () => []);
  const addE = (u: number, v: number, c: number) => { const k = u * V + v; if (!cap.has(k)) { adj[u].push(v); adj[v].push(u); cap.set(v * V + u, cap.get(v * V + u) ?? 0); } cap.set(k, (cap.get(k) ?? 0) + c); };
  for (let i = 0; i < N; i++) addE(2 * i, 2 * i + 1, i === s || i === t ? 99 : 1);       // in → out
  for (const [a, b] of edges) { addE(2 * a + 1, 2 * b, 1); addE(2 * b + 1, 2 * a, 1); }
  const src = 2 * s + 1, snk = 2 * t;
  let flow = 0;
  for (let it = 0; it < 4; it++) {
    const prev = new Int32Array(V).fill(-1); prev[src] = src;
    const q = [src];
    for (let h = 0; h < q.length && prev[snk] < 0; h++) { const u = q[h]; for (const v of adj[u]) if (prev[v] < 0 && (cap.get(u * V + v) ?? 0) > 0) { prev[v] = u; q.push(v); } }
    if (prev[snk] < 0) break;
    for (let v = snk; v !== src; v = prev[v]) { const u = prev[v]; cap.set(u * V + v, cap.get(u * V + v)! - 1); cap.set(v * V + u, (cap.get(v * V + u) ?? 0) + 1); }
    flow++;
  }
  return flow;
}

function countOverlaps(props: PropInstance[], issues: ValidationIssue[]): number {
  // circles of the solid footprint (from colliders' bounding radius) — only modules with colliders
  const solids: Array<{ i: number; x: number; z: number; r: number }> = [];
  props.forEach((p, i) => {
    const sp = spec(p.module); if (!sp || !sp.colliders.length || /^(Bridge|Stairs)/.test(p.module)) return;
    let r = 0; for (const c of sp.colliders) r = Math.max(r, Math.sqrt(c.x * c.x + c.z * c.z) + (c.t === 'circle' ? c.r : Math.min(c.hx, c.hz)));
    solids.push({ i, x: p.x, z: p.z, r: r * p.scale * 0.7 });
  });
  const cell = 8, grid = new Map<number, number[]>();
  const key = (x: number, z: number) => (Math.floor(x / cell) + 100) * 1000 + Math.floor(z / cell) + 100;
  solids.forEach((s, k) => { const kk = key(s.x, s.z); let a = grid.get(kk); if (!a) grid.set(kk, (a = [])); a.push(k); });
  let count = 0;
  solids.forEach((s, k) => {
    for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) for (const j of grid.get(key(s.x + dx * cell, s.z + dz * cell)) ?? []) {
      if (j <= k) continue; const o = solids[j]; const d = Math.sqrt((o.x - s.x) * (o.x - s.x) + (o.z - s.z) * (o.z - s.z));
      if (d < (o.r + s.r) * 0.6) { count++; issues.push({ rule: 'overlap', detail: `${props[s.i].module} × ${props[o.i].module}`, prop: o.i, hard: false }); }
    }
  });
  return count;
}

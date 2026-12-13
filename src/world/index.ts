// generateWorld(seed) — the procedural Shattered Sanctuary. Pure TypeScript (no three.js / DOM / Math.random / Date):
// same seed ⇒ identical WorldData. Pipeline (docs/WORLD_GENERATION.md):
//   rolls (env / pool / ecology / calamity) → a pattern blend → b layout graph → c field raster → corridors + stairs/bridges
//   → e POIs → d set-piece dressing → f env objects → finalize → validate → repair / stage re-roll / full re-roll / fallback.
import { RngStreams } from '../core/rng';
import type { ElementId } from '../data/elements';
import { WORLD_CELLS, CELL, Walk, type StructuralPattern, type TimeOfDay, type Weather, type WorldData, type WorldNode, type WorldLink } from './types';
import { rollPatterns } from './generator/patterns';
import { buildLayout } from './generator/layout';
import { rasterize } from './generator/raster';
import { markCorridors, placeStructures, dressNodes, dressLinks, dressFiller, dressEdges } from './generator/dressing';
import { poiContext, chooseSeals, placePois } from './generator/pois';
import { placeEnvObjects } from './generator/envobjects';
import { buildSealArenas } from './generator/sealArenas';
import { rollEnvironment, rollElementPool, rollEcology, rollCalamity } from './generator/rolls';
import { seedNum } from './generator/dmath';
import { colliderMask, flood, nearestCell, passableMask } from './generator/grid';
import { removeProps } from './generator/placer';
import { spec } from './generator/catalogue';
import type { Gen, PatternParams } from './generator/plan';
import { validateWorld, type ValidationReport, RULES } from './validate';

export const GEN_VERSION = 4;

export interface GenerateOptions {
  startElement?: ElementId;
  patterns?: Partial<Record<StructuralPattern, number>>;   // force a blend (tools / debugging)
  timeOfDay?: TimeOfDay; weather?: Weather;
  maxAttempts?: number;      // full re-rolls before the fallback (default 6)
  noRepair?: boolean;        // return the first attempt as-is (tools: raw first-pass statistics)
  now?: () => number;        // clock for stats.genMs (default performance.now when available)
}

const clock = (): number => { const p = (globalThis as { performance?: { now(): number } }).performance; return p ? p.now() : 0; };

export function generateWorld(seed: string, opts: GenerateOptions = {}): WorldData {
  const now = opts.now ?? clock, t0 = now();
  seed = seed.trim().normalize('NFC');
  // run rolls come from the public seed (stable across layout re-rolls)
  const rs = new RngStreams(seed);
  // the structural pattern blend (and outline family) belongs to the seed: re-rolls change the layout, not the identity
  const params = rollPatterns(rs.get('world:pattern'), opts.patterns);
  const environment = rollEnvironment(rs.get('env'), params.dominant, { timeOfDay: opts.timeOfDay, weather: opts.weather });
  const elementPool = rollElementPool(seed, opts.startElement ?? 'fire', environment.resonance);
  const ecology = rollEcology(rs.get('ecology'), environment, elementPool);
  const calamity = rollCalamity(rs.get('calamity'), environment, ecology, elementPool);
  const rolls = { environment, elementPool, ecology, calamity };

  const log: string[] = [];
  let repairs = 0, best: { w: WorldData; r: ValidationReport } | null = null;
  const maxAttempts = opts.maxAttempts ?? 6;
  const attempts: Array<{ seed: string; patterns?: GenerateOptions['patterns']; fallback: boolean }> = [];
  for (let a = 0; a <= maxAttempts; a++) attempts.push({ seed: a === 0 ? seed : `${seed}#${a}`, patterns: opts.patterns, fallback: false });
  for (let f = 0; f < 4; f++) attempts.push({ seed: `fallback-${f}`, patterns: { centralPlaza: 0.7, openRuins: 0.3 }, fallback: true });

  for (let a = 0; a < attempts.length; a++) {
    const at = attempts[a];
    const pp = at.fallback ? rollPatterns(new RngStreams(at.seed).get('world:pattern'), at.patterns) : params;
    for (let variant = 0; variant < 3; variant++) {
      const g = runAttempt(seed, at.seed, variant, pp, rolls);
      let w = toWorld(g, seed, rolls);
      let r = validateWorld(w);
      const firstPass = a === 0 && variant === 0 && r.ok;
      if (!r.ok && !opts.noRepair) {
        const fixed = localRepair(g, r, log);
        if (fixed) { repairs += fixed; w = toWorld(g, seed, rolls); r = validateWorld(w); }
      }
      if (!best || (r.ok && !best.r.ok)) best = { w, r };
      const done = r.ok || opts.noRepair;
      if (!r.ok) log.push(`a${a}v${variant}: ${r.issues.filter((i) => i.hard).map((i) => i.rule).filter((x, i, arr) => arr.indexOf(x) === i).join(',')}`);
      if (done) {
        w.stats.repairs = repairs + a * 3 + variant;
        w.stats.genMs = Math.round((now() - t0) * 10) / 10;
        w.meta = {
          genVersion: GEN_VERSION, attemptSeed: at.seed, attempt: a, stageVariant: variant, fallback: at.fallback, firstPass, repairLog: log,
          dominant: g.plan.params.dominant, secondary: g.plan.params.secondary, outline: g.plan.params.outline, metrics: metricsOf(r),
        };
        return w;
      }
      // stage re-roll only helps for POI / dressing problems
      if (!r.issues.some((i) => i.hard && STAGE_RULES.has(i.rule))) break;
    }
  }
  const w = best!.w;
  w.stats.genMs = Math.round((now() - t0) * 10) / 10;
  w.meta = { genVersion: GEN_VERSION, attemptSeed: 'best-effort', attempt: attempts.length, stageVariant: 0, fallback: true, firstPass: false, repairLog: log, dominant: 'centralPlaza', secondary: 'openRuins', outline: 'round', metrics: metricsOf(best!.r) };
  return w;
}
const STAGE_RULES = new Set(['reach', 'poi-clear', 'start-clear', 'seal-dist', 'early-reward', 'seal-variety', 'camera', 'link-width', 'combat', 'poi-count', 'poi-spacing', 'spawn']);

type Rolls = { environment: WorldData['environment']; elementPool: ElementId[]; ecology: WorldData['ecology']; calamity: WorldData['calamity'] };

/** One generation attempt (layout seed + POI/dressing sub-seed variant). Exposed for tools and tests. */
export function runAttempt(seed: string, attemptSeed: string, variant: number, params: PatternParams, rolls: Rolls): Gen {
  const st = new RngStreams(attemptSeed);
  const plan = buildLayout(st.get('world:layout'), params, seedNum(attemptSeed));
  const n = WORLD_CELLS, s = n + 1;
  const g: Gen = {
    seed, attemptSeed, streams: st, plan, n, s, half: (n * CELL) / 2,
    land: new Float32Array(s * s), height: new Float32Array(s * s),
    walk: new Uint8Array(n * n), surface: new Uint8Array(n * n), region: new Int16Array(n * n),
    floorDist: new Float32Array(n * n).fill(99), ridge: new Float32Array(n * n), keep: new Uint8Array(n * n), occ: new Uint8Array(n * n),
    props: [], colliders: [], propColliders: [], pois: [], envObjects: [], log: [],
    ...rolls,
  };
  rasterize(g);
  markCorridors(g);
  const v = variant ? `#${variant}` : '';
  placeStructures(g, st.get('props:structures'));
  const ctx = poiContext(g);
  const poiRng = st.get('pois' + v);
  const seals = chooseSeals(g, poiRng, ctx);
  placePois(g, poiRng, ctx, seals, rolls.elementPool);
  buildSealArenas(g, st.get('seal-arenas'));
  const pr = st.get('props' + v);
  dressNodes(g, pr); dressLinks(g, pr); dressFiller(g, pr); dressEdges(g, pr);
  placeEnvObjects(g, st.get('env:objects'), rolls.environment.weather);
  finalize(g);
  return g;
}

/** Unreachable pockets (enclosed by props or terrain) become Blocked so nothing spawns there. */
function finalize(g: Gen): void {
  const { n, half, walk } = g;
  const col = colliderMask(g, 0.3, 0.25), mask = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) mask[i] = walk[i] === Walk.Open && !col[i] ? 1 : 0;
  const st = g.plan.nodes[g.plan.start];
  const reach = flood(n, mask, [nearestCell(n, half, mask, st.x, st.z, 10)]);
  for (let i = 0; i < n * n; i++) if (mask[i] && !reach[i]) walk[i] = Walk.Blocked;
}

/** Local repairs: remove props that cause issues. Returns number of fixes applied. */
function localRepair(g: Gen, r: ValidationReport, log: string[]): number {
  const drop = new Set<number>();
  const { nodes, links } = g.plan;
  const solid = (pi: number) => (g.propColliders[pi]?.length ?? 0) > 0 && !/^(SealDevice|CoreEngine|Chest|Altar|Crucible|ManaSpring|EchoTablet|ResonanceCrystal|Bridge|Stairs)/.test(g.props[pi].module);
  const near = (x: number, z: number, rad: number) => g.props.forEach((p, i) => { if (solid(i) && (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z) < rad * rad) drop.add(i); });
  for (const is of r.issues) {
    if (!is.hard && is.rule !== 'ground' && is.rule !== 'overlap') continue;
    if (is.rule === 'reach' && is.poi !== undefined) { const p = g.pois[is.poi]; if (p) near(p.x, p.z, 7); }
    else if (is.rule === 'poi-clear' && is.poi !== undefined) { const p = g.pois[is.poi]; if (p) near(p.x, p.z, 11); }
    else if (is.rule === 'start-clear') { const p = g.pois.find((q) => q.kind === 'start'); if (p) near(p.x, p.z, 13.5); }
    else if (is.rule === 'link-width' && is.link !== undefined) {
      const l = links[is.link], A = nodes[l.a], B = nodes[l.b];
      g.props.forEach((p, i) => { if (solid(i) && segD(p.x, p.z, A.x, A.z, B.x, B.z) < l.width / 2 + 3) drop.add(i); });
    } else if (is.rule === 'camera') {
      g.props.forEach((p, i) => { const sp = spec(p.module); if (sp?.blocksCamera && !/^(SealDevice|CoreEngine|RingGate|Temple)/.test(p.module) && sp.size[1] * p.scale > RULES.tallH) {
        // drop tall props whose south side is open combat space
        const cx = Math.floor(p.x + g.half), cz = Math.floor(p.z + 3 + g.half);
        if (cx >= 0 && cz >= 0 && cx < g.n && cz < g.n && g.walk[cz * g.n + cx] === Walk.Open && g.keep[cz * g.n + cx] !== 1) drop.add(i);
      } });
    } else if ((is.rule === 'ground' || is.rule === 'overlap') && is.prop !== undefined) drop.add(is.prop);
  }
  if (!drop.size) return 0;
  log.push(`repair: removed ${drop.size} props (${[...new Set(r.issues.filter((i) => i.hard).map((i) => i.rule))].join(',') || 'soft'})`);
  removeProps(g, drop);
  // re-open cells that were pocket-blocked only because of removed props
  const { n, walk } = g;
  for (let i = 0; i < n * n; i++) if (walk[i] === Walk.Blocked && g.ridge[i] <= 1.0 && g.surface[i] !== 5 /* Rock */) walk[i] = Walk.Open;
  finalize(g);
  return drop.size;
}
function segD(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - px, ez = az + dz * t - pz; return Math.sqrt(ex * ex + ez * ez);
}

function toWorld(g: Gen, seed: string, rolls: Rolls): WorldData {
  const nodes: WorldNode[] = g.plan.nodes.map((nd) => ({ id: nd.id, kind: nd.kind, x: r3(nd.x), z: r3(nd.z), radius: r3(nd.radius), elevation: nd.elevation, island: nd.island, tags: [...nd.tags] }));
  const links: WorldLink[] = g.plan.links.map((l) => ({ a: l.a, b: l.b, kind: l.kind, width: r3(l.width) }));
  let walkable = 0; for (let i = 0; i < g.n * g.n; i++) if (g.walk[i] === Walk.Open) walkable++;
  const pattern = { ...g.plan.params.weights };
  for (const k of Object.keys(pattern) as StructuralPattern[]) pattern[k] = Math.round(pattern[k] * 1000) / 1000;
  return {
    seed, pattern, cells: g.n, cell: CELL,
    height: g.height, land: g.land, walk: g.walk, surface: g.surface, region: g.region,
    nodes, links, props: g.props, colliders: g.colliders, pois: g.pois, envObjects: g.envObjects,
    environment: rolls.environment, ecology: rolls.ecology, calamity: rolls.calamity, elementPool: rolls.elementPool,
    stats: { walkableCells: walkable, islands: g.plan.islands, genMs: 0, repairs: 0 },
  };
}
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function metricsOf(r: ValidationReport): Record<string, number | number[]> {
  const m = r.metrics;
  return {
    walkableArea: m.walkableArea, combatDiscs: m.combatDiscs, startClear: round1(m.startClear), minLinkClear: round1(m.minLinkClear),
    minBridgeClear: round1(m.minBridgeClear), sealDists: m.sealDists, nearestSeal: round1(m.nearestSeal), farthestSeal: round1(m.farthestSeal),
    maxReach: round1(m.maxReach), disjointSeals: m.disjointSeals, earlyReward: round1(m.earlyReward), occlusion: Math.round(m.occlusion * 1000) / 1000,
    props: m.props, colliders: m.colliders, floating: m.floating, buried: m.buried, overlaps: m.overlaps, spawnFail: m.spawnFail,
  };
}
const round1 = (v: number) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : -1);

/** FNV-1a hash of everything except timing — used by the determinism tests and bug reports. */
export function worldHash(w: WorldData): string {
  let h = 2166136261 >>> 0;
  const mix = (x: number) => { h ^= x & 0xff; h = Math.imul(h, 16777619) >>> 0; h ^= (x >>> 8) & 0xff; h = Math.imul(h, 16777619) >>> 0; h ^= (x >>> 16) & 0xff; h = Math.imul(h, 16777619) >>> 0; h ^= x >>> 24; h = Math.imul(h, 16777619) >>> 0; };
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  for (const arr of [w.height, w.land]) for (let i = 0; i < arr.length; i++) { f32[0] = arr[i]; mix(u32[0]); }
  for (const arr of [w.walk, w.surface]) for (let i = 0; i < arr.length; i++) mix(arr[i]);
  for (let i = 0; i < w.region.length; i++) mix(w.region[i] & 0xffff);
  const json = JSON.stringify({ n: w.nodes, l: w.links, p: w.props, c: w.colliders, poi: w.pois, e: w.envObjects, env: w.environment, eco: w.ecology, cal: w.calamity, pool: w.elementPool, pat: w.pattern });
  for (let i = 0; i < json.length; i++) mix(json.charCodeAt(i));
  return (h >>> 0).toString(16).padStart(8, '0');
}

export { validateWorld } from './validate';
export type { ValidationReport } from './validate';

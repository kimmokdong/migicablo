// [W1] Small deterministic arena world for headless sim tests and the Spell Lab: one irregular ~120 m island
// (default radius 60) with a central start plaza, ~7 named nodes, POIs, obstacle clusters, colliders and env objects.
// Pure (no three.js / DOM / Math.random / Date). All randomness from Rng streams derived from the seed.
import { Rng } from '../core/rng';
import { ELEMENT_IDS, type ElementId } from '../data/elements';
import { MutationFlag } from '../data/defs';
import {
  CELL, WORLD_CELLS, Walk, Surface, EnvTag,
  type WorldData, type WorldNode, type WorldLink, type PropInstance, type Collider, type Poi, type PoiKind,
  type EnvObject, type EnvObjectKind, type EnvironmentRoll, type EcologyRoll, type CalamityRoll, type NodeKind,
  type TimeOfDay, type Weather, type StructuralPattern,
} from './types';

export interface ArenaOptions { radius?: number; ecology?: Partial<EcologyRoll>; environment?: Partial<EnvironmentRoll> }

const N = WORLD_CELLS;
const V = N + 1;
const HALF = (N * CELL) / 2;

// ---- noise -------------------------------------------------------------------------------------------------------
function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function smooth(t: number): number { return t * t * (3 - 2 * t); }
function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), tx = smooth(x - ix), tz = smooth(z - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return ((a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz) * 2 - 1;   // −1..1
}
function fbm(x: number, z: number, seed: number, oct = 3): number {
  let s = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * valueNoise(x * f, z * f, seed + o * 1013); norm += amp; amp *= 0.5; f *= 2; }
  return s / norm;
}

const cellCx = (cx: number) => (cx + 0.5) * CELL - HALF;
const toCell = (x: number) => Math.floor((x + HALF) / CELL);

// ---- main --------------------------------------------------------------------------------------------------------
export function makeArenaWorld(seed: string, opts: ArenaOptions = {}): WorldData {
  const R = opts.radius ?? 60;
  const S = R / 60;                                  // layout scale
  const rng = new Rng(`${seed}/world`);
  const noiseSeed = rng.u32() | 0;

  // ---- coast: angular wobble (±6 m) + small positional fbm (±2 m)
  const harm: Array<{ k: number; a: number; p: number }> = [];
  let ampSum = 0;
  for (let k = 2; k <= 7; k++) { const a = rng.range(0.4, 1) / k; harm.push({ k, a, p: rng.range(0, Math.PI * 2) }); ampSum += a; }
  for (const h of harm) h.a *= 6 / ampSum;

  const land = new Float32Array(V * V);
  const height = new Float32Array(V * V);
  const startX = rng.range(-4, 4) * S, startZ = rng.range(-4, 4) * S;
  for (let vz = 0; vz < V; vz++) {
    for (let vx = 0; vx < V; vx++) {
      const x = vx * CELL - HALF, z = vz * CELL - HALF;
      const r = Math.hypot(x, z), th = Math.atan2(z, x);
      let wob = 0;
      for (const h of harm) wob += h.a * Math.sin(h.k * th + h.p);
      const coast = R + wob + 2 * fbm(x / 18, z / 18, noiseSeed + 7);
      let l = coast - r;
      if (l > 8) l = 8; else if (l < -8) l = -8;
      land[vz * V + vx] = l;
      // gentle height: ±1.2 m low frequency + small terraces, flattened around the start plaza
      const raw = 1.2 * fbm(x / 40, z / 40, noiseSeed + 101, 2);
      let hgt = raw * 0.6 + 0.4 * (Math.round(raw * 2) / 2);
      const ds = Math.hypot(x - startX, z - startZ);
      const flat = ds < 10 ? 1 : ds < 18 ? 1 - (ds - 10) / 8 : 0;
      hgt = hgt * (1 - flat);
      if (l < 0) hgt -= Math.min(3, -l * 0.5);        // drop off below the coast (ignored by gameplay)
      height[vz * V + vx] = hgt;
    }
  }
  const walk = new Uint8Array(N * N);
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
    const i0 = cz * V + cx;
    const c = (land[i0] + land[i0 + 1] + land[i0 + V] + land[i0 + V + 1]) / 4;
    walk[cz * N + cx] = c > 0.6 ? Walk.Open : Walk.Void;
  }
  const landAt = (x: number, z: number): number => {
    const cx = toCell(x), cz = toCell(z);
    if (cx < 0 || cz < 0 || cx >= N || cz >= N) return -8;
    const i0 = cz * V + cx;
    return (land[i0] + land[i0 + 1] + land[i0 + V] + land[i0 + V + 1]) / 4;
  };
  const isOpen = (x: number, z: number): boolean => {
    const cx = toCell(x), cz = toCell(z);
    return cx >= 0 && cz >= 0 && cx < N && cz < N && walk[cz * N + cx] === Walk.Open;
  };
  const heightAtV = (x: number, z: number): number => {
    const fx = Math.min(N - 0.0001, Math.max(0, (x + HALF) / CELL)), fz = Math.min(N - 0.0001, Math.max(0, (z + HALF) / CELL));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
    const a = height[iz * V + ix], b = height[iz * V + ix + 1], c = height[(iz + 1) * V + ix], d = height[(iz + 1) * V + ix + 1];
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  };

  // ---- nodes: start plaza + 7 around
  const nodes: WorldNode[] = [];
  nodes.push({ id: 0, kind: 'plaza', x: startX, z: startZ, radius: 10 * S, elevation: 0, island: 0, tags: ['start'] });
  const kinds: NodeKind[] = ['ruinPlaza', 'crystalField', 'shallows', 'temple', 'terrace', 'colonnade', 'core'];
  rng.shuffle(kinds);
  const a0 = rng.range(0, Math.PI * 2);
  for (let k = 0; k < kinds.length; k++) {
    const ang = a0 + (k / kinds.length) * Math.PI * 2 + rng.range(-0.08, 0.08);
    const rad = rng.range(36, 42) * S;
    let x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    // pull inward until comfortably on land
    for (let g = 0; g < 20 && landAt(x, z) < 6; g++) { x *= 0.95; z *= 0.95; }
    nodes.push({ id: k + 1, kind: kinds[k], x, z, radius: 8 * S, elevation: heightAtV(x, z), island: 0, tags: [] });
  }
  const links: WorldLink[] = [];
  for (let k = 1; k < nodes.length; k++) {
    links.push({ a: 0, b: k, kind: 'ground', width: 4 });
    links.push({ a: k, b: k === nodes.length - 1 ? 1 : k + 1, kind: 'ground', width: 3 });
  }

  // ---- region + surface
  const region = new Int16Array(N * N).fill(-1);
  const surface = new Uint8Array(N * N);
  for (let cz = 0; cz < N; cz++) for (let cx = 0; cx < N; cx++) {
    const i = cz * N + cx;
    if (walk[i] !== Walk.Open) continue;
    const x = cellCx(cx), z = cellCx(cz);
    let best = 0, bd = Infinity;
    for (const nd of nodes) { const d = (nd.x - x) ** 2 + (nd.z - z) ** 2; if (d < bd) { bd = d; best = nd.id; } }
    region[i] = best;
    const node = nodes[best], dn = Math.sqrt(bd);
    const nz = fbm(x / 9, z / 9, noiseSeed + 303, 2);
    let s: Surface = Surface.Grass;
    if (nz > 0.35) s = Surface.Dirt;
    else if (nz < -0.5 || height[cz * V + cx] > 1.0) s = Surface.Rock;
    if (dn < node.radius * 0.7) {
      if (node.kind === 'plaza' || node.kind === 'ruinPlaza' || node.kind === 'temple' || node.kind === 'core') s = Surface.Flagstone;
      else if (node.kind === 'colonnade' || node.kind === 'terrace') s = Surface.Cobble;
      else if (node.kind === 'crystalField') s = Surface.CrystalGround;
    }
    surface[i] = s;
  }

  // ---- POIs
  const pois: Poi[] = [];
  const addPoi = (kind: PoiKind, x: number, z: number, element?: ElementId): Poi => {
    const cx = toCell(x), cz = toCell(z);
    const p: Poi = { id: pois.length, kind, x: cellCx(cx), y: 0, z: cellCx(cz), rotY: rng.range(0, Math.PI * 2), nodeId: region[cz * N + cx] };
    p.y = heightAtV(p.x, p.z);
    if (element) p.element = element;
    pois.push(p);
    return p;
  };
  const farFromPois = (x: number, z: number, d: number) => pois.every(p => (p.x - x) ** 2 + (p.z - z) ** 2 >= d * d);
  const findSpot = (cx: number, cz: number, r0: number, r1: number, minPoi: number, minStart: number, minLand: number): { x: number; z: number } | null => {
    for (let t = 0; t < 400; t++) {
      const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.range(r0 * r0, r1 * r1));
      const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
      if (!isOpen(x, z) || landAt(x, z) < minLand) continue;
      if (Math.hypot(x - startX, z - startZ) < minStart) continue;
      if (!farFromPois(x, z, minPoi)) continue;
      return { x, z };
    }
    return null;
  };

  addPoi('start', startX, startZ);
  const ring = nodes.slice(1);
  const coreNode = ring.find(n => n.kind === 'core')!;
  addPoi('core', coreNode.x, coreNode.z);
  // seals: 5 of the 6 non-core ring nodes (consecutive around the ring ⇒ ≥ 25 m apart)
  const sealNodes = ring.filter(n => n !== coreNode);
  const skip = rng.int(0, sealNodes.length - 1);
  const freeNode = sealNodes[skip];
  for (let k = 0; k < sealNodes.length; k++) if (k !== skip) addPoi('seal', sealNodes[k].x, sealNodes[k].z);

  const env = rollEnvironment(seed, opts.environment);
  const place = (kind: PoiKind, cx: number, cz: number, r0: number, r1: number, minStart: number, element?: ElementId) => {
    const s = findSpot(cx, cz, r0, r1, 6, minStart, 3) ?? findSpot(0, 0, 0, R * 0.8, 4, 6, 1.5);
    if (s) addPoi(kind, s.x, s.z, element);
  };
  place('crucible', freeNode.x, freeNode.z, 0, 6 * S, 30 * S);
  place('chest', 0, 0, 14 * S, 45 * S, 12 * S);
  place('chest', 0, 0, 14 * S, 45 * S, 12 * S);
  place('guardedChest', 0, 0, 20 * S, 45 * S, 20 * S);
  const otherEl = ELEMENT_IDS.filter(e => e !== env.resonance);
  place('altar', 0, 0, 14 * S, 45 * S, 12 * S, env.resonance);
  place('altar', 0, 0, 14 * S, 45 * S, 12 * S, rng.pick(otherEl));
  place('cursedAltar', 0, 0, 20 * S, 45 * S, 20 * S);
  place('spring', 0, 0, 10 * S, 40 * S, 10 * S);
  place('tablet', 0, 0, 10 * S, 40 * S, 10 * S);
  place('resCrystal', 0, 0, 12 * S, 45 * S, 12 * S);
  place('resCrystal', 0, 0, 12 * S, 45 * S, 12 * S);

  // ---- obstacle clusters (Blocked cells) + props
  const props: PropInstance[] = [];
  const nodeOf = (x: number, z: number) => { const cx = toCell(x), cz = toCell(z); return cx >= 0 && cz >= 0 && cx < N && cz < N ? region[cz * N + cx] : -1; };
  const nClusters = rng.int(6, 10);
  for (let k = 0; k < nClusters; k++) {
    const s = findSpot(0, 0, 10, R - 8, 4 + 3, 10 + 3, 4);
    if (!s) continue;
    const size = rng.range(1, 2.5);            // blob radius → 2–5 m clusters
    const bseed = rng.u32() | 0;
    let placed = 0;
    for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) {
      const x = s.x + dx, z = s.z + dz;
      const rr = Math.hypot(dx, dz) + 0.6 * valueNoise(dx * 0.7, dz * 0.7, bseed);
      if (rr > size) continue;
      const cx = toCell(x), cz = toCell(z);
      if (cx < 0 || cz < 0 || cx >= N || cz >= N || walk[cz * N + cx] !== Walk.Open) continue;
      const wx = cellCx(cx), wz = cellCx(cz);
      if (Math.hypot(wx - startX, wz - startZ) < 10 || !farFromPois(wx, wz, 4)) continue;
      walk[cz * N + cx] = Walk.Blocked; surface[cz * N + cx] = Surface.Rock; placed++;
    }
    if (placed) {
      props.push({ module: rng.chance(0.5) ? 'Rubble_A' : 'Pillar_Broken_A', variant: rng.int(0, 3), x: s.x, y: heightAtV(s.x, s.z), z: s.z,
        rotY: rng.range(0, Math.PI * 2), scale: size / 1.75, tint: rng.next(), nodeId: nodeOf(s.x, s.z) });
    }
  }

  // ---- colliders: 7 circle pillars + 3 rotated broken walls
  const colliders: Collider[] = [];
  const colliderClear = (x: number, z: number, ext: number) => {
    for (let dz = -Math.ceil(ext); dz <= Math.ceil(ext); dz++) for (let dx = -Math.ceil(ext); dx <= Math.ceil(ext); dx++) {
      if (!isOpen(x + dx, z + dz)) return false;
    }
    return colliders.every(c => Math.hypot(c.x - x, c.z - z) > ext + 3);
  };
  for (let k = 0; k < 10; k++) {
    const isBox = k >= 7;
    for (let t = 0; t < 60; t++) {
      const s = findSpot(0, 0, 10, R - 8, 0, 12, 4);
      if (!s) break;
      if (isBox) {
        const hx = rng.range(1, 2.5), hz = rng.range(0.4, 0.8), rot = rng.range(0, Math.PI), h = rng.range(2, 4);
        const ext = Math.hypot(hx, hz);
        if (!farFromPois(s.x, s.z, 4 + ext) || !colliderClear(s.x, s.z, ext)) continue;
        colliders.push({ t: 'box', x: s.x, z: s.z, hx, hz, rot, h });
        props.push({ module: 'Wall_Broken_A', variant: rng.int(0, 2), x: s.x, y: heightAtV(s.x, s.z), z: s.z, rotY: rot, scale: hx / 1.75, tint: rng.next(), nodeId: nodeOf(s.x, s.z) });
      } else {
        const r = rng.range(0.6, 1.2);
        if (!farFromPois(s.x, s.z, 4 + r) || !colliderClear(s.x, s.z, r)) continue;
        colliders.push({ t: 'circle', x: s.x, z: s.z, r, h: 6 });
        props.push({ module: 'Pillar_A', variant: rng.int(0, 2), x: s.x, y: heightAtV(s.x, s.z), z: s.z, rotY: rng.range(0, Math.PI * 2), scale: r / 0.9, tint: rng.next(), nodeId: nodeOf(s.x, s.z), fadeWhenOccluding: true });
      }
      break;
    }
  }
  const nearCollider = (x: number, z: number, d: number) => colliders.some(c => {
    const ext = c.t === 'circle' ? c.r : Math.hypot(c.hx, c.hz);
    return Math.hypot(c.x - x, c.z - z) < ext + d;
  });

  // ---- env objects
  const envObjects: EnvObject[] = [];
  const envSpecs: Array<[EnvObjectKind, number, number, number, number]> = [
    // kind, count, rMin, rMax, tags
    ['puddle', 6, 2, 4, EnvTag.Wet | EnvTag.Conductive],
    ['crystal', 5, 1, 1, EnvTag.Reflective | EnvTag.Conductive | EnvTag.Destructible],
    ['rubble', 4, 1, 1.5, EnvTag.Pullable | EnvTag.Destructible],
    ['sporePod', 2, 1.2, 1.5, EnvTag.Corrosive],
    ['heatVent', 1, 1.5, 1.5, EnvTag.Heat],
    ['dryBrush', 2, 1.5, 2.5, EnvTag.Flammable],
  ];
  for (const [kind, count, r0, r1, tags] of envSpecs) {
    for (let k = 0; k < count; k++) {
      for (let t = 0; t < 200; t++) {
        const a = rng.range(0, Math.PI * 2), rr = Math.sqrt(rng.range(64, (R - 8) ** 2));
        const x = Math.cos(a) * rr, z = Math.sin(a) * rr;
        const r = rng.range(r0, r1);
        if (!isOpen(x, z) || landAt(x, z) < r + 1) continue;
        if (!farFromPois(x, z, 3 + r) || nearCollider(x, z, 2 + r)) continue;
        if (envObjects.some(o => Math.hypot(o.x - x, o.z - z) < o.r + r + 1.5)) continue;
        const cx = toCell(x), cz = toCell(z);
        const ox = cellCx(cx), oz = cellCx(cz);
        envObjects.push({ id: envObjects.length, kind, x: ox, y: heightAtV(ox, oz), z: oz, r, tags, nodeId: region[cz * N + cx] });
        if (kind === 'puddle') {
          // shallow water surface under puddles (visual only)
          for (let dz = -Math.ceil(r); dz <= Math.ceil(r); dz++) for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
            if (dx * dx + dz * dz > r * r) continue;
            const i = (cz + dz) * N + (cx + dx);
            if (cz + dz >= 0 && cz + dz < N && cx + dx >= 0 && cx + dx < N && walk[i] === Walk.Open) surface[i] = Surface.Water;
          }
        }
        break;
      }
    }
  }

  // ---- rolls
  const ecology = rollEcology(seed, opts.ecology);
  const ecoRng = new Rng(`${seed}/ecology/calamity`);
  const calamity: CalamityRoll = {
    type: 'shatteredGuardian', aspect: ecoRng.pick(ELEMENT_IDS),
    patterns: ['sweepBeam', 'ringShock', 'fragmentRain', 'summonWave'], wards: [], summons: ecology.dominant[0] ?? 'crystal',
  };
  const pattern: Record<StructuralPattern, number> = { centralPlaza: 1, splitIsles: 0, canyon: 0, openRuins: 0, crystalDense: 0 };

  let walkable = 0;
  for (let i = 0; i < N * N; i++) if (walk[i] === Walk.Open) walkable++;

  return {
    seed, pattern, cells: N, cell: CELL, height, land, walk, surface, region,
    nodes, links, props, colliders, pois, envObjects,
    environment: env, ecology, calamity,
    stats: { walkableCells: walkable, islands: 1, genMs: 0, repairs: 0 },
  };
}

const TIMES: TimeOfDay[] = ['dusk', 'dawn', 'noon', 'blueNight', 'starNight', 'eclipse', 'manaStorm'];
const WEATHERS: Weather[] = ['rain', 'gale', 'coldSnap', 'heatWave', 'fog', 'lowGravity', 'manaStorm', 'crystalResonance', 'dimensionalRift'];

function rollEnvironment(seed: string, over?: Partial<EnvironmentRoll>): EnvironmentRoll {
  const r = new Rng(`${seed}/env`);
  const timeOfDay = r.pick(TIMES);
  const weather: Weather = r.chance(0.4) ? 'clear' : r.pick(WEATHERS);
  const resonance = r.pick(ELEMENT_IDS);
  const windDir = r.range(0, Math.PI * 2);
  const windStrength = weather === 'gale' ? r.range(0.75, 1) : r.range(0.1, 0.5);
  const env: EnvironmentRoll = { timeOfDay, weather, resonance, windDir, windStrength };
  if (over) Object.assign(env, over);
  if (!ELEMENT_IDS.includes(env.resonance)) env.resonance = resonance;
  return env;
}

const FAMILIES = ['crystal', 'wisp', 'guardian', 'rift', 'construct'];

function rollEcology(seed: string, over?: Partial<EcologyRoll>): EcologyRoll {
  const r = new Rng(`${seed}/ecology`);
  const fam = r.shuffle(FAMILIES.slice());
  const muts = r.shuffle(Object.keys(MutationFlag));
  const nMut = r.int(2, 4);
  const els = r.shuffle(ELEMENT_IDS.slice());
  const eco: EcologyRoll = { dominant: fam.slice(0, 2), minor: [fam[2]], mutations: muts.slice(0, nMut), affinity: els.slice(0, 2) };
  if (over) Object.assign(eco, over);
  return eco;
}

/** Validity check used by tests: returns a list of problems (empty = valid). */
export function checkArenaWorld(w: WorldData): string[] {
  const errs: string[] = [];
  const n = w.cells, v = n + 1, half = (n * w.cell) / 2;
  const cellOf = (x: number, z: number) => {
    const cx = Math.floor((x + half) / w.cell), cz = Math.floor((z + half) / w.cell);
    return cx < 0 || cz < 0 || cx >= n || cz >= n ? -1 : cz * n + cx;
  };
  // land / walk consistency
  let walkable = 0;
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const i = cz * n + cx, i0 = cz * v + cx;
    const c = (w.land[i0] + w.land[i0 + 1] + w.land[i0 + v] + w.land[i0 + v + 1]) / 4;
    if (w.walk[i] !== Walk.Void && c <= 0.6) errs.push(`cell ${cx},${cz} walkable but land ${c.toFixed(2)}`);
    if (w.walk[i] === Walk.Void && c > 0.6) errs.push(`cell ${cx},${cz} void but land ${c.toFixed(2)}`);
    if (w.walk[i] === Walk.Open) walkable++;
    if (errs.length > 20) return errs;
  }
  if (walkable < 8000) errs.push(`only ${walkable} walkable cells`);
  if (walkable !== w.stats.walkableCells) errs.push('stats.walkableCells mismatch');
  // collider-covered cells are not standable
  const solid = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i++) solid[i] = w.walk[i] === Walk.Open ? 0 : 1;
  for (const c of w.colliders) {
    const ext = c.t === 'circle' ? c.r : Math.hypot(c.hx, c.hz);
    for (let z = Math.floor(c.z - ext); z <= Math.ceil(c.z + ext); z++) for (let x = Math.floor(c.x - ext); x <= Math.ceil(c.x + ext); x++) {
      const i = cellOf(x + 0.5, z + 0.5);
      if (i >= 0 && Math.hypot(x + 0.5 - c.x, z + 0.5 - c.z) <= ext) solid[i] = 1;
    }
  }
  const start = w.pois.find(p => p.kind === 'start');
  if (!start) { errs.push('no start POI'); return errs; }
  const si = cellOf(start.x, start.z);
  if (si < 0 || w.walk[si] !== Walk.Open) { errs.push('start cell not Open'); return errs; }
  // BFS (4-connected)
  const seen = new Uint8Array(n * n);
  const q = new Int32Array(n * n);
  let qh = 0, qt = 0;
  q[qt++] = si; seen[si] = 1;
  while (qh < qt) {
    const i = q[qh++], cx = i % n, cz = (i - cx) / n;
    const nb = [cx > 0 ? i - 1 : -1, cx < n - 1 ? i + 1 : -1, cz > 0 ? i - n : -1, cz < n - 1 ? i + n : -1];
    for (const j of nb) if (j >= 0 && !seen[j] && !solid[j]) { seen[j] = 1; q[qt++] = j; }
  }
  for (const p of w.pois) {
    const i = cellOf(p.x, p.z);
    if (i < 0 || w.walk[i] !== Walk.Open) errs.push(`poi ${p.id} ${p.kind} not on Open cell`);
    else if (!seen[i]) errs.push(`poi ${p.id} ${p.kind} unreachable`);
  }
  for (const o of w.envObjects) {
    const i = cellOf(o.x, o.z);
    if (i < 0 || w.walk[i] !== Walk.Open) errs.push(`env ${o.id} ${o.kind} not on Open cell`);
  }
  const seals = w.pois.filter(p => p.kind === 'seal');
  if (seals.length !== 5) errs.push(`expected 5 seals, got ${seals.length}`);
  for (let a = 0; a < seals.length; a++) for (let b = a + 1; b < seals.length; b++) {
    if (Math.hypot(seals[a].x - seals[b].x, seals[a].z - seals[b].z) < 25) errs.push(`seals ${seals[a].id}/${seals[b].id} closer than 25 m`);
  }
  if (new Set(seals.map(s => s.nodeId)).size !== seals.length) errs.push('seals share a node');
  const need: Partial<Record<PoiKind, number>> = { core: 1, chest: 2, guardedChest: 1, altar: 2, crucible: 1, cursedAltar: 1, spring: 1, tablet: 1, resCrystal: 2 };
  for (const k of Object.keys(need) as PoiKind[]) {
    const got = w.pois.filter(p => p.kind === k).length;
    if (got !== need[k]) errs.push(`expected ${need[k]} ${k}, got ${got}`);
  }
  if (!ELEMENT_IDS.includes(w.environment.resonance)) errs.push('invalid resonance');
  if (w.land.length !== v * v || w.height.length !== v * v) errs.push('vertex array size');
  return errs;
}

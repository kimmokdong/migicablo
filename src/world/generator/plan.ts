// Internal data structures shared by the generator stages (not part of the public WorldData contract).
import type { RngStreams } from '../../core/rng';
import type { ElementId } from '../../data/elements';
import type {
  Collider, EnvObject, LinkKind, NodeKind, Poi, PropInstance, StructuralPattern, WorldLink, WorldNode,
  EnvironmentRoll, EcologyRoll, CalamityRoll,
} from '../types';

export type OutlineKind = 'round' | 'elongated' | 'crescent' | 'ring' | 'clusters';

/** Every later stage reads these numbers; they are a weighted blend of the per-pattern presets (patterns.ts). */
export interface PatternParams {
  weights: Record<StructuralPattern, number>;
  dominant: StructuralPattern; secondary: StructuralPattern;
  outline: OutlineKind;
  nodeCount: number;          // target node count (template may differ slightly)
  islandTarget: number;       // desired island count
  margin: number;             // filler land (m) around the walkable floor shapes
  minVoid: number;            // minimum void gap between islands (m)
  loopRatio: number;          // fraction of spare candidate edges added as loops
  elevAmp: number;            // elevation amplitude (m)
  noiseAmp: number;           // gentle height noise on filler ground (m)
  ridge: number;              // 0..1 canyon ridge walls on non-floor land
  ridgeAmp: number;           // ridge wall height (m)
  fillMaxEdge: number;        // fill triangles of linked nodes up to this edge length (solid landmasses)
  wallDensity: number; crystalDensity: number; pillarDensity: number; rockDensity: number;
  bridgePref: number;         // inter-island link: probability of a module bridge (else natural causeway)
  linkWidth: [number, number];
  kindWeights: Partial<Record<NodeKind, number>>;
}

export interface GNode extends WorldNode {
  shape: 'circle' | 'capsule' | 'rect';
  ax: number; az: number;     // unit axis for capsule/rect (shape orientation)
  hl: number; hw: number;     // half length / half width for capsule/rect
  role: '' | 'start' | 'core' | 'seal' | 'secret';
  /** angles (rad, yawTo convention) of links leaving the node */
  linkDirs: number[];
}
export interface GLink extends WorldLink {
  id: number; loop: boolean; inter: boolean;       // inter = connects two islands
  len: number;                                      // centre-to-centre length
  /** bridge: param t (0 at a, 1 at b) of the coast crossings and the deck height */
  tA?: number; tB?: number; deck?: number;
  /** stairs: param interval [s0, s1] occupied by the stair chain, module name, module count and scale */
  s0?: number; s1?: number; stairModule?: string; stairN?: number; stairScale?: number;
}
export interface FillTri { a: number; b: number; c: number; island: number }

export interface Outline { kind: OutlineKind; value: (x: number, z: number) => number; cx: number; cz: number; }

export interface Plan {
  params: PatternParams;
  outline: Outline;
  nodes: GNode[]; links: GLink[]; fills: FillTri[];
  /** extra filler discs (chunky island bodies) — land only, not floor */
  blobs: Array<{ x: number; z: number; r: number; island: number }>;
  islands: number;            // island count
  start: number; core: number;
  noiseSeed: number;
}

/** Mutable generation state for one attempt. */
export interface Gen {
  seed: string;               // public run seed
  attemptSeed: string;        // seed of this attempt (`seed` or `seed#n`)
  streams: RngStreams;
  plan: Plan;
  n: number; s: number; half: number;
  land: Float32Array; height: Float32Array;        // vertices
  walk: Uint8Array; surface: Uint8Array; region: Int16Array;  // cells
  floorDist: Float32Array;    // cells: unwarped distance to the nearest floor shape (node or link), <0 inside
  ridge: Float32Array;        // cells: ridge wall height added (m)
  keep: Uint8Array;           // cells: 0 free, 1 link corridor (no colliders), 2 arena/POI (no colliders), 3 deck (no props)
  occ: Uint8Array;            // cells: 0 free, 1 soft decor, 2 solid prop footprint
  props: PropInstance[]; colliders: Collider[]; propColliders: number[][];   // prop index → collider indices
  pois: Poi[]; envObjects: EnvObject[];
  environment?: EnvironmentRoll; ecology?: EcologyRoll; calamity?: CalamityRoll; elementPool?: ElementId[];
  log: string[];
}

export type { LinkKind, NodeKind };

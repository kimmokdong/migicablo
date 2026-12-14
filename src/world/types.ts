// World data contract — produced by worldgen (src/world), consumed by sim (collision, spawning, POIs) and render (terrain, props).
// Pure data; no three.js imports. Coordinates: +Y up, ground plane XZ, 1 unit = 1 m.

import type { ElementId } from '../data/elements';

export const CELL = 1;            // metres per grid cell
export const WORLD_CELLS = 384;   // cells per side → 384 m square domain, centred on the origin

export const enum Walk { Void = 0, Open = 1, Blocked = 2 }          // Void = no ground (fall-off), Blocked = solid obstacle
export const enum Surface { None = 0, Flagstone = 1, Cobble = 2, Grass = 3, Dirt = 4, Rock = 5, Water = 6, CrystalGround = 7, Rune = 8 }

/** Environment tags used by the world-reaction system (bitmask). */
export const enum EnvTag {
  Wet = 1, Conductive = 2, Flammable = 4, Reflective = 8, Corrosive = 16, Heat = 32, Destructible = 64, Pullable = 128, ManaActive = 256,
}

export type NodeKind = 'plaza' | 'ruinPlaza' | 'temple' | 'colonnade' | 'canyon' | 'terrace' | 'crystalField' | 'shallows' | 'highland' |
  'basin' | 'cliffEdge' | 'islet' | 'crossroads' | 'secret' | 'core';
export type LinkKind = 'ground' | 'bridge' | 'stairs' | 'ramp' | 'causeway';
export type StructuralPattern = 'centralPlaza' | 'splitIsles' | 'canyon' | 'openRuins' | 'crystalDense';

export interface WorldNode {
  id: number; kind: NodeKind;
  x: number; z: number; radius: number;      // approximate footprint
  elevation: number;                          // base ground height (m)
  island: number;                             // island index this node belongs to
  tags: string[];
}
export interface WorldLink { a: number; b: number; kind: LinkKind; width: number; }

/** A placed instance of an authored GLB module/prop. `module` = object name inside a GLB listed in the module catalogue. */
export interface PropInstance {
  module: string; variant: number;
  x: number; y: number; z: number; rotY: number; scale: number;
  tint: number;            // 0..1 per-instance colour/moss variation seed
  nodeId: number;
  fadeWhenOccluding?: boolean;   // tall props that may hide the player → renderer dithers them out
}

/** 생성·판정·표시가 같은 전투 반경을 사용한다. */
export const ARENA_RADII = [21,20,18] as const;

/** 결계가 활성화되면 중심 기관의 구조물을 지면 아래로 내린다. 해당 모듈은 중심 좌표에 충돌체가 있다. */
export function retractsInArena(p: PropInstance, core?: Poi): boolean {
  return !!core && p.module!=='Brazier_A' && ((core.nodeId===p.nodeId && /^(CoreEngine|RingGate|Obelisk)_/.test(p.module))
    || Math.hypot(core.x-p.x,core.z-p.z)<ARENA_RADII[0]+1.8);
}

/** Static colliders for player/enemies (in addition to the Blocked cells). */
export type Collider =
  | { t: 'circle'; x: number; z: number; r: number; h: number }
  | { t: 'box'; x: number; z: number; hx: number; hz: number; rot: number; h: number };

export type PoiKind = 'start' | 'seal' | 'core' | 'chest' | 'guardedChest' | 'altar' | 'crucible' | 'cursedAltar' | 'spring' | 'tablet' | 'resCrystal';
export const SEAL_ARENAS = ['plaza', 'rift', 'flood', 'prism', 'pass'] as const;
export type SealArena = typeof SEAL_ARENAS[number];
export interface Poi {
  id: number; kind: PoiKind; x: number; y: number; z: number; rotY: number; nodeId: number;
  element?: ElementId; data?: Record<string, number | string>;
  arena?: { kind: SealArena; yaw: number };
}

export type EnvObjectKind = 'puddle' | 'crystal' | 'heatVent' | 'sporePod' | 'rubble' | 'brazier' | 'dryBrush' | 'manaConduit';
export interface EnvObject { id: number; kind: EnvObjectKind; x: number; y: number; z: number; r: number; tags: number /* EnvTag mask */; nodeId: number; }

export type TimeOfDay = 'dusk' | 'dawn' | 'noon' | 'blueNight' | 'starNight' | 'eclipse' | 'manaStorm';
export type Weather = 'clear' | 'rain' | 'gale' | 'coldSnap' | 'heatWave' | 'fog' | 'lowGravity' | 'manaStorm' | 'crystalResonance' | 'dimensionalRift';
export interface EnvironmentRoll {
  timeOfDay: TimeOfDay; weather: Weather; resonance: ElementId;
  windDir: number;            // radians, direction the wind blows TOWARD
  windStrength: number;       // 0..1
  shift?: { atSeal?: number; atTime?: number; weather?: Weather; timeOfDay?: TimeOfDay };   // telegraphed mid-run change
}
export interface EcologyRoll { dominant: string[]; minor: string[]; mutations: string[]; affinity: ElementId[]; }
export interface CalamityRoll { type: string; aspect: ElementId; patterns: string[]; wards: string[]; summons: string; }

export interface WorldData {
  seed: string;
  pattern: Record<StructuralPattern, number>;   // blend weights of structural patterns (sum ≈ 1)
  cells: number; cell: number;                  // grid resolution
  /** (cells+1)² vertex heights (m), row-major z*(cells+1)+x; NaN never used — void cells still carry a height (ignored). */
  height: Float32Array;
  /** (cells+1)² signed "landness" at grid vertices: > 0 inside land, < 0 void, ≈ distance to the coast in metres (clamped).
   *  The terrain mesh is the marching-squares iso-surface land = 0 → smooth organic coastlines. walk[] must agree
   *  (a cell is walkable only if its centre has land > ~0.6). */
  land: Float32Array;
  /** cells² */ walk: Uint8Array;
  /** cells² */ surface: Uint8Array;
  /** cells² node id or -1 */ region: Int16Array;
  nodes: WorldNode[]; links: WorldLink[];
  props: PropInstance[]; colliders: Collider[];
  pois: Poi[]; envObjects: EnvObject[];
  environment: EnvironmentRoll; ecology: EcologyRoll; calamity: CalamityRoll;
  stats: { walkableCells: number; islands: number; genMs: number; repairs: number };
  /** [worldgen, additive] the run's 7-element pool (세계의 마력), element-index order. Same algorithm as sim buildElementPool. */
  elementPool?: ElementId[];
  /** [worldgen, additive] generation bookkeeping (attempt / repairs / validation metrics). */
  meta?: WorldGenMeta;
}
export interface WorldGenMeta {
  genVersion: number;
  attemptSeed: string;        // seed actually used for the layout (`seed`, `seed#n`, or a fallback)
  attempt: number;            // 0 = first try
  stageVariant: number;       // POI / dressing sub-seed index
  fallback: boolean;
  firstPass: boolean;         // validation passed without any repair / re-roll
  repairLog: string[];
  dominant: StructuralPattern; secondary: StructuralPattern; outline: string;
  metrics?: Record<string, number | number[]>;
}

// ---- grid helpers (shared by sim and render) -------------------------------------------------------------------
export function cellIndex(w: WorldData, x: number, z: number): number {
  const half = (w.cells * w.cell) / 2;
  const cx = Math.floor((x + half) / w.cell), cz = Math.floor((z + half) / w.cell);
  if (cx < 0 || cz < 0 || cx >= w.cells || cz >= w.cells) return -1;
  return cz * w.cells + cx;
}
export function walkAt(w: WorldData, x: number, z: number): number {
  const i = cellIndex(w, x, z);
  return i < 0 ? Walk.Void : w.walk[i];
}
/** Bilinear ground height at world (x, z). */
export function heightAt(w: WorldData, x: number, z: number): number {
  const half = (w.cells * w.cell) / 2;
  let fx = (x + half) / w.cell, fz = (z + half) / w.cell;
  const n = w.cells;
  if (fx < 0) fx = 0; else if (fx > n - 0.0001) fx = n - 0.0001;
  if (fz < 0) fz = 0; else if (fz > n - 0.0001) fz = n - 0.0001;
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, s = n + 1;
  const h = w.height;
  const a = h[iz * s + ix], b = h[iz * s + ix + 1], c = h[(iz + 1) * s + ix], d = h[(iz + 1) * s + ix + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

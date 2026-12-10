// Module catalogue access (sizes, colliders, camera flags) for the world generator. Data: catalogue.gen.ts (generated
// from the Blender manifests by tools/world/gen_catalogue.ts). Missing modules are handled gracefully: callers ask
// `has()` / `firstAvailable()` and simply skip a placement when nothing fits.
import { CATALOGUE_RAW } from './catalogue.gen';

export type ModuleCollider =
  | { t: 'circle'; x: number; z: number; r: number; h: number }
  | { t: 'box'; x: number; z: number; hx: number; hz: number; h: number };

export interface ModuleSpec {
  pack: string; category: string;
  size: number[];                  // [x, y, z] metres (bounding box)
  colliders: ModuleCollider[];     // module-local
  blocksCamera: boolean; tags: string[];
  interact?: string; radius?: number;
  extras?: Record<string, unknown>;
}

const CAT: Record<string, ModuleSpec> = CATALOGUE_RAW;
/** Modules the generator may not use even if present (for tests / packs still being authored). */
const disabled = new Set<string>();

export function has(name: string): boolean { return !disabled.has(name) && Object.prototype.hasOwnProperty.call(CAT, name); }
export function spec(name: string): ModuleSpec | undefined { return has(name) ? CAT[name] : undefined; }
export function firstAvailable(...names: string[]): string | undefined { for (const n of names) if (has(n)) return n; return undefined; }
/** All available modules whose name starts with `prefix` (stable, sorted order). */
export function family(prefix: string): string[] {
  return Object.keys(CAT).filter((n) => n.startsWith(prefix) && has(n)).sort();
}
export function setDisabledModules(names: string[]): void { disabled.clear(); for (const n of names) disabled.add(n); }
export function catalogueNames(): string[] { return Object.keys(CAT).sort(); }

/** Footprint half extents (local x / z) of a module at scale 1, from its bounding box. */
export function halfExtents(name: string): [number, number] {
  const s = CAT[name]?.size ?? [1, 1, 1];
  return [s[0] / 2, s[2] / 2];
}
export function heightOf(name: string): number { return CAT[name]?.size[1] ?? 1; }
export function isTall(name: string): boolean { const s = CAT[name]; return !!s && s.blocksCamera; }

// STUB — replaced by the full original icon set. Signatures are the contract; do not change them.
import type { ElementId } from '../data/elements';

export interface IconOpts {
  size?: number;            // px or omitted → 100% (fills its container; CSS sizes it)
  color?: string;           // main stroke/fill, default 'currentColor'
  accent?: string;          // secondary colour, default derived
  cls?: string;             // extra class on <svg>
  title?: string;           // accessible title
}
export type UiIconName =
  | 'reroll' | 'banish' | 'skip' | 'catalyst' | 'shard' | 'timer' | 'kills' | 'lock' | 'check' | 'weak' | 'resist'
  | 'heart' | 'shield' | 'dash' | 'ultimate' | 'xp' | 'seal' | 'core' | 'instability' | 'pause' | 'settings' | 'codex'
  | 'monster' | 'records' | 'copy' | 'arrowLeft' | 'arrowRight' | 'close' | 'star' | 'swap' | 'skull' | 'eye' | 'question';
export type PatternId = 'projectile' | 'aoe' | 'beam' | 'chain' | 'zone' | 'line' | 'wave' | 'nova' | 'summon' | 'orbit';

const wrap = (inner: string, o: IconOpts = {}) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" ${o.size ? `width="${o.size}" height="${o.size}"` : ''} class="icon ${o.cls ?? ''}" fill="none" stroke="${o.color ?? 'currentColor'}" stroke-width="3">${inner}</svg>`;
const dot = (o?: IconOpts) => wrap('<circle cx="32" cy="32" r="20"/>', o);

export function elementIcon(_e: ElementId, o?: IconOpts): string { return dot(o); }
/** Any spell id (base, evolved, fused, legendary). Falls back to element glyph composition from data. */
export function spellIcon(_id: string, o?: IconOpts): string { return dot(o); }
export function fusionIcon(_a: ElementId, _b: ElementId, o?: IconOpts): string { return dot(o); }
export function evolutionIcon(_e: ElementId, _tier: 1 | 2, o?: IconOpts): string { return dot(o); }
export function legendaryIcon(_elements: ElementId[], o?: IconOpts): string { return dot(o); }
export function passiveIcon(_id: string, o?: IconOpts): string { return dot(o); }
export function relicIcon(_id: string, o?: IconOpts): string { return dot(o); }
export function poiIcon(_kind: string, o?: IconOpts): string { return dot(o); }
export function uiIcon(_name: UiIconName, o?: IconOpts): string { return dot(o); }
export function weatherIcon(_w: string, o?: IconOpts): string { return dot(o); }
export function timeIcon(_t: string, o?: IconOpts): string { return dot(o); }
export function familyIcon(_f: string, o?: IconOpts): string { return dot(o); }
export function roleIcon(_r: string, o?: IconOpts): string { return dot(o); }
export function patternIcon(_p: PatternId, o?: IconOpts): string { return dot(o); }
/** Attack-pattern glyph for a spell id (derived from SpellDef.tags / targeting). */
export function spellPatternId(_id: string): PatternId { return 'projectile'; }
/** Hooded mage portrait (bust), for the HUD and character select. `variant` tints the robe accent. */
export function portraitSvg(_variant?: string, o?: IconOpts): string { return dot(o); }
/** Big enemy silhouette for the monster codex (by enemy id). */
export function enemySilhouette(_id: string, o?: IconOpts): string { return dot(o); }
/** Rasterise an icon SVG string to an image for canvas drawing (cached by key). */
export function iconImage(key: string, svg: string): HTMLImageElement {
  const cache = (iconImage as any)._c ?? ((iconImage as any)._c = new Map<string, HTMLImageElement>());
  let img = cache.get(key);
  if (!img) { img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg); cache.set(key, img); }
  return img;
}

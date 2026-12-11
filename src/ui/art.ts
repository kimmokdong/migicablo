// Raster UI art (direction A, "세공 금선": thin gold filigree frames + painted spell icons), served from
// public/assets/ui/. One place lists what exists; everything else keeps its SVG glyph / CSS fallback.
//   - spell icons: SPELL_ART lists the spell ids that have `spell_<id>.webp` (256² opaque, subject inside the central
//     diamond). Extend the set when new icons land (evolved / fused spells, later passives / relics).
//   - frames: exposed to CSS as custom properties (--art-slot, --art-card, --art-portrait, --art-divider, --art-plate)
//     and the four mirrored panel corners (--art-orn-tl/tr/bl/br). `html.ui-art` is set once the frames are decoded;
//     `html.ui-noart` if any frame failed (CSS then keeps the old gradient / SVG language).
// Paths respect Vite's `base` (import.meta.env.BASE_URL); no external requests.

import UI_FILES from 'virtual:ui-art-manifest';

const BASE = import.meta.env.BASE_URL;
/** files actually present in public/assets/ui (read by the Vite plugin in vite.config.ts) */
const PRESENT = new Set(UI_FILES);
const dir = (): string => new URL(`${BASE}assets/ui/`, document.baseURI).href;

/** Spell ids that have (or are about to get) a painted raster icon `spell_<id>.webp`. An id whose file is not in
 *  public/assets/ui yet is never requested and keeps its SVG glyph (no 404, no broken image). */
export const SPELL_ART: ReadonlySet<string> = new Set([
  'fireball', 'frostLances', 'chainLightning', 'tidalWave', 'miasma', 'galeBlades', 'stoneSpires', 'prismRay', 'umbralField', 'gravityWell',
  // evolutions (sim M2) and the implemented fusions
  'hellfire', 'glacierLances', 'arcLash', 'stormDeluge', 'infernoTornado', 'emSingularity', 'thermalShock',
  // M3 evolutions
  'greatTsunami', 'plagueSpores', 'eyeOfStorm', 'tectonicShift', 'sanctumPrisms', 'voidVeil', 'singularity',
]);
const hasArt = (id: string): boolean => SPELL_ART.has(id) && PRESENT.has(`spell_${id}.webp`);
const FRAMES = {
  slot: 'slot_frame.png', card: 'card_frame.png', corner: 'corner_ornament.png', portrait: 'portrait_frame.png',
  divider: 'divider.png', plate: 'plate_texture.webp',
} as const;

/** ids whose raster failed to load (fall back to the SVG glyph from then on) */
const broken = new Set<string>();
export function spellArtUrl(id: string): string | null {
  return hasArt(id) && !broken.has(id) ? `${dir()}spell_${id}.webp` : null;
}

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image(); img.decoding = 'async';
    img.onload = () => { (img.decode ? img.decode().catch(() => undefined) : Promise.resolve()).then(() => res(img)); };
    img.onerror = () => rej(new Error(`ui art failed: ${url}`));
    img.src = url;
  });
}
/** Mirror an image horizontally / vertically into a data URL (panel corners from the one top-left ornament). */
function mirrored(img: HTMLImageElement, fx: boolean, fy: boolean): string {
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const g = c.getContext('2d')!;
  g.translate(fx ? c.width : 0, fy ? c.height : 0); g.scale(fx ? -1 : 1, fy ? -1 : 1); g.drawImage(img, 0, 0);
  return `url("${c.toDataURL('image/png')}")`;
}

let ready: Promise<void> | null = null;
/** Set the CSS variables and preload every frame + spell icon. Idempotent; resolves when all have settled. */
export function preloadUiArt(): Promise<void> {
  if (ready) return ready;
  const root = document.documentElement, st = root.style, d = dir();
  st.setProperty('--art-slot', `url("${d}${FRAMES.slot}")`);
  st.setProperty('--art-card', `url("${d}${FRAMES.card}")`);
  st.setProperty('--art-portrait', `url("${d}${FRAMES.portrait}")`);
  st.setProperty('--art-divider', `url("${d}${FRAMES.divider}")`);
  st.setProperty('--art-plate', `url("${d}${FRAMES.plate}")`);
  const frames = Object.entries(FRAMES).map(([k, f]) => load(d + f).then((img) => [k, img] as const));
  const icons = [...SPELL_ART].filter(hasArt).map((id) => load(`${d}spell_${id}.webp`).catch(() => { broken.add(id); console.warn(`[ui] spell icon missing: ${id}`); }));
  ready = Promise.all([Promise.all(frames).then((list) => {
    const corner = list.find((e) => e[0] === 'corner')![1];
    st.setProperty('--art-orn-tl', mirrored(corner, false, false)); st.setProperty('--art-orn-tr', mirrored(corner, true, false));
    st.setProperty('--art-orn-bl', mirrored(corner, false, true)); st.setProperty('--art-orn-br', mirrored(corner, true, true));
    root.classList.add('ui-art');
  }).catch((e) => { console.warn('[ui] frame art unavailable, using the CSS fallback', e); root.classList.add('ui-noart'); }), Promise.all(icons)])
    .then(() => undefined);
  return ready;
}

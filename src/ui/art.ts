// Raster UI art (direction A, "세공 금선": thin gold filigree frames + painted spell icons), served from
// public/assets/ui/. One place lists what exists; everything else keeps its SVG glyph / CSS fallback.
//   - spell icons: SPELL_ART = the spell ids that have `spell_<id>.webp` in the manifest (256² opaque, subject inside the
//     central diamond; bake new ones with tools/ui/fit_diamond.py).
//   - frames: exposed to CSS as custom properties (--art-slot, --art-card, --art-portrait, --art-divider, --art-plate)
//     and the four mirrored panel corners (--art-orn-tl/tr/bl/br). `html.ui-art` is set once the frames are decoded;
//     `html.ui-noart` if any frame failed (CSS then keeps the old gradient / SVG language).
// Paths respect Vite's `base` (import.meta.env.BASE_URL); no external requests.

import UI_FILES from 'virtual:ui-art-manifest';
import { costumeIds, styles, type Outfit } from '../data/skins';

const BASE = import.meta.env.BASE_URL;
/** files actually present in public/assets/ui (read by the Vite plugin in vite.config.ts) */
const PRESENT = new Set(UI_FILES);
const dir = (): string => new URL(`${BASE}assets/ui/`, document.baseURI).href;

/** 실제 전시장 녹화본이 존재하는 마법만 재생한다. */
export function spellPreviewUrl(id: string): string | null {
  const file = `preview_${id}.webm`;
  return PRESENT.has(file) ? dir() + file : null;
}

const PLAYER_PORTRAITS = 'player_portraits.webp';
/** tools/capture/playerPortraits.mjs와 같은 순서로 후드·로브 또는 인형옷 한 칸을 고른다. */
export function playerPortraitImage({ Hood, Robe, costume }: Outfit): HTMLImageElement | null {
  if (!PRESENT.has(PLAYER_PORTRAITS)) return null;
  const columns = styles.length;
  const rows = styles.length + Math.ceil(costumeIds.length / columns);
  const suit = costume ? costumeIds.indexOf(costume) : -1;
  const col = suit >= 0 ? suit % columns : styles.indexOf(Robe);
  const row = suit >= 0 ? styles.length + Math.floor(suit / columns) : styles.indexOf(Hood);
  if (col < 0 || row < 0) return null;
  const img = new Image();
  img.alt = '';
  img.draggable = false;
  img.style.cssText = `position:absolute;width:${columns * 100}%;height:${rows * 100}%;left:${-col * 100}%;top:${-row * 100}%`;
  img.src = dir() + PLAYER_PORTRAITS;
  return img;
}

/** 도감을 열 때만 전투 모델의 촬영본을 가져온다. */
export function enemyPortraitUrl(id: string): string | null {
  const file = `enemy_${id}.webp`;
  return PRESENT.has(file) ? dir() + file : null;
}

/** Spell ids that have a painted icon: every `spell_<id>.webp` present in public/assets/ui (from the build-time manifest),
 *  so a new icon only needs its file — no list to maintain. */
export const SPELL_ART: ReadonlySet<string> = new Set(
  [...PRESENT].map((f) => /^spell_(.+)\.webp$/.exec(f)?.[1]).filter((id): id is string => !!id),
);
const hasArt = (id: string): boolean => SPELL_ART.has(id);
const FRAMES = {
  slot: 'slot_frame.png', card: 'card_frame.png', corner: 'corner_ornament.png', portrait: 'portrait_frame.png',
  divider: 'divider.png', plate: 'plate_texture.webp',
} as const;

/** ids whose raster failed to load (fall back to the SVG glyph from then on) */
const broken = new Set<string>();

// ── generic painted icons: `<prefix>_<id>.webp` (el, weather, time, family, role, pattern, poi, ui = transparent
//    192² emblems; passive, relic = 256² opaque diamond icons like spells). Any file present in the manifest is used;
//    a file that fails to load is marked broken and the caller's SVG glyph comes back.
const ART_PREFIXES = ['el', 'weather', 'time', 'family', 'role', 'pattern', 'poi', 'ui', 'passive', 'relic'] as const;
export type ArtPrefix = typeof ART_PREFIXES[number];
const ART_KEYS: ReadonlySet<string> = new Set(
  [...PRESENT].map((f) => /^([a-z]+)_(.+)\.webp$/.exec(f)).filter((m): m is RegExpExecArray => !!m && (ART_PREFIXES as readonly string[]).includes(m[1]))
    .map((m) => `${m[1]}_${m[2]}`),
);
const brokenArt = new Set<string>();
/** URL of the painted `<prefix>_<id>.webp`, or null (missing or failed to load → use the SVG glyph). */
export function artUrl(prefix: ArtPrefix, id: string): string | null {
  const k = `${prefix}_${id}`;
  return ART_KEYS.has(k) && !brokenArt.has(k) ? `${dir()}${k}.webp` : null;
}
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
  const icons = [...SPELL_ART].filter(hasArt).map((id) => load(`${d}spell_${id}.webp`).catch(() => { broken.add(id); console.warn(`[ui] spell icon missing: ${id}`); }))
    .concat([...ART_KEYS].map((k) => load(`${d}${k}.webp`).then(() => undefined).catch(() => { brokenArt.add(k); console.warn(`[ui] icon missing: ${k}`); })));
  if (PRESENT.has(PLAYER_PORTRAITS)) {
    icons.push(load(d + PLAYER_PORTRAITS).catch(() => { PRESENT.delete(PLAYER_PORTRAITS); }));
  }
  ready = Promise.all([Promise.all(frames).then((list) => {
    const corner = list.find((e) => e[0] === 'corner')![1];
    st.setProperty('--art-orn-tl', mirrored(corner, false, false)); st.setProperty('--art-orn-tr', mirrored(corner, true, false));
    st.setProperty('--art-orn-bl', mirrored(corner, false, true)); st.setProperty('--art-orn-br', mirrored(corner, true, true));
    root.classList.add('ui-art');
  }).catch((e) => { console.warn('[ui] frame art unavailable, using the CSS fallback', e); root.classList.add('ui-noart'); }), Promise.all(icons)])
    .then(() => undefined);
  return ready;
}

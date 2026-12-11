// Original inline-SVG icon set for ARCANE ASCENSION. Every icon is drawn in a 64×64 box as a filled silhouette with a
// thin dark outline (readable over the 3D scene) plus engraved inner detail and a soft highlight — the "engraved
// game icon" look. Colours: `o.color` = main (default currentColor), `o.accent` = secondary (elements default to
// their ELEMENTS colour). Functions return SVG strings; nothing here touches the DOM except iconImage().
import type { ElementId } from '../data/elements';
import { SPELLS, EVOLUTIONS } from '../data/spells/index';
import { elUi } from './dom';
import { spellArtUrl, artUrl, type ArtPrefix } from './art';

export interface IconOpts {
  size?: number;            // px or omitted → 100% (fills its container; CSS sizes it)
  color?: string;           // main stroke/fill, default 'currentColor'
  accent?: string;          // secondary colour, default derived
  cls?: string;             // extra class on <svg>
  title?: string;           // accessible title
  svg?: boolean;            // force the SVG glyph even when a painted raster icon exists
  small?: boolean;          // drawn at ~14–16 px: painted emblems that turn to mush there (SMALL_VECTOR) keep the SVG
}
export type UiIconName =
  | 'reroll' | 'banish' | 'skip' | 'catalyst' | 'shard' | 'timer' | 'kills' | 'lock' | 'check' | 'weak' | 'resist'
  | 'heart' | 'shield' | 'dash' | 'ultimate' | 'xp' | 'seal' | 'core' | 'instability' | 'pause' | 'settings' | 'codex'
  | 'monster' | 'records' | 'copy' | 'arrowLeft' | 'arrowRight' | 'close' | 'star' | 'swap' | 'skull' | 'eye' | 'question';
export type PatternId = 'projectile' | 'aoe' | 'beam' | 'chain' | 'zone' | 'line' | 'wave' | 'nova' | 'summon' | 'orbit' | 'aura';

// ── primitives ──────────────────────────────────────────────────────────────────────────────────────────────────
const DK = '#120a18';                 // engraving / outline ink
const W = '#ffffff';
const op = (v?: number, k = 'fill-opacity') => (v === undefined ? '' : ` ${k}="${v}"`);
/** Filled silhouette with a dark outline painted underneath. */
const S = (d: string, fill: string, o?: number) => `<path d="${d}" fill="${fill}"${op(o)} stroke="${DK}" stroke-width="2.2" stroke-linejoin="round" paint-order="stroke"/>`;
/** Plain fill. */
const F = (d: string, fill: string, o?: number) => `<path d="${d}" fill="${fill}"${op(o)}/>`;
/** Stroke line. */
const L = (d: string, stroke: string, w = 3, o?: number) => `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"${op(o, 'stroke-opacity')}/>`;
/** Outlined stroke (dark halo under a coloured stroke). */
const LS = (d: string, stroke: string, w = 3.2) => L(d, DK, w + 2.4) + L(d, stroke, w);
/** Engraved detail line. */
const E = (d: string, w = 2.2) => L(d, DK, w, 0.6);
/** Highlight sheen. */
const H = (d: string, o = 0.32) => F(d, W, o);
const Ci = (cx: number, cy: number, r: number, fill: string, o?: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${op(o)}/>`;
const CS = (cx: number, cy: number, r: number, fill: string, o?: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"${op(o)} stroke="${DK}" stroke-width="2.2" paint-order="stroke"/>`;
const Ring = (cx: number, cy: number, r: number, stroke: string, w = 3, o?: number) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${stroke}" stroke-width="${w}"${op(o, 'stroke-opacity')}/>`;
const G = (t: string, inner: string) => `<g transform="${t}">${inner}</g>`;
/** Place a 64-box drawing centred at (cx,cy) with scale s. */
const fit = (inner: string, cx: number, cy: number, s: number) => G(`translate(${cx} ${cy}) scale(${s}) translate(-32 -32)`, inner);
const poly = (...p: number[]) => { let d = ''; for (let i = 0; i < p.length; i += 2) d += (i ? 'L' : 'M') + p[i].toFixed(1) + ' ' + p[i + 1].toFixed(1); return d + 'Z'; };
/** Diamond centred at (x,y), half-size r. */
const dia = (x: number, y: number, r: number, ry = r) => poly(x, y - ry, x + r, y, x, y + ry, x - r, y);
/** n radial rays as long diamonds between r1 and r2. */
function rays(n: number, r1: number, r2: number, w: number, fill: string, rot = 0, cx = 32, cy = 32): string {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a), m = (r1 + r2) / 2;
    s += S(poly(cx + c * r1, cy + sn * r1, cx + c * m - sn * w, cy + sn * m + c * w, cx + c * r2, cy + sn * r2, cx + c * m + sn * w, cy + sn * m - c * w), fill);
  }
  return s;
}
function star(cx: number, cy: number, n: number, r1: number, r2: number, rot = -Math.PI / 2): string {
  const p: number[] = [];
  for (let i = 0; i < n * 2; i++) { const a = rot + (i / (n * 2)) * Math.PI * 2, r = i % 2 ? r2 : r1; p.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return poly(...p);
}
/** Long shard from base (x1,y1) to tip (x2,y2). */
function lance(x1: number, y1: number, x2: number, y2: number, w: number): string {
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy), nx = -dy / len * w, ny = dx / len * w;
  const mx = x1 + dx * 0.28, my = y1 + dy * 0.28;
  return poly(x1, y1, mx + nx, my + ny, x2, y2, mx - nx, my - ny);
}

function wrap(inner: string, o: IconOpts = {}, extraCls = ''): string {
  const sz = o.size ? ` width="${o.size}" height="${o.size}"` : '';
  const t = o.title ? `<title>${o.title}</title>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"${sz} class="icon ${extraCls} ${o.cls ?? ''}" role="img" aria-hidden="${o.title ? 'false' : 'true'}" fill="none">${t}${inner}</svg>`;
}
const main = (o?: IconOpts) => o?.color ?? 'currentColor';
/** Painted transparent emblem (`<prefix>_<id>.webp`) wrapped in the same 64-box <svg> as the vector glyphs, so every
 *  container that sizes `svg` sizes it identically; null when there is no file (or `o.svg` forces the vector glyph). */
/** Painted emblems that read badly at ~16 px (checked on a 14/16/20 px sheet): the vector glyph is used when o.small. */
const SMALL_VECTOR = new Set(['family_rift', 'time_eclipse', 'ui_instability']);
function emblem(prefix: ArtPrefix, id: string, o: IconOpts | undefined, extraCls: string): string | null {
  if (o?.svg || (o?.small && SMALL_VECTOR.has(`${prefix}_${id}`))) return null;
  const url = artUrl(prefix, id);
  return url ? wrap(`<image href="${url}" x="0" y="0" width="64" height="64" preserveAspectRatio="xMidYMid meet"/>`, o, `${extraCls} icon-art`) : null;
}
/** Painted opaque diamond icon (passive_ / relic_), the same <img class="ico-art"> treatment as painted spell icons:
 *  the container crops it to the diamond and lays the slot frame over it. Only without an explicit pixel size. */
function diamondArt(prefix: ArtPrefix, id: string, o: IconOpts | undefined): string | null {
  if (o?.svg || o?.size) return null;
  const url = artUrl(prefix, id);
  return url ? `<img class="ico-art ico-${prefix}" src="${url}" alt="" draggable="false" decoding="async">` : null;
}

// ── shared shapes ───────────────────────────────────────────────────────────────────────────────────────────────
const HEART = 'M32 56 C20 46 8 38 8 24 C8 15 15 9 22 9 C27 9 30 12 32 16 C34 12 37 9 42 9 C49 9 56 15 56 24 C56 38 44 46 32 56 Z';
const SHIELD = 'M32 5 L54 12 C54 32 48 48 32 59 C16 48 10 32 10 12 Z';
const CROWN = 'M8 46 L6 18 L19 30 L32 10 L45 30 L58 18 L56 46 Z';
const HOURGLASS = 'M16 6 H48 V11 C48 22 37 27 37 32 C37 37 48 42 48 53 V58 H16 V53 C16 42 27 37 27 32 C27 27 16 22 16 11 Z';
const CRYSTAL = 'M32 4 L46 18 L42 52 L32 60 L22 52 L18 18 Z';
const CHALICE = 'M12 10 H52 C52 26 44 34 36 36 V48 C42 49 46 52 46 56 H18 C18 52 22 49 28 48 V36 C20 34 12 26 12 10 Z';
const BOOK = 'M6 12 C14 9 24 9 32 14 C40 9 50 9 58 12 V54 C50 51 40 51 32 56 C24 51 14 51 6 54 Z';
const CHEST = 'M8 30 H56 V54 H8 Z M8 28 C8 16 18 12 32 12 C46 12 56 16 56 28 Z';
const ALTAR = 'M14 58 H50 V52 H44 V36 H50 V30 H14 V36 H20 V52 H14 Z';
const TABLET = 'M14 60 V16 C14 9 22 5 32 5 C42 5 50 9 50 16 V60 Z';
const MOON = 'M33.4 10.3 A22 22 0 1 0 49.4 42.3 A18 18 0 1 1 33.4 10.3 Z';

// ── elements ────────────────────────────────────────────────────────────────────────────────────────────────────
const ELEMENT_GLYPH: Record<ElementId, (a: string) => string> = {
  fire: (a) =>
    S('M32 5 C37 16 49 22 49 38 C49 50 41 58 32 58 C23 58 15 50 15 39 C15 31 20 26 24 19 C25 26 28 30 31 31 C30 22 29 13 32 5 Z', a) +
    H('M32 33 C36 38 40 42 39 48 C38 53 35 55 32 55 C28 55 25 52 25 47 C25 42 29 39 32 33 Z', 0.5) +
    E('M22 40 C22 46 25 50 29 52'),
  water: (a) =>
    S('M32 5 C38 17 49 27 49 40 C49 51 41 58 32 58 C23 58 15 51 15 40 C15 27 26 17 32 5 Z', a) +
    E('M19 43 C23 39 27 39 31 43 S39 47 45 43') + E('M23 50 C26 48 29 48 32 50 S38 52 41 50', 1.8) +
    L('M23 35 C23 29 26 24 29 20', W, 2.6, 0.5),
  ice: (a) =>
    S(poly(32, 4, 45, 16, 45, 47, 32, 60, 19, 47, 19, 16), a) +
    H(poly(19, 16, 32, 25, 32, 40, 19, 47), 0.3) +
    E('M32 4 V25 M19 16 L32 25 L45 16 M19 47 L32 40 L45 47 M32 40 V60'),
  lightning: (a) =>
    S(poly(37, 3, 17, 35, 29, 35, 22, 61, 47, 25, 35, 25, 43, 3), a) +
    H(poly(37, 3, 43, 3, 35, 25, 30, 25), 0.45) + E('M29 35 L33 30', 1.8) +
    LS('M41 25 L52 14', a, 2.4),
  poison: (a) =>
    S('M28 8 C33 19 43 27 43 39 C43 48 37 55 28 55 C19 55 13 48 13 39 C13 27 23 19 28 8 Z', a) +
    CS(48, 17, 6, a) + CS(53, 32, 4, a) + CS(46, 47, 3, a) +
    E('M22 40 a5 5 0 1 0 10 0 a5 5 0 1 0 -10 0') + Ci(46, 15, 2, W, 0.5) + L('M20 32 C20 27 22 23 25 19', W, 2.4, 0.45),
  wind: (a) =>
    LS('M6 22 H36 C45 22 47 11 39 9 C33 8 31 14 35 17', a, 4) +
    LS('M6 34 H46 C55 34 57 47 48 49 C42 50 40 44 44 42', a, 4) +
    LS('M14 46 H30', a, 3.6) + LS('M16 12 H26', a, 3),
  earth: (a) =>
    S(poly(9, 54, 19, 22, 34, 9, 49, 20, 57, 54), a) +
    H(poly(19, 22, 34, 9, 30, 27), 0.35) +
    E('M34 9 L30 27 L38 35 L33 54 M30 27 L19 35') + S('M4 58 H60 V60 H4 Z', a, 0.8),
  light: (a) =>
    rays(8, 15, 30, 3.6, a, -Math.PI / 2) + rays(8, 14, 21, 2.4, a, -Math.PI / 2 + Math.PI / 8) +
    CS(32, 32, 11, a) + Ring(32, 32, 6, DK, 2, 0.55) + Ci(29, 29, 3, W, 0.55),
  dark: (a) =>
    S(MOON, a) + F('M8 32 Q17 24 26 32 Q17 40 8 32 Z', DK) + Ci(17, 32, 2.6, a) + Ci(17, 32, 1, W, 0.8) +
    LS('M24 53 C22 59 15 60 12 55', a, 2.6) + LS('M40 50 C44 56 50 56 52 52', a, 2.2),
  gravity: (a) =>
    G('rotate(-25 32 32)', LS('M7 32 A25 9 0 0 1 57 32', a, 3.2)) +
    CS(32, 32, 11, a) + E('M24 30 A9 9 0 0 1 40 30') + Ci(28, 28, 3, W, 0.5) +
    G('rotate(-25 32 32)', LS('M7 32 A25 9 0 0 0 57 32', a, 3.2) + CS(57, 32, 3.5, a)),
};
/** Raw inner SVG (no wrapper) of an element glyph, coloured `accent` (defaults to the element's UI colour). */
export function elementGlyphPath(e: ElementId, accent?: string): string { return (ELEMENT_GLYPH[e] ?? ELEMENT_GLYPH.light)(accent ?? elUi(e)); }
export function elementIcon(e: ElementId, o?: IconOpts): string { return emblem('el', e, o, `el-${e}`) ?? wrap(elementGlyphPath(e, o?.accent ?? o?.color), o, `el-${e}`); }

// ── base spells ─────────────────────────────────────────────────────────────────────────────────────────────────
const BASE_SPELL: Record<string, { el: ElementId; draw: (a: string) => string }> = {
  fireball: { el: 'fire', draw: (a) =>
    S('M33 29 C25 37 14 42 5 58 C15 52 22 50 29 48 C24 53 22 56 21 59 C31 53 39 46 42 36 Z', a, 0.85) +
    CS(41, 23, 13, a) + Ci(45, 19, 5, W, 0.5) + E('M30 20 C29 27 32 33 38 35') +
    S(dia(14, 30, 2.5, 4), a) + S(dia(24, 56, 2, 3), a) },
  tidalWave: { el: 'water', draw: (a) =>
    S('M4 51 C11 50 15 44 18 36 C23 21 36 11 49 14 C58 16 61 26 55 31 C51 35 44 32 46 26 C39 26 34 32 34 40 C34 46 39 50 46 50 L60 50 L60 58 L4 58 Z', a) +
    L('M20 34 C25 22 35 16 46 17', W, 2.6, 0.5) + E('M38 40 C38 45 42 47 47 47') + E('M8 54 H56', 1.8) +
    CS(57, 40, 2.5, a) + CS(52, 44, 1.8, a) },
  frostLances: { el: 'ice', draw: (a) =>
    S(lance(24, 58, 8, 12, 6), a) + E('M24 58 L9 12', 1.6) +
    S(lance(40, 58, 56, 12, 6), a) + E('M40 58 L55 12', 1.6) +
    S(lance(32, 61, 32, 3, 8), a) + H(poly(32, 61, 24, 44.8, 32, 3), 0.35) + E('M32 61 V3', 1.8) },
  chainLightning: { el: 'lightning', draw: (a) =>
    L('M9 51 L20 36 L16 33 L30 17 L34 31 L39 27 L55 43', DK, 8) + L('M9 51 L20 36 L16 33 L30 17 L34 31 L39 27 L55 43', a, 5) +
    L('M9 51 L20 36 L16 33 L30 17 L34 31 L39 27 L55 43', W, 1.6, 0.8) +
    S(dia(9, 51, 5), a) + S(dia(30, 17, 5), a) + S(dia(55, 43, 5), a) + L('M34 31 L36 40 L32 46', a, 2.2) },
  miasma: { el: 'poison', draw: (a) =>
    S('M10 50 C5 50 3 45 6 41 C3 35 9 30 15 32 C16 25 24 22 29 27 C32 20 42 20 44 28 C50 26 56 31 54 37 C59 39 59 48 53 50 Z', a, 0.92) +
    E('M14 42 a4 4 0 1 0 8 0 a4 4 0 1 0 -8 0') + E('M32 38 a3 3 0 1 0 6 0 a3 3 0 1 0 -6 0') + E('M42 45 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0') +
    G('rotate(28 44 13)', S('M41 2 H48 V8 C53 10 55 14 53 19 C51 23 38 23 36 19 C34 14 36 10 41 8 Z', a) + F('M40 5 H49 V8 H40 Z', DK, 0.7) + H('M38 17 C38 14 40 12 42 11', 0.5)) +
    CS(18, 57, 2.4, a) + CS(30, 59, 1.8, a) },
  galeBlades: { el: 'wind', draw: (a) => {
    const blade = S('M30 29 C30 15 42 5 59 5 C47 11 41 21 39 33 Z', a) + H('M33 25 C35 16 43 9 53 7 C44 12 39 19 37 27 Z', 0.4);
    return blade + G('rotate(180 32 32)', blade) + CS(32, 32, 5, a) + Ring(32, 32, 2, DK, 1.6, 0.6) +
      L('M10 18 A26 26 0 0 1 18 10', a, 2.4, 0.7) + L('M54 46 A26 26 0 0 1 46 54', a, 2.4, 0.7);
  } },
  stoneSpires: { el: 'earth', draw: (a) =>
    S(poly(6, 56, 15, 28, 23, 56), a) + S(poly(41, 56, 50, 24, 58, 56), a) +
    S(poly(18, 56, 32, 6, 46, 56), a) + H(poly(18, 56, 32, 6, 30, 56), 0.3) +
    E('M32 6 L35 24 L30 34 L34 48') + E('M15 28 L17 42', 1.8) + E('M50 24 L48 40', 1.8) +
    S('M3 55 H61 V60 H3 Z', a, 0.75) + S(dia(12, 50, 2.5), a) + S(dia(54, 49, 2), a) },
  prismRay: { el: 'light', draw: (a) =>
    S(poly(28, 30, 61, 19, 61, 45, 28, 35), a, 0.9) + L('M30 32.5 L61 32', W, 2, 0.8) + E('M40 30 L61 26 M40 35 L61 39', 1.4) +
    L('M2 31 L16 32', a, 2.4) + S(poly(7, 48, 21, 16, 35, 48), W, 0.18) + LS(poly(7, 48, 21, 16, 35, 48), a, 2.6) +
    L('M21 16 L21 48', a, 1.6, 0.6) },
  umbralField: { el: 'dark', draw: (a) =>
    `<ellipse cx="32" cy="47" rx="27" ry="10" fill="${a}" fill-opacity=".35" stroke="${DK}" stroke-width="4.4"/>` +
    `<ellipse cx="32" cy="47" rx="27" ry="10" fill="none" stroke="${a}" stroke-width="2.6"/>` +
    `<ellipse cx="32" cy="47" rx="15" ry="5.5" fill="none" stroke="${a}" stroke-width="1.8" stroke-dasharray="4 3"/>` +
    S('M19 47 C15 36 24 30 19 19 C29 27 27 36 26 47 Z', a) + S('M33 46 C31 31 40 25 36 8 C48 20 44 33 41 46 Z', a) +
    S('M45 45 C45 39 51 35 49 28 C56 34 54 40 52 46 Z', a) + Ci(37, 30, 1.8, W, 0.8) + Ci(22, 33, 1.4, W, 0.7) },
  gravityWell: { el: 'gravity', draw: (a) => {
    const arm = 'M32 5 C50 5 59 19 57 32 C55 46 41 53 30 49 C20 45 20 33 28 29 C34 26 40 31 37 37';
    return LS(arm, a, 3.8) + G('rotate(180 32 32)', LS(arm, a, 3.8)) + CS(32, 32, 7, DK) + Ring(32, 32, 7, a, 2.2) + Ci(32, 32, 2.4, a);
  } },
};
const BASE_BY_ELEMENT: Record<ElementId, string> = {
  fire: 'fireball', water: 'tidalWave', ice: 'frostLances', lightning: 'chainLightning', poison: 'miasma',
  wind: 'galeBlades', earth: 'stoneSpires', light: 'prismRay', dark: 'umbralField', gravity: 'gravityWell',
};

// ── catalogue tables (used by the codex) ────────────────────────────────────────────────────────────────────────
export const EVOLUTION_ELEMENT: Record<string, { element: ElementId; tier: 1 | 2 }> = {
  hellfire: { element: 'fire', tier: 1 }, supernova: { element: 'fire', tier: 2 },
  greatTsunami: { element: 'water', tier: 1 }, abyssalMaelstrom: { element: 'water', tier: 2 },
  glacierLances: { element: 'ice', tier: 1 }, eternalGlacier: { element: 'ice', tier: 2 },
  arcLash: { element: 'lightning', tier: 1 }, divineRetribution: { element: 'lightning', tier: 2 },
  plagueSpores: { element: 'poison', tier: 1 }, gardenOfDecay: { element: 'poison', tier: 2 },
  eyeOfStorm: { element: 'wind', tier: 1 }, skyrend: { element: 'wind', tier: 2 },
  tectonicShift: { element: 'earth', tier: 1 }, titansSpine: { element: 'earth', tier: 2 },
  sanctumPrisms: { element: 'light', tier: 1 }, lightOfGenesis: { element: 'light', tier: 2 },
  voidVeil: { element: 'dark', tier: 1 }, endlessNight: { element: 'dark', tier: 2 },
  singularity: { element: 'gravity', tier: 1 }, gravitationalCollapse: { element: 'gravity', tier: 2 },
};
/** The 45 fusions (SPELL_DATABASE §3.0), elements ordered by ELEMENTS index. */
export const FUSION_PAIRS: Record<string, [ElementId, ElementId]> = {
  infernoTornado: ['fire', 'wind'], stormDeluge: ['water', 'lightning'], whiteout: ['ice', 'wind'], plagueFlood: ['water', 'poison'],
  magmaEruption: ['fire', 'earth'], emSingularity: ['lightning', 'gravity'], crystalGlacier: ['ice', 'earth'], artificialSun: ['light', 'gravity'],
  eventHorizon: ['dark', 'gravity'], venomHurricane: ['poison', 'wind'], thermalShock: ['fire', 'ice'], eclipse: ['light', 'dark'],
  plasmaOrb: ['fire', 'lightning'], steamGeyser: ['fire', 'water'], meteorFall: ['fire', 'gravity'], solarFocus: ['fire', 'light'],
  blackFlame: ['fire', 'dark'], blazingBile: ['fire', 'poison'], abyssGate: ['water', 'dark'], crystalConductor: ['ice', 'lightning'],
  stasisHex: ['ice', 'dark'], auroraVeil: ['ice', 'light'], thunderDiscs: ['lightning', 'wind'], flashRail: ['lightning', 'light'],
  thunderRavens: ['lightning', 'dark'], fungalColony: ['poison', 'earth'], sinkhole: ['earth', 'gravity'], frozenTide: ['water', 'ice'],
  waterspout: ['water', 'wind'], mudGolem: ['water', 'earth'], rainbowLens: ['water', 'light'], tidalLock: ['water', 'gravity'],
  rimeSkimmer: ['ice', 'poison'], cometOrbit: ['ice', 'gravity'], toxicCurrent: ['lightning', 'poison'], telluricSurge: ['lightning', 'earth'],
  toxicRadiance: ['poison', 'light'], plagueThralls: ['poison', 'dark'], toxicCondensate: ['poison', 'gravity'], duneWake: ['wind', 'earth'],
  mirage: ['wind', 'light'], wailingGale: ['wind', 'dark'], vacuumCorridor: ['wind', 'gravity'], sanctuaryMonolith: ['earth', 'light'],
  graveGrasp: ['earth', 'dark'],
};
export const LEGENDARY_ELEMENTS: Record<string, ElementId[]> = {
  kalpaFirestorm: ['fire', 'wind', 'earth'], judgmentTyphoon: ['water', 'lightning', 'wind'], blackSun: ['light', 'dark', 'gravity'],
  crystalCathedral: ['ice', 'earth', 'light'], bigBang: ['light', 'gravity', 'fire'], seaOfTheDead: ['water', 'poison', 'dark'],
  endlessWinter: ['ice', 'wind', 'water'], magnetar: ['lightning', 'gravity', 'ice'],
};

// ── spell compositions ──────────────────────────────────────────────────────────────────────────────────────────
const GOLD = '#e8c77e', GOLD_HI = '#fff0c0';
function evolutionFrame(tier: 1 | 2, a: string, gold: string): string {
  let s = '';
  if (tier === 2) s += rays(8, 22, 31, 2.6, a, -Math.PI / 2 + Math.PI / 8);
  s += `<path d="${dia(32, 32, 28)}" fill="${DK}" fill-opacity=".55" stroke="${DK}" stroke-width="5"/>`;
  s += L(dia(32, 32, 28), gold, 2.4) + L(dia(32, 32, 23.5), a, 1.6, 0.8);
  // corner jewels + side filigree
  s += S(dia(32, 4, 3.4), GOLD_HI) + S(dia(32, 60, 3.4), GOLD_HI) + S(dia(4, 32, 3), gold) + S(dia(60, 32, 3), gold);
  s += L('M18 12 C14 14 12 18 12 18 M46 12 C50 14 52 18 52 18 M18 52 C14 50 12 46 12 46 M46 52 C50 50 52 46 52 46', gold, 1.8, 0.85);
  if (tier === 2) s += S('M22 6 L25 -1 L29 4 L32 -4 L35 4 L39 -1 L42 6 Z', GOLD_HI);
  return s;
}
export function evolutionIcon(e: ElementId, tier: 1 | 2, o?: IconOpts): string {
  const a = o?.accent ?? elUi(e);
  const base = BASE_SPELL[BASE_BY_ELEMENT[e]];
  const gold = o?.color && o.color !== 'currentColor' ? o.color : GOLD;
  return wrap(evolutionFrame(tier, a, gold) + fit(base.draw(a), 32, 32, tier === 2 ? 0.6 : 0.64), o, `spell-evo tier-${tier}`);
}
export function fusionIcon(a: ElementId, b: ElementId, o?: IconOpts): string {
  const ca = elUi(a), cb = elUi(b);
  // Halves share an interlocking zig-zag seam from top to bottom.
  const leftD = 'M32 3 L28 17 L36 25 L28 33 L36 41 L28 49 L32 61 L3 32 Z';
  const rightD = 'M32 3 L28 17 L36 25 L28 33 L36 41 L28 49 L32 61 L61 32 Z';
  const gold = o?.color && o.color !== 'currentColor' ? o.color : GOLD;
  return wrap(
    `<path d="${dia(32, 32, 29)}" fill="${DK}" fill-opacity=".6"/>` +
    F(leftD, ca, 0.2) + F(rightD, cb, 0.2) +
    fit(elementGlyphPath(a, ca), 18.5, 32, 0.46) + fit(elementGlyphPath(b, cb), 45.5, 32, 0.46) +
    L('M32 3 L28 17 L36 25 L28 33 L36 41 L28 49 L32 61', DK, 4.4) + L('M32 3 L28 17 L36 25 L28 33 L36 41 L28 49 L32 61', GOLD_HI, 1.8) +
    L('M32 3 L3 32 L32 61', DK, 4.6) + L('M32 3 L61 32 L32 61', DK, 4.6) +
    L('M32 3 L3 32 L32 61', ca, 2.6) + L('M32 3 L61 32 L32 61', cb, 2.6) +
    S(dia(32, 3.5, 3), gold) + S(dia(32, 60.5, 3), gold),
    o, 'spell-fuse');
}
export function legendaryIcon(elements: ElementId[], o?: IconOpts): string {
  const gold = o?.color && o.color !== 'currentColor' ? o.color : '#ffc65a';
  let s = `<path d="${star(32, 32, 8, 31, 22)}" fill="${DK}" fill-opacity=".7" stroke="${DK}" stroke-width="4.4" stroke-linejoin="round"/>`;
  s += L(star(32, 32, 8, 31, 22), gold, 2.2) + Ring(32, 32, 19, gold, 1.4, 0.7);
  const els = elements.slice(0, 3);
  els.forEach((e, i) => {
    const ang = -Math.PI / 2 + (i / els.length) * Math.PI * 2;
    s += fit(elementGlyphPath(e), 32 + Math.cos(ang) * 10.5, 32 + Math.sin(ang) * 10.5, 0.32);
  });
  s += S(dia(32, 32, 2.6), GOLD_HI);
  return wrap(s, o, 'spell-legend');
}
/** Undiscovered: a '?' that sits wholly inside the inner diamond with a clear margin (|dx| + |dy| <= 17 incl. stroke,
 *  the outline is at 27), so the outline never runs through the glyph at any size. */
function unknownGlyph(c: string): string {
  return `<path d="${dia(32, 32, 27)}" fill="${DK}" fill-opacity=".5"/>` + L(dia(32, 32, 27), c, 2.4, 0.7) +
    L('M26.6 24.4 C26.6 20 29.2 17.4 32.4 17.4 C35.8 17.4 38.2 19.8 38.2 23 C38.2 27.4 32.4 28.4 32.4 33.2 V35.4', c, 3.8) + Ci(32.4, 41.6, 2.5, c);
}
/** Any spell id (base, evolved, fused, legendary). Falls back to element glyph composition from data. */
// emberPilgrim's rapid starter shares the fireball glyph (TODO: its own small-ember glyph)
BASE_SPELL.emberBolt = BASE_SPELL.fireball;

export function spellIcon(id: string, o?: IconOpts): string {
  // painted raster icon (direction A) when one exists; the container's CSS sizes it and crops it to the diamond
  const art = !o?.svg && !o?.size ? spellArtUrl(id) : null;
  if (art) return `<img class="ico-art" src="${art}" alt="" draggable="false" decoding="async">`;
  const base = BASE_SPELL[id];
  if (base) return wrap(base.draw(o?.accent ?? elUi(base.el)), o, `spell-base el-${base.el}`);
  const evo = EVOLUTION_ELEMENT[id];
  if (evo) return evolutionIcon(evo.element, evo.tier, o);
  const fu = FUSION_PAIRS[id];
  if (fu) return fusionIcon(fu[0], fu[1], o);
  const lg = LEGENDARY_ELEMENTS[id];
  if (lg) return legendaryIcon(lg, o);
  const def = SPELLS[id];
  if (def) {
    if ((def.tier === 1 || def.tier === 2) && def.elements[0]) return evolutionIcon(def.elements[0], def.tier, o);
    if (def.tier === 3 && def.elements.length >= 2) return fusionIcon(def.elements[0], def.elements[1], o);
    if (def.tier === 4) return legendaryIcon(def.elements, o);
    if (def.elements[0]) return elementIcon(def.elements[0], o);
  }
  return wrap(unknownGlyph(main(o)), o, 'spell-unknown');
}

// ── passives ────────────────────────────────────────────────────────────────────────────────────────────────────
type Draw = (c: string, a: string) => string;
const GLYPH: Record<string, Draw> = {
  hourglass: (c, a) => S(HOURGLASS, c) + F(poly(22, 12, 42, 12, 32, 28), a, 0.9) + F(poly(24, 54, 40, 54, 32, 45), a, 0.9) + E('M16 11 H48 M16 53 H48') + H('M19 13 C21 20 26 24 28 27', 0.4),
  heart: (c, a) => S(HEART, c) + F('M14 22 C14 16 18 13 22 13 C18 16 17 19 17 24 Z', W, 0.45) + E('M40 44 C46 39 50 33 50 26', 2),
  shield: (c, a) => S(SHIELD, c) + F('M32 12 L46 16.5 C46 31 42 42 32 50 Z', a, 0.55) + E('M32 12 V50 M18 26 H46', 2) + H('M16 15 L30 10.5 V20 L17 23 Z', 0.3),
  crown: (c, a) => S(CROWN, c) + S('M8 46 H56 V54 H8 Z', c) + S(dia(32, 50, 3), a) + S(dia(18, 50, 2.2), a) + S(dia(46, 50, 2.2), a) + Ci(6, 17, 3, a) + Ci(58, 17, 3, a) + Ci(32, 9, 3.2, a),
  crystal: (c, a) => S(CRYSTAL, c) + F(poly(32, 4, 46, 18, 32, 24, 18, 18), a, 0.65) + E('M18 18 L32 24 L46 18 M32 24 L32 60') + H(poly(18, 18, 32, 24, 28, 54, 22, 52), 0.25),
  chalice: (c, a) => S(CHALICE, c) + F('M15 13 H49 C48 22 42 28 32 29 C22 28 16 22 15 13 Z', a, 0.9) + E('M28 40 H36') + H('M18 15 C19 20 22 24 26 26', 0.35),
  book: (c, a) => S(BOOK, c) + E('M32 14 V56') + E('M12 20 C18 18 24 18 28 20 M12 28 C18 26 24 26 28 28 M36 20 C40 18 46 18 52 20') + S(dia(44, 34, 5), a),
  ring: (c, a) => Ring(32, 32, 20, DK, 9) + Ring(32, 32, 20, c, 5) + E('M14 26 A20 20 0 0 1 26 13', 1.6) + S(dia(32, 12, 6), a),
  eye: (c, a) => S('M4 32 C14 16 50 16 60 32 C50 48 14 48 4 32 Z', c) + CS(32, 32, 10, a) + Ci(32, 32, 4, DK) + Ci(29, 29, 2, W, 0.7),
};

const PASSIVE: Record<string, Draw> = {
  arcaneHaste: (c, a) => fit(GLYPH.hourglass(c, a), 36, 32, 0.9) + L('M3 22 H13 M1 32 H13 M3 42 H13', a, 3),
  expansion: (c, a) => S(dia(32, 32, 9), a) + [0, 1, 2, 3].map(i => G(`rotate(${i * 90} 32 32)`, S(poly(32, 3, 41, 13, 35, 13, 35, 19, 29, 19, 29, 13, 23, 13), c))).join('') + L(dia(32, 32, 16), c, 1.8, 0.6),
  persistence: (c, a) => Ring(32, 32, 23, DK, 9) + Ring(32, 32, 23, c, 5) + [0, 1, 2, 3, 4, 5, 6, 7].map(i => G(`rotate(${i * 45} 32 32)`, F('M31 4 H33 V10 H31 Z', DK))).join('') + LS('M32 32 V17 M32 32 L42 38', a, 3.4) + CS(32, 32, 3.4, a),
  multicast: (c, a) => [[-24, 0.82], [0, 1], [24, 0.82]].map(([r, s]) => G(`rotate(${r} 32 60)`, S(lance(32, 58, 32, 10 + (1 - s) * 30, 6), c) + L('M32 58 V' + (36 + (1 - s) * 20), a, 2, 0.8))).join(''),
  amplifier: (c, a) => fit(GLYPH.crystal(c, a), 32, 38, 0.72) + LS('M18 16 L32 4 L46 16', a, 3.6) + LS('M22 24 L32 15 L42 24', a, 3),
  resonantChain: (c, a) => G('rotate(-35 32 32)', `<ellipse cx="20" cy="32" rx="13" ry="8" fill="none" stroke="${DK}" stroke-width="8"/><ellipse cx="20" cy="32" rx="13" ry="8" fill="none" stroke="${c}" stroke-width="4.4"/>` +
    `<ellipse cx="44" cy="32" rx="13" ry="8" fill="none" stroke="${DK}" stroke-width="8"/><ellipse cx="44" cy="32" rx="13" ry="8" fill="none" stroke="${a}" stroke-width="4.4"/>` + L('M28 26.5 A13 8 0 0 1 33 32', c, 4.4)),
  reactionCatalyst: (c, a) => G('rotate(-35 18 38)', S('M18 18 C22 27 28 32 28 40 C28 46 24 50 18 50 C12 50 8 46 8 40 C8 32 14 27 18 18 Z', c)) +
    G('rotate(35 46 38)', S('M46 18 C50 27 56 32 56 40 C56 46 52 50 46 50 C40 50 36 46 36 40 C36 32 42 27 46 18 Z', a)) + S(star(32, 20, 4, 12, 4), GOLD_HI),
  swiftstep: (c, a) => S('M6 46 C16 30 30 16 58 8 C50 14 46 18 44 22 C50 21 54 22 56 24 C48 28 42 30 36 32 C42 33 46 34 48 36 C38 42 26 46 6 46 Z', c) + E('M14 42 C26 34 38 24 50 14') + L('M4 54 H22 M10 60 H26', a, 3),
  ward: (c, a) => GLYPH.shield(c, a),
  lodestone: (c, a) => LS('M14 10 V30 C14 42 22 50 32 50 C42 50 50 42 50 30 V10', c, 8) + F('M10 6 H18 V14 H10 Z M46 6 H54 V14 H46 Z', a) + S(dia(32, 30, 4), a) + S(dia(22, 58, 2.6), a) + S(dia(42, 58, 2.6), a),
  vitality: (c, a) => GLYPH.heart(c, a) + S('M29 24 H35 V30 H41 V36 H35 V42 H29 V36 H23 V30 H29 Z', a),
  // casting model v2: 마력 순환 (chalice of mana with a return stroke) · 자동 술식 (spellbook with a turning diamond)
  manaFlow: (c, a) => fit(GLYPH.chalice(c, a), 32, 30, 0.85) + LS('M8 40 C4 52 18 60 32 60 C46 60 60 52 56 40', a, 3),
  autoCast: (c, a) => fit(GLYPH.book(c, a), 32, 36, 0.85) + LS('M14 12 A24 24 0 0 1 50 12', a, 3) + S(poly(50, 4, 56, 13, 46, 15), a),
  deadeye: (c, a) => Ring(32, 32, 20, DK, 7) + Ring(32, 32, 20, c, 3.4) + LS('M32 2 V16 M32 48 V62 M2 32 H16 M48 32 H62', c, 3.2) + S(dia(32, 32, 7), a) + Ci(30, 30, 1.8, W, 0.7),
};
export function passiveIcon(id: string, o?: IconOpts): string {
  const art = diamondArt('passive', id, o);
  if (art) return art;
  const c = main(o), a = o?.accent ?? GOLD_HI;
  const d = PASSIVE[id];
  return wrap(d ? d(c, a) : GLYPH.ring(c, a), o, 'passive');
}

// ── relics ──────────────────────────────────────────────────────────────────────────────────────────────────────
const CURSED_ACCENT = '#c04cff';
const RELIC: Record<string, Draw> = {
  fourthCard: (c, a) => [-24, -8, 8, 24].map((r, i) => G(`rotate(${r} 32 58)`, S('M22 10 H42 V46 H22 Z', i === 3 ? a : c) + E('M26 16 H38', 1.6))).join(''),
  emberHeart: (c, a) => GLYPH.heart(c, a) + fit(elementGlyphPath('fire', a), 32, 30, 0.4),
  stormEye: (c, a) => GLYPH.eye(c, a) + LS('M44 4 L36 18 L42 18 L34 30', a, 2.6),
  frostCrown: (c, a) => GLYPH.crown(c, a) + S(lance(32, 22, 32, 2, 3.5), a) + S(lance(19, 28, 14, 10, 2.6), a) + S(lance(45, 28, 50, 10, 2.6), a),
  voidChalice: (c, a) => GLYPH.chalice(c, a) + Ci(32, 20, 4, DK),
  dashBoots: (c, a) => S('M20 6 H36 V34 L52 40 C57 42 58 46 58 50 V54 H14 V40 C14 32 20 28 20 20 Z', c) + E('M20 18 H36 M16 46 H58') + L('M2 30 H12 M4 38 H12 M2 46 H10', a, 3) + S(dia(28, 12, 3), a),
  balanceScales: (c, a) => LS('M32 8 V54 M20 56 H44 M10 16 H54', c, 3.6) + LS('M10 16 L4 34 M10 16 L16 34 M54 16 L48 34 M54 16 L60 34', c, 1.8) +
    S('M2 34 H18 C18 40 14 43 10 43 C6 43 2 40 2 34 Z', a) + S('M46 34 H62 C62 40 58 43 54 43 C50 43 46 40 46 34 Z', a) + S(dia(32, 8, 4), a),
  glassCannon: (c, a) => CS(32, 34, 22, c, 0.3) + Ring(32, 34, 22, c, 3) + LS('M24 14 L30 28 L22 36 L30 46 M30 28 L42 30', a, 2.4) + H('M18 26 C20 20 24 16 30 14', 0.5),
  pilgrimLantern: (c, a) => LS('M32 2 V8 M24 8 H40', c, 3) + S('M22 10 H42 L46 18 V46 L40 54 H24 L18 46 V18 Z', c) + F('M24 20 H40 V44 H24 Z', a, 0.95) + fit(elementGlyphPath('fire', '#fff3c4'), 32, 33, 0.28) + E('M18 18 H46 M18 46 H46'),
  catalystShard: (c, a) => GLYPH.crystal(c, a) + LS('M10 40 C16 50 26 54 34 50 M54 24 C48 14 38 10 30 14', a, 2.4),
  twinCast: (c, a) => G('translate(-8 0)', S(dia(24, 32, 14, 24), c)) + G('translate(8 0)', S(dia(40, 32, 14, 24), a, 0.85)) + E('M16 32 H48', 1.6),
  fusionConvergence: (c, a) => LS('M4 12 L26 30 M4 52 L26 34', c, 4) + S(poly(20, 22, 30, 32, 20, 42), c) + S(dia(44, 32, 13), a) + E('M36 32 H52 M44 24 V40', 1.8),
  evolutionTome: (c, a) => GLYPH.book(c, a) + S(poly(44, 22, 46, 30, 52, 30, 47, 34, 49, 41, 44, 37, 39, 41, 41, 34, 36, 30, 42, 30), GOLD_HI),
  wayfarerCompass: (c, a) => Ring(32, 32, 24, DK, 8) + Ring(32, 32, 24, c, 4) + S(poly(32, 10, 37, 32, 32, 54, 27, 32), c) + F(poly(32, 10, 37, 32, 27, 32), a) + CS(32, 32, 3, a) + S(dia(32, 4, 3), a),
  quickeningSand: (c, a) => GLYPH.hourglass(c, a) + LS('M52 10 C58 18 58 46 52 54', a, 2.4),
  wardStone: (c, a) => S('M14 58 L10 22 L22 6 H42 L54 22 L50 58 Z', c) + F(SHIELD, a, 0.9).replace('<path', '<path transform="translate(16 16) scale(.5)"') + E('M10 22 H54', 1.8),
  cursedCrown: (c, a) => GLYPH.crown(c, a) + S('M18 54 C18 58 16 62 14 62 C12 62 12 58 14 54 Z M44 54 C44 59 42 62 40 62 C38 62 38 59 40 54 Z', a) + LS('M4 8 L12 20 M60 8 L52 20', a, 2.4),
  hollowScepter: (c, a) => G('rotate(35 32 32)', S('M29 20 H35 V60 H29 Z', c) + E('M29 30 H35 M29 44 H35', 1.6) + CS(32, 12, 10, a) + Ci(32, 12, 4.5, DK) + S(poly(20, 22, 26, 20, 32, 24, 38, 20, 44, 22, 38, 26, 26, 26), c)),
  riftHourglass: (c, a) => GLYPH.hourglass(c, a) + LS('M10 30 L22 34 L18 38 L30 40', a, 2.6) + LS('M54 26 L44 30 L48 34 L38 36', a, 2),
};
const CURSED_RELICS = new Set(['cursedCrown', 'hollowScepter', 'riftHourglass']);
export function relicIcon(id: string, o?: IconOpts): string {
  const art = diamondArt('relic', id, o);
  if (art) return art;
  const cursed = CURSED_RELICS.has(id);
  const c = main(o), a = o?.accent ?? (cursed ? CURSED_ACCENT : GOLD_HI);
  const d = RELIC[id];
  let s = d ? d(c, a) : GLYPH.ring(c, a);
  if (cursed) s = `<path d="${star(32, 32, 12, 31, 27)}" fill="${CURSED_ACCENT}" fill-opacity=".16" stroke="${CURSED_ACCENT}" stroke-opacity=".7" stroke-width="1.6" stroke-linejoin="round"/>` + fit(s, 32, 32, 0.82);
  return wrap(s, o, cursed ? 'relic relic-cursed' : 'relic');
}

// ── points of interest ──────────────────────────────────────────────────────────────────────────────────────────
const POI: Record<string, Draw> = {
  seal: (c, a) => Ring(32, 32, 25, DK, 8) + Ring(32, 32, 25, c, 4) + Ring(32, 32, 17, c, 2, 0.7) +
    [0, 1, 2, 3, 4, 5].map(i => G(`rotate(${i * 60} 32 32)`, S(dia(32, 7, 3.2), c))).join('') + S(dia(32, 32, 9), a) + Ci(30, 29, 2, W, 0.6),
  core: (c, a) => Ring(32, 32, 26, DK, 9) + Ring(32, 32, 26, c, 4.5) + [0, 1, 2, 3].map(i => G(`rotate(${i * 90 + 45} 32 32)`, S('M29 3 H35 L34 10 H30 Z', c))).join('') +
    S(dia(32, 32, 9, 16), a) + H(poly(32, 16, 32, 48, 23, 32), 0.35),
  chest: (c, a) => S(CHEST, c) + E('M8 30 H56') + S('M27 26 H37 V38 H27 Z', a) + Ci(32, 32, 1.8, DK) + E('M18 13 V54 M46 13 V54', 1.6),
  guardedChest: (c, a) => fit(POI.chest(c, a), 28, 36, 0.8) + G('translate(36 2) scale(.42)', S(SHIELD, a)),
  altar: (c, a) => S(ALTAR, c) + E('M14 36 H50 M14 52 H50', 1.6) + CS(32, 19, 9, a) + Ci(29, 16, 2.6, W, 0.6) + L('M16 22 C18 14 24 10 26 10 M48 22 C46 14 40 10 38 10', a, 1.8, 0.7),
  crucible: (c, a) => S('M8 26 H56 C56 44 46 56 32 56 C18 56 8 44 8 26 Z', c) + S('M6 22 H58 V28 H6 Z', c) + E('M14 36 H50', 1.6) +
    fit(elementGlyphPath('fire', a), 24, 14, 0.3) + fit(elementGlyphPath('ice', a), 40, 14, 0.3) + LS('M16 60 L20 54 M48 60 L44 54', c, 3),
  cursedAltar: (c, a) => S(ALTAR, c) + S('M14 30 L8 10 L22 26 Z M50 30 L56 10 L42 26 Z', c) + CS(32, 19, 8, a) + Ci(32, 19, 3, DK) + S('M30 36 H34 V46 C34 48 30 48 30 46 Z', a),
  spring: (c, a) => S('M6 52 C6 44 18 40 32 40 C46 40 58 44 58 52 C58 58 46 60 32 60 C18 60 6 58 6 52 Z', c) + F('M12 50 C14 46 22 44 32 44 C42 44 50 46 52 50 C48 53 40 54 32 54 C24 54 16 53 12 50 Z', a) +
    fit(elementGlyphPath('water', a), 32, 20, 0.5),
  tablet: (c, a) => S(TABLET, c) + E('M22 22 H42 M22 30 H38 M22 38 H42 M22 46 H34') + S(dia(32, 13, 3), a) + E('M40 5 L36 18 L42 24', 1.6),
  resCrystal: (c, a) => S(poly(32, 2, 42, 14, 40, 50, 32, 58, 24, 50, 22, 14), a) + S(poly(14, 26, 22, 32, 20, 54, 12, 50, 8, 34), a, 0.85) + S(poly(50, 26, 56, 34, 52, 50, 44, 54, 42, 32), a, 0.85) +
    E('M22 14 L32 20 L42 14 M32 20 V58', 1.8) + H(poly(22, 14, 32, 20, 30, 50, 25, 48), 0.3) + S('M4 58 H60 V61 H4 Z', c),
  start: (c, a) => S(star(32, 32, 4, 28, 9), c) + S(dia(32, 32, 6), a) + Ring(32, 32, 16, c, 1.8, 0.7),
};
export function poiIcon(kind: string, o?: IconOpts): string {
  const c = main(o), a = o?.accent ?? (kind === 'cursedAltar' ? CURSED_ACCENT : GOLD_HI);
  return wrap((POI[kind] ?? POI.start)(c, a), o, `poi poi-${kind}`);
}

// ── UI glyphs ───────────────────────────────────────────────────────────────────────────────────────────────────
const UI: Record<UiIconName, Draw> = {
  reroll: (c, a) => LS('M50 22 A21 21 0 0 0 12 26', c, 4.6) + S(poly(52, 10, 54, 28, 38, 22), c) + LS('M14 42 A21 21 0 0 0 52 38', c, 4.6) + S(poly(12, 54, 10, 36, 26, 42), c) + S(dia(32, 32, 4.5), a),
  banish: (c, a) => S(dia(32, 32, 22), c, 0.25) + LS(dia(32, 32, 22), c, 3.4) + LS('M20 44 L44 20', a, 5),
  skip: (c, a) => S(poly(8, 12, 30, 32, 8, 52), c) + S(poly(32, 12, 54, 32, 32, 52), c) + S('M56 12 H60 V52 H56 Z', a),
  catalyst: (c, a) => GLYPH.crystal(c, a) + LS('M8 36 C14 48 28 52 36 46 M56 28 C50 16 36 12 28 18', a, 2.6),
  shard: (c, a) => S(poly(30, 3, 46, 20, 38, 58, 20, 46, 16, 18), c) + F(poly(30, 3, 46, 20, 30, 26, 16, 18), a, 0.7) + E('M16 18 L30 26 L46 20 M30 26 L38 58 M30 26 L20 46', 1.8),
  timer: (c, a) => GLYPH.hourglass(c, a),
  kills: (c, a) => S(poly(32, 6, 40, 24, 36, 30, 28, 30, 24, 24), c) + S(poly(22, 30, 30, 34, 26, 54, 12, 44, 10, 34), c) + S(poly(42, 30, 54, 34, 52, 46, 38, 54, 34, 34), c) +
    LS('M8 8 L20 20 M56 8 L44 20 M32 62 V54', a, 2.6),
  lock: (c, a) => LS('M20 30 V20 C20 12 26 7 32 7 C38 7 44 12 44 20 V30', c, 5) + S('M12 28 H52 V58 H12 Z', c) + S(dia(32, 40, 4, 5), a) + E('M32 44 V50', 2.6),
  check: (c, a) => LS('M10 34 L26 50 L54 14', c, 6),
  weak: (c, a) => S(poly(32, 6, 58, 54, 6, 54), c) + H(poly(32, 14, 32, 48, 16, 48), 0.3),
  resist: (c, a) => S(poly(6, 10, 58, 10, 32, 58), c),
  heart: (c, a) => GLYPH.heart(c, a),
  shield: (c, a) => GLYPH.shield(c, a),
  dash: (c, a) => S(poly(10, 12, 30, 32, 10, 52, 18, 32), c, 0.6) + S(poly(24, 12, 44, 32, 24, 52, 32, 32), c, 0.8) + S(poly(38, 12, 58, 32, 38, 52, 46, 32), c),
  ultimate: (c, a) => S(star(32, 32, 8, 30, 12), c) + S(star(32, 32, 4, 16, 6, 0), a) + Ci(32, 32, 3, W, 0.7),
  xp: (c, a) => S(dia(32, 32, 20, 28), c) + F(poly(32, 4, 52, 32, 32, 32), a, 0.6) + E('M12 32 H52 M32 4 V60', 1.6),
  seal: (c, a) => POI.seal(c, a),
  core: (c, a) => POI.core(c, a),
  instability: (c, a) => S(dia(32, 32, 26), c, 0.3) + LS(dia(32, 32, 26), c, 3) + LS('M30 8 L26 24 L36 30 L28 44 L34 56', a, 3) + Ci(46, 32, 3, a),
  pause: (c, a) => S('M16 10 H27 V54 H16 Z M37 10 H48 V54 H37 Z', c),
  settings: (c, a) => S(star(32, 32, 8, 28, 21, -Math.PI / 2 + Math.PI / 8), c) + Ci(32, 32, 10, DK) + Ring(32, 32, 10, a, 2.6) + S(dia(32, 32, 4), a),
  codex: (c, a) => GLYPH.book(c, a),
  monster: (c, a) => S(poly(12, 50, 18, 20, 26, 36, 32, 8, 38, 36, 46, 20, 52, 50), c) + Ci(26, 44, 3, a) + Ci(38, 44, 3, a),
  records: (c, a) => S('M14 8 H46 C50 8 52 12 52 16 V56 H18 C14 56 12 52 12 48 V10 Z', c) + E('M20 20 H44 M20 28 H44 M20 36 H36') + S(dia(42, 46, 6), a),
  copy: (c, a) => S('M22 6 H52 V42 H22 Z', c, 0.55) + S('M12 20 H42 V58 H12 Z', c) + E('M18 30 H36 M18 38 H36 M18 46 H30', 1.8),
  arrowLeft: (c, a) => S(poly(40, 8, 16, 32, 40, 56, 34, 32), c),
  arrowRight: (c, a) => S(poly(24, 8, 48, 32, 24, 56, 30, 32), c),
  close: (c, a) => LS('M14 14 L50 50 M50 14 L14 50', c, 5),
  star: (c, a) => S(star(32, 33, 5, 28, 12), c) + H('M32 8 L36 22 L32 26 Z', 0.4),
  swap: (c, a) => LS('M10 22 H46', c, 4.6) + S(poly(44, 12, 56, 22, 44, 32), c) + LS('M54 42 H18', c, 4.6) + S(poly(20, 32, 8, 42, 20, 52), c),
  skull: (c, a) => S('M32 6 C46 6 54 16 54 28 C54 36 50 40 46 42 V52 H18 V42 C14 40 10 36 10 28 C10 16 18 6 32 6 Z', c) + Ci(24, 28, 5, DK) + Ci(40, 28, 5, DK) + E('M26 46 V52 M32 46 V52 M38 46 V52'),
  eye: (c, a) => GLYPH.eye(c, a),
  question: (c, a) => unknownGlyph(c),
};
/** UI glyphs that stay vector on purpose (functional controls / tags read at a glance): no painted file is used. */
const UI_VECTOR = new Set<UiIconName>(['reroll', 'banish', 'skip', 'check', 'weak', 'resist', 'pause', 'settings', 'copy', 'arrowLeft', 'arrowRight', 'close', 'swap', 'question']);
export function uiIcon(name: UiIconName, o?: IconOpts): string {
  const art = UI_VECTOR.has(name) ? null : emblem('ui', name, o, `ui-${name}`);
  if (art) return art;
  const c = main(o);
  const a = o?.accent ?? (name === 'shard' ? '#b89cff' : name === 'catalyst' ? '#ffd36a' : GOLD_HI);
  return wrap((UI[name] ?? UI.question)(c, a), o, `ui-${name}`);
}

// ── environment ─────────────────────────────────────────────────────────────────────────────────────────────────
const SUN = (a: string, r = 10, cx = 32, cy = 32) => rays(8, r + 3, r + 12, 2.6, a, -Math.PI / 2, cx, cy) + CS(cx, cy, r, a);
const CLOUD = 'M12 40 C5 40 3 32 9 29 C9 21 18 17 24 22 C27 14 41 13 44 22 C52 20 59 26 56 33 C61 35 60 40 55 40 Z';
const WEATHER: Record<string, Draw> = {
  clear: (c, a) => SUN(a, 11),
  rain: (c, a) => S(CLOUD, c) + LS('M18 46 L14 56 M30 46 L26 58 M42 46 L38 56', a, 3),
  gale: (c, a) => LS('M4 20 H38 C46 20 48 10 40 8 C35 7 33 12 36 15', c, 4) + LS('M4 32 H50 C58 32 60 44 52 46', c, 4) + LS('M10 44 H34 C40 44 42 52 36 54', a, 3.4),
  coldSnap: (c, a) => [0, 1, 2].map(i => G(`rotate(${i * 60} 32 32)`, LS('M32 4 V60 M26 10 L32 16 L38 10 M26 54 L32 48 L38 54', a, 3.4))).join('') + S(dia(32, 32, 5), c),
  heatWave: (c, a) => SUN(a, 9, 32, 22) + LS('M8 46 C14 42 18 50 24 46 S34 42 40 46 S50 50 56 46 M12 56 C18 52 22 60 28 56 S38 52 44 56', c, 3),
  fog: (c, a) => LS('M8 18 H44 M14 28 H56 M6 38 H40 M18 48 H58 M10 58 H34', c, 4),
  lowGravity: (c, a) => S(poly(10, 44, 18, 36, 28, 40, 26, 50, 14, 52), c) + S(poly(36, 24, 46, 18, 54, 26, 50, 34, 40, 34), c) + LS('M20 30 V16 M14 22 L20 16 L26 22 M46 14 V4', a, 3),
  manaStorm: (c, a) => S(CLOUD, c) + S(poly(36, 38, 24, 52, 32, 52, 26, 62, 42, 46, 34, 46, 40, 38), a),
  crystalResonance: (c, a) => S(poly(32, 14, 40, 24, 37, 48, 32, 54, 27, 48, 24, 24), a) + L('M14 18 A24 24 0 0 0 14 50 M50 18 A24 24 0 0 1 50 50', c, 3) + L('M6 12 A32 32 0 0 0 6 56 M58 12 A32 32 0 0 1 58 56', c, 2.4, 0.6),
  dimensionalRift: (c, a) => S('M36 4 C28 16 44 22 36 32 C28 42 42 48 30 60 C20 48 16 42 24 32 C32 22 20 14 36 4 Z', a, 0.35) + LS('M34 4 C30 16 40 22 34 32 C28 42 38 48 30 60', a, 2.6) + S(dia(46, 18, 3), c) + S(dia(16, 44, 2.6), c),
};
export function weatherIcon(w: string, o?: IconOpts): string {
  const art = emblem('weather', w, o, `weather-${w}`);
  if (art) return art;
  const c = main(o), a = o?.accent ?? (w === 'rain' ? '#7fd0ff' : w === 'coldSnap' ? '#cfefff' : w === 'heatWave' || w === 'clear' ? '#ffd27a' : w === 'manaStorm' || w === 'dimensionalRift' ? '#b89cff' : w === 'crystalResonance' ? '#c9a7ff' : c);
  return wrap((WEATHER[w] ?? WEATHER.clear)(c, a), o, `weather-${w}`);
}
const TIME: Record<string, Draw> = {
  dusk: (c, a) => G('translate(0 10)', SUN(a, 11)) + S('M2 44 H62 V52 H2 Z', c) + LS('M10 58 H54', c, 2.4),
  dawn: (c, a) => rays(5, 18, 28, 2.6, a, -Math.PI, 32, 46).replace(/\n/g, '') + `<path d="M18 46 A14 14 0 0 1 46 46 Z" fill="${a}" stroke="${DK}" stroke-width="2.2" paint-order="stroke"/>` + S('M2 46 H62 V52 H2 Z', c),
  noon: (c, a) => SUN(a, 13),
  blueNight: (c, a) => S(MOON, a) + S(dia(52, 14, 2.6), c) + S(dia(48, 54, 2), c),
  starNight: (c, a) => S(star(24, 26, 4, 14, 4), a) + S(star(46, 18, 4, 8, 2.5), a) + S(star(44, 46, 4, 9, 2.8), a) + S(dia(14, 52, 2), c),
  eclipse: (c, a) => rays(12, 22, 30, 2, a, 0) + CS(32, 32, 19, DK) + Ring(32, 32, 19, a, 3),
  manaStorm: (c, a) => LS('M32 32 C32 26 40 26 40 32 C40 40 28 42 24 34 C20 24 32 16 42 20 C54 26 52 44 40 50 C26 56 10 46 12 30 C14 16 26 8 38 10', a, 3.4) + S(dia(32, 32, 3), c),
};
export function timeIcon(t: string, o?: IconOpts): string {
  // the mana-storm "time" is the mana-storm weather emblem
  const art = t === 'manaStorm' ? emblem('weather', 'manaStorm', o, `tod-${t}`) : emblem('time', t, o, `tod-${t}`);
  if (art) return art;
  const c = main(o);
  const a = o?.accent ?? ({ dusk: '#ffa868', dawn: '#ffd9a0', noon: '#fff0a8', blueNight: '#9ec4ff', starNight: '#e4e0ff', eclipse: '#ffb36b', manaStorm: '#c49cff' } as Record<string, string>)[t] ?? c;
  return wrap((TIME[t] ?? TIME.dusk)(c, a), o, `tod-${t}`);
}

// ── enemies ─────────────────────────────────────────────────────────────────────────────────────────────────────
const SILH: Record<string, Draw> = {
  shardling: (c, a) => S('M8 46 C8 38 16 34 26 34 L22 18 L30 30 L34 12 L38 30 L46 20 L44 34 C52 36 58 40 58 46 C58 50 52 52 44 52 H20 C12 52 8 50 8 46 Z', c) +
    LS('M16 52 L12 60 M26 52 L24 60 M40 52 L42 60 M50 52 L54 60', c, 2.6) + Ci(50, 44, 2.6, a),
  splitterling: (c, a) => fit(SILH.shardling(c, a), 32, 40, 0.6),
  dartling: (c, a) => S('M4 40 L28 30 L36 16 L40 30 L60 36 L40 42 L34 50 L28 44 Z', c) + E('M28 30 L40 42', 1.8) + Ci(46, 36, 2.6, a) + LS('M2 28 H14 M2 48 H12', c, 2, ),
  geode: (c, a) => S('M8 50 C6 36 16 26 32 26 C48 26 58 36 56 50 Z', c) + S(poly(20, 28, 24, 10, 30, 26), a) + S(poly(30, 26, 36, 4, 40, 26), a) + S(poly(40, 28, 46, 14, 48, 32), a) +
    E('M14 40 L24 44 L30 38 M40 40 L50 42') + Ci(32, 44, 2.6, a) + S('M10 50 H54 V54 H10 Z', c),
  splitter: (c, a) => S(poly(32, 4, 48, 20, 52, 44, 32, 58, 12, 44, 16, 20), c) + LS('M32 4 L28 20 L36 30 L28 44 L32 58', a, 2.6) + Ci(24, 30, 2.4, a) + Ci(40, 30, 2.4, a),
  wisp: (c, a) => S('M32 6 C44 12 48 24 46 34 C44 46 36 52 30 56 C32 50 28 48 24 52 C24 46 18 44 18 36 C16 24 22 14 32 6 Z', c) + Ci(28, 30, 3, a) + Ci(38, 30, 3, a) + CS(32, 40, 4, a, 0.7),
  hexwisp: (c, a) => SILH.wisp(c, a) + L(poly(52, 10, 60, 14, 60, 24, 52, 28, 44, 24, 44, 14), a, 2.4) + S(dia(52, 19, 2.6), a),
  bloomwisp: (c, a) => SILH.wisp(c, a) + [0, 1, 2, 3, 4].map(i => G(`rotate(${i * 72} 32 34)`, S('M32 34 C28 22 30 14 32 10 C34 14 36 22 32 34 Z', a, 0.45))).join('') + CS(32, 34, 3, a),
  sentinel: (c, a) => S('M20 10 H44 L48 22 H58 L62 46 H52 L50 34 L46 36 V52 L50 62 H38 L34 50 H30 L26 62 H14 L18 52 V36 L14 34 L12 46 H2 L6 22 H16 Z', c) +
    CS(32, 24, 4.5, a) + E('M20 18 H44 M18 40 H46') + Ci(26, 14, 1.8, a) + Ci(38, 14, 1.8, a),
  bulwark: (c, a) => fit(SILH.sentinel(c, a), 38, 34, 0.86) + S('M2 14 H24 V58 H2 Z', c) + E('M6 20 H20 M6 52 H20 M13 20 V52') + S(dia(13, 36, 4), a),
  blinker: (c, a) => S(dia(20, 32, 7, 12), c, 0.25) + S(dia(30, 32, 8, 14), c, 0.5) + S(dia(44, 32, 12, 22), c) + Ci(44, 32, 3.4, a) + LS('M44 12 V4 M44 52 V60', a, 2),
  devourer: (c, a) => S('M32 6 C48 6 58 18 58 32 C58 46 48 58 32 58 C16 58 6 46 6 32 C6 18 16 6 32 6 Z', c) + Ci(32, 34, 13, DK) +
    [0, 1, 2, 3, 4, 5, 6, 7].map(i => G(`rotate(${i * 45} 32 34)`, F(poly(30, 21, 34, 21, 32, 28), a))).join('') + Ci(32, 34, 4, a, 0.8),
  broodrift: (c, a) => S('M34 3 C18 16 40 24 24 36 C16 44 28 54 28 61 C50 50 54 38 44 28 C36 20 52 12 34 3 Z', c) + LS('M32 6 C28 18 36 24 32 34 C28 44 34 50 30 58', a, 2) +
    S(dia(10, 22, 4), c) + S(dia(54, 44, 4), c) + S(dia(52, 14, 3), c) + Ci(10, 22, 1.4, a) + Ci(54, 44, 1.4, a),
  ringOrb: (c, a) => G('rotate(-20 32 32)', L('M6 32 A26 10 0 0 1 58 32', c, 4)) + CS(32, 32, 14, c) + CS(32, 32, 6, a) + Ci(30, 30, 2, W, 0.7) + G('rotate(-20 32 32)', LS('M6 32 A26 10 0 0 0 58 32', c, 4)),
  prismCore: (c, a) => L(poly(32, 2, 58, 17, 58, 47, 32, 62, 6, 47, 6, 17), a, 2.2, 0.8) + S(poly(32, 12, 44, 32, 32, 52, 20, 32), c) + F(poly(32, 12, 44, 32, 32, 32), a, 0.7) + Ci(32, 32, 3, a),
  warden: (c, a) => Ring(32, 12, 10, a, 2.4) + fit(SILH.sentinel(c, a), 32, 36, 0.9) + S(CROWN, c).replace('<path', '<path transform="translate(22 0) scale(.32)"'),
  shatteredGuardian: (c, a) => Ring(32, 32, 26, DK, 8) + L('M32 6 A26 26 0 0 1 56 24 M58 36 A26 26 0 0 1 36 58 M26 57 A26 26 0 0 1 7 40 M7 26 A26 26 0 0 1 24 7', c, 5) +
    S(poly(32, 16, 42, 32, 32, 48, 22, 32), a) + S(dia(12, 12, 3), c) + S(dia(54, 52, 3), c) + S(dia(52, 10, 2.4), c) + Ci(32, 32, 3, W, 0.6),
  collapseWraith: (c, a) => S('M30 6 C42 6 48 16 46 28 C52 38 58 44 62 56 C52 50 46 50 40 54 C36 48 30 48 24 54 C20 46 12 44 4 46 C12 40 16 34 18 26 C18 14 22 6 30 6 Z', c) + Ci(28, 22, 2.6, a) + Ci(38, 22, 2.6, a),
};
const FAMILY_OF: Record<string, string> = {
  crystal: 'shardling', wisp: 'wisp', guardian: 'sentinel', rift: 'blinker', construct: 'ringOrb', calamity: 'shatteredGuardian', collapse: 'collapseWraith',
};
export function enemySilhouette(id: string, o?: IconOpts): string {
  const c = main(o), a = o?.accent ?? '#ff6fae';
  return wrap((SILH[id] ?? SILH.shardling)(c, a), o, `enemy-${id}`);
}
const FAMILY: Record<string, Draw> = {
  crystal: (c, a) => S(poly(32, 4, 40, 18, 38, 50, 32, 56, 26, 50, 24, 18), c) + S(poly(14, 22, 22, 30, 20, 52, 12, 46), c) + S(poly(50, 22, 54, 46, 46, 52, 42, 30), c) + F(poly(32, 4, 40, 18, 32, 22, 24, 18), a, 0.7),
  wisp: (c, a) => SILH.wisp(c, a),
  guardian: (c, a) => S('M14 58 V24 L22 8 H42 L50 24 V58 Z', c) + E('M14 30 H50 M24 30 V58 M40 30 V58') + Ci(26, 20, 2.6, a) + Ci(38, 20, 2.6, a),
  rift: (c, a) => G('translate(32 32) scale(1.45 1) translate(-34 -32)', S('M34 3 C20 16 40 24 26 36 C18 44 30 54 30 61 C50 50 52 38 44 28 C36 20 50 12 34 3 Z', c)) + Ci(34, 30, 4.5, a) + Ci(34, 30, 1.8, DK),
  construct: (c, a) => SILH.ringOrb(c, a),
  calamity: (c, a) => SILH.shatteredGuardian(c, a),
  collapse: (c, a) => S(dia(32, 32, 26), c, 0.25) + LS('M32 6 L28 22 L38 30 L26 42 L32 58 M28 22 L12 28 M38 30 L54 24', c, 3) + Ci(32, 32, 3, a),
};
export function familyIcon(f: string, o?: IconOpts): string {
  const art = emblem('family', f, o, `family-${f}`);
  if (art) return art;
  const c = main(o), a = o?.accent ?? '#ff6fae';
  return wrap((FAMILY[f] ?? (FAMILY_OF[f] ? SILH[FAMILY_OF[f]] : FAMILY.crystal))(c, a), o, `family-${f}`);
}
const ROLE: Record<string, Draw> = {
  chaser: (c, a) => S(poly(8, 14, 28, 32, 8, 50, 14, 32), c) + S(poly(30, 14, 50, 32, 30, 50, 36, 32), c) + S(dia(56, 32, 4), a),
  charger: (c, a) => S(poly(4, 24, 36, 24, 36, 12, 60, 32, 36, 52, 36, 40, 4, 40), c) + E('M10 32 H40', 1.8),
  ranged: (c, a) => CS(14, 32, 8, c) + S(dia(32, 32, 3), a) + S(dia(44, 32, 3), a) + S(lance(50, 32, 62, 32, 4), a),
  defender: (c, a) => GLYPH.shield(c, a),
  splitter: (c, a) => S(dia(32, 14, 9), c) + S(dia(14, 46, 7), c) + S(dia(32, 50, 7), c) + S(dia(50, 46, 7), c) + LS('M32 23 V40 M28 22 L18 38 M36 22 L46 38', a, 2),
  summoner: (c, a) => Ring(32, 32, 22, c, 3) + Ring(32, 32, 12, c, 2, 0.6) + [0, 1, 2, 3, 4].map(i => G(`rotate(${i * 72} 32 32)`, S(dia(32, 10, 4), a))).join('') + S(dia(32, 32, 5), c),
  support: (c, a) => Ring(32, 32, 26, a, 2.4, 0.7) + S('M26 10 H38 V26 H54 V38 H38 V54 H26 V38 H10 V26 H26 Z', c),
  zone: (c, a) => `<ellipse cx="32" cy="40" rx="28" ry="12" fill="${a}" fill-opacity=".3" stroke="${c}" stroke-width="3"/>` + LS('M32 34 V8 M24 16 L32 8 L40 16', c, 3),
  teleporter: (c, a) => S(dia(16, 32, 6, 11), c, 0.35) + S(dia(46, 32, 10, 18), c) + L('M22 32 H34', a, 3) + L('M22 24 H32 M22 40 H32', a, 2, 0.6),
  turret: (c, a) => SILH.ringOrb(c, a),
  boss: (c, a) => GLYPH.crown(c, a),
  elite: (c, a) => S(star(32, 30, 5, 22, 9), c) + S('M12 48 L32 58 L52 48 V54 L32 62 L12 54 Z', a),
};
export function roleIcon(r: string, o?: IconOpts): string {
  const art = emblem('role', r, o, `role-${r}`);
  if (art) return art;
  const c = main(o), a = o?.accent ?? GOLD_HI;
  return wrap((ROLE[r] ?? ROLE.chaser)(c, a), o, `role-${r}`);
}

// ── attack patterns ─────────────────────────────────────────────────────────────────────────────────────────────
const PATTERN: Record<PatternId, Draw> = {
  projectile: (c, a) => CS(44, 22, 9, c) + S('M38 28 L10 54 L14 46 L6 50 L34 24 Z', c, 0.6),
  aoe: (c, a) => Ring(32, 32, 26, c, 2.4, 0.6) + Ring(32, 32, 17, c, 3) + CS(32, 32, 8, c),
  beam: (c, a) => CS(10, 32, 6, c) + S('M14 28 L60 22 V42 L14 36 Z', c, 0.85) + L('M14 32 H60', W, 1.8, 0.7),
  chain: (c, a) => LS('M8 48 L22 22 L36 40 L56 14', c, 3.4) + S(dia(8, 48, 5), c) + S(dia(22, 22, 5), c) + S(dia(36, 40, 5), c) + S(dia(56, 14, 5), c),
  zone: (c, a) => `<ellipse cx="32" cy="38" rx="28" ry="14" fill="${c}" fill-opacity=".35" stroke="${c}" stroke-width="3"/>` + `<ellipse cx="32" cy="38" rx="14" ry="6" fill="none" stroke="${c}" stroke-width="2" stroke-dasharray="4 3"/>`,
  line: (c, a) => S(poly(4, 50, 12, 34, 18, 50), c) + S(poly(18, 50, 28, 26, 36, 50), c) + S(poly(34, 50, 46, 18, 56, 50), c) + S('M2 50 H62 V54 H2 Z', c),
  wave: (c, a) => LS('M10 54 A30 30 0 0 1 54 54', c, 3) + LS('M16 40 A22 22 0 0 1 48 40', c, 4) + LS('M22 26 A14 14 0 0 1 42 26', c, 5),
  nova: (c, a) => rays(8, 12, 30, 3, c) + CS(32, 32, 7, c),
  summon: (c, a) => `<ellipse cx="32" cy="50" rx="24" ry="8" fill="none" stroke="${c}" stroke-width="3"/>` + S('M32 8 C40 14 42 24 38 34 C36 40 32 44 32 44 C32 44 28 40 26 34 C22 24 24 14 32 8 Z', c),
  orbit: (c, a) => Ring(32, 32, 22, c, 2.4, 0.6) + CS(32, 32, 7, c) + S(dia(54, 32, 5), c) + S(dia(10, 32, 5), c),
  // an effect that stays around the player for a while (sustained × none): figure diamond inside a dashed field
  aura: (c, a) => `<circle cx="32" cy="32" r="25" fill="${c}" fill-opacity=".18" stroke="${c}" stroke-width="3" stroke-dasharray="7 5"/>` + S(dia(32, 32, 8, 11), c),
};
export function patternIcon(p: PatternId, o?: IconOpts): string {
  const art = emblem('pattern', p, o, `pattern-${p}`);
  if (art) return art;
  const c = main(o);
  return wrap((PATTERN[p] ?? PATTERN.aoe)(c, o?.accent ?? c), o, `pattern-${p}`);
}
/** Attack-pattern glyph for a spell id (derived from SpellDef.tags / targeting). */
/** What the spell does NOW (casting model v2 / sim M2), where the authored tags still describe the old behaviour. */
const PATTERN_OF: Record<string, PatternId> = {
  frostLances: 'projectile', chainLightning: 'chain',
  fireball: 'projectile', tidalWave: 'wave', stoneSpires: 'aoe',
  prismRay: 'beam', umbralField: 'zone', galeBlades: 'orbit', miasma: 'zone', gravityWell: 'aoe',
  stormDeluge: 'aura',
};
// every evolution keeps its base spell's cell and shape (sim M2/M3), so it shows the base spell's pattern
for (const r of EVOLUTIONS) if (!PATTERN_OF[r.to] && PATTERN_OF[r.from]) PATTERN_OF[r.to] = PATTERN_OF[r.from];
export function spellPatternId(id: string): PatternId {
  if (PATTERN_OF[id]) return PATTERN_OF[id];
  const def = SPELLS[id];
  if (!def) return 'aoe';
  const tags = def.tags ?? [];
  const order: PatternId[] = ['beam', 'chain', 'wave', 'line', 'nova', 'summon', 'zone', 'projectile'];
  for (const p of order) if (tags.includes(p)) return p;
  if (id === 'galeBlades') return 'orbit';
  if (def.targeting === 'self') return 'nova';
  return 'aoe';
}

// ── portrait ────────────────────────────────────────────────────────────────────────────────────────────────────
const PORTRAIT_ACCENT: Record<string, string> = { emberPilgrim: '#ffb84a', frostArchivist: '#bfeaff', stormWanderer: '#c9bfff' };
/** Hooded mage portrait (bust), for the HUD and character select. `variant` tints the robe accent. */
export function portraitSvg(variant = 'emberPilgrim', o?: IconOpts): string {
  if (variant === 'locked') {
    const c = o?.color && o.color !== 'currentColor' ? o.color : '#0b0811';
    return wrap(
      F('M2 64 C4 52 12 46 20 44 H44 C52 46 60 52 62 64 Z', c) +
      F('M32 5 C22 8 15 17 15 29 C15 37 18 43 22 47 H42 C46 43 49 37 49 29 C49 17 42 8 32 5 Z', c) +
      L('M32 5 C22 8 15 17 15 29 C15 37 18 43 22 47 M42 47 C46 43 49 37 49 29 C49 17 42 8 32 5', '#3a2f4a', 1.6) +
      L('M2 64 C4 52 12 46 20 44 M44 44 C52 46 60 52 62 64', '#3a2f4a', 1.6), o, 'portrait portrait-locked');
  }
  const a = o?.accent ?? PORTRAIT_ACCENT[variant] ?? '#ffb84a';
  const gold = '#d9b56c', robe = '#2b2238', hood = '#3a2d4c', hoodHi = '#4d3d63';
  return wrap(
    // orbiting sigil (behind)
    `<path d="M10 12 A22 5 0 0 1 54 12" fill="none" stroke="${a}" stroke-opacity=".45" stroke-width="1.4" transform="rotate(-10 32 12)"/>` +
    // robe / shoulders
    S('M1 64 C3 52 11 45 21 43 H43 C53 45 61 52 63 64 Z', robe) +
    F('M1 64 C3 54 9 48 17 45 C13 52 12 58 12 64 Z', hoodHi, 0.5) +
    // collar trim + chest core
    L('M19 44 L32 58 L45 44', gold, 2.6) + L('M23 44 L32 53 L41 44', gold, 1.2, 0.7) +
    `<path d="${dia(32, 58.5, 3.6, 4.6)}" fill="${a}"/>` + Ci(32, 58.5, 7, a, 0.22) +
    // hood
    S('M33 2 C22 6 14 16 14 29 C14 37 17 43 22 47 H42 C47 43 50 37 50 29 C50 17 44 8 33 2 Z', hood) +
    F('M33 2 C24 7 18 14 16.5 24 C20 16 26 11 32 9 Z', hoodHi, 0.85) +
    L('M33 2 C28 10 27 15 28 19', '#1d1527', 1.6, 0.8) +
    L('M22 47 C26 49.5 38 49.5 42 47', gold, 1.6, 0.9) +
    // face opening: pointed arch, inner fold lit on the left only
    F('M32 15 C27 19 22.5 24.5 22.5 31.5 C22.5 38 26.5 42.5 32 44 C37.5 42.5 41.5 38 41.5 31.5 C41.5 24.5 37 19 32 15 Z', '#06040a') +
    L('M32 15 C27 19 22.5 24.5 22.5 31.5 C22.5 38 26.5 42.5 32 44', hoodHi, 1.8) +
    L('M32 15 C37 19 41.5 24.5 41.5 31.5 C41.5 38 37.5 42.5 32 44', '#1d1527', 1.6) +
    // glowing slanted eyes
    Ci(27.5, 31, 3.8, a, 0.22) + Ci(36.5, 31, 3.8, a, 0.22) +
    F('M24.6 31.6 Q27.6 28.8 30.2 30.4 Q27.6 32.7 24.6 31.6 Z', a) + F('M39.4 31.6 Q36.4 28.8 33.8 30.4 Q36.4 32.7 39.4 31.6 Z', a) +
    Ci(28.2, 30.8, 0.7, W, 0.9) + Ci(35.8, 30.8, 0.7, W, 0.9) +
    // orbiting sigil (front half of the halo ring)
    `<path d="M10 12 A22 5 0 0 0 54 12" fill="none" stroke="${a}" stroke-width="1.6" stroke-opacity=".85" transform="rotate(-10 32 12)"/>` +
    `<path d="${dia(53.5, 7.5, 3.6)}" fill="${DK}" stroke="${a}" stroke-width="1.6"/>` + Ci(53.5, 7.5, 1.2, a),
    o, `portrait portrait-${variant}`);
}

/** Rasterise an icon SVG string to an image for canvas drawing (cached by key). */
const IMG_CACHE = new Map<string, HTMLImageElement>();
export function iconImage(key: string, svg: string): HTMLImageElement {
  let img = IMG_CACHE.get(key);
  if (!img) {
    // Replace currentColor (unresolvable inside an <img>) with a light parchment default.
    const s = svg.replace(/currentColor/g, '#f2e9d8');
    img = new Image();
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s.includes('xmlns') ? s : s.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));
    IMG_CACHE.set(key, img);
  }
  return img;
}

/** Ids drawn by this module (for review sheets / tests). */
export const ICON_IDS = {
  baseSpells: Object.keys(BASE_SPELL), passives: Object.keys(PASSIVE), relics: Object.keys(RELIC), pois: Object.keys(POI),
  ui: Object.keys(UI) as UiIconName[], weather: Object.keys(WEATHER), time: Object.keys(TIME), enemies: Object.keys(SILH),
  families: Object.keys(FAMILY), roles: Object.keys(ROLE), patterns: Object.keys(PATTERN) as PatternId[],
};

// Bundled UI fonts (Noto Serif KR / Noto Sans KR subsets, SIL OFL 1.1; built by tools/ui/build_fonts.py into
// public/assets/fonts). Declared here with the FontFace API rather than @font-face in theme.css so the URLs follow
// Vite's `base` (import.meta.env.BASE_URL) like every other public asset (see art.ts). index.html preloads the two
// text faces, and `display: 'block'` keeps text invisible (not in a fallback font) for the short time until they
// arrive, so the UI never visibly swaps typefaces. No external requests.
//
// Families (theme.css tokens put them first, the old system stacks stay behind them as fallbacks):
//   'AA Serif'  display serif (titles, names, Latin display, wordmark)   variable wght 400–700
//   'AA Sans'   body text                                                variable wght 400–700
//   'AA Num'    canvas damage numbers (800 / 900): digits and a few marks only, static 900
//   'AA Display' Latin display (Cinzel subset, OFL, Latin only, variable wght 400–700): wordmark, seed codes, NEW tag,
//               .latin captions — Hangul in those falls through per character to 'AA Serif'

/** ONE-LINE SWITCH for the Latin display face: 'cinzel' = bundled Cinzel ('AA Display'), 'serif' = the bundled Noto
 *  serif ('AA Serif'). Drives --font-latin-face (theme.css --font-latin-display) and the wordmark tuning (common.ts). */
export const LATIN_DISPLAY = 'serif' as 'cinzel' | 'serif';   // user decision 2026-12-11: Noto Serif (the Cinzel face is not shipped; rebuild it with tools/ui/build_fonts.py --only display to try it)
export const LATIN_FACE = LATIN_DISPLAY === 'cinzel' ? "'AA Display'" : "'AA Serif'";

const BASE = import.meta.env.BASE_URL;
const dir = (): string => `${BASE}assets/fonts/`;

const FACES: Array<{ family: string; file: string; weight: string }> = [
  { family: 'AA Serif', file: 'aa-serif.woff2', weight: '400 700' },
  { family: 'AA Sans', file: 'aa-sans.woff2', weight: '400 700' },
  { family: 'AA Num', file: 'aa-sans-900-num.woff2', weight: '800 900' },
  ...(LATIN_DISPLAY === 'cinzel' ? [{ family: 'AA Display', file: 'aa-display.woff2', weight: '400 700' }] : []),
];

let loading: Promise<void> | null = null;

/** Registers and loads the bundled faces (idempotent). Resolves when all are loaded, or after `timeoutMs`
 *  (the faces stay registered and finish in the background); never rejects. */
export function loadUiFonts(timeoutMs = 4000): Promise<void> {
  if (!loading) {
    document.documentElement.style.setProperty('--font-latin-face', LATIN_FACE);
    if (typeof FontFace === 'undefined' || !document.fonts) loading = Promise.resolve();
    else {
      const all = FACES.map(({ family, file, weight }) => {
        const face = new FontFace(family, `url("${dir()}${file}") format("woff2")`, { weight, style: 'normal', display: 'block' });
        document.fonts.add(face);
        return face.load().catch((e) => { console.warn(`[ui] font ${file} failed to load`, e); });
      });
      loading = Promise.all(all).then(() => { document.documentElement.classList.add('fonts-ready'); });
    }
  }
  return Promise.race([loading, new Promise<void>((r) => setTimeout(r, timeoutMs))]);
}

// Design-system bootstrap: injects theme.css, element colour variables (from ELEMENTS) and the ornamental SVG
// data-URIs used by `.ornate` frames and `.divider` rules. Call once before building any UI.
import './theme.css';
import { ELEMENT_IDS, type ElementId } from '../data/elements';
import { elCore, elSecondary, elDark, elUi } from './dom';
import { preloadUiArt } from './art';
import { loadUiFonts } from './fonts';

const GOLD = '#d4b06a', GOLD_HI = '#f6e3a8';

function svgUrl(svg: string): string {
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
}

/** Corner filigree (top-left orientation), rotated for the other three corners. */
function corner(rot: number, color = GOLD, hi = GOLD_HI): string {
  return svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><g transform='rotate(${rot} 20 20)'>` +
    `<g fill='none' stroke='${color}' stroke-linecap='round'>` +
    `<path d='M1.5 39V11.5L11.5 1.5H39' stroke-width='1.3'/>` +
    `<path d='M5.5 39V13.2L13.2 5.5H39' stroke-width='.8' opacity='.5'/>` +
    `<path d='M17 1.5c2 3.6 5.6 4.6 9 3.2M1.5 17c3.6 2 4.6 5.6 3.2 9' stroke-width='.9' opacity='.8'/>` +
    `</g>` +
    `<path d='M11.5 6.5l5 5-5 5-5-5z' fill='${hi}'/>` +
    `<path d='M11.5 9.2l2.3 2.3-2.3 2.3-2.3-2.3z' fill='#1a1220'/>` +
    `<circle cx='27' cy='1.5' r='1.1' fill='${hi}'/><circle cx='1.5' cy='27' r='1.1' fill='${hi}'/>` +
    `</g></svg>`);
}

/** Horizontal ornament: fading line ← ◆ → fading line, with small side lozenges. */
function divider(color = GOLD, hi = GOLD_HI): string {
  return svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 16' preserveAspectRatio='none'>` +
    `<defs><linearGradient id='g' x1='0' x2='1'><stop offset='0' stop-color='${color}' stop-opacity='0'/>` +
    `<stop offset='.42' stop-color='${color}'/><stop offset='.58' stop-color='${color}'/><stop offset='1' stop-color='${color}' stop-opacity='0'/></linearGradient></defs>` +
    `<rect x='0' y='7.5' width='400' height='1' fill='url(#g)'/>` +
    `</svg>`);
}
function dividerJewel(hi = GOLD_HI, color = GOLD): string {
  return svgUrl(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 16'>` +
    `<path d='M32 1l7 7-7 7-7-7z' fill='none' stroke='${hi}' stroke-width='1.1'/>` +
    `<path d='M32 4.5l3.5 3.5-3.5 3.5-3.5-3.5z' fill='${hi}'/>` +
    `<path d='M18 8l3-3 3 3-3 3zM40 8l3-3 3 3-3 3z' fill='${color}'/>` +
    `<path d='M2 8h14M48 8h14' stroke='${color}' stroke-width='1'/>` +
    `</svg>`);
}

let installed = false;
export function installTheme(): void {
  if (installed) return;
  installed = true;
  const r = document.documentElement.style;
  for (const e of ELEMENT_IDS as ElementId[]) {
    r.setProperty(`--el-${e}`, elCore(e));
    r.setProperty(`--el-${e}-2`, elSecondary(e));
    r.setProperty(`--el-${e}-dk`, elDark(e));
    r.setProperty(`--el-${e}-ui`, elUi(e));
  }
  r.setProperty('--orn-tl', corner(0));
  r.setProperty('--orn-tr', corner(90));
  r.setProperty('--orn-br', corner(180));
  r.setProperty('--orn-bl', corner(270));
  r.setProperty('--orn-tl-hi', corner(0, '#ffd36a', '#fff4c8'));
  r.setProperty('--orn-tr-hi', corner(90, '#ffd36a', '#fff4c8'));
  r.setProperty('--orn-br-hi', corner(180, '#ffd36a', '#fff4c8'));
  r.setProperty('--orn-bl-hi', corner(270, '#ffd36a', '#fff4c8'));
  r.setProperty('--orn-line', divider());
  r.setProperty('--orn-jewel', dividerJewel());
  void loadUiFonts();    // bundled fonts (src/ui/fonts.ts); preloaded by index.html, display: block → no visible swap
  void preloadUiArt();   // raster frames + spell icons (src/ui/art.ts); the game scene awaits it behind the loading screen
}

/** Apply the user ui-scale (0.8–1.3) to the root font-size clamp. */
export function setUiScale(s: number): void {
  document.documentElement.style.setProperty('--ui-scale', String(Math.max(0.7, Math.min(1.4, s))));
}
/** Element colour as CSS var reference. */
export const elVar = (e: ElementId, variant: '' | '-2' | '-dk' | '-ui' = ''): string => `var(--el-${e}${variant})`;

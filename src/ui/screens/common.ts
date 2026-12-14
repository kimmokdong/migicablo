// Shared building blocks for full-screen menus.
import { h, frag } from '../dom';
import { t } from '../../i18n/index';
import { uiIcon } from '../icons';
import type { ScreenCtx } from './types';
import { LATIN_DISPLAY } from '../fonts';

let uid = 0;
/** Wordmark set per Latin display face (fonts.ts LATIN_DISPLAY): baseline y, font size, textLength. Cinzel's capitals are
 *  wide, so it needs less tracking; the serif's narrower capitals are tracked out. Both keep the rule / jewel clear. */
const WM = {
  serif: { a: { y: 88, size: 86, len: 500 }, b: { y: 205, size: 118, len: 900 } },
  cinzel: { a: { y: 88, size: 90, len: 500 }, b: { y: 207, size: 124, len: 900 } },
}[LATIN_DISPLAY];
/** The game wordmark as inline SVG in the bundled serif ('AA Serif'). textLength + lengthAdjust="spacing" keeps the
 *  width stable by tracking the capitals out (never stretching the glyphs), whatever serif ends up drawing it. */
export function wordmark(cls = ''): HTMLElement {
  const id = `wm${++uid}`;
  const el = frag(`<svg class="wordmark ${cls}" viewBox="0 0 1000 250" xmlns="http://www.w3.org/2000/svg" aria-label="ARCANE ASCENSION">
  <defs>
    <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff8dc"/><stop offset=".42" stop-color="#f1d28a"/>
      <stop offset=".6" stop-color="#b9873f"/><stop offset=".82" stop-color="#e6c06e"/><stop offset="1" stop-color="#8a5f27"/>
    </linearGradient>
    <linearGradient id="${id}l" x1="0" x2="1"><stop offset="0" stop-color="#d4b06a" stop-opacity="0"/>
      <stop offset=".5" stop-color="#f6e3a8"/><stop offset="1" stop-color="#d4b06a" stop-opacity="0"/></linearGradient>
    <radialGradient id="${id}c" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#e9dcff"/><stop offset=".45" stop-color="#9a7bff"/><stop offset="1" stop-color="#9a7bff" stop-opacity="0"/></radialGradient>
    <filter id="${id}s" x="-10%" y="-30%" width="120%" height="160%"><feDropShadow dx="0" dy="3" stdDeviation="3" flood-color="#000" flood-opacity=".85"/></filter>
  </defs>
  <g filter="url(#${id}s)">
    <text x="500" y="${WM.a.y}" text-anchor="middle" textLength="${WM.a.len}" lengthAdjust="spacing"
      style="font-family: var(--font-latin-display)"
      font-size="${WM.a.size}" font-weight="700" fill="url(#${id}g)" stroke="#2a1a08" stroke-width="1.2">ARCANE</text>
    <text x="500" y="${WM.b.y}" text-anchor="middle" textLength="${WM.b.len}" lengthAdjust="spacing"
      style="font-family: var(--font-latin-display)"
      font-size="${WM.b.size}" font-weight="700" fill="url(#${id}g)" stroke="#2a1a08" stroke-width="1.4">ASCENSION</text>
  </g>
  <rect x="40" y="108" width="920" height="1.6" fill="url(#${id}l)"/>
  <g transform="translate(500 109)">
    <circle r="22" fill="url(#${id}c)" opacity=".55"/>
    <path d="M0-15 15 0 0 15-15 0z" fill="#0f0a16" stroke="#f6e3a8" stroke-width="1.6"/>
    <path d="M0-8 8 0 0 8-8 0z" fill="#c9b2ff"/>
    <path d="M-60 0h34M26 0h34" stroke="#f6e3a8" stroke-width="1.2"/>
    <path d="M-70 0l5-5 5 5-5 5zM60 0l5-5 5 5-5 5z" fill="#d4b06a"/>
  </g>
  <path d="M120 226h300M580 226h300" stroke="url(#${id}l)" stroke-width="1"/>
  <path d="M380 46l12-12M620 46l-12-12" stroke="#d4b06a" stroke-width="1" opacity=".6"/>
</svg>`);
  return el;
}

/** 긴 목록은 모든 항목을 유지하면서 한 번에 한 묶음씩 보여 준다. */
export function pagedSection(title: string, list: HTMLElement, size: number, aside?: HTMLElement) {
  const head = h('div', 'section-title', null, title, aside);
  const rows = Array.from(list.children);
  if (rows.length > size) {
    const pages = Math.ceil(rows.length / size);
    let page = 0;
    const counter = h('span', 'num', { 'aria-live': 'polite' });
    const show = (delta: number) => {
      page = (page + delta + pages) % pages;
      list.replaceChildren(...rows.slice(page * size, (page + 1) * size));
      counter.textContent = `${page + 1}/${pages}`;
    };
    const turn = (delta: number) => h('button', null, { type: 'button', 'data-nav': '',
      'aria-label': title + (delta < 0 ? ' 이전' : ' 다음'), onclick: () => show(delta) }, delta < 0 ? '‹' : '›');
    head.append(h('span', 'list-pages', null, turn(-1), counter, turn(1)));
    show(0);
  }
  return [head, list];
}

/** Centered panel with ornate corners, title, subtitle and divider. Returns the panel and its body. */
export function panel(title: string, sub?: string, cls = ''): { panel: HTMLElement; body: HTMLElement; footer: HTMLElement } {
  const body = h('div', 'panel-body scroll');
  const footer = h('div', 'panel-footer');
  const p = h('div', `panel ornate ${cls}`, null,
    h('div', 'panel-header', null,
      h('div', 'panel-title gold-text', { text: title }),
      sub ? h('div', 'panel-sub', { text: sub }) : null,
      h('div', 'divider panel-divider')),
    body, footer);
  return { panel: p, body, footer };
}

export function navBtn(label: string, onClick: () => void, cls = 'btn', extra?: Record<string, string>): HTMLButtonElement {
  const b = h('button', cls, { 'data-nav': '', type: 'button', ...(extra ?? {}) }, label);
  b.addEventListener('click', onClick);
  return b;
}
export function backBtn(ctx: ScreenCtx): HTMLButtonElement {
  const b = h('button', 'btn btn-s back-btn', { 'data-nav': '', type: 'button' });
  b.innerHTML = `<span class="key">Esc</span>`;
  b.append(t('common.back'));
  b.addEventListener('click', () => ctx.nav.back());
  return b;
}
export function escBack(ctx: ScreenCtx) {
  return (e: KeyboardEvent): boolean => {
    const typing = e.target instanceof HTMLInputElement;
    if (e.key === 'Escape' || (e.key === 'Backspace' && !typing)) { ctx.nav.back(); return true; }
    return false;
  };
}
export function icon(svg: string, cls = ''): HTMLElement {
  return h('span', `ico ${cls}`, { html: svg });
}
export function lockIcon(): string { return uiIcon('lock'); }

/** Label/value pair in the engraved-ledger style. */
export function ledger(label: string, value: string | HTMLElement, cls = ''): HTMLElement {
  return h('div', `ledger ${cls}`, null, h('span', 'ledger-l', { text: label }), h('span', 'ledger-dots'),
    typeof value === 'string' ? h('span', 'ledger-v', { text: value }) : value);
}
export function pips(n: number, max: number): HTMLElement {
  const p = h('div', 'pips');
  for (let i = 0; i < max; i++) p.append(h('span', i < n ? 'pip on' : 'pip'));
  return p;
}

// Tiny DOM helpers for the UI layer (no framework). Everything UI-side builds elements through `h()` so markup stays
// typed and cheap; hot paths (HUD, damage numbers) cache refs and only write on change via `Text`/`Bar` helpers.
import { ELEMENTS, type ElementId } from '../data/elements';

type Attrs = Record<string, string | number | boolean | undefined | null | EventListener>;
type Child = Node | string | number | null | undefined | false;

/** Create an element. `cls` may hold several classes; attrs starting with `on` become listeners; `html` sets innerHTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, attrs?: Attrs | null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (attrs) {
    for (const k in attrs) {
      const v = attrs[k];
      if (v === undefined || v === null || v === false) continue;
      if (k === 'html') el.innerHTML = String(v);
      else if (k === 'text') el.textContent = String(v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k === 'style') el.setAttribute('style', String(v));
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'object' ? c : String(c));
  return el;
}

/** 고정 조작 버튼은 다른 손가락으로 스틱을 잡고 있어도 동작해야 한다.
 *  두 번째 손가락에는 브라우저의 click이 생기지 않을 수 있어 버튼 안에서 뗀 터치만 직접 처리한다. */
export function touchButton<T extends HTMLElement>(el: T): T {
  el.addEventListener('touchend', e => {
    if (!e.cancelable) return;
    e.preventDefault();
    const finger = e.changedTouches[0];
    if (finger && el.contains(document.elementFromPoint(finger.clientX, finger.clientY))) el.click();
  }, { passive: false });
  return el;
}

/** 긴 터치 패널에만 표시한다. 한 줄 정도 겹쳐 넘겨서 읽던 위치를 놓치지 않게 한다. */
export function scrollMoreButton(view: HTMLElement) {
  const button = h('button', 'scroll-more', {
    hidden: true, type: 'button',
    onclick: () => view.scrollBy({ top: Math.max(1, view.clientHeight - 36), behavior: 'smooth' }),
  }, '↓ 아래 더 보기');
  const update = () => {
    const end = view.scrollHeight - view.clientHeight;
    button.hidden = end < 2;
    // 끝에 도달하더라도 양옆 버튼의 위치는 그대로 유지한다.
    button.style.visibility = end - view.scrollTop < 2 ? 'hidden' : '';
  };
  new ResizeObserver(update).observe(view);
  new MutationObserver(update).observe(view, { childList: true });
  view.addEventListener('scroll', update);
  return button;
}

/** Element from an SVG/HTML string (first element child). */
export function frag(html: string): HTMLElement {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
}

export const hex = (n: number): string => '#' + n.toString(16).padStart(6, '0');
export const elCore = (e: ElementId): string => hex(ELEMENTS[e].core);
export const elSecondary = (e: ElementId): string => hex(ELEMENTS[e].secondary);
export const elDark = (e: ElementId): string => hex(ELEMENTS[e].dark);
/** A readable "ui" colour per element: core, except dark/gravity whose cores are too dim or too pink for text. */
export function elUi(e: ElementId): string {
  if (e === 'dark') return '#b57ae8';
  if (e === 'gravity') return '#ff86e4';
  return elCore(e);
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${m < 10 ? '0' : ''}${m}:${s % 60 < 10 ? '0' : ''}${s % 60}`;
}
export function fmtNum(n: number): string {
  if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M';
  if (n >= 1e4) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
  return Math.round(n).toLocaleString('ko-KR');
}
export const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** Text node writer that only touches the DOM when the value changes. */
export class LiveText {
  private last = '\u0000';
  constructor(readonly el: HTMLElement) {}
  set(v: string | number): void {
    const s = String(v);
    if (s !== this.last) { this.last = s; this.el.textContent = s; }
  }
}
/** Scale-X bar writer (transform only, quantised to 1/1000). */
export class LiveBar {
  private last = -1;
  constructor(readonly el: HTMLElement) {}
  set(f: number): void {
    const q = Math.round(clamp(f, 0, 1) * 1000);
    if (q !== this.last) { this.last = q; this.el.style.transform = `scaleX(${q / 1000})`; }
  }
}
/** Class toggler that only writes on change. */
export class LiveClass {
  private state = new Map<string, boolean>();
  constructor(readonly el: Element) {}
  set(cls: string, on: boolean): void {
    if (this.state.get(cls) === on) return;
    this.state.set(cls, on);
    this.el.classList.toggle(cls, on);
  }
}
/** CSS custom property writer (only on change). */
export class LiveVar {
  private last = '';
  constructor(readonly el: HTMLElement, readonly name: string) {}
  set(v: string | number): void {
    const s = String(v);
    if (s !== this.last) { this.last = s; this.el.style.setProperty(this.name, s); }
  }
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Restart a CSS animation class on an element. */
export function pulseClass(el: Element, cls: string): void {
  el.classList.remove(cls);
  void (el as HTMLElement).offsetWidth;
  el.classList.add(cls);
}

export function clear(el: Element): void { while (el.firstChild) el.removeChild(el.firstChild); }

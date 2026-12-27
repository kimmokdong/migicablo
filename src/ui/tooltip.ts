// One tooltip system for the whole UI. Any element can carry a tip in one of two ways:
//   - `data-tip="<kind>:<arg>"` resolved by a registered resolver (glossary terms, chips, spell / passive / relic ids), or
//   - `setTip(el, () => content)` for tips built from live values (stat breakdowns, the 내 상태 panel, enemy tags).
// It opens on mouse hover (short delay) and on keyboard / gamepad focus (immediately), is position: fixed (no layout
// shift), clamps itself inside the viewport, and never covers the card its anchor sits in: it goes beside that card
// (right, else left), at the anchor's height.
// Nesting (max depth 2): a term inside an open tip opens its own tip beside the first. A tip that holds such terms
// accepts the pointer, and every tip waits a short grace delay before closing, so the pointer can travel from the
// anchor into the tip. Keyboard: the offer screen's F key steps into the terms of the open tip (`innerTargets`).
import './tooltip.css';
import { h, clear } from './dom';
import { touchDevice } from './touch';

export interface TipRow { label: string; value?: string; note?: string; cls?: string; icon?: string; tip?: string /* the label is a term: data-tip spec */ }
export interface TipTable {
  head: string[];                                           // column headers (Lv.1 … Lv.5)
  rows: Array<{ label: string; cells: string[]; changed: boolean[] }>;
  own: number;                                              // highlighted column: the owned level (−1 none)
  to: number;                                               // highlighted column: the level the card gives (−1 none)
}
export interface TipContent {
  title?: string;
  kicker?: string;            // small line above the title (category)
  icon?: string;              // html (svg / img)
  accent?: string;            // css colour for the title rule / icon well
  body?: string[];            // paragraphs (glossary terms inside are marked and open nested tips)
  rows?: TipRow[];
  sections?: Array<{ title: string; rows: TipRow[] }>;
  table?: TipTable;
  foot?: string;
  wide?: boolean;             // tables: allow a wider box
  termId?: string;            // the term this tip explains (not marked again inside its own body)
}
export type TipFn = () => TipContent | null;
type Resolver = (arg: string, el: HTMLElement) => TipContent | null;

const resolvers = new Map<string, Resolver>();
const bound = new WeakMap<HTMLElement, TipFn>();
let textRenderer: ((text: string, skip?: string) => Node) | null = null;

/** Register a resolver for `data-tip="<kind>:<arg>"`. */
export function registerTip(kind: string, fn: Resolver): void { resolvers.set(kind, fn); }
/** Attach a live tip to an element (marks it with `data-tip="fn"` so delegation finds it). */
export function setTip<T extends HTMLElement>(el: T, fn: TipFn): T { bound.set(el, fn); el.dataset.tip = 'fn'; return el; }
/** How body text is rendered (the glossary marks terms in it); plain text when unset. */
export function setTipTextRenderer(fn: (text: string, skip?: string) => Node): void { textRenderer = fn; }

function resolve(el: HTMLElement): TipContent | null {
  const fn = bound.get(el);
  if (fn) return fn();
  const spec = el.dataset.tip ?? '';
  const c = spec.indexOf(':');
  const r = c > 0 ? resolvers.get(spec.slice(0, c)) : undefined;
  return r ? r(spec.slice(c + 1), el) : null;
}

const HOVER_DELAY = 180;
const NEST_DELAY = 140;
const GRACE = 280;
const GAP = 12;
const MARGIN = 8;
const MAX_DEPTH = 2;

interface Layer { el: HTMLElement; anchor: HTMLElement | null }

export class Tooltip {
  private layers: Layer[] = [];
  private timer = 0;
  private graceTimer = 0;
  private over: Element | null = null;

  constructor(private root: HTMLElement) {
    for (let d = 0; d < MAX_DEPTH; d++) {
      const el = h('div', `tip${d ? ' tip-nested' : ''}`, { role: 'tooltip', 'aria-hidden': 'true' });
      root.append(el);
      this.layers.push({ el, anchor: null });
    }
    root.addEventListener('pointerover', (e) => this.onOver(e));
    root.addEventListener('pointerout', (e) => {
      this.over = e.relatedTarget instanceof Element ? e.relatedTarget : null;
      const map = e.target instanceof Element && e.target.closest('.hud-map');
      if (map && !map.contains(this.over)) {
        // 지도 밖으로 나가면 열기 예약까지 취소한다. 메뉴의 중첩 툴팁만 이동 유예를 둔다.
        window.clearTimeout(this.timer);
        if (this.anchor && map.contains(this.anchor)) this.hide();
        return;
      }
      this.scheduleCheck();
    });
    root.addEventListener('focusin', (e) => this.onFocus(e));
    root.addEventListener('focusout', () => this.scheduleCheck(0));
    window.addEventListener('blur', () => this.hide());
    // 크기를 바꿔도 이미 열린 설명이 이전 화면 좌표에 남지 않게 한다.
    if (touchDevice) {
      window.addEventListener('resize', () => {
        for (const [depth, {el, anchor}] of this.layers.entries()) {
          if (!anchor) break;
          if (!anchor.getClientRects().length) { this.hideFrom(depth); break; }
          this.place(el, anchor, depth);
        }
      });
      root.addEventListener('scroll', e => {
        if (this.anchor && e.target instanceof Element && e.target.contains(this.anchor)) this.hide();
      }, true);
    }
  }
  /** The first (outer) tip element. */
  get el(): HTMLElement { return this.layers[0].el; }

  private depthOf(n: Element): number {
    for (let d = 0; d < MAX_DEPTH; d++) if (this.layers[d].anchor && this.layers[d].el.contains(n)) return d + 1;
    return 0;
  }
  private target(n: EventTarget | null): HTMLElement | null {
    const el = n instanceof Element ? n.closest<HTMLElement>('[data-tip]') : null;
    return el && this.root.contains(el) ? el : null;
  }
  private onOver(e: PointerEvent): void {
    if (e.pointerType === 'touch') return;
    this.over = e.target instanceof Element ? e.target : null;
    const t = this.target(e.target);
    if (!t) { this.scheduleCheck(); return; }
    const d = this.depthOf(t);
    if (d >= MAX_DEPTH) return;
    if (this.layers[d].anchor === t) { window.clearTimeout(this.timer); return; }
    window.clearTimeout(this.timer);
    const delay = d > 0 ? NEST_DELAY : this.layers[0].anchor ? 60 : HOVER_DELAY;
    this.timer = window.setTimeout(() => this.showAt(t, d), delay);
  }
  private onFocus(e: FocusEvent): void {
    const el = e.target as HTMLElement | null;
    if (!el || !el.dataset.tip) { this.scheduleCheck(0); return; }
    const d = this.depthOf(el);
    if (d >= MAX_DEPTH) return;
    window.clearTimeout(this.timer);
    this.showAt(el, d);
  }
  /** Close (after the grace delay) every layer that neither the pointer nor the focus is in any more. */
  private scheduleCheck(delay = GRACE): void {
    window.clearTimeout(this.graceTimer);
    this.graceTimer = window.setTimeout(() => this.check(), delay);
  }
  private alive(d: number): boolean {
    const L = this.layers[d];
    if (!L.anchor) return false;
    const act = document.activeElement;
    const inL = (n: Element | null) => !!n && (L.anchor!.contains(n) || L.el.contains(n));
    if (inL(this.over) || inL(act)) return true;
    return d + 1 < MAX_DEPTH && this.alive(d + 1);
  }
  private check(): void {
    for (let d = MAX_DEPTH - 1; d >= 0; d--) if (this.layers[d].anchor && !this.alive(d)) this.hideFrom(d);
  }

  /** Show the tip of `anchor` (resolved now) as the outer tip. */
  show(anchor: HTMLElement): void { this.showAt(anchor, this.depthOf(anchor)); }
  private showAt(anchor: HTMLElement, d: number): void {
    if (!anchor.isConnected || d >= MAX_DEPTH) return;
    const c = resolve(anchor);
    if (!c) { this.hideFrom(d); return; }
    this.hideFrom(d + 1);
    const L = this.layers[d];
    L.anchor?.classList.remove('tip-active');
    L.anchor = anchor;
    anchor.classList.add('tip-active');
    L.el.classList.toggle('map-tip', !!anchor.closest('.hud-map'));
    L.el.classList.toggle('spell-tip', anchor.classList.contains('sp-spell'));
    this.render(L.el, c, d);
    if (touchDevice) L.el.scrollTop = 0;
    L.el.classList.add('on');
    this.place(L.el, anchor, d);
  }
  private hideFrom(d: number): void {
    for (let i = d; i < MAX_DEPTH; i++) {
      const L = this.layers[i];
      L.anchor?.classList.remove('tip-active');
      L.anchor = null;
      L.el.classList.remove('on', 'live');
    }
  }
  hide(): void { window.clearTimeout(this.timer); window.clearTimeout(this.graceTimer); this.hideFrom(0); }
  /** Per frame (cheap): close when an anchor left the DOM or got hidden (offer resolved, panel closed …). */
  update(): void {
    for (let d = 0; d < MAX_DEPTH; d++) {
      const a = this.layers[d].anchor;
      if (a && (!a.isConnected || a.getClientRects().length === 0)) { this.hideFrom(d); break; }
    }
  }
  get isOpen(): boolean { return !!this.layers[0].anchor; }
  /** The anchor of the outer tip. */
  get anchor(): HTMLElement | null { return this.layers[0].anchor; }
  /** Focusable terms inside the outer tip (keyboard nesting: the offer's F key steps into them). */
  innerTargets(): HTMLElement[] {
    return this.layers[0].anchor ? Array.from(this.layers[0].el.querySelectorAll<HTMLElement>('[data-tip]')) : [];
  }

  private render(el: HTMLElement, c: TipContent, depth: number): void {
    clear(el);
    el.style.setProperty('--tip-c', c.accent ?? 'var(--gold)');
    el.classList.toggle('wide', !!c.wide);
    if (c.title || c.icon || c.kicker) {
      const head = h('div', 'tip-head');
      if (c.icon) head.append(h('span', 'tip-ico', { html: c.icon }));
      const tt = h('div', 'tip-tt');
      if (c.kicker) tt.append(h('div', 'tip-kicker', { text: c.kicker }));
      if (c.title) tt.append(h('div', 'tip-title', { text: c.title }));
      head.append(tt);
      el.append(head);
    }
    // nested terms only in the outer tip (max depth 2)
    const text = (s: string): Node => (textRenderer && depth + 1 < MAX_DEPTH ? textRenderer(s, c.termId) : document.createTextNode(s));
    for (const p of c.body ?? []) { const para = h('p', 'tip-body'); para.append(text(p)); el.append(para); }
    const rows = (list: TipRow[]): HTMLElement => {
      const g = h('div', 'tip-rows');
      for (const r of list) {
        const row = h('div', `tip-row${r.cls ? ' ' + r.cls : ''}`);
        const l = h('span', 'tip-l');
        if (r.icon) l.append(h('span', 'tip-row-ico', { html: r.icon }));
        // a row label can itself be a term (reaction names …): it opens a nested tip in the outer tip
        if (r.tip && depth + 1 < MAX_DEPTH) l.append(h('span', 'term', { 'data-tip': r.tip, tabindex: '-1', text: r.label }));
        else l.append(document.createTextNode(r.label));
        row.append(l, h('span', 'tip-v num', { text: r.value ?? '' }));
        if (r.note) row.append(h('span', 'tip-n', { text: r.note }));
        g.append(row);
      }
      return g;
    };
    if (c.rows?.length) el.append(rows(c.rows));
    for (const s of c.sections ?? []) { el.append(h('div', 'tip-sec', { text: s.title })); el.append(rows(s.rows)); }
    if (c.table) {
      const tb = c.table;
      const table = h('table', 'tip-table');
      const hr = h('tr');
      hr.append(h('th'));
      tb.head.forEach((x, i) => hr.append(h('th', `${i === tb.own ? 'own' : ''}${i === tb.to ? ' to' : ''}`.trim() || null, { text: x })));
      table.append(h('thead', null, null, hr));
      const body = h('tbody');
      for (const r of tb.rows) {
        const tr = h('tr');
        tr.append(h('th', 'rl', { text: r.label }));
        r.cells.forEach((v, i) => tr.append(h('td', [i === tb.own ? 'own' : '', i === tb.to ? 'to' : '', r.changed[i] ? 'chg' : ''].filter(Boolean).join(' ') || null, { text: v })));
        body.append(tr);
      }
      table.append(body);
      el.append(table);
    }
    if (c.foot) el.append(h('div', 'tip-foot', { text: c.foot }));
    // a tip holding terms accepts the pointer, so it can be hovered into (nested tips)
    el.classList.toggle('live', !!el.querySelector('[data-tip]'));
  }

  private place(el: HTMLElement, anchor: HTMLElement, depth: number): void {
    el.style.left = '0px'; el.style.top = '0px';
    if (touchDevice) el.classList.toggle('tip-scroll', el.scrollHeight > el.clientHeight + 1);
    const vw = window.innerWidth, vh = window.innerHeight;
    const style = touchDevice ? getComputedStyle(document.documentElement) : null;
    const inset = (side: string) => MARGIN + (parseFloat(style?.getPropertyValue('--safe-' + side) || '') || 0);
    const minX = inset('l'), minY = inset('t'), maxX = vw - inset('r'), maxY = vh - inset('b');
    const w = el.offsetWidth, hgt = el.offsetHeight;
    const a = anchor.getBoundingClientRect();
    // the box not to cover: the outer tip (nested), the card / panel row the anchor sits in, else the anchor itself
    const box = (depth > 0 ? this.layers[depth - 1].el : (anchor.closest('.card, .sp-row, .tip-avoid') ?? anchor)).getBoundingClientRect();
    const right = box.right + GAP + w <= maxX, left = box.left - GAP - w >= minX;
    let x: number, y: number;
    if (right || left) {
      x = right ? box.right + GAP : box.left - GAP - w;
      y = a.top + a.height / 2 - Math.min(hgt / 2, 40);
    } else {
      // no room beside the box: below it (or above), centred on the anchor
      x = a.left + a.width / 2 - w / 2;
      y = box.bottom + GAP + hgt <= maxY ? box.bottom + GAP : box.top - GAP - hgt;
    }
    x = Math.max(minX, Math.min(maxX - w, x));
    y = Math.max(minY, Math.min(maxY - hgt, y));
    // 휴대폰에서는 큰 마법 설명이 내 상태 창의 닫기 버튼 위로 겹치지 않게 한다.
    const close = touchDevice && anchor.closest('.sp')?.querySelector('.sp-x')?.getBoundingClientRect();
    if (close && y < close.bottom && x + w > close.left && close.left - GAP - w >= minX) {
      x = close.left - GAP - w;
    }
    el.style.left = `${Math.round(x)}px`; el.style.top = `${Math.round(y)}px`;
  }
}

let instance: Tooltip | null = null;
export function installTooltip(root: HTMLElement): Tooltip { instance ??= new Tooltip(root); return instance; }
export function tooltip(): Tooltip | null { return instance; }

// 터치로 버튼의 설명을 읽은 뒤 손을 떼도 선택되지는 않는다. 짧은 탭과 스크롤은 그대로 둔다.
export function inspectOnHold(card: HTMLElement) {
  let timer = 0, inspecting = false;
  card.addEventListener('touchstart', e => {
    window.clearTimeout(timer);
    const term = e.target instanceof Element && e.target.closest<HTMLElement>('[data-tip]');
    if (term && e.touches.length === 1) timer = window.setTimeout(() => {
      if (!term.isConnected) return;
      inspecting = true;
      tooltip()?.show(term);
    }, 380);
  }, { passive: true });
  card.addEventListener('touchmove', () => window.clearTimeout(timer), { passive: true });
  const end = (e: TouchEvent) => {
    window.clearTimeout(timer);
    if (!inspecting) return;
    if (e.cancelable) e.preventDefault();
    inspecting = false;
    tooltip()?.hide();
  };
  card.addEventListener('touchend', end, { passive: false });
  card.addEventListener('touchcancel', end);
}

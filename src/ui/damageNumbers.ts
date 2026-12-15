// Floating combat text on ONE 2D canvas (cheaper than 150 DOM nodes: no style recalc / layout, one composite layer).
// Driven by `hit` events; positions re-projected every frame through the supplied worldToScreen callback so numbers
// stay attached to the world while the camera moves. Pooled, capped per frame, DoT ticks merged per enemy / 0.25 s.
import type { SimEvent } from '../sim/api';
import type { ElementId } from '../data/elements';
import { elUi } from './dom';

export type WorldToScreen = (x: number, y: number, z: number, out: { x: number; y: number; visible: boolean }) => void;

const F_CRIT = 1, F_WEAK = 2, F_RESIST = 4, F_DOT = 8, F_REACTION = 16;
const MAX_LIVE = 90;                 // was 220 — past ~90 the numbers hide the fight instead of describing it
const SPAWN_CAP_PER_FRAME = 12;
const DOT_MERGE = 0.25;
const HIT_MERGE = 0.3;               // ordinary hits on the same enemy within this window add up into one number
const LIFE = 0.85, LIFE_CRIT = 1.05;

interface Num {
  alive: boolean; x: number; y: number; z: number; amount: number; text: string; color: string; size: number;
  age: number; life: number; vx: number; flags: number; enemy: number; dot: boolean;
}

export class DamageNumbers {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private pool: Num[] = [];
  private live: Num[] = [];
  private dotIndex = new Map<number, Num>();     // enemy id → open DoT accumulator
  private hitIndex = new Map<number, Num>();     // enemy id → open ordinary-hit accumulator
  private spawnedThisFrame = 0;
  private w2s: WorldToScreen | null = null;
  private tmp = { x: 0, y: 0, visible: false };
  private dpr = 1;
  // 'AA Num' = bundled 900 digits face (src/ui/fonts.ts); 'AA Sans' covers anything else without synthetic bold
  private fontFamily = '"AA Num","AA Sans","Pretendard","Noto Sans KR","Malgun Gothic",sans-serif';
  enabled = true;
  detail?: 'very-low' | 'low';
  private drawn = false;
  /** UI root font-size (px) so number sizes follow the ui-scale. */
  remPx = 16;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dmg-canvas';
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
    this.ctx = this.canvas.getContext('2d')!;
    for (let i = 0; i < MAX_LIVE; i++) this.pool.push(this.blank());
  }
  private blank(): Num { return { alive: false, x: 0, y: 0, z: 0, amount: 0, text: '', color: '#fff', size: 1, age: 0, life: 1, vx: 0, flags: 0, enemy: -1, dot: false }; }

  setWorldToScreen(fn: WorldToScreen | null): void { this.w2s = fn; }
  get count(): number { return this.live.length; }

  push(e: Extract<SimEvent, { t: 'hit' }>): void {
    if (!this.enabled || e.amount <= 0) return;
    const dot = (e.flags & F_DOT) !== 0;
    if (dot) {
      const open = this.dotIndex.get(e.enemy);
      if (open && open.alive && open.age < (this.detail ? 0.4 : DOT_MERGE)) {
        open.amount += e.amount; open.text = fmt(open.amount);
        open.x = e.x; open.y = e.y; open.z = e.z;
        return;
      }
    }
    const critNow = (e.flags & F_CRIT) !== 0;
    if (!dot && !critNow) {
      // rapid spells hit the same enemy many times a second: one growing number reads better than a column of small ones
      const open = this.hitIndex.get(e.enemy);
      if (open && open.alive && !open.dot && open.age < (this.detail ? 0.45 : HIT_MERGE) && (open.flags & F_CRIT) === 0) {
        open.amount += e.amount; open.text = fmt(open.amount); open.age = Math.min(open.age, 0.08);
        open.x = e.x; open.y = e.y; open.z = e.z; open.flags |= e.flags & (F_WEAK | F_REACTION);
        return;
      }
    }
    const cap = this.detail === 'very-low' ? 24 : this.detail ? 40 : MAX_LIVE;
    const perFrame = this.detail === 'very-low' ? 4 : this.detail ? 7 : SPAWN_CAP_PER_FRAME;
    if (this.spawnedThisFrame >= perFrame) return;
    if (this.live.length > cap) return;
    let n = this.live.length < cap ? this.pool.pop() : undefined;
    if (!n) {
      // 저사양에서는 치명타를 우선 보존한다. 재사용 전 이전 적의 합산 대상에서도 제거한다.
      let oi = -1;
      for (let i = 0; i < this.live.length; i++) {
        if (this.detail && (this.live[i].flags & F_CRIT)) continue;
        if (oi < 0 || this.live[i].age > this.live[oi].age) oi = i;
      }
      if (oi < 0) return;
      n = this.live.splice(oi, 1)[0];
      this.unindex(n);
    }
    this.spawnedThisFrame++;
    const crit = (e.flags & F_CRIT) !== 0, weak = (e.flags & F_WEAK) !== 0, resist = (e.flags & F_RESIST) !== 0;
    n.alive = true; n.x = e.x; n.y = e.y; n.z = e.z; n.amount = e.amount; n.text = fmt(e.amount);
    n.flags = e.flags; n.enemy = e.enemy; n.dot = dot; n.age = 0;
    n.life = crit ? LIFE_CRIT : LIFE;
    n.vx = (Math.random() - 0.5) * 1.6;
    n.color = resist ? '#9aa0ad' : dot ? shade(elUi(e.element as ElementId), 0.8) : elUi(e.element as ElementId);
    n.size = resist ? 0.78 : dot ? 0.8 : 1;
    if (weak) n.size *= 1.25;
    if (crit) n.size *= 1.35;
    if ((e.flags & F_REACTION) !== 0) n.size *= 1.15;
    this.live.push(n);
    if (dot) this.dotIndex.set(e.enemy, n); else if (!crit) this.hitIndex.set(e.enemy, n);
  }

  handleEvents(events: SimEvent[]): void {
    for (const e of events) if (e.t === 'hit') this.push(e);
  }

  clearAll(): void {
    for (const n of this.live) { n.alive = false; this.pool.push(n); }
    this.live.length = 0; this.dotIndex.clear(); this.hitIndex.clear();
  }

  update(dt: number): void {
    this.spawnedThisFrame = 0;
    if (!this.live.length && !this.drawn) return;
    this.drawn = false;
    const cv = this.canvas;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(cv.clientWidth * dpr), H = Math.round(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    this.dpr = dpr;
    const c = this.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, W, H);
    if (!this.live.length || !this.w2s) {
      for (const n of this.live) n.age += dt;
      this.reap();
      return;
    }
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineJoin = 'round';
    const base = this.remPx * 1.05 * dpr;
    let lastFont = '';
    for (const n of this.live) {
      n.age += dt;
      if (n.age >= n.life) continue;
      this.w2s(n.x, n.y + 1.2, n.z, this.tmp);
      if (!this.tmp.visible) continue;
      this.drawn = true;
      const k = n.age / n.life;
      const crit = (n.flags & F_CRIT) !== 0;
      // pop-in scale then settle; rise with ease-out
      const pop = crit ? (k < 0.12 ? 1 + 0.9 * (1 - k / 0.12) : 1) : (k < 0.08 ? 0.6 + 5 * k : 1);
      const rise = (1 - (1 - k) * (1 - k)) * 34 * dpr * (n.dot ? 0.6 : 1);
      const x = this.tmp.x * dpr + n.vx * k * 22 * dpr;
      const y = this.tmp.y * dpr - rise;
      const alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
      const size = Math.round(base * n.size * pop);
      const font = `${crit ? 900 : 800} ${size}px ${this.fontFamily}`;
      if (font !== lastFont) { c.font = font; lastFont = font; }
      c.globalAlpha = alpha;
      let text = n.text;
      if (n.flags & F_WEAK) text = n.text + '▲';
      else if (n.flags & F_RESIST) text = n.text + '▼';
      c.lineWidth = Math.max(2, size * 0.16);
      c.strokeStyle = 'rgba(8,4,10,0.92)';
      c.strokeText(text, x, y);
      if (crit) {
        c.fillStyle = '#fff6dc';
        c.fillText(text, x, y);
        c.globalAlpha = alpha * 0.85;
        c.fillStyle = n.color;
        c.fillText(text, x, y + size * 0.06);
      } else {
        c.fillStyle = n.color;
        c.fillText(text, x, y);
      }
    }
    c.globalAlpha = 1;
    this.reap();
  }

  private unindex(n: Num): void {
    const index = n.dot ? this.dotIndex : this.hitIndex;
    if (index.get(n.enemy) === n) index.delete(n.enemy);
  }

  private reap(): void {
    let w = 0;
    for (let i = 0; i < this.live.length; i++) {
      const n = this.live[i];
      if (n.age < n.life) { this.live[w++] = n; continue; }
      n.alive = false;
      this.unindex(n);
      this.pool.push(n);
    }
    this.live.length = w;
  }
}

function fmt(v: number): string {
  if (v >= 10000) return (v / 1000).toFixed(v >= 100000 ? 0 : 1) + 'k';
  return v < 10 ? (Math.round(v * 10) / 10).toString() : Math.round(v).toString();
}
function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return `rgb(${r},${g},${b})`;
}

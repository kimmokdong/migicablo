// World-anchored labels over functional objects (projected each frame like the damage numbers).
//   ≤ NEAR m  : emblem + name                         (so a prop that DOES something announces itself)
//   ≤ DETAIL m: + one line "what it gives" / why not   (or the first time this kind is met in the run, from NEAR)
//   used / done: a dim '사용함' plate, only close by    (never the full plate)
//   the object the interact prompt is about: name only (the prompt already says the rest)
// At most MAX plates, nearest first. Decorative props never get one (only world.pois of a functional kind).
import type { PoiView, SimApi } from '../sim/api';
import { EnemyState } from '../sim/api';
import type { WorldData } from '../world/types';
import type { WorldToScreen } from './damageNumbers';
import { h } from './dom';
import { t } from '../i18n/index';
import { ARENA_COLORS, arenaName } from './sealGuide';
import { isFunctional, poiEmblem, poiName, poiGives, poiReason, kindColor } from './poiInfo';

const NEAR = 13, DETAIL = 6.5, USED_NEAR = 7, MAX = 3, FIRST_HOLD = 7;
/** The plate hangs BELOW the object, at the near (camera-side, +z) edge of its footprint: the VFX beacon and its
 *  floating emblem own the space above. Footprint = interactRadius − 2.5 (§9.4); the seal's start radius is not its size. */
const FOOT: Record<string, number> = { seal: 3.2 };
const footOf = (v: PoiView): number => FOOT[v.kind] ?? Math.max(0.8, v.interactRadius - 2.5);
/** keep plates out of the top HUD band and off the screen edges (px) */
const TOP_PX = 118, EDGE_PX = 90;

interface Plate { el: HTMLElement; ico: HTMLElement; name: HTMLElement; sub: HTMLElement; kind: string; sig: string; on: boolean; }

export class Nameplates {
  readonly el: HTMLElement;
  private plates: Plate[] = [];
  private guardMarks = new Map<number, HTMLElement>();
  private visibleGuards = new Set<number>();
  spellBar: HTMLElement | null = null;
  private firstSeen = new Map<string, number>();   // kind → seconds of forced detail left (first contact this run)
  private pick: Array<{ v: PoiView; d: number }> = [];
  private tmp = { x: 0, y: 0, visible: false };
  /** key label shown in the "walk to the device and press …" line */
  key = 'G';

  constructor() {
    this.el = h('div', 'poi-plates');
    for (let i = 0; i < MAX; i++) {
      const ico = h('span', 'pp-ico'), name = h('span', 'pp-name'), sub = h('span', 'pp-sub');
      const el = h('div', 'pp', null, ico, h('span', 'pp-txt', null, name, sub));
      this.el.append(el);
      this.plates.push({ el, ico, name, sub, kind: '', sig: '', on: false });
    }
  }
  reset(): void {
    this.firstSeen.clear();
    for (const p of this.plates) { p.sig = ''; p.kind = ''; this.show(p, false); }
    for (const el of this.guardMarks.values()) el.remove();
    this.guardMarks.clear();
  }
  /** Force the emblems to be rebuilt (painted art arrived). */
  refreshIcons(): void { for (const p of this.plates) p.kind = ''; }

  update(dt: number, views: readonly PoiView[], sim: SimApi, world: WorldData | null, w2s: WorldToScreen | null, promptId: number, hidden: boolean): void {
    const p = sim.player;
    this.updateGuards(views, sim, hidden ? null : w2s);
    for (const [k, v] of this.firstSeen) if (v > 0) this.firstSeen.set(k, v - dt);
    const pick = this.pick; pick.length = 0;
    if (w2s && !hidden) {
      for (const v of views) {
        if (!isFunctional(v.kind)) continue;
        if (v.kind === 'seal' && (v.state === 'channel' || v.state === 'paused')) continue;   // the objective panel owns it
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        const spent = v.state === 'used' || v.state === 'done' || v.state === 'boss';
        if (d > (spent ? USED_NEAR : NEAR)) continue;
        if (!spent && !this.firstSeen.has(v.kind)) this.firstSeen.set(v.kind, FIRST_HOLD);
        pick.push({ v, d });
      }
      // usable / live ones first, then by distance
      pick.sort((a, b) => (+isSpent(a.v) - +isSpent(b.v)) || a.d - b.d);
    }
    const ctx = { sim, world };
    const vw = this.el.clientWidth || innerWidth;
    const bar = this.spellBar;
    const barRight = bar ? bar.offsetLeft + bar.offsetWidth : 0;
    const barTop = bar?.offsetTop ?? Infinity;
    for (let i = 0; i < MAX; i++) {
      const pl = this.plates[i], it = pick[i];
      if (!it) { this.show(pl, false); continue; }
      const { v, d } = it;
      w2s!(v.x, v.y + 0.2, v.z + footOf(v) * 0.85, this.tmp);
      if (!this.tmp.visible) { this.show(pl, false); continue; }
      const spent = isSpent(v);
      const prompt = v.id === promptId;
      if (prompt) { this.show(pl, false); continue; }   // the prompt already shows emblem, verb and what it gives
      const first = (this.firstSeen.get(v.kind) ?? 0) > 0;
      let sub = '';
      if (spent) sub = t(v.kind === 'seal' ? 'poi.state.done' : 'poi.usedTag');
      else if (!prompt && (d <= DETAIL || first || v.reason === 'poi.guarded')) {
        if (v.kind === 'seal' && v.state === 'idle' && d > v.interactRadius) sub = t('poi.sealApproach', { key: this.key });
        else sub = v.usable || v.kind === 'core' ? poiGives(v, ctx) : poiReason(v, ctx) || poiGives(v, ctx);
      }
      const mode = spent ? 'spent' : !v.usable ? 'blocked' : '';
      const sig = `${v.kind}|${sub}|${mode}|${first ? 1 : 0}|${prompt ? 1 : 0}`;
      const arena = v.kind === 'seal' ? world?.pois.find(p => p.id === v.id)?.arena?.kind : undefined;
      if (pl.kind !== (arena ?? v.kind)) {
        pl.kind = arena ?? v.kind; pl.ico.innerHTML = poiEmblem(v.kind);
        pl.name.textContent = arena ? arenaName(arena) : poiName(v.kind);
        pl.el.style.setProperty('--pc', arena ? ARENA_COLORS[arena] : kindColor(v.kind));
      }
      if (sig !== pl.sig) {
        pl.sig = sig;
        pl.sub.textContent = sub;
        pl.el.classList.toggle('spent', spent); pl.el.classList.toggle('blocked', mode === 'blocked');
        pl.el.classList.toggle('first', first && !spent); pl.el.classList.toggle('compact', prompt);
        pl.el.classList.toggle('has-sub', !!sub);
      }
      // fade with distance (full inside DETAIL)
      const a = spent ? 0.75 : d <= DETAIL ? 1 : Math.max(0.55, 1 - (d - DETAIL) / (NEAR - DETAIL) * 0.45);
      pl.el.style.opacity = a.toFixed(2);
      const x = Math.min(vw - EDGE_PX, Math.max(EDGE_PX, this.tmp.x));
      // 왼쪽 아래 마법 슬롯과 겹칠 때는 안내판을 슬롯 위에 둔다.
      const bottom = x < barRight + EDGE_PX ? barTop - 48 : Infinity;
      const y = Math.max(TOP_PX, Math.min(bottom, this.tmp.y));
      pl.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      this.show(pl, true);
    }
  }
  /** 같은 종류의 일반 적과 섞여도 처치 대상이 보이도록 수호하는 지점의 문양을 띄운다. */
  private updateGuards(views: readonly PoiView[], sim: SimApi, w2s: WorldToScreen | null): void {
    const e = sim.enemies;
    this.visibleGuards.clear();
    if (w2s && e.guardPoi) for (let i = 0; i < e.count; i++) {
      if (!e.guardPoi[i] || e.state[i] === EnemyState.Dying) continue;
      const v = views[e.guardPoi[i] - 1];
      if (!v) continue;
      w2s(e.x[i], e.y[i] + e.radius[i] * 2 + 0.8, e.z[i], this.tmp);
      if (!this.tmp.visible) continue;
      let el = this.guardMarks.get(e.id[i]);
      if (!el) {
        el = h('span', 'poi-guard', { html: poiEmblem(v.kind) });
        el.style.setProperty('--pc', kindColor(v.kind));
        this.el.append(el); this.guardMarks.set(e.id[i], el);
      }
      this.visibleGuards.add(e.id[i]);
      el.style.transform = `translate(${this.tmp.x}px, ${this.tmp.y}px)`;
    }
    for (const [id, el] of this.guardMarks) {
      if (!this.visibleGuards.has(id)) { el.remove(); this.guardMarks.delete(id); }
    }
  }
  private show(p: Plate, on: boolean): void { if (p.on !== on) { p.on = on; p.el.classList.toggle('on', on); } }
}
const isSpent = (v: PoiView): boolean => v.state === 'used' || v.state === 'done' || v.state === 'boss';

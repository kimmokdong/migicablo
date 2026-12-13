// Seal objective panel (top-centre, under the clock) + guide arrow. Driven by sim.poiViews() every frame — the panel
// shows the sim's own progress / seconds, never an estimate:
//   channel  → '봉인 가동 중' · bar · '12 / 25초' · '원 안에 머무르세요'
//   paused   → '봉인 중단됨' (amber) · bar · seconds · '원 안으로 돌아가세요 …' + an arrow beside the player that points
//              back to the ring (distance to the ring edge in metres)
//   done     → a short gold '봉인 해제 n/req' moment, then the panel goes away (the seals row keeps the result)
// Idle seals have no panel (the nameplate / prompt explain them).
import type { PoiView, SimApi } from '../sim/api';
import type { WorldData } from '../world/types';
import { arenaWarden } from './sealGuide';
import type { WorldToScreen } from './damageNumbers';
import { h, LiveText, LiveBar, LiveClass } from './dom';
import { t } from '../i18n/index';
import { poiEmblem } from './poiInfo';

const DONE_HOLD = 2.4;
const GUIDE_R = 92;   // px from the player's screen position to the arrow

export class SealObjective {
  readonly el: HTMLElement;
  readonly guide: HTMLElement;
  private cls: LiveClass; private title: LiveText; private time: LiveText; private sub: LiveText; private fill: LiveBar;
  private gArrow: HTMLElement; private gDist: LiveText; private gOn = false;
  private prev = new Map<number, string>();
  private doneT = 0;
  private tmpA = { x: 0, y: 0, visible: false }; private tmpB = { x: 0, y: 0, visible: false };
  /** id of the seal shown now (−1 none) */
  activeId = -1;

  constructor() {
    this.el = h('div', 'obj');
    const ico = h('span', 'obj-ico', { html: poiEmblem('seal') });
    const title = h('span', 'obj-title'); const time = h('span', 'obj-time num');
    const bar = h('div', 'obj-bar'); const fill = h('i', 'fill'); bar.append(fill);
    const sub = h('div', 'obj-sub');
    this.el.append(ico, h('div', 'obj-main', null, h('div', 'obj-top', null, title, time), bar, sub));
    this.cls = new LiveClass(this.el); this.title = new LiveText(title); this.time = new LiveText(time);
    this.sub = new LiveText(sub); this.fill = new LiveBar(fill);
    this.guide = h('div', 'obj-guide');
    this.gArrow = h('i', 'og-arrow', { html: '<svg viewBox="0 0 24 24"><path d="M3 12 L18 4 L14 12 L18 20 Z" fill="currentColor" stroke="#1a0d04" stroke-width="1.2" stroke-linejoin="round"/></svg>' });
    const gd = h('span', 'og-dist num');
    this.guide.append(this.gArrow, gd);
    this.gDist = new LiveText(gd);
  }

  reset(): void { this.prev.clear(); this.doneT = 0; this.activeId = -1; this.cls.set('on', false); this.showGuide(false); }

  /** Re-render the emblem (painted art may have arrived). */
  refreshIcon(): void { const i = this.el.querySelector('.obj-ico'); if (i) i.innerHTML = poiEmblem('seal'); }

  update(dt: number, views: readonly PoiView[], sim: SimApi, w2s: WorldToScreen | null, world?: WorldData | null): void {
    let act: PoiView | null = null;
    for (const v of views) {
      if (v.kind !== 'seal') continue;
      const was = this.prev.get(v.id);
      if (was !== v.state) {
        if (v.state === 'done' && (was === 'channel' || was === 'paused')) this.doneT = DONE_HOLD;
        this.prev.set(v.id, v.state);
      }
      if ((v.state === 'channel' || v.state === 'paused') && (!act || v.state === 'channel')) act = v;
    }
    if (this.doneT > 0 && !sim.pendingOffer) this.doneT -= dt;   // the relic choice opens at once: hold the moment for after it
    const p = sim.player;
    if (act) {
      this.activeId = act.id;
      const paused = act.state === 'paused';
      const total = Math.round(act.secondsTotal);
      const cur = Math.min(total, Math.floor(act.secondsTotal - act.secondsLeft));
      this.cls.set('on', true); this.cls.set('paused', paused); this.cls.set('done', false);
      this.title.set(t(paused ? 'objective.paused' : 'objective.channel'));
      this.time.set(t('objective.time', { cur, total }));
      const arena = world?.pois.find(poi => poi.id === this.activeId)?.arena;
      this.sub.set(paused ? t('objective.pausedSub') : [t('objective.hold'), arena && arenaWarden(arena.kind)].filter(Boolean).join('  /  '));
      this.fill.set(act.progress);
      // guide arrow while outside the ring
      const d = Math.hypot(act.x - p.x, act.z - p.z);
      if (paused && w2s) {
        w2s(p.x, p.y + 1, p.z, this.tmpA); w2s(act.x, act.y, act.z, this.tmpB);
        let dx = this.tmpB.x - this.tmpA.x, dy = this.tmpB.y - this.tmpA.y;
        const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
        const x = this.tmpA.x + dx * GUIDE_R, y = this.tmpA.y + dy * GUIDE_R;
        this.guide.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        this.gArrow.style.transform = `rotate(${(Math.atan2(dy, dx) * 180 / Math.PI + 180).toFixed(1)}deg)`;
        this.gDist.set(t('objective.dist', { n: Math.max(1, Math.ceil(d - act.ringRadius)) }));
        this.showGuide(this.tmpA.visible);
      } else this.showGuide(false);
      return;
    }
    this.activeId = -1;
    this.showGuide(false);
    if (this.doneT > 0) {
      this.cls.set('on', true); this.cls.set('paused', false); this.cls.set('done', true);
      this.title.set(t('objective.done', { n: sim.sealsActivated, req: sim.sealsRequired }));
      this.time.set(''); this.fill.set(1);
      const missing = Math.max(0, sim.sealsRequired - sim.sealsActivated);
      this.sub.set(missing > 0 ? t('objective.doneSub', { n: missing }) : t('objective.doneCore'));
      return;
    }
    this.cls.set('on', false);
  }
  private showGuide(on: boolean): void { if (on !== this.gOn) { this.gOn = on; this.guide.classList.toggle('on', on); } }
}

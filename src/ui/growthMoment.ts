// The spike of a run: a spell evolves / fuses / becomes legendary (user: "융합하면 뽕맛 확 올라야"). The pick happens on
// the paused offer screen, so the instant after it closes the player is not aiming yet: a centre-screen title card.
//   evolve    (≈1.4 s): the old diamond flares → the new form's diamond → kind line "진화" + name + one plain line
//                       (the form's headline feature) → the icon flies down into its slot (SlotMorph.land pops it there).
//   fuse      (≈2.0 s): the two consumed diamonds slide together → flash → the new diamond, two-colour burst, bigger;
//                       line = "마법 칸 1개가 비었습니다 · <headline>".
//   legendary (≈2.2 s): as fuse, larger and gold.
// The rest of the HUD dims a little; nothing blocks input (pointer-events none). An offer opening mid-card cuts it short
// (the slot still pops); a change that arrives while an offer is pending waits until it closes. Reduced motion: no
// slides / fly, a short static card.
import type { ElementId } from '../data/elements';
import { SPELLS } from '../data/spells/index';
import { h, elUi, prefersReducedMotion } from './dom';
import { t, has, spellName } from '../i18n/index';
import { spellIcon } from './icons';
import './grow.css';
import type { SlotMorph } from './slotMorph';

export type GrowthKind = 'evolve' | 'fuse' | 'legendary';
interface Job { kind: GrowthKind; id: string; before: string[]; slot?: number; removed?: number }

/** Capture tooling only: a dev page may set `window.__growSlow` (with CSS animations slowed to match) to film the card
 *  frame by frame. 1 in play. */
export const growSlow = (): number => (globalThis as { __growSlow?: number }).__growSlow ?? 1;

const TIMING: Record<GrowthKind, { total: number; reveal: number; fly: number }> = {
  evolve: { total: 1400, reveal: 260, fly: 330 },
  fuse: { total: 2000, reveal: 620, fly: 380 },
  legendary: { total: 2200, reveal: 680, fly: 400 },
};

/** The form's headline feature in plain words: the first part of its first feature line (spell.<id>.lv1). */
export function headline(id: string): string {
  const key = SPELLS[id]?.levelLines?.[0]?.[0];
  if (!key || !has(key)) return '';
  const s = t(key);
  const first = s.split(' · ')[0];
  return s.length <= 46 ? s : first;
}

export class GrowthMoment {
  readonly el: HTMLElement;
  private queue: Job[] = [];
  private playing: { job: Job; timers: number[]; anims: Animation[]; landed: boolean; dest: HTMLElement | null; t0: number; hurry: () => void } | null = null;

  constructor(private hud: HTMLElement, private morph: SlotMorph) {
    this.el = h('div', 'grow-layer');
  }

  reset(): void { this.queue.length = 0; this.cut(false); }

  /** `spellChange` evolve / fuse / legendary. `slot` = the slot the result occupies, `removed` = (fuse) the second
   *  parent's slot before the shift (§9.9); the slot snapshot is the fallback for both and gives the consumed ids.
   *  At most ONE card waits: a further change while one waits just pops its slot (no card), and a waiting card makes the
   *  playing one hurry to its landing once its name has been on screen. */
  enqueue(kind: GrowthKind, id: string, slot?: number, removed?: number): void {
    const job: Job = { kind, id, before: this.morph.snapshot(id), slot, removed };
    if (this.queue.length >= (this.playing ? 1 : 2)) { this.morph.land(id, kind === 'evolve' ? 'evolve' : 'fuse', job.before, slot, removed); return; }
    this.queue.push(job);
    this.playing?.hurry();
  }

  /** Per frame: start the next job when no offer is open; cut the card short when one opens. */
  update(offerOpen: boolean): void {
    if (offerOpen) { if (this.playing) this.cut(true); return; }
    if (!this.playing && this.queue.length) this.play(this.queue.shift()!);
  }

  get active(): boolean { return !!this.playing; }

  private play(job: Job): void {
    const reduced = prefersReducedMotion();
    const tm = TIMING[job.kind];
    const def = SPELLS[job.id];
    const els = (def?.elements ?? []) as ElementId[];
    const c1 = elUi(els[0] ?? 'fire'), c2 = elUi(els[1] ?? els[0] ?? 'fire');
    const consumed = job.before.filter((id) => id && id !== job.id && !this.morph.slotOf(id));

    const burst = h('div', 'gc-burst');
    const rays = h('div', 'gc-rays');
    const dia = h('div', 'gc-dia gc-new', null, h('div', 'gc-ico', { html: spellIcon(job.id) }));
    const stage = h('div', 'gc-stage', null, h('div', 'gc-bg', null, burst, rays));
    const olds: HTMLElement[] = [];
    // evolution: the consumed base spell flares and becomes the new form; fusion: the two consumed diamonds merge
    const srcs = job.kind === 'evolve' ? consumed.slice(0, 1) : consumed.slice(0, 2);
    for (const id of srcs) { const o = h('div', 'gc-dia gc-old', null, h('div', 'gc-ico', { html: spellIcon(id) })); olds.push(o); stage.append(o); }
    stage.append(dia, h('div', 'gc-flash'));
    const kindKey = job.kind === 'evolve' ? 'hud.growEvolve' : job.kind === 'fuse' ? 'hud.growFuse' : 'hud.growLegend';
    const head = headline(job.id);
    const line = job.kind === 'evolve' ? head : [t('hud.slotFreed'), head].filter(Boolean).join(' · ');
    const text = h('div', 'gc-words', null, h('div', 'gc-text', null,
      h('div', 'gc-kind', { text: t(kindKey) }),
      h('div', 'gc-name', { text: spellName(job.id) }),
      line ? h('div', 'gc-line', { text: line }) : null));
    const card = h('div', `grow-card ${job.kind}${reduced ? ' still' : ''}`, { style: `--c1:${c1};--c2:${c2};--gt:${tm.total}ms;--gr:${tm.reveal}ms` }, stage, text);
    this.el.replaceChildren(card);
    this.hud.classList.add('growth-dim');
    const dest = this.morph.slotOf(job.id, job.slot);
    dest?.classList.add('grow-wait');
    const p = { job, timers: [] as number[], anims: [] as Animation[], landed: false, dest, t0: performance.now(), hurry: (): void => {} };
    this.playing = p;

    if (!reduced) {
      // the old diamonds: evolve = flare in place; fuse = slide in from both sides and meet in the middle
      olds.forEach((o, i) => {
        const from = srcs.length === 2 ? (i === 0 ? -1 : 1) * 9 : 0;
        p.anims.push(o.animate([
          { transform: `translate(${from}rem, 0) scale(${srcs.length === 2 ? 0.8 : 1})`, opacity: 0, filter: 'brightness(1)' },
          { transform: `translate(${from * 0.85}rem, 0) scale(0.9)`, opacity: 1, offset: 0.2 },
          { transform: 'translate(0, 0) scale(0.95)', opacity: 1, filter: 'brightness(2.2)', offset: 0.88 },
          { transform: 'translate(0, 0) scale(1.15)', opacity: 0, filter: 'brightness(4)' },
        ], { duration: tm.reveal, easing: 'cubic-bezier(.55,0,.35,1)', fill: 'forwards' }));
      });
    }
    // fly: the new diamond shrinks into its slot, then the slot pops (SlotMorph)
    const fly = (): void => {
      const slot = this.morph.slotOf(job.id, job.slot);
      card.classList.add('out');
      if (!slot || reduced) { this.land(); return; }
      const a = dia.getBoundingClientRect(), b = slot.querySelector('.sd-wrap')?.getBoundingClientRect() ?? slot.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
      const s = b.width / Math.max(1, a.width);
      const an = dia.animate([
        { transform: 'translate(0, 0) scale(1)', opacity: 1 },
        { transform: `translate(${dx * 0.25}px, ${dy * 0.1 - 30}px) scale(0.8)`, opacity: 1, offset: 0.25 },
        { transform: `translate(${dx}px, ${dy}px) scale(${s})`, opacity: 0.9 },
      ], { duration: tm.fly, easing: 'cubic-bezier(.6,0,.8,.6)', fill: 'forwards' });
      p.anims.push(an);
      an.onfinish = () => this.land();
    };
    let flown = false;
    const flyOnce = (): void => { if (!flown) { flown = true; fly(); } };
    p.timers.push(window.setTimeout(flyOnce, (reduced ? 900 : tm.total - tm.fly) * growSlow()));
    // another card is waiting: fly as soon as the name has been readable for a moment (≈ reveal + 0.45 s)
    p.hurry = (): void => {
      if (flown || reduced) return;
      const left = (tm.reveal + 450) * growSlow() - (performance.now() - p.t0);
      p.timers.push(window.setTimeout(flyOnce, Math.max(0, left)));
    };
    if (this.queue.length) p.hurry();   // the next card is already waiting
  }

  /** The icon reached its slot (or the card was cut): slot flourish, card gone, HUD back. */
  private land(): void {
    const p = this.playing; if (!p || p.landed) return;
    p.landed = true;
    p.dest?.classList.remove('grow-wait');
    this.morph.land(p.job.id, p.job.kind === 'evolve' ? 'evolve' : 'fuse', p.job.before, p.job.slot, p.job.removed);
    this.finish();
  }
  private finish(): void {
    const p = this.playing; if (!p) return;
    for (const tmr of p.timers) clearTimeout(tmr);
    for (const a of p.anims) { a.onfinish = null; a.cancel(); }
    this.playing = null;
    p.dest?.classList.remove('grow-wait');
    this.el.replaceChildren();
    this.hud.classList.remove('growth-dim');
  }
  /** Stop now (an offer opened / run reset); `pop` = still play the slot flourish. */
  private cut(pop: boolean): void {
    if (!this.playing) return;
    if (pop) this.land(); else this.finish();
  }
}

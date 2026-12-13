// Spell slot growth on the HUD (FX_CONTRACT §9.8): evolved / fused spells are single complete forms, and the moment a
// spell evolves or fuses is a spike the slot itself should show.
//   · growthReady(spells)  — which Lv5 (mastered) base slots could evolve / fuse now: SimApi.growthOptions() when the
//                            sim has it, else the recipes (EVOLUTIONS, FUSIONS by element pair).
//   · SlotMorph            — tracks the slot ids; when the title card (growthMoment.ts) lands the new form in its slot,
//                            that slot plays a ~1.1 s transformation (frame burst, the new icon landing); for a fusion
//                            the consumed spell's icon flies from its old slot into the result and the freed position
//                            visibly empties.
import type { SpellSlotView, GrowthOption } from '../sim/api';
import type { ElementId } from '../data/elements';
import { pairKey } from '../data/elements';
import { EVOLUTIONS, FUSIONS } from '../data/spells/index';
import { h } from './dom';
import { spellIcon } from './icons';
import { growSlow } from './growthMoment';

export type Growth = '' | 'evolve' | 'fuse';

/** Per slot: '' · 'evolve' (an evolution of this mastered base spell is not owned yet) · 'fuse' (a fusion with another
 *  mastered base spell of a different element is available). Show the rarer two-spell opportunity first. */
export function growthReady(spells: ReadonlyArray<SpellSlotView | null | undefined>, out: Growth[], opts?: readonly GrowthOption[] | null): Growth[] {
  out.length = spells.length;
  if (opts) {
    // the sim's own list (§9.9 growthOptions: mastery, ownership, banish, element pool — what the offers draw from)
    for (let i = 0; i < spells.length; i++) out[i] = '';
    for (const o of opts) if (o.slot >= 0 && o.slot < out.length) out[o.slot] = o.fuse?.length ? 'fuse' : o.evolve ? 'evolve' : '';
    return out;
  }
  // fallback (mock sims): the recipes
  const owned = new Set<string>();
  for (const s of spells) if (s) owned.add(s.id);
  for (let i = 0; i < spells.length; i++) {
    const a = spells[i]; out[i] = '';
    if (!a || !a.mastered || a.tier !== 0) continue;
    if (EVOLUTIONS.some((ev) => ev.from === a.id && !owned.has(ev.to))) out[i] = 'evolve';
    for (let j = 0; j < spells.length; j++) {
      const b = spells[j];
      if (j === i || !b || !b.mastered || b.tier !== 0) continue;
      const ea = a.elements[0] as ElementId, eb = b.elements[0] as ElementId;
      if (ea === eb) continue;
      const r = FUSIONS[pairKey(ea, eb)];
      if (r && !owned.has(r.result)) { out[i] = 'fuse'; break; }
    }
  }
  return out;
}

const DUR = 1100;

export class SlotMorph {
  private cur: string[] = [];
  private before: string[] = [];
  constructor(private roots: HTMLElement[], private host: HTMLElement) {}

  reset(): void { this.cur = []; this.before = []; }

  /** Called every frame after the slots were rendered: tracks the slot ids (for "what was consumed"). */
  update(spells: ReadonlyArray<SpellSlotView | null | undefined>): void {
    let changed = spells.length !== this.cur.length;
    for (let i = 0; !changed && i < spells.length; i++) if ((spells[i]?.id ?? '') !== this.cur[i]) changed = true;
    if (changed) { this.before = this.cur; this.cur = spells.map((s) => s?.id ?? ''); }
  }

  /** Slot ids just before the change that produced `id` (`cur` if the slots have not re-rendered yet). */
  snapshot(id: string): string[] { return (this.cur.includes(id) ? this.before : this.cur).slice(); }
  /** Root of the slot that holds `id` now (the title card flies its icon there). */
  slotOf(id: string, slot?: number): HTMLElement | null {
    const k = slot !== undefined && slot >= 0 ? slot : this.cur.indexOf(id);
    return k >= 0 ? this.roots[k] ?? null : null;
  }

  /** The slot-side flourish once the new form lands: frame pop + ring, and for a fusion the consumed spell flying in
   *  from its old slot and the freed position flashing as it empties. */
  land(id: string, kind: 'evolve' | 'fuse', before: string[], slot?: number, removed?: number): void {
    const k = slot !== undefined && slot >= 0 ? slot : this.cur.indexOf(id);
    if (k >= 0) this.play(k, kind, before, removed);
  }

  private play(k: number, kind: 'evolve' | 'fuse', before: string[], removed?: number): void {
    const root = this.roots[k]; if (!root) return;
    root.classList.remove('morph-evolve', 'morph-fuse'); void root.offsetWidth;
    root.classList.add(kind === 'evolve' ? 'morph-evolve' : 'morph-fuse');
    setTimeout(() => root.classList.remove('morph-evolve', 'morph-fuse'), (DUR + 50) * growSlow());
    const hostR = this.host.getBoundingClientRect(), dst = root.getBoundingClientRect();
    if (kind !== 'fuse') return;
    // the consumed second parent: its old slot is `removed` (sim, §9.9) — else inferred from the slot ids before / now
    const gone = removed !== undefined && removed >= 0
      ? (before[removed] ? [{ id: before[removed], i: removed }] : [])
      : before.map((id, i) => ({ id, i })).filter((x) => x.id && !this.cur.includes(x.id));
    for (const g of gone) {
      if (g.i === k) continue;                         // the result took this one's place
      const src = this.roots[g.i]?.getBoundingClientRect(); if (!src) continue;
      const ghost = h('div', 'slot-ghost', { html: spellIcon(g.id) });
      ghost.style.left = `${src.left - hostR.left + src.width / 2}px`; ghost.style.top = `${src.top - hostR.top + src.height * 0.42}px`;
      this.host.append(ghost);
      const dx = dst.left - src.left, dy = dst.top - src.top;
      ghost.animate([
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1 },
        { transform: 'translate(-50%, -50%) translateY(-1.2rem) scale(1.1)', opacity: 1, offset: 0.25 },
        { transform: `translate(-50%, -50%) translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0.2 },
      ], { duration: 650, easing: 'cubic-bezier(.5,0,.6,1)', fill: 'forwards' }).onfinish = () => ghost.remove();
    }
    // the position that is empty now (the fusion frees one slot; later spells shift left) shows it emptying
    // later spells shift down by one, so the position that empties is the last one that was filled
    const filled = this.cur.filter(Boolean).length;
    const freed = removed !== undefined && removed >= 0 ? filled
      : this.cur.length < before.length ? this.cur.length : this.cur.findIndex((id, i) => !id && before[i]);
    const fr = freed >= 0 ? this.roots[freed] : null;
    if (fr) { fr.classList.remove('morph-freed'); void fr.offsetWidth; fr.classList.add('morph-freed'); setTimeout(() => fr.classList.remove('morph-freed'), (DUR + 50) * growSlow()); }
  }
}

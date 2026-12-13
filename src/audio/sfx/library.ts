// The sound registry: every Recipe gets a stable integer index; buffers are rendered asynchronously in small batches
// (critical sounds first) so loading never blocks the main thread for long. Pair (fusion fallback) recipes are created
// and rendered lazily the first time an unknown element pair is heard.

import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { renderRecipe, variantCount } from '../synth/render';
import { yieldFrame } from '../synth/core';
import type { Layer, Recipe } from '../synth/layers';
import { PALETTES } from './elements';
import { pairRecipe, signatureRecipes } from './signatures';
import { feedbackRecipes } from './feedback';
import { ambientRecipes } from './ambient';
import { instrumentRecipes } from './instruments';
import { loadMagicBank, usesMagic, withMagic } from './magic';

export interface SoundDef {
  idx: number; id: string; recipe: Recipe;
  buffers: AudioBuffer[] | null;
  pending: boolean;
  lastVariant: number; lastTime: number;
}

function elementRecipes(): Recipe[] {
  const R: Recipe[] = [];
  for (const el of ELEMENT_IDS) {
    const p = PALETTES[el];
    const sr = el === 'earth' || el === 'gravity' || el === 'dark' ? 24000 : undefined;
    R.push({ sr, id: `cast.${el}`, dur: p.castDur, layers: p.cast(0), vol: 0.55, send: 0.15, prio: 3, max: 4, gap: 0.04, group: 'cast' });
    R.push({ sr, id: `cast.${el}.big`, dur: p.castDur * 1.6, layers: p.cast(1), vol: 0.7, send: 0.25, prio: 3, max: 3, gap: 0.05, group: 'castBig' });
    R.push({ sr, id: `impact.${el}`, dur: p.impactDur, layers: p.impact(0), vol: 0.7, send: 0.25, prio: 3, max: 5, gap: 0.03, group: 'impact' });
    R.push({ sr, id: `impact.${el}.big`, dur: p.impactDur * 1.7, layers: p.impact(1), stereo: true, vol: 0.9, send: 0.35, prio: 4, max: 3, gap: 0.05, group: 'impactBig' });
    R.push({ sr, id: `hit.${el}`, dur: 0.3, layers: p.hit(), vol: 0.26, send: 0.05, prio: 1, max: 4, gap: 0.03, group: 'hit' });
    R.push({ sr, id: `loop.${el}`, dur: 3.5, loop: true, stereo: true, layers: p.loop(), vol: 0.5, send: 0.2, prio: 2, max: 2, group: 'loop' });
  }
  return R;
}

/** Loops: stretch every layer so it sustains through the render (+ crossfade) — the loop must not breathe. */
function loopify(r: Recipe): Recipe {
  if (!r.loop) return r;
  const hold = r.dur + (r.xfade ?? Math.min(0.6, r.dur * 0.25)) + 0.6;
  const layers = r.layers.map((L): Layer => {
    const c = { ...L, env: { a: 0.01, h: hold, d: 0.3 }, at: 0 } as Layer;
    if (c.k === 'crackle' || c.k === 'bubbles' || c.k === 'grains') {
      const scale = (hold + 0.3) / c.len;
      c.len = hold + 0.3;
      if (c.k !== 'crackle') c.n = Math.round(c.n * Math.max(1, scale));
    }
    return c;
  });
  return { ...r, layers };
}

/** Long, dark, low-centroid sounds rendered at 24 kHz (measured centroid < 1 kHz; nothing above 12 kHz worth keeping). */
const LOW_SR = new Set(['core.open', 'amb.thunderFar', 'boss.intro', 'death.boss', 'boss.defeat', 'amb.riftGroan', 'run.defeat', 'warn.collapse',
  'warn.collapseStart', 'warn.weather', 'poi.sealHum', 'poi.altar', 'poi.cursed', 'poi.tablet', 'amb.rift.loop', 'amb.heat.loop', 'amb.eclipse.loop',
  'amb.lowGrav.loop', 'amb.fog.loop', 'player.death', 'prog.curse', 'prog.mastery', 'hostile.summon', 'hostile.zone.loop', 'sig.thunderstorm.loop',
  'sig.infernoTornado.loop', 'sig.hellfire.loop', 'seal.pause', 'seal.progress', 'player.hurt', 'player.heartbeat', 'run.victory', 'death.elite',
  'mus.bass.33', 'mus.bass.39', 'mus.bass.45', 'mus.taiko', 'mus.frame', 'mus.str.45', 'mus.str.51', 'mus.str.57']);

const PRIORITY_PREFIX = ['hit.', 'ui.', 'cast.', 'impact.', 'kill.', 'player.', 'pickup.', 'mus.', 'loop.', 'amb.'];

export class SoundLibrary {
  readonly defs: SoundDef[] = [];
  private byId = new Map<string, SoundDef>();
  rendered = 0; renderMs = 0; bytes = 0;
  private queue: SoundDef[] = [];
  private pumping = false;
  private bank: AudioBuffer | null = null;
  private bankLoading: Promise<void> | null = null;
  onReady: ((d: SoundDef) => void) | null = null;

  constructor() {
    const all = [...elementRecipes(), ...signatureRecipes(), ...feedbackRecipes(), ...ambientRecipes(), ...instrumentRecipes()];
    for (const r of all) this.register(r);
  }

  register(r: Recipe): SoundDef {
    const ex = this.byId.get(r.id);
    if (ex) return ex;
    if (r.sr === undefined && LOW_SR.has(r.id)) r = { ...r, sr: 24000 };
    const d: SoundDef = { idx: this.defs.length, id: r.id, recipe: loopify(r), buffers: null, pending: false, lastVariant: -1, lastTime: -1 };
    this.defs.push(d); this.byId.set(r.id, d);
    return d;
  }

  get(id: string): SoundDef | undefined { return this.byId.get(id); }
  index(id: string): number { return this.byId.get(id)?.idx ?? -1; }
  get size(): number { return this.defs.length; }

  /** Lazily create (and queue rendering of) the generic sound for an element pair. Returns its index. */
  pair(a: ElementId, b: ElementId, action: 'cast' | 'impact' | 'loop'): number {
    const [x, y] = ELEMENT_IDS.indexOf(a) <= ELEMENT_IDS.indexOf(b) ? [a, b] : [b, a];
    const id = `pair.${x}+${y}.${action}`;
    let d = this.byId.get(id);
    if (!d) { d = this.register(pairRecipe(x, y, action)); this.enqueue(d); }
    return d.idx;
  }

  enqueue(d: SoundDef): void {
    if (d.buffers || d.pending) return;
    d.pending = true; this.queue.push(d);
    void this.pump();
  }

  /** Render everything not yet rendered. Resolves when the queue is empty. */
  renderAll(onProgress?: (done: number, total: number) => void): Promise<void> {
    const order = [...this.defs].sort((p, q) => rank(p.id) - rank(q.id));
    for (const d of order) if (!d.buffers && !d.pending) { d.pending = true; this.queue.push(d); }
    return this.pump(onProgress);
  }

  private pumpPromise: Promise<void> | null = null;
  private pump(onProgress?: (done: number, total: number) => void): Promise<void> {
    if (this.pumping && this.pumpPromise) return this.pumpPromise;
    this.pumping = true;
    this.pumpPromise = (async () => {
      const total = () => this.defs.length;
      const CONC = 4;
      // 느린 회선에서도 기본 합성음을 먼저 쓴다. 도착 전에 렌더한 마법만 나중에 교체한다.
      this.bankLoading ??= loadMagicBank().then(bank => { this.bank = bank; });
      const dry: SoundDef[] = [];
      while (this.queue.length || dry.length) {
        if (dry.length && (this.bank || !this.queue.length)) {
          await this.bankLoading;
          if (this.bank) this.queue.push(...dry);
          dry.length = 0;
          if (!this.queue.length) break;
        }
        const batch = this.queue.splice(0, CONC);
        const t0 = performance.now();
        await Promise.all(batch.map(async (d) => {
          try {
            if (!this.bank && usesMagic(d.recipe)) dry.push(d);
            const next = await renderRecipe(withMagic(d.recipe, this.bank));
            for (const b of d.buffers ?? []) this.bytes -= b.length * b.numberOfChannels * 4;
            d.buffers = next;
            for (const b of next) this.bytes += b.length * b.numberOfChannels * 4;
          } catch (e) { console.warn('[audio] render failed', d.id, e); d.buffers ??= []; }
          if (d.pending) {
            d.pending = false; this.rendered++;
            this.onReady?.(d);
          }
        }));
        this.renderMs += performance.now() - t0;
        onProgress?.(this.rendered, total());
        await yieldFrame();
      }
      this.pumping = false;
    })();
    return this.pumpPromise;
  }

  variantsOf(d: SoundDef): number { return variantCount(d.recipe); }
}

function rank(id: string): number {
  for (let i = 0; i < PRIORITY_PREFIX.length; i++) if (id.startsWith(PRIORITY_PREFIX[i])) return i;
  return PRIORITY_PREFIX.length;
}

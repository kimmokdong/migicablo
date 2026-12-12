// Playtest panel (dev / QA builds only) — 계측: rates over the last 10 s of SIM time, read from sim.stats deltas only
// (damageBySpell, reactionCounts, manaIn.reaction, manaSpent, kills). No event subscription: the scene's single
// drainEvents() per frame stays untouched, and a paused sim (panel open, offer) does not age the window.
import type { SimApi } from '../../sim/api';

interface Snap {
  t: number; total: number; bySpell: Record<string, number>; rx: Record<string, number>;
  manaRx: number; manaSpent: number; kills: number; dmgRx: number; dmgDot: number;
}
export interface MeterView {
  span: number;                        // seconds the rates cover (≤ WINDOW)
  dps: number; dpsRx: number; dpsDot: number;
  slots: Array<{ id: string; dps: number }>;
  reactions: number; reactPerSec: number; topReactions: Array<{ id: string; n: number }>;
  manaRxPerSec: number; manaSpentPerSec: number;
  kills: number; killsSinceReset: number; sinceReset: number;
}

const WINDOW = 10, STEP = 0.25;

function sum(r: Record<string, number> | undefined): number { let s = 0; if (r) for (const k in r) s += r[k]; return s; }
function snap(sim: SimApi): Snap {
  const s = sim.stats;
  return {
    t: sim.time, total: sum(s.damageBySpell), bySpell: { ...s.damageBySpell }, rx: { ...s.reactionCounts },
    manaRx: s.manaIn?.reaction ?? 0, manaSpent: s.manaSpent ?? 0, kills: s.kills,
    dmgRx: s.damageReaction ?? 0, dmgDot: s.damageDot ?? 0,
  };
}

export class Meter {
  private snaps: Snap[] = [];
  private base: Snap | null = null;
  private sim: SimApi | null = null;

  reset(sim: SimApi | null = this.sim): void {
    this.sim = sim; this.snaps.length = 0; this.base = sim ? snap(sim) : null;
    if (sim) this.snaps.push(this.base!);
  }

  /** Call every frame. Samples every STEP s of sim time; a time jump (setTime) or a new run restarts the window. */
  sample(sim: SimApi): void {
    if (sim !== this.sim || !this.base) { this.reset(sim); return; }
    const last = this.snaps[this.snaps.length - 1];
    const dt = sim.time - last.t;
    if (dt < 0 || dt > 5) { this.reset(sim); return; }
    if (dt < STEP) return;
    this.snaps.push(snap(sim));
    while (this.snaps.length > 2 && sim.time - this.snaps[1].t >= WINDOW) this.snaps.shift();
  }

  view(sim: SimApi): MeterView {
    if (sim !== this.sim || !this.base) this.reset(sim);
    const now = snap(sim), old = this.snaps[0] ?? now, base = this.base ?? now;
    const span = Math.max(1e-3, now.t - old.t), per = (a: number, b: number) => (span > 0.2 ? (a - b) / span : 0);
    const slots = sim.player.spells.map((s) => ({ id: s.id, dps: per(now.bySpell[s.id] ?? 0, old.bySpell[s.id] ?? 0) }));
    const rxD: Array<{ id: string; n: number }> = [];
    let rxN = 0;
    for (const k in now.rx) { const n = now.rx[k] - (old.rx[k] ?? 0); if (n > 0) { rxD.push({ id: k, n }); rxN += n; } }
    rxD.sort((a, b) => b.n - a.n);
    return {
      span: span > 0.2 ? span : 0,
      dps: per(now.total, old.total), dpsRx: per(now.dmgRx, old.dmgRx), dpsDot: per(now.dmgDot, old.dmgDot), slots,
      reactions: rxN, reactPerSec: per(rxN, 0), topReactions: rxD.slice(0, 3),
      manaRxPerSec: per(now.manaRx, old.manaRx), manaSpentPerSec: per(now.manaSpent, old.manaSpent),
      kills: now.kills - old.kills, killsSinceReset: now.kills - base.kills, sinceReset: Math.max(0, now.t - base.t),
    };
  }
}

// Event queue with per-step caps. Events are small plain objects (allowed by TECHNICAL_DESIGN §3.3) but bounded:
// per step at most STEP_CAP events in total and HIT_CAP 'hit' / STATUS_CAP 'status' events (the noisiest kinds);
// the undrained backlog is bounded by BACKLOG_CAP (headless runs that never drain simply stop accumulating).
// Dropped counts are tracked for diagnostics.

import type { SimEvent } from './api';

export const STEP_CAP = 480;
export const HIT_CAP = 220;
export const STATUS_CAP = 80;
export const BACKLOG_CAP = 6000;

export class EventQueue {
  list: SimEvent[] = [];
  private stepTotal = 0; private stepHits = 0; private stepStatus = 0;
  dropped = 0;
  /** When false, events are counted but not stored (headless bots that do not need them). */
  record = true;
  /** Optional listener for aggregated stats (bot runner); called for every accepted event. */
  tap: ((e: SimEvent) => void) | null = null;

  beginStep(): void { this.stepTotal = 0; this.stepHits = 0; this.stepStatus = 0; }

  push(e: SimEvent): void {
    // Critical events are never dropped.
    const critical = e.t === 'levelUp' || e.t === 'runEnd' || e.t === 'boss' || e.t === 'seal' || e.t === 'announce' ||
      e.t === 'spellChange' || e.t === 'poi' || e.t === 'ultimate';
    if (!critical) {
      if (this.stepTotal >= STEP_CAP) { this.dropped++; return; }
      if (e.t === 'hit') { if (this.stepHits >= HIT_CAP) { this.dropped++; return; } this.stepHits++; }
      else if (e.t === 'status') { if (this.stepStatus >= STATUS_CAP) { this.dropped++; return; } this.stepStatus++; }
    }
    this.stepTotal++;
    if (this.tap) this.tap(e);
    if (!this.record) return;
    if (this.list.length >= BACKLOG_CAP && !critical) { this.dropped++; return; }
    this.list.push(e);
  }

  drain(): SimEvent[] { const l = this.list; this.list = []; return l; }
}

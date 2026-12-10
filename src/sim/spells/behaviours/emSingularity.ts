// [W3] emSingularity 전자기 특이점 (lightning+gravity fusion, tier 3) — a singularity that gathers enemies (strong pull)
// and every tick arcs between everything it holds (one `chain` event 'emArc' connecting the core and held enemies).
// L2 bigger/longer, L3 collapses into a damaging nova on expiry (burst 'emNova', knockback outward).
// fx 'emSingularity': radius = pull radius; data[0] = hold radius (arcs reach enemies inside it); data[1] = number of
// enemies held (arced) at the last tick (0..params.held, drives intensity); phase 1 active, 2 collapsing (last 0.3 s).
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { applyPull } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const HOLD_FRAC = 0.55;
const MAX_HELD = 12;
const COLLAPSE_T = 0.3;

export const emSingularity: SpellBehaviour = {
  kind: 'emSingularity',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'emSingularity', x: t.x, y: 1.2, z: t.z, radius: p.radius * CAST.area, life: p.life * CAST.dur + COLLAPSE_T, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.data[0] = f.radius * HOLD_FRAC;
    f.tickT = 0.2;
  },
};

function nova(ctx: SimCtx, f: FxRt): void {
  ctx.events.push({ t: 'burst', kind: 'emNova', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const s = fxSpec(f, f.dmg * 2.5);
  s.status = 'shock'; s.status2 = 'stagger'; s.knock = 8; s.originX = f.x; s.originZ = f.z;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'gravity', f.depth);
}

registerSpellFx('emSingularity', (ctx, f) => {
  const p = f.params;
  if (f.phase === 1 && f.age >= f.life - COLLAPSE_T) {
    f.phase = 2;
    if (p?.nova) nova(ctx, f);
  }
  f.power = f.phase === 2 ? envelope(f.age, f.life, 0, COLLAPSE_T) : envelope(f.age, f.life, 0.25, 0);
  if (f.phase === 2) return;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const pull = p?.pull ?? 17;
  for (let j = 0; j < n; j++) applyPull(ctx, Q[j], f.x, f.z, pull, 0.1);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.48;
  const hr = f.data[0];
  const pts: number[] = [f.x, f.y + 0.3, f.z];
  const s = fxSpec(f);
  s.status = 'shock';
  let held = 0;
  const maxHeld = p?.held ?? MAX_HELD;
  for (let j = 0; j < n && held < maxHeld; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z;
    const rr = hr + e.radius[i];
    if (dx * dx + dz * dz > rr * rr) continue;
    pts.push(e.x[i], e.y[i] + 1, e.z[i]);
    hitEnemy(ctx, i, s);
    held++;
  }
  f.data[1] = held;
  if (held > 0) ctx.events.push({ t: 'chain', kind: 'emArc', points: pts, elements: f.elements, power: Math.min(1, 0.4 + held / maxHeld) });
  worldReaction(ctx, f.x, f.z, hr, 'lightning', f.depth);
});

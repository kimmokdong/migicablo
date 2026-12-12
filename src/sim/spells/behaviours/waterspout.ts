// waterspout 물기둥 회오리 (Water 50 / Wind 50, SPELL_DATABASE §3.3 #29) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press raises the column(s); the cooldown starts when the last one has
// slammed (anchor 'waterspout'). Mana MID: a lift-and-slam that sets up gravity / heavy combos.
// ALL NUMBERS ARE PLACEHOLDERS.
// A COLUMN r`radius` (rain +1) at the cursor for `life` s (low gravity +1 s; gale: drifts downwind 1 m/s). Non-elite,
// non-boss enemies inside are SUSPENDED (Airborne held, so they count as floating, cannot act — a Gravity hit on them
// triggers the generic Gravity Slam), max for the column's life; everything inside takes `dmg` per 0.5 s. When the
// column collapses it SLAMS everyone it held down: r4, `slam` + `perHeld` × held (cap +100) + Wet (low gravity −20 %).
// A world poison cloud inside makes it a toxic spout (+2 Poison per 0.5 s) and is consumed.
// F2: pulls enemies from r6 toward the column at 2 m/s. F3: 2 columns (the second at the densest pack 5–10 m away);
// slammed enemies bounce — a second slam at 50 % 0.5 s later.
// fx 'waterspout' (anchor): x,z, radius, phase 1 → 2 collapsing (0.3 s); data[0] = held count, data[1] = 1 toxic.
// Bursts 'spoutSlam' (r4), 'spoutBounce' (r4, F3).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, markStatusOwner, statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction, windDrift } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, V, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const QW = new Int32Array(512);

export const waterspout: SpellBehaviour = {
  kind: 'waterspout',
  cast(ctx, slot, p, t) {
    const pts: Array<[number, number]> = [[t.x, t.z]];
    if ((p.columns ?? 1) > 1) {
      for (let k = 0; k < 6; k++) {
        const a = k * 1.05, ox = t.x + Math.sin(a) * 7, oz = t.z + Math.cos(a) * 7;
        let x = ox, z = oz;
        if (densestPoint(ctx, ox, oz, 3, 3, DP) > 0) { x = DP.x; z = DP.z; }
        const d = Math.hypot(x - t.x, z - t.z);
        if (d < 5 || d > 10 || walkAt(ctx.world, x, z) !== Walk.Open) continue;
        pts.push([x, z]); break;
      }
    }
    const w = ctx.env?.weather;
    const r = ((p.radius ?? 3) + (w === 'rain' ? 1 : 0)) * CAST.area;
    const life = ((p.life ?? 3) + (w === 'lowGravity' ? 1 : 0)) * CAST.dur;
    for (const [x, z] of pts) {
      const f = spawnSpellFx(ctx, slot, { kind: 'waterspout', x, y: 0, z, radius: r, life: life + 0.3, dmg: p.dmg, phase: 1 });
      if (f) { f.n[0] = life; f.tickT = 0.5; f.hitN = 0; }
    }
  },
};

function slam(ctx: SimCtx, f: FxRt, mul: number, kind: string): void {
  const p = f.params;
  const held = f.data[0];
  const amt = ((p?.slam ?? 40) + Math.min(100, (p?.perHeld ?? 10) * held)) * mul * (ctx.env?.weather === 'lowGravity' ? 0.8 : 1);
  ctx.events.push({ t: 'burst', kind, x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: 4, elements: f.elements, power: Math.min(1, 0.4 + held / 10) });
  Object.assign(S, fxSpec(f, amt));
  S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.originX = f.x; S.originZ = f.z; S.knock = 2;
  hitCircle(ctx, f.x, f.z, 4 * CAST.area, S, null);
  worldReaction(ctx, f.x, f.z, 4, 'water', f.depth);
}

registerSpellFx('waterspout', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  const e = statusColumns(ctx.enemies as EnemyRt);
  if (f.phase === 2) {
    if (p?.bounce && f.n[1] === 1 && f.age >= f.n[0] + 0.5 - 1e-6 && f.n[2] === 0) { f.n[2] = 1; slam(ctx, f, 0.5, 'spoutBounce'); }
    return;
  }
  if (f.age >= f.n[0]) {
    f.phase = 2; f.n[1] = 1;
    // release everyone held, then slam
    for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) { const i = resolveEnemy(e, f.hitIds[k], -1); if (i >= 0) e.airT[i] = Math.min(e.airT[i], 0.1); }
    slam(ctx, f, 1, 'spoutSlam');
    if (p?.bounce) f.life = Math.max(f.life, f.age + 0.65);
    return;
  }
  if (ctx.env?.weather === 'gale') { windDrift(ctx, V); f.x += V.x * ctx.dt; f.z += V.z * ctx.dt; }
  // poison clouds make a toxic spout
  if (f.data[1] === 0) for (const o of ctx.env.objs) if (o.alive && o.kind === 'poisonCloud' && Math.hypot(o.x - f.x, o.z - f.z) <= f.radius + o.r) {
    f.data[1] = 1; if (o.fx) ctx.fx.kill(o.fx); break;
  }
  // F2 pull
  if (p?.pull) {
    const m = queryCircle(ctx, f.x, f.z, 6, QW);
    for (let j = 0; j < m; j++) { const i = QW[j]; if (e.state[i] === EnemyState.Alive && !(e.flags[i] & EF.Boss)) applyPull(ctx, i, f.x, f.z, 2, 0.15); }
  }
  // suspend
  const n = queryCircle(ctx, f.x, f.z, f.radius, QW);
  for (let j = 0; j < n; j++) {
    const i = QW[j];
    if (e.state[i] !== EnemyState.Alive || e.elite[i] > 0 || (e.flags[i] & EF.Boss)) continue;
    let known = false;
    for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) if (f.hitIds[k] === e.id[i]) { known = true; break; }
    if (!known && f.hitN < f.hitIds.length) { f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = ctx.time; f.hitN++; f.data[0]++; }
    markStatusOwner(ctx, i, 'airborne', e.airT[i] > 0);       // reaction ownership: this spout's own lift
    e.airT[i] = Math.max(e.airT[i], 0.2);
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  Object.assign(S, fxSpec(f));
  S.noCrit = true;
  if (f.data[1]) { S.status = 'poison'; S.statusPower = 2; S.statusDur = 4; }
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
  // fifth pass (`grind`): a body too big to lift (boss / elite) is ground by the column instead — +(grind − 1) × the tick
  if (p?.grind && p.grind > 1) {
    const amt = S.amount; S.amount = amt * (p.grind - 1); S.status = undefined;
    const m = queryCircle(ctx, f.x, f.z, f.radius, QW);
    for (let j = 0; j < m; j++) { const i = QW[j]; if (e.state[i] === EnemyState.Alive && ((e.flags[i] & EF.Boss) || e.elite[i] > 0)) hitEnemy(ctx, i, S); }
    S.amount = amt;
  }
});

// sinkhole 지반 함몰 (Earth 60 / Gravity 40, SPELL_DATABASE §3.2 #27) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens the pit(s); the cooldown starts when the last pit has closed
// (anchor 'sinkhole'). Mana HIGH: it removes a pack from play for the whole pit life and ends with a heavy hit.
// ALL NUMBERS ARE PLACEHOLDERS.
// TELEGRAPH 0.6 s, then a PIT r`radius` for `life` s (rain: +2 s, ejections Wet). The SLOPE pulls enemies within the
// pit toward the centre (`pull` m/s). A non-elite, non-boss enemy within r`fallR` of the centre FALLS: it is removed
// from play (EF.Sunk: out of the spatial grid → untargetable, no AI, no contact) for `fall` s (low gravity 1.6 s), then
// EJECTED at a random point of the rim: `eject` + Stagger. Elites never fall: Stagger, Grounded and −50 % speed while
// inside. When the pit CLOSES [G] r`radius`: `close` (ground hit; floating enemies are Grounded by the pit so they take it
// in full), heavy; anyone still sunk is ejected first. Destructible objects inside break (heavy earth world reaction).
// F2: 2 pits (the second at the densest pack ≥ 9 m from the first within 10 m of the cursor). F3: ejected enemies are
// THROWN 5 m outward and hit enemies on their path (`thrown`).
// fx 'sinkhole' (anchor): x,z, radius, phase 0 telegraph → 1 open → 2 closing (0.3 s); hitIds = sunk enemies.
// Public column enemies.sunk (0..1, hidden below ground). Bursts 'sinkholeOpen' (r), 'sinkholeEject' (r1, dx,dz =
// outward), 'sinkholeClose' (r).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { densestPoint, queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const TELE = 0.6, CLOSE_T = 0.3;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };

export const sinkhole: SpellBehaviour = {
  kind: 'sinkhole',
  cast(ctx, slot, p, t) {
    const pts: Array<[number, number]> = [[t.x, t.z]];
    if ((p.pits ?? 1) > 1) {
      for (let k = 0; k < 6; k++) {
        const a = k * 1.05, ox = t.x + Math.sin(a) * 9, oz = t.z + Math.cos(a) * 9;
        let x = ox, z = oz;
        if (densestPoint(ctx, ox, oz, 4, 3, DP) > 0) { x = DP.x; z = DP.z; }
        if (Math.hypot(x - t.x, z - t.z) < 9 || Math.hypot(x - t.x, z - t.z) > 12 || walkAt(ctx.world, x, z) !== Walk.Open) continue;
        pts.push([x, z]); break;
      }
    }
    const life = ((p.life ?? 4) + (ctx.env?.weather === 'rain' ? 2 : 0)) * CAST.dur;
    for (const [x, z] of pts) {
      const f = spawnSpellFx(ctx, slot, { kind: 'sinkhole', x, y: 0, z, radius: (p.radius ?? 4) * CAST.area, life: TELE + life + CLOSE_T, dmg: p.dmg, phase: 0 });
      if (f) { f.n[0] = TELE + life; f.hitN = 0; }
    }
  },
};

function eject(ctx: SimCtx, f: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies as EnemyRt);
  const p = f.params;
  e.sunkT[i] = 0; e.flags[i] &= ~EF.Sunk;
  const a = ctx.rng.combat.next() * Math.PI * 2;
  const ox = Math.sin(a), oz = Math.cos(a);
  let x = f.x + ox * (f.radius + 0.5), z = f.z + oz * (f.radius + 0.5);
  if (walkAt(ctx.world, x, z) !== Walk.Open) { x = f.x + ox * 1.5; z = f.z + oz * 1.5; }
  e.x[i] = x; e.z[i] = z;
  ctx.events.push({ t: 'burst', kind: 'sinkholeEject', x, y: gy(ctx, x, z) + 0.3, z, radius: 1, elements: f.elements, power: 0.8, dx: ox, dz: oz });
  Object.assign(S, fxSpec(f, p?.eject ?? 60));
  S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.5; S.originX = f.x; S.originZ = f.z;
  if (ctx.env?.weather === 'rain') { S.status2 = 'wet'; S.status2Power = 1; S.status2Dur = 3; }
  if (p?.thrown) { S.knock = 8; S.knockX = ox; S.knockZ = oz; }
  hitEnemy(ctx, i, S);
  if (p?.thrown) {
    // the thrown body hits enemies on its 5 m path
    const n = queryCapsule(ctx, x, z, x + ox * 5, z + oz * 5, 0.8, Q2);
    Object.assign(S, fxSpec(f, p.thrown));
    S.noCrit = true; S.originX = x; S.originZ = z; S.knock = 3; S.knockX = ox; S.knockZ = oz;
    for (let j = 0; j < n; j++) if (Q2[j] !== i) hitEnemy(ctx, Q2[j], S);
  }
}

function ejectAll(ctx: SimCtx, f: FxRt): void {
  const e = ctx.enemies as EnemyRt;
  for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) {
    if (f.hitTimes[k] !== 0) continue;
    f.hitTimes[k] = 1;
    const i = resolveEnemy(e, f.hitIds[k], -1);
    if (i >= 0 && e.state[i] === EnemyState.Alive && (e.flags[i] & EF.Sunk)) eject(ctx, f, i);
  }
}

registerSpellFx('sinkhole', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.1, CLOSE_T);
  const e = statusColumns(ctx.enemies as EnemyRt);
  if (f.phase === 0) {
    if (f.age < TELE) return;
    f.phase = 1;
    ctx.events.push({ t: 'burst', kind: 'sinkholeOpen', x: f.x, y: gy(ctx, f.x, f.z), z: f.z, radius: f.radius, elements: f.elements, power: 1 });
    worldReaction(ctx, f.x, f.z, f.radius, 'earth', f.depth, true);
  }
  // sunk enemies: pinned at the centre; eject when their fall ends
  for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) {
    if (f.hitTimes[k] !== 0) continue;
    const i = resolveEnemy(e, f.hitIds[k], -1);
    if (i < 0 || e.state[i] !== EnemyState.Alive) { f.hitTimes[k] = 1; continue; }
    e.x[i] = f.x; e.z[i] = f.z;
    if (e.sunkT[i] <= ctx.dt * 1.5) { f.hitTimes[k] = 1; eject(ctx, f, i); }
  }
  if (f.phase === 2) return;
  if (f.age >= f.n[0]) {
    // close: eject everyone, then the ground hit
    f.phase = 2;
    ejectAll(ctx, f);
    ctx.events.push({ t: 'burst', kind: 'sinkholeClose', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
    Object.assign(S, fxSpec(f, p?.close ?? 120));
    S.heavy = true; S.groundOnly = true; S.originX = f.x; S.originZ = f.z; S.knock = 3;
    hitCircle(ctx, f.x, f.z, f.radius, S, null);
    worldReaction(ctx, f.x, f.z, f.radius, 'earth', f.depth, true);
    return;
  }
  const fallT = ctx.env?.weather === 'lowGravity' ? 1.6 : (p?.fall ?? 1.2);
  const fallR = (p?.fallR ?? 2) * CAST.area;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const tick = (ctx.tick & 7) === 0;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const special = e.elite[i] > 0 || (e.flags[i] & EF.Boss) !== 0;
    if (tick) applyStatus(ctx, i, 'grounded', 1, 0.5, f.depth);
    if (special) {
      if (tick) { applyStatus(ctx, i, 'slow', 0.5, 0.4, f.depth); applyStatus(ctx, i, 'stagger', 1, 0.3, f.depth); }
      continue;
    }
    const d = Math.hypot(e.x[i] - f.x, e.z[i] - f.z);
    if (d <= fallR && f.hitN < f.hitIds.length) {
      e.flags[i] |= EF.Sunk; e.sunkT[i] = fallT;
      f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = 0; f.hitN++;
      ctx.events.push({ t: 'status', enemy: e.id[i], status: 'sunk', x: e.x[i], y: e.y[i], z: e.z[i] });
    } else applyPull(ctx, i, f.x, f.z, p?.pull ?? 2, 0.15);
  }
});

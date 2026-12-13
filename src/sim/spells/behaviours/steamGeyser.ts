// steamGeyser 증기 간헐천 (Water 50 / Fire 50, SPELL_DATABASE §3.2 #14) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index: mines). One press plants a field of GEYSER RUNES; the cooldown starts when the
// last rune of the cast is gone (anchor 'geyserRune'). Mana MID: a trap field that pays out only when enemies walk in.
// ALL NUMBERS ARE PLACEHOLDERS.
// Runes: `runes` on a loose ring (r4) around the densest pack within 4 m of the cursor (the cursor when empty) + 2 on
// the player's kiting lane (2 m and 4 m behind the player, opposite the aim — translation of "the player's path 2 s
// ago"). Arm 0.5 s, live `life` s, max 12 per spell (oldest removed). A rune on a puddle has +50 % trigger/eruption
// radius; a rune on a `heatVent` re-arms every 2 s instead of being spent. Rain: eruption r +0.5.
// Trigger: a ground enemy within r1.2 (floating enemies do not trigger; eruptions still hit them) → STEAM ERUPTION
// r2.5: `dmg` + Airborne 0.8 s (non-elite) + Wet + Scald (Burn `burn` dps, heat wave +30 %), then a STEAM COLUMN r2 for
// 2 s (`colDps`, destroys enemy bolts entering it; cold snap: the column freezes into an ice pillar obstacle for 3 s).
// The rune's own Wet + Burn never triggers Steam Burst (REACTION_EXCLUSIONS).
// F2: an eruption sets off this spell's other armed runes within 4 m, 0.1 s apart. F3: launched enemies land with a
// SCALD SPLASH (r2, `splash`); +2 runes per cast.
// fx 'geyserRune' (anchor): x,z, radius = trigger r, phase 0 arming → 1 armed → 2 spent (fades); data[0] = 1 on a heat
//   vent, data[1] = 1 on a puddle. fx 'steamColumn': x,z radius 2, phase 1 (data[0] = 1 when frozen into an ice pillar).
//   fx 'scaldSplash': follows a launched enemy (targetId) for 0.8 s, bursts on landing.
// Bursts 'steamEruption' (r2.5), 'scaldSplash' (r2).
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt, hovers } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';
import type { SimCtx } from '../../ctx';

const ARM = 0.5, MAX_RUNES = 12, COL_LIFE = 2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const QL = new Int32Array(512);

function onEnv(ctx: SimCtx, x: number, z: number, kind: string, r: number): boolean {
  for (const o of ctx.env.objs) if (o.alive && o.kind === kind && Math.hypot(o.x - x, o.z - z) <= Math.max(r, o.r ?? 1)) return true;
  return false;
}

export const steamGeyser: SpellBehaviour = {
  kind: 'steamGeyser',
  cast(ctx, slot, p, t) {
    let cx = t.x, cz = t.z;
    if (densestPoint(ctx, t.x, t.z, 4, 3, DP) > 0) { cx = DP.x; cz = DP.z; }
    const pts: Array<[number, number]> = [];
    const n = (p.runes ?? 4) + CAST.extra;
    const a0 = ctx.rng.combat.next() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      // 확장은 폭발 범위에 적용한다. 룬 간격까지 벌리면 연쇄가 끊긴다.
      const a = a0 + k * Math.PI * 2 / n, r = 4;
      pts.push([cx + Math.sin(a) * r, cz + Math.cos(a) * r]);
    }
    const pl = ctx.player;
    for (const d of [2, 4]) pts.push([pl.x - pl.aimX * d, pl.z - pl.aimZ * d]);
    // fifth pass: aimed at an elite / the boss, one rune goes right under it (the ring alone circles a big target)
    const big = bigAt(ctx, t.x, t.z);
    if (big >= 0) pts.push([ctx.enemies.x[big], ctx.enemies.z[big]]);
    for (const [x, z] of pts) {
      if (walkAt(ctx.world, x, z) !== Walk.Open) continue;
      capFx(ctx, 'geyserRune', slot.id, MAX_RUNES);
      const f = spawnSpellFx(ctx, slot, { kind: 'geyserRune', x, y: 0.03, z, radius: 1.2, life: (p.life ?? 10) * CAST.dur, dmg: p.dmg, phase: 0 });
      if (!f) continue;
      f.data[0] = onEnv(ctx, x, z, 'heatVent', 1.5) ? 1 : 0;
      f.data[1] = onEnv(ctx, x, z, 'puddle', 0.5) ? 1 : 0;
      if (f.data[1]) f.radius *= 1.5;
      f.n[0] = ARM;   // arm timer
      f.n[1] = -1;    // F2 chain trigger time (-1 = none)
    }
  },
};

function bigAt(ctx: SimCtx, x: number, z: number): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, x, z, 2, QL);
  for (let j = 0; j < n; j++) { const i = QL[j]; if (e.state[i] === EnemyState.Alive && (e.elite[i] > 0 || (e.flags[i] & EF.Boss))) return i; }
  return -1;
}

function erupt(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = ctx.enemies as EnemyRt;
  const r = (2.5 + (ctx.env?.weather === 'rain' ? 0.5 : 0)) * (f.data[1] ? 1.5 : 1) * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'steamEruption', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: r, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, r, QL);
  const burn = (p?.burn ?? 6) * (ctx.env?.weather === 'heatWave' ? 1.3 : 1);
  let splashes = 0;
  for (let j = 0; j < n; j++) {
    const i = QL[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    Object.assign(S, fxSpec(f));
    S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.status2 = 'burn'; S.status2Power = burn; S.status2Dur = 3;
    S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
    if (e.state[i] !== EnemyState.Alive || e.elite[i] > 0 || (e.flags[i] & EF.Boss)) continue;
    applyStatus(ctx, i, 'airborne', 1, 0.8, f.depth);
    if (p?.splash && splashes < 6) {
      splashes++;
      const s = spawnChildFx(ctx, f, { kind: 'scaldSplash', x: e.x[i], y: 0.1, z: e.z[i], radius: 2, life: 0.8, dmg: p.splash, phase: 1 });
      if (s) { s.targetId = e.id[i]; s.targetIdx = i; }
    }
  }
  worldReaction(ctx, f.x, f.z, r, 'water', f.depth);
  worldReaction(ctx, f.x, f.z, r, 'fire', f.depth);
  const col = spawnChildFx(ctx, f, { kind: 'steamColumn', x: f.x, y: 0, z: f.z, radius: 2, life: COL_LIFE, dmg: (p?.colDps ?? 10) * 0.25, phase: 1 });
  if (col) col.tickT = 0.25;
  // F2: chain to other armed runes within 4 m
  if (p?.chainRunes) {
    let d = 0.1;
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (o === f || !o.alive || o.beh !== 'geyserRune' || o.spellId !== f.spellId || o.phase !== 1 || o.n[1] >= 0) continue;
      if (Math.hypot(o.x - f.x, o.z - f.z) > 4) continue;
      o.n[1] = d; d += 0.1;
    }
  }
  if (f.data[0]) { f.n[0] = 2; f.phase = 0; }               // heat vent: re-arms
  else { f.phase = 2; f.life = Math.min(f.life, f.age + 0.3); }
}


registerSpellFx('geyserRune', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  if (f.phase === 2) return;
  if (f.phase === 0) { f.n[0] -= ctx.dt; if (f.n[0] <= 0) f.phase = 1; return; }
  if (f.n[1] >= 0) { f.n[1] -= ctx.dt; if (f.n[1] <= 0) { f.n[1] = -1; erupt(ctx, f); } return; }
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || hovers(e, i)) continue;
    erupt(ctx, f);
    return;
  }
});

registerSpellFx('steamColumn', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.4);
  // destroys enemy bolts inside
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;
    if (Math.hypot(o.x - f.x, o.z - f.z) <= f.radius) ctx.fx.kill(o);
  }
  if (f.data[0] === 0 && ctx.env?.weather === 'coldSnap' && f.age + ctx.dt >= f.life) {
    // cold snap: freezes into an ice pillar (obstacle 3 s)
    f.data[0] = 1; f.life = f.age + 3; f.radius = 0.9; f.dmg = 0;
    return;
  }
  if (f.data[0] === 1) {
    const e = ctx.enemies;
    const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz), rr = f.radius + e.radius[i];
      if (d < rr && d > 1e-4) { e.x[i] = f.x + dx / d * rr; e.z[i] = f.z + dz / d * rr; }
    }
    return;
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.25;
  Object.assign(S, fxSpec(f));
  S.noCrit = true; S.dot = false;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

registerSpellFx('scaldSplash', (ctx, f) => {
  const e = ctx.enemies as EnemyRt;
  const i = resolveEnemy(e, f.targetId, f.targetIdx);
  if (i >= 0) { f.x = e.x[i]; f.z = e.z[i]; f.targetIdx = i; }
  if (f.age + ctx.dt < f.life || f.phase === 2) return;
  f.phase = 2;
  ctx.events.push({ t: 'burst', kind: 'scaldSplash', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: f.radius, elements: f.elements, power: 0.8 });
  Object.assign(S, fxSpec(f));
  S.status = 'wet'; S.statusPower = 1; S.statusDur = 2; S.originX = f.x; S.originZ = f.z;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

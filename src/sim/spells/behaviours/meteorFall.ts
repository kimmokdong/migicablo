// meteorFall 유성 낙하 (Fire 60 / Gravity 40, SPELL_DATABASE §3.2 #15) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × POINT (§0.6 index). Reuses the PARKED meteor (spells/parked/meteorPits.ts): the falling 'hellfireMeteor'
// fx kind and the 'meteorPit' burning-ground updater (Burn + Heat → Combust) become the impact and the crater.
// Mana HIGH, cooldown long (가끔, `cd` 6 s): one big committed strike with a 1.2 s telegraph — the "sometimes" tap of a
// build; its damage per press is the largest of the batch.
// ALL NUMBERS ARE PLACEHOLDERS.
// LENS (telegraph `tele` s, low gravity 1.5 s): enemies within r7 are pulled toward the point (`pull` m/s, ×1.5 in low
// gravity) and Grounded. IMPACT r`radius`: `dmg` + Burn + Stagger + Crush 3 s, heavy (Shatter); fire + heavy earth-like
// world reaction (destructibles break, brush ignites). F3: everything within r10 is first yanked 3 m inward.
// CRATER [G] (parked 'meteorPit' updater: `pitDps` per 0.5 s + Burn, Heat → Combust) r = impact r, `pitLife` s; its
// raised rim slows enemies inside by 30 %.
// F2: 3 FRAGMENTS strike the 3 next-densest points within 10 m 0.6 s later (r2.5, `frag`). Star night: +1 fragment.
// fx 'meteorLens' (telegraph): x,z, radius 7 (pull), length = impact radius, power = 0..1 progress.
// fx 'hellfireMeteor' (beh 'fallMeteor'): the falling body, y offset 14 → 0 over the telegraph (as parked).
// fx 'meteorPit' (beh 'meteorCrater'): the crater, phase 1. fx 'hellfireMeteor' (beh 'meteorFragment'): fragments,
//   radius 2.5, falling over 0.6 s.
// Bursts 'meteorImpact' (r impact), 'meteorFragment' (r2.5); the parked pit may emit 'hellfireCombust'.
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { getFxUpdater } from '../../fx';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';
import '../parked/meteorPits';   // registers the 'hellfireMeteor' / 'meteorPit' updaters (reused)

const FALL_H = 14;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };

export const meteorFall: SpellBehaviour = {
  kind: 'meteorFall',
  cast(ctx, slot, p, t) {
    const tele = (p.tele ?? 1.2) * (ctx.env?.weather === 'lowGravity' ? 1.25 : 1);
    const r = (p.radius ?? 4.5) * CAST.area;
    const lens = spawnSpellFx(ctx, slot, { kind: 'meteorLens', x: t.x, y: 0.05, z: t.z, radius: 7 * CAST.area, length: r, life: tele, dmg: p.dmg, phase: 0 });
    if (!lens) return;
    const m = spawnChildFx(ctx, lens, { kind: 'hellfireMeteor', beh: 'fallMeteor', x: t.x, y: FALL_H, z: t.z, dx: 0.35, dz: 0.94, radius: r, life: tele + 0.05, dmg: p.dmg, phase: 0 });
    if (m) { m.n[0] = tele; m.n[1] = 0; }
  },
};

registerSpellFx('meteorLens', (ctx, f) => {
  f.power = Math.min(1, f.age / f.life);
  const e = ctx.enemies;
  const pull = (f.params?.pull ?? 3) * (ctx.env?.weather === 'lowGravity' ? 1.5 : 1);
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
    applyPull(ctx, i, f.x, f.z, pull, 0.15);
    if ((ctx.tick + i) % 15 === 0) applyStatus(ctx, i, 'grounded', 1, 1, f.depth);
  }
});

function impact(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = ctx.enemies;
  if (p?.yank) {
    // F3: everything within r10 is yanked 3 m inward first
    const n = queryCircle(ctx, f.x, f.z, 10, Q);
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
      const dx = f.x - e.x[i], dz = f.z - e.z[i], d = Math.hypot(dx, dz);
      if (d < 0.5) continue;
      const s = Math.min(3, d - 0.5) / d;
      e.x[i] += dx * s; e.z[i] += dz * s;
    }
  }
  ctx.events.push({ t: 'burst', kind: 'meteorImpact', x: f.x, y: gy(ctx, f.x, f.z) + 0.4, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f));
  S.heavy = true; S.status = 'burn'; S.statusPower = p?.burn ?? 10; S.statusDur = 3;
  S.status2 = 'stagger'; S.status2Power = 1; S.status2Dur = 0.5; S.originX = f.x; S.originZ = f.z; S.knock = 3;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    applyStatus(ctx, i, 'crush', 1, 3, f.depth);
  }
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
  // fifth pass (`crush`): a meteor landing ON a boss / elite crushes it — the body takes ×crush of the impact in total
  if (p?.crush && p.crush > 1) {
    const amt = S.amount;
    S.amount = amt * (p.crush - 1); S.status = undefined; S.status2 = undefined; S.knock = 0; S.noCrit = true;
    const m = queryCircle(ctx, f.x, f.z, f.radius, Q);
    for (let j = 0; j < m; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && ((e.flags[i] & EF.Boss) || e.elite[i] > 0)) hitEnemy(ctx, i, S); }
    S.amount = amt; S.noCrit = false;
  }
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth, true);
  worldReaction(ctx, f.x, f.z, f.radius, 'gravity', f.depth, true);
  // crater (parked meteorPit updater + rim slow)
  const c = spawnChildFx(ctx, f, { kind: 'meteorPit', beh: 'meteorCrater', x: f.x, y: 0.05, z: f.z, radius: f.radius, life: (p?.pitLife ?? 5) * CAST.dur, dmg: (p?.pitDps ?? 20) * 0.5, phase: 1 });
  if (c) c.tickT = 0.25;
  // F2 fragments
  const frags = (p?.frags ?? 0) + (p?.frags && ctx.world.environment?.timeOfDay === 'starNight' ? 1 : 0);
  for (let k = 0; k < frags; k++) {
    const a = k * Math.PI * 2 / Math.max(1, frags) + 0.6;
    let x = f.x + Math.sin(a) * 6, z = f.z + Math.cos(a) * 6;
    if (densestPoint(ctx, x, z, 4, 2.5, DP) > 0 && Math.hypot(DP.x - f.x, DP.z - f.z) <= 10) { x = DP.x; z = DP.z; }
    const fr = spawnChildFx(ctx, f, { kind: 'hellfireMeteor', beh: 'meteorFragment', x, y: FALL_H * 0.6, z, dx: 0.35, dz: 0.94, radius: 2.5 * CAST.area, life: 0.65, dmg: p?.frag ?? 60, phase: 0 });
    if (fr) fr.n[0] = 0.6;
  }
}

registerSpellFx('fallMeteor', (ctx, f) => {
  const u = Math.min(1, f.age / Math.max(0.05, f.n[0]));
  f.n[Y_OFF] = FALL_H * (1 - u);
  f.power = 1;
  if (u >= 1 && f.n[1] === 0) { f.n[1] = 1; f.phase = 1; impact(ctx, f); ctx.fx.kill(f); }
});

registerSpellFx('meteorFragment', (ctx, f) => {
  const u = Math.min(1, f.age / Math.max(0.05, f.n[0]));
  f.n[Y_OFF] = FALL_H * 0.6 * (1 - u);
  if (u < 1 || f.n[1] === 1) return;
  f.n[1] = 1; f.phase = 1;
  ctx.events.push({ t: 'burst', kind: 'meteorFragment', x: f.x, y: gy(ctx, f.x, f.z) + 0.3, z: f.z, radius: f.radius, elements: f.elements, power: 0.7 });
  Object.assign(S, fxSpec(f));
  S.heavy = true; S.status = 'burn'; S.statusPower = f.params?.burn ?? 10; S.statusDur = 3; S.originX = f.x; S.originZ = f.z; S.knock = 2;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
  ctx.fx.kill(f);
});

const pitUpdate = getFxUpdater('meteorPit');
registerSpellFx('meteorCrater', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.5);
  pitUpdate?.(ctx, f);
  if ((ctx.tick & 7) !== 0) return;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive) applyStatus(ctx, i, 'slow', 0.3, 0.3, f.depth); }
});

import type { SimCtx } from '../../ctx';

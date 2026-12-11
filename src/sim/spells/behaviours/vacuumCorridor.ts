// vacuumCorridor 진공 회랑 (Wind 50 / Gravity 50, SPELL_DATABASE §3.3 #43) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index). Mana MID, cooldown mid (자주, `cd` 4.5 s): a line sweep with a 1.2 s set-up — one
// of the build's regular presses, not a rare one.
// ALL NUMBERS ARE PLACEHOLDERS.
// A VACUUM LINE `length` m from the player along the aim (locked at the press). For 1.2 s enemies within 4 m of it are
// pulled sideways onto it (6 m/s; elites 2; low gravity +50 %) and Grounded. Then a BOOM front runs down the line at
// 30 m/s (w2): `dmg` + knockback ~5 m along the line + Airborne 0.6 s, once per enemy. Poison clouds near the line are
// pulled onto it (wind world reaction along the line).
// F2: 2 corridors (aim ±15°, a V). F3: the boom leaves a VACUUM WAKE [G] on the line for 3 s (−50 % speed, `wakeDps`).
// fx 'vacuumCorridor': x,z = origin, dx,dz, length, radius 4 (pull half-width), phase 0 pulling → 1 boom; data[0] =
//   boom front distance (m). fx 'vacuumWake' [G]: same line, radius 1, 3 s. Burst 'sonicBoom' (at the line end).
import type { SimCtx } from '../../ctx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { queryCapsule } from '../../spatial';
import { fxCanHit } from '../../fx';
import { worldReactionLine } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, rot, V, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const PULL_T = 1.2, BOOM = 30;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

export const vacuumCorridor: SpellBehaviour = {
  kind: 'vacuumCorridor',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const len = (p.length ?? 18) * CAST.area;
    const offs = (p.corridors ?? 1) > 1 ? [-0.26, 0.26] : [0];
    for (const a of offs) {
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, { kind: 'vacuumCorridor', x: pl.x + V.x * 0.8, y: 0.5, z: pl.z + V.z * 0.8, dx: V.x, dz: V.z, length: len, radius: 4, life: PULL_T + len / BOOM + 0.3, dmg: p.dmg, hitEvery: 0, phase: 0 });
      if (f) { f.data[0] = 0; f.n[0] = 0; }
    }
  },
};

registerSpellFx('vacuumCorridor', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  const e = statusColumns(ctx.enemies);
  const x1 = f.x + f.dx * f.length, z1 = f.z + f.dz * f.length;
  if (f.phase === 0) {
    const n = queryCapsule(ctx, f.x, f.z, x1, z1, f.radius, Q);
    const lg = ctx.env?.weather === 'lowGravity' ? 1.5 : 1;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
      const t = Math.max(0, Math.min(f.length, (e.x[i] - f.x) * f.dx + (e.z[i] - f.z) * f.dz));
      applyPull(ctx, i, f.x + f.dx * t, f.z + f.dz * t, (e.elite[i] > 0 ? 2 : 6) * lg, 0.15);
      if ((ctx.tick + i) % 15 === 0) applyStatus(ctx, i, 'grounded', 1, 0.6, f.depth);
    }
    if (f.n[0] === 0) { f.n[0] = 1; worldReactionLine(ctx, f.x, f.z, x1, z1, 2, 'wind', f.depth); }
    if (f.age >= PULL_T) f.phase = 1;
    return;
  }
  const d0 = f.data[0];
  const d1 = Math.min(f.length, d0 + BOOM * ctx.dt);
  f.data[0] = d1;
  if (d1 > d0) {
    const n = queryCapsule(ctx, f.x + f.dx * d0, f.z + f.dz * d0, f.x + f.dx * d1, f.z + f.dz * d1, 1, Q);
    const ids: number[] = [];
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive && fxCanHit(f, e.id[Q[j]], ctx.time)) ids.push(Q[j]);
    Object.assign(S, fxSpec(f));
    S.status = 'airborne'; S.statusPower = 1; S.statusDur = 0.6; S.knock = 30; S.knockX = f.dx; S.knockZ = f.dz;
    S.originX = f.x; S.originZ = f.z;
    for (const i of ids) hitEnemy(ctx, i, S);
  }
  if (d1 >= f.length && f.n[1] === 0) {
    f.n[1] = 1;
    ctx.events.push({ t: 'burst', kind: 'sonicBoom', x: x1, y: gy(ctx, x1, z1) + 0.6, z: z1, radius: 2, elements: f.elements, power: 1, dx: f.dx, dz: f.dz });
    if (p?.wakeDps) {
      const w = spawnChildFx(ctx, f, { kind: 'vacuumWake', x: f.x, y: 0.03, z: f.z, dx: f.dx, dz: f.dz, length: f.length, radius: 1, life: 3 * CAST.dur, dmg: p.wakeDps * 0.5, phase: 1 });
      if (w) w.tickT = 0.5;
    }
  }
});

registerSpellFx('vacuumWake', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.5);
  const e = statusColumns(ctx.enemies);
  if ((ctx.tick & 7) === 0) {
    const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) applyStatus(ctx, Q[j], 'slow', 0.5, 0.3, f.depth);
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) ids.push(Q[j]);
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.noCrit = true;
  for (const i of ids) hitEnemy(ctx, i, S);
});

export type { SimCtx };

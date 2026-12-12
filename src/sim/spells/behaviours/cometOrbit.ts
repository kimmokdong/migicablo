// cometOrbit 얼음 혜성 (Ice 60 / Gravity 40, SPELL_DATABASE §3.3 #34) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index: "orbit around the player", R). The doc's "persistent" comet becomes one press =
// a comet for `life` s; the cooldown starts when it is gone (anchor 'iceComet'). Mana MID: autonomous uptime, no aim.
// ALL NUMBERS ARE PLACEHOLDERS.
// The comet flies a Kepler ELLIPSE with the player at the focus: period `period` s, perihelion 2 m (fast), aphelion
// `aph` m (slow; low gravity 16 m); the major axis re-aims at the densest pack within 16 m at every perihelion.
// Contact r1.4: `dmg` (once per enemy per revolution) + 1 Chill; enemies within r3 are dragged toward it (2 m/s).
// TAIL: a trail of segments (r1, 2 s; star night +1 s; hits floaters) giving +1 Chill per 0.5 s (max 20 segments).
// At APHELION a gravity pulse: r4, `pulse` + pull 1 m toward the comet.
// F2: a second comet on the opposite ellipse. F3: the first contact after each perihelion pass deals ×1.5 and Freezes
// non-elites carrying ≥ 3 Chill.
// fx 'iceComet' (anchor): x,z (y offset 1.5), radius 1.4, dx,dz = velocity direction; data[0] = orbit phase 0..1
//   (0 = perihelion), data[1] = current distance from the player, data[2] = major-axis angle (rad).
// fx 'cometTail': x,z, radius 1, short life. Burst 'cometPulse' (r4 at aphelion).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const PERI = 2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };

export const cometOrbit: SpellBehaviour = {
  kind: 'cometOrbit',
  cast(ctx, slot, p, t) {
    const n = p.comets ?? 1;
    for (let k = 0; k < n; k++) {
      const f = spawnSpellFx(ctx, slot, { kind: 'iceComet', x: ctx.player.x, y: 1.5, z: ctx.player.z, radius: 1.4 * CAST.area, life: (p.life ?? 10) * CAST.dur, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.data[2] = Math.atan2(t.dx, t.dz) + k * Math.PI;
      f.n[0] = 0; f.n[1] = -1; f.n[2] = 0; f.n[3] = 0; f.n[4] = k; f.n[5] = 0;
    }
  },
};

function aim(ctx: SimCtx, f: FxRt): void {
  const pl = ctx.player;
  if (densestPoint(ctx, pl.x, pl.z, 16, 6, DP) > 0) {
    f.data[2] = Math.atan2(DP.x - pl.x, DP.z - pl.z) + f.n[4] * Math.PI;
    // fifth pass: the far point of the orbit sits ON the aimed pack (was always `aph` m: a target nearer than that —
    // a boss at 7 m — was never touched)
    f.n[5] = f.n[4] === 0 ? Math.hypot(DP.x - pl.x, DP.z - pl.z) : 0;
  }
}

registerSpellFx('iceComet', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, 0.4);
  f.n[Y_OFF] = 1.5;
  const pl = ctx.player;
  const period = p?.period ?? 4;
  const aphMax = ctx.env?.weather === 'lowGravity' ? 16 : (p?.aph ?? 14);
  const aph = f.n[5] > 0 ? Math.min(aphMax, Math.max(6, f.n[5])) : aphMax;
  const a = (PERI + aph) / 2, ecc = (aph - PERI) / (aph + PERI);
  const ph = (f.age / period) % 1;
  const rev = Math.floor(f.age / period);
  if (rev !== f.n[1]) { f.n[1] = rev; aim(ctx, f); f.hitN = 0; f.n[2] = 1; f.n[3] = 0; }
  // Kepler: mean anomaly → eccentric anomaly (Newton) → true anomaly / radius
  const M = ph * Math.PI * 2;
  let E = M;
  for (let k = 0; k < 6; k++) E -= (E - ecc * Math.sin(E) - M) / (1 - ecc * Math.cos(E));
  const r = a * (1 - ecc * Math.cos(E));
  const nu = 2 * Math.atan2(Math.sqrt(1 + ecc) * Math.sin(E / 2), Math.sqrt(1 - ecc) * Math.cos(E / 2));
  const ang = f.data[2] + Math.PI + nu;           // perihelion opposite the aimed (aphelion) side
  const ox = f.x, oz = f.z;
  f.x = pl.x + Math.sin(ang) * r; f.z = pl.z + Math.cos(ang) * r;
  const vx = f.x - ox, vz = f.z - oz, vl = Math.hypot(vx, vz);
  if (vl > 1e-4) { f.dx = vx / vl; f.dz = vz / vl; }
  f.data[0] = ph; f.data[1] = r;
  // aphelion pulse (once per revolution, around ph 0.5)
  if (f.n[3] === 0 && ph >= 0.5) {
    f.n[3] = 1;
    ctx.events.push({ t: 'burst', kind: 'cometPulse', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 4, elements: f.elements, power: 0.8 });
    Object.assign(S, fxSpec(f, p?.pulse ?? 20));
    S.noCrit = true; S.originX = f.x; S.originZ = f.z;
    const n = queryCircle(ctx, f.x, f.z, 4, Q);
    hitCircle(ctx, f.x, f.z, 4, S, null);
    const e = ctx.enemies;
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) applyPull(ctx, Q[j], f.x, f.z, 4, 0.25);
  }
  // contact + drag
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, 3, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (!(e.flags[i] & EF.Boss)) applyPull(ctx, i, f.x, f.z, 2, 0.1);
    if (Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i]) continue;
    let seen = false;
    for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) if (f.hitIds[k] === e.id[i]) { seen = true; break; }
    if (seen || f.hitN >= f.hitIds.length) continue;
    f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = ctx.time; f.hitN++;
    const boosted = !!p?.perihelion && f.n[2] === 1;
    Object.assign(S, fxSpec(f, f.dmg * (boosted ? 1.5 : 1)));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3; S.originX = f.x; S.originZ = f.z; S.knock = 2;
    const frz = boosted && e.chillAmt[i] >= 3 && !e.elite[i] && !(e.flags[i] & EF.Boss);
    hitEnemy(ctx, i, S);
    if (frz) applyStatus(ctx, i, 'freeze', 1, 1, f.depth);
    if (boosted) f.n[2] = 0;
  }
  // tail
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.25;
    capFx(ctx, 'cometTail', f.spellId, 20);
    const life = 2 + (ctx.world.environment?.timeOfDay === 'starNight' ? 1 : 0);
    const tl = spawnChildFx(ctx, f, { kind: 'cometTail', x: f.x, y: 1, z: f.z, radius: 1, life, dmg: 0, phase: 1 });
    if (tl) tl.tickT = 0;
  }
});

registerSpellFx('cometTail', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, f.life);
  f.n[Y_OFF] = 1;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) applyStatus(ctx, Q[j], 'chill', 1, 3, f.depth);
});

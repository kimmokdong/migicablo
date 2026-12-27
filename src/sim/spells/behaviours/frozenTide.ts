// frozenTide 결빙 해류 (Water 50 / Ice 50, SPELL_DATABASE §3.3 #28) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × DIRECTION (§0.6 index: "wave that leaves slick ice", R). One press rolls a wave along the aim that
// flash-freezes into an ICE SHEET; the cooldown starts when the sheet melts (anchor 'iceSheet'). Mana MID: a control
// surface whose damage comes from the enemies' own collisions.
// ALL NUMBERS ARE PLACEHOLDERS.
// WAVE: a `angle`° sector out to `reach` m from the player along the aim, sweeping out at 12 m/s: `dmg` + Wet (the
// ice half then triggers the generic Flash Freeze on wet targets, depth 1). ICE SHEET [G] on the same sector for `life`
// s (cold snap +3 s, heat wave −40 %): ground enemies on it lose traction (status slickT → enemyAI keeps 80 % of their
// velocity, 20 % steering). COLLISIONS on the sheet: an enemy moving ≥ 2 m/s that touches another enemy hurts both:
// `coll` × (speed / 4, cap 2) + 1 Chill, at most once per 0.5 s per enemy. Puddles inside freeze (ice world reaction).
// F2: 140° × 11 m; enemies sliding off the sheet's outer edge gain +2 Chill. F3: the sheet CRACKS at the end — `crack`
// to everyone on it and Freeze 1 s non-elites.
// Not translated: knockback ×2 on the sheet; heat vents melting holes.
// fx 'frozenWave': x,z = origin, dx,dz, radius = current front distance, length = half angle (rad), life 0.8 s.
// fx 'iceSheet' (anchor) [G]: x,z = origin, dx,dz, radius = reach, length = half angle (rad).
// Bursts 'tideCollision' (r0.8 at a collision), 'sheetCrack' (x,z origin, dx,dz, radius = reach).
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCircle, queryCone } from '../../spatial';
import { fxCanHit } from '../../fx';
import { worldReaction } from '../../environment';
import { CAST, queueWaves, waveDue, spawnExtraWave, fxSpec, spawnSpellFx, spawnChildFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QS = new Int32Array(1024);

export const frozenTide: SpellBehaviour = {
  kind: 'frozenTide',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const reach = (p.reach ?? 9) * CAST.area, half = (p.angle ?? 90) * Math.PI / 360;
    const w = ctx.env?.weather;
    const life = (p.life ?? 6) * CAST.dur * (w === 'heatWave' ? 0.6 : 1) + (w === 'coldSnap' ? 3 : 0);
    const sheet = spawnSpellFx(ctx, slot, { kind: 'iceSheet', x: pl.x, y: 0.03, z: pl.z, dx: t.dx, dz: t.dz, radius: reach, length: half, life: life + 0.8, dmg: p.coll ?? 20, hitEvery: 0.5, phase: 0 });
    if (!sheet) return;
    sheet.n[0] = 0;
    queueWaves(sheet);
    const wave = spawnChildFx(ctx, sheet, { kind: 'frozenWave', x: pl.x, y: 0.3, z: pl.z, dx: t.dx, dz: t.dz, radius: 0.5, length: half, life: 0.8, dmg: p.dmg, hitEvery: 0, phase: 1 });
    if (wave) { wave.n[0] = reach; wave.volley = sheet.volley; }
  },
};

function inSector(f: FxRt, x: number, z: number, r: number): boolean {
  const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz);
  if (l > r) return false;
  return l < 0.5 || (dx * f.dx + dz * f.dz) / l >= Math.cos(f.length);
}

registerSpellFx('frozenWave', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, 0.2);
  f.radius = Math.min(f.n[0], 0.5 + f.age * 12);
  const e = ctx.enemies;
  const n = queryCone(ctx, f.x, f.z, f.dx, f.dz, Math.cos(f.length), f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
    Object.assign(S, fxSpec(f));
    S.status = 'wet'; S.statusPower = 1; S.statusDur = 4; S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
  }
  if (f.n[1] === 0 && f.age + ctx.dt >= f.life) { f.n[1] = 1; worldReaction(ctx, f.x + f.dx * f.n[0] / 2, f.z + f.dz * f.n[0] / 2, f.n[0] / 2, 'ice', f.depth); }
});

registerSpellFx('iceSheet', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.6, 0.5);
  if (waveDue(f)) {
    const wave = spawnExtraWave(ctx, f, { kind: 'frozenWave', x: f.x, y: 0.3, z: f.z, dx: f.dx, dz: f.dz,
      radius: 0.5, length: Math.min(Math.PI / 2, f.length * 1.25), life: 0.8, dmg: p!.dmg, hitEvery: 0, phase: 1 });
    if (wave) wave.n[0] = f.radius;
  }
  if (f.age < 0.6) return;                // freezes behind the wave
  f.phase = 1;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius + 1.2, QS);
  for (let j = 0; j < n; j++) {
    const i = QS[j];
    if (e.state[i] !== EnemyState.Alive || (hovers(e, i) && e.groundedT[i] <= 0)) continue;
    const on = inSector(f, e.x[i], e.z[i], f.radius);
    if (on) { e.slickT[i] = 0.15; continue; }
    // F2: sliding off the outer edge
    if (p?.edgeChill && e.slickT[i] > 0 && Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius && fxCanHit(f, e.id[i] + 1e6, ctx.time)) applyStatus(ctx, i, 'chill', 2, 3, f.depth);
  }
  // collisions between sliding enemies
  for (let j = 0; j < n; j++) {
    const i = QS[j];
    if (e.state[i] !== EnemyState.Alive || e.slickT[i] <= 0) continue;
    const sp = Math.hypot(e.vx[i], e.vz[i]);
    if (sp < 2) continue;
    const m = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] + 1, Q2);
    for (let k = 0; k < m; k++) {
      const o = Q2[k];
      if (o === i || e.state[o] !== EnemyState.Alive) continue;
      if (Math.hypot(e.x[o] - e.x[i], e.z[o] - e.z[i]) > e.radius[i] + e.radius[o] + 0.05) continue;
      const rel = Math.hypot(e.vx[i] - e.vx[o], e.vz[i] - e.vz[o]);
      if (rel < 1.5 || !fxCanHit(f, e.id[i], ctx.time)) continue;
      const amt = f.dmg * Math.min(2, rel / 4);
      ctx.events.push({ t: 'burst', kind: 'tideCollision', x: (e.x[i] + e.x[o]) / 2, y: e.y[i] + 0.6, z: (e.z[i] + e.z[o]) / 2, radius: 0.8, elements: f.elements, power: Math.min(1, rel / 8) });
      Object.assign(S, fxSpec(f, amt));
      S.noCrit = true; S.status = 'chill'; S.statusPower = 1; S.statusDur = 3;
      hitEnemy(ctx, i, S); hitEnemy(ctx, o, S);
      break;
    }
  }
  // F3 crack
  if (p?.crack && f.n[0] === 0 && f.age + ctx.dt >= f.life) {
    f.n[0] = 1;
    ctx.events.push({ t: 'burst', kind: 'sheetCrack', x: f.x, y: gy(ctx, f.x, f.z) + 0.1, z: f.z, radius: f.radius, elements: f.elements, power: 1, dx: f.dx, dz: f.dz });
    for (let j = 0; j < n; j++) {
      const i = QS[j];
      if (e.state[i] !== EnemyState.Alive || !inSector(f, e.x[i], e.z[i], f.radius)) continue;
      Object.assign(S, fxSpec(f, p.crack));
      S.groundOnly = true; S.originX = f.x; S.originZ = f.z;
      hitEnemy(ctx, i, S);
      if (e.state[i] === EnemyState.Alive && !e.elite[i] && !(e.flags[i] & EF.Boss)) applyStatus(ctx, i, 'freeze', 1, 1, f.depth);
    }
  }
});


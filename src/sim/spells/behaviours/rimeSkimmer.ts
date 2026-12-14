// rimeSkimmer 서리독 활강체 (Ice 50 / Poison 50, SPELL_DATABASE §3.3 #33) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R). Mana MID, cooldown short (자주, `cd` 3 s): a fast skirmisher that replaces the
// ice rapid — each press sends out skimmers that do their whole job in ~1–2 s.
// ALL NUMBERS ARE PLACEHOLDERS.
// `skimmers` ground skimmers leave along the aim (±12°) at 18 m/s, first toward the nearest enemy within 10 m inside
// 60° of the aim (else straight). Passing THROUGH an enemy [G]: `dmg` + 2 Poison + 1 Chill (cold snap +1), then a sharp
// turn (≤ 120°) toward the nearest enemy within 6 m it has not just passed; `passes` passes, or 1.2 s without a target,
// ends it. It leaves a FROST-VENOM TRAIL [G] (w1 m, `trail` s; heat wave −30 %; max 40 segments): +1 Chill and +1
// Poison per 0.5 s. CRYSTALLIZE: an enemy with ≥ 3 Chill and ≥ 6 Poison stacks is Frozen 1 s, then bursts (r2, 3 ×
// its stacks). Puddles crossed freeze (ice world reaction).
// F2: 3 skimmers, trail 6 s. F3: on its final pass each skimmer forks into 3 minis (4 passes each).
// fx 'rimeSkimmer': projectile on the ground (y offset 0.3), dx,dz heading, radius 0.5; data[0] = passes left,
//   data[1] = 1 for a mini. fx 'rimeTrail' [G]: capsule from x,z along dx,dz, length, radius 0.5.
//   fx 'crystallize': follows an enemy (targetId) for 1 s, then bursts. Bursts 'skimPass' (r0.6), 'crystalBurst' (r2).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, shotAngle, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, rot, V, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const SPEED = 18, SEEK = 6, IDLE = 1.2, SEG = 1;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QR = new Int32Array(256);

export const rimeSkimmer: SpellBehaviour = {
  kind: 'rimeSkimmer',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.skimmers ?? 2) + CAST.extra;
    for (let k = 0; k < n; k++) {
      const a = shotAngle(k, 0.42);
      rot(t.dx, t.dz, a, V);
      spawnSkimmer(ctx, null, slot, pl.x + V.x * 0.6, pl.z + V.z * 0.6, V.x, V.z, p.passes ?? 10, 0, p.dmg);
    }
  },
};

function spawnSkimmer(ctx: SimCtx, parent: FxRt | null, slot: Parameters<typeof spawnSpellFx>[1] | null, x: number, z: number, dx: number, dz: number, passes: number, mini: number, dmg: number): void {
  const s = { kind: 'rimeSkimmer', x, y: 0.3, z, dx, dz, radius: 0.5, life: 8, dmg, phase: 1 };
  const f = parent ? spawnChildFx(ctx, parent, s) : spawnSpellFx(ctx, slot!, s);
  if (!f) return;
  f.n[11] = parent ? parent.n[11] : CAST.speed;
  f.data[0] = passes; f.data[1] = mini; f.targetId = -1; f.n[0] = 0; f.n[1] = x; f.n[2] = z; f.n[3] = -1; f.n[4] = 1;
}

function pick(ctx: SimCtx, f: FxRt, first: boolean): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, first ? 10 : SEEK, QR);
  let best = -1, bd = Infinity;
  const cosLim = first ? 0.5 : -0.5;      // first: within 60° of the aim; later: turns ≤ 120°
  for (let j = 0; j < n; j++) {
    const i = QR[j];
    if (e.state[i] !== EnemyState.Alive || e.id[i] === f.n[3]) continue;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz);
    if (d < 0.3 || (dx * f.dx + dz * f.dz) / d < cosLim) continue;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

export function crystallizeCheck(ctx: SimCtx, src: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies as EnemyRt);
  if (e.state[i] !== EnemyState.Alive || e.chillAmt[i] + (e.frozenT[i] > 0 ? 3 : 0) < 3 || e.poisonN[i] < 6) return;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'crystallize' && o.targetId === e.id[i]) return;
  applyStatus(ctx, i, 'freeze', 1, 1, src.depth);
  const c = spawnChildFx(ctx, src, { kind: 'crystallize', x: e.x[i], y: 0.5, z: e.z[i], radius: 2, life: 1, dmg: 0, phase: 1 });
  if (c) { c.targetId = e.id[i]; c.targetIdx = i; }
}

function pass(ctx: SimCtx, f: FxRt, i: number): void {
  const e = ctx.enemies;
  ctx.events.push({ t: 'burst', kind: 'skimPass', x: e.x[i], y: e.y[i] + 0.5, z: e.z[i], radius: 0.6, elements: f.elements, power: 0.6 });
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.status = 'poison'; S.statusPower = 2; S.statusDur = 5;
  S.status2 = 'chill'; S.status2Power = 1 + (ctx.env?.weather === 'coldSnap' ? 1 : 0); S.status2Dur = 3;
  hitEnemy(ctx, i, S);
  crystallizeCheck(ctx, f, i);
  f.n[3] = e.id[i];
  f.data[0]--;
  if (f.data[0] <= 0) {
    if (!f.splitPower && f.params?.fork && f.data[1] === 0) for (let k = -1; k <= 1; k++) { rot(f.dx, f.dz, k * 0.7, V); spawnSkimmer(ctx, f, null, f.x, f.z, V.x, V.z, 4, 1, f.dmg * 0.6); }
    ctx.fx.kill(f);
  }
}

registerSpellFx('rimeSkimmer', (ctx, f) => {
  const p = f.params;
  f.power = 1;
  f.n[Y_OFF] = 0.3;
  const e = ctx.enemies as EnemyRt;
  let ti = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (ti >= 0 && e.state[ti] !== EnemyState.Alive) ti = -1;
  if (ti < 0) {
    const j = pick(ctx, f, f.n[4] === 1);
    f.n[4] = 0;
    if (j >= 0) { ti = j; f.targetId = e.id[j]; f.targetIdx = j; f.n[0] = 0; }
    else { f.targetId = -1; f.n[0] += ctx.dt; if (f.n[0] >= IDLE) { ctx.fx.kill(f); return; } }
  }
  if (ti >= 0) {
    const dx = e.x[ti] - f.x, dz = e.z[ti] - f.z, d = Math.hypot(dx, dz);
    if (d <= f.radius + e.radius[ti]) { f.targetId = -1; pass(ctx, f, ti); if (!f.alive) return; }
    else { f.dx = dx / d; f.dz = dz / d; }
  }
  const st = SPEED * f.n[11] * ctx.dt;
  const nx = f.x + f.dx * st, nz = f.z + f.dz * st;
  if (walkAt(ctx.world, nx, nz) !== Walk.Open) { ctx.fx.kill(f); return; }
  f.x = nx; f.z = nz;
  // trail segments
  const sx = f.x - f.n[1], sz = f.z - f.n[2], sl = Math.hypot(sx, sz);
  if (sl >= SEG) {
    capFx(ctx, 'rimeTrail', f.spellId, 40);
    const life = (p?.trail ?? 4) * CAST.dur * (ctx.env?.weather === 'heatWave' ? 0.7 : 1);
    const tr = spawnChildFx(ctx, f, { kind: 'rimeTrail', x: f.n[1], y: 0.02, z: f.n[2], dx: sx / sl, dz: sz / sl, length: sl, radius: 0.5, life, dmg: 2, phase: 1 });
    if (tr) tr.tickT = 0.5;
    worldReaction(ctx, f.x, f.z, 0.8, 'ice', f.depth);
    f.n[1] = f.x; f.n[2] = f.z;
  }
});

registerSpellFx('rimeTrail', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  const e = ctx.enemies;
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.noCrit = true; S.status = 'poison'; S.statusPower = 1; S.statusDur = 5; S.status2 = 'chill'; S.status2Power = 1; S.status2Dur = 3;
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] !== EnemyState.Alive) continue; hitEnemy(ctx, i, S); crystallizeCheck(ctx, f, i); }
});

registerSpellFx('crystallize', (ctx, f) => {
  const e = statusColumns(ctx.enemies as EnemyRt);
  const i = resolveEnemy(e, f.targetId, f.targetIdx);
  if (i >= 0) { f.x = e.x[i]; f.z = e.z[i]; f.targetIdx = i; }
  if (f.n[0] === 1 || f.age + ctx.dt < f.life) return;
  f.n[0] = 1;
  const stacks = i >= 0 ? e.poisonN[i] + e.chillAmt[i] : 6;
  ctx.events.push({ t: 'burst', kind: 'crystalBurst', x: f.x, y: gy(ctx, f.x, f.z) + 0.8, z: f.z, radius: 2, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, 3 * stacks));
  S.noCrit = true; S.originX = f.x; S.originZ = f.z; S.knock = 1.5;
  hitCircle(ctx, f.x, f.z, 2, S, null);
});

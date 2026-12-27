// mudGolem 진흙 골렘 (Water 40 / Earth 60, SPELL_DATABASE §3.3 #30) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index: summon). One press raises ONE golem at the cursor; the cooldown starts when the
// golem has collapsed (anchor 'mudGolem'). Mana HIGH: a 12 s tank that soaks a pack's attacks.
// ALL NUMBERS ARE PLACEHOLDERS.
// The golem is an ALLY (sim/allies.ts): HP `hp` + `hpMin` per minute of run time (heat wave −25 %), `life` s; non-elite
// enemies within r6 target it (taunt, chance 1; elites and bosses ignore it). It walks toward the densest pack at 3 m/s,
// leashed within 14 m of the player, never blocks the player. Every 1.5 s it SLAMS a 90° cone 4 m toward the nearest
// enemy [G]: `dmg` + Wet + Stagger. It leaves sticky MUD PRINTS [G] every 1.5 m (r1.2, 3 s, −40 % speed; heat wave:
// hardened, no slow; max 12). When it dies or expires it COLLAPSES into a MUD PIT [G] r4, 5 s (−50 % speed + Wet).
// Rain: regenerates 2 % HP/s.
// F2: walking over a puddle heals 20 % and grows it +10 % size / damage (cap 3 growths, the puddle is consumed).
// F3: the collapse splits into 2 MUDLINGS (allies, 60 % size, 6 s, slam at 50 %).
// fx 'mudGolem' (anchor, ally): x,z, radius 1.2 (× growth), dx,dz facing, phase 1; data[0] = hp fraction 0..1, data[1] =
//   growths, data[2] = slam flash 1 → 0, data[3] = windup 0 → 1. fx 'mudling' (ally): same layout, radius 0.7. fx 'mudPrint' [G] r1.2.
//   fx 'mudPit' [G] r4. Bursts 'golemSlam' (cone: x,z golem, dx,dz, radius 4), 'golemCollapse' (r4).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { densestPoint, nearestEnemy, queryCircle, queryCone } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { makeAlly, allyTick, releaseAggro, A_HP } from '../../allies';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, capFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const SPEED = 3, LEASH = 14, SLAM_EVERY = 1.5;

export const mudGolem: SpellBehaviour = {
  kind: 'mudGolem',
  cast(ctx, slot, p, t) {
    const hp = ((p.hp ?? 400) + (p.hpMin ?? 40) * Math.floor(ctx.time / 60)) * (ctx.env?.weather === 'heatWave' ? 0.75 : 1);
    const f = spawnSpellFx(ctx, slot, { kind: 'mudGolem', x: t.x, y: 0, z: t.z, dx: t.dx, dz: t.dz, radius: 1.2, life: (p.life ?? 12) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (!f) return;
    makeAlly(f, { hp, tauntR: 6, chance: 1, eliteChance: 0 });
    f.n[0] = hp; f.n[1] = p.firstSlam ?? SLAM_EVERY; f.n[2] = 0; f.n[3] = 1; f.n[4] = 0; f.n[5] = 0;
    ctx.events.push({ t: 'burst', kind: 'golemRise', x: t.x, y: gy(ctx, t.x, t.z), z: t.z, radius: 1.5, elements: f.elements, power: 1 });
  },
};

function slam(ctx: SimCtx, f: FxRt, mul: number): void {
  const e = ctx.enemies;
  const i = nearestEnemy(ctx, f.x, f.z, 4 + f.radius);
  if (i < 0) return;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz) || 1;
  f.dx = dx / l; f.dz = dz / l; f.data[2] = 1;
  ctx.events.push({ t: 'burst', kind: 'golemSlam', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: 4, elements: f.elements, power: mul, dx: f.dx, dz: f.dz });
  const n = queryCone(ctx, f.x, f.z, f.dx, f.dz, Math.SQRT1_2, 4 + f.radius, Q);
  Object.assign(S, fxSpec(f, f.dmg * mul * f.n[3]));
  S.groundOnly = true; S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.status2 = 'stagger'; S.status2Power = 1; S.status2Dur = 0.4;
  S.originX = f.x; S.originZ = f.z; S.heavy = true;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], S);
}

function collapse(ctx: SimCtx, f: FxRt): void {
  if (f.n[5] === 1) return;
  f.n[5] = 1;
  releaseAggro(ctx, f);
  const p = f.params;
  ctx.events.push({ t: 'burst', kind: 'golemCollapse', x: f.x, y: gy(ctx, f.x, f.z) + 0.3, z: f.z, radius: 4, elements: f.elements, power: 1 });
  if (f.kind === 'mudGolem') {
    const pit = spawnChildFx(ctx, f, { kind: 'mudPit', x: f.x, y: 0.03, z: f.z, radius: 4 * CAST.area, life: 5, dmg: 0, phase: 1 });
    if (pit) pit.tickT = 0;
    if (p?.mudlings) for (let k = 0; k < 2; k++) {
      const x = f.x + (k ? 1.2 : -1.2), z = f.z;
      // 골렘의 생존 시간이 늘어나면 분열이 늦어지므로 작은 골렘도 같은 비율로 연장한다.
      const life = ctx.mods.rules.has('lastingMudlings') ? 6 * f.life / (p.life ?? 12) : 6;
      const m = spawnChildFx(ctx, f, { kind: 'mudling', beh: 'mudGolem', x, y: 0, z, dx: f.dx, dz: f.dz, radius: 0.7, life, dmg: f.dmg, phase: 1 });
      if (!m) continue;
      const hp = f.n[0] * 0.6;
      makeAlly(m, { hp, tauntR: 4, chance: 1, eliteChance: 0 });
      m.n[0] = hp; m.n[1] = SLAM_EVERY; m.n[3] = 0.5 * f.n[3]; m.n[4] = 0; m.n[5] = 0;
    }
  }
  ctx.fx.kill(f);
}

registerSpellFx('mudGolem', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.4, 0.3);
  allyTick(ctx, f);
  if (ctx.env?.weather === 'rain') f.n[A_HP] = Math.min(f.n[0], f.n[A_HP] + f.n[0] * 0.02 * ctx.dt);
  f.data[0] = Math.max(0, f.n[A_HP] / f.n[0]);
  f.data[2] = Math.max(0, f.data[2] - ctx.dt * 3);
  if (f.n[A_HP] <= 0 || f.age + ctx.dt >= f.life) { collapse(ctx, f); return; }
  // walk toward the densest pack (leashed to the player)
  const pl = ctx.player;
  let tx = f.x, tz = f.z;
  if (densestPoint(ctx, f.x, f.z, 10, 3, DP) > 0) { tx = DP.x; tz = DP.z; }
  if (Math.hypot(tx - pl.x, tz - pl.z) > LEASH) { const d = Math.hypot(tx - pl.x, tz - pl.z); tx = pl.x + (tx - pl.x) / d * LEASH; tz = pl.z + (tz - pl.z) / d * LEASH; }
  const dx = tx - f.x, dz = tz - f.z, l = Math.hypot(dx, dz);
  if (l > 1) {
    const st = Math.min(l - 1, SPEED * ctx.dt);
    const nx = f.x + dx / l * st, nz = f.z + dz / l * st;
    if (walkAt(ctx.world, nx, nz) === Walk.Open) {
      f.x = nx; f.z = nz; f.dx = dx / l; f.dz = dz / l; f.n[4] += st;
      if (f.kind === 'mudGolem' && f.n[4] >= 1.5) {
        f.n[4] = 0;
        capFx(ctx, 'mudPrint', f.spellId, 12);
        spawnChildFx(ctx, f, { kind: 'mudPrint', x: f.x, y: 0.02, z: f.z, radius: 1.2, life: 3, dmg: 0, phase: 1 });
      }
    }
  }
  // F2: puddles heal and grow it
  if (p?.puddleGrow && f.kind === 'mudGolem' && f.data[1] < 3) for (const o of ctx.env.objs) {
    if (!o.alive || o.kind !== 'puddle' || Math.hypot(o.x - f.x, o.z - f.z) > o.r) continue;
    f.data[1]++; f.n[3] *= 1.1; f.radius *= 1.1;
    f.n[A_HP] = Math.min(f.n[0], f.n[A_HP] + f.n[0] * 0.2);
    if (o.fx) ctx.fx.kill(o.fx); else o.consumed = 30;
    break;
  }
  f.n[1] -= ctx.dt;
  if (f.n[1] <= 0) { f.n[1] += SLAM_EVERY; slam(ctx, f, 1); }
  // 피해 판정 직전 0.6초만 팔을 든다. 준비 동작도 실제 공격 방향으로 맞춘다.
  f.data[3] = 0;
  if (f.n[1] < 0.6) {
    const i = nearestEnemy(ctx, f.x, f.z, 4 + f.radius);
    if (i >= 0) {
      const dx = ctx.enemies.x[i] - f.x, dz = ctx.enemies.z[i] - f.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0) { f.dx = dx / dist; f.dz = dz / dist; }
      f.data[3] = 1 - f.n[1] / 0.6;
    }
  }
});
registerSpellFx('mudling', () => { /* driven by beh 'mudGolem' */ });

function slowZone(ctx: SimCtx, f: FxRt, slow: number, wet: boolean): void {
  f.power = envelope(f.age, f.life, 0.2, 0.5);
  if ((ctx.tick & 7) !== 0 || slow <= 0) return;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || (e.flags[i] & 1 && e.groundedT[i] <= 0)) continue;
    applyStatus(ctx, i, 'slow', slow, 0.3, f.depth);
    if (wet) applyStatus(ctx, i, 'wet', 1, 1, f.depth);
  }
}
registerSpellFx('mudPrint', (ctx, f) => slowZone(ctx, f, ctx.env?.weather === 'heatWave' ? 0 : 0.4, false));
registerSpellFx('mudPit', (ctx, f) => { slowZone(ctx, f, 0.5, true); if (f.n[0] === 0) { f.n[0] = 1; worldReaction(ctx, f.x, f.z, f.radius, 'water', f.depth); } });

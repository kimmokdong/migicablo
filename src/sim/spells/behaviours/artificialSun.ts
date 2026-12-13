// artificialSun 인공 태양 (Light 70 / Gravity 30, SPELL_DATABASE §3.1 #8) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index "orbiting bodies"): one press raises a Sun 4 m above the player for `life` s; it
// follows the player (anchor 'artificialSun'; cooldown after). §3.1 made it permanent — in v2 a sustained spell must
// end, so it is a long sustained effect. Mana HIGH: long uptime, it works on its own, and neither parent is rapid.
// The rays keep §3.1's "Strongest within 12 m" as the Sun's own pick (aim none: nothing to aim with).
// ALL NUMBERS ARE PLACEHOLDERS.
// PLANETS orbit the Sun on two rings (r5 1 rev / 3 s, r8 1 rev / 5 s): contact `planetDmg` (each enemy once per 0.6 s
// per planet) and enemies within 2 m of a planet are dragged 1 m toward it. Every 0.5 s a SOLAR RAY hits the
// Strongest enemy within 12 m (`rayDmg`). Every 6 s a FLARE: r8 `flare` + Purge + Crushed (+20 % taken, 3 s — §3.1's
// "Exposed"), light world reaction (mana devices charge).
// F1: 3 planets (2 on r5, 1 on r8). F2: 4 planets; planet contact Grounds floaters 2 s.
// F3: the Sun pulls every enemy within r10 toward the r6.5 orbit band (0.8 m/s); Flare ×1.5; every 3rd Flare leaves a
//     CORONA (annulus r6–8, 3 s, `coronaDps`).
// fx 'artificialSun' (anchor): x,z = player, y offset 4, radius = 8 (outer ring); data[0] = flare flash 1 → 0,
//   data[1] = flare count. fx 'sunPlanet': x,z, y offset 1, radius 0.8; data[0] = ring radius, data[1] = angle.
//   fx 'sunCorona' [G]: x,z, radius 8 (outer), length 6 (inner r), 3 s. Chain 'solarRay' (sun → target);
//   burst 'solarFlare' (r8).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { fxCanHit } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitRing, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const SUN_Y = 4;
const RINGS = [{ r: 5, period: 3 }, { r: 8, period: 5 }];
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QS = new Int32Array(1024);
const LIGHT: ['light'] = ['light'];

export const artificialSun: SpellBehaviour = {
  kind: 'artificialSun',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const sun = spawnSpellFx(ctx, slot, { kind: 'artificialSun', x: pl.x, y: SUN_Y, z: pl.z, radius: 8, life: (p.life ?? 12) * CAST.dur, dmg: p.rayDmg ?? 45, phase: 1 });
    if (!sun) return;
    sun.tickT = 0.5; sun.n[0] = p.flareEvery ?? 6; sun.n[1] = CAST.area;
    const n = p.planets ?? 3;
    for (let k = 0; k < n; k++) {
      const ring = k % 3 === 2 ? 1 : 0;   // 2 inner, 1 outer, (4th: inner)
      const pl2 = spawnChildFx(ctx, sun, { kind: 'sunPlanet', x: pl.x, y: 1, z: pl.z, radius: 0.8, life: sun.life, dmg: p.planetDmg ?? 30, phase: 1, hitEvery: 0.6 });
      if (!pl2) continue;
      pl2.targetId = sun.id;
      pl2.data[0] = RINGS[ring].r * (ctx.env?.weather === 'lowGravity' ? 1.2 : 1);
      pl2.data[1] = k * (Math.PI * 2 / n);
      pl2.n[0] = RINGS[ring].period;
    }
  },
};

function strongest(ctx: SimCtx, x: number, z: number, r: number): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, x, z, r, QS);
  let best = -1, hp = -1;
  for (let j = 0; j < n; j++) { const i = QS[j]; if (e.state[i] === EnemyState.Alive && e.hp[i] + e.shield[i] > hp) { hp = e.hp[i] + e.shield[i]; best = i; } }
  return best;
}

function flare(ctx: SimCtx, sun: FxRt): void {
  const p = sun.params;
  sun.data[0] = 1; sun.data[1]++;
  const r = 8 * sun.n[1];
  const mul = p?.orbitPull ? 1.5 : 1;
  ctx.events.push({ t: 'burst', kind: 'solarFlare', x: sun.x, y: sun.y, z: sun.z, radius: r, elements: sun.elements, power: 1 });
  Object.assign(S, fxSpec(sun, (p?.flare ?? 60) * mul));
  S.purge = true; S.status = 'purge'; S.status2 = 'crush'; S.status2Power = 1; S.status2Dur = 3; S.originX = sun.x; S.originZ = sun.z;
  const n = queryCircle(ctx, sun.x, sun.z, r, QS);
  for (let j = 0; j < n; j++) if (ctx.enemies.state[QS[j]] === EnemyState.Alive) hitEnemy(ctx, QS[j], S);
  worldReaction(ctx, sun.x, sun.z, r, 'light', sun.depth);
}

registerSpellFx('artificialSun', (ctx, sun) => {
  const p = sun.params;
  const pl = ctx.player;
  sun.x = pl.x; sun.z = pl.z; sun.n[Y_OFF] = SUN_Y;
  sun.power = envelope(sun.age, sun.life, 0.3, 0.4);
  if (sun.data[0] > 0) sun.data[0] = Math.max(0, sun.data[0] - ctx.dt * 3);
  // F3: pull toward the r6.5 band
  if (p?.orbitPull && (ctx.tick & 3) === 0) {
    const e = ctx.enemies;
    const n = queryCircle(ctx, sun.x, sun.z, 10, QS);
    for (let j = 0; j < n; j++) {
      const i = QS[j];
      const d = Math.hypot(e.x[i] - sun.x, e.z[i] - sun.z);
      if (d > 6.8) applyPull(ctx, i, sun.x, sun.z, p.orbitPull, 0.1);
    }
  }
  sun.n[0] -= ctx.dt;
  if (sun.n[0] <= 0) { sun.n[0] += p?.flareEvery ?? 6; flare(ctx, sun); }
  // 완성형의 기본 수명(14초)에도 마지막 코로나가 반드시 한 번 발생한다.
  if (p?.corona && sun.phase === 1 && sun.age + ctx.dt >= sun.life) {
    sun.phase = 2;
    const c = spawnChildFx(ctx, sun, { kind: 'sunCorona', x: sun.x, y: 0.05, z: sun.z,
      radius: 8 * sun.n[1], length: 6 * sun.n[1], life: 3, dmg: (p.coronaDps ?? 20) * 0.5, phase: 1 });
    if (c) c.tickT = 0.25;
  }
  sun.tickT -= ctx.dt;
  if (sun.tickT > 0) return;
  sun.tickT += 0.5;
  const i = strongest(ctx, sun.x, sun.z, 12);
  if (i < 0) return;
  const e = ctx.enemies;
  Object.assign(S, fxSpec(sun));
  S.elements = LIGHT; S.split = undefined; S.purge = true; S.originX = sun.x; S.originZ = sun.z;
  ctx.events.push({ t: 'chain', kind: 'solarRay', points: [sun.x, sun.y, sun.z, e.x[i], e.y[i] + 1, e.z[i]], elements: LIGHT, power: 0.8 });
  hitEnemy(ctx, i, S);
});

registerSpellFx('sunPlanet', (ctx, f) => {
  const a = ctx.fx.active;
  let sun: FxRt | null = null;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].id === f.targetId) { sun = a[k]; break; }
  if (!sun) { ctx.fx.kill(f); return; }
  f.power = sun.power;
  f.data[1] += ctx.dt * Math.PI * 2 / (f.n[0] || 3);
  const x0 = f.x, z0 = f.z;
  f.x = sun.x + Math.sin(f.data[1]) * f.data[0]; f.z = sun.z + Math.cos(f.data[1]) * f.data[0];
  f.dx = Math.cos(f.data[1]); f.dz = -Math.sin(f.data[1]);
  f.n[Y_OFF] = 1;
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  // drag within 2 m toward the planet (every 4th step), contact hits
  const n = queryCircle(ctx, f.x, f.z, 2, QS);
  for (let j = 0; j < n; j++) {
    const i = QS[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if ((ctx.tick & 3) === 0) applyPull(ctx, i, f.x, f.z, 1, 0.1);
    const d = Math.hypot(e.x[i] - f.x, e.z[i] - f.z);
    if (d > f.radius + e.radius[i] && Math.hypot(e.x[i] - x0, e.z[i] - z0) > f.radius + e.radius[i]) continue;
    if (!fxCanHit(f, e.id[i], ctx.time)) continue;
    Object.assign(S, fxSpec(f));
    S.knock = 2; S.knockX = f.dx; S.knockZ = f.dz;
    hitEnemy(ctx, i, S);
    if (p?.ground && e.state[i] === EnemyState.Alive && (e.flags[i] & EF.Floating) !== 0) applyStatus(ctx, i, 'grounded', 1, 2, f.depth);
  }
  void gy;
});

registerSpellFx('sunCorona', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  Object.assign(S, fxSpec(f));
  S.noCrit = true;
  hitRing(ctx, f.x, f.z, f.length, f.radius, 0, 1, -2, S, null);
  void Q;
});

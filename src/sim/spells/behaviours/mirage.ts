// mirage 신기루 (Wind 40 / Light 60, SPELL_DATABASE §3.3 #41) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index: decoys). One press sets the mirages around the cursor (the doc places them
// around the player; the point cell puts them where the player aims); the cooldown starts when the last one is gone
// (anchor 'mirageDecoy'). Mana MID: an aggro tool for ranged-heavy waves.
// ALL NUMBERS ARE PLACEHOLDERS.
// `mirages` copies of the player (max 4 per spell, shared ally cap 16) appear on a ring r2.5 around the cursor. Each is an
// ALLY (sim/allies.ts): `life` s, HP `hits` enemy hits; every enemy within 10 m re-rolls its target each 1 s with 50 %
// to a mirage (fog 80 %; elites 25 %; bosses never). Mirages drift 0.8 m/s (downwind in a gale, else slowly circling the
// cursor). Every 1.5 s each GUSTS light at the nearest enemy: 60° × 6 m, `gust` + 2 m push. A mirage FLASHES (r`flashR`:
// `flash` + Blind 2 s) when it is struck (at most once per 1 s) and when it expires or breaks.
// F2: HP 5 hits, Flash r5. F3: once per 10 s, if the player is below 50 % HP when a mirage flashes, the player SWAPS
// places with it.
// fx 'mirageDecoy' (anchor, ally): x,z (y offset 0), dx,dz facing, radius 0.5; data[0] = hp fraction, data[1] = flash
//   1 → 0. Bursts 'mirageGust' (sector: dx,dz, radius 6), 'mirageFlash' (r flash), 'mirageSwap' (r1 at both ends).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { nearestEnemy, queryCircle, queryCone } from '../../spatial';
import { windDrift } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { makeAlly, allyTick, allyRoom, releaseAggro, A_HP } from '../../allies';
import { CAST, fxSpec, spawnSpellFx, countFx, Q, V, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const SWAP = new WeakMap<SimCtx, number>();

export const mirage: SpellBehaviour = {
  kind: 'mirage',
  cast(ctx, slot, p, t) {
    const n = p.mirages ?? 3;
    const chance = ctx.env?.weather === 'fog' ? 0.8 : 0.5;
    for (let k = 0; k < n; k++) {
      if (!allyRoom(ctx) || countFx(ctx, 'mirageDecoy', slot.id) >= 4) break;
      const a = k * Math.PI * 2 / n + 0.4;
      let x = t.x + Math.sin(a) * 2.5, z = t.z + Math.cos(a) * 2.5;
      if (walkAt(ctx.world, x, z) !== Walk.Open) { x = t.x; z = t.z; }
      const f = spawnSpellFx(ctx, slot, { kind: 'mirageDecoy', x, y: 0, z, dx: t.dx, dz: t.dz, radius: 0.5, life: (p.life ?? 8) * CAST.dur, dmg: p.gust ?? 15, phase: 1 });
      if (!f) continue;
      makeAlly(f, { hp: p.hits ?? 3, hits: true, tauntR: 10, chance, eliteChance: chance * 0.5 });
      f.n[0] = t.x; f.n[1] = t.z; f.n[2] = 1.5 - k * 0.3; f.n[3] = 0; f.n[4] = 0; f.n[5] = p.hits ?? 3;
    }
  },
};

function flash(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const r = (p?.flashR ?? 4) * CAST.area;
  f.data[1] = 1;
  ctx.events.push({ t: 'burst', kind: 'mirageFlash', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: r, elements: f.elements, power: 1 });
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, r, Q);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) ids.push(Q[j]);
  Object.assign(S, fxSpec(f, p?.flash ?? 50));
  S.originX = f.x; S.originZ = f.z; S.purge = true;
  const until = ctx.time + 2;
  for (const i of ids) { hitEnemy(ctx, i, S); if (e.state[i] === EnemyState.Alive && !(e.flags[i] & 16) && e.blindT[i] < until) e.blindT[i] = until; }
  // F3 swap
  const pl = ctx.player;
  if (p?.swap && pl.alive && pl.hp < pl.maxHp * 0.5 && (SWAP.get(ctx) ?? -99) + 10 <= ctx.time && walkAt(ctx.world, f.x, f.z) === Walk.Open) {
    SWAP.set(ctx, ctx.time);
    ctx.events.push({ t: 'burst', kind: 'mirageSwap', x: pl.x, y: gy(ctx, pl.x, pl.z) + 1, z: pl.z, radius: 1, elements: f.elements, power: 1 });
    const px = pl.x, pz = pl.z;
    pl.x = f.x; pl.z = f.z; f.x = px; f.z = pz;
    ctx.events.push({ t: 'burst', kind: 'mirageSwap', x: pl.x, y: gy(ctx, pl.x, pl.z) + 1, z: pl.z, radius: 1, elements: f.elements, power: 1 });
  }
}

registerSpellFx('mirageDecoy', (ctx, f) => {
  f.power = Math.min(1, f.age / 0.3);
  f.data[1] = Math.max(0, f.data[1] - ctx.dt * 3);
  const before = f.n[A_HP];
  const took = allyTick(ctx, f);
  f.data[0] = Math.max(0, f.n[A_HP] / f.n[5]);
  if (f.n[A_HP] <= 0 || f.age + ctx.dt >= f.life) {
    if (f.n[3] === 0) { f.n[3] = 1; releaseAggro(ctx, f); flash(ctx, f); }
    ctx.fx.kill(f);
    return;
  }
  if (took > 0 && before > f.n[A_HP] && f.age - f.n[4] >= 1) { f.n[4] = f.age; flash(ctx, f); }
  // drift
  if (ctx.env?.weather === 'gale') windDrift(ctx, V);
  else { const a = f.age * 0.4 + f.n[2] * 3; V.x = Math.cos(a); V.z = -Math.sin(a); }
  const vl = Math.hypot(V.x, V.z) || 1;
  const nx = f.x + V.x / vl * 0.8 * ctx.dt, nz = f.z + V.z / vl * 0.8 * ctx.dt;
  if (walkAt(ctx.world, nx, nz) === Walk.Open) { f.x = nx; f.z = nz; }
  // gust
  f.n[2] -= ctx.dt;
  if (f.n[2] > 0) return;
  f.n[2] += 1.5;
  const e = ctx.enemies;
  const i = nearestEnemy(ctx, f.x, f.z, 6);
  if (i < 0) return;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz) || 1;
  f.dx = dx / l; f.dz = dz / l;
  ctx.events.push({ t: 'burst', kind: 'mirageGust', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 6, elements: f.elements, power: 0.7, dx: f.dx, dz: f.dz });
  const n = queryCone(ctx, f.x, f.z, f.dx, f.dz, Math.cos(Math.PI / 6), 6, Q);
  Object.assign(S, fxSpec(f));
  S.noCrit = true; S.originX = f.x; S.originZ = f.z; S.knock = 12; S.knockX = f.dx; S.knockZ = f.dz;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], S);
});

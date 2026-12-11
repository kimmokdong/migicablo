// duneWake 모래 물결 (Wind 50 / Earth 50, SPELL_DATABASE §3.3 #40) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index: "movement-linked wake"). The doc's "persistent" wake becomes one press = a wake
// for `life` s; the cooldown starts when it ends (anchor 'duneWake'). Mana MID: rewards kiting, no aim.
// ALL NUMBERS ARE PLACEHOLDERS.
// While the player MOVES, a DUNE rises behind every 1.5 m walked (r1.3, 5 s, max 20); while the player STANDS STILL a
// dune rises every 0.5 s on a ring r3 around them (max 8 ring dunes). Dunes [G] slow enemies on them by 35 %. Every 2 s
// every dune at once fires a GUST at the nearest enemy within 4 m (gale +2 m): a 40° sector, `dmg` (heat wave +20 %) +
// knockback (~1.5 m) + Blind 1.5 s on ranged enemies. A dune on a puddle (and every dune in rain) is MUD: no gust, −50 %.
// F2: each dune absorbs one enemy bolt. F3: every 10 s all dunes lift into a SANDSTORM r6 around the player for 3 s
// (`storm` per 0.5 s + Blind).
// The forced-fusion harness walks the player in a circle for this spell (tools/sim/fusionHarness.ts HARNESS_HINTS).
// fx 'duneWake' (anchor): x,z = player; data[0] = gust flash 1 → 0. fx 'dune' [G]: x,z, radius 1.3, phase 1; data[0] =
//   1 ring dune, data[1] = 1 mud, data[2] = 1 bolt absorbed. fx 'sandstorm' (F3): follows the player, r6, 3 s.
// Bursts 'duneGust' (sector: x,z dune, dx,dz, radius 4).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { nearestEnemy, queryCircle, queryCone } from '../../spatial';
import { Walk, walkAt } from '../../../world/types';
import { ENEMY_TYPES } from '../../../data/enemies';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, countFx, capFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QD = new Int32Array(256);
const DUNES: FxRt[] = [];

export const duneWake: SpellBehaviour = {
  kind: 'duneWake',
  cast(ctx, slot, p, _t) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'duneWake', x: pl.x, y: 0, z: pl.z, radius: 0, life: (p.life ?? 10) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (f) { f.n[0] = 0; f.n[1] = pl.x; f.n[2] = pl.z; f.n[3] = 0; f.n[4] = 2; f.n[5] = 10; f.n[6] = 0; }
  },
};

function onPuddle(ctx: SimCtx, x: number, z: number): boolean {
  for (const o of ctx.env.objs) if (o.alive && o.kind === 'puddle' && Math.hypot(o.x - x, o.z - z) <= o.r) return true;
  return false;
}

function raise(ctx: SimCtx, f: FxRt, x: number, z: number, ring: number): void {
  if (walkAt(ctx.world, x, z) !== Walk.Open) return;
  if (ring) { if (countRing(ctx, f.spellId) >= 8) return; }
  else capFx(ctx, 'dune', f.spellId, 20 + countRing(ctx, f.spellId));
  const d = spawnChildFx(ctx, f, { kind: 'dune', x, y: 0.02, z, radius: 1.3, life: 5 * CAST.dur, dmg: f.dmg, phase: 1 });
  if (!d) return;
  d.data[0] = ring; d.data[1] = ctx.env?.weather === 'rain' || onPuddle(ctx, x, z) ? 1 : 0;
}
function countRing(ctx: SimCtx, spellId: string): number {
  let n = 0;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'dune' && o.spellId === spellId && o.data[0] === 1) n++;
  return n;
}

function gusts(ctx: SimCtx, f: FxRt): void {
  const e = statusColumns(ctx.enemies);
  const reach = 4 + (ctx.env?.weather === 'gale' ? 2 : 0);
  const amt = f.dmg * (ctx.env?.weather === 'heatWave' ? 1.2 : 1);
  DUNES.length = 0;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'dune' && o.spellId === f.spellId && o.data[1] === 0) DUNES.push(o);
  for (const d of DUNES) {
    const i = nearestEnemy(ctx, d.x, d.z, reach);
    if (i < 0) continue;
    const dx = e.x[i] - d.x, dz = e.z[i] - d.z, l = Math.hypot(dx, dz) || 1;
    ctx.events.push({ t: 'burst', kind: 'duneGust', x: d.x, y: gy(ctx, d.x, d.z) + 0.4, z: d.z, radius: reach, elements: f.elements, power: 0.7, dx: dx / l, dz: dz / l });
    const n = queryCone(ctx, d.x, d.z, dx / l, dz / l, Math.cos(20 * Math.PI / 180), reach, QD);
    Object.assign(S, fxSpec(f, amt));
    S.originX = d.x; S.originZ = d.z; S.knock = 9; S.knockX = dx / l; S.knockZ = dz / l;
    for (let j = 0; j < n; j++) {
      const k = QD[j];
      if (e.state[k] !== EnemyState.Alive) continue;
      hitEnemy(ctx, k, S);
      if (e.state[k] === EnemyState.Alive && ENEMY_TYPES[e.type[k]].role === 'ranged') e.blindT[k] = Math.max(e.blindT[k], ctx.time + 1.5);
    }
  }
}

registerSpellFx('duneWake', (ctx, f) => {
  const p = f.params;
  const pl = ctx.player;
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  f.x = pl.x; f.z = pl.z;
  f.data[0] = Math.max(0, f.data[0] - ctx.dt * 3);
  if (f.age + 0.05 > f.life) return;
  const mv = Math.hypot(pl.x - f.n[1], pl.z - f.n[2]);
  if (mv > 0.01) {
    f.n[0] += mv; f.n[3] = 0;
    if (f.n[0] >= 1.5) {
      f.n[0] = 0;
      const l = mv || 1;
      raise(ctx, f, pl.x - (pl.x - f.n[1]) / l * 1.2, pl.z - (pl.z - f.n[2]) / l * 1.2, 0);
    }
  } else {
    f.n[3] += ctx.dt;
    if (f.n[3] >= 0.5) { f.n[3] = 0; const a = f.n[6]++ * 0.785; raise(ctx, f, pl.x + Math.sin(a) * 3, pl.z + Math.cos(a) * 3, 1); }
  }
  f.n[1] = pl.x; f.n[2] = pl.z;
  f.n[4] -= ctx.dt;
  if (f.n[4] <= 0) { f.n[4] += 2; f.data[0] = 1; gusts(ctx, f); }
  if (p?.storm) {
    f.n[5] -= ctx.dt;
    if (f.n[5] <= 0 && countFx(ctx, 'dune', f.spellId) > 0) {
      f.n[5] += 10;
      const s = spawnChildFx(ctx, f, { kind: 'sandstorm', x: pl.x, y: 0, z: pl.z, radius: 6, life: 3, dmg: p.storm, phase: 1 });
      if (s) s.tickT = 0;
    }
  }
});

registerSpellFx('dune', (ctx, d) => {
  d.power = envelope(d.age, d.life, 0.3, 0.5);
  // F2: absorb one enemy bolt
  if (d.params?.absorb && d.data[2] === 0) for (const o of ctx.fx.active) {
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt' || Math.hypot(o.x - d.x, o.z - d.z) > d.radius) continue;
    ctx.fx.kill(o); d.data[2] = 1; break;
  }
  if ((ctx.tick & 7) !== 0) return;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, d.x, d.z, d.radius, Q);
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && (!(e.flags[i] & 1) || e.groundedT[i] > 0)) applyStatus(ctx, i, 'slow', d.data[1] ? 0.5 : 0.35, 0.3, d.depth); }
});

registerSpellFx('sandstorm', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.3, 0.5);
  f.x = ctx.player.x; f.z = ctx.player.z;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const until = ctx.time + 1;
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && e.blindT[i] < until && !(e.flags[i] & 16)) e.blindT[i] = until; }
  Object.assign(S, fxSpec(f));
  S.noCrit = true;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

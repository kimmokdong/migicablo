// duneWake 모래 물결 (Wind 50 / Earth 50, SPELL_DATABASE §3.3 #40) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index: "movement-linked wake"). The doc's "persistent" wake becomes one press = a wake
// for `life` s; the cooldown starts when it ends (anchor 'duneWake'). Mana MID: rewards kiting, no aim.
// ALL NUMBERS ARE PLACEHOLDERS.
// 이동 시 자취, 정지 시 원을 이루는 언덕이 2초마다 생성 순서대로 돌풍을 보낸다.
// 남은 언덕은 종료 직전에 시전자 쪽으로 빨려 들어가고 마지막 모래폭풍을 한 번 일으킨다.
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
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QD = new Int32Array(256);
const DUNES: FxRt[] = [];

export const duneWake: SpellBehaviour = {
  kind: 'duneWake',
  cast(ctx, slot, p, _t) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'duneWake', x: pl.x, y: 0, z: pl.z, radius: 0, life: (p.life ?? 10) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (f) { f.n[0] = 0; f.n[1] = pl.x; f.n[2] = pl.z; f.n[3] = 0; f.n[4] = 2; f.n[5] = 0; f.n[6] = 0; }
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
  const d = spawnChildFx(ctx, f, { kind: 'dune', x, y: 0.02, z, radius: 1.3 * CAST.area, life: 5 * f.life / (f.params?.life ?? 10), dmg: f.dmg, phase: 1 });
  if (!d) return;
  d.targetId = f.id; d.data[0] = ring; d.data[1] = ctx.env?.weather === 'rain' || onPuddle(ctx, x, z) ? 1 : 0;
  // 원형 배치에서는 바깥쪽, 달릴 때는 이동 방향을 향하는 모래 능선.
  const sign = ring ? 1 : -1, dist = Math.hypot(x - f.x, z - f.z) || 1;
  d.dx = sign * (x - f.x) / dist; d.dz = sign * (z - f.z) / dist;
}
function countRing(ctx: SimCtx, spellId: string): number {
  let n = 0;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'dune' && o.spellId === spellId && o.data[0] === 1) n++;
  return n;
}

function gusts(ctx: SimCtx, f: FxRt): void {
  DUNES.length = 0;
  for (const o of ctx.fx.active) {
    if (o.alive && o.beh === 'dune' && o.targetId === f.id && !o.data[1]) DUNES.push(o);
  }
  for (let j = 0; j < DUNES.length; j++) {
    const d = DUNES[j];
    // 압력이 능선을 따라 전해지는 시간. 진흙 언덕은 기존처럼 돌풍에서 제외한다.
    d.n[0] = Math.min(0.09 * (j + 1), 1.1 * (j + 1) / DUNES.length);
    d.data[3] = 0.1;
  }
}

function gust(ctx: SimCtx, d: FxRt): void {
  const e = statusColumns(ctx.enemies);
  const reach = 4 * Math.sqrt(CAST.area) + (ctx.env?.weather === 'gale' ? 2 : 0);
  const amt = d.dmg * (ctx.env?.weather === 'heatWave' ? 1.2 : 1);
  const i = nearestEnemy(ctx, d.x, d.z, reach);
  if (i < 0) return;
  const dx = e.x[i] - d.x, dz = e.z[i] - d.z, l = Math.hypot(dx, dz) || 1;
  ctx.events.push({ t: 'burst', kind: 'duneGust', x: d.x, y: gy(ctx, d.x, d.z) + 0.4, z: d.z, radius: reach, elements: d.elements, power: 0.7, dx: dx / l, dz: dz / l });
  const n = queryCone(ctx, d.x, d.z, dx / l, dz / l, Math.cos(20 * Math.PI / 180), reach, QD);
  Object.assign(S, fxSpec(d, amt));
  S.originX = d.x; S.originZ = d.z; S.knock = 9; S.knockX = dx / l; S.knockZ = dz / l;
  for (let j = 0; j < n; j++) {
    const k = QD[j];
    if (e.state[k] !== EnemyState.Alive) continue;
    hitEnemy(ctx, k, S);
    if (e.state[k] === EnemyState.Alive && ENEMY_TYPES[e.type[k]].role === 'ranged') e.blindT[k] = Math.max(e.blindT[k], ctx.time + 1.5);
  }
}

registerSpellFx('duneWake', (ctx, f) => {
  const p = f.params;
  const pl = ctx.player;
  f.power = envelope(f.age, f.life, 0.2, 0.3);
  f.x = pl.x; f.z = pl.z;
  f.data[0] = Math.max(0, f.data[0] - ctx.dt * 3);
  if (p?.storm && f.age >= f.life - 0.8) {
    if (f.phase === 1) {
      f.phase = 2;
      for (const d of ctx.fx.active) {
        if (!d.alive || d.beh !== 'dune' || d.targetId !== f.id) continue;
        d.phase = 2; d.life = d.age + 0.42; d.n[0] = 0;
        f.n[5]++;
      }
    }
    if (f.phase === 2 && f.age >= f.life - 0.38 && f.n[5] > 0) {
      f.phase = 3;
      spawnChildFx(ctx, f, { kind: 'sandstorm', x: pl.x, y: 0, z: pl.z, radius: 6 * Math.sqrt(CAST.area), life: 3, dmg: p.storm, phase: 1 });
    }
    return;
  }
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
});

registerSpellFx('dune', (ctx, d) => {
  d.power = envelope(d.age, d.life, 0.3, 0.5);
  if (d.phase === 2) {
    const step = Math.min(1, ctx.dt / Math.max(ctx.dt, d.life - d.age));
    d.x += (ctx.player.x - d.x) * step;
    d.z += (ctx.player.z - d.z) * step;
    return;
  }
  d.data[3] = Math.max(0, d.data[3] - ctx.dt * 3);
  if (d.n[0] > 0 && (d.n[0] -= ctx.dt) <= 0) { d.data[3] = 1; gust(ctx, d); }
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

// sanctuaryMonolith 성역의 석비 (Earth 40 / Light 60, SPELL_DATABASE §3.3 #44) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press raises the monolith at the cursor (the doc puts it 3 m from the
// player; the point cell lets the player choose the safe spot); the cooldown starts when it has toppled (anchor
// 'sanctuaryMonolith'). Mana HIGH: a 10 s defensive zone with heal and damage reduction.
// ALL NUMBERS ARE PLACEHOLDERS.
// The MONOLITH (obstacle r1 for enemies only — the player walks through) projects a SANCTUARY r`radius` for `life` s:
// the player inside regenerates 2 HP/s and takes −20 % damage (player.wardUntil); enemy bolts entering it are destroyed
// (≤ 20 / s); enemies inside take `dmg` per 0.5 s + Purge. Every 2 s it fires BEAMS at the 4 nearest enemies within
// 12 m (noon +1): `beam` each.
// F2: r7; the placement SLAMS r4: `slam` + Stagger. F3: at the end it TOPPLES toward the densest pack: capsule 10 m ×
// 2.5 m, `topple` + Stagger (heavy).
// Not translated: the Seal-ring channel-speed bonus.
// fx 'sanctuaryMonolith' (anchor): x,z (monolith), radius = sanctuary r, length 4 (monolith height), phase 1 → 2
//   toppling (0.4 s; dx,dz = fall direction). Chain events 'monolithBeam' (top of the monolith → target).
//   Bursts 'monolithSlam' (r4), 'monolithTopple' (x,z monolith, dx,dz, radius 10).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { densestPoint, queryCapsule, queryCircle } from '../../spatial';
import { healPlayer } from '../../player';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const TOPPLE_T = 0.4;

export const sanctuaryMonolith: SpellBehaviour = {
  kind: 'sanctuaryMonolith',
  cast(ctx, slot, p, t) {
    const life = (p.life ?? 10) * CAST.dur;
    const f = spawnSpellFx(ctx, slot, { kind: 'sanctuaryMonolith', x: t.x, y: 0, z: t.z, dx: t.dx, dz: t.dz, radius: (p.radius ?? 6) * Math.sqrt(CAST.area), length: 4, life: life + TOPPLE_T, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.n[0] = life; f.n[1] = 2; f.tickT = 0.5; f.n[2] = 0; f.n[3] = -1; f.n[4] = 0;
    worldReaction(ctx, t.x, t.z, 2, 'earth', 0, true);
    if (p.slam) {
      ctx.events.push({ t: 'burst', kind: 'monolithSlam', x: t.x, y: gy(ctx, t.x, t.z) + 0.2, z: t.z, radius: 4, elements: f.elements, power: 1 });
      Object.assign(S, fxSpec(f, p.slam));
      S.heavy = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.5; S.originX = t.x; S.originZ = t.z; S.knock = 3;
      hitCircle(ctx, t.x, t.z, 4, S, null);
    }
  },
};

function topple(ctx: SimCtx, f: FxRt): void {
  const p = f.params!;
  let dx = f.dx, dz = f.dz;
  if (densestPoint(ctx, f.x, f.z, 12, 3, DP) > 0) { const l = Math.hypot(DP.x - f.x, DP.z - f.z) || 1; dx = (DP.x - f.x) / l; dz = (DP.z - f.z) / l; }
  f.dx = dx; f.dz = dz;
  ctx.events.push({ t: 'burst', kind: 'monolithTopple', x: f.x, y: gy(ctx, f.x, f.z) + 0.3, z: f.z, radius: 10, elements: f.elements, power: 1, dx, dz });
  const n = queryCapsule(ctx, f.x, f.z, f.x + dx * 10, f.z + dz * 10, 1.25, Q);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (ctx.enemies.state[Q[j]] === EnemyState.Alive) ids.push(Q[j]);
  Object.assign(S, fxSpec(f, p.topple));
  S.heavy = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.6; S.originX = f.x; S.originZ = f.z; S.knock = 3;
  for (const i of ids) hitEnemy(ctx, i, S);
  worldReaction(ctx, f.x + dx * 5, f.z + dz * 5, 2.5, 'earth', f.depth, true);
}

registerSpellFx('sanctuaryMonolith', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, TOPPLE_T);
  if (f.phase === 2) return;
  if (f.age >= f.n[0]) { f.phase = 2; f.data[0] = 0; if (p?.topple) topple(ctx, f); return; }
  const e = statusColumns(ctx.enemies);
  // monolith: enemy-only obstacle
  const m = queryCircle(ctx, f.x, f.z, 2.2, Q2);
  for (let j = 0; j < m; j++) {
    const i = Q2[j];
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz), rr = 1 + e.radius[i];
    if (d < rr && d > 1e-4) { e.x[i] = f.x + dx / d * rr; e.z[i] = f.z + dz / d * rr; }
  }
  // player inside: heal + ward
  const pl = ctx.player;
  const inside = Math.hypot(pl.x - f.x, pl.z - f.z) <= f.radius;
  f.data[0] = inside ? 1 : 0;
  if (inside) {
    pl.wardUntil = ctx.time + 0.1;
    f.n[2] += ctx.dt;
    if (f.n[2] >= 0.5) { f.n[2] -= 0.5; healPlayer(ctx, 1); }
  }
  // bolts (≤ 20 / s)
  const sec = Math.floor(ctx.time);
  if (sec !== f.n[3]) { f.n[3] = sec; f.n[4] = 0; }
  for (const o of ctx.fx.active) {
    if (f.n[4] >= 20) break;
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt' || Math.hypot(o.x - f.x, o.z - f.z) > f.radius) continue;
    ctx.fx.kill(o); f.n[4]++;
  }
  // light burn inside
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.5;
    Object.assign(S, fxSpec(f));
    S.noCrit = true; S.purge = true; S.originX = f.x; S.originZ = f.z;
    hitCircle(ctx, f.x, f.z, f.radius, S, null);
  }
  // beams
  f.n[1] -= ctx.dt;
  if (f.n[1] > 0) return;
  f.n[1] += 2;
  const k = 4 + (ctx.world.environment?.timeOfDay === 'noon' ? 1 : 0);
  const n = queryCircle(ctx, f.x, f.z, 12, Q);
  const list: number[] = [];
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) list.push(Q[j]);
  list.sort((a, b) => Math.hypot(e.x[a] - f.x, e.z[a] - f.z) - Math.hypot(e.x[b] - f.x, e.z[b] - f.z) || e.id[a] - e.id[b]);
  const top = gy(ctx, f.x, f.z) + 3.5;
  for (const i of list.slice(0, k)) {
    if (e.state[i] !== EnemyState.Alive) continue;
    ctx.events.push({ t: 'chain', kind: 'monolithBeam', points: [f.x, top, f.z, e.x[i], e.y[i] + 1, e.z[i]], elements: f.elements, power: 0.8 });
    Object.assign(S, fxSpec(f, p?.beam ?? 30));
    S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
  }
});

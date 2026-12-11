// crystalConductor 결정 전도체 (Ice 45 / Lightning 55, SPELL_DATABASE §3.2 #20) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: RAPID × DIRECTION (§0.6 index: "both parents rapid → stays rapid: crystal shots plant pylons, arcs run between
// them"). 0 mana, short cooldown (`cd`); both parents are rapid, so the card carries no rapid-loss warning.
// ALL NUMBERS ARE PLACEHOLDERS.
// Each shot is a crystal shard along the aim (26 m/s, 12 m): `dmg` + 1 Chill to the first enemy. Where it stops (hit or
// full range) it PLANTS A PYLON when no pylon of this spell is within 4 m and none was planted in the last `plantEvery`
// s, never within 2 m of the player. Pylons: r0.6, `pylonLife` s (crystal resonance +4 s), max `pylons` (mana storm
// +2; oldest removed). They are enemy-only obstacles (enemies are pushed out of r0.6; the player walks through).
// FENCE: every pair of pylons within 9 m is joined by an arc tether: `fence` per 0.25 s + 1 Chill per 0.5 s (cold snap
// +1) to enemies crossing it (w0.8; floating enemies too — fence height 3 m). Each pylon PULSES every 2 s: r3,
// `pulse` + Shock. Frozen enemies inside the network (within 9 m of a pylon) become CONDUCTOR NODES linked to their
// nearest pylon by a tether of the same damage. Puddles touched by a pulse are electrified (world reaction).
// F2: +1 pylon; expiring pylons SHATTER (r3, `shatter`, Freeze 0.8 s non-elite). F3: nodes also link to each other
// (max 6 nodes) — a spiderweb.
// fx 'crystalShard': projectile (height 1). fx 'conductorPylon': x,z radius 0.6, phase 1; data[0] = 1 when expiring
//   (shatter). Links are NOT fx: fx 'conductorWeb' (one per spell, follows nothing, life = longest pylon) carries
//   data[0] = link count, data[1 + 4k .. 4 + 4k] = x0,z0,x1,z1 of link k (≤ 5 links in data; render draws arcs).
//   Bursts 'pylonPulse' (r3), 'pylonShatter' (r3).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCapsule, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, Q2, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const SPEED = 26, RANGE = 12, LINK_R = 9;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const LINKS: number[] = [];
const PYL: FxRt[] = [];
const NODES: number[] = [];

export const crystalConductor: SpellBehaviour = {
  kind: 'crystalConductor',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const sp = SPEED * CAST.speed;
    const f = spawnSpellFx(ctx, slot, { kind: 'crystalShard', x: pl.x + t.dx * 0.7, y: 1, z: pl.z + t.dz * 0.7, dx: t.dx, dz: t.dz, vx: t.dx * sp, vz: t.dz * sp, radius: 0.3, life: RANGE / sp, dmg: p.dmg, phase: 1 });
    if (f) f.n[0] = 0;
  },
};

function lastPlant(ctx: SimCtx, spellId: string): number {
  let best = Infinity;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'conductorPylon' && o.spellId === spellId) best = Math.min(best, o.age);
  return best;
}

function plant(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const pl = ctx.player;
  if (walkAt(ctx.world, f.x, f.z) !== Walk.Open || Math.hypot(f.x - pl.x, f.z - pl.z) < 2) return;
  if (lastPlant(ctx, f.spellId) < (p?.plantEvery ?? 0.8)) return;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'conductorPylon' && o.spellId === f.spellId && Math.hypot(o.x - f.x, o.z - f.z) < 4) return;
  const max = (p?.pylons ?? 4) + (ctx.env?.weather === 'manaStorm' ? 2 : 0);
  capFx(ctx, 'conductorPylon', f.spellId, max);
  const life = ((p?.pylonLife ?? 8) + (ctx.env?.weather === 'crystalResonance' ? 4 : 0)) * CAST.dur;
  const y = spawnChildFx(ctx, f, { kind: 'conductorPylon', x: f.x, y: 0, z: f.z, radius: 0.6, life, dmg: p?.fence ?? 20, phase: 1 });
  if (!y) return;
  y.tickT = 0.25; y.n[0] = 2; y.n[1] = 0;
  // the per-spell web fx carries the link list for the renderer
  let web: FxRt | null = null;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'conductorWeb' && o.spellId === f.spellId) web = o;
  if (!web) web = spawnChildFx(ctx, f, { kind: 'conductorWeb', x: f.x, y: 1.5, z: f.z, radius: 0, life, dmg: 0, phase: 1 });
  else web.life = Math.max(web.life, web.age + life);
}

registerSpellFx('crystalShard', (ctx, f) => {
  if (f.phase === 2) return;
  f.n[Y_OFF] = 1;
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i]) continue;
    Object.assign(S, fxSpec(f));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3;
    hitEnemy(ctx, i, S);
    f.phase = 2; plant(ctx, f); ctx.fx.kill(f); return;
  }
  if (walkAt(ctx.world, f.x, f.z) === Walk.Blocked) { f.phase = 2; f.x -= f.vx * ctx.dt; f.z -= f.vz * ctx.dt; plant(ctx, f); ctx.fx.kill(f); return; }
  if (f.age + ctx.dt >= f.life) { f.phase = 2; plant(ctx, f); ctx.fx.kill(f); }
});

registerSpellFx('conductorPylon', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.15, 0.3);
  f.n[Y_OFF] = 0;
  const e = ctx.enemies;
  // enemy-only obstacle
  const n = queryCircle(ctx, f.x, f.z, f.radius + 1, Q2);
  for (let j = 0; j < n; j++) {
    const i = Q2[j];
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz), rr = f.radius + e.radius[i];
    if (d < rr && d > 1e-4) { e.x[i] = f.x + dx / d * rr; e.z[i] = f.z + dz / d * rr; }
  }
  // F2 shatter on expiry
  if (f.age + ctx.dt >= f.life) {
    if (p?.shatter && f.data[0] === 0) {
      f.data[0] = 1;
      ctx.events.push({ t: 'burst', kind: 'pylonShatter', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 3, elements: f.elements, power: 1 });
      Object.assign(S, fxSpec(f, p.shatter));
      S.originX = f.x; S.originZ = f.z; S.knock = 2;
      const m = queryCircle(ctx, f.x, f.z, 3, Q2);
      hitCircle(ctx, f.x, f.z, 3, S, null);
      for (let j = 0; j < m; j++) { const i = Q2[j]; if (e.state[i] === EnemyState.Alive && !e.elite[i] && !(e.flags[i] & EF.Boss)) applyStatus(ctx, i, 'freeze', 1, 0.8, f.depth); }
    }
    return;
  }
  // pulse every 2 s
  f.n[0] -= ctx.dt;
  if (f.n[0] <= 0) {
    f.n[0] += 2;
    ctx.events.push({ t: 'burst', kind: 'pylonPulse', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 3, elements: f.elements, power: 0.7 });
    Object.assign(S, fxSpec(f, p?.pulse ?? 35));
    S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.originX = f.x; S.originZ = f.z;
    hitCircle(ctx, f.x, f.z, 3, S, null);
    worldReaction(ctx, f.x, f.z, 3, 'lightning', f.depth);
  }
});

function tether(ctx: SimCtx, web: FxRt, x0: number, z0: number, x1: number, z1: number, chill: boolean): void {
  if (LINKS.length < 20) LINKS.push(x0, z0, x1, z1);
  Object.assign(S, fxSpec(web, web.params?.fence ?? 20));
  S.noCrit = true; S.chain = true; S.originX = x0; S.originZ = z0;
  if (chill) { S.status = 'chill'; S.statusPower = 1 + (ctx.env?.weather === 'coldSnap' ? 1 : 0); S.statusDur = 3; }
  hitCapsule(ctx, x0, z0, x1, z1, 0.4, S, null);
}

registerSpellFx('conductorWeb', (ctx, web) => {
  web.power = 1;
  web.n[Y_OFF] = 1.5;
  PYL.length = 0;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'conductorPylon' && o.spellId === web.spellId && o.data[0] === 0) PYL.push(o);
  if (!PYL.length) { web.data[0] = 0; if (web.age > 0.5) ctx.fx.kill(web); return; }
  web.x = PYL[0].x; web.z = PYL[0].z;
  web.tickT -= ctx.dt;
  const hit = web.tickT <= 0;
  if (hit) { web.tickT += 0.25; web.n[0] = (web.n[0] + 1) % 2; }
  const chill = hit && web.n[0] === 0;
  LINKS.length = 0;
  for (let a = 0; a < PYL.length; a++) for (let b = a + 1; b < PYL.length; b++) {
    const A = PYL[a], B = PYL[b];
    if (Math.hypot(A.x - B.x, A.z - B.z) > LINK_R) continue;
    if (hit) tether(ctx, web, A.x, A.z, B.x, B.z, chill);
    else if (LINKS.length < 20) LINKS.push(A.x, A.z, B.x, B.z);
  }
  // conductor nodes: frozen enemies in the network
  const e = ctx.enemies;
  NODES.length = 0;
  const n = queryCircle(ctx, PYL[0].x, PYL[0].z, 30, Q);
  for (let j = 0; j < n && NODES.length < 6; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || e.frozenT[i] <= 0) continue;
    let best: FxRt | null = null, bd = LINK_R;
    for (const y of PYL) { const d = Math.hypot(y.x - e.x[i], y.z - e.z[i]); if (d < bd) { bd = d; best = y; } }
    if (!best) continue;
    NODES.push(i);
    if (hit) tether(ctx, web, best.x, best.z, e.x[i], e.z[i], chill);
    else if (LINKS.length < 20) LINKS.push(best.x, best.z, e.x[i], e.z[i]);
  }
  if (web.params?.web) {
    for (let a = 0; a < NODES.length; a++) for (let b = a + 1; b < NODES.length; b++) {
      const A = NODES[a], B = NODES[b];
      if (Math.hypot(e.x[A] - e.x[B], e.z[A] - e.z[B]) > LINK_R) continue;
      if (hit) tether(ctx, web, e.x[A], e.z[A], e.x[B], e.z[B], chill);
      else if (LINKS.length < 20) LINKS.push(e.x[A], e.z[A], e.x[B], e.z[B]);
    }
  }
  const k = Math.min(5, LINKS.length / 4);
  web.data[0] = k;
  for (let j = 0; j < k * 4; j++) web.data[1 + j] = LINKS[j];
});

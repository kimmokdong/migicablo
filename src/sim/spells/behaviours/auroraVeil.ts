// auroraVeil 오로라 장막 (Ice 40 / Light 60, SPELL_DATABASE §3.2 #22) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × DIRECTION (§0.6 index: "barrier arc in front", R: the ice parent is rapid). One press raises the
// curtain for `life` s; the cooldown starts when it falls (anchor 'auroraVeil'). Mana MID: a defensive uptime tool.
// ALL NUMBERS ARE PLACEHOLDERS.
// A curtain ARC (`arc`° wide at r6 around the player) faces the aim and turns toward it at 90°/s. Enemy bolts touching
// it are REFLECTED: the bolt is destroyed and an ice-light shard flies back along its path (24 m/s, 14 m): `refl` +
// Chill to the first enemy (F2: pierces 2). Enemies crossing the curtain take `dmg` + 2 Chill (cold snap +1) + Purge,
// once per 0.5 s each. Every 2 s a RIPPLE sweeps the arc's sector out to 10 m: `ripple` (blue / star night +20 %).
// F2: arc 180°. F3: while the player is below 40 % HP the curtain becomes a full ring; ripples Freeze non-elites
// carrying ≥ 3 Chill. Not translated: the ultimate-active trigger of the F3 ring; reflective crystals extending the arc.
// fx 'auroraVeil' (anchor): centred on the player, dx,dz = facing, radius 6, length = half angle (rad; π = full ring).
// fx 'auroraShard': projectile (height 1.2). Bursts 'auroraReflect' (at the bolt), 'auroraRipple' (sector: dx,dz,
// radius 10, power = half angle / π).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCircle, queryRing } from '../../spatial';
import { fxCanHit } from '../../fx';
import { CAST, fxSpec, hitRing, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const R = 6, BAND = 0.7, TURN = Math.PI / 2, SHARD_SPEED = 24, SHARD_RANGE = 14;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

export const auroraVeil: SpellBehaviour = {
  kind: 'auroraVeil',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'auroraVeil', x: pl.x, y: 0, z: pl.z, dx: t.dx, dz: t.dz, radius: R, length: (p.arc ?? 120) * Math.PI / 360, life: (p.life ?? 6) * CAST.dur, dmg: p.dmg, hitEvery: 0.5, phase: 1 });
    // 장막을 적 바깥으로 밀어내지 않고 피격 띠의 폭만 확장한다.
    if (f) { f.tickT = 2; f.n[0] = f.length; f.n[2] = BAND * CAST.area; }
  },
};

function inArc(f: FxRt, x: number, z: number): boolean {
  if (f.length >= Math.PI - 1e-3) return true;
  const dx = x - f.x, dz = z - f.z, l = Math.hypot(dx, dz);
  if (l < 1e-4) return false;
  return (dx * f.dx + dz * f.dz) / l >= Math.cos(f.length);
}

registerSpellFx('auroraVeil', (ctx, f) => {
  const p = f.params;
  const pl = ctx.player;
  f.power = envelope(f.age, f.life, 0.3, 0.4);
  f.x = pl.x; f.z = pl.z;
  // turn toward the aim at 90°/s
  const cur = Math.atan2(f.dx, f.dz), want = Math.atan2(pl.aimX, pl.aimZ);
  let d = want - cur;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  const st = Math.max(-TURN * ctx.dt, Math.min(TURN * ctx.dt, d));
  f.dx = Math.sin(cur + st); f.dz = Math.cos(cur + st);
  // F3: full ring at low HP
  f.length = p?.ring && pl.hp < pl.maxHp * 0.4 ? Math.PI : f.n[0];
  // reflect enemy bolts touching the curtain
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;
    const dist = Math.hypot(o.x - f.x, o.z - f.z);
    if (Math.abs(dist - f.radius) > f.n[2] + o.radius || !inArc(f, o.x, o.z)) continue;
    const vl = Math.hypot(o.vx, o.vz);
    const rx = vl > 1e-4 ? -o.vx / vl : (o.x - f.x) / Math.max(1e-4, dist), rz = vl > 1e-4 ? -o.vz / vl : (o.z - f.z) / Math.max(1e-4, dist);
    ctx.events.push({ t: 'burst', kind: 'auroraReflect', x: o.x, y: o.y, z: o.z, radius: 0.8, elements: f.elements, power: 1 });
    const s = spawnChildFx(ctx, f, { kind: 'auroraShard', x: o.x, y: 1.2, z: o.z, dx: rx, dz: rz, vx: rx * SHARD_SPEED, vz: rz * SHARD_SPEED, radius: 0.35, life: SHARD_RANGE / SHARD_SPEED, dmg: p?.refl ?? 40, pierce: p?.pierce ?? 1, hitEvery: 0, phase: 1 });
    if (s) s.hitN = 0;
    ctx.fx.kill(o);
  }
  // crossing enemies
  const e = statusColumns(ctx.enemies);
  const n = queryRing(ctx, f.x, f.z, f.radius - f.n[2], f.radius + f.n[2], Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || !inArc(f, e.x[i], e.z[i]) || !fxCanHit(f, e.id[i], ctx.time)) continue;
    Object.assign(S, fxSpec(f));
    S.purge = true; S.status = 'chill'; S.statusPower = 2 + (ctx.env?.weather === 'coldSnap' ? 1 : 0); S.statusDur = 3;
    S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
  }
  // ripple every 2 s
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 2;
  const tod = ctx.world.environment?.timeOfDay;
  const amt = (p?.ripple ?? 30) * (tod === 'blueNight' || tod === 'starNight' ? 1.2 : 1);
  ctx.events.push({ t: 'burst', kind: 'auroraRipple', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: 10, elements: f.elements, power: f.length / Math.PI, dx: f.dx, dz: f.dz });
  Object.assign(S, fxSpec(f, amt));
  S.noCrit = true; S.originX = f.x; S.originZ = f.z;
  const cosHalf = f.length >= Math.PI - 1e-3 ? -2 : Math.cos(f.length);
  if (p?.freeze) {
    const m = queryCircle(ctx, f.x, f.z, 10, Q);
    for (let j = 0; j < m; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || e.elite[i] > 0 || (e.flags[i] & EF.Boss) || e.chillAmt[i] < 3 || !inArc(f, e.x[i], e.z[i])) continue;
      applyStatus(ctx, i, 'freeze', 1, 1, f.depth);
    }
  }
  hitRing(ctx, f.x, f.z, 0, 10, f.dx, f.dz, cosHalf, S, null);
});

registerSpellFx('auroraShard', (ctx, f) => {
  f.n[Y_OFF] = 1.2;
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i] || !fxCanHit(f, e.id[i], ctx.time)) continue;
    Object.assign(S, fxSpec(f));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3;
    hitEnemy(ctx, i, S);
    if (--f.pierce <= 0) { ctx.fx.kill(f); return; }
  }
});

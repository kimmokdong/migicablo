// rainbowLens 무지개 렌즈 (Water 40 / Light 60, SPELL_DATABASE §3.3 #31) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: CHANNEL × DIRECTION (§0.6 index: "ray fan while held"). Mana per second (MID), no cooldown, MANA.channelMin to
// start — as the base channels.
// ALL NUMBERS ARE PLACEHOLDERS.
// While held, a water LENS floats 1.5 m in front of the player and emits a fan of `rays` coloured rays (rain +2) over
// 70°, `reach` m long (fog −30 %), centred on the aim; the fan WIPES ±25° over each 1 s sweep. A ray touching an enemy
// deals `dmg` (noon +20 %) at most every 0.33 s per ray (≈ 3 ticks per ray per sweep); even rays Wet, odd rays Purge.
// An enemy touched by ≥ 4 different rays within one sweep is DAZZLED (−50 % attack speed, 2 s; status dazzleT).
// F2: 9 rays; the lens hops toward the densest pack (it sits between the player and the pack, ≤ 3 m out). F3: a ray
// crossing a puddle emits a SECONDARY ray (8 m, perpendicular, at most 4).
// fx 'rainbowLens': x,z = lens (y offset 1.2), dx,dz = fan centre direction (after the wipe), length = reach,
//   radius = half spread (rad), phase 1 / 2; data[0] = ray count, data[1] = wipe offset (rad), data[2] = secondary ray
//   count, data[3 + 4k .. 6 + 4k] = secondary ray k x0,z0,x1,z1 (≤ 4). Burst 'dazzle' (r0.8 at a dazzled enemy).
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { lensRayPosition } from '../../../data/spellTraits';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { densestPoint, queryCapsule } from '../../spatial';
import { CAST, CHANNEL_OUT, fxSpec, spawnSpellFx, envelope, channelReleased, steered, rot, V, Q, type SpellBehaviour, registerSpellFx } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const SPREAD = 70 * Math.PI / 180, WIPE = 25 * Math.PI / 180;
type Masks = { sweep: number; m: Map<number, number>; last: Map<number, number> };
const WATER: ('water')[] = ['water'];

export const rainbowLens: SpellBehaviour = {
  kind: 'rainbowLens',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const reach = (p.reach ?? 16) * (ctx.env?.weather === 'fog' ? 0.7 : 1) * CAST.area;
    const f = spawnSpellFx(ctx, slot, { kind: 'rainbowLens', x: pl.x + t.dx * 1.5, y: 1.2, z: pl.z + t.dz * 1.5, dx: t.dx, dz: t.dz, radius: SPREAD / 2, length: reach, life: Infinity, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.data[19] = (p.rays ?? 7) + (ctx.env?.weather === 'rain' ? 2 : 0);
    f.data[0] = f.data[19] + CAST.extra;
    f.volley = CAST.volley;
    f.n[0] = t.dx; f.n[1] = t.dz; f.tickT = 0;
    steered(ctx, f);
    CHANNEL_OUT.push(f);
  },
  steer(ctx, _slot, f, t) { steered(ctx, f); f.n[0] = t.dx; f.n[1] = t.dz; },
};

registerSpellFx('rainbowLens', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.2, 0.15);
  if (channelReleased(ctx, f)) return;
  const pl = ctx.player;
  // lens position (F2: hops toward the densest pack)
  let ox = f.n[0], oz = f.n[1], off = 1.5;
  if (p?.hop && densestPoint(ctx, pl.x, pl.z, 12, 3, DP) > 0) {
    const dx = DP.x - pl.x, dz = DP.z - pl.z, l = Math.hypot(dx, dz);
    if (l > 1) { ox = dx / l; oz = dz / l; off = Math.min(3, l / 2); }
  }
  f.x = pl.x + ox * off; f.z = pl.z + oz * off;
  // wipe
  const wipe = Math.sin(f.age * Math.PI * 2) * WIPE;
  f.data[1] = wipe;
  rot(f.n[0], f.n[1], wipe, V); f.dx = V.x; f.dz = V.z;
  const sweep = Math.floor(f.age);
  const mk = (f.memo ??= { sweep, m: new Map(), last: new Map() }) as Masks;
  if (mk.sweep !== sweep) { mk.sweep = sweep; mk.m.clear(); for (const [k, v] of mk.last) if (ctx.time - v > 1) mk.last.delete(k); }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.1;
  const e = statusColumns(ctx.enemies);
  const rays = f.data[0], base = f.data[19];
  f.volley?.clear();
  const amt = f.dmg * (ctx.world.environment?.timeOfDay === 'noon' ? 1.2 : 1);
  let sec = 0;
  for (let r = 0; r < rays; r++) {
    const a = (lensRayPosition(r, base) - 0.5) * SPREAD;
    rot(f.dx, f.dz, a, V);
    const x1 = f.x + V.x * f.length, z1 = f.z + V.z * f.length;
    const n = queryCapsule(ctx, f.x, f.z, x1, z1, 0.35, Q);
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const bits = (mk.m.get(e.id[i]) ?? 0) | (1 << r);
      mk.m.set(e.id[i], bits);
      const key = e.id[i] * 32 + r;
      if (ctx.time - (mk.last.get(key) ?? -9) < 0.33) continue;
      mk.last.set(key, ctx.time);
      Object.assign(S, fxSpec(f, amt));
      if (r >= base) { S.amount *= 0.65; S.bonusShot = true; }
      S.noCrit = true; S.originX = f.x; S.originZ = f.z;
      if (r % 2 === 0) { S.status = 'wet'; S.statusPower = 1; S.statusDur = 2; } else S.purge = true;
      hitEnemy(ctx, i, S);
      let c = 0, b = bits; while (b) { c += b & 1; b >>= 1; }
      if (c >= 4 && e.dazzleT[i] <= 0 && e.state[i] === EnemyState.Alive) {
        e.dazzleT[i] = 2;
        ctx.events.push({ t: 'burst', kind: 'dazzle', x: e.x[i], y: e.y[i] + 1.2, z: e.z[i], radius: 0.8, elements: f.elements, power: 0.6 });
      }
    }
    // F3 secondary rays from puddles
    if (r < base && p?.refract && sec < 4) for (const o of ctx.env.objs) {
      if (sec >= 4 || !o.alive || o.kind !== 'puddle') continue;
      const t = (o.x - f.x) * V.x + (o.z - f.z) * V.z;
      if (t < 0 || t > f.length) continue;
      const px = f.x + V.x * t, pz = f.z + V.z * t;
      if (Math.hypot(o.x - px, o.z - pz) > o.r) continue;
      const sx = -V.z * (r % 2 ? 1 : -1), sz = V.x * (r % 2 ? 1 : -1);
      const ex = px + sx * 8, ez = pz + sz * 8;
      f.data[3 + 4 * sec] = px; f.data[4 + 4 * sec] = pz; f.data[5 + 4 * sec] = ex; f.data[6 + 4 * sec] = ez; sec++;
      const m = queryCapsule(ctx, px, pz, ex, ez, 0.35, Q);
      Object.assign(S, fxSpec(f, amt));
      S.noCrit = true; S.elements = WATER; S.split = undefined; S.status = 'wet'; S.statusPower = 1; S.statusDur = 2;
      for (let j = 0; j < m; j++) { const key = e.id[Q[j]] * 32 + 31; if (e.state[Q[j]] === EnemyState.Alive && ctx.time - (mk.last.get(key) ?? -9) >= 0.33) { mk.last.set(key, ctx.time); hitEnemy(ctx, Q[j], S); } }
    }
  }
  f.data[2] = sec;
});


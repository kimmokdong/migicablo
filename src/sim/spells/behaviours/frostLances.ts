// [W3] frostLances 서리 창 — SPELL_DATABASE §1.3. Fan of piercing lances (capsule r0.25, 24 m/s, 16 m, chest height),
// +1 Chill per hit. Lv2 5 lances / 40° / pierce 4 · Lv3 Splinter: a lance hitting a Frozen enemy or spending its pierce
// bursts into 3 shards (30° cone, 5 m, shardDmg, +1 Chill, pierce 1) · Lv4 unlimited pierce + Frost Line [G] on the
// path (w 0.8, 2 s, +1 Chill / 0.5 s) · Lv5 every 3rd cast a central Glacier Spear (w 1.6, ∞ pierce, 20 m, 45 abs,
// Freezes non-elites 1.5 s, elites +3 Chill) that shatters at max range into 8 shards (360°, 6 m, 8 dmg).
// fx 'frostLance' (beh 'frostLance'): radius = capsule r; length = visual length 1.4; n[0] remaining travel, n[1] speed,
//   n[2] splinter count, n[3] splintered flag, n[4..5] start point, n[6] spear flag (glacierSpear kind).
// fx 'iceShard' (beh 'frostShard'): small piercing shard. fx 'frostLine' (beh 'frostLine'): capsule from (x,z) along
//   (dx,dz) for `length`, radius = half width. fx 'glacierSpear' (beh 'frostLance').
import type { SimCtx } from '../../ctx';
import { fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { applyStatus } from '../../statuses';
import { queryCapsule } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, splitPower, fxSpec, rot, spawnSpellFx, spawnChildFx, envelope, V, Q, type SpellBehaviour, registerSpellFx } from '../common';

const LANCE_LEN = 1.4;
const ST_SPEAR = 0;            // slot.state[0] = casts counted for the Glacier Spear

export const frostLances: SpellBehaviour = {
  kind: 'frostLances',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 3) + CAST.extra;
    const fan = n > 1 ? p.fan : 0;
    const speed = p.speed * CAST.speed;
    const reach = p.reach;
    for (let k = 0; k < n; k++) {
      const a = n === 1 ? 0 : (k / (n - 1) - 0.5) * fan;
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, {
        splitPower: splitPower(ctx, k, n, 0.25, true),
        kind: 'frostLance', beh: 'frostLance', x: pl.x + V.x * 0.6, y: 1.2, z: pl.z + V.z * 0.6, dx: V.x, dz: V.z,
        radius: p.width * CAST.area, length: LANCE_LEN, life: reach / speed + 0.1, dmg: p.dmg,
        pierce: (p.pierce ?? 0) + CAST.pierce,
      });
      if (!f) continue;
      f.n[0] = reach; f.n[1] = speed; f.n[2] = p.splinter ?? 0; f.n[4] = f.x; f.n[5] = f.z;
    }
    if (p.glacierEvery) {
      slot.state[ST_SPEAR] += 1;
      if (slot.state[ST_SPEAR] >= p.glacierEvery) {
        slot.state[ST_SPEAR] = 0;
        const f = spawnSpellFx(ctx, slot, {
          kind: 'glacierSpear', beh: 'frostLance', x: pl.x + t.dx * 0.6, y: 1.3, z: pl.z + t.dz * 0.6, dx: t.dx, dz: t.dz,
          radius: 0.8 * CAST.area, length: 3, life: 20 / speed + 0.1, dmg: p.glacierDmg, pierce: 9999,
        });
        if (f) { f.n[0] = 20; f.n[1] = speed; f.n[2] = 0; f.n[4] = f.x; f.n[5] = f.z; f.n[6] = 1; }
      }
    }
  },
};

/** Splinter (Lv3): 3 shards in a 30° cone, 5 m, pierce 1. */
function splinter(ctx: SimCtx, f: FxRt, n: number, cone: number, range: number, dmg: number): void {
  for (let k = 0; k < n; k++) {
    const a = cone >= 6.28 ? k * (Math.PI * 2 / n) : (n === 1 ? 0 : (k / (n - 1) - 0.5) * cone);
    rot(f.dx, f.dz, a, V);
    const c = spawnChildFx(ctx, f, {
      kind: 'iceShard', beh: 'frostShard', x: f.x, y: f.n[15], z: f.z, dx: V.x, dz: V.z, radius: 0.2 * CAST.area,
      length: 0.6, life: range / 20 + 0.05, dmg, pierce: 1,
    });
    if (!c) continue;
    c.n[0] = range; c.n[1] = 20;
    // never re-hit what the parent already hit
    c.hitN = f.hitN; c.hitIds.set(f.hitIds); c.hitTimes.set(f.hitTimes);
  }
}

function frostLine(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  if (!p?.frostLine || f.n[6]) return;
  const sx = f.n[4], sz = f.n[5];
  const len = Math.hypot(f.x - sx, f.z - sz);
  if (len < 0.5) return;
  spawnChildFx(ctx, f, {
    kind: 'frostLine', beh: 'frostLine', x: sx, y: 0.05, z: sz, dx: (f.x - sx) / len, dz: (f.z - sz) / len,
    radius: 0.4 * CAST.area, length: len, life: p.frostLine * CAST.dur, dmg: 0, hitEvery: 0.5,
  });
}

function end(ctx: SimCtx, f: FxRt): void {
  worldReaction(ctx, f.x, f.z, f.n[6] ? 2 : 0.8, 'ice', f.depth);
  if (f.n[6]) splinter(ctx, f, 8, 6.3, 6, f.params?.glacierShard ?? 8);
  frostLine(ctx, f);
  ctx.fx.kill(f);
}

registerSpellFx('frostLance', (ctx, f) => {
  const step = f.n[1] * ctx.dt;
  const x0 = f.x, z0 = f.z;
  const x1 = x0 + f.dx * step, z1 = z0 + f.dz * step;
  f.x = x1; f.z = z1; f.n[0] -= step;
  f.power = 1;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, x1, z1, f.radius, Q);
  if (n > 0) {
    const p = f.params;
    const spear = f.n[6] > 0;
    const s = fxSpec(f);
    s.groundOnly = false;                                   // chest height: hits floaters
    s.knock = spear ? 2 : 1; s.knockX = f.dx; s.knockZ = f.dz;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      const wasFrozen = e.frozenT[i] > 0;
      if (spear) {
        // Glacier Spear: instantly Freezes non-elites (1.5 s), elites/bosses +3 Chill
        const hard = e.elite[i] > 0 || (e.flags[i] & EF.Boss) !== 0;
        s.status = hard ? 'chill' : 'freeze'; s.statusPower = hard ? 3 : 1; s.statusDur = hard ? 3 : 1.5;
      } else { s.status = 'chill'; s.statusPower = p?.chill ?? 1; s.statusDur = 3; }
      hitEnemy(ctx, i, s);
      if (spear) continue;
      if (wasFrozen && f.n[2] > 0 && f.n[3] === 0) { f.n[3] = 1; splinter(ctx, f, f.n[2], 0.5236, 5, p?.shardDmg ?? 5); }
      if (f.pierce <= 0) {
        f.x = e.x[i]; f.z = e.z[i];
        if (f.n[2] > 0 && f.n[3] === 0) { f.n[3] = 1; splinter(ctx, f, f.n[2], 0.5236, 5, p?.shardDmg ?? 5); }
        end(ctx, f);
        return;
      }
      f.pierce--;
    }
  }
  if (f.n[0] <= 0) end(ctx, f);
});

registerSpellFx('frostShard', (ctx, f) => {
  const step = f.n[1] * ctx.dt;
  const x0 = f.x, z0 = f.z;
  f.x += f.dx * step; f.z += f.dz * step; f.n[0] -= step;
  f.power = 1;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n > 0) {
    const s = fxSpec(f);
    s.groundOnly = false; s.noCrit = true; s.status = 'chill'; s.statusPower = 1; s.statusDur = 3;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      hitEnemy(ctx, i, s);
      if (f.pierce <= 0) { ctx.fx.kill(f); return; }
      f.pierce--;
    }
  }
  if (f.n[0] <= 0) ctx.fx.kill(f);
});

/** Frost Line [G]: +1 Chill per 0.5 s to grounded enemies on the line (no damage). */
registerSpellFx('frostLine', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    const floating = hovers(e, i) || e.airT[i] > 0;
    const grounded = e.frozenT[i] > 0 || (e.grounded ? e.grounded[i] > 0 : false);
    if (floating && !grounded) continue;
    applyStatus(ctx, i, 'chill', 1, 3, f.depth);
  }
});

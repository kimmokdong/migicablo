// glacierLances 빙하 창 — frostLances evolution (tier 1), CASTING MODEL v2 milestone M2 (2026-12-11).
// Same cell as frostLances: rapid × direction, 0 mana (a rapid cast that hits restores mana like its base). Thicker,
// heavier lances fired rapidly along the aim (fan for count > 1); each hit chills (`chill` stacks). An enemy that is
// FROZEN after a lance hit becomes a brittle ICE STATUE; a statue SHATTERS when it dies or when its freeze ends
// (thaw or broken): burst + `shards` ice shards flying outward that hit the neighbours. ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: 1 heavy lance (pierce 2), statues shatter into 4 shards.
// Lv2: 2 lances, pierce 3; 6 shards, longer flight.
// Lv3: shards chill (`shardChill`) and a shard that leaves an enemy frozen turns it into a statue too — one more
//      shatter generation (shards of a second-generation statue never make statues).
// Elites can become statues; bosses never freeze (status rules), so never become statues. At most MAX_STATUES alive.
// fx 'frostLance' (beh 'glacierLance') — the frost-lance visual (FX_CONTRACT §2.3): radius = capsule r (thicker),
//   length = visual length 2.0; n[0] remaining travel, n[1] speed.
// fx 'glacierStatue' (beh 'glacierStatue') — NEW: x,z follow the statue enemy, y = ground; radius = enemy radius + 0.3;
//   data[0] = generation (0 = from a lance, 1 = from a shard); targetId = the enemy id. Invisible to damage.
// fx 'iceShard' (beh 'glacierShard') — the existing shard kind: small piercing shard, radius 0.22, length 0.6;
//   n[0] remaining travel, n[1] speed, n[2] generation of the statue that threw it.
// Burst 'glacierShatter' (x,y,z = statue chest, radius = shard range, power 1) — NEW.
import type { SimCtx } from '../../ctx';
import { fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { queryCapsule } from '../../spatial';
import { statusColumns } from '../../statuses';
import { worldReaction } from '../../environment';
import { CAST, splitPower, fxSpec, rot, spawnSpellFx, spawnChildFx, V, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const LANCE_LEN = 2.0;
const SHARD_SPEED = 20;
const MAX_STATUES = 24;

export const glacierLances: SpellBehaviour = {
  kind: 'glacierLances',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + CAST.extra;
    const fan = n > 1 ? (p.fan ?? 0.14) : 0;
    const speed = (p.speed ?? 24) * CAST.speed;
    const reach = p.reach ?? 18;
    for (let k = 0; k < n; k++) {
      const a = n === 1 ? 0 : (k / (n - 1) - 0.5) * fan;
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, {
        splitPower: splitPower(ctx, k, n, 0.4, true),
        kind: 'frostLance', beh: 'glacierLance', x: pl.x + V.x * 0.6, y: 1.2, z: pl.z + V.z * 0.6, dx: V.x, dz: V.z,
        radius: (p.width ?? 0.45) * CAST.area, length: LANCE_LEN, life: reach / speed + 0.1, dmg: p.dmg,
        pierce: (p.pierce ?? 0) + CAST.pierce,
      });
      if (!f) continue;
      f.n[0] = reach; f.n[1] = speed;
    }
  },
};

function statueCount(ctx: SimCtx): number {
  const a = ctx.fx.active;
  let n = 0;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].beh === 'glacierStatue') n++;
  return n;
}

/** Enemy i (alive) is frozen after a hit of this spell: make it a statue (once). */
function makeStatue(ctx: SimCtx, parent: FxRt, i: number, gen: number): void {
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive || e.frozenT[i] <= 0 || e.statueT[i] > 0) return;
  if (statueCount(ctx) >= MAX_STATUES) return;
  const s = spawnChildFx(ctx, parent, {
    kind: 'glacierStatue', beh: 'glacierStatue', x: e.x[i], y: 0, z: e.z[i], radius: e.radius[i] + 0.3, life: 30, dmg: 0, phase: 1,
  });
  if (!s) return;
  e.statueT[i] = 1;
  s.targetId = e.id[i]; s.targetIdx = i; s.data[0] = gen;
  s.n[0] = e.y[i];
}

/** Statue breaks at its last position: burst + shards outward. */
function shatter(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const gen = f.data[0];
  const x = f.x, z = f.z, y = f.n[0] + 1;
  const range = p?.shardRange ?? 5;
  ctx.events.push({ t: 'burst', kind: 'glacierShatter', x, y, z, radius: range, elements: f.elements, power: 1 });
  worldReaction(ctx, x, z, 1.5, 'ice', f.depth);
  const n = (p?.shards ?? 4) + CAST.extra;
  const off = f.seed * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = off + k * (Math.PI * 2 / n);
    const c = spawnChildFx(ctx, f, {
      kind: 'iceShard', beh: 'glacierShard', x, y: Math.max(0.6, y - gy(ctx, x, z)), z, dx: Math.sin(a), dz: Math.cos(a),
      radius: 0.22 * CAST.area, length: 0.6, life: range / SHARD_SPEED + 0.05, dmg: p?.shardDmg ?? 8, pierce: 1,
    });
    if (!c) continue;
    c.n[0] = range; c.n[1] = SHARD_SPEED; c.n[2] = gen;
    // never hit the statue itself
    if (f.targetId >= 0) { c.hitIds[0] = f.targetId; c.hitTimes[0] = ctx.time; c.hitN = 1; }
  }
}

registerSpellFx('glacierStatue', (ctx, f) => {
  f.power = 1;
  const e = statusColumns(ctx.enemies);
  const i = resolveEnemy(ctx.enemies, f.targetId, f.targetIdx);
  if (i < 0 || e.state[i] !== EnemyState.Alive) { shatter(ctx, f); ctx.fx.kill(f); return; }   // died
  f.targetIdx = i;
  f.x = e.x[i]; f.z = e.z[i]; f.n[0] = e.y[i];
  if (e.frozenT[i] <= 0) { e.statueT[i] = 0; shatter(ctx, f); ctx.fx.kill(f); }                 // thawed / broken
});

registerSpellFx('glacierLance', (ctx, f) => {
  const step = f.n[1] * ctx.dt;
  const x0 = f.x, z0 = f.z;
  f.x += f.dx * step; f.z += f.dz * step; f.n[0] -= step;
  f.power = 1;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n > 0) {
    const p = f.params;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      const s = fxSpec(f);
      s.groundOnly = false; s.knock = 1.5; s.knockX = f.dx; s.knockZ = f.dz;
      s.status = 'chill'; s.statusPower = p?.chill ?? 2; s.statusDur = 3;
      hitEnemy(ctx, i, s);
      makeStatue(ctx, f, i, 0);
      if (f.pierce <= 0) { worldReaction(ctx, f.x, f.z, 0.8, 'ice', f.depth); ctx.fx.kill(f); return; }
      f.pierce--;
    }
  }
  if (f.n[0] <= 0) { worldReaction(ctx, f.x, f.z, 0.8, 'ice', f.depth); ctx.fx.kill(f); }
});

registerSpellFx('glacierShard', (ctx, f) => {
  const step = f.n[1] * ctx.dt;
  const x0 = f.x, z0 = f.z;
  f.x += f.dx * step; f.z += f.dz * step; f.n[0] -= step;
  f.power = 1;
  const e = ctx.enemies;
  const n = queryCapsule(ctx, x0, z0, f.x, f.z, f.radius, Q);
  if (n > 0) {
    const p = f.params;
    const chill = p?.shardChill ?? 0;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      const s = fxSpec(f);
      s.groundOnly = false; s.noCrit = true; s.noRefund = true;      // shards are not a new cast (mana gain stays 1 per cast)
      if (chill > 0) { s.status = 'chill'; s.statusPower = chill; s.statusDur = 3; }
      hitEnemy(ctx, i, s);
      // Lv3: a shard from a first-generation statue can make one more statue
      if (p?.chainShatter && f.n[2] === 0) makeStatue(ctx, f, i, 1);
      if (f.pierce <= 0) { ctx.fx.kill(f); return; }
      f.pierce--;
    }
  }
  if (f.n[0] <= 0) ctx.fx.kill(f);
});

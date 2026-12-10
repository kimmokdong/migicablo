// [W3] frostLances 서리 창 — fan of piercing lances (chill). Lv2 +2 lances, Lv3 pierce +2 & chill +, Lv4 frozen
// targets shatter (HitSpec.shatter), Lv5 lances split into a second fan at their last pierce.
// fx 'frostLance': straight projectile; radius = capsule radius; length = visual lance length (1.4 m);
// data[0] = 1 for split shards (smaller visual); n[0] = remaining travel distance, n[1] = speed, n[2] = split count.
import type { SimCtx } from '../../ctx';
import { fxCanHit, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { queryCapsule } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, rot, spawnSpellFx, spawnChildFx, V, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const LANCE_LEN = 1.4;

export const frostLances: SpellBehaviour = {
  kind: 'frostLances',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 3) + CAST.extra;
    const fan = (p.fan ?? 0.3) * (n > 1 ? 1 : 0);
    const speed = p.speed * CAST.speed;
    for (let k = 0; k < n; k++) {
      const a = n === 1 ? 0 : (k / (n - 1) - 0.5) * fan;
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, {
        kind: 'frostLance', x: pl.x + V.x * 0.6, y: 1.2, z: pl.z + V.z * 0.6, dx: V.x, dz: V.z,
        radius: p.radius * CAST.area, length: LANCE_LEN, life: p.reach / speed + 0.1, dmg: p.dmg,
        pierce: (p.pierce ?? 0) + CAST.pierce,
      });
      if (!f) continue;
      f.n[0] = p.reach; f.n[1] = speed; f.n[2] = p.split ?? 0;
    }
  },
};

function split(ctx: SimCtx, f: FxRt): void {
  const n = f.n[2];
  if (n <= 0) return;
  for (let k = 0; k < n; k++) {
    const a = (k / Math.max(1, n - 1) - 0.5) * 0.9;
    rot(f.dx, f.dz, a, V);
    const c = spawnChildFx(ctx, f, {
      kind: 'frostLance', x: f.x, y: f.y, z: f.z, dx: V.x, dz: V.z, radius: f.radius * 0.7, length: LANCE_LEN * 0.6,
      life: 6 / f.n[1] + 0.05, dmg: f.dmg * 0.5, pierce: 0,
    });
    if (!c) continue;
    c.n[0] = 6; c.n[1] = f.n[1]; c.n[2] = 0; c.data[0] = 1;
    // never re-hit what the parent already hit
    c.hitN = f.hitN; c.hitIds.set(f.hitIds); c.hitTimes.set(f.hitTimes);
  }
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
    const s = fxSpec(f);
    s.status = 'chill'; s.statusPower = p?.chill ?? 0.28; s.statusDur = 3;
    s.shatter = !!p?.shatter;
    s.knock = 1.5; s.knockX = f.dx; s.knockZ = f.dz;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive || !fxCanHit(f, e.id[i], ctx.time)) continue;
      hitEnemy(ctx, i, s);
      if (f.pierce <= 0) {
        f.x = e.x[i]; f.z = e.z[i];
        split(ctx, f);
        worldReaction(ctx, f.x, f.z, 0.8, 'ice', f.depth);
        ctx.fx.kill(f);
        return;
      }
      f.pierce--;
    }
  }
  if (f.n[0] <= 0) {
    worldReaction(ctx, f.x, f.z, 0.8, 'ice', f.depth);
    ctx.fx.kill(f);
  }
});

// [W3] umbralField 저주의 장 — curse zone at the densest cluster: damage ticks + curse (+damage taken) + tiny drain.
// Lv2 r+, Lv3 the zone follows the densest cluster slowly, Lv4 cursed enemies dying release a dark bolt to a neighbour
// (statuses.onKillSpread spawns fx 'darkBolt'), Lv5 two zones and stronger curse. Dark resonance: curse +0.1.
// fx 'umbralField': zone, radius; phase 1 active; n[0..1] chase target point.
// fx 'darkBolt': homing projectile (targetId), radius 0.35, hits once then dies.
import { COMBAT } from '../../../data/reactions';
import { EnemyState } from '../../api';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { densestPoint, nearestEnemy, randomEnemy } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

export const umbralField: SpellBehaviour = {
  kind: 'umbralField',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + Math.min(1, CAST.extra);
    for (let k = 0; k < n; k++) {
      let x = t.x, z = t.z;
      if (k > 0) {
        const j = randomEnemy(ctx, ctx.rng.combat, pl.x, pl.z, CAST.range);
        if (j >= 0) { x = ctx.enemies.x[j]; z = ctx.enemies.z[j]; } else continue;
      }
      const f = spawnSpellFx(ctx, slot, { kind: 'umbralField', x, y: 0, z, radius: p.radius * CAST.area, life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.n[0] = x; f.n[1] = z; f.n[2] = 0; f.tickT = 0.2;
      worldReaction(ctx, x, z, f.radius, 'dark', 0);
    }
  },
};

const DP = { x: 0, z: 0 };
registerSpellFx('umbralField', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.4, 0.5);
  if (p?.chase) {
    f.n[2] -= ctx.dt;
    if (f.n[2] <= 0) {
      f.n[2] = 0.5;
      if (densestPoint(ctx, f.x, f.z, 8, 3, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
    }
    const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
    if (l > 0.2) { const st = Math.min(l, p.chase * ctx.dt); f.x += dx / l * st; f.z += dz / l * st; }
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'curse'; s.statusPower = p?.curse ?? 0.2; s.statusDur = 1.5; s.lifesteal = COMBAT.darkLifesteal;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
});

registerSpellFx('darkBolt', (ctx, f) => {
  const e = ctx.enemies;
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0) {
    i = nearestEnemy(ctx, f.x, f.z, 6);
    if (i < 0) { ctx.fx.kill(f); return; }
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
  const sp = 14 * ctx.dt;
  if (l <= sp + e.radius[i] * 0.5) {
    if (e.state[i] === EnemyState.Alive) {
      const s = fxSpec(f);
      s.status = 'curse'; s.statusPower = f.params?.curse ?? 0.2; s.statusDur = 2;
      hitEnemy(ctx, i, s);
    }
    ctx.events.push({ t: 'burst', kind: 'darkBolt', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 0.8, elements: f.elements, power: 0.6 });
    ctx.fx.kill(f);
    return;
  }
  f.dx = dx / l; f.dz = dz / l;
  f.x += f.dx * sp; f.z += f.dz * sp;
  f.n[Y_OFF] = 1.1;
  f.power = 1;
});

// [W3] miasma 독안개 — lobbed vial → drifting poison cloud (registered as env 'poisonCloud' so fire → gasExplosion,
// wind → gasSpread). Lv2 cloud r+, Lv3 2 vials, Lv4 cloud chases nearest enemies (+ wind drift), Lv5 clouds merge &
// linger, contagion doubled (statuses.onKillSpread reads params.contagion). Poison resonance: clouds +50 % life.
// fx 'miasmaVial': lobbed (n[0..1] target, n[2..3] start, n[4] flight time); y follows an arc.
// fx 'miasmaCloud': zone, radius = cloud r; data[0] = merged count (0 = never merged); phase 1 = active.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { nearestEnemy, randomEnemy } from '../../spatial';
import { addDynamicEnv, resonanceAmt, windDrift } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const VIAL_T = 0.6;
const MAX_R = 6;

export const miasma: SpellBehaviour = {
  kind: 'miasma',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + CAST.extra;
    for (let k = 0; k < n; k++) {
      let tx = t.x, tz = t.z;
      if (k > 0) {
        const j = randomEnemy(ctx, ctx.rng.combat, pl.x, pl.z, CAST.range);
        if (j >= 0) { tx = ctx.enemies.x[j]; tz = ctx.enemies.z[j]; } else { tx += 3 * k; }
      }
      const f = spawnSpellFx(ctx, slot, { kind: 'miasmaVial', x: pl.x, y: 1.3, z: pl.z, radius: 0.25, life: VIAL_T + 0.2, dmg: p.dmg });
      if (!f) continue;
      f.n[0] = tx; f.n[1] = tz; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = VIAL_T;
      f.n[5] = p.radius * CAST.area;
      f.n[6] = p.life * CAST.dur * (1 + resonanceAmt(ctx, 'poison', 'cloudLife'));
      const d = Math.hypot(tx - pl.x, tz - pl.z);
      if (d > 1e-4) { f.dx = (tx - pl.x) / d; f.dz = (tz - pl.z) / d; }
    }
  },
};

function land(ctx: SimCtx, v: FxRt): void {
  const p = v.params!;
  ctx.events.push({ t: 'burst', kind: 'miasmaSplash', x: v.x, y: gy(ctx, v.x, v.z) + 0.2, z: v.z, radius: v.n[5], elements: v.elements, power: 0.6 });
  const c = spawnChildFx(ctx, v, { kind: 'miasmaCloud', x: v.x, y: 0, z: v.z, radius: v.n[5], life: v.n[6], dmg: v.dmg, hitEvery: p.tick ?? 0.5, phase: 1 });
  if (!c) return;
  addDynamicEnv(ctx, 'poisonCloud', c.x, c.z, c.radius, c.life, c);
}

registerSpellFx('miasmaVial', (ctx, f) => {
  const u = Math.min(1, f.age / f.n[4]);
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u;
  f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.n[Y_OFF] = 1.3 * (1 - u) + 3 * 4 * u * (1 - u);
  if (u >= 1) { land(ctx, f); ctx.fx.kill(f); }
});

function tryMerge(ctx: SimCtx, f: FxRt): void {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (o === f || !o.alive || o.kind !== 'miasmaCloud' || o.spellId !== f.spellId || o.id > f.id) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    if (d > (o.radius + f.radius) * 0.6) continue;
    // the older cloud (o) absorbs this one
    o.radius = Math.min(MAX_R, Math.max(o.radius, f.radius) + 0.5);
    o.life = Math.max(o.life, o.age + (f.life - f.age) + 1.5);
    o.data[0] += 1;
    ctx.events.push({ t: 'burst', kind: 'miasmaMerge', x: (o.x + f.x) / 2, y: gy(ctx, (o.x + f.x) / 2, (o.z + f.z) / 2) + 0.3, z: (o.z + f.z) / 2, radius: o.radius, elements: f.elements, power: 0.5 });
    ctx.fx.kill(f);
    return;
  }
}

registerSpellFx('miasmaCloud', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, 0.6);
  // drift: chase (Lv4+) toward nearest enemy + wind
  windDrift(ctx, V);
  let vx = V.x, vz = V.z;
  if (p?.chase) {
    const i = nearestEnemy(ctx, f.x, f.z, 8);
    if (i >= 0) {
      const dx = ctx.enemies.x[i] - f.x, dz = ctx.enemies.z[i] - f.z; const l = Math.hypot(dx, dz);
      if (l > 0.5) { vx += dx / l * p.chase; vz += dz / l * p.chase; }
    }
  }
  f.x += vx * ctx.dt; f.z += vz * ctx.dt;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'poison'; s.statusPower = p?.stacks ?? 1; s.statusDur = 4;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  if (p?.merge) tryMerge(ctx, f);
});

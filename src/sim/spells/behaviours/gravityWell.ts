// [W3] gravityWell 중력장 — thrown singularity pulls (pull) then implodes (heavy, stagger). Lv2 pull radius +, Lv3
// implosion leaves a 1 s crush field, Lv4 pulled enemies collide (implosion bonus per neighbour), Lv5 two wells that
// link and pull toward their midpoint. Gravity resonance: pull +30 %. Low-gravity weather: radius ×1.2.
// fx 'gravityWell': phase 0 thrown (y arc, 0.4 s), 1 pulling, 2 imploding (last 0.35 s, visual only).
// radius = pull radius; data[0] = implosion radius; data[1..2] = linked partner position (NaN-free; equals own pos when
// unlinked); data[3] = 1 when linked. fx 'crushField': zone; radius.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { applyPull } from '../../statuses';
import { queryCircle, randomEnemy } from '../../spatial';
import { resonanceAmt, weatherMul, worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const THROW_T = 0.4;
const IMPLODE_T = 0.35;

export const gravityWell: SpellBehaviour = {
  kind: 'gravityWell',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.count ?? 1) + Math.min(1, CAST.extra);
    const r = p.radius * CAST.area * weatherMul(ctx, 'gravitySize');
    let prev: FxRt | null = null;
    for (let k = 0; k < n; k++) {
      let x = t.x, z = t.z;
      if (k > 0) {
        const j = randomEnemy(ctx, ctx.rng.combat, pl.x, pl.z, CAST.range);
        if (j >= 0) { x = ctx.enemies.x[j]; z = ctx.enemies.z[j]; } else { x = t.x + t.dz * 5; z = t.z - t.dx * 5; }
      }
      const f = spawnSpellFx(ctx, slot, {
        kind: 'gravityWell', x: pl.x, y: 1.2, z: pl.z, radius: r, life: THROW_T + p.life * CAST.dur + IMPLODE_T, dmg: p.dmg, phase: 0,
      });
      if (!f) continue;
      f.n[0] = x; f.n[1] = z; f.n[2] = pl.x; f.n[3] = pl.z; f.n[5] = 0;
      f.data[0] = r * 0.55; f.data[1] = x; f.data[2] = z;
      if (prev && p.link) { f.targetId = prev.id; prev.targetId = f.id; f.data[3] = 1; prev.data[3] = 1; }
      prev = f;
    }
  },
};

function partner(ctx: SimCtx, f: FxRt): FxRt | null {
  if (f.targetId < 0) return null;
  const a = ctx.fx.active;
  const h = f.targetIdx;
  if (h >= 0 && h < a.length && a[h].id === f.targetId && a[h].alive) return a[h];
  for (let k = 0; k < a.length; k++) if (a[k].id === f.targetId && a[k].alive) { f.targetIdx = k; return a[k]; }
  f.targetId = -1;
  return null;
}

function implode(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const r = f.data[0];
  const n = queryCircle(ctx, f.x, f.z, r, Q);
  const bonus = p?.collide ? 1 + p.collide * Math.min(8, Math.max(0, n - 1)) : 1;
  ctx.events.push({ t: 'burst', kind: 'gravityImplode', x: f.x, y: gy(ctx, f.x, f.z) + 0.8, z: f.z, radius: r, elements: f.elements, power: Math.min(1, 0.5 + n / 16) });
  const s = fxSpec(f, f.dmg * bonus);
  s.heavy = true; s.status = 'stagger'; s.statusDur = 0.5;
  hitCircle(ctx, f.x, f.z, r, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'gravity', f.depth);
  if (p?.crush) spawnChildFx(ctx, f, { kind: 'crushField', x: f.x, y: 0, z: f.z, radius: r * 0.9, life: 1, dmg: f.dmg * 0.08, phase: 1 });
}

registerSpellFx('gravityWell', (ctx, f) => {
  if (f.phase === 0) {
    const u = Math.min(1, f.age / THROW_T);
    f.x = f.n[2] + (f.n[0] - f.n[2]) * u; f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
    f.n[Y_OFF] = 1.2 + 2.5 * 4 * u * (1 - u) * 0.5 + (1 - u) * 0;
    f.power = 0.4;
    if (u >= 1) { f.phase = 1; f.n[Y_OFF] = 1; }
    return;
  }
  if (f.phase === 1) {
    f.power = envelope(f.age - THROW_T, f.life - THROW_T - IMPLODE_T, 0.2, 0);
    const p = f.params;
    let px = f.x, pz = f.z;
    const o = partner(ctx, f);
    if (o && o.phase === 1) { px = (f.x + o.x) / 2; pz = (f.z + o.z) / 2; f.data[1] = o.x; f.data[2] = o.z; }
    else { f.data[1] = f.x; f.data[2] = f.z; f.data[3] = 0; }
    const str = (p?.pull ?? 9) * (1 + resonanceAmt(ctx, 'gravity', 'pull'));
    const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
    for (let j = 0; j < n; j++) applyPull(ctx, Q[j], px, pz, str, 0.1);
    f.tickT -= ctx.dt;
    if (f.tickT <= 0) {
      f.tickT += 0.5;
      const s = fxSpec(f, f.dmg * 0.08);
      s.noCrit = true;
      hitCircle(ctx, f.x, f.z, f.radius, s, null);
    }
    if (f.age >= f.life - IMPLODE_T) { f.phase = 2; implode(ctx, f); }
    return;
  }
  f.power = envelope(f.age, f.life, 0, IMPLODE_T);
});

registerSpellFx('crushField', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, 0.3);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.25;
  const s = fxSpec(f);
  s.noCrit = true; s.status = 'stagger'; s.statusDur = 0.3;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
});

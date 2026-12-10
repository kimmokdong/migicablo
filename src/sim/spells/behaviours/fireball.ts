// [W3] fireball 화염구 — arcing homing orbs → explosion (burn). Lv3 ember patch, Lv4 burn spreads on death (statuses
// onKillSpread reads params.spread), Lv5 orbs split into mini-explosions. Fire resonance: ember patches last 2×.
// fx 'fireball': n[0..1] target point, n[2..3] start point, n[4] flight time, n[5] arc height, n[6] duration mult.
// fx 'emberPatch': zone (burn tick every 0.5 s).
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import { registerFx, type FxRt } from '../../fx';
import { resolveEnemy } from '../../enemyStore';
import { randomEnemy } from '../../spatial';
import { worldReaction, resonanceAmt } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, type Target } from '../common';

const ARC_H = 2.5;
const START_Y = 1.3;

function launch(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, tx: number, tz: number, tIdx: number, k: number): void {
  const pl = ctx.player;
  const dist = Math.hypot(tx - pl.x, tz - pl.z);
  const speed = p.speed * CAST.speed;
  const T = Math.max(0.25, dist / speed);
  const f = spawnSpellFx(ctx, slot, {
    kind: 'fireball', x: pl.x, y: START_Y, z: pl.z, radius: p.radius * CAST.area, life: T + 0.5, dmg: p.dmg,
    dx: dist > 0 ? (tx - pl.x) / dist : 0, dz: dist > 0 ? (tz - pl.z) / dist : 1, phase: 0,
  });
  if (!f) return;
  f.n[0] = tx; f.n[1] = tz; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = T; f.n[5] = ARC_H * (k % 2 === 0 ? 1 : 0.8); f.n[6] = CAST.dur;
  if (tIdx >= 0) { f.targetIdx = tIdx; f.targetId = ctx.enemies.id[tIdx]; }
  f.data[0] = f.n[0]; f.data[1] = f.n[1]; f.data[2] = T;
}

export const fireball: SpellBehaviour = {
  kind: 'fireball',
  cast(ctx, slot, p, t: Target) {
    const n = (p.count ?? 1) + CAST.extra;
    const pl = ctx.player;
    for (let k = 0; k < n; k++) {
      if (k === 0) { launch(ctx, slot, p, t.x, t.z, t.idx, k); continue; }
      const j = randomEnemy(ctx, ctx.rng.combat, pl.x, pl.z, CAST.range);
      if (j >= 0) launch(ctx, slot, p, ctx.enemies.x[j], ctx.enemies.z[j], j, k);
      else launch(ctx, slot, p, t.x + (k - 0.5) * 1.5, t.z, -1, k);
    }
  },
};

function explode(ctx: SimCtx, f: FxRt): void {
  const p = f.params!;
  const x = f.x, z = f.z, r = f.radius;
  ctx.events.push({ t: 'burst', kind: 'fireballExplosion', x, y: 0.6, z, radius: r, elements: f.elements, power: f.level >= 5 ? 1 : 0.7 });
  const s = fxSpec(f);
  s.status = 'burn'; s.statusPower = p.burn ?? 3; s.statusDur = 3; s.originX = x; s.originZ = z; s.knock = 2;
  hitCircle(ctx, x, z, r, s, null);
  worldReaction(ctx, x, z, r, 'fire', f.depth);
  if (p.split) {
    const n = p.split; const mr = r * 0.5;
    for (let k = 0; k < n; k++) {
      const a = f.seed * 6.283 + k * (6.283 / n);
      const mx = x + Math.sin(a) * r * 0.9, mz = z + Math.cos(a) * r * 0.9;
      ctx.events.push({ t: 'burst', kind: 'fireballSplit', x: mx, y: 0.4, z: mz, radius: mr, elements: f.elements, power: 0.6 });
      const s2 = fxSpec(f, f.dmg * 0.4);
      s2.status = 'burn'; s2.statusPower = (p.burn ?? 3) * 0.5; s2.statusDur = 3;
      hitCircle(ctx, mx, mz, mr, s2, null);
    }
  }
  if (p.ember) {
    const life = p.ember * (1 + resonanceAmt(ctx, 'fire', 'emberLife')) * (f.n[6] || 1);
    spawnChildFx(ctx, f, { kind: 'emberPatch', x, z, radius: r * 0.8, life, dmg: f.dmg * 0.12, hitEvery: 0.5 });
  }
}

registerFx('fireball', (ctx, f) => {
  // home on the target while it lives
  if (f.targetId >= 0) {
    const i = resolveEnemy(ctx.enemies, f.targetId, f.targetIdx);
    if (i >= 0) { f.targetIdx = i; f.n[0] = ctx.enemies.x[i]; f.n[1] = ctx.enemies.z[i]; }
    else f.targetId = -1;
  }
  const T = f.n[4];
  const u = Math.min(1, f.age / T);
  const px = f.x, pz = f.z;
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u;
  f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.y = START_Y * (1 - u) + 0.4 * u + f.n[5] * 4 * u * (1 - u);
  const dx = f.x - px, dz = f.z - pz; const l = Math.hypot(dx, dz);
  if (l > 1e-4) { f.dx = dx / l; f.dz = dz / l; }
  f.data[0] = f.n[0]; f.data[1] = f.n[1]; f.data[2] = T;
  f.power = 1;
  if (u >= 1) { explode(ctx, f); ctx.fx.kill(f); }
});

registerFx('emberPatch', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.15, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.groundOnly = true; s.noCrit = true; s.status = 'burn'; s.statusPower = (f.params?.burn ?? 3) * 0.6; s.statusDur = 2;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
});

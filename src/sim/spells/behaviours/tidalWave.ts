// [W3] tidalWave 해일 — crescent wave sweeping outward from the cast point: pushes + wet. Lv2 wider arc, Lv3 puddles
// at the end, Lv4 second wave in the opposite direction, Lv5 full ring. Water resonance: 1 puddle from Lv1.
// fx 'tidalWave': origin fixed at (n[0], n[1]); radius = current crest (outer edge) distance; length = crest thickness;
// data[0] = arc (rad, 2π = ring), data[1] = reach; dx,dz = arc centre direction.
import type { SimCtx } from '../../ctx';
import { registerFx, type FxRt } from '../../fx';
import { worldReaction, resonanceAmt, spawnPuddle } from '../../environment';
import { ENV } from '../../../data/environment';
import { CAST, fxSpec, hitRing, spawnSpellFx, envelope, type SpellBehaviour } from '../common';

const START_R = 1;

export const tidalWave: SpellBehaviour = {
  kind: 'tidalWave',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const reach = p.reach * CAST.area;
    const speed = p.speed * CAST.speed;
    const life = (reach - START_R) / speed;
    const waves = p.reverse ? 2 : 1;
    let puddles = p.puddles ?? 0;
    if (puddles === 0 && resonanceAmt(ctx, 'water', 'puddles') > 0) puddles = 1;
    for (let w = 0; w < waves; w++) {
      const sgn = w === 0 ? 1 : -1;
      const f = spawnSpellFx(ctx, slot, {
        kind: 'tidalWave', x: pl.x, z: pl.z, dx: t.dx * sgn, dz: t.dz * sgn, radius: START_R, length: p.width * CAST.area,
        life, dmg: p.dmg,
      });
      if (!f) continue;
      f.n[0] = pl.x; f.n[1] = pl.z; f.n[2] = speed; f.n[3] = reach; f.n[4] = puddles; f.n[5] = CAST.dur;
      f.data[0] = p.arc; f.data[1] = reach;
    }
  },
};

function finish(ctx: SimCtx, f: FxRt): void {
  const n = f.n[4];
  if (n <= 0) return;
  const arc = f.data[0];
  const full = arc >= 6.28;
  const reach = f.n[3] * 0.85;
  const base = Math.atan2(f.dx, f.dz);
  for (let k = 0; k < n; k++) {
    const a = full ? base + k * (6.283185 / n) : base + (n === 1 ? 0 : (k / (n - 1) - 0.5) * arc * 0.8);
    const x = f.n[0] + Math.sin(a) * reach, z = f.n[1] + Math.cos(a) * reach;
    spawnPuddle(ctx, x, z, ENV.puddleRadius * Math.sqrt(f.n[5] || 1), ENV.puddleLife * (f.n[5] || 1));
  }
}

registerFx('tidalWave', (ctx, f) => {
  const speed = f.n[2];
  const prev = f.radius;
  f.radius = Math.min(f.n[3], START_R + speed * f.age);
  f.power = envelope(f.age, f.life, 0.08, 0.15);
  const arc = f.data[0];
  const cosHalf = arc >= 6.28 ? -2 : Math.cos(arc / 2);
  const s = fxSpec(f);
  s.status = 'wet'; s.knock = f.params?.knock ?? 6; s.originX = f.n[0]; s.originZ = f.n[1];
  // sweep the band between last step's crest and this step's crest (minus thickness) so nothing is skipped
  hitRing(ctx, f.n[0], f.n[1], Math.min(prev, f.radius) - f.length, f.radius, f.dx, f.dz, cosHalf, s, f);
  // world reactions on the crest (every ~0.15 s)
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.15;
    worldReaction(ctx, f.n[0] + f.dx * f.radius, f.n[1] + f.dz * f.radius, Math.max(1.5, f.radius * (arc >= 6.28 ? 1 : Math.sin(Math.min(1.5, arc / 2)))), 'water', f.depth);
  }
  if (f.age + ctx.dt >= f.life) finish(ctx, f);
});

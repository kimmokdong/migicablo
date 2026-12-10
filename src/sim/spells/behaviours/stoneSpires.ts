// [W3] stoneSpires 대지 송곳 — line(s) of erupting spires (groundOnly, heavy, stagger). Lv2 longer line, Lv3 three lines
// in a fan, Lv4 spires remain as pillars (enemies inside are pushed out every step), Lv5 aftershock ring at the end of
// each line. Earth resonance: +1 spire per line (stagger +0.3 s handled in statuses).
// fx 'stoneSpire': one spire. phase 0 = pending (erupts when age ≥ data[0] = delay; draw at most a faint crack),
// 1 = erupting (0.3 s spike), 2 = pillar (Lv4+, until life). radius = hit/pillar radius. data[1] = index in line,
// data[2] = 1 if last spire of its line. fx 'aftershock': expanding ring; radius = current ring r, data[0] = max r.
import { type FxRt } from '../../fx';
import type { SimCtx } from '../../ctx';
import { isVoid } from '../../worldQuery';
import { queryCircle } from '../../spatial';
import { resonanceAmt, worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, hitRing, rot, spawnSpellFx, spawnChildFx, envelope, V, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const ERUPT_T = 0.3;
const START = 1.5;

export const stoneSpires: SpellBehaviour = {
  kind: 'stoneSpires',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const lines = p.lines ?? 1;
    const count = (p.count ?? 5) + CAST.extra + Math.round(resonanceAmt(ctx, 'earth', 'spires'));
    const r = p.radius * CAST.area;
    const pillar = p.pillar ? p.pillar * CAST.dur : 0;
    for (let L = 0; L < lines; L++) {
      const a = lines === 1 ? 0 : (L - (lines - 1) / 2) * (p.fan ?? 0.66);
      rot(t.dx, t.dz, a, V);
      const dx = V.x, dz = V.z;
      for (let k = 0; k < count; k++) {
        const d = START + k * p.spacing;
        const x = pl.x + dx * d, z = pl.z + dz * d;
        if (isVoid(ctx, x, z)) break;
        const delay = k * p.delay;
        const last = k === count - 1 || isVoid(ctx, pl.x + dx * (d + p.spacing), pl.z + dz * (d + p.spacing));
        const f = spawnSpellFx(ctx, slot, {
          kind: 'stoneSpire', x, y: 0, z, dx, dz, radius: r, life: delay + (pillar > 0 ? ERUPT_T + pillar : 0.6), dmg: p.dmg, phase: 0,
        });
        if (!f) break;
        f.data[0] = delay; f.data[1] = k; f.data[2] = last ? 1 : 0;
        if (last) break;
      }
    }
  },
};

function erupt(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const s = fxSpec(f);
  s.status = 'stagger'; s.heavy = true; s.knock = 3; s.originX = f.x - f.dx; s.originZ = f.z - f.dz;
  hitCircle(ctx, f.x, f.z, f.radius, s, f);
  worldReaction(ctx, f.x, f.z, f.radius, 'earth', f.depth);
  if (f.data[2] && p?.aftershock) {
    const c = spawnChildFx(ctx, f, { kind: 'aftershock', x: f.x, y: 0, z: f.z, radius: 0.5, life: 0.45, dmg: f.dmg * 0.6 });
    if (c) c.data[0] = p.aftershock * (f.radius / Math.max(0.1, p.radius));
  }
}

registerSpellFx('stoneSpire', (ctx, f) => {
  const delay = f.data[0];
  if (f.phase === 0) {
    f.power = 0.25;
    if (f.age < delay) return;
    f.phase = 1;
    erupt(ctx, f);
  }
  const t = f.age - delay;
  if (f.phase === 1 && t >= ERUPT_T && f.life - f.age > 0.05 && f.params?.pillar) f.phase = 2;
  f.power = f.phase === 2 ? envelope(t, f.life - delay, 0, 0.35) : envelope(t, f.life - delay, 0.05, 0.3);
  if (f.phase !== 2) return;
  // pillar: push enemies out of the pillar footprint
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    let dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = f.dz; dz = -f.dx; } else { dx /= l; dz /= l; }
    const push = 7;
    const along = e.kx[i] * dx + e.kz[i] * dz;
    if (along < push) { e.kx[i] += dx * (push - along); e.kz[i] += dz * (push - along); }
  }
});

registerSpellFx('aftershock', (ctx, f) => {
  const maxR = f.data[0];
  const prev = f.radius;
  f.radius = 0.5 + (maxR - 0.5) * Math.min(1, f.age / (f.life * 0.8));
  f.power = envelope(f.age, f.life, 0, 0.15);
  const s = fxSpec(f);
  s.status = 'stagger'; s.heavy = true; s.knock = 4; s.originX = f.x; s.originZ = f.z;
  hitRing(ctx, f.x, f.z, prev - 0.6, f.radius, 0, 1, -2, s, f);
});

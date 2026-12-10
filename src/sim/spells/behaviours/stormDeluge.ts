// [W3] stormDeluge 전격 폭우 (water+lightning fusion, tier 3) — rain field following the densest cluster: wets everything
// inside every tick and strikes (wet preferred) enemies with chaining bolts (split water/lightning damage; wet targets
// trigger electrocute). L2 bigger/longer, L3 three lightning rods inside the field arc to the nearest enemy every tick.
// fx 'stormDeluge': radius = rain field radius; data[0] = rod ring angle (rad), data[1] = rod count, data[2] = rod ring
// radius (rods at centre + data[2]·(sin, cos)(data[0] + k·2π/count)); data[3] = strike flash 0..1.
import { registerFx } from '../../fx';
import { EnemyState } from '../../api';
import { applyStatus } from '../../statuses';
import { densestPoint, nearestEnemy, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { hitEnemy } from '../../combat';
import { CAST, chainReset, chainStrike, fxSpec, spawnSpellFx, envelope, Q, type ChainOpts, type SpellBehaviour } from '../common';

const OPTS: ChainOpts = { kind: 'stormDeluge', elements: ['water', 'lightning'], jumps: 4, jumpR: 5, falloff: 0.85, fork: 0, fromX: 0, fromY: 8, fromZ: 0 };

export const stormDeluge: SpellBehaviour = {
  kind: 'stormDeluge',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'stormDeluge', x: t.x, y: 0, z: t.z, radius: p.radius * CAST.area, life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.n[0] = t.x; f.n[1] = t.z; f.n[2] = 0; f.n[3] = CAST.chains;
    f.data[1] = p.rods ?? 0; f.data[2] = f.radius * 0.55;
  },
};

const DP = { x: 0, z: 0 };
registerFx('stormDeluge', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.4, 0.6);
  f.data[0] += ctx.dt * 0.8;
  if (f.data[3] > 0) f.data[3] = Math.max(0, f.data[3] - ctx.dt * 4);
  f.n[2] -= ctx.dt;
  if (f.n[2] <= 0) {
    f.n[2] = 0.5;
    if (densestPoint(ctx, f.x, f.z, 10, 3.5, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
  }
  const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
  if (l > 0.3) { const st = Math.min(l, (p?.chase ?? 3) * ctx.dt); f.x += dx / l * st; f.z += dz / l * st; }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.6;
  const e = ctx.enemies;
  // rain: wet everything inside; pick a strike target (wet first, deterministic: lowest index among wet)
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  let pick = -1;
  const startIdx = n > 0 ? ctx.rng.combat.int(0, n - 1) : 0;
  for (let jj = 0; jj < n; jj++) {
    const i = Q[(startIdx + jj) % n];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (pick < 0 && e.wetT[i] > 0) pick = i;
    applyStatus(ctx, i, 'wet', 1, 2, f.depth);
  }
  if (pick < 0 && n > 0) pick = Q[startIdx];
  worldReaction(ctx, f.x, f.z, f.radius, 'water', f.depth);
  if (pick >= 0 && e.state[pick] === EnemyState.Alive) {
    f.data[3] = 1;
    OPTS.elements = f.elements as typeof OPTS.elements;
    OPTS.jumps = (p?.chains ?? 4) + f.n[3];
    OPTS.fromX = e.x[pick]; OPTS.fromZ = e.z[pick];
    chainReset();
    const s = fxSpec(f);
    s.status = 'shock';
    chainStrike(ctx, pick, s, OPTS);
    worldReaction(ctx, e.x[pick], e.z[pick], 1.5, 'lightning', f.depth);
  }
  const rods = f.data[1];
  if (rods > 0) {
    const s2 = fxSpec(f, f.dmg * 0.5);
    s2.status = 'shock';
    for (let k = 0; k < rods; k++) {
      const a = f.data[0] + k * (Math.PI * 2 / rods);
      const rx = f.x + Math.sin(a) * f.data[2], rz = f.z + Math.cos(a) * f.data[2];
      const i = nearestEnemy(ctx, rx, rz, 4);
      if (i < 0) continue;
      ctx.events.push({ t: 'chain', kind: 'delugeRod', points: [rx, 2.5, rz, e.x[i], e.y[i] + 1, e.z[i]], elements: f.elements, power: 0.6 });
      hitEnemy(ctx, i, s2);
    }
  }
});

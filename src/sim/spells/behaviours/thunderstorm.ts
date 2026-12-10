// [W3] thunderstorm 천둥 폭풍 (chainLightning evolution, tier 1) — a storm cloud following the player strikes random
// enemies within its radius with chaining bolts (shock). L2 more bolts per tick, L3 every strike also arcs to all shocked
// enemies within `reach` of the struck target. Lightning resonance: +2 jumps.
// fx 'stormCloud': follows the player at y = 9; radius = strike area radius around the player; data[0] = strike flash
// 0..1 (1 at a strike, decays) — strikes emit `chain` kind 'thunderstorm' (cloud → targets) + burst 'thunderStrike'.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { queryCircle, randomEnemy } from '../../spatial';
import { resonanceAmt, worldReaction } from '../../environment';
import { CAST, chainReset, chainStrike, chainVisited, fxSpec, spawnSpellFx, envelope, Q, type ChainOpts, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const CLOUD_Y = 9;
const OPTS: ChainOpts = { kind: 'thunderstorm', elements: ['lightning'], jumps: 5, jumpR: 5, falloff: 0.85, fork: 0, fromX: 0, fromY: CLOUD_Y, fromZ: 0 };

export const thunderstorm: SpellBehaviour = {
  kind: 'thunderstorm',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'stormCloud', x: pl.x, y: CLOUD_Y, z: pl.z, radius: p.radius * Math.sqrt(CAST.area), life: p.life * CAST.dur, dmg: p.dmg, phase: 1 });
    if (f) { f.n[0] = CAST.chains; f.tickT = 0.15; }
  },
};

registerSpellFx('stormCloud', (ctx, f) => {
  const pl = ctx.player;
  f.x = pl.x; f.z = pl.z;
  f.power = envelope(f.age, f.life, 0.4, 0.5);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - ctx.dt * 5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  const p = f.params;
  f.tickT += p?.tick ?? 0.5;
  const bolts = p?.bolts ?? 1;
  for (let b = 0; b < bolts; b++) strike(ctx, f);
});

function strike(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const i = randomEnemy(ctx, ctx.rng.combat, f.x, f.z, f.radius);
  if (i < 0) return;
  const e = ctx.enemies;
  f.data[0] = 1;
  OPTS.elements = f.elements as typeof OPTS.elements;
  OPTS.jumps = (p?.chains ?? 5) + f.n[0] + Math.round(resonanceAmt(ctx, 'lightning', 'chains'));
  OPTS.jumpR = p?.reach ?? 5;
  OPTS.fromX = f.x; OPTS.fromY = f.y; OPTS.fromZ = f.z;
  const tx = e.x[i], tz = e.z[i], ty = e.y[i] + 1;
  ctx.events.push({ t: 'burst', kind: 'thunderStrike', x: tx, y: gy(ctx, tx, tz) + 0.2, z: tz, radius: 1.2, elements: f.elements, power: 1 });
  chainReset();
  const s = fxSpec(f);
  s.status = 'shock'; s.originX = tx; s.originZ = tz;
  chainStrike(ctx, i, s, OPTS);
  worldReaction(ctx, tx, tz, 1.5, 'lightning', f.depth);
  if (p?.allShocked) {
    const n = queryCircle(ctx, tx, tz, OPTS.jumpR, Q);
    const pts: number[] = [];
    const s2 = fxSpec(f, f.dmg * 0.5);
    let c = 0;
    for (let j = 0; j < n && c < 10; j++) {
      const k = Q[j];
      if (e.state[k] !== EnemyState.Alive || e.shockT[k] <= 0 || chainVisited(e.id[k])) continue;
      pts.push(tx, ty, tz, e.x[k], e.y[k] + 1, e.z[k]);
      hitEnemy(ctx, k, s2);
      c++;
    }
    if (pts.length) ctx.events.push({ t: 'chain', kind: 'thunderstormArc', points: pts, elements: f.elements, power: 0.7 });
  }
}

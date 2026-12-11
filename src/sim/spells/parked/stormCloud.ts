// PARKED (casting model v2, milestone M2, 2026-12-11) — NOT registered, NOT obtainable, never imported by the build.
// This was `thunderstorm` 천둥 폭풍 (a storm cloud following the player and striking around it), the old chainLightning
// evolution. Its idea (lightning around the player for N s) now lives in the fusion `stormDeluge` 전격 폭우
// (behaviours/stormDeluge.ts, sustained × none); the lightning evolution is `arcLash` 뇌격 사슬. Kept for its extras that
// stormDeluge does not use: the roaming second cloud and the Thunderclap.
// Fx kind 'stormCloud'; chain 'thunderstorm'; bursts 'thunderStrike', 'thunderclap'.
// Original level rows (auto-cast numbers, II-1..II-3):
export const PARKED_STORM_CLOUD_LEVELS = [
  { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.3, weight: 3, chains: 2, jumpR: 5, falloff: 0.7 },
  { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.22, weight: 3, chains: 2, jumpR: 5, falloff: 0.7, electrify: 2 },
  { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.22, weight: 3, chains: 2, jumpR: 5, falloff: 0.7, electrify: 2,
    second: 1, roam: 6, roamRange: 18, clapEvery: 10, clapR: 4, clapDmg: 80 },
] as const;
// ---- original header ----
// [W3] thunderstorm 천둥 폭풍 (chainLightning evolution, tier 1) — docs/SPELL_DATABASE.md §2.4.
// II-1: a Storm Cloud (zone r9) follows the player with 1 s lag; every 0.3 s it strikes a random enemy inside
//       (Shocked/Wet weighted ×3, combat RNG): 30 + Shock, chaining to 2 more within 5 m at 70 %.
// II-2: strike interval 0.22 s; strikes electrify puddles / conductive objects within 2 m (world reaction, 3 s,
//       15 dps + Shock — environment.ts).
// II-3: a second cloud detaches and roams to Densest within 18 m of the player (6 m/s); every 10th strike of each
//       cloud is a Thunderclap (r4, 80, Stagger).
// The cloud is persistent: each cast (cd 1 s) refreshes its life (and spawns missing clouds).
// fx 'stormCloud': x,z = cloud centre (y = 9 m above ground), radius = strike zone; data[0] = strike flash 0..1,
// data[1] = 1 for the roaming cloud. Strikes emit `chain` kind 'thunderstorm' (cloud → targets) + burst
// 'thunderStrike'; claps emit burst 'thunderclap'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { queryCircle, densestPoint } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, chainReset, chainStrike, fxSpec, hitCircle, spawnSpellFx, envelope, type ChainOpts, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const CLOUD_Y = 9;
const OPTS: ChainOpts = { kind: 'thunderstorm', elements: ['lightning'], jumps: 2, jumpR: 5, falloff: 0.7, fork: 0, fromX: 0, fromY: 0, fromZ: 0 };
const QT = new Int32Array(2048);
const DP = { x: 0, z: 0 };

export const stormCloud: SpellBehaviour = {
  kind: 'stormCloud',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const life = p.cd * 2 + 1.5;
    const want = p.second ? 2 : 1;
    let have = 0;
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const f = a[k];
      if (!f.alive || f.beh !== 'stormCloud' || f.spellId !== slot.id) continue;
      if (have >= want) { ctx.fx.kill(f); continue; }
      f.life = f.age + life; f.params = p; f.level = slot.level; f.dmg = p.dmg;
      f.radius = p.radius * Math.sqrt(CAST.area); f.n[0] = CAST.chains;
      have++;
    }
    for (let k = have; k < want; k++) {
      const f = spawnSpellFx(ctx, slot, { kind: 'stormCloud', x: pl.x, y: CLOUD_Y, z: pl.z, radius: p.radius * Math.sqrt(CAST.area), life, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.n[0] = CAST.chains; f.tickT = 0.15 + 0.11 * k; f.data[1] = k;   // k = 1 → roaming cloud
    }
  },
};

registerSpellFx('stormCloud', (ctx, f) => {
  const pl = ctx.player;
  const p = f.params;
  const dt = ctx.dt;
  if (f.data[1] > 0) {
    // roaming cloud: toward Densest within roamRange of the player (re-evaluated every 0.25 s)
    f.n[3] -= dt;
    if (f.n[3] <= 0) {
      f.n[3] = 0.25;
      if (densestPoint(ctx, pl.x, pl.z, p?.roamRange ?? 18, 4, DP) > 0) { f.n[4] = DP.x; f.n[5] = DP.z; }
      else { f.n[4] = pl.x; f.n[5] = pl.z; }
    }
    const dx = f.n[4] - f.x, dz = f.n[5] - f.z, d = Math.hypot(dx, dz);
    const step = (p?.roam ?? 6) * dt;
    if (d > step) { f.x += dx / d * step; f.z += dz / d * step; } else { f.x = f.n[4]; f.z = f.n[5]; }
  } else {
    // follow the player with ~1 s lag (first-order lag, time constant `lag`)
    const k = Math.min(1, dt / Math.max(0.05, p?.lag ?? 1));
    f.x += (pl.x - f.x) * k; f.z += (pl.z - f.z) * k;
  }
  f.n[Y_OFF] = CLOUD_Y;
  f.power = envelope(f.age, f.life, 0.4, 0.5);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - dt * 5);
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.3;
  strike(ctx, f);
});

/** Random enemy inside the cloud, Shocked/Wet weighted ×weight (combat RNG). */
function pickTarget(ctx: SimCtx, f: FxRt, weight: number): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, QT);
  let total = 0;
  for (let j = 0; j < n; j++) {
    const i = QT[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    total += e.shockT[i] > 0 || e.wetT[i] > 0 ? weight : 1;
  }
  if (total <= 0) return -1;
  let r = ctx.rng.combat.next() * total;
  for (let j = 0; j < n; j++) {
    const i = QT[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    r -= e.shockT[i] > 0 || e.wetT[i] > 0 ? weight : 1;
    if (r < 0) return i;
  }
  return -1;
}

function strike(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const i = pickTarget(ctx, f, p?.weight ?? 3);
  if (i < 0) return;
  const e = ctx.enemies;
  f.data[0] = 1;
  f.n[1]++;                                              // strike counter of this cloud
  const tx = e.x[i], tz = e.z[i];
  OPTS.elements = f.elements as typeof OPTS.elements;
  OPTS.jumps = (p?.chains ?? 2) + f.n[0];
  OPTS.jumpR = p?.jumpR ?? 5;
  OPTS.falloff = p?.falloff ?? 0.7;
  OPTS.fromX = f.x; OPTS.fromY = f.y; OPTS.fromZ = f.z;
  ctx.events.push({ t: 'burst', kind: 'thunderStrike', x: tx, y: e.y[i] + 0.2, z: tz, radius: 1.2, elements: f.elements, power: 1 });
  chainReset();
  const s = fxSpec(f);
  s.status = 'shock'; s.statusPower = 1; s.statusDur = 3; s.originX = tx; s.originZ = tz;
  chainStrike(ctx, i, s, OPTS);
  if (p?.electrify) worldReaction(ctx, tx, tz, p.electrify, 'lightning', f.depth);
  if (p?.clapEvery && f.n[1] % p.clapEvery === 0) {
    const r = p.clapR ?? 4;
    ctx.events.push({ t: 'burst', kind: 'thunderclap', x: tx, y: e.y[i] + 0.3, z: tz, radius: r, elements: f.elements, power: 1 });
    const c = fxSpec(f, p.clapDmg ?? 80);
    c.status = 'stagger'; c.statusPower = 1; c.statusDur = 0.4; c.originX = tx; c.originZ = tz; c.knock = 3;
    hitCircle(ctx, tx, tz, r, c, null);
  }
}

// solarFocus 태양 초점 (Fire 50 / Light 50, SPELL_DATABASE §3.2 #16) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: CHANNEL × POINT (§0.6 index: "rays converge on the cursor point while held"). Mana per second (MID), no
// cooldown, MANA.channelMin to start — as the base channels.
// ALL NUMBERS ARE PLACEHOLDERS.
// While held, `mirrors` sun mirrors hang around the player (r10, 6 m up; noon +1) and converge their rays on a FOCAL
// POINT that wanders toward the cursor at `speed` m/s; with an elite within 2 m of the focus and the cursor within 4 m
// of it, the focus stays on that elite. CORE r2: `dmg` per 0.2 s + Burn, ramping +10 % per second while the same enemy
// stays the strongest under the core (cap +100 %; rain: half ramp). HALO r4 (fog +2): 30 %. Each RAY is a capsule
// mirror → focus (w0.5) dealing `rayDmg` per 0.25 s to anything crossing it. The focus ignites the world (brush).
// F2: 6 mirrors; shields under the core are Purged. F3: on release after ≥ 2 s the focus OVERHEATS: r5, `heat` + Burn.
// fx 'solarFocus': the focal point x,z (radius = core r, length = halo r), phase 1 active / 2 ending;
//   data[0] = mirror count, data[1] = ramp 0..1, data[2 + 2k], data[3 + 2k] = mirror k world x,z (ground; draw 6 m up).
//   n[0..1] cursor point, n[2] ramp seconds, n[3] ramp enemy id, n[4] ray tick, n[5] overheat done.
// Bursts 'solarOverheat' (r5).
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, CHANNEL_OUT, fxSpec, hitCapsule, hitCircle, spawnSpellFx, envelope, channelReleased, steered, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const MIRROR_R = 10;

export const solarFocus: SpellBehaviour = {
  kind: 'solarFocus',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'solarFocus', x: t.x, y: 0.1, z: t.z, radius: 2 * CAST.area, length: (4 + (ctx.env?.weather === 'fog' ? 2 : 0)) * CAST.area, life: Infinity, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.data[0] = Math.min(10, (p.mirrors ?? 4) + (ctx.world.environment?.timeOfDay === 'noon' ? 1 : 0));
    f.n[0] = t.x; f.n[1] = t.z; f.n[3] = -1; f.tickT = 0; f.n[4] = 0;
    steered(ctx, f);
    CHANNEL_OUT.push(f);
  },
  steer(ctx, _slot, f, t) { steered(ctx, f); f.n[0] = t.x; f.n[1] = t.z; },
};

function overheat(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  if (!p?.heat || f.n[5] === 1 || f.age < 2) return;
  f.n[5] = 1;
  const r = 5 * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'solarOverheat', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: r, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, p.heat));
  S.status = 'burn'; S.statusPower = p.burn ?? 8; S.statusDur = 3; S.originX = f.x; S.originZ = f.z; S.knock = 2;
  hitCircle(ctx, f.x, f.z, r, S, null);
  worldReaction(ctx, f.x, f.z, r, 'fire', f.depth);
}

registerSpellFx('solarFocus', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, 0.15);
  if (channelReleased(ctx, f)) { overheat(ctx, f); return; }
  const e = ctx.enemies;
  const pl = ctx.player;
  // mirrors around the player
  const m = f.data[0];
  for (let k = 0; k < m; k++) {
    const a = k * Math.PI * 2 / m + f.age * 0.2;
    f.data[2 + 2 * k] = pl.x + Math.sin(a) * MIRROR_R; f.data[3 + 2 * k] = pl.z + Math.cos(a) * MIRROR_R;
  }
  // wander toward the cursor; stick to an elite near the focus while the cursor is close
  let tx = f.n[0], tz = f.n[1];
  if (Math.hypot(tx - f.x, tz - f.z) <= 4) {
    const n = queryCircle(ctx, f.x, f.z, 2, Q);
    for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && e.elite[i] > 0) { tx = e.x[i]; tz = e.z[i]; break; } }
  }
  const dx = tx - f.x, dz = tz - f.z, l = Math.hypot(dx, dz);
  if (l > 1e-3) { const st = Math.min(l, (p?.speed ?? 6) * ctx.dt); f.x += dx / l * st; f.z += dz / l * st; }
  // ramp on the strongest enemy under the core
  let best = -1, bh = -1;
  const nc = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < nc; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && e.hp[i] > bh) { bh = e.hp[i]; best = i; } }
  if (best >= 0 && e.id[best] === f.n[3]) f.n[2] += ctx.dt * (ctx.env?.weather === 'rain' ? 0.5 : 1);
  else { f.n[3] = best >= 0 ? e.id[best] : -1; f.n[2] = 0; }
  f.data[1] = Math.min(1, f.n[2] / 10);
  // core + halo every 0.2 s
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.2;
    const amt = f.dmg * (1 + f.data[1]);
    const nh = queryCircle(ctx, f.x, f.z, f.length, Q);
    for (let j = 0; j < nh; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const d = Math.hypot(e.x[i] - f.x, e.z[i] - f.z);
      const core = d <= f.radius + e.radius[i] * 0.5;
      Object.assign(S, fxSpec(f, core ? amt : amt * 0.3));
      S.noCrit = !core;
      if (core) { S.status = 'burn'; S.statusPower = p?.burn ?? 8; S.statusDur = 2; if (p?.purge && (e.flags[i] & EF.Shielded || e.shield[i] > 0)) S.purge = true; }
      hitEnemy(ctx, i, S);
    }
    if ((ctx.tick % 30) === 0) worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
  }
  // rays every 0.25 s
  f.n[4] -= ctx.dt;
  if (f.n[4] <= 0) {
    f.n[4] += 0.25;
    for (let k = 0; k < m; k++) {
      Object.assign(S, fxSpec(f, p?.rayDmg ?? 12));
      S.noCrit = true; S.originX = f.data[2 + 2 * k]; S.originZ = f.data[3 + 2 * k];
      hitCapsule(ctx, f.data[2 + 2 * k], f.data[3 + 2 * k], f.x, f.z, 0.25, S, null);
    }
  }
});

import type { SimCtx } from '../../ctx';

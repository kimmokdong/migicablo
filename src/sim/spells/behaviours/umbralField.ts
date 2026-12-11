// [W3] umbralField 저주의 장 — CASTING MODEL v2 (2026-12-11): channel × point.
// While the button is held a dark field stays at the aim point: it moves toward the (range-clamped, walkable) cursor at
// ≤ `speed` m/s. Every `tick` s each enemy inside (radius × weather darkRadius; hits floaters) takes `dmg` + Curse
// (+`curse` taken, lingers `linger` s) — curse is a vulnerability, not a lock. The player heals from Dark damage to
// cursed enemies: COMBAT 3 % + `drain` (HitSpec.lifesteal) under the shared lifesteal cap (COMBAT.lifestealCapPerSecond).
// Lv2 radius · Lv3 −25 % move speed inside ('slow' refreshed per tick) + Wraiths (enemies dying inside release a homing
// wraith 9 m/s, 3 s, 12 dmg + Curse; cap 6) · Lv4 drain 0.30 · Lv5 a second, smaller field (radius × `second`) centred on
// the player while channelling. Dark world reaction at the field every 0.5 s.
// Ends when released / out of mana (fade 0.15 s, phase 2) or when not steered for > 1 step.
// fx 'umbralField': zone at x,z; radius; phase 1 active, 2 ending; data[1] = 1 for the player-centred second field.
//   n[0..1] target point, n[2] world reaction timer, n[14] last steer tick.
// fx 'wraith': homing projectile (targetId), radius 0.4, hits once then dies.
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { registerDeathRule, statusColumns } from '../../statuses';
import { nearestEnemy, queryCircle } from '../../spatial';
import { weatherMul, worldReaction } from '../../environment';
import { CAST, CHANNEL_OUT, fxSpec, spawnSpellFx, envelope, channelReleased, steered, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const WRAITH_SPEED = 9, WRAITH_LIFE = 3, WRAITH_DMG = 12, WRAITH_CAP = 6, WRAITH_RANGE = 10;
const Q = new Int32Array(2048);

export const umbralField: SpellBehaviour = {
  kind: 'umbralField',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const r = (p.radius ?? 3) * CAST.area * weatherMul(ctx, 'darkRadius');
    const f = spawnSpellFx(ctx, slot, { kind: 'umbralField', x: t.x, y: 0, z: t.z, radius: r, life: Infinity, dmg: p.dmg, phase: 1 });
    if (f) {
      f.n[0] = t.x; f.n[1] = t.z; f.tickT = 0.15;
      steered(ctx, f);
      CHANNEL_OUT.push(f);
      worldReaction(ctx, t.x, t.z, r, 'dark', 0);
    }
    if (p.second) {
      const g = spawnSpellFx(ctx, slot, { kind: 'umbralField', x: pl.x, y: 0, z: pl.z, radius: r * p.second, life: Infinity, dmg: p.dmg, phase: 1 });
      if (g) { g.data[1] = 1; g.tickT = 0.15; steered(ctx, g); CHANNEL_OUT.push(g); }
    }
  },
  steer(_ctx, _slot, f, t) {
    if (f.data[1] === 1) return;            // the second field follows the player (updater)
    f.n[0] = t.x; f.n[1] = t.z;
  },
};

registerSpellFx('umbralField', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.25, 0.15);
  if (channelReleased(ctx, f)) return;
  // move toward the target point (main field) or stay on the player (second field)
  const pl = ctx.player;
  const tx = f.data[1] === 1 ? pl.x : f.n[0], tz = f.data[1] === 1 ? pl.z : f.n[1];
  const dx = tx - f.x, dz = tz - f.z, l = Math.hypot(dx, dz);
  if (f.data[1] === 1) { f.x = tx; f.z = tz; }
  else if (l > 1e-3) {
    const st = Math.min(l, (p?.speed ?? 9) * ctx.dt);
    f.x += dx / l * st; f.z += dz / l * st;
  }
  f.n[2] -= ctx.dt;
  if (f.n[2] <= 0) { f.n[2] += 0.5; worldReaction(ctx, f.x, f.z, f.radius, 'dark', f.depth); }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  const tick = p?.tick ?? 0.25;
  f.tickT += tick;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const s = fxSpec(f);
  s.noCrit = true; s.groundOnly = false;
  s.status = 'curse'; s.statusPower = p?.curse ?? 0.15; s.statusDur = (p?.linger ?? 1.5) + tick;
  s.lifesteal = p?.drain ?? 0;
  if (p?.slow) { s.status2 = 'slow'; s.status2Power = p.slow; s.status2Dur = tick + 0.1; }
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
  // M3 voidVeil: enemies inside are BLINDED for `blind` s after each tick (enemyAI: they lose the player; not bosses)
  if (p?.blind) {
    const c = statusColumns(e);
    const until = ctx.time + p.blind;
    for (let j = 0; j < n; j++) { const i = Q[j]; if (c.state[i] === EnemyState.Alive && c.blindT[i] < until) c.blindT[i] = until; }
  }
});

// ---- Lv3 wraiths: enemies dying inside a field (any cause) release a homing wraith
let lastWraithKey = -1;
function insideField(ctx: SimCtx, x: number, z: number): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const f = a[k];
    if (!f.alive || f.kind !== 'umbralField' || f.phase === 2 || !f.params?.wraiths) continue;
    const dx = x - f.x, dz = z - f.z;
    if (dx * dx + dz * dz <= f.radius * f.radius) return f;
  }
  return null;
}
registerDeathRule('umbralField', (ctx, i, _cause, params, depth) => {
  if (!params.wraiths || depth > 2) return;
  const e = ctx.enemies;
  const key = e.id[i] * 4096 + (ctx.tick & 4095);
  if (key === lastWraithKey) return;                   // same death reported for 'kill' and 'curse'
  lastWraithKey = key;
  const field = insideField(ctx, e.x[i], e.z[i]);
  if (!field) return;
  let alive = 0;
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].kind === 'wraith' && a[k].spellId === field.spellId) alive++;
  if (alive >= WRAITH_CAP) return;
  const w = ctx.fx.spawn(ctx.rng.combat.next(), {
    kind: 'wraith', beh: 'wraith', spellId: field.spellId, elements: field.elements, level: field.level, tier: field.tier,
    x: e.x[i], y: e.y[i] + 1.1, z: e.z[i], radius: 0.4, life: WRAITH_LIFE, owner: field.owner, ownerId: field.ownerId,
    dmg: WRAITH_DMG, depth: Math.min(2, depth), params: field.params,
  });
  if (w) { w.n[Y_OFF] = 1.1; w.targetId = -1; }
});

registerSpellFx('wraith', (ctx, f) => {
  const e = ctx.enemies;
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0) {
    i = nearestEnemy(ctx, f.x, f.z, WRAITH_RANGE);
    if (i < 0) { f.power = envelope(f.age, f.life, 0.1, 0.3); return; }
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
  const st = WRAITH_SPEED * ctx.dt;
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  f.n[Y_OFF] = 1.1;
  if (l <= st + e.radius[i] * 0.6) {
    if (e.state[i] === EnemyState.Alive) {
      const s = fxSpec(f);
      s.status = 'curse'; s.statusPower = f.params?.curse ?? 0.15; s.statusDur = 2;
      hitEnemy(ctx, i, s);
    }
    ctx.events.push({ t: 'burst', kind: 'wraithHit', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 0.8, elements: f.elements, power: 0.6 });
    ctx.fx.kill(f);
    return;
  }
  f.dx = dx / l; f.dz = dz / l;
  f.x += f.dx * st; f.z += f.dz * st;
});

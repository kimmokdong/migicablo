// [W3] miasma 독안개 — CASTING MODEL v2 (2026-12-11): sustained × none, a MOVEMENT TRAIL (가끔, cooldown ≥ 10 s after
// the trail ends). One press: for `dur` s the player leaves a poison cloud every `drop` m walked (the first one at once,
// with a small poison puff: dmg + stacks in the cloud radius). Moving is the aiming.
// Each cloud is the authored cloud: tick 0.5 s (+stacks per tick, hits floaters), an env 'poisonCloud' (fire → gas
// explosion — a laid trail is a fuse —, wind → push, light → burn-off); gale weather drifts it with the wind.
// Lv2 wider clouds · Lv3 longer-lived clouds + Contagion (enemies dying with ≥ 3 stacks spawn a mini-cloud r1.5, 2.5 s,
// cap 8) · Lv4 clouds creep toward enemies (`drift` m/s toward the enemy centroid within 8 m) · Lv5 Pulse every 2 s
// (ring r+1, +2 stacks) and expiry Burst (3 × stacks, −30 % stacks), stack cap 15.
// fx 'miasmaTrail' (beh 'miasmaTrail', the SUSTAINED ANCHOR: life = the trail duration): follows the player; radius 0.8;
//   data[0] = clouds dropped, data[1] = progress to the next drop 0..1. n[0..1] last drop point, n[2] cloud r,
//   n[3] cloud life, n[4] clouds dropped.
// fx 'miasmaCloud' / 'miasmaMini' (beh 'miasmaCloud'): radius = cloud r; data[0] stack-pulse timer (0→1 over the
//   2 s pulse period, 0 when no pulse), data[1] merged count; n[0..1] drift velocity, n[2] drift re-eval timer,
//   n[3] pulse timer, n[4] burst done, n[5] mini flag. (The authored Lv4 merge rule stays in code; no v2 level uses it.)
import type { SimCtx } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { queryCircle } from '../../spatial';
import { addDynamicEnv, windDrift, weatherMul } from '../../environment';
import { applyStatus, registerDeathRule, setStatusSource, statusSourceIndex, STATUS_OVR } from '../../statuses';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx, gy } from '../common';

const MERGE_MAX_R = 5, MERGE_MAX_LIFE = 10;
const MINI_R = 1.5, MINI_LIFE = 2.5, MINI_CAP = 8;
const PULSE_STACKS = 2, BURST_KEEP = 0.7;
const QM = new Int32Array(2048);
/** M3 plagueSpores: called on every cloud tick whose params carry `spores`, with the enemies inside (buf[0..n)). */
export const CLOUD_HOOK: { fn: ((ctx: SimCtx, f: FxRt, buf: Int32Array, n: number) => void) | null } = { fn: null };

export const miasma: SpellBehaviour = {
  kind: 'miasma',
  // casting model v2: one press starts the TRAIL (the sustained anchor 'miasmaTrail'); the first cloud drops at once
  // with a small poison puff (dmg, r = cloud radius).
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const radius = p.radius * CAST.area * weatherMul(ctx, 'cloudRadius');
    const life = p.life * CAST.dur * weatherMul(ctx, 'cloudLife');
    const f = spawnSpellFx(ctx, slot, { kind: 'miasmaTrail', beh: 'miasmaTrail', x: pl.x, y: 0, z: pl.z, radius: 0.8, life: (p.dur ?? 5) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.n[0] = pl.x; f.n[1] = pl.z; f.n[2] = radius; f.n[3] = life; f.n[4] = 0;
    dropCloud(ctx, f, pl.x, pl.z);
    const s = fxSpec(f);
    s.groundOnly = false;
    s.status = 'poison'; s.statusPower = p.stacks ?? 1; s.statusDur = 5;
    STATUS_OVR.poisonCap = p.stackCap ?? 0;
    hitCircle(ctx, pl.x, pl.z, radius, s, null);
    STATUS_OVR.poisonCap = 0;
  },
};

/** One trail cloud (a regular 'miasmaCloud' + env 'poisonCloud', so fire still triggers gasExplosion). */
function dropCloud(ctx: SimCtx, trail: FxRt, x: number, z: number): void {
  const c = spawnChildFx(ctx, trail, { kind: 'miasmaCloud', beh: 'miasmaCloud', x, y: 0, z, radius: trail.n[2], life: trail.n[3], dmg: 0, hitEvery: 0, phase: 1 });
  if (!c) return;
  c.tickT = 0.1;
  trail.n[4]++;
  addDynamicEnv(ctx, 'poisonCloud', c.x, c.z, c.radius, c.life, c);
}

/** The trail: follows the player; drops a cloud every `drop` m walked while it lives. data[0] = clouds dropped,
 *  data[1] = metres since the last drop / drop (0..1). */
registerSpellFx('miasmaTrail', (ctx, f) => {
  const pl = ctx.player;
  const p = f.params;
  f.x = pl.x; f.z = pl.z;
  f.vx = pl.vx; f.vz = pl.vz;
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  const step = p?.drop ?? 1.2;
  const d = Math.hypot(pl.x - f.n[0], pl.z - f.n[1]);
  f.data[0] = f.n[4]; f.data[1] = Math.min(1, d / step);
  if (d >= step) { f.n[0] = pl.x; f.n[1] = pl.z; dropCloud(ctx, f, pl.x, pl.z); }
});

/** Lv4 merge: this cloud is absorbed by an older overlapping (> 30 %) cloud of the same spell. */
function tryMerge(ctx: SimCtx, f: FxRt): boolean {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (o === f || !o.alive || o.beh !== 'miasmaCloud' || o.spellId !== f.spellId || o.id > f.id || o.n[5] || f.n[5]) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    const minR = Math.min(o.radius, f.radius);
    // overlap depth along the centre line ≥ 30 % of the smaller cloud's diameter
    if (o.radius + f.radius - d < 0.6 * minR) continue;
    o.radius = Math.min(MERGE_MAX_R, Math.max(o.radius, f.radius) + 0.5);
    const remain = Math.min(MERGE_MAX_LIFE, (o.life - o.age) + (f.life - f.age));
    o.life = o.age + remain;
    o.data[1] += 1;
    ctx.events.push({ t: 'burst', kind: 'miasmaMerge', x: (o.x + f.x) / 2, y: gy(ctx, (o.x + f.x) / 2, (o.z + f.z) / 2) + 0.3, z: (o.z + f.z) / 2, radius: o.radius, elements: f.elements, power: 0.5 });
    f.n[4] = 1;                          // merged away: no expiry burst
    ctx.fx.kill(f);
    return true;
  }
  return false;
}

/** Lv5 expiry burst: enemies inside take burst × their stacks (Poison) and lose 30 % of their stacks. */
function burst(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  if (!p?.burst || f.n[4]) return;
  f.n[4] = 1;
  const e = ctx.enemies;
  ctx.events.push({ t: 'burst', kind: 'miasmaBurst', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, f.radius, QM);
  const s = fxSpec(f);
  s.groundOnly = false; s.noCrit = true;
  for (let j = 0; j < n; j++) {
    const i = QM[j];
    if (e.state[i] !== EnemyState.Alive || e.poisonN[i] <= 0) continue;
    const stacks = e.poisonN[i];
    e.poisonN[i] = Math.floor(stacks * BURST_KEEP);
    s.amount = p.burst * stacks;
    hitEnemy(ctx, i, s);
  }
}

registerSpellFx('miasmaCloud', (ctx, f) => {
  const p = f.params;
  const mini = f.n[5] > 0;
  f.power = envelope(f.age, f.life, 0.3, 0.6);
  // ---- drift: gale → weather wind; else 0.6 m/s toward the enemy centroid within 8 m (re-evaluated every 0.25 s)
  const env = ctx.env;
  if (env && env.weather === 'gale') { windDrift(ctx, V); f.n[0] = V.x; f.n[1] = V.z; }
  else if (!mini) {
    f.n[2] -= ctx.dt;
    if (f.n[2] <= 0) {
      f.n[2] += 0.25;
      const e = ctx.enemies;
      const n = queryCircle(ctx, f.x, f.z, 8, QM);
      let cx = 0, cz = 0, c = 0;
      for (let j = 0; j < n; j++) { const i = QM[j]; if (e.state[i] !== EnemyState.Alive) continue; cx += e.x[i]; cz += e.z[i]; c++; }
      f.n[0] = 0; f.n[1] = 0;
      if (c > 0) {
        const dx = cx / c - f.x, dz = cz / c - f.z, l = Math.hypot(dx, dz);
        if (l > 0.3) { const sp = p?.drift ?? 0.6; f.n[0] = dx / l * sp; f.n[1] = dz / l * sp; }
      }
    }
  }
  f.x += f.n[0] * ctx.dt; f.z += f.n[1] * ctx.dt;
  // ---- Lv5 pulse: every `pulse` s a ring r+1 adds +2 stacks
  if (p?.pulse && !mini) {
    f.n[3] += ctx.dt;
    f.data[0] = f.n[3] / p.pulse;
    if (f.n[3] >= p.pulse) {
      f.n[3] -= p.pulse;
      ctx.events.push({ t: 'burst', kind: 'miasmaPulse', x: f.x, y: gy(ctx, f.x, f.z) + 0.3, z: f.z, radius: f.radius + 1, elements: f.elements, power: 0.6 });
      const n = queryCircle(ctx, f.x, f.z, f.radius + 1, QM);
      STATUS_OVR.poisonCap = p.stackCap ?? 0;
      const prev = setStatusSource(statusSourceIndex(ctx, f.spellId));
      for (let j = 0; j < n; j++) applyStatus(ctx, QM[j], 'poison', PULSE_STACKS, 5, f.depth);
      setStatusSource(prev);
      STATUS_OVR.poisonCap = 0;
    }
  }
  if (f.age + ctx.dt >= f.life) burst(ctx, f);
  // ---- tick: +stacks inside
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += p?.tick ?? 0.5;
  const n = queryCircle(ctx, f.x, f.z, f.radius, QM);
  STATUS_OVR.poisonCap = p?.stackCap ?? 0;
  const prev = setStatusSource(statusSourceIndex(ctx, f.spellId));
  for (let j = 0; j < n; j++) applyStatus(ctx, QM[j], 'poison', p?.stacks ?? 1, 5, f.depth);
  setStatusSource(prev);
  STATUS_OVR.poisonCap = 0;
  if (p?.spores && CLOUD_HOOK.fn) CLOUD_HOOK.fn(ctx, f, QM, n);
  if (p?.merge && !mini) tryMerge(ctx, f);
});

// ---- Lv3 Contagion: enemies dying with ≥ 3 stacks (miasma-sourced) spawn a mini-cloud (cap 8 alive).
registerDeathRule('miasma', (ctx, i, cause, p) => {
  if (cause !== 'poison' || !p.contagion) return;
  const e = ctx.enemies;
  if (e.poisonN[i] < 3) return;
  const a = ctx.fx.active;
  let alive = 0;
  let parent: FxRt | null = null;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || o.beh !== 'miasmaCloud' || o.spellId !== 'miasma') continue;
    if (o.n[5]) alive++; else parent ??= o;
  }
  if (alive >= MINI_CAP) return;
  const x = e.x[i], z = e.z[i];
  const sp = { kind: 'miasmaMini', beh: 'miasmaCloud', x, y: 0, z, radius: MINI_R * CAST.area, life: MINI_LIFE, dmg: 0, hitEvery: 0, phase: 1 };
  const slot = ctx.spells.slots.find(s => s.id === 'miasma');
  const c = parent ? spawnChildFx(ctx, parent, sp) : slot ? spawnSpellFx(ctx, slot, { ...sp, owner: ctx.spells.slots.indexOf(slot) }) : null;
  if (!c) return;
  c.n[5] = 1;
  addDynamicEnv(ctx, 'poisonCloud', x, z, c.radius, c.life, c);
});

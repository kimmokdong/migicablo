// thunderRavens 뇌조 떼 (Lightning 60 / Dark 40, SPELL_DATABASE §3.2 #25) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R: the lightning parent is rapid). The doc's "persistent flock" becomes a flock
// RELEASED by a press for `life` s. Mana MID, cooldown long (가끔, `cd` 7 s): a flock lives 6 s, so a short cooldown
// would stack flocks into a permanent aura; one press per pack fight.
// ALL NUMBERS ARE PLACEHOLDERS.
// `ravens` ravens burst out along the aim and then circle the player (r3, 2.5 m up). Each raven DIVES every 0.8 s
// (gale: +20 % speed) on a target within 14 m of the player — Cursed > Raven-Marked > strongest; the first dive of each
// raven prefers targets within 45° of the aim — for `dmg` + Shock + RAVEN MARK (4 s). When 3 raven hits land on the
// same Marked enemy within 2 s it is STORMED: `storm` + Curse, chaining to 3 enemies within 5 m at 50 %.
// Blue / star night / eclipse: +1 raven. F2: 8 ravens; a raven kill spawns a temporary raven (6 s, max +4 per flock).
// F3: Stormed chains apply Raven Mark (cascade).
// fx 'thunderRaven': x,z (height n[Y_OFF]), dx,dz heading, radius 0.4, phase 0 circling / 1 diving / 2 returning;
//   data[0] = flock id (first raven's fx id), data[1] = 1 for a temporary raven. Chain events 'ravenStorm' (stormed chain).
//   Bursts 'ravenStorm' (r1.5 at the stormed enemy), 'ravenDive' (each dive hit, r0.6).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, chainReset, chainMark, nearestUnvisited, countFx, Q, type SpellBehaviour, registerSpellFx } from '../common';

const RANGE = 14, ORBIT_R = 3, DIVE_EVERY = 0.8, MARK_T = 4;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

export const thunderRavens: SpellBehaviour = {
  kind: 'thunderRavens',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const tod = ctx.world.environment?.timeOfDay;
    const n = (p.ravens ?? 6) + CAST.extra + (tod === 'blueNight' || tod === 'starNight' || tod === 'eclipse' ? 1 : 0);
    let flock = -1;
    for (let k = 0; k < n; k++) {
      const f = spawnSpellFx(ctx, slot, { kind: 'thunderRaven', x: pl.x + t.dx, y: 2.5, z: pl.z + t.dz, dx: t.dx, dz: t.dz, radius: 0.4, life: (p.life ?? 6) * CAST.dur, dmg: p.dmg, phase: 0 });
      if (!f) continue;
      if (flock < 0) flock = f.id;
      f.data[0] = flock; f.data[1] = 0;
      f.n[0] = 0.25 + k * (DIVE_EVERY / n);   // staggered first dives
      f.n[1] = k * Math.PI * 2 / n;           // orbit angle
      f.n[2] = 1;                             // first dive prefers the aim cone
      f.n[5] = t.dx; f.n[6] = t.dz;
      f.targetId = -1;
    }
  },
};

function pickTarget(ctx: SimCtx, f: FxRt): number {
  const e = statusColumns(ctx.enemies);
  const pl = ctx.player;
  const n = queryCircle(ctx, pl.x, pl.z, RANGE, Q);
  let best = -1, bs = -Infinity;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    let s = e.hp[i] / 1000;
    if (e.ravenT[i] > 0) s += 10;
    if (e.curseT[i] > 0) s += 20;
    if (f.n[2] === 1) {
      const dx = e.x[i] - pl.x, dz = e.z[i] - pl.z, l = Math.hypot(dx, dz);
      if (l > 1e-3 && (dx * f.n[5] + dz * f.n[6]) / l >= Math.SQRT1_2) s += 40;
    }
    s += (ctx.rng.combat.next() - 0.5) * 2;   // spread the flock a little
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

// 보스 한 마리에 여덟 마리의 공격과 표식 벼락이 집중된다. 주변 적에게 번지는 연쇄 피해는 유지한다.
function focusedDamage(ctx: SimCtx, i: number, amount: number): number {
  return ctx.enemies.flags[i] & EF.Boss ? amount * 0.5 : amount;
}

function storm(ctx: SimCtx, f: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies);
  const p = f.params;
  e.ravenN[i] = 0;
  ctx.events.push({ t: 'burst', kind: 'ravenStorm', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 1.5, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, focusedDamage(ctx, i, p?.storm ?? 60)));
  S.status = 'curse'; S.statusPower = 0.15; S.statusDur = 4; S.chain = true;
  hitEnemy(ctx, i, S);
  chainReset();
  chainMark(e.id[i]);
  let cur = i;
  const pts = [e.x[i], e.y[i] + 1, e.z[i]];
  for (let k = 0; k < 3; k++) {
    const nx = nearestUnvisited(ctx, e.x[cur], e.z[cur], 5);
    if (nx < 0) break;
    chainMark(e.id[nx]);
    pts.push(e.x[nx], e.y[nx] + 1, e.z[nx]);
    Object.assign(S, fxSpec(f, (p?.storm ?? 60) * 0.5));
    S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.chain = true; S.noCrit = true;
    hitEnemy(ctx, nx, S);
    if (p?.cascade && e.state[nx] === EnemyState.Alive) e.ravenT[nx] = MARK_T;
    cur = nx;
  }
  if (pts.length >= 6) ctx.events.push({ t: 'chain', kind: 'ravenStorm', points: pts, elements: f.elements, power: 1 });
}

function diveHit(ctx: SimCtx, f: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies);
  ctx.events.push({ t: 'burst', kind: 'ravenDive', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 0.6, elements: f.elements, power: 0.6 });
  Object.assign(S, fxSpec(f, focusedDamage(ctx, i, f.dmg)));
  S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.chain = true;
  // window of 2 s for the 3-hit Storm
  if (e.ravenW[i] < ctx.time - 2 || e.ravenT[i] <= 0) { e.ravenW[i] = ctx.time; e.ravenN[i] = 0; }
  const wasMarked = e.ravenT[i] > 0;
  hitEnemy(ctx, i, S);
  if (e.state[i] !== EnemyState.Alive) {
    // F2: a raven kill spawns a temporary raven
    const p = f.params;
    if (p?.spawn) {
      let extra = 0;
      for (const o of ctx.fx.active) if (o.alive && o.beh === 'thunderRaven' && o.data[0] === f.data[0] && o.data[1] === 1) extra++;
      if (extra < 4 && countFx(ctx, 'thunderRaven', f.spellId) < 24) {
        const r = spawnChildFx(ctx, f, { kind: 'thunderRaven', x: f.x, y: 2.5, z: f.z, dx: f.dx, dz: f.dz, radius: 0.4, life: 6, dmg: f.dmg, phase: 2 });
        if (r) { r.data[0] = f.data[0]; r.data[1] = 1; r.n[0] = DIVE_EVERY; r.n[1] = f.n[1] + 1; r.n[2] = 0; r.targetId = -1; }
      }
    }
    return;
  }
  e.ravenT[i] = MARK_T;
  if (wasMarked) e.ravenN[i]++;
  else e.ravenN[i] = 1;
  if (e.ravenN[i] >= 3) storm(ctx, f, i);
}

registerSpellFx('thunderRaven', (ctx, f) => {
  const pl = ctx.player;
  const e = ctx.enemies;
  const dt = ctx.dt;
  const spd = ctx.env?.weather === 'gale' ? 1.2 : 1;
  f.power = envelope(f.age, f.life, 0.2, 0.4);
  if (f.phase === 1) {
    const i = f.targetId >= 0 ? resolveEnemy(e as EnemyRt, f.targetId, f.targetIdx) : -1;
    if (i < 0 || e.state[i] !== EnemyState.Alive) { f.phase = 2; f.targetId = -1; return; }
    f.targetIdx = i;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
    const st = 22 * spd * dt;
    f.n[15] = Math.max(1, f.n[15] - 6 * dt);
    if (l <= st + e.radius[i]) { diveHit(ctx, f, i); f.phase = 2; f.targetId = -1; return; }
    f.dx = dx / l; f.dz = dz / l; f.x += f.dx * st; f.z += f.dz * st;
    return;
  }
  // circling / returning: fly to the orbit slot
  f.n[1] += dt * 1.6;
  const tx = pl.x + Math.sin(f.n[1]) * ORBIT_R, tz = pl.z + Math.cos(f.n[1]) * ORBIT_R;
  const dx = tx - f.x, dz = tz - f.z, l = Math.hypot(dx, dz);
  const st = Math.min(l, 16 * spd * dt);
  if (l > 1e-3) { f.dx = dx / l; f.dz = dz / l; f.x += f.dx * st; f.z += f.dz * st; }
  f.n[15] = Math.min(2.5, f.n[15] + 4 * dt);
  if (l < 1) f.phase = 0;
  f.n[0] -= dt * spd;
  if (f.n[0] > 0 || f.age + 0.5 > f.life) return;
  f.n[0] += DIVE_EVERY;
  const i = pickTarget(ctx, f);
  f.n[2] = 0;
  if (i < 0) return;
  f.targetId = e.id[i]; f.targetIdx = i; f.phase = 1;
});

// plasmaOrb 플라스마 구체 (Fire 50 / Lightning 50, SPELL_DATABASE §3.2 #13) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R: the lightning parent is rapid → its card carries "연사형 소실").
// Mana MID, cooldown short (자주, `cd` 3 s): one orb is the whole cast and it does its work in ~1–2 s, so the
// limiter is a short cooldown at a mid price — it replaces the fireball tap and the lightning rapid together.
// ALL NUMBERS ARE PLACEHOLDERS.
// An orb flies along the aim (`speed` m/s). On touching an enemy it BOUNCES: hit (`dmg` × charge + Burn + Shock),
// then heads for the nearest enemy within 8 m not hit in the last 0.3 s; with none in range it flies straight and
// bounces off walls / void edges (each wall bounce also counts). Every bounce CHARGES it (+8 % damage, +0.05 m radius),
// sparks an arc to one random enemy within 4 m (`arc` × the bounce damage) and touches the world (fire + lightning:
// brush ignites, puddles conduct). After `bounces` bounces (or its 4 s life) it OVERLOADS: r3.5, `over` + `overPer` ×
// bounces. Mana storm weather: +4 bounces.
// F2: 2 orbs (±12°); two orbs passing within 1.5 m exchange an arc and both gain +1 bounce (once per pair).
// F3: the Overload leaves a PLASMA POOL [G] r3 for 2.5 s (`poolDps`, Shock every 1 s).
// fx 'plasmaOrb': projectile at x,z (height 1), dx,dz heading, radius = current radius, data[0] = bounces done,
//   data[1] = charge 0..1 (bounces / max). n[0] = target enemy id (-1 none), n[1] = paired flag, n[2] = max bounces.
// fx 'plasmaPool' [G] r3. Bursts 'plasmaBounce' (each bounce, at the contact), 'plasmaOverload' (r3.5).
// Chain events 'plasmaArc' (spark arcs, orb-to-orb arcs).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { queryCircle, randomEnemy } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, rot, V, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const LIFE = 4, SEEK_R = 8, REHIT = 0.3;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const FIRE_LIGHTNING = { fire: 'fire', lightning: 'lightning' } as const;

export const plasmaOrb: SpellBehaviour = {
  kind: 'plasmaOrb',
  cast(ctx, slot, p, t) {
    const n = (p.count ?? 1) + Math.min(1, CAST.extra);
    const maxB = (p.bounces ?? 12) + (ctx.env?.weather === 'manaStorm' ? 4 : 0);
    for (let k = 0; k < n; k++) {
      const a = n === 1 ? 0 : (k / (n - 1) - 0.5) * 0.42;
      rot(t.dx, t.dz, a, V);
      const sp = (p.speed ?? 16) * CAST.speed;
      const f = spawnSpellFx(ctx, slot, { kind: 'plasmaOrb', x: ctx.player.x + V.x * 0.8, y: 1, z: ctx.player.z + V.z * 0.8, dx: V.x, dz: V.z, vx: V.x * sp, vz: V.z * sp, radius: 0.45, life: LIFE, dmg: p.dmg, phase: 1 });
      if (!f) continue;
      f.n[0] = k === 0 && t.idx >= 0 ? t.id : -1; f.n[2] = maxB; f.n[3] = 0;
    }
  },
};

function recentlyHit(f: FxRt, id: number, now: number): boolean {
  const n = Math.min(f.hitN, f.hitIds.length);
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id && now - f.hitTimes[k] < REHIT) return true;
  return false;
}
function remember(f: FxRt, id: number, now: number): void {
  const n = Math.min(f.hitN, f.hitIds.length);
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) { f.hitTimes[k] = now; return; }
  const s = f.hitN % f.hitIds.length; f.hitIds[s] = id; f.hitTimes[s] = now; f.hitN++;
}

function nextTarget(ctx: SimCtx, f: FxRt): number {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, SEEK_R, Q);
  let best = -1, bd = Infinity;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || recentlyHit(f, e.id[i], ctx.time)) continue;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

function charge(ctx: SimCtx, f: FxRt): void {
  f.data[0]++;
  f.radius = 0.45 + 0.05 * f.data[0];
  f.data[1] = Math.min(1, f.data[0] / Math.max(1, f.n[2]));
  worldReaction(ctx, f.x, f.z, 1, FIRE_LIGHTNING.fire, f.depth);
  worldReaction(ctx, f.x, f.z, 1, FIRE_LIGHTNING.lightning, f.depth);
  if (f.data[0] >= f.n[2]) overload(ctx, f);
}

function bounceOn(ctx: SimCtx, f: FxRt, i: number): void {
  const e = ctx.enemies;
  const p = f.params;
  remember(f, e.id[i], ctx.time);
  const amt = f.dmg * (1 + 0.08 * f.data[0]);
  ctx.events.push({ t: 'burst', kind: 'plasmaBounce', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: f.radius, elements: f.elements, power: f.data[1] });
  Object.assign(S, fxSpec(f, amt));
  S.status = 'burn'; S.statusPower = p?.burn ?? 5; S.statusDur = 3; S.status2 = 'shock'; S.status2Power = 1; S.status2Dur = 1.5;
  S.originX = f.x; S.originZ = f.z;
  hitEnemy(ctx, i, S);
  // spark arc to one random enemy within 4 m
  const j = randomEnemy(ctx, ctx.rng.combat, e.x[i], e.z[i], 4);
  if (j >= 0 && j !== i && e.state[j] === EnemyState.Alive) {
    ctx.events.push({ t: 'chain', kind: 'plasmaArc', points: [e.x[i], e.y[i] + 1, e.z[i], e.x[j], e.y[j] + 1, e.z[j]], elements: f.elements, power: 0.5 });
    Object.assign(S, fxSpec(f, amt * (p?.arc ?? 0.3)));
    S.chain = true; S.noCrit = true;
    hitEnemy(ctx, j, S);
  }
  charge(ctx, f);
}

function overload(ctx: SimCtx, f: FxRt): void {
  if (!f.alive || f.phase === 2) return;
  f.phase = 2;
  const p = f.params;
  const r = 3.5 * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'plasmaOverload', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: r, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, (p?.over ?? 40) + (p?.overPer ?? 5) * f.data[0]));
  S.status = 'burn'; S.statusPower = p?.burn ?? 5; S.statusDur = 3; S.originX = f.x; S.originZ = f.z; S.knock = 2;
  hitCircle(ctx, f.x, f.z, r, S, null);
  worldReaction(ctx, f.x, f.z, r, 'fire', f.depth);
  if (p?.pool && walkAt(ctx.world, f.x, f.z) === Walk.Open) {
    const pool = spawnChildFx(ctx, f, { kind: 'plasmaPool', x: f.x, y: 0.04, z: f.z, radius: 3 * CAST.area, life: 2.5 * CAST.dur, dmg: (p.poolDps ?? 25) * 0.25, phase: 1 });
    if (pool) { pool.tickT = 0.25; pool.n[0] = 0; }
  }
  ctx.fx.kill(f);
}

registerSpellFx('plasmaOrb', (ctx, f) => {
  if (f.phase === 2) return;
  const e = ctx.enemies as EnemyRt;
  f.n[Y_OFF] = 1;
  if (f.age + ctx.dt >= f.life) { overload(ctx, f); return; }
  // steer toward the current target
  let ti = f.n[0] >= 0 ? resolveEnemy(e, f.n[0], -1) : -1;
  if (ti >= 0 && e.state[ti] !== EnemyState.Alive) ti = -1;
  if (ti < 0) { f.n[0] = -1; const j = f.data[0] > 0 || f.age > 0.15 ? nextTarget(ctx, f) : -1; if (j >= 0) { ti = j; f.n[0] = e.id[j]; } }
  const sp = Math.hypot(f.vx, f.vz) || 16;
  if (ti >= 0) {
    const dx = e.x[ti] - f.x, dz = e.z[ti] - f.z, d = Math.hypot(dx, dz);
    if (d <= f.radius + e.radius[ti] + 0.1) { bounceOn(ctx, f, ti); f.n[0] = -1; if (!f.alive) return; }
    else if (d > 1e-4) { f.dx = dx / d; f.dz = dz / d; f.vx = f.dx * sp; f.vz = f.dz * sp; }
  }
  // move; walls / void edges reflect (counts as a bounce)
  const nx = f.x + f.vx * ctx.dt, nz = f.z + f.vz * ctx.dt;
  if (walkAt(ctx.world, nx, nz) !== Walk.Open) {
    const bx = walkAt(ctx.world, nx, f.z) !== Walk.Open, bz = walkAt(ctx.world, f.x, nz) !== Walk.Open;
    if (bx || !bz) f.vx = -f.vx;
    if (bz || !bx) f.vz = -f.vz;
    f.dx = f.vx / sp; f.dz = f.vz / sp;
    f.n[0] = -1;
    ctx.events.push({ t: 'burst', kind: 'plasmaBounce', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: f.radius, elements: f.elements, power: f.data[1] });
    charge(ctx, f);
    return;
  }
  f.x = nx; f.z = nz;
  f.power = 0.6 + 0.4 * f.data[1];
  // F2: two orbs of this spell passing within 1.5 m exchange an arc (+1 bounce each, once per orb)
  if (f.params?.pair && f.n[1] === 0) {
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (o === f || !o.alive || o.beh !== 'plasmaOrb' || o.spellId !== f.spellId || o.n[1] !== 0 || o.phase === 2) continue;
      if (Math.hypot(o.x - f.x, o.z - f.z) > 1.5) continue;
      f.n[1] = 1; o.n[1] = 1; f.n[2]++; o.n[2]++;
      ctx.events.push({ t: 'chain', kind: 'plasmaArc', points: [f.x, f.y, f.z, o.x, o.y, o.z], elements: f.elements, power: 1 });
      break;
    }
  }
});

registerSpellFx('plasmaPool', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.4);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.25;
  f.n[0] += 0.25;
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.noCrit = true;
  if (f.n[0] >= 1) { f.n[0] -= 1; S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.2; }
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

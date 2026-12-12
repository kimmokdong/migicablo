// abyssGate 심연의 문 (Water 50 / Dark 50, SPELL_DATABASE §3.2 #19) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens the gates for `life` s; the cooldown starts when Gate A closes
// (anchor 'abyssGateA'). Mana MID: control that pays off only together with the player's other zones.
// ALL NUMBERS ARE PLACEHOLDERS.
// GATE A (intake) opens at the cursor (r2.5, rain +0.5). A dark current (r`current`, `pull` m/s) drags non-elites in;
// a non-elite, non-boss enemy touching A is TELEPORTED to GATE B: `dmg` + Wet + Curse + Disoriented (−50 % speed 1 s).
// Cap `cap` teleports per cast (dimensional rift +50 %). Elites in the current are only slowed (30 %) and Cursed.
// GATE B (outfall) is re-chosen every 1 s (dimensional rift: a random hazard / point every 1.5 s): (1) inside one of the
// player's own damage zones (any live player-spell fx with radius ≥ 2 m that is not a projectile, ≥ 6 m from A);
// (never within 5 m of the player); (2) else a world hazard (poison cloud / puddle / heat vent) within 16 m of the player; (3) else the densest pack
// ≥ 12 m from A within 20 m of the player; (4) else 10 m beyond A along the aim.
// F2: B throws arrivals 4 m in a random direction; enemies they land on take `collide`. F3: when the gates close, B
// erupts an ABYSSAL GEYSER r4: `geyser` × teleported (cap 300).
// fx 'abyssGateA' (anchor): x,z, radius = intake r, length = current r; data[0] = teleports so far.
// fx 'abyssGateB': x,z, radius 2; data[0] = B choice (1 zone, 2 hazard, 3 pack, 4 fallback). Both phase 1.
// Chain events 'abyssTeleport' (A → B, one per teleported enemy). Bursts 'abyssArrive' (r1.5 at B per arrival),
// 'abyssGeyser' (r4).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, fxById, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const QB = new Int32Array(64);
const HAZARDS = new Set(['poisonCloud', 'puddle', 'heatVent']);

export const abyssGate: SpellBehaviour = {
  kind: 'abyssGate',
  cast(ctx, slot, p, t) {
    const life = (p.life ?? 5) * CAST.dur;
    const r = (2.5 + (ctx.env?.weather === 'rain' ? 0.5 : 0)) * CAST.area;
    const a = spawnSpellFx(ctx, slot, { kind: 'abyssGateA', x: t.x, y: 0.05, z: t.z, dx: t.dx, dz: t.dz, radius: r, length: (p.current ?? 4) * CAST.area, life, dmg: p.dmg, phase: 1 });
    if (!a) return;
    const b = spawnChildFx(ctx, a, { kind: 'abyssGateB', x: t.x + t.dx * 10, y: 0.05, z: t.z + t.dz * 10, radius: 2, life, dmg: 0, phase: 1 });
    a.n[0] = b ? b.id : -1; a.n[1] = 0; a.n[2] = 0;
    if (b) placeB(ctx, a, b);
    worldReaction(ctx, t.x, t.z, r, 'water', 0);
  },
};

function placeB(ctx: SimCtx, a: FxRt, b: FxRt): void {
  const pl = ctx.player;
  const ok = (x: number, z: number) => walkAt(ctx.world, x, z) === Walk.Open && Math.hypot(x - a.x, z - a.z) >= 6 && Math.hypot(x - pl.x, z - pl.z) >= 5;
  if (ctx.env?.weather === 'dimensionalRift') {
    const ang = ctx.rng.combat.next() * Math.PI * 2, d = 8 + ctx.rng.combat.next() * 8;
    const x = pl.x + Math.sin(ang) * d, z = pl.z + Math.cos(ang) * d;
    if (ok(x, z)) { b.x = x; b.z = z; b.data[0] = 4; return; }
  }
  // (1) the player's own damage zones
  let best: FxRt | null = null;
  const act = ctx.fx.active;
  for (let k = 0; k < act.length; k++) {
    const o = act[k];
    if (!o.alive || o.hostile || o.owner < 0 || o.spellId === a.spellId || o.radius < 2 || o.vx !== 0 || o.vz !== 0) continue;
    if (o.life - o.age < 1 || !ok(o.x, o.z) || Math.hypot(o.x - pl.x, o.z - pl.z) > 20) continue;
    if (!best || o.radius > best.radius) best = o;
  }
  if (best) { b.x = best.x; b.z = best.z; b.data[0] = 1; return; }
  // (2) a world hazard
  for (const o of ctx.env.objs) {
    if (!o.alive || !HAZARDS.has(o.kind) || Math.hypot(o.x - pl.x, o.z - pl.z) > 16 || !ok(o.x, o.z)) continue;
    b.x = o.x; b.z = o.z; b.data[0] = 2; return;
  }
  // (3) the densest pack far from A
  if (densestPoint(ctx, pl.x, pl.z, 20, 3, DP) > 0 && Math.hypot(DP.x - a.x, DP.z - a.z) >= 12 && ok(DP.x, DP.z)) { b.x = DP.x; b.z = DP.z; b.data[0] = 3; return; }
  // (4) beyond A along the aim
  const x = a.x + a.dx * 10, z = a.z + a.dz * 10;
  if (walkAt(ctx.world, x, z) === Walk.Open) { b.x = x; b.z = z; } else { b.x = pl.x - a.dx * 6; b.z = pl.z - a.dz * 6; }
  b.data[0] = 4;
}

function teleport(ctx: SimCtx, a: FxRt, b: FxRt, i: number): void {
  const e = ctx.enemies;
  const p = a.params;
  const fx = e.x[i], fz = e.z[i];
  let x = b.x + (ctx.rng.combat.next() - 0.5), z = b.z + (ctx.rng.combat.next() - 0.5);
  if (p?.throw) {
    const ang = ctx.rng.combat.next() * Math.PI * 2;
    const tx = b.x + Math.sin(ang) * 4, tz = b.z + Math.cos(ang) * 4;
    if (walkAt(ctx.world, tx, tz) === Walk.Open) { x = tx; z = tz; }
  }
  e.x[i] = x; e.z[i] = z;
  ctx.events.push({ t: 'chain', kind: 'abyssTeleport', points: [fx, e.y[i] + 1, fz, x, e.y[i] + 1, z], elements: a.elements, power: 1 });
  ctx.events.push({ t: 'burst', kind: 'abyssArrive', x, y: gy(ctx, x, z) + 0.5, z, radius: 1.5, elements: a.elements, power: 0.7 });
  Object.assign(S, fxSpec(a));
  S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.status2 = 'curse'; S.status2Power = 0.15; S.status2Dur = 3;
  S.originX = x; S.originZ = z;
  hitEnemy(ctx, i, S);
  applyStatus(ctx, i, 'slow', 0.5, 1, a.depth);
  if (p?.throw) {
    const n = queryCircle(ctx, x, z, 1.2, QB);
    Object.assign(S, fxSpec(a, p.collide ?? 20));
    S.noCrit = true; S.originX = x; S.originZ = z; S.knock = 2;
    for (let j = 0; j < n; j++) if (QB[j] !== i) hitEnemy(ctx, QB[j], S);
  }
  a.data[0]++;
}

registerSpellFx('abyssGateA', (ctx, a) => {
  const p = a.params;
  a.power = envelope(a.age, a.life, 0.3, 0.4);
  const b = fxById(ctx, a.n[0]);
  if (a.age + ctx.dt >= a.life) {
    if (a.n[2] === 0 && b && p?.geyser && a.data[0] > 0) {
      a.n[2] = 1;
      const amt = Math.min(300, p.geyser * a.data[0]);
      ctx.events.push({ t: 'burst', kind: 'abyssGeyser', x: b.x, y: gy(ctx, b.x, b.z) + 0.3, z: b.z, radius: 4, elements: a.elements, power: 1 });
      Object.assign(S, fxSpec(a, amt));
      S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.originX = b.x; S.originZ = b.z; S.knock = 3;
      hitCircle(ctx, b.x, b.z, 4 * CAST.area, S, null);
      worldReaction(ctx, b.x, b.z, 4, 'water', a.depth);
    }
    a.n[2] = 1;
    return;
  }
  if (!b) return;
  // B relocation
  a.n[1] -= ctx.dt;
  if (a.n[1] <= 0) { a.n[1] = ctx.env?.weather === 'dimensionalRift' ? 1.5 : 1; placeB(ctx, a, b); }
  const cap = Math.round((p?.cap ?? 12) * (ctx.env?.weather === 'dimensionalRift' ? 1.5 : 1));
  const e = ctx.enemies;
  const n = queryCircle(ctx, a.x, a.z, a.length, Q);
  const tick = (ctx.tick & 7) === 0;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const special = e.elite[i] > 0 || (e.flags[i] & EF.Boss) !== 0;
    if (special) {
      if (tick) { applyStatus(ctx, i, 'slow', 0.3, 0.4, a.depth); applyStatus(ctx, i, 'curse', 0.15, 2, a.depth); }
      // fifth pass (`bigCurrent`): what the gate cannot swallow (boss / elite) is crushed by the current inside the
      // intake — bigCurrent × dmg per second (before: 0 damage to them, the spell's whole payoff was the teleport)
      if (p?.bigCurrent && (ctx.tick + i) % 30 === 0 && Math.hypot(e.x[i] - a.x, e.z[i] - a.z) <= a.radius + e.radius[i]) {
        Object.assign(S, fxSpec(a, a.dmg * p.bigCurrent * 0.5)); S.noCrit = true; S.originX = a.x; S.originZ = a.z;
        hitEnemy(ctx, i, S);
      }
      continue;
    }
    const d = Math.hypot(e.x[i] - a.x, e.z[i] - a.z);
    if (d <= a.radius && a.data[0] < cap) teleport(ctx, a, b, i);
    else applyPull(ctx, i, a.x, a.z, p?.pull ?? 3, 0.15);
  }
});

registerSpellFx('abyssGateB', (_ctx, b) => { b.power = envelope(b.age, b.life, 0.3, 0.4); });

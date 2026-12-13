// abyssGate 심연의 문 (Water 50 / Dark 50, SPELL_DATABASE §3.2 #19) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens the gates for `life` s; the cooldown starts when Gate A closes
// (anchor 'abyssGateA'). Mana MID: control that pays off only together with the player's other zones.
// ALL NUMBERS ARE PLACEHOLDERS.
// GATE A (intake) opens at the cursor (r2.5, rain +0.5). A dark current (r`current`, `pull` m/s) drags non-elites in;
// a non-elite, non-boss enemy touching A is TELEPORTED to GATE B: `dmg` + Wet + Curse + Disoriented (−50 % speed 1 s).
// Cap `cap` teleports per cast (dimensional rift +50 %). Elites in the current are only slowed (30 %) and Cursed.
// 출구는 한 번 결정한다. 내 피해 지대, 위험 지대, 멀리 있는 적 무리, 전방을 순서대로 찾는다.
// 차원 균열이나 통행 불가 지형에서만 출구를 옮긴다. 운반 수에 따라 출구의 수압과 종료 피해가 커진다.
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
    a.n[0] = b ? b.id : -1; a.n[1] = 1.5; a.n[2] = 0; a.n[3] = CAST.area;
    if (!b) { ctx.fx.kill(a); return; }
    placeB(ctx, a, b);
    a.data[1] = b.x; a.data[2] = b.z;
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
  // 같은 화면 안에 입·출구가 보이도록 조준 방향 옆의 열린 지점을 먼저 찾는다.
  for (const angle of [Math.PI / 2, -Math.PI / 2, 0, Math.PI, 0.75, -0.75]) {
    const cs = Math.cos(angle), sn = Math.sin(angle);
    const x = a.x + (a.dx * cs + a.dz * sn) * 8, z = a.z + (a.dz * cs - a.dx * sn) * 8;
    if (ok(x, z)) { b.x = x; b.z = z; break; }
  }
  b.data[0] = 4;
}

function teleport(ctx: SimCtx, a: FxRt, b: FxRt, i: number): void {
  const e = ctx.enemies;
  const p = a.params;
  const fx = e.x[i], fz = e.z[i];
  let x = b.x + (ctx.rng.combat.next() - 0.5), z = b.z + (ctx.rng.combat.next() - 0.5);
  if (p?.throw) {
    const ang = ctx.rng.combat.next() * Math.PI * 2;
    const dist = 2 + 1.6 * Math.min(1, a.data[0] / (p.cap ?? 12));
    const tx = b.x + Math.sin(ang) * dist, tz = b.z + Math.cos(ang) * dist;
    if (walkAt(ctx.world, tx, tz) === Walk.Open && Math.hypot(tx - a.x, tz - a.z) > a.radius + 1) { x = tx; z = tz; }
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
    // 방출 시 보이는 물보라와 같은 반경 안에 있는 적에게 충돌 피해를 준다.
    const n = queryCircle(ctx, x, z, 1.5, QB);
    Object.assign(S, fxSpec(a, p.collide ?? 20));
    S.noCrit = true; S.originX = x; S.originZ = z; S.knock = 2;
    for (let j = 0; j < n; j++) if (QB[j] !== i) hitEnemy(ctx, QB[j], S);
  }
  a.data[0]++;
  b.data[1] = a.data[0] / (p?.cap ?? 12);
}

registerSpellFx('abyssGateA', (ctx, a) => {
  const p = a.params;
  a.power = envelope(a.age, a.life, 0.3, 0.4);
  const b = fxById(ctx, a.n[0]);
  if (a.age + ctx.dt >= a.life) {
    if (a.n[2] === 0 && b && p?.geyser && a.data[0] > 0) {
      a.n[2] = 1;
      const pressure = Math.min(1, a.data[0] / (p.cap ?? 12));
      const amt = p.geyser * (0.25 + 1.25 * pressure);
      const radius = (3.4 + 1.6 * pressure) * a.n[3];
      ctx.events.push({ t: 'burst', kind: 'abyssGeyser', x: b.x, y: gy(ctx, b.x, b.z) + 0.3, z: b.z, radius, elements: a.elements, power: 0.5 + pressure });
      Object.assign(S, fxSpec(a, amt));
      S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.originX = b.x; S.originZ = b.z; S.knock = 3;
      hitCircle(ctx, b.x, b.z, radius, S, null);
      worldReaction(ctx, b.x, b.z, radius, 'water', a.depth);
    }
    a.n[2] = 1;
    return;
  }
  if (!b) return;
  // B relocation
  a.n[1] -= ctx.dt;
  if (a.n[1] <= 0 && (ctx.env?.weather === 'dimensionalRift' || walkAt(ctx.world, b.x, b.z) !== Walk.Open)) {
    a.n[1] = 1.5;
    placeB(ctx, a, b);
    a.data[1] = b.x; a.data[2] = b.z;
  }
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

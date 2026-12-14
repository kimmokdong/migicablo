// venomHurricane 맹독 허리케인 (Poison 60 / Wind 40, SPELL_DATABASE §3.1 #10) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index "spiral arms around the player"): one press starts a hurricane centred on the
// player for `life` s (anchor 'venomHurricane'; cooldown after). Mana MID: a no-aim self effect pays the no-aim tax
// (§0.6 rule 4) and neither parent is rapid. ALL NUMBERS ARE PLACEHOLDERS.
// `arms` curved gas ARMS (4-segment spirals from r2 to r12, width `armW`) rotate around the player at `spin` °/s. An
// enemy crossed by an arm (once per arm per 0.6 s) takes dmg (+25% per prior Poison stack, max +200%) + `stacks` Poison (cap 12) and is shoved 2 m along the
// rotation (they pile up between arms). The EYE (r2) is calm. Poison clouds within r12 (world or spell, not its own)
// are sucked in: +0.5 m arm width each (cap +2 m). Wind + poison world reactions along the arms every 0.5 s.
// F1: 3 arms, 90 °/s, 6 s. F2: 4 arms, 110 °/s; an enemy crossed again within 1.2 s is lifted (Airborne 0.5 s).
// F3: 8 s; at the end the arms DISPERSE into lines of poison clouds (world 'poisonCloud' objects, 8 s; fire ignites).
// (§3.1 "fire hitting an arm detonates that segment" is left to the world's own poison-cloud rule on the F3 clouds.)
// fx 'venomHurricane' (anchor): x,z = player, radius 12; data[0] = rotation (rad), data[1] = extra arm width (m),
//   data[2] = arm count. fx 'venomArm': x,z = arm midpoint, data[0] = the arm's base angle, data[1..10] = the 5 polyline
//   points (x,z pairs, absolute), radius = half width. Burst 'hurricaneDisperse'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { fxCanHit } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, STATUS_OVR } from '../../statuses';
import { queryCapsule } from '../../spatial';
import { spawnCloud, worldReactionLine } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, registerSpellFx, gy } from '../common';

const R0 = 2, R1 = 12, SEGS = 4, CURL = 1.2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QA = new Int32Array(1024);
const LAST = new Map<number, number>();     // enemy id → last arm hit time (F2 lift), pruned per cast

export const venomHurricane: SpellBehaviour = {
  kind: 'venomHurricane',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const hub = spawnSpellFx(ctx, slot, { kind: 'venomHurricane', x: pl.x, y: 0, z: pl.z, radius: R1, life: (p.life ?? 6) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (!hub) return;
    const n = p.arms ?? 3;
    hub.data[0] = 0; hub.data[1] = 0; hub.data[2] = n; hub.tickT = 0.5;
    LAST.clear();
    for (let k = 0; k < n; k++) {
      const a = spawnChildFx(ctx, hub, { kind: 'venomArm', x: pl.x, y: 0.5, z: pl.z, radius: (p.armW ?? 2) * CAST.area * 0.5, life: hub.life, dmg: p.dmg, phase: 1, hitEvery: 0.6 });
      if (a) { a.targetId = hub.id; a.data[0] = k * (Math.PI * 2 / n); }
    }
  },
};

function hubOf(ctx: SimCtx, f: FxRt): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].id === f.targetId) return a[k];
  return null;
}

/** Writes the arm polyline (5 points) into data[1..10]. */
function layout(arm: FxRt, hub: FxRt): void {
  const w = ctx_wind(hub);
  for (let s = 0; s <= SEGS; s++) {
    const u = s / SEGS;
    const r = R0 + (R1 + w - R0) * u;
    const a = hub.data[0] + arm.data[0] + CURL * u;
    arm.data[1 + s * 2] = hub.x + Math.sin(a) * r;
    arm.data[2 + s * 2] = hub.z + Math.cos(a) * r;
  }
  arm.x = arm.data[5]; arm.z = arm.data[6];
}
function ctx_wind(hub: FxRt): number { return hub.n[5]; }

function disperse(ctx: SimCtx, hub: FxRt): void {
  ctx.events.push({ t: 'burst', kind: 'hurricaneDisperse', x: hub.x, y: gy(ctx, hub.x, hub.z) + 1, z: hub.z, radius: R1, elements: hub.elements, power: 1 });
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const arm = a[k];
    if (!arm.alive || arm.kind !== 'venomArm' || arm.targetId !== hub.id) continue;
    for (const s of [1, 2, 3]) spawnCloud(ctx, arm.data[1 + s * 2], arm.data[2 + s * 2], 1.6, 8);
  }
}

registerSpellFx('venomHurricane', (ctx, hub) => {
  const p = hub.params;
  const pl = ctx.player;
  hub.x = pl.x; hub.z = pl.z;
  hub.power = envelope(hub.age, hub.life, 0.3, 0.4);
  hub.n[5] = ctx.env?.weather === 'gale' ? 3 : 0;
  hub.data[0] += (p?.spin ?? 90) * Math.PI / 180 * ctx.dt;
  if (hub.age + ctx.dt >= hub.life) { if (p?.disperse && hub.n[6] === 0) { hub.n[6] = 1; disperse(ctx, hub); } return; }
  // absorb poison clouds within r12 (not this spell's own)
  if ((ctx.tick & 15) === 0 && hub.data[1] < 2) {
    for (const o of ctx.env.objs) {
      if (!o.alive || o.kind !== 'poisonCloud' || o.consumed > 0 || hub.data[1] >= 2) continue;
      if (o.fx && o.fx.spellId === hub.spellId) continue;
      if (Math.hypot(o.x - hub.x, o.z - hub.z) > R1) continue;
      if (o.dynamic) { if (o.fx) ctx.fx.kill(o.fx); o.alive = false; } else o.consumed = 20;
      hub.data[1] = Math.min(2, hub.data[1] + 0.5);
    }
  }
});

registerSpellFx('venomArm', (ctx, arm) => {
  const hub = hubOf(ctx, arm);
  if (!hub) { ctx.fx.kill(arm); return; }
  const p = arm.params;
  arm.power = hub.power;
  arm.radius = ((p?.armW ?? 2) * CAST.area + hub.data[1] + (ctx.env?.weather === 'fog' ? 1 : 0)) * 0.5;
  layout(arm, hub);
  const e = statusColumns(ctx.enemies);
  const sign = 1;
  const stacks = Math.max(1, (p?.stacks ?? 2) - (ctx.env?.weather === 'rain' ? 1 : 0));
  STATUS_OVR.poisonCap = 12;
  for (let s = 0; s < SEGS; s++) {
    const x0 = arm.data[1 + s * 2], z0 = arm.data[2 + s * 2], x1 = arm.data[3 + s * 2], z1 = arm.data[4 + s * 2];
    const n = queryCapsule(ctx, x0, z0, x1, z1, arm.radius, QA);
    for (let j = 0; j < n; j++) {
      const i = QA[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const rx = e.x[i] - hub.x, rz = e.z[i] - hub.z, rl = Math.hypot(rx, rz);
      if (rl < R0 || !fxCanHit(arm, e.id[i], ctx.time)) continue;
      // 새로 진입한 적은 여러 번 휩쓸어야 하고, 이미 중독된 적에게는 최대 3배까지 강해진다.
      const potency = 1 + Math.min(8, e.poisonN[i]) * 0.25;
      Object.assign(S, fxSpec(arm, arm.dmg * potency));
      S.status = 'poison'; S.statusPower = stacks; S.statusDur = 5;
      S.knock = 4; S.knockX = sign * rz / rl; S.knockZ = -sign * rx / rl; S.originX = hub.x; S.originZ = hub.z;
      hitEnemy(ctx, i, S);
      if (p?.lift && e.state[i] === EnemyState.Alive) {
        const last = LAST.get(e.id[i]);
        if (last !== undefined && ctx.time - last <= 1.2) applyStatus(ctx, i, 'airborne', 1, 0.5, arm.depth);
        LAST.set(e.id[i], ctx.time);
      }
    }
  }
  STATUS_OVR.poisonCap = 0;
  arm.tickT -= ctx.dt;
  if (arm.tickT <= 0) {
    arm.tickT += 0.5;
    worldReactionLine(ctx, arm.data[1], arm.data[2], arm.data[9], arm.data[10], arm.radius, 'wind', arm.depth);
    worldReactionLine(ctx, arm.data[1], arm.data[2], arm.data[9], arm.data[10], arm.radius, 'poison', arm.depth);
  }
});

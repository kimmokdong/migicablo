// fungalColony 독버섯 군락 (Poison 70 / Earth 30, SPELL_DATABASE §3.2 #26) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press seeds a colony that lives `life` s; the cooldown starts when the
// colony dies (anchor 'fungalColony'). Every mushroom dies with its colony, so self-replication can never make it
// permanent. Mana MID: a slow-ramping area-denial field.
// ALL NUMBERS ARE PLACEHOLDERS.
// Seeds `seeds` mushrooms: at the cursor and at the densest packs within 6 m of it. MUSHROOM r0.8 (corrosive tile
// +1 m puff), max 18 per spell. Soft obstacle: enemies inside r0.8 move at −50 %. PUFF (a ground enemy within r1.5;
// per-mushroom cooldown 1 s): r2.5 (fog +0.5), `dmg` + 3 Poison stacks (floating enemies above 2.5 m are not
// reached — floating enemies are skipped unless Grounded). A puff has `sprout` chance (rain 40 %) to SPROUT a new
// mushroom 3–4 m away. An enemy dying with ≥ 5 Poison stacks within r3 of a mushroom also sprouts one. Heat wave:
// colony life −30 %.
// F2: MYCELIUM — mushrooms within 5 m are linked; a puff triggers linked mushrooms 0.2 s later (cascade cap 6).
// F3: mushrooms BURST when the colony ends: r3, 3 × stacks of each enemy inside (cap 60 each).
// fx 'fungalColony' (anchor): x,z = seed point, radius 0 (logic only; render may skip). fx 'fungalMushroom': x,z r0.8,
//   phase 1; data[0] = colony fx id; data[1] = puff cooldown 0..1 (1 = just puffed). Mycelium links are implicit
//   (render may draw threads between mushrooms of one colony within 5 m when params.mycelium).
//   Bursts 'fungalPuff' (r2.5), 'fungalSprout' (r0.8), 'fungalBurst' (r3).
import { spreadPower } from '../../../data/spellTraits';
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, registerDeathWatch } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, countFx, fxById, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const MAX = 18, PUFF_R = 2.5, TRIGGER_R = 1.5, LINK_R = 5;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
// 보스의 큰 몸체가 군락을 덮어도 포자 직접 피해는 0.5초마다 한 번만 적용한다.
const nextBossPuff = new WeakMap<SimCtx, number>();

export const fungalColony: SpellBehaviour = {
  kind: 'fungalColony',
  cast(ctx, slot, p, t) {
    const life = (p.life ?? 12) * CAST.dur * (ctx.env?.weather === 'heatWave' ? 0.7 : 1);
    const c = spawnSpellFx(ctx, slot, { kind: 'fungalColony', x: t.x, y: 0, z: t.z, radius: 0, life, dmg: p.dmg, phase: 1 });
    if (!c) return;
    const pts: Array<[number, number]> = [[t.x, t.z]];
    for (let k = 0; k < 6 && pts.length < (p.seeds ?? 3); k++) {
      const a = k * 2.1, ox = t.x + Math.sin(a) * 4, oz = t.z + Math.cos(a) * 4;
      let x = ox, z = oz;
      if (densestPoint(ctx, ox, oz, 3, 2.5, DP) > 0) { x = DP.x; z = DP.z; }
      if (Math.hypot(x - t.x, z - t.z) > 6 || pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.5)) continue;
      pts.push([x, z]);
    }
    for (const [x, z] of pts) sprout(ctx, c, x, z);
  },
};

function sprout(ctx: SimCtx, colony: FxRt, x: number, z: number): FxRt | null {
  if (walkAt(ctx.world, x, z) !== Walk.Open || countFx(ctx, 'fungalMushroom', colony.spellId) >= MAX) return null;
  const left = colony.life - colony.age;
  if (left < 0.5) return null;
  const m = spawnChildFx(ctx, colony, { kind: 'fungalMushroom', x, y: 0, z, radius: 0.8, life: left, dmg: colony.dmg, phase: 1 });
  if (!m) return null;
  m.data[0] = colony.id; m.n[0] = 0; m.n[1] = -1; m.n[2] = 0;
  let corr = false;
  for (const o of ctx.env.objs) if (o.alive && o.kind === 'poisonCloud' && Math.hypot(o.x - x, o.z - z) <= o.r) { corr = true; break; }
  m.n[3] = corr ? 1 : 0;
  ctx.events.push({ t: 'burst', kind: 'fungalSprout', x, y: gy(ctx, x, z), z, radius: 0.8, elements: colony.elements, power: 0.6 });
  return m;
}

function puff(ctx: SimCtx, m: FxRt, cascade: number): void {
  const p = m.params;
  const e = statusColumns(ctx.enemies);
  m.n[0] = 1;                                   // cooldown
  // 포자는 넓이 기준으로 확장한다. 독구름·안개의 고정 거리 보너스는 한 번만 더한다.
  const r = PUFF_R * Math.sqrt(1 + ctx.mods.area) + (m.n[3] ? 1 : 0) + (ctx.env?.weather === 'fog' ? 0.5 : 0);
  ctx.events.push({ t: 'burst', kind: 'fungalPuff', x: m.x, y: gy(ctx, m.x, m.z) + 0.6, z: m.z, radius: r, elements: m.elements, power: 0.8 });
  const n = queryCircle(ctx, m.x, m.z, r, Q2);
  Object.assign(S, fxSpec(m));
  S.status = 'poison'; S.statusPower = 3; S.statusDur = 5; S.originX = m.x; S.originZ = m.z;
  for (let j = 0; j < n; j++) {
    const i = Q2[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (hovers(e, i) && e.groundedT[i] <= 0) continue;
    if (e.flags[i] & EF.Boss) {
      if (ctx.tick < (nextBossPuff.get(ctx) ?? 0)) continue;
      nextBossPuff.set(ctx, ctx.tick + Math.round(0.5 / ctx.dt));
    }
    hitEnemy(ctx, i, S);
  }
  // sprout chance
  const chance = (ctx.env?.weather === 'rain' ? 0.4 : (p?.sprout ?? 0.25)) + 0.15 * spreadPower(ctx.mods.chains);
  if (ctx.rng.combat.next() < chance) {
    const colony = fxById(ctx, m.data[0]);
    if (colony) {
      const a = ctx.rng.combat.next() * Math.PI * 2, d = 3 + ctx.rng.combat.next();
      sprout(ctx, colony, m.x + Math.sin(a) * d, m.z + Math.cos(a) * d);
    }
  }
  // F2 mycelium cascade
  if (p?.mycelium && cascade < 6) {
    for (const o of ctx.fx.active) {
      if (o === m || !o.alive || o.beh !== 'fungalMushroom' || o.data[0] !== m.data[0] || o.n[0] > 0 || o.n[1] >= 0) continue;
      if (Math.hypot(o.x - m.x, o.z - m.z) > LINK_R) continue;
      o.n[1] = 0.2; o.n[2] = cascade + 1;
    }
  }
}

registerSpellFx('fungalColony', (ctx, c) => { c.power = envelope(c.age, c.life, 0.2, 0.4); });

registerSpellFx('fungalMushroom', (ctx, m) => {
  const p = m.params;
  m.power = envelope(m.age, m.life, 0.3, 0.3);
  const e = statusColumns(ctx.enemies);
  if (m.age + ctx.dt >= m.life) {
    if (p?.burst && m.n[4] === 0) {
      m.n[4] = 1;
      ctx.events.push({ t: 'burst', kind: 'fungalBurst', x: m.x, y: gy(ctx, m.x, m.z) + 0.5, z: m.z, radius: 3, elements: m.elements, power: 1 });
      const n = queryCircle(ctx, m.x, m.z, 3, Q2);
      for (let j = 0; j < n; j++) {
        const i = Q2[j];
        if (e.state[i] !== EnemyState.Alive || e.poisonN[i] <= 0) continue;
        Object.assign(S, fxSpec(m, Math.min(60, 3 * e.poisonN[i])));
        S.noCrit = true; S.originX = m.x; S.originZ = m.z;
        hitEnemy(ctx, i, S);
      }
    }
    return;
  }
  if (m.n[0] > 0) m.n[0] = Math.max(0, m.n[0] - ctx.dt);
  m.data[1] = m.n[0];
  // linked trigger pending
  if (m.n[1] >= 0) { m.n[1] -= ctx.dt; if (m.n[1] < 0) { m.n[1] = -1; puff(ctx, m, m.n[2]); } return; }
  const n = queryCircle(ctx, m.x, m.z, TRIGGER_R, Q);
  let trig = false;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const d = Math.hypot(e.x[i] - m.x, e.z[i] - m.z);
    if (d < m.radius + e.radius[i] && (ctx.tick + i) % 10 === 0) applyStatus(ctx, i, 'slow', 0.5, 0.25, m.depth);
    if (hovers(e, i) && e.groundedT[i] <= 0) continue;
    trig = true;
  }
  if (trig && m.n[0] <= 0) puff(ctx, m, 0);
});

// poisoned deaths near a mushroom sprout one
registerDeathWatch((ctx, i) => {
  const e = statusColumns(ctx.enemies);
  if (e.poisonN[i] < 5) return;
  const x = e.x[i], z = e.z[i];
  for (const o of ctx.fx.active) {
    if (!o.alive || o.beh !== 'fungalMushroom' || Math.hypot(o.x - x, o.z - z) > 3 + spreadPower(ctx.mods.chains)) continue;
    const colony = fxById(ctx, o.data[0]);
    if (!colony) return;
    const a = ((e.id[i] * 2.39996) % (Math.PI * 2));
    sprout(ctx, colony, x + Math.sin(a) * 1.2, z + Math.cos(a) * 1.2);
    return;
  }
});

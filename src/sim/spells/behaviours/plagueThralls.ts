// plagueThralls 역병 노예 (Poison 60 / Dark 40, SPELL_DATABASE §3.3 #38) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × POINT (§0.6 index). Mana MID, cooldown short (자주, `cd` 4 s): the press only HEXES; the thralls come
// from deaths, so frequent presses keep a pack marked.
// ALL NUMBERS ARE PLACEHOLDERS.
// HEX: the `hexN` enemies with the most Poison stacks within 6 m of the cursor: +hexStacks Poison + Curse, Hexed 6 s (status
// hexT). A Hexed non-elite, non-boss enemy that DIES (any cause) RISES as a THRALL at its corpse — the enemy dies
// normally first (XP / drops / kill count exactly once); the thrall is a new ALLY (sim/allies.ts), never an enemy-store
// entry. Thrall: `thrallLife` s (blue / star night +2 s, noon −2 s), HP 3 enemy hits, taunts melee enemies within 4 m,
// runs at the nearest enemy (5 m/s) and deals `thrallDps` by contact (every 0.5 s). Max `thralls` per spell (shared ally
// cap 16). When it expires or is destroyed it BURSTS: r3, +4 Poison + Curse (F3: + `burst` damage).
// F2: thrall hits have a 50 % chance to Hex. F3: max 12 thralls; the burst also deals `burst`.
// fx 'plagueThrall' (ally): x,z (y offset 0), dx,dz facing, radius 0.6; data[0] = the dead enemy's type index (mesh to
//   reuse with an ally tint), data[1] = hp fraction 0..1. Bursts 'hexMark' (r0.8 per hexed enemy), 'thrallRise' (r1),
//   'thrallBurst' (r3).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, registerDeathWatch, setStatusSource, statusSourceIndex } from '../../statuses';
import { nearestEnemy, queryCircle } from '../../spatial';
import { makeAlly, allyTick, allyRoom, releaseAggro, A_HP } from '../../allies';
import { CAST, fxSpec, slotSpec, hitCircle, spawnSpellFx, countFx, ownedParams, ownedSlot, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';
import { SPELLS } from '../../../data/spells';

const ID = 'plagueThralls';
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QT = new Int32Array(256);

export const plagueThralls: SpellBehaviour = {
  kind: 'plagueThralls',
  cast(ctx, slot, p, t) {
    const e = statusColumns(ctx.enemies);
    const n = queryCircle(ctx, t.x, t.z, 6 * CAST.area, QT);
    const list: number[] = [];
    for (let j = 0; j < n; j++) if (e.state[QT[j]] === EnemyState.Alive) list.push(QT[j]);
    // 확장으로 추가된 외곽의 적이 원래 범위 안의 표적을 밀어내지 않게 한다.
    const fringe = (i:number) => Number((e.x[i]-t.x)**2+(e.z[i]-t.z)**2 > (6+e.radius[i])**2);
    list.sort((a, b) => fringe(a)-fringe(b) || (e.poisonN[b] - e.poisonN[a]) || (e.id[a] - e.id[b]));
    for (const i of list.slice(0, p.hexN ?? 5)) {
      // 직접 시전으로 첫 처치를 앞당기되 노예가 퍼뜨리는 중독은 기존 4중첩을 유지한다.
      hex(ctx, i, slot.def.elements, 0, p.hexStacks ?? 4);
      // fifth pass (`rot`): a body that will never rise as a thrall (boss / elite) rots under the hex instead —
      // rot × thrallDps at once (the build's only damage against the lone boss was its poison ticks)
      if (p.rot && e.state[i] === EnemyState.Alive && ((e.flags[i] & EF.Boss) || e.elite[i] > 0)) {
        const rot = e.flags[i] & EF.Boss ? p.bossRot ?? p.rot : p.rot;
        const s = slotSpec(slot, (p.thrallDps ?? 40) * rot); s.noCrit = true; s.originX = e.x[i]; s.originZ = e.z[i];
        hitEnemy(ctx, i, s);
      }
    }
  },
};

function hex(ctx: SimCtx, i: number, els: import('../../../data/elements').ElementId[], depth: number, stacks = 4): void {
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive) return;
  const prev = setStatusSource(statusSourceIndex(ctx, ID));   // the hex's poison / curse ticks count for this spell
  applyStatus(ctx, i, 'poison', stacks, 6, depth);
  applyStatus(ctx, i, 'curse', 0.15, 6, depth);
  setStatusSource(prev);
  e.hexT[i] = 6;
  ctx.events.push({ t: 'burst', kind: 'hexMark', x: e.x[i], y: e.y[i] + 1.4, z: e.z[i], radius: 0.8, elements: els, power: 0.6 });
}

function thrallLife(ctx: SimCtx, p: Readonly<Record<string, number>>): number {
  const tod = ctx.world.environment?.timeOfDay;
  const offset = tod === 'blueNight' || tod === 'starNight' ? 2 : tod === 'noon' ? -2 : 0;
  return ((p.thrallLife ?? 8) + offset) * (1 + ctx.mods.duration);
}

registerDeathWatch((ctx, i) => {
  const e = statusColumns(ctx.enemies);
  if (e.hexT[i] <= 0) return;
  e.hexT[i] = 0;
  if (e.elite[i] > 0 || (e.flags[i] & (EF.Boss | EF.Summoned | EF.Falling))) return;
  const p = ownedParams(ctx, ID);
  const s = ownedSlot(ctx, ID);
  if (!p || s < 0 || !allyRoom(ctx) || countFx(ctx, 'plagueThrall', ID) >= (p.thralls ?? 8)) return;
  const slot = ctx.spells.slots[s];
  const x = e.x[i], z = e.z[i];
  const f = ctx.fx.spawn(ctx.rng.combat.next(), {
    kind: 'plagueThrall', beh: 'plagueThrall', spellId: ID, elements: SPELLS[ID].elements, level: slot.level, tier: slot.def.tier,
    x, y: gy(ctx, x, z), z, radius: 0.6, life: thrallLife(ctx, p), owner: s, ownerId: ID, dmg: (p.thrallDps ?? 15) * 0.5, params: p,
  });
  if (!f) return;
  makeAlly(f, { hp: 3, hits: true, tauntR: 4, chance: 1, eliteChance: 0 });
  f.data[0] = e.type[i]; f.data[1] = 1; f.tickT = 0.5; f.n[0] = 0;
  ctx.events.push({ t: 'burst', kind: 'thrallRise', x, y: gy(ctx, x, z) + 0.3, z, radius: 1, elements: f.elements, power: 0.7 });
});

function burst(ctx: SimCtx, f: FxRt): void {
  if (f.n[0] === 1) return;
  f.n[0] = 1;
  releaseAggro(ctx, f);
  const p = f.params;
  ctx.events.push({ t: 'burst', kind: 'thrallBurst', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: 3, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, p?.burst ?? 0));
  S.noCrit = true; S.status = 'poison'; S.statusPower = 4; S.statusDur = 6; S.status2 = 'curse'; S.status2Power = 0.15; S.status2Dur = 4;
  S.originX = f.x; S.originZ = f.z;
  hitCircle(ctx, f.x, f.z, 3, S, null);
  ctx.fx.kill(f);
}

registerSpellFx('plagueThrall', (ctx, f) => {
  const p = f.params;
  f.power = 1;
  allyTick(ctx, f);
  f.data[1] = Math.max(0, f.n[A_HP] / 3);
  if (f.n[A_HP] <= 0 || f.age + ctx.dt >= f.life) { burst(ctx, f); return; }
  const e = ctx.enemies;
  const i = nearestEnemy(ctx, f.x, f.z, 12);
  if (i >= 0) {
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
    if (l > f.radius + e.radius[i]) { const st = Math.min(l - f.radius - e.radius[i], 5 * ctx.dt); f.x += dx / l * st; f.z += dz / l * st; f.dx = dx / l; f.dz = dz / l; }
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 1, Q);
  const hit: number[] = [];
  for (let j = 0; j < n; j++) { const k = Q[j]; if (e.state[k] === EnemyState.Alive && Math.hypot(e.x[k] - f.x, e.z[k] - f.z) <= f.radius + e.radius[k] + 0.2) hit.push(k); }
  Object.assign(S, fxSpec(f));
  S.noCrit = true; S.originX = f.x; S.originZ = f.z;
  for (const k of hit) {
    hitEnemy(ctx, k, S);
    if (p?.hexHit && e.state[k] === EnemyState.Alive && ctx.rng.combat.next() < 0.5) hex(ctx, k, f.elements, 1);
  }
});

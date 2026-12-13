// graveGrasp 무덤의 손아귀 (Earth 50 / Dark 50, SPELL_DATABASE §3.3 #45) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens a grave field at the cursor; hands rise, hold and drag; the
// cooldown starts when the field has closed (anchor 'graveGrasp', ~2.8 s). Mana MID: a snare-and-execute set-up.
// ALL NUMBERS ARE PLACEHOLDERS.
// `hands` HANDS (blue / star night +2) rise at enemies within 8 m of the cursor (random picks; leftover hands at random
// points). Each hand (r1.2) rises after 0.4 s: `dmg` + ROOT `root` s (elite 0.5 s; rain +0.5 s; status rootT) + Curse
// to ground enemies on it (floating enemies are out of reach unless Grounded). 2 s later it DRAGS UNDER the enemies it
// still holds: `drag`, and EXECUTES non-elite, non-boss enemies at ≤ `exec` of their max HP.
// F2: 14 hands; rooted enemies within 1.5 m of a hand share 30 % of the damage a hand deals (the hand's hit is copied at
// 30 % to the others it holds). F3: execute ≤ 30 %; each executed enemy's grave raises one new hand (once).
// fx 'graveGrasp' (anchor): x,z = cursor, radius 8 (logic only). fx 'graveHand': x,z, radius 1.2, phase 0 rising (0.4 s)
//   → 1 holding → 2 dragging (0.3 s); data[0] = 1 for a grave-spawned hand. Bursts 'handRise' (r1.2), 'dragUnder' (r1.2),
//   'graveExecute' (r1 at an executed enemy).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, GRAVE_TIME, statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { killEnemy } from '../../deaths';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, countFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const RISE = 0.4, HOLD = 2, DRAG = 0.3, MAX_HANDS = 24;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QG = new Int32Array(256);

export const graveGrasp: SpellBehaviour = {
  kind: 'graveGrasp',
  cast(ctx, slot, p, t) {
    const field = spawnSpellFx(ctx, slot, { kind: 'graveGrasp', x: t.x, y: 0, z: t.z, radius: 8, life: RISE + HOLD + DRAG + 0.1, dmg: p.dmg, phase: 1 });
    if (!field) return;
    const tod = ctx.world.environment?.timeOfDay;
    const want = (p.hands ?? 10) + (tod === 'blueNight' || tod === 'starNight' ? 2 : 0);
    const e = ctx.enemies;
    const n = queryCircle(ctx, t.x, t.z, 8 * CAST.area, QG);
    const cand: number[] = [];
    for (let j = 0; j < n; j++) if (e.state[QG[j]] === EnemyState.Alive) cand.push(QG[j]);
    const pts: Array<[number, number]> = [];
    while (pts.length < want && cand.length) {
      const k = Math.floor(ctx.rng.combat.next() * cand.length);
      const i = cand.splice(k, 1)[0];
      if (pts.some(([x, z]) => Math.hypot(x - e.x[i], z - e.z[i]) < 1.2)) continue;
      pts.push([e.x[i], e.z[i]]);
    }
    const aimed = pts.length;                 // hands 0..aimed-1 rose at an enemy; the rest at random points
    for (let tries = 0; pts.length < want && tries < want * 3; tries++) {
      const a = ctx.rng.combat.next() * Math.PI * 2, d = Math.sqrt(ctx.rng.combat.next()) * 8;
      const x = t.x + Math.sin(a) * d, z = t.z + Math.cos(a) * d;
      if (walkAt(ctx.world, x, z) === Walk.Open) pts.push([x, z]);
    }
    pts.forEach(([x, z], k) => hand(ctx, field, x, z, 0, k < aimed ? 1 : 0));
    worldReaction(ctx, t.x, t.z, 4, 'earth', 0);
  },
};

function hand(ctx: SimCtx, parent: FxRt, x: number, z: number, grave: number, aimed = 1): void {
  if (countFx(ctx, 'graveHand', parent.spellId) >= MAX_HANDS) return;
  const h = spawnChildFx(ctx, parent, { kind: 'graveHand', x, y: 0, z, radius: 1.2, life: RISE + HOLD + DRAG, dmg: parent.dmg, phase: 0 });
  if (h) { h.data[0] = grave; h.data[1] = aimed; h.hitN = 0; }
}

function held(ctx: SimCtx, h: FxRt): number[] {
  const e = statusColumns(ctx.enemies);
  const out: number[] = [];
  const n = queryCircle(ctx, h.x, h.z, h.radius + 0.5, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || Math.hypot(e.x[i] - h.x, e.z[i] - h.z) > h.radius + e.radius[i] * 0.5) continue;
    if (hovers(e, i) && e.groundedT[i] <= 0) continue;
    // fifth pass: the Calamity is reachable (hovers()), but only the hand that rose AT it holds it — the leftover hands
    // landing at random under its 2.8 m body would otherwise stack every hand of the cast on the one boss
    if ((e.flags[i] & EF.Boss) && !h.data[1]) continue;
    out.push(i);
  }
  return out;
}

registerSpellFx('graveGrasp', (_ctx, f) => { f.power = envelope(f.age, f.life, 0.1, 0.2); });

registerSpellFx('graveHand', (ctx, h) => {
  const p = h.params;
  h.power = envelope(h.age, h.life, RISE, DRAG);
  const e = statusColumns(ctx.enemies);
  if (h.phase === 0) {
    if (h.age < RISE) return;
    h.phase = 1;
    ctx.events.push({ t: 'burst', kind: 'handRise', x: h.x, y: gy(ctx, h.x, h.z) + 0.3, z: h.z, radius: h.radius, elements: h.elements, power: 0.8 });
    const ids = held(ctx, h);
    Object.assign(S, fxSpec(h));
    S.status = 'curse'; S.statusPower = 0.15; S.statusDur = 4; S.originX = h.x; S.originZ = h.z;
    const rootT = (p?.root ?? 1.5) + (ctx.env?.weather === 'rain' ? 0.5 : 0);
    for (const i of ids) {
      hitEnemy(ctx, i, S);
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
      e.rootT[i] = Math.max(e.rootT[i], e.elite[i] > 0 ? 0.5 : rootT);
      if (h.hitN < h.hitIds.length) { h.hitIds[h.hitN] = e.id[i]; h.hitTimes[h.hitN] = ctx.time; h.hitN++; }
    }
    return;
  }
  if (h.phase === 1) {
    if (h.age < RISE + HOLD) return;
    h.phase = 2;
    ctx.events.push({ t: 'burst', kind: 'dragUnder', x: h.x, y: gy(ctx, h.x, h.z) + 0.2, z: h.z, radius: h.radius, elements: h.elements, power: 1 });
    const ids = held(ctx, h);
    const exec = p?.exec ?? 0.2;
    Object.assign(S, fxSpec(h, p?.drag ?? 50));
    S.originX = h.x; S.originZ = h.z; S.groundOnly = false;
    for (const i of ids) {
      hitEnemy(ctx, i, S);
      // F2: the drag is shared at 30 % with the other rooted enemies held by this hand
      if (p?.share) for (const o of ids) if (o !== i && e.state[o] === EnemyState.Alive && e.rootT[o] > 0) { const a = S.amount; S.amount = a * 0.3; S.noCrit = true; hitEnemy(ctx, o, S); S.amount = a; S.noCrit = false; }
      if (e.state[i] !== EnemyState.Alive || e.elite[i] > 0 || (e.flags[i] & EF.Boss)) continue;
      if (e.hp[i] <= e.maxHp[i] * exec) {
        const x = e.x[i], z = e.z[i];
        ctx.events.push({ t: 'burst', kind: 'graveExecute', x, y: e.y[i] + 0.5, z, radius: 1, elements: h.elements, power: 1 });
        killEnemy(ctx, i, 'dark');
        if (p?.graves && h.data[0] === 0) hand(ctx, h, x, z, 1);
      } else {
        e.graveUntil[i] = ctx.time + GRAVE_TIME;
        e.rootT[i] = Math.max(e.rootT[i], GRAVE_TIME);
      }
    }
  }
});

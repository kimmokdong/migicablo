// toxicCurrent 독전류 (Lightning 50 / Poison 50, SPELL_DATABASE §3.3 #35) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R). Mana LOW-MID, cooldown short (자주, `cd` 1.6 s): it replaces the lightning
// rapid as a cheap, frequent bolt whose reach depends on the poison already on the field.
// ALL NUMBERS ARE PLACEHOLDERS.
// The bolt strikes the enemy with the most Poison stacks within 12 m inside 60° of the aim (else the nearest there; with nothing in the cone, anywhere within 12 m).
// If that target is not poisoned the bolt SEEDS `seed` stacks (+ `dmg` + Shock) on it and on `seedHops` (default 2)
// more enemies ≤ 5 m (combat v3: it makes its own field), and stops. Otherwise it CHAINS, jumping
// only between poisoned enemies (nearest unvisited within 5 m), up to `cap` targets (mana storm +5): each jump deals
// `dmg` + 6 per converted stack, CONVERTS 2 stacks (rain: 3), CORRODES the target for 4 s (resistances neutral,
// weaknesses +10 %; status corrodeT) and Shocks it.
// F2: 2 bolts (the second from the next most-poisoned enemy); seed 5. F3: an enemy killed by the current releases a
// toxic arc NOVA (r2.5, +3 stacks to neighbours).
// No fx entity: chain events 'toxicCurrent' (one per bolt: the jump polyline), bursts 'toxicSeed' (r0.8),
// 'toxicNova' (r2.5).
import type { SimCtx, SpellSlotRt } from '../../ctx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, setStatusSource, statusSourceIndex } from '../../statuses';
import { queryCircle } from '../../spatial';
import { slotSpec, chainReset, chainMark, chainVisited, Q, type SpellBehaviour, gy } from '../common';
import type { SpellLevel } from '../../../data/defs';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QN = new Int32Array(256);

function firstTarget(ctx: SimCtx, dx: number, dz: number, skip: number, cone = true): number {
  const e = statusColumns(ctx.enemies);
  const pl = ctx.player;
  const n = queryCircle(ctx, pl.x, pl.z, 12, Q);
  let best = -1, bs = -Infinity;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (i === skip || e.state[i] !== EnemyState.Alive) continue;
    const ox = e.x[i] - pl.x, oz = e.z[i] - pl.z, d = Math.hypot(ox, oz);
    if (cone && d > 0.5 && (ox * dx + oz * dz) / d < 0.5) continue;
    const s = e.poisonN[i] * 100 - d;
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

function bolt(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, first: number): void {
  const e = statusColumns(ctx.enemies);
  const els = slot.def.elements;
  const pl = ctx.player;
  if (e.poisonN[first] <= 0) {
    // SEED: the bolt poisons its target and (combat v3, 2026-12-12) hops on to `seedHops` more enemies ≤ 5 m, seeding
    // each — so the spell makes its own field to chain through on the next cast
    const pts: number[] = [pl.x, 1.2 + gy(ctx, pl.x, pl.z), pl.z];
    chainReset();
    let cur = first;
    for (let k = 0; k <= (p.seedHops ?? 2) && cur >= 0; k++) {
      chainMark(e.id[cur]);
      const x = e.x[cur], z = e.z[cur];
      pts.push(x, e.y[cur] + 1, z);
      ctx.events.push({ t: 'burst', kind: 'toxicSeed', x, y: e.y[cur] + 1, z, radius: 0.8, elements: els, power: 0.6 });
      Object.assign(S, slotSpec(slot, p.dmg));
      S.status = 'poison'; S.statusPower = p.seed ?? 3; S.statusDur = 6; S.status2 = 'shock'; S.status2Power = 1; S.status2Dur = 1.5; S.chain = true; S.noCrit = k > 0;
      hitEnemy(ctx, cur, S);
      const m = queryCircle(ctx, x, z, 5, QN);
      let nx = -1, bd = Infinity;
      for (let j = 0; j < m; j++) {
        const o = QN[j];
        if (e.state[o] !== EnemyState.Alive || chainVisited(e.id[o])) continue;
        const d = (e.x[o] - x) ** 2 + (e.z[o] - z) ** 2;
        if (d < bd) { bd = d; nx = o; }
      }
      cur = nx;
    }
    ctx.events.push({ t: 'chain', kind: 'toxicCurrent', points: pts, elements: els, power: 0.6 });
    return;
  }
  const cap = (p.cap ?? 20) + (ctx.env?.weather === 'manaStorm' ? 5 : 0);
  const conv = 2 + (ctx.env?.weather === 'rain' ? 1 : 0);
  chainReset();
  const pts: number[] = [pl.x, 1.2 + gy(ctx, pl.x, pl.z), pl.z];
  let cur = first;
  for (let k = 0; k < cap && cur >= 0; k++) {
    chainMark(e.id[cur]);
    const x = e.x[cur], z = e.z[cur];
    pts.push(x, e.y[cur] + 1, z);
    const c = Math.min(conv, e.poisonN[cur]);
    e.poisonN[cur] -= c;
    e.corrodeT[cur] = Math.max(e.corrodeT[cur], 4);
    Object.assign(S, slotSpec(slot, p.dmg + 6 * c));
    S.chain = true; S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.noCrit = k > 0;
    hitEnemy(ctx, cur, S);
    if (p.nova && e.state[cur] !== EnemyState.Alive) {
      ctx.events.push({ t: 'burst', kind: 'toxicNova', x, y: gy(ctx, x, z) + 0.8, z, radius: 2.5, elements: els, power: 0.8 });
      const m = queryCircle(ctx, x, z, 2.5, QN);
      const prev = setStatusSource(statusSourceIndex(ctx, slot.id));
      for (let j = 0; j < m; j++) applyStatus(ctx, QN[j], 'poison', 3, 6, 1);
      setStatusSource(prev);
    }
    // next: nearest poisoned, unvisited, within 5 m
    const m = queryCircle(ctx, x, z, 5, QN);
    let nx = -1, bd = Infinity;
    for (let j = 0; j < m; j++) {
      const o = QN[j];
      if (e.state[o] !== EnemyState.Alive || e.poisonN[o] <= 0 || chainVisited(e.id[o])) continue;
      const d = (e.x[o] - x) ** 2 + (e.z[o] - z) ** 2;
      if (d < bd) { bd = d; nx = o; }
    }
    cur = nx;
  }
  if (pts.length >= 6) ctx.events.push({ t: 'chain', kind: 'toxicCurrent', points: pts, elements: els, power: 1 });
}

export const toxicCurrent: SpellBehaviour = {
  kind: 'toxicCurrent',
  cast(ctx, slot, p, t) {
    let a = firstTarget(ctx, t.dx, t.dz, -1);
    if (a < 0) a = firstTarget(ctx, t.dx, t.dz, -1, false);
    if (a < 0) return;
    const b = (p.bolts ?? 1) > 1 ? firstTarget(ctx, t.dx, t.dz, a) : -1;
    bolt(ctx, slot, p, a);
    if (b >= 0 && ctx.enemies.state[b] === EnemyState.Alive) bolt(ctx, slot, p, b);
  },
};

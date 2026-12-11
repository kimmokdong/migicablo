// M5c (2026-12-11) — the shared ALLIED-UNIT helper (mudGolem 진흙 골렘, plagueThralls 역병 노예, mirage 신기루).
// An ally is a player-spell FxEntity (never an enemy-store entry), so it can never count as a kill, drop XP, take part in
// objectives / seals, or be hit by player spells. It has no collision with the player (never blocks), a life and a
// per-spell cap set by its behaviour, and a shared cap of ALLY_CAP live allies.
// Marked by `n[A_FLAG]` (1 = hp is damage, 2 = hp counts enemy hits); `n[A_HP]` hp left; `n[A_TAUNT]` taunt radius;
// `n[A_CHANCE]` / `n[A_ELITE]` chance that an enemy (elite) in range picks it on each 1 s re-roll; `n[A_HIT]` hit timer.
// Behaviours own n[0..7] of their allies.
// Aggro: enemyAI asks `allyAggro` per enemy (bosses never): every 1 s (status column aggroT) the enemy re-rolls — the
// nearest ally whose taunt radius covers it, with that ally's chance — and then walks DIRECTLY at the ally (no flow
// field). `allyTick` (called by each ally's updater) applies the enemies' attacks: every 1 s each adjacent enemy that
// targets the ally lands one hit (its contact damage, or 1 hit); enemy bolts touching an ally are destroyed and hit it.
import type { SimCtx } from './ctx';
import type { FxRt } from './fx';
import { EnemyState } from './api';
import { EF, type EnemyRt } from './enemyStore';
import { statusColumns } from './statuses';
import { queryCircle } from './spatial';

export const A_HIT = 8, A_ELITE = 9, A_CHANCE = 10, A_TAUNT = 11, A_HP = 12, A_FLAG = 13;
export const ALLY_CAP = 16;
const QA = new Int32Array(256);

export interface AllyOpts { hp: number; hits?: boolean; tauntR: number; chance?: number; eliteChance?: number }

/** Turn a freshly spawned fx into an ally. */
export function makeAlly(f: FxRt, o: AllyOpts): void {
  f.n[A_FLAG] = o.hits ? 2 : 1; f.n[A_HP] = o.hp; f.n[A_TAUNT] = o.tauntR;
  f.n[A_CHANCE] = o.chance ?? 1; f.n[A_ELITE] = o.eliteChance ?? 0; f.n[A_HIT] = 1;
}
export function isAlly(f: FxRt): boolean { return f.alive && f.n[A_FLAG] > 0 && f.n[A_HP] > 0; }

const CACHE = new WeakMap<SimCtx, { tick: number; list: FxRt[] }>();
/** Live allies this step (cached per tick). */
export function alliesOf(ctx: SimCtx): FxRt[] {
  let c = CACHE.get(ctx);
  if (!c) { c = { tick: -1, list: [] }; CACHE.set(ctx, c); }
  if (c.tick !== ctx.tick) {
    c.tick = ctx.tick; c.list.length = 0;
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) if (isAlly(a[k])) c.list.push(a[k]);
  }
  return c.list;
}
/** Room for another ally under the shared cap. */
export function allyRoom(ctx: SimCtx): boolean { return alliesOf(ctx).length < ALLY_CAP; }

/** The ally enemy i targets this step (null = the player). Re-rolls every 1 s. Bosses never pick an ally. */
export function allyAggro(ctx: SimCtx, i: number, list: FxRt[]): FxRt | null {
  const e = statusColumns(ctx.enemies as EnemyRt);
  if (e.flags[i] & EF.Boss) return null;
  const cur = e.aggroId[i];
  let found: FxRt | null = null;
  if (cur > 0) for (const f of list) if (f.id === cur) { found = f; break; }
  e.aggroT[i] -= ctx.dt;
  if (e.aggroT[i] > 0 && (found || cur === 0)) return found;
  e.aggroT[i] = 1;
  const elite = e.elite[i] > 0;
  let best: FxRt | null = null, bd = Infinity;
  for (const f of list) {
    const d = Math.hypot(f.x - e.x[i], f.z - e.z[i]);
    if (d > f.n[A_TAUNT] || d >= bd) continue;
    const ch = elite ? f.n[A_ELITE] : f.n[A_CHANCE];
    if (ch <= 0 || (ch < 1 && ctx.rng.ai.next() >= ch)) continue;
    best = f; bd = d;
  }
  e.aggroId[i] = best ? best.id : 0;
  return best;
}

/** Enemy attacks on this ally (call once per step from its updater). Returns the number of hits taken this step. */
export function allyTick(ctx: SimCtx, f: FxRt): number {
  if (!isAlly(f)) return 0;
  let hits = 0;
  const hitOne = (amt: number) => { hits++; f.n[A_HP] -= f.n[A_FLAG] === 2 ? 1 : amt; };
  // enemy bolts touching the ally
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;
    if (Math.hypot(o.x - f.x, o.z - f.z) > f.radius + o.radius) continue;
    hitOne(o.dmg); ctx.fx.kill(o);
  }
  f.n[A_HIT] -= ctx.dt;
  if (f.n[A_HIT] <= 0) {
    f.n[A_HIT] += 1;
    const e = statusColumns(ctx.enemies as EnemyRt);
    const n = queryCircle(ctx, f.x, f.z, f.radius + 2, QA);
    for (let j = 0; j < n; j++) {
      const i = QA[j];
      if (e.state[i] !== EnemyState.Alive || e.aggroId[i] !== f.id || e.frozenT[i] > 0 || e.staggerT[i] > 0 || e.stasisT[i] > 0) continue;
      if (Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i] + 0.4) continue;
      hitOne(Math.max(1, e.contactDmg[i] * e.dmgMul[i]));
    }
  }
  return hits;
}

/** Enemies stop targeting a dead ally at once (their next AI step re-rolls). */
export function releaseAggro(ctx: SimCtx, f: FxRt): void {
  const e = statusColumns(ctx.enemies as EnemyRt);
  for (let i = 0; i < e.count; i++) if (e.aggroId[i] === f.id) { e.aggroId[i] = 0; e.aggroT[i] = 0; }
}

// [W3] Shared helpers for spell behaviour modules: cast context (area/duration/count mods), fx spawning with spell
// metadata, reusable HitSpec, shape hits (circle/capsule/ring), chain-lightning search. No per-hit allocation.
import type { Mods, SimCtx, SpellSlotRt } from '../ctx';
import type { SpellDef, SpellLevel } from '../../data/defs';
import type { ElementId } from '../../data/elements';
import { SPELLS } from '../../data/spells';
import { RESONANCE } from '../../data/environment';
import { isProjectile, shotCount, pierces, jumps } from '../../data/spellTraits';
import { EnemyState } from '../api';
import { MutationFlag } from '../../data/defs';
import { fxCanHit, registerFx, type FxRt, type FxSpawn, type FxUpdater } from '../fx';
import { groundY } from '../worldQuery';
import { hitEnemy, chainFalloff, type HitSpec } from '../combat';
import { REACT_OUT } from '../reactions';
import { resonanceFactor, weatherAdd } from '../environment';
import { queryCapsule, queryCircle, queryRing } from '../spatial';

/** Acquired target of a cast. Behaviours must copy what they need (the object is reused). */
export interface Target {
  idx: number; id: number;             // enemy index/id (-1 when the target is a point only)
  x: number; z: number;                // target point
  dx: number; dz: number;              // unit direction player → target point (aim direction for 'self')
  dist: number;
}

export interface SpellBehaviour {
  kind: string;
  /** One cast. Channel spells: called once when the channel STARTS; must return the steered FxRt(s) via CHANNEL_OUT. */
  cast(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, t: Target, echo?: boolean): void;
  /** Channel spells only: called every step while the channel is held, with the current aim (after the start step). */
  steer?(ctx: SimCtx, slot: SpellSlotRt, f: FxRt, t: Target, k: number): void;
}

/** Channel start output: a channel behaviour's cast() pushes the FxRt(s) it wants steered (k = index). */
export const CHANNEL_OUT: FxRt[] = [];
/** Channel fx: the tick of the last steer (fx self-ends when not steered for > 1 step — release, slot change, death). */
export const N_STEER = 14;
/** Mark a channel fx as steered this step (call from steer()). */
export function steered(ctx: SimCtx, f: FxRt): void { f.n[N_STEER] = ctx.tick; }
/** Inside a channel fx updater: true when the channel was released (not steered last step) → fade out and stop. */
export function channelReleased(ctx: SimCtx, f: FxRt, fade = 0.15): boolean {
  if (f.phase === 2) return true;
  if (ctx.tick - f.n[N_STEER] > 1) { f.phase = 2; f.life = Math.min(f.life, f.age + fade); return true; }
  return false;
}

/** Per-cast scalars computed by the framework before calling `cast` (read-only for behaviours). */
export const CAST = {
  slotIdx: -1,
  def: null as SpellDef | null,
  area: 1,                             // radius/size multiplier: 1 + mods.area
  dur: 1,                              // zone/summon lifetime multiplier: 1 + mods.duration
  baseShots: 0, nextShot: 0, side: 1, thickness: 1, volley: undefined as Set<number> | undefined,
  extra: 0,                            // 이번 시전의 보너스 탄 수 (mods.projectiles)
  pierce: 0,                           // flat extra pierce
  chains: 0,                           // flat extra chain jumps (mods.chains)
  speed: 1,                            // projectile speed multiplier
  range: 10,
};

/** The cast scalars for modifiers `m` (written into `out`). The ONE formula: beginCast uses it for every real cast and
 *  the stat preview (sim/statRows.ts) uses it for the numbers the level-up cards show. */
export function castScalars(m: Mods | null | undefined, out: { area: number; dur: number; extra: number; pierce: number; chains: number; speed: number }): void {
  out.area = 1 + (m ? m.area : 0);
  out.dur = 1 + (m ? m.duration : 0);
  out.extra = Math.max(0, m?.projectiles ?? 0);
  out.pierce = Math.max(0, m?.pierce ?? 0);
  out.chains = Math.max(0, m?.chains ?? 0);
  out.speed = 1 + (m ? m.projSpeed : 0);
}

export function beginCast(ctx: SimCtx, slotIdx: number, slot: SpellSlotRt, range: number, steering = false): void {
  CAST.slotIdx = slotIdx; CAST.def = slot.def; CAST.range = range;
  castScalars(ctx.mods, CAST);
  const p = slot.def.levels[slot.level - 1];
  const base = shotCount(slot.id, p);
  CAST.baseShots = base; CAST.nextShot = 0;
  CAST.thickness = 1 + ctx.mods.projectileWidth;
  // 집중형 조준 갱신은 새 시전이 아니다. 발사 수 이월과 일제 사격 기록을 건드리지 않는다.
  if (steering) {
    CAST.baseShots = CAST.extra = CAST.chains = CAST.pierce = 0;
    CAST.volley = undefined;
    CAST.speed = 1;
    return;
  }
  const rem = slot.remainder ??= { shots: 0, pierce: 0, jumps: 0, side: 1 };
  rem.shots += base * CAST.extra; rem.pierce += pierces(slot.id, p) * CAST.pierce; rem.jumps += jumps(slot.id, p) * CAST.chains;
  CAST.extra = Math.floor(rem.shots); rem.shots -= CAST.extra;
  CAST.pierce = Math.floor(rem.pierce); rem.pierce -= CAST.pierce;
  CAST.chains = Math.floor(rem.jumps); rem.jumps -= CAST.chains;
  CAST.side = rem.side;
  if (CAST.extra % 2) rem.side *= -1;
  CAST.volley = CAST.extra ? new Set<number>() : undefined;
  if (!isProjectile(slot.id)) CAST.speed = 1;
}

/** Deterministic visual seed (no RNG stream consumption). */
export function visSeed(ctx: SimCtx): number {
  const s = ++ctx.spells.castSeq;
  const v = Math.sin(s * 12.9898 + ctx.tick * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

// ---- heights: every W3 FxEntity.y / burst.y / chain point y is ABSOLUTE world height. Behaviours work with a
// height OFFSET above the local ground stored in fx.n[Y_OFF]; the registerSpellFx wrapper writes
// fx.y = groundY(x, z) + fx.n[Y_OFF] after every update (moving effects follow the terrain).
export const Y_OFF = 15;
/** Ground height at (x,z) (terrain, bilinear). */
export function gy(ctx: SimCtx, x: number, z: number): number { return groundY(ctx, x, z); }

/** Register an fx behaviour whose height is maintained from fx.n[Y_OFF] (see above). */
export function registerSpellFx(beh: string, fn: FxUpdater): void {
  registerFx(beh, (ctx, f) => {
    fn(ctx, f);
    if (f.alive) f.y = groundY(ctx, f.x, f.z) + f.n[Y_OFF];
  });
}
function finishSpawn(ctx: SimCtx, f: FxRt | null, yOff: number): FxRt | null {
  if (f) { f.n[Y_OFF] = yOff; f.y = groundY(ctx, f.x, f.z) + yOff; }
  return f;
}

// 기본 발사각을 보존하고, 홀수 보너스는 좌우 교대로 보낸다.
export function sideOffset(i: number): number { return CAST.side * (i % 2 ? -1 : 1) * (1 + Math.floor(i / 2)); }
export function shotAngle(k: number, fan: number): number {
  const n = CAST.baseShots;
  if (k < n) return n <= 1 ? 0 : (k / (n - 1) - 0.5) * fan;
  const b = k - n;
  return sideOffset(b) * (n === 1 ? 0.115 : Math.max(0.09, fan * 0.62));
}

/** Spawn a spell FxEntity carrying the current cast's spell metadata (overridable via `s`). `s.y` = height offset
 *  above the ground. */
export function spawnSpellFx(ctx: SimCtx, slot: SpellSlotRt, s: FxSpawn): FxRt | null {
  s.spellId ??= slot.id; s.elements ??= slot.def.elements; s.level ??= slot.level; s.tier ??= slot.def.tier;
  s.owner ??= CAST.slotIdx; s.ownerId ??= slot.id; s.params ??= slot.def.levels[slot.level - 1];
  const f = finishSpawn(ctx, ctx.fx.spawn(visSeed(ctx), s), s.y ?? 0);
  // 광선의 프리즘 노드나 물결의 지형 효과는 한 발로 소비하지 않는다.
  if (f && CAST.baseShots && CAST.nextShot < CAST.baseShots + CAST.extra && CAST.def === slot.def &&
      (isProjectile(slot.id) || s.kind === 'prismRay' || s.kind === 'flashRail')) {
    f.thickness = CAST.thickness;
    if (s.kind !== 'fireball' && s.kind !== 'fireballGreat') f.radius *= CAST.thickness;
    f.volley = CAST.volley;
    if (CAST.nextShot >= CAST.baseShots) f.splitPower = 0.65;
    CAST.nextShot++;
  }
  return f;
}
/** Spawn a child fx inheriting spell metadata from a parent fx. `s.y` = height offset above the ground. */
export function spawnChildFx(ctx: SimCtx, parent: FxRt, s: FxSpawn): FxRt | null {
  s.spellId ??= parent.spellId; s.elements ??= parent.elements; s.level ??= parent.level; s.tier ??= parent.tier;
  s.owner ??= parent.owner; s.ownerId ??= parent.ownerId; s.params ??= parent.params; s.depth ??= parent.depth;
  s.splitPower ??= parent.splitPower;
  return finishSpawn(ctx, ctx.fx.spawn(visSeed(ctx), s), s.y ?? 0);
}

// ---------------------------------------------------------------------------------------------------------------
// 파동은 원래 시전 위치에서 0.35초 간격으로 추가 전선을 만든다. 주력 파동의 n[11..12]에만 저장한다.
export function queueWaves(f: FxRt): void {
  f.n[11] = CAST.extra;
  f.n[12] = 0.35;
  f.volley = CAST.volley;
}
export function waveDue(f: FxRt): boolean {
  if (f.n[11] <= 0 || f.age < f.n[12]) return false;
  f.n[11]--;
  f.n[12] += 0.35;
  return true;
}
export function spawnExtraWave(ctx: SimCtx, f: FxRt, s: FxSpawn): FxRt | null {
  const wave = spawnChildFx(ctx, f, { ...s, splitPower: 0.65 });
  if (wave) wave.volley = f.volley;
  return wave;
}

// HitSpec reuse

export const H: HitSpec = { amount: 0, elements: ['fire'], spellId: '', slot: -1 };
function resetSpec(s: HitSpec): void {
  s.volley = undefined; s.bonusShot = false;
  s.groundOnly = false; s.dot = false; s.noCrit = false; s.depth = 0;
  s.status = undefined; s.statusPower = undefined; s.statusDur = undefined;
  s.status2 = undefined; s.status2Power = undefined; s.status2Dur = undefined;
  s.knock = 0; s.knockX = undefined; s.knockZ = undefined; s.originX = undefined; s.originZ = undefined;
  s.purge = false; s.heavy = false; s.shatter = false; s.reaction = false; s.lifesteal = 0; s.fromReaction = undefined;
  s.world = false; s.chain = false; s.below = false; s.conduct = false; s.split = undefined; s.noRefund = false; s.release = false; s.ionChain = false;
}
// fusion damage split: params.split = share of the first element (e.g. 0.6 → 60/40); cached arrays (no per-hit alloc)
const SPLITS = new Map<number, number[]>();
function splitFor(def: SpellDef | undefined, params: Readonly<Record<string, number>> | null | undefined): number[] | undefined {
  if (!def || def.elements.length !== 2) return undefined;
  const a = params?.split ?? 0.5;
  let arr = SPLITS.get(a);
  if (!arr) { arr = [a, 1 - a]; SPLITS.set(a, arr); }
  return arr;
}
/** HitSpec for damage produced by fx `fx` (amount = fx.dmg unless overridden). */
export function fxSpec(fx: FxRt, amount = fx.dmg): HitSpec {
  resetSpec(H);
  H.volley = fx.volley; H.bonusShot = (fx.splitPower ?? 1) < 1;
  H.amount = amount * (fx.splitPower ?? 1); H.elements = fx.elements; H.spellId = fx.spellId; H.slot = fx.owner; H.depth = fx.depth;
  const def = SPELLS[fx.spellId];
  H.groundOnly = !!def?.groundOnly;
  H.split = splitFor(def, fx.params);
  return H;
}
/** HitSpec for an instant hit of the slot being cast. */
export function slotSpec(slot: SpellSlotRt, amount: number): HitSpec {
  resetSpec(H);
  H.amount = amount; H.elements = slot.def.elements; H.spellId = slot.id; H.slot = CAST.slotIdx; H.depth = 0;
  H.groundOnly = !!slot.def.groundOnly;
  H.split = splitFor(slot.def, slot.def.levels[slot.level - 1]);
  return H;
}

// ---------------------------------------------------------------------------------------------------------------
// Shape hits (query results in module buffers so nested systems never clobber them)

export const Q = new Int32Array(2048);
export const Q2 = new Int32Array(2048);

/** Hit every enemy in circle (x,z,r). With `fx`, each enemy only when fxCanHit allows (hitEvery). Returns hits. */
export function hitCircle(ctx: SimCtx, x: number, z: number, r: number, spec: HitSpec, fx: FxRt | null): number {
  const n = queryCircle(ctx, x, z, r, Q);
  return applyHits(ctx, n, spec, fx);
}
export function hitCapsule(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number, r: number, spec: HitSpec, fx: FxRt | null): number {
  const n = queryCapsule(ctx, x0, z0, x1, z1, r, Q);
  return applyHits(ctx, n, spec, fx);
}
/** Ring (annulus r0..r1), optionally clipped to a sector (unit dir dx,dz, cos of half-angle; cosHalf ≤ -1 = full ring). */
export function hitRing(ctx: SimCtx, x: number, z: number, r0: number, r1: number, dx: number, dz: number, cosHalf: number,
  spec: HitSpec, fx: FxRt | null): number {
  const n = queryRing(ctx, x, z, Math.max(0, r0), r1, Q);
  const e = ctx.enemies;
  let w = 0;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (cosHalf > -1) {
      const ex = e.x[i] - x, ez = e.z[i] - z; const l = Math.hypot(ex, ez);
      if (l > 1e-4 && (ex * dx + ez * dz) / l < cosHalf) continue;
    }
    Q[w++] = i;
  }
  return applyHits(ctx, w, spec, fx);
}
function applyHits(ctx: SimCtx, n: number, spec: HitSpec, fx: FxRt | null): number {
  const e = ctx.enemies;
  let c = 0;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (fx && !fxCanHit(fx, e.id[i], ctx.time)) continue;
    hitEnemy(ctx, i, spec);
    c++;
  }
  return c;
}

// ---------------------------------------------------------------------------------------------------------------
// Chains

const VIS = new Int32Array(128);
let visN = 0;
export function chainReset(): void { visN = 0; }
export function chainVisited(id: number): boolean { for (let k = 0; k < visN; k++) if (VIS[k] === id) return true; return false; }
export function chainMark(id: number): void { if (visN < VIS.length) VIS[visN++] = id; }

/** Nearest alive, unvisited enemy within r of (x,z), skipping `skip2` (second-nearest search). -1 if none. */
export function nearestUnvisited(ctx: SimCtx, x: number, z: number, r: number, skipIdx = -1): number {
  const n = queryCircle(ctx, x, z, r, Q2);
  const e = ctx.enemies;
  let best = -1, bd = Infinity;
  for (let j = 0; j < n; j++) {
    const i = Q2[j];
    if (i === skipIdx || e.state[i] !== EnemyState.Alive || chainVisited(e.id[i])) continue;
    const dx = e.x[i] - x, dz = e.z[i] - z; const d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

export interface ChainOpts {
  kind: string; elements: ElementId[];
  jumps: number; jumpR: number; falloff: number; fork: number;   // fork: chance per jump to branch once
  fromX: number; fromY: number; fromZ: number;                    // bolt origin point (NaN = start at the first target)
  power?: number;
  restrike?: number;                                              // fraction for re-strikes when no new target (0 = off)
}
/** Chain from `first`: hits first then jumps to the nearest unvisited enemy; emits one `chain` event (+1 per fork).
 *  `spec.amount` is the first hit's damage; each jump multiplies by falloff (lightning resonance: no falloff).
 *  Jump bonuses: Shocked target +1 (Conduct), conductiveHull +1, Crystal Conduct reaction +2, mana storm +1;
 *  fog −1 m jump range. Jumps after the first hit carry `spec.chain` (ignore bulwark fronts).
 *  `restrike`: when no unvisited enemy is in range, strike the previous target again at that fraction (max 2).
 *  Does NOT reset the visited set (call chainReset() first for a fresh bolt). Returns targets hit. */
export function chainStrike(ctx: SimCtx, first: number, spec: HitSpec, o: ChainOpts): number {
  const e = ctx.enemies;
  if (first < 0 || e.state[first] !== EnemyState.Alive) return 0;
  const pts: number[] = [];
  if (!Number.isNaN(o.fromX)) pts.push(o.fromX, o.fromY, o.fromZ);
  const base = spec.amount;
  const falloff = chainFalloff(ctx, o.falloff);
  const jumpR = Math.max(1, o.jumpR + weatherAdd(ctx, 'chainRangeAdd'));
  const cap = o.jumps + 6;
  const extra = o.elements.includes('lightning') && resonanceFactor(ctx, 'lightning') >= 2 ? RESONANCE.lightning.boostedJumps : 0;
  let cur = first; let jumps = o.jumps + weatherAdd(ctx, 'chainJumpsAdd') + extra; let hits = 0; let amt = base;
  let restrikes = 0;
  const wasChain = spec.chain;
  for (let j = 0; j <= jumps && cur >= 0; j++) {
    const cx = e.x[cur], cy = e.y[cur] + 1, cz = e.z[cur];
    chainMark(e.id[cur]);
    pts.push(cx, cy, cz);
    if (jumps < cap && ((e.mutation[cur] & MutationFlag.conductiveHull) !== 0)) jumps++;
    if (jumps < cap && e.shockT[cur] > 0 && j > 0) jumps++;
    spec.amount = amt; spec.chain = true;   // a lightning strike arcs around the bulwark frontal shield (also the first target)
    REACT_OUT.extraJumps = 0;
    hitEnemy(ctx, cur, spec);
    if (REACT_OUT.extraJumps > 0) { jumps = Math.min(cap, jumps + REACT_OUT.extraJumps); REACT_OUT.extraJumps = 0; }
    hits++;
    if (j >= jumps) break;
    let next = nearestUnvisited(ctx, cx, cz, jumpR);
    if (o.fork > 0 && next >= 0 && ctx.rng.combat.next() < o.fork) {
      const f2 = nearestUnvisited(ctx, cx, cz, jumpR, next);
      if (f2 >= 0) {
        chainMark(e.id[f2]);
        ctx.events.push({ t: 'chain', kind: o.kind, points: [cx, cy, cz, e.x[f2], e.y[f2] + 1, e.z[f2]], elements: o.elements, power: (o.power ?? 1) * 0.7 });
        spec.amount = amt * falloff; spec.chain = true;
        hitEnemy(ctx, f2, spec);
        hits++;
      }
    }
    if (next < 0 && o.restrike && restrikes < 2 && e.state[cur] === EnemyState.Alive) {
      // re-strike the previous target at a fraction (no new jump)
      restrikes++;
      spec.amount = amt * o.restrike; spec.chain = true;
      hitEnemy(ctx, cur, spec);
      pts.push(cx, cy + 0.4, cz);
      next = -1;
    }
    cur = next;
    amt *= falloff;
  }
  spec.amount = base; spec.chain = wasChain;
  if (pts.length >= 6 || (pts.length === 3 && Number.isNaN(o.fromX))) {
    ctx.events.push({ t: 'chain', kind: o.kind, points: pts, elements: o.elements, power: o.power ?? 1 });
  }
  return hits;
}

// ---------------------------------------------------------------------------------------------------------------
// Misc math

export function rot(dx: number, dz: number, a: number, out: { x: number; z: number }): void {
  const c = Math.cos(a), s = Math.sin(a);
  // yaw convention: angle = atan2(dx, dz); rotating by +a increases yaw
  out.x = dx * c + dz * s; out.z = -dx * s + dz * c;
}
export const V = { x: 0, z: 0 };
export const V2 = { x: 0, z: 0 };
export function envelope(age: number, life: number, fadeIn: number, fadeOut: number): number {
  return Math.max(0, Math.min(1, fadeIn > 0 ? age / fadeIn : 1, fadeOut > 0 ? (life - age) / fadeOut : 1));
}

// ---------------------------------------------------------------------------------------------------------------
// M5b helpers

/** Keep at most `max` alive fx of `kind` (beh) for `spellId`: removes the oldest (calls onRemove first). */
export function capFx(ctx: SimCtx, kind: string, spellId: string, max: number, onRemove?: (o: FxRt) => void): void {
  const a = ctx.fx.active;
  for (;;) {
    let n = 0, oldest: FxRt | null = null;
    for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.beh === kind && o.spellId === spellId) { n++; if (!oldest || o.age > oldest.age) oldest = o; } }
    if (n < max || !oldest) return;
    onRemove?.(oldest);
    ctx.fx.kill(oldest);
  }
}
/** Count alive fx of beh `kind` for `spellId`. */
export function countFx(ctx: SimCtx, kind: string, spellId: string): number {
  const a = ctx.fx.active; let n = 0;
  for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.beh === kind && o.spellId === spellId) n++; }
  return n;
}
/** Alive fx by id (null when gone). */
export function fxById(ctx: SimCtx, id: number): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].id === id) return a[k].alive ? a[k] : null;
  return null;
}
/** Level params of the slot currently holding `spellId` (null when not owned). */
export function ownedParams(ctx: SimCtx, spellId: string): Readonly<Record<string, number>> | null {
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) { const s = slots[k]; if (s.id === spellId) return s.def.levels[s.level - 1]; }
  return null;
}
/** Slot index holding `spellId` (-1 when not owned). */
export function ownedSlot(ctx: SimCtx, spellId: string): number {
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === spellId) return k;
  return -1;
}

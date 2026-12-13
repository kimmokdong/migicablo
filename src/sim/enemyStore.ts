// Enemy struct-of-arrays store: the public EnemyStore fields (api.ts) + internal arrays shared by AI, movement,
// statuses and combat. Removal is swap-remove and happens ONLY in `reapEnemies` (one place, fixed order), so indices
// are stable within a step. Hold enemy references across steps by `id` and re-validate (`enemies.id[idx] === id`).

import type { EnemyStore } from './api';
import { EnemyState } from './api';
import { REACTION_N } from '../data/defs';

export const ENEMY_CAPACITY = 1536;
export const DYING_TIME = 0.7;           // seconds kept in Dying for death visuals
export const SPAWNING_TIME = 0.5;        // seconds of rise-in (not targetable, does not attack)

/** EnemyRt.flags bits */
export const EF = {
  Floating: 1,       // copied from def.floating
  Falling: 2,        // knocked over a Void edge; dies when fall timer ends (still drops XP at the edge)
  NoXp: 4,           // summoned / collapse wraiths: drop nothing
  Shielded: 8,       // frontal shield active (bulwark) — see AI
  Boss: 16,
  Summoned: 32,
  Seal: 64,          // spawned by a seal wave (counts for the seal)
  Sunk: 128,         // M5b sinkhole: fallen into a pit — not in the spatial grid (untargetable), no AI / contact, pinned
} as const;

export interface EnemyRt extends EnemyStore {
  nextId: number;
  // additive public fields (optional in api.ts for mock stores; always present here)
  ally: Uint8Array; grounded: Float32Array; stagger: Float32Array; shieldMax: Float32Array; spore: Float32Array; blind: Float32Array;
  blackFlame: Float32Array; stasis: Float32Array; sunk: Float32Array; graveDepth: Float32Array;
  fear: Float32Array; root: Float32Array; corrode: Float32Array; irradiate: Float32Array; dazzle: Float32Array; hex: Float32Array;
  ward: Uint8Array; innate: Uint8Array;
  guardPoi: Uint16Array;
  wardDmg: Float32Array;               // combat v3: damage taken while warded (erosion)
  innateT: Float32Array;               // combat v3: re-prime timer of the innate status
  primeHit: Float32Array;              // combat v3: damage of the last player-spell hit that applied a status (REACTION_SCALE)
  // combat v3 reaction ownership (statusOwner.ts): status-source index of the ONE spell that owns the status, 0 = shared
  oBurn: Int16Array; oWet: Int16Array; oChill: Int16Array; oFreeze: Int16Array; oShock: Int16Array; oPoison: Int16Array;
  oCurse: Int16Array; oAir: Int16Array; oPull: Int16Array;
  // ---- core internals
  flags: Uint16Array;
  speed: Float32Array;                 // current base move speed (m/s) after elite/mutation/instability
  contactDmg: Float32Array;
  armor: Float32Array;                 // 0..0.6
  mass: Float32Array;
  xp: Float32Array;
  dmgMul: Float32Array;                // outgoing damage multiplier (instability/elite/empowering aura)
  takenMul: Float32Array;              // incoming damage multiplier (e.g. bloomwisp aura < 1, curse handled separately)
  hoverY: Float32Array;                // hover height above ground
  // ---- AI (owned by enemyAI.ts; meaning per role documented there)
  aiState: Uint8Array; aiT: Float32Array; aiCd: Float32Array; aiX: Float32Array; aiZ: Float32Array; aiA: Float32Array; aiB: Float32Array;
  wantVx: Float32Array; wantVz: Float32Array;   // desired velocity from AI (m/s); movement integrates it
  // ---- statuses (owned by statuses.ts; authoritative timers; public 0..1 intensities are derived each step)
  burnT: Float32Array; burnDps: Float32Array;
  wetT: Float32Array;
  chillAmt: Float32Array; chillT: Float32Array;   // chill accumulation 0..1 (1 → freeze)
  frozenT: Float32Array;
  shockT: Float32Array;
  poisonN: Float32Array; poisonT: Float32Array; poisonDps: Float32Array;
  curseT: Float32Array; curseAmt: Float32Array;
  staggerT: Float32Array;
  airT: Float32Array;
  pullT: Float32Array; pullX: Float32Array; pullZ: Float32Array; pullStr: Float32Array;
  kx: Float32Array; kz: Float32Array;  // knockback velocity (decays in movement)
  slowMul: Float32Array;               // 0..1 move speed multiplier from statuses (recomputed each step)
  statusDR: Float32Array;              // boss diminishing-returns accumulator
  icd: Float32Array;                   // [i * REACTION_N + r] reaction internal cooldown (s)
  lastEl: Int8Array;                   // last element index hit by (-1 none)
  fallT: Float32Array;
}

type AnyArr = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int8Array;

export function createEnemyStore(capacity = ENEMY_CAPACITY): EnemyRt {
  const f = () => new Float32Array(capacity);
  const s: EnemyRt = {
    count: 0, capacity, nextId: 1,
    id: new Uint32Array(capacity), type: new Uint16Array(capacity), mutation: new Uint32Array(capacity),
    state: new Uint8Array(capacity), stateTime: f(),
    x: f(), y: f(), z: f(), vx: f(), vz: f(), yaw: f(), radius: f(), scale: f(),
    hp: f(), maxHp: f(), shield: f(), anim: f(), attack: f(), hitFlash: f(),
    burn: f(), wet: f(), chill: f(), frozen: f(), shock: f(), poison: f(), curse: f(), airborne: f(),
    elite: new Uint8Array(capacity), deathElement: new Uint8Array(capacity),
    ally: new Uint8Array(capacity), grounded: f(), stagger: f(), shieldMax: f(), spore: f(), blind: f(), blackFlame: f(), stasis: f(), sunk: f(), graveDepth: f(),
    fear: f(), root: f(), corrode: f(), irradiate: f(), dazzle: f(), hex: f(),
    ward: new Uint8Array(capacity), innate: new Uint8Array(capacity), guardPoi: new Uint16Array(capacity), wardDmg: f(), innateT: f(), primeHit: f(),
    oBurn: new Int16Array(capacity), oWet: new Int16Array(capacity), oChill: new Int16Array(capacity), oFreeze: new Int16Array(capacity),
    oShock: new Int16Array(capacity), oPoison: new Int16Array(capacity), oCurse: new Int16Array(capacity), oAir: new Int16Array(capacity),
    oPull: new Int16Array(capacity),
    flags: new Uint16Array(capacity), speed: f(), contactDmg: f(), armor: f(), mass: f(), xp: f(), dmgMul: f(), takenMul: f(), hoverY: f(),
    aiState: new Uint8Array(capacity), aiT: f(), aiCd: f(), aiX: f(), aiZ: f(), aiA: f(), aiB: f(), wantVx: f(), wantVz: f(),
    burnT: f(), burnDps: f(), wetT: f(), chillAmt: f(), chillT: f(), frozenT: f(), shockT: f(),
    poisonN: f(), poisonT: f(), poisonDps: f(), curseT: f(), curseAmt: f(), staggerT: f(), airT: f(),
    pullT: f(), pullX: f(), pullZ: f(), pullStr: f(), kx: f(), kz: f(), slowMul: f(), statusDR: f(),
    icd: new Float32Array(capacity * REACTION_N), lastEl: new Int8Array(capacity), fallT: f(),
  };
  return s;
}

/** All per-index arrays (except icd, handled separately) — used by swap-remove and reset. Cached per store. */
const arrCache = new WeakMap<EnemyRt, AnyArr[]>();
function perIndexArrays(s: EnemyRt): AnyArr[] {
  let a = arrCache.get(s);
  if (!a) {
    a = [];
    for (const k of Object.keys(s) as Array<keyof EnemyRt>) {
      const v = s[k] as unknown;
      if (k === 'icd') continue;
      if (ArrayBuffer.isView(v) && (v as AnyArr).length === s.capacity) a.push(v as AnyArr);
    }
    arrCache.set(s, a);
  }
  return a;
}

/** Allocate a slot with every field zeroed (caller fills type/stats/position). Returns index or -1 if full. */
export function allocEnemy(s: EnemyRt): number {
  if (s.count >= s.capacity) return -1;
  const i = s.count++;
  const arrs = perIndexArrays(s);
  for (let k = 0; k < arrs.length; k++) arrs[k][i] = 0;
  s.icd.fill(0, i * REACTION_N, (i + 1) * REACTION_N);
  s.id[i] = s.nextId++;
  s.state[i] = EnemyState.Spawning;
  s.slowMul[i] = 1; s.dmgMul[i] = 1; s.takenMul[i] = 1; s.scale[i] = 1; s.lastEl[i] = -1;
  return i;
}

/** Swap-remove index i (last element moves into i). Only call from reapEnemies / dev killAll. */
export function removeEnemyAt(s: EnemyRt, i: number): void {
  const last = s.count - 1;
  if (i !== last) {
    const arrs = perIndexArrays(s);
    for (let k = 0; k < arrs.length; k++) arrs[k][i] = arrs[k][last];
    s.icd.copyWithin(i * REACTION_N, last * REACTION_N, (last + 1) * REACTION_N);
  }
  s.count = last;
}

/** Enter Dying (idempotent). The kill bookkeeping is done by deaths.ts killEnemy; this only flips state. */
export function markDying(s: EnemyRt, i: number, elementIndex: number): void {
  if (s.state[i] === EnemyState.Dying) return;
  s.state[i] = EnemyState.Dying;
  s.stateTime[i] = 0;
  s.deathElement[i] = elementIndex < 0 ? 255 : elementIndex;
  s.hp[i] = 0;
  s.wantVx[i] = 0; s.wantVz[i] = 0; s.attack[i] = 0;
}

/** Remove enemies whose Dying time elapsed. Iterates from the end so swap-remove never skips an element. */
export function reapEnemies(s: EnemyRt): void {
  for (let i = s.count - 1; i >= 0; i--) {
    if (s.state[i] === EnemyState.Dying && s.stateTime[i] >= DYING_TIME) removeEnemyAt(s, i);
  }
}

/** Find the current index of a stable id, using a hint index first. -1 if gone or dying. */
/** Fifth pass (2026-12-12): out of reach of ground-anchored effects (runes, pools, ground waves, trails). Floating enemies
 *  are, unless grounded — but never the Calamity: it hovers 1.7 m on a body three times human size, so ground effects
 *  under it reach it (before, every ground trigger / pool skipped the one boss of the game). */
export function hovers(e: { flags: ArrayLike<number> }, i: number): boolean {
  return (e.flags[i] & EF.Floating) !== 0 && (e.flags[i] & EF.Boss) === 0;
}
export function resolveEnemy(s: EnemyRt, id: number, hint: number): number {
  if (hint >= 0 && hint < s.count && s.id[hint] === id) return s.state[hint] === EnemyState.Dying ? -1 : hint;
  for (let i = 0; i < s.count; i++) if (s.id[i] === id) return s.state[i] === EnemyState.Dying ? -1 : i;
  return -1;
}

export function isAlive(s: EnemyRt, i: number): boolean { return s.state[i] === EnemyState.Alive; }

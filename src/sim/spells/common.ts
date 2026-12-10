// [W3] Shared helpers for spell behaviour modules: cast context (area/duration/count mods), fx spawning with spell
// metadata, reusable HitSpec, shape hits (circle/capsule/ring), chain-lightning search. No per-hit allocation.
import type { SimCtx, SpellSlotRt } from '../ctx';
import type { SpellDef, SpellLevel } from '../../data/defs';
import type { ElementId } from '../../data/elements';
import { SPELLS } from '../../data/spells';
import { EnemyState } from '../api';
import { MutationFlag } from '../../data/defs';
import { fxCanHit, type FxRt, type FxSpawn } from '../fx';
import { hitEnemy, type HitSpec } from '../combat';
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
  cast(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, t: Target): void;
}

/** Per-cast scalars computed by the framework before calling `cast` (read-only for behaviours). */
export const CAST = {
  slotIdx: -1,
  def: null as SpellDef | null,
  area: 1,                             // radius/size multiplier: (1 + mods.area) × (ult ? 1.3 : 1)
  dur: 1,                              // zone/summon lifetime multiplier: 1 + mods.duration
  extra: 0,                            // flat extra projectiles/blades/lances (mods.projectiles)
  pierce: 0,                           // flat extra pierce
  chains: 0,                           // flat extra chain jumps (mods.chains)
  speed: 1,                            // projectile speed multiplier
  range: 10,
};

export function beginCast(ctx: SimCtx, slotIdx: number, slot: SpellSlotRt, range: number): void {
  const m = ctx.mods;
  const ult = ctx.player.ultActive > 0;
  CAST.slotIdx = slotIdx; CAST.def = slot.def; CAST.range = range;
  CAST.area = (1 + (m ? m.area : 0)) * (ult ? 1.3 : 1);
  CAST.dur = 1 + (m ? m.duration : 0);
  CAST.extra = Math.max(0, Math.round(m ? m.projectiles : 0));
  CAST.pierce = Math.max(0, Math.round(m ? m.pierce : 0));
  CAST.chains = Math.max(0, Math.round(m ? m.chains : 0));
  CAST.speed = 1 + (m ? m.projSpeed : 0);
}

/** Deterministic visual seed (no RNG stream consumption). */
export function visSeed(ctx: SimCtx): number {
  const s = ++ctx.spells.castSeq;
  const v = Math.sin(s * 12.9898 + ctx.tick * 78.233) * 43758.5453;
  return v - Math.floor(v);
}

/** Spawn a spell FxEntity carrying the current cast's spell metadata (overridable via `s`). */
export function spawnSpellFx(ctx: SimCtx, slot: SpellSlotRt, s: FxSpawn): FxRt | null {
  s.spellId ??= slot.id; s.elements ??= slot.def.elements; s.level ??= slot.level; s.tier ??= slot.def.tier;
  s.owner ??= CAST.slotIdx; s.ownerId ??= slot.id; s.params ??= slot.def.levels[slot.level - 1];
  return ctx.fx.spawn(visSeed(ctx), s);
}
/** Spawn a child fx inheriting spell metadata from a parent fx. */
export function spawnChildFx(ctx: SimCtx, parent: FxRt, s: FxSpawn): FxRt | null {
  s.spellId ??= parent.spellId; s.elements ??= parent.elements; s.level ??= parent.level; s.tier ??= parent.tier;
  s.owner ??= parent.owner; s.ownerId ??= parent.ownerId; s.params ??= parent.params; s.depth ??= parent.depth;
  return ctx.fx.spawn(visSeed(ctx), s);
}

// ---------------------------------------------------------------------------------------------------------------
// HitSpec reuse

export const H: HitSpec = { amount: 0, elements: ['fire'], spellId: '', slot: -1 };
function resetSpec(s: HitSpec): void {
  s.groundOnly = false; s.dot = false; s.noCrit = false; s.depth = 0;
  s.status = undefined; s.statusPower = undefined; s.statusDur = undefined;
  s.status2 = undefined; s.status2Power = undefined; s.status2Dur = undefined;
  s.knock = 0; s.knockX = undefined; s.knockZ = undefined; s.originX = undefined; s.originZ = undefined;
  s.purge = false; s.heavy = false; s.shatter = false; s.reaction = false; s.lifesteal = 0; s.fromReaction = undefined;
}
/** HitSpec for damage produced by fx `fx` (amount = fx.dmg unless overridden). */
export function fxSpec(fx: FxRt, amount = fx.dmg): HitSpec {
  resetSpec(H);
  H.amount = amount; H.elements = fx.elements; H.spellId = fx.spellId; H.slot = fx.owner; H.depth = fx.depth;
  H.groundOnly = !!SPELLS[fx.spellId]?.groundOnly;
  return H;
}
/** HitSpec for an instant hit of the slot being cast. */
export function slotSpec(slot: SpellSlotRt, amount: number): HitSpec {
  resetSpec(H);
  H.amount = amount; H.elements = slot.def.elements; H.spellId = slot.id; H.slot = CAST.slotIdx; H.depth = 0;
  H.groundOnly = !!slot.def.groundOnly;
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
}
/** Chain from `first`: hits first then jumps to the nearest unvisited enemy; emits one `chain` event (+1 per fork).
 *  `spec.amount` is the first hit's damage; each jump multiplies by falloff. Conductive-hull enemies add +1 jump.
 *  Does NOT reset the visited set (call chainReset() first for a fresh bolt). Returns targets hit. */
export function chainStrike(ctx: SimCtx, first: number, spec: HitSpec, o: ChainOpts): number {
  const e = ctx.enemies;
  if (first < 0 || e.state[first] !== EnemyState.Alive) return 0;
  const pts: number[] = [];
  if (!Number.isNaN(o.fromX)) pts.push(o.fromX, o.fromY, o.fromZ);
  const base = spec.amount;
  let cur = first; let jumps = o.jumps; let hits = 0; let amt = base;
  for (let j = 0; j <= jumps && cur >= 0; j++) {
    const cx = e.x[cur], cy = e.y[cur] + 1, cz = e.z[cur];
    chainMark(e.id[cur]);
    pts.push(cx, cy, cz);
    if ((e.mutation[cur] & MutationFlag.conductiveHull) !== 0 && jumps < o.jumps + 3) jumps++;
    spec.amount = amt;
    hitEnemy(ctx, cur, spec);
    hits++;
    if (j === jumps) break;
    const next = nearestUnvisited(ctx, cx, cz, o.jumpR);
    if (o.fork > 0 && next >= 0 && ctx.rng.combat.next() < o.fork) {
      const f2 = nearestUnvisited(ctx, cx, cz, o.jumpR, next);
      if (f2 >= 0) {
        chainMark(e.id[f2]);
        ctx.events.push({ t: 'chain', kind: o.kind, points: [cx, cy, cz, e.x[f2], e.y[f2] + 1, e.z[f2]], elements: o.elements, power: (o.power ?? 1) * 0.7 });
        spec.amount = amt * o.falloff;
        hitEnemy(ctx, f2, spec);
        hits++;
      }
    }
    cur = next;
    amt *= o.falloff;
  }
  spec.amount = base;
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

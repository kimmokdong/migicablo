// [W3] Status application & ticking — docs/ELEMENTAL_INTERACTIONS.md §1 (status table, buckets, Tenacity).
// Authoritative timers live in EnemyRt internals + the extra columns below; public 0..1 intensities, `grounded`,
// `stagger`, `shieldMax` and `slowMul` are derived every step. DoTs (burn, poison) tick every 0.5 s through
// hitEnemy({dot:true}) with the tick phase staggered by index.
//
// Units: burn power = dps · poison power = stacks added · chill power = stacks added · curse power = damage-taken bonus
// · crush power = bonus · pull power = m/s · others: power unused.
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import { MutationFlag } from '../data/defs';
import { COMBAT, REACTION_COUNT, REACTION_PARAMS, STATUS, type ExtStatusId } from '../data/reactions';
import { INNATE } from '../data/enemies';
import { OWNER, ownerIndex } from './statusOwner';
import { RESONANCE } from '../data/environment';
import { SIM_DT, EnemyState } from './api';
import { EF, type EnemyRt } from './enemyStore';
import { hitEnemy, KILL, type HitSpec } from './combat';
import { weatherMul, weatherAdd, resonanceFactor, lawGround } from './environment';
import { hasLaw, triggerLaw } from './worldLaws';
import { queryCircle } from './spatial';

// ---------------------------------------------------------------------------------------------------------------
// Extra SoA columns (attached before the first allocEnemy so enemyStore swap-removes them)

export interface StatusColumns {
  burnSrc: Uint8Array; poisonSrc: Uint8Array; curseSrc: Uint8Array;
  heat: Float32Array;          // Burn Heat stacks (0..3(+1))
  pitHeat: Float32Array;       // hellfire pit Heat (combust at 5)
  freezeImmT: Float32Array; stunIcd: Float32Array; airIcd: Float32Array; staggerIcd: Float32Array;
  groundedT: Float32Array; crushT: Float32Array; markT: Float32Array; blightT: Float32Array; magnetT: Float32Array;
  tenImmT: Float32Array; statueT: Float32Array; poisonCap: Float32Array; collideN: Float32Array;
  slowT: Float32Array; slowAmt: Float32Array;   // generic zone slow (umbral field, well tethers)
  sporeT: Float32Array;        // M3 plagueSpores: spored until this ctx.time (0 = never)
  blindT: Float32Array;        // M3 voidVeil: blinded until this ctx.time (enemyAI: loses its target)
  // M5b (seconds left unless noted): blackFlame DoT + tier · blazingBile Volatile · stasisHex Stasis + stored raw damage ·
  // sinkhole Sunk · flashRail Ionized · thunderRavens mark + hit count in the current 2 s window (ravenW = window start time)
  bfT: Float32Array; bfTier: Float32Array; volatileT: Float32Array; stasisT: Float32Array; stasisDmg: Float32Array;
  graveUntil: Float32Array; sunkT: Float32Array; ionT: Float32Array; ravenT: Float32Array; ravenN: Float32Array; ravenW: Float32Array; bfRadT: Float32Array;
  // M5c (seconds left): Fear (+ re-fear immunity), Root, Corroded, Irradiated (+ its poison-tick bonus), Dazzled, slick
  // ice (frozenTide), Hexed (plagueThralls); aggro = fx id of the ally this enemy targets (0 = the player) + re-roll timer
  fearT: Float32Array; fearIcd: Float32Array; rootT: Float32Array; corrodeT: Float32Array; irradT: Float32Array; irradAmp: Float32Array;
  dazzleT: Float32Array; slickT: Float32Array; hexT: Float32Array; aggroId: Float32Array; aggroT: Float32Array;
  rIcd: Float32Array[];        // per-reaction ICD columns (index = REACTIONS index)
}
export const GRAVE_TIME = 0.68;

type ERt = EnemyRt & StatusColumns;

export function statusColumns(store: EnemyRt): ERt {
  if ('burnSrc' in store) return store as ERt;
  const c = store.capacity;
  const f = () => new Float32Array(c);
  const cols: Record<string, unknown> = {
    burnSrc: new Uint8Array(c), poisonSrc: new Uint8Array(c), curseSrc: new Uint8Array(c),
    heat: f(), pitHeat: f(), freezeImmT: f(), stunIcd: f(), airIcd: f(), staggerIcd: f(), groundedT: f(), crushT: f(),
    markT: f(), blightT: f(), magnetT: f(), tenImmT: f(), statueT: f(), poisonCap: f(), collideN: f(), slowT: f(), slowAmt: f(), sporeT: f(), blindT: f(),
    bfT: f(), bfTier: f(), volatileT: f(), stasisT: f(), stasisDmg: f(), graveUntil: f(), sunkT: f(), ionT: f(), ravenT: f(), ravenN: f(), ravenW: f(), bfRadT: f(),
    fearT: f(), fearIcd: f(), rootT: f(), corrodeT: f(), irradT: f(), irradAmp: f(), dazzleT: f(), slickT: f(), hexT: f(), aggroId: f(), aggroT: f(),
  };
  const rIcd: Float32Array[] = [];
  for (let r = 0; r < REACTION_COUNT; r++) { const a = f(); rIcd.push(a); cols['rIcd' + r] = a; }  // named → swap-removed
  Object.assign(store, cols);
  (store as ERt).rIcd = rIcd;
  // public optional api.ts channels
  const s = store as EnemyRt & { grounded?: Float32Array; stagger?: Float32Array; shieldMax?: Float32Array };
  if (!s.grounded) s.grounded = f();
  if (!s.stagger) s.stagger = f();
  if (!s.shieldMax) s.shieldMax = f();
  return store as ERt;
}

/** Intern a spell id for status attribution (1-based, 0 = none). */
export function statusSourceIndex(ctx: SimCtx, spellId: string): number {
  return ownerIndex(ctx.spells.srcNames, spellId);
}
export function statusSourceName(ctx: SimCtx, idx: number): string {
  return idx > 0 ? ctx.spells.srcNames[idx - 1] ?? '' : '';
}

/** Set the spell source used by subsequent applyStatus calls (attribution AND reaction ownership, statusOwner.ts);
 *  returns the previous value (restore it after). */
export function setStatusSource(src: number): number { const p = OWNER.cur; OWNER.cur = src; return p; }
/** Optional overrides for the next applyStatus calls (set by spells, reset by the caller). */
export const STATUS_OVR = { freezeDur: 0, poisonCap: 0, isIce: false };

// ---------------------------------------------------------------------------------------------------------------
// Helpers

export function isBossLike(e: EnemyRt, i: number): boolean { return (e.flags[i] & EF.Boss) !== 0 || e.elite[i] === 2; }
export function isBoss(e: EnemyRt, i: number): boolean { return (e.flags[i] & EF.Boss) !== 0; }

/** Grounded = floating enemy forced down (pulled / frozen / slammed). */
export function isGrounded(e: EnemyRt, i: number): boolean {
  const x = e as ERt;
  return x.groundedT[i] > 0 || e.frozenT[i] > 0;
}

function emitStatus(ctx: SimCtx, i: number, status: string): void {
  const sc = ctx.stats?.statusCounts;
  if (sc) sc[status] = (sc[status] ?? 0) + 1;
  // run record: statuses applied per spell (the current status source; stat preview / level-up screen)
  const sbs = ctx.stats?.statusesBySpell;
  const src = OWNER.cur > 0 ? ctx.spells.srcNames[OWNER.cur - 1] : '';
  if (sbs && src) { const m = sbs[src] ??= {}; m[status] = (m[status] ?? 0) + 1; }
  const sp = ctx.spells;
  if (sp.statusEvents >= 30) return;          // docs §6: status events rate-limited to 30/s
  sp.statusEvents++;
  const e = ctx.enemies;
  ctx.events.push({ t: 'status', enemy: e.id[i], status, x: e.x[i], y: e.y[i] + 1, z: e.z[i] });
}

/** Tenacity (docs §1.3) for mini-bosses/bosses: returns the control-duration multiplier (0 = immune) and counts it. */
function controlMul(ctx: SimCtx, e: ERt, i: number): number {
  if (!isBossLike(e, i)) return 1;
  if (e.tenImmT[i] > 0) return 0;
  const mul = 1 / (1 + COMBAT.tenacityK * e.statusDR[i]);
  e.statusDR[i] += 1;
  if (e.statusDR[i] >= COMBAT.tenacityImmuneAt) {
    e.statusDR[i] = 0;
    e.tenImmT[i] = COMBAT.tenacityImmune;
    emitStatus(ctx, i, 'tenacity');          // floating label "저항"
  }
  return mul;
}

export function freezeThreshold(ctx: SimCtx, e: EnemyRt, i: number): number {
  const elite = e.elite[i] > 0;
  let t: number = elite ? STATUS.chill.eliteThreshold : STATUS.chill.threshold;
  if (resonanceFactor(ctx, 'ice') > 0) t = elite ? RESONANCE.ice.eliteThreshold : RESONANCE.ice.threshold;
  t += weatherAdd(ctx, 'freezeThresholdAdd');
  if (ctx.mods?.rules.has('fastFreeze')) t -= 1;
  return Math.max(2, t);
}

function freezeDuration(ctx: SimCtx, e: EnemyRt, i: number, base: number): number {
  let d = e.elite[i] > 0 ? Math.min(base, STATUS.freeze.elite) : base;
  d = (d + weatherAdd(ctx, 'freezeDurAdd')) * weatherMul(ctx, 'freezeDurMul');
  if (resonanceFactor(ctx, 'ice') >= 2) d += RESONANCE.ice.boostedFreezeAdd;
  return d;
}

/** Effective Burn dps (Heat bonus, boss DoT efficiency). */
export function burnDps(e: EnemyRt, i: number): number {
  const x = e as ERt;
  return e.burnDps[i] * (1 + STATUS.burn.heatDps * x.heat[i]) * (isBoss(e, i) ? STATUS.burn.bossDot : 1);
}

// ---------------------------------------------------------------------------------------------------------------

// ---- reaction ownership (statusOwner.ts) -------------------------------------------------------------------------
type OwnCols = { oBurn: Int16Array; oWet: Int16Array; oChill: Int16Array; oFreeze: Int16Array; oShock: Int16Array;
  oPoison: Int16Array; oCurse: Int16Array; oAir: Int16Array; oPull: Int16Array };
const UP = new Uint8Array(9);
function upMask(e: ERt, i: number): void {
  UP[0] = e.burnT[i] > 0 ? 1 : 0; UP[1] = e.wetT[i] > 0 ? 1 : 0; UP[2] = e.chillAmt[i] > 0 ? 1 : 0;
  UP[3] = e.frozenT[i] > 0 ? 1 : 0; UP[4] = e.shockT[i] > 0 ? 1 : 0; UP[5] = e.poisonN[i] > 0 ? 1 : 0;
  UP[6] = e.curseT[i] > 0 ? 1 : 0; UP[7] = e.airT[i] > 0 ? 1 : 0; UP[8] = e.pullT[i] > 0 || e.groundedT[i] > 0 ? 1 : 0;
}
function ownCol(e: ERt, k: number): Int16Array {
  const o = e as unknown as OwnCols;
  return k === 0 ? o.oBurn : k === 1 ? o.oWet : k === 2 ? o.oChill : k === 3 ? o.oFreeze : k === 4 ? o.oShock
    : k === 5 ? o.oPoison : k === 6 ? o.oCurse : k === 7 ? o.oAir : o.oPull;
}
const KIND_OF: Partial<Record<ExtStatusId, number>> = { burn: 0, wet: 1, chill: 2, freeze: 3, shock: 4, poison: 5, curse: 6, airborne: 7, pull: 8, grounded: 8 };
/** After a status write: a status that just came up is owned by OWNER.cur; one that was up and is refreshed by a
 *  different source (`touched`) becomes shared (0). `was` = the up-mask before the write (a copy of UP). */
function settleOwners(e: ERt, i: number, was: Uint8Array, touched: number, touched2 = -1): void {
  upMask(e, i);
  const cur = OWNER.cur;
  for (let k = 0; k < 9; k++) {
    if (!UP[k]) continue;
    const col = ownCol(e, k);
    if (!was[k]) col[i] = cur;
    else if ((k === touched || k === touched2) && col[i] !== cur) col[i] = 0;
  }
}
const WAS = new Uint8Array(9);
/** A behaviour wrote a status column directly (not through applyStatus): settle the owner of `kind` as if applied. */
export function markStatusOwner(ctx: SimCtx, i: number, kind: 'burn' | 'wet' | 'chill' | 'freeze' | 'shock' | 'poison' | 'curse' | 'airborne' | 'pull', wasUp: boolean): void {
  const e = statusColumns(ctx.enemies);
  const k = KIND_OF[kind]!;
  const col = ownCol(e, k);
  if (!wasUp) col[i] = OWNER.cur; else if (col[i] !== OWNER.cur) col[i] = 0;
}
/** Owner of a reaction status on enemy i: the spell's status-source index, or 0 = shared / none. */
export function statusOwner(e: ERt, i: number, kind: 'burn' | 'wet' | 'chill' | 'freeze' | 'shock' | 'poison' | 'curse' | 'airborne' | 'pull'): number {
  return ownCol(e, KIND_OF[kind]!)[i];
}
/** Make every reaction status on enemy i shared (innate re-prime, environment writes). */
export function shareStatuses(e: ERt, i: number): void { for (let k = 0; k < 9; k++) ownCol(e, k)[i] = 0; }

export function applyStatus(ctx: SimCtx, i: number, status: ExtStatusId, power: number, duration: number, depth: number): void {
  const e = statusColumns(ctx.enemies);
  if (i < 0 || i >= e.count || e.state[i] !== EnemyState.Alive || e.ally[i]) return;
  const kind = KIND_OF[status];
  if (kind === undefined) { applyStatusRaw(ctx, i, status, power, duration, depth); return; }
  upMask(e, i); WAS.set(UP);
  const was = WAS.slice();                      // nested applyStatus calls reuse WAS
  applyStatusRaw(ctx, i, status, power, duration, depth);
  if (e.state[i] === EnemyState.Alive) settleOwners(e, i, was, kind, status === 'chill' ? 3 : -1);
}

function applyStatusRaw(ctx: SimCtx, i: number, status: ExtStatusId, power: number, duration: number, depth: number): void {
  const e = statusColumns(ctx.enemies);
  const mods = ctx.mods;
  const boss = isBoss(e, i);
  const elite = e.elite[i] > 0;
  let dur = duration * (1 + (mods ? mods.statusDuration : 0));
  const potency = 1 + (mods ? mods.statusPotency : 0);
  let isNew = false;
  switch (status) {
    case 'burn': {
      dur *= weatherMul(ctx, 'burnDuration') * (mods?.rules.has('burnDuration') ? 1.15 : 1);
      const dps = power * potency * weatherMul(ctx, 'burnDps');
      isNew = e.burnT[i] <= 0;
      if (isNew) { e.burnDps[i] = dps; e.heat[i] = 0; }
      else {
        e.burnDps[i] = Math.max(e.burnDps[i], dps);
        const cap = STATUS.burn.heatCap + weatherAdd(ctx, 'heatCapAdd') + (resonanceFactor(ctx, 'fire') >= 2 ? 1 : 0);
        e.heat[i] = Math.min(cap, e.heat[i] + 1);
      }
      if (dur > e.burnT[i]) e.burnT[i] = dur;
      if (OWNER.cur) e.burnSrc[i] = OWNER.cur;
      break;
    }
    case 'wet': {
      dur *= weatherMul(ctx, 'wetDuration');
      isNew = e.wetT[i] <= 0;
      if (dur > e.wetT[i]) e.wetT[i] = dur;
      break;
    }
    case 'chill': {
      if (mods?.rules.has('longChill')) dur *= 1.2;
      const t = Math.max(STATUS.chill.duration, dur);
      if (t > e.chillT[i]) e.chillT[i] = t;
      if (e.frozenT[i] > 0) break;
      isNew = e.chillAmt[i] <= 0;
      let add = power;
      if (STATUS_OVR.isIce && e.wetT[i] > 0) add += STATUS.wet.extraChill;
      const thr = freezeThreshold(ctx, e, i);
      if (boss) { e.chillAmt[i] = Math.min(STATUS.chill.bossStackCap, e.chillAmt[i] + add); break; }
      e.chillAmt[i] += add;
      if (e.freezeImmT[i] > 0) { e.chillAmt[i] = Math.min(e.chillAmt[i], thr - 1); break; }
      if (e.chillAmt[i] >= thr) {
        e.chillAmt[i] = 0;
        applyStatus(ctx, i, 'freeze', 1, STATUS_OVR.freezeDur || STATUS.freeze.duration, depth);
        isNew = false;
      }
      break;
    }
    case 'freeze': {
      if (boss || e.freezeImmT[i] > 0) break;
      const cm = controlMul(ctx, e, i);
      if (cm <= 0) break;
      const d = freezeDuration(ctx, e, i, dur) * cm;
      isNew = e.frozenT[i] <= 0;
      if (d > e.frozenT[i]) e.frozenT[i] = d;
      e.chillAmt[i] = 0;
      break;
    }
    case 'shock': {
      if (mods?.rules.has('longShock')) dur *= 1.2;
      isNew = e.shockT[i] <= 0;
      if (dur > e.shockT[i]) e.shockT[i] = dur;
      // micro-stun (as a staggerT pulse) with a per-enemy ICD
      if (!boss && e.stunIcd[i] <= 0) {
        const cm = controlMul(ctx, e, i);
        const st = (elite ? STATUS.shock.eliteStun : STATUS.shock.stun) * cm;
        if (st > 0 && e.staggerT[i] < st) e.staggerT[i] = st;
        e.stunIcd[i] = resonanceFactor(ctx, 'lightning') > 0 ? RESONANCE.lightning.stunIcd : STATUS.shock.stunIcd;
      }
      break;
    }
    case 'stun': {
      if (boss) break;
      const cm = controlMul(ctx, e, i);
      const d = dur * cm;
      if (d > e.staggerT[i]) e.staggerT[i] = d;
      break;
    }
    case 'poison': {
      isNew = e.poisonN[i] <= 0;
      const cap = Math.max(e.poisonCap[i], STATUS_OVR.poisonCap, STATUS.poison.maxStacks) +
        (resonanceFactor(ctx, 'poison') > 0 ? RESONANCE.poison.stackCap : 0);
      if (STATUS_OVR.poisonCap > e.poisonCap[i]) e.poisonCap[i] = STATUS_OVR.poisonCap;
      e.poisonN[i] = Math.min(cap, e.poisonN[i] + Math.max(1, Math.round(power)));
      e.poisonDps[i] = STATUS.poison.perStackDps * potency;
      const d = Math.max(dur, STATUS.poison.duration);
      if (d > e.poisonT[i]) e.poisonT[i] = d;
      if (OWNER.cur) e.poisonSrc[i] = OWNER.cur;
      break;
    }
    case 'curse': {
      dur += weatherAdd(ctx, 'curseDurationAdd');
      // combat v3: a curse is felt — × STATUS.curse.mul of the spell's value (boss capped at STATUS.curse.boss)
      const amt = boss ? Math.min(power * STATUS.curse.mul, STATUS.curse.boss) : power * STATUS.curse.mul + (resonanceFactor(ctx, 'dark') >= 2 ? RESONANCE.dark.boostedCurse : 0);
      isNew = e.curseT[i] <= 0;
      e.curseAmt[i] = isNew ? amt : Math.max(e.curseAmt[i], amt);
      if (dur > e.curseT[i]) e.curseT[i] = dur;
      if (OWNER.cur) e.curseSrc[i] = OWNER.cur;
      break;
    }
    case 'slow': {
      // generic slow (power = fraction removed); strongest wins, joins the slow bucket
      if (e.slowT[i] <= 0 || power >= e.slowAmt[i]) e.slowAmt[i] = power;
      if (dur > e.slowT[i]) e.slowT[i] = dur;
      break;
    }
    case 'crush': {
      isNew = e.crushT[i] <= 0;
      if (dur > e.crushT[i]) e.crushT[i] = dur;
      break;
    }
    case 'stagger': {
      if (boss || e.staggerIcd[i] > 0) break;
      const cm = controlMul(ctx, e, i);
      const d = (elite ? Math.min(dur, STATUS.stagger.elite) : dur) * cm;
      if (d <= 0) break;
      isNew = e.staggerT[i] <= 0;
      if (d > e.staggerT[i]) e.staggerT[i] = d;
      e.staggerIcd[i] = STATUS.stagger.icd;
      e.attack[i] = 0;                         // interrupt the current attack
      break;
    }
    case 'airborne': {
      if (boss) break;
      if (elite) { applyStatus(ctx, i, 'stagger', 1, STATUS.stagger.duration, depth); break; }
      if (e.airIcd[i] > 0) break;
      const d = Math.min(STATUS.airborne.max, Math.max(STATUS.airborne.min, dur)) * weatherMul(ctx, 'airborneDuration') * (hasLaw(ctx, 'feather') ? 1.5 : 1);
      isNew = e.airT[i] <= 0;
      if (d > e.airT[i]) e.airT[i] = d;
      e.airIcd[i] = STATUS.airborne.icd;
      break;
    }
    case 'grounded': {
      isNew = e.groundedT[i] <= 0 && (e.flags[i] & EF.Floating) !== 0;
      if (dur > e.groundedT[i]) e.groundedT[i] = dur;
      e.airT[i] = 0;
      break;
    }
    case 'pull': {
      if (dur > e.pullT[i]) e.pullT[i] = dur;
      e.pullStr[i] = power;
      break;
    }
    case 'purge': {
      const had = e.shield[i] > 0;
      const ex = e as ERt & { baseDamage?: Float32Array; shieldQuiet?: Float32Array };
      if (ex.shieldQuiet) ex.shieldQuiet[i] = 0;           // no shield regeneration for a while
      if (ex.baseDamage && ex.baseDamage[i] > 0 && e.dmgMul[i] > ex.baseDamage[i]) { e.dmgMul[i] = ex.baseDamage[i]; isNew = true; }
      if (had) isNew = true;
      break;
    }
  }
  if (isNew) emitStatus(ctx, i, status);
}

/** Pull enemy i toward (x,z) at `str` m/s for `dur` s (elite ×0.33, mini-boss ×0.15, boss 0); pulled → Grounded. */
export function applyPull(ctx: SimCtx, i: number, x: number, z: number, str: number, dur: number): void {
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive || e.ally[i] || isBoss(e, i)) return;
  let s = str * weatherMul(ctx, 'pullStrength');
  if (e.elite[i] === 1) s *= STATUS.pull.elite; else if (e.elite[i] === 2) s *= STATUS.pull.miniBoss;
  if (e.magnetT[i] > 0) s *= 2;
  if (e.pullT[i] > 0 && e.pullStr[i] > s) return;
  e.pullX[i] = x; e.pullZ[i] = z; e.pullStr[i] = s;
  markStatusOwner(ctx, i, 'pull', e.pullT[i] > 0 || e.groundedT[i] > 0);
  if (e.pullT[i] < dur) e.pullT[i] = dur;
  const g = dur + STATUS.pull.groundedAfter;
  if (e.groundedT[i] < g) {
    if (e.groundedT[i] <= 0 && (e.flags[i] & EF.Floating) !== 0) emitStatus(ctx, i, 'grounded');
    e.groundedT[i] = g;
  }
}

/** Vulnerability bucket (docs §1.2): curse + crush (+ extra), capped +50 % (mini-boss +40 %, boss +30 %). */
export function vulnerability(e: EnemyRt, i: number): number {
  const x = e as ERt;
  let v = 0;
  if (e.curseT[i] > 0) v += e.curseAmt[i];
  if (x.crushT[i] > 0) v += isBoss(e, i) ? STATUS.crush.boss : STATUS.crush.power;
  const cap = isBoss(e, i) ? COMBAT.vulnCapBoss : e.elite[i] === 2 ? COMBAT.vulnCapMiniBoss : COMBAT.vulnCap;
  return Math.min(cap, v);
}

/** Lowest allowed slowMul (slow bucket cap) for enemy i. */
export function slowFloor(e: EnemyRt, i: number): number {
  return 1 - (isBoss(e, i) ? COMBAT.slowCapBoss : e.elite[i] > 0 ? COMBAT.slowCapElite : COMBAT.slowCap);
}

// ---------------------------------------------------------------------------------------------------------------
// Per-step update

const DOT: HitSpec = { amount: 0, elements: ['fire'], spellId: '', slot: -1, dot: true, noCrit: true };
const FIRE: ElementId[] = ['fire'];
const POISON: ElementId[] = ['poison'];
const DOT_STEPS = Math.max(1, Math.round(COMBAT.dotInterval / SIM_DT));
const QS = new Int32Array(2048);

/** M5b: the Black Flame DoT tick (set by behaviours/blackFlame.ts; called every DoT interval for a burning enemy). */
export const BF_HOOK: { tick: ((ctx: SimCtx, i: number) => void) | null } = { tick: null };

export function updateStatuses(ctx: SimCtx): void {
  const e = statusColumns(ctx.enemies);
  const dt = ctx.dt;
  const tick = ctx.tick;
  const sp = ctx.spells;
  if (tick % 60 === 0) sp.statusEvents = 0;
  const wetNoExpire = resonanceFactor(ctx, 'water') > 0;
  const fireRes = resonanceFactor(ctx, 'fire') > 0;
  const tenDecay = COMBAT.tenacityImmuneAt / COMBAT.tenacityWindow * dt;
  const rIcd = e.rIcd;
  const grounded = (e as EnemyRt).grounded!, stagger = (e as EnemyRt).stagger!, shieldMax = (e as EnemyRt).shieldMax!;
  const spore = (e as EnemyRt).spore, blind = (e as EnemyRt).blind;
  const blackFlame = (e as EnemyRt).blackFlame, stasis = (e as EnemyRt).stasis, sunk = (e as EnemyRt).sunk;
  const { fear, root, corrode, irradiate, dazzle, hex } = e as EnemyRt;
  for (let i = 0; i < e.count; i++) {
    const st = e.state[i];
    if (st !== EnemyState.Alive) {
      if (st === EnemyState.Spawning) e.slowMul[i] = 1;
      continue;
    }
    for (let r = 0; r < rIcd.length; r++) if (rIcd[r][i] > 0) rIcd[r][i] -= dt;
    if (e.statusDR[i] > 0) e.statusDR[i] = Math.max(0, e.statusDR[i] - tenDecay);
    if (e.tenImmT[i] > 0) e.tenImmT[i] -= dt;
    // timers
    if (e.burnT[i] > 0) { e.burnT[i] -= dt; if (e.burnT[i] <= 0) { e.burnT[i] = 0; e.burnDps[i] = 0; e.heat[i] = 0; } }
    if (e.wetT[i] > 0 && !wetNoExpire) { e.wetT[i] -= dt; if (e.wetT[i] < 0) e.wetT[i] = 0; }
    if (e.chillT[i] > 0) { e.chillT[i] -= dt; if (e.chillT[i] <= 0) { e.chillT[i] = 0; e.chillAmt[i] = 0; } }
    if (e.frozenT[i] > 0) { e.frozenT[i] -= dt; if (e.frozenT[i] <= 0) { e.frozenT[i] = 0; e.freezeImmT[i] = STATUS.freezeImmunity; } }
    if (e.freezeImmT[i] > 0) e.freezeImmT[i] -= dt;
    if (e.shockT[i] > 0) { e.shockT[i] -= dt; if (e.shockT[i] < 0) e.shockT[i] = 0; }
    if (e.stunIcd[i] > 0) e.stunIcd[i] -= dt;
    if (e.poisonT[i] > 0) { e.poisonT[i] -= dt; if (e.poisonT[i] <= 0) { e.poisonT[i] = 0; e.poisonN[i] = 0; e.poisonCap[i] = 0; } }
    if (e.curseT[i] > 0) { e.curseT[i] -= dt; if (e.curseT[i] <= 0) { e.curseT[i] = 0; e.curseAmt[i] = 0; } }
    if (e.crushT[i] > 0) e.crushT[i] -= dt;
    if (e.slowT[i] > 0) { e.slowT[i] -= dt; if (e.slowT[i] <= 0) e.slowAmt[i] = 0; }
    if (e.bfT[i] > 0) { e.bfT[i] -= dt; if (e.bfT[i] <= 0) { e.bfT[i] = 0; e.bfTier[i] = 0; } }
    if (e.volatileT[i] > 0) e.volatileT[i] = Math.max(0, e.volatileT[i] - dt);
    if (e.stasisT[i] > 0) e.stasisT[i] = Math.max(0, e.stasisT[i] - dt);
    if (e.sunkT[i] > 0) { e.sunkT[i] -= dt; if (e.sunkT[i] <= 0) { e.sunkT[i] = 0; e.flags[i] &= ~EF.Sunk; } }
    if (e.fearT[i] > 0) e.fearT[i] = Math.max(0, e.fearT[i] - dt);
    if (e.fearIcd[i] > 0) e.fearIcd[i] = Math.max(0, e.fearIcd[i] - dt);
    if (e.rootT[i] > 0) e.rootT[i] = Math.max(0, e.rootT[i] - dt);
    // combat v3: an innate (pre-primed) status comes back INNATE.reprime s after a reaction consumed it
    const inn = (e as EnemyRt).innate[i];
    if (inn) {
      const has = inn === 1 ? e.wetT[i] > 0 : inn === 2 ? e.burnT[i] > 0 : e.chillAmt[i] >= 2 || e.frozenT[i] > 0;
      if (has) (e as EnemyRt).innateT[i] = 0;
      else if (((e as EnemyRt).innateT[i] += dt) >= INNATE.reprime) {
        (e as EnemyRt).innateT[i] = 0;
        ownCol(e, inn === 1 ? 1 : inn === 2 ? 0 : 2)[i] = 0;    // innate statuses belong to no spell (shared)
        if (inn === 1) e.wetT[i] = STATUS.wet.duration;
        else if (inn === 2) { e.burnT[i] = STATUS.burn.duration; e.burnDps[i] = Math.max(e.burnDps[i], INNATE.burnDps); }
        else { e.chillAmt[i] = Math.max(e.chillAmt[i], 2); e.chillT[i] = STATUS.chill.duration; }
      }
    }
    if (e.corrodeT[i] > 0) e.corrodeT[i] = Math.max(0, e.corrodeT[i] - dt);
    if (e.irradT[i] > 0) { e.irradT[i] -= dt; if (e.irradT[i] <= 0) { e.irradT[i] = 0; e.irradAmp[i] = 0; } }
    if (e.dazzleT[i] > 0) e.dazzleT[i] = Math.max(0, e.dazzleT[i] - dt);
    if (e.slickT[i] > 0) e.slickT[i] = Math.max(0, e.slickT[i] - dt);
    if (e.hexT[i] > 0) e.hexT[i] = Math.max(0, e.hexT[i] - dt);
    if (e.ionT[i] > 0) e.ionT[i] = Math.max(0, e.ionT[i] - dt);
    if (e.ravenT[i] > 0) { e.ravenT[i] -= dt; if (e.ravenT[i] <= 0) { e.ravenT[i] = 0; e.ravenN[i] = 0; } }
    if (e.staggerT[i] > 0) { e.staggerT[i] -= dt; if (e.staggerT[i] < 0) e.staggerT[i] = 0; }
    if (e.staggerIcd[i] > 0) e.staggerIcd[i] -= dt;
    if (e.airT[i] > 0) {
      e.airT[i] -= dt;
      if (e.airT[i] <= 0) {
        e.airT[i] = 0;
        if (triggerLaw(ctx, 'feather')) lawPulse(ctx, i, 'feather');
      }
    }
    if (e.airIcd[i] > 0) e.airIcd[i] -= dt;
    if (e.pullT[i] > 0) { e.pullT[i] -= dt; if (e.pullT[i] <= 0) { e.pullT[i] = 0; e.pullStr[i] = 0; } }
    if (e.groundedT[i] > 0) e.groundedT[i] -= dt;
    if (e.markT[i] > 0) e.markT[i] -= dt;
    if (e.blightT[i] > 0) e.blightT[i] -= dt;
    if (e.magnetT[i] > 0) e.magnetT[i] -= dt;
    // DoT ticks (phase staggered by index)
    if ((tick + i * 7) % DOT_STEPS === 0) {
      if (e.burnT[i] > 0 && e.burnDps[i] > 0) {
        // fire resonance: Burn does not expire while another burning enemy is within 4 m
        if (fireRes && e.burnT[i] < 0.6) {
          const n = queryCircle(ctx, e.x[i], e.z[i], RESONANCE.fire.keepBurnRange, QS);
          for (let j = 0; j < n; j++) { const k = QS[j]; if (k !== i && e.burnT[k] > 0) { e.burnT[i] = 0.6; break; } }
        }
        DOT.amount = burnDps(e, i) * COMBAT.dotInterval; DOT.elements = FIRE;
        DOT.spellId = statusSourceName(ctx, e.burnSrc[i]); DOT.slot = -1;
        hitEnemy(ctx, i, DOT);
      }
      if (e.state[i] === EnemyState.Alive && e.poisonN[i] > 0) {
        DOT.amount = e.poisonN[i] * e.poisonDps[i] * COMBAT.dotInterval * (e.blightT[i] > 0 ? REACTION_PARAMS.blight.tickMul : 1) *
          (isBoss(e, i) ? STATUS.poison.bossDot : 1);
        if (e.irradT[i] > 0 && e.irradAmp[i] > 0) DOT.amount *= 1 + e.irradAmp[i];   // M5c toxicRadiance F2
        DOT.elements = POISON;
        DOT.spellId = statusSourceName(ctx, e.poisonSrc[i]); DOT.slot = -1;
        hitEnemy(ctx, i, DOT);
      }
      // M5b 흑염 Black Flame: its own DoT (ignores extinguishing), ticked by the behaviour module
      if (e.state[i] === EnemyState.Alive && e.bfT[i] > 0 && BF_HOOK.tick) BF_HOOK.tick(ctx, i);
      if (e.state[i] !== EnemyState.Alive) continue;
    }
    // public intensities
    const floating = (e.flags[i] & EF.Floating) !== 0;
    e.burn[i] = e.burnT[i] > 0 ? Math.min(1, 0.35 + burnDps(e, i) / 16) * Math.min(1, e.burnT[i] / 0.4) : 0;
    e.wet[i] = e.wetT[i] > 0 ? Math.min(1, e.wetT[i] / 0.6) : 0;
    e.chill[i] = Math.min(1, e.chillAmt[i] / freezeThreshold(ctx, e, i));
    e.frozen[i] = e.frozenT[i] > 0 ? Math.min(1, e.frozenT[i] / 0.25) : 0;
    e.shock[i] = e.shockT[i] > 0 ? Math.min(1, e.shockT[i] / 0.5) : 0;
    e.poison[i] = e.poisonN[i] > 0 ? Math.min(1, e.poisonN[i] / STATUS.poison.maxStacks) : 0;
    e.curse[i] = e.curseT[i] > 0 ? Math.min(1, e.curseT[i] / 0.4) : 0;
    e.airborne[i] = e.airT[i] > 0 ? Math.min(1, e.airT[i] / 0.3) : 0;
    grounded[i] = floating && (e.groundedT[i] > 0 || e.frozenT[i] > 0) ? 1 : 0;
    stagger[i] = e.staggerT[i] > 0 ? Math.min(1, e.staggerT[i] / 0.15) : 0;
    // M4: spored / blinded (absolute expiry times) → public 0..1
    const sl = e.sporeT[i] - ctx.time, bl = e.blindT[i] - ctx.time;
    spore[i] = sl > 0 ? Math.min(1, sl / 0.4) : 0;
    blind[i] = bl > 0 ? Math.min(1, bl / 0.4) : 0;
    blackFlame[i] = e.bfT[i] > 0 ? Math.min(1, e.bfT[i] / 0.4) * (e.bfTier[i] + 1) / 7 : 0;
    stasis[i] = e.stasisT[i] > 0 ? Math.min(1, e.stasisT[i] / 0.4) : 0;
    sunk[i] = e.sunkT[i] > 0 ? Math.min(1, e.sunkT[i] / 0.2) : 0;
    // 아래로 끌리는 0.22초, 매몰, 다시 지면까지 올라오는 0.24초.
    const left = e.graveUntil[i] - ctx.time;
    const depth = left > 0 ? Math.max(0, Math.min(1, (GRAVE_TIME - left) / 0.22, left / 0.24)) : 0;
    e.graveDepth[i] = depth * depth * (3 - 2 * depth);
    fear[i] = Math.min(1, e.fearT[i] / 0.4); root[i] = Math.min(1, e.rootT[i] / 0.4); corrode[i] = Math.min(1, e.corrodeT[i] / 0.4);
    irradiate[i] = Math.min(1, e.irradT[i] / 0.4); dazzle[i] = Math.min(1, e.dazzleT[i] / 0.4); hex[i] = Math.min(1, e.hexT[i] / 0.4);
    if (e.shield[i] > shieldMax[i]) shieldMax[i] = e.shield[i];
    // movement multiplier: hard control → 0, otherwise the slow bucket (environment may multiply further)
    if (e.frozenT[i] > 0 || e.staggerT[i] > 0 || e.airT[i] > 0 || e.stasisT[i] > 0 || e.sunkT[i] > 0 || e.rootT[i] > 0) e.slowMul[i] = 0;
    else {
      let m = 1;
      if (e.chillAmt[i] > 0) {
        let c = e.chillAmt[i] * STATUS.chill.perStack;
        if (e.elite[i] > 0) c = Math.min(c, STATUS.chill.eliteSlowCap);
        m *= 1 - c;
      }
      if (e.wetT[i] > 0) m *= 1 - STATUS.wet.slow;
      if (e.slowT[i] > 0) m *= 1 - e.slowAmt[i];
      e.slowMul[i] = Math.max(slowFloor(e, i), m);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Death spreads (registered by combat.installCombatHooks)

export type DeathRule = (ctx: SimCtx, i: number, cause: 'kill' | 'burn' | 'poison' | 'curse', params: Readonly<Record<string, number>>, depth: number) => void;
const DEATH_RULES = new Map<string, DeathRule>();
/** M3: effects that look at EVERY death whatever killed it (spores, shades). Called from onKillSpread with the depth
 *  of the killing instance + 1. Registered by behaviour modules at import. */
export type DeathWatch = (ctx: SimCtx, i: number, depth: number) => void;
const DEATH_WATCHES: DeathWatch[] = [];
export function registerDeathWatch(fn: DeathWatch): void { if (!DEATH_WATCHES.includes(fn)) DEATH_WATCHES.push(fn); }
/** Behaviour modules register spell-specific death effects (kindling, contagion clouds, wraiths, prism shards …). */
export function registerDeathRule(spellId: string, fn: DeathRule): void { DEATH_RULES.set(spellId, fn); }

const QD = new Int32Array(2048);
const SH: HitSpec = { amount: 0, elements: ['ice'], spellId: '', slot: -1 };

function slotParams(ctx: SimCtx, spellId: string): Readonly<Record<string, number>> | null {
  if (!spellId) return null;
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) {
    const s = slots[k];
    if (s.id === spellId) return s.def.levels[s.level - 1];
  }
  return null;
}
function runRule(ctx: SimCtx, i: number, spellId: string, cause: 'kill' | 'burn' | 'poison' | 'curse', depth: number): void {
  const fn = DEATH_RULES.get(spellId);
  if (!fn) return;
  const p = slotParams(ctx, spellId);
  if (p) fn(ctx, i, cause, p, depth);
}

/** n nearest alive enemies (excluding i) within r of enemy i → QD[0..n). */
function nearestN(ctx: SimCtx, i: number, r: number, n: number, filter?: (k: number) => boolean): number {
  const e = ctx.enemies;
  const m = queryCircle(ctx, e.x[i], e.z[i], r, QD);
  // partial selection sort by distance
  let w = 0;
  for (let j = 0; j < m; j++) { const k = QD[j]; if (k !== i && (!filter || filter(k))) QD[w++] = k; }
  const take = Math.min(n, w);
  for (let a = 0; a < take; a++) {
    let best = a, bd = Infinity;
    for (let b = a; b < w; b++) {
      const k = QD[b]; const dx = e.x[k] - e.x[i], dz = e.z[k] - e.z[i]; const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; best = b; }
    }
    const t = QD[a]; QD[a] = QD[best]; QD[best] = t;
  }
  return take;
}

function lawPulse(ctx: SimCtx, i: number, id: 'collapse' | 'eclipse' | 'feather'): void {
  const e = ctx.enemies, x = e.x[i], z = e.z[i];
  const radius = id === 'feather' ? 2.5 : 4;
  const n = queryCircle(ctx, x, z, radius, QD);
  const prev = setStatusSource(0);
  for (let j = 0; j < n; j++) {
    const k = QD[j];
    if (k === i) continue;
    if (id === 'collapse') applyPull(ctx, k, x, z, 7, 0.35);
    else if (id === 'eclipse') applyStatus(ctx, k, 'curse', STATUS.curse.power, 3, 1);
    else applyStatus(ctx, k, 'stagger', 1, 0.35, 1);
  }
  setStatusSource(prev);
  const element = id === 'collapse' ? 'gravity' : id === 'eclipse' ? 'dark' : 'wind';
  ctx.events.push({ t: 'burst', kind: id, x, y: e.y[i], z, radius, elements: [element], power: 0.7 });
}

export function onKillSpread(ctx: SimCtx, i: number, _element: ElementId | null): void {
  const e = statusColumns(ctx.enemies);
  if (ctx.offers?.laws?.length) {
    lawGround(ctx, i);
    if (triggerLaw(ctx, 'collapse')) lawPulse(ctx, i, 'collapse');
    if (triggerLaw(ctx, 'eclipse')) lawPulse(ctx, i, 'eclipse');
  }
  const prevSrc = OWNER.cur;
  const depth = Math.min(COMBAT.maxDepth, KILL.depth + 1);
  // ---- Burn: fire resonance (1 neighbour, 2 boosted) / relic burnSpreadsOnDeath (3 within 3 m)
  if (e.burnT[i] > 0 && e.burnDps[i] > 0) {
    const rf = resonanceFactor(ctx, 'fire');
    let n = rf > 0 ? (rf >= 2 ? RESONANCE.fire.boostedSpread : RESONANCE.fire.deathSpread) : 0;
    if (ctx.mods?.rules.has('burnSpreadsOnDeath')) n = Math.max(n, 3);
    if (n > 0) {
      OWNER.cur = e.burnSrc[i];
      const m = nearestN(ctx, i, 3, n, k => e.burnT[k] <= 0);
      for (let j = 0; j < m; j++) applyStatus(ctx, QD[j], 'burn', e.burnDps[i], STATUS.burn.duration, depth);
    }
    runRule(ctx, i, statusSourceName(ctx, e.burnSrc[i]), 'burn', depth);
  }
  // ---- Poison contagion: floor(stacks/2) to the 2 nearest within 3 m (resonance / blight: full stacks)
  if (e.poisonN[i] >= 1) {
    const rf = resonanceFactor(ctx, 'poison');
    const full = rf > 0 || e.blightT[i] > 0;
    const stacks = full ? e.poisonN[i] : Math.floor(e.poisonN[i] / 2);
    if (stacks >= 1) {
      OWNER.cur = e.poisonSrc[i];
      const m = nearestN(ctx, i, rf >= 2 ? RESONANCE.poison.boostedRange : STATUS.poison.contagionRange, STATUS.poison.contagionTargets);
      for (let j = 0; j < m; j++) applyStatus(ctx, QD[j], 'poison', stacks, STATUS.poison.duration, depth);
    }
    runRule(ctx, i, statusSourceName(ctx, e.poisonSrc[i]), 'poison', depth);
  }
  // ---- Curse: dark resonance makes it contagious (2 nearest within 4 m)
  if (e.curseT[i] > 0) {
    if (resonanceFactor(ctx, 'dark') > 0) {
      OWNER.cur = e.curseSrc[i];
      const m = nearestN(ctx, i, RESONANCE.dark.contagionRange, RESONANCE.dark.curseContagion, k => e.curseT[k] <= 0);
      for (let j = 0; j < m; j++) applyStatus(ctx, QD[j], 'curse', e.curseAmt[i], STATUS.curse.duration, depth);
    }
    runRule(ctx, i, statusSourceName(ctx, e.curseSrc[i]), 'curse', depth);
  }
  // ---- Ice resonance: frozen enemies that die shatter (free Shatter at 50 %)
  if (e.frozenT[i] > 0 && resonanceFactor(ctx, 'ice') > 0 && depth <= COMBAT.maxDepth) {
    const m = nearestN(ctx, i, 3, 6);
    const pts: number[] = [];
    SH.amount = Math.max(6, KILL.dealt * RESONANCE.ice.deathShatter * 0.3); SH.elements = ['ice']; SH.spellId = KILL.spellId;
    SH.slot = -1; SH.depth = depth; SH.noCrit = true; SH.reaction = true; SH.reactionId = 'shatter'; SH.status = 'chill'; SH.statusPower = 1;
    for (let j = 0; j < m; j++) { const k = QD[j]; pts.push(e.x[i], e.y[i] + 1, e.z[i], e.x[k], e.y[k] + 1, e.z[k]); }
    for (let j = 0; j < m; j++) hitEnemy(ctx, QD[j], SH);
    ctx.events.push({ t: 'reaction', kind: 'shatter', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 3, elements: ['ice'] });
    if (pts.length) ctx.events.push({ t: 'chain', kind: 'iceShards', points: pts, elements: ['ice'], power: 0.7 });
  }
  // ---- killing spell's own death rule
  if (KILL.spellId) runRule(ctx, i, KILL.spellId, 'kill', depth);
  for (let k = 0; k < DEATH_WATCHES.length; k++) DEATH_WATCHES[k](ctx, i, depth);
  OWNER.cur = prevSrc;
  void MutationFlag;
}

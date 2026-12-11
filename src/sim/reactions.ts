// [W3] Enemy reactions R1–R18 — docs/ELEMENTAL_INTERACTIONS.md §2. Data in src/data/reactions.ts.
// Resolution (inside hitEnemy): pickReaction() looks at the target's statuses BEFORE the hit, takes the single
// highest-priority ICD-ready rule (both elements of a fused hit are tested), sets the per-target ICD and returns the
// rule index; modifier reactions (crystalConduct, thermalCrack, crushingSpire, evaporate) multiply that same hit.
// After damage, fireReaction() applies the effect (depth + 1 instances) and refunds mana by the enemies it affected
// (reactionMana; combat v3). Depth-2 instances never react
// (chainCodex relic: 3). Caps: 64 reactions per step (excess dropped), 40 `reaction` events per kind per second.
import { gainMana, healPlayer } from './player';
import { MANA } from '../data/spells/cast';
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import { COMBAT, REACTIONS, REACTION_COUNT, REACTION_PARAMS, REACTION_EXCLUSIONS, STATUS, type ReactionRule } from '../data/reactions';
import { EnemyState } from './api';
import type { EnemyRt } from './enemyStore';
import { hitEnemy, type HitSpec } from './combat';
import { applyStatus, statusColumns, burnDps, isBoss, type StatusColumns } from './statuses';
import { queryCircle } from './spatial';
import { weatherMul, weatherAdd } from './environment';

type ERt = EnemyRt & StatusColumns;

/** Side outputs read by spell code right after a hitEnemy call. */
export const REACT_OUT = { extraJumps: 0, last: -1 };

function makeSpec(): HitSpec { return { amount: 0, elements: ['fire'], spellId: '', slot: -1 }; }
// specs per output depth (a reaction at depth d deals hits at depth d+1 with RS[d+1]) → never reused up-stack
const RS: HitSpec[] = [makeSpec(), makeSpec(), makeSpec(), makeSpec(), makeSpec()];
const QR: Int32Array[] = [new Int32Array(2048), new Int32Array(2048), new Int32Array(2048), new Int32Array(2048), new Int32Array(2048)];
const EL: Record<string, ElementId[]> = {
  fire: ['fire'], ice: ['ice'], lightning: ['lightning'], water: ['water'], poison: ['poison'], light: ['light'],
  gravity: ['gravity'], earth: ['earth'], wind: ['wind'], dark: ['dark'], overload: ['fire', 'lightning'],
};
const IDX: Record<string, number> = Object.fromEntries(REACTIONS.map((r, k) => [r.id, k]));
export const R = {
  shatter: IDX.shatter, toxicDetonation: IDX.toxicDetonation, conductiveSurge: IDX.conductiveSurge, flashFreeze: IDX.flashFreeze,
  steamBurst: IDX.steamBurst, purgingFlare: IDX.purgingFlare, gravitySlam: IDX.gravitySlam, overload: IDX.overload,
  crystalConduct: IDX.crystalConduct, thermalCrack: IDX.thermalCrack, crushingSpire: IDX.crushingSpire, wildfire: IDX.wildfire,
  windChill: IDX.windChill, corrosiveSpread: IDX.corrosiveSpread, blight: IDX.blight, magnetize: IDX.magnetize, evaporate: IDX.evaporate,
};

export function maxReactionDepth(ctx: SimCtx): number { return ctx.mods?.rules.has('chainCodex') ? 3 : COMBAT.maxDepth; }

function hasStatus(e: ERt, i: number, r: ReactionRule): boolean {
  switch (r.status) {
    case 'freeze': return e.frozenT[i] > 0;
    case 'poison': return e.poisonN[i] > 0;
    case 'poison3': return e.poisonN[i] >= REACTION_PARAMS.toxicDetonation.minStacks;
    case 'wet': return e.wetT[i] > 0;
    case 'burn': return e.burnT[i] > 0;
    case 'curse': return e.curseT[i] > 0;
    case 'airborne': return e.airT[i] > 0;
    case 'shock': return e.shockT[i] > 0;
    case 'chill2OrFreeze': return e.chillAmt[i] >= 2 || e.frozenT[i] > 0;
    case 'groundedPull': return e.pullT[i] > 0 || e.groundedT[i] > 0;
  }
}
function hasElement(spec: HitSpec, el: ElementId): boolean {
  const els = spec.elements;
  for (let k = 0; k < els.length; k++) if (els[k] === el) return true;
  return false;
}
export function isHeavy(ctx: SimCtx, spec: HitSpec, amount: number): boolean {
  if (spec.heavy || spec.shatter || hasElement(spec, 'earth')) return true;
  return !!ctx.mods?.rules.has('brittleGlass') && amount >= COMBAT.heavyHit;
}

/** Pre-hit: choose the reaction (or −1). Sets its ICD. Never for DoTs or at the depth limit. */
export function pickReaction(ctx: SimCtx, i: number, spec: HitSpec, amount: number): number {
  if (spec.dot) return -1;
  const depth = spec.depth ?? 0;
  if (depth >= maxReactionDepth(ctx)) return -1;
  const sp = ctx.spells;
  if (sp.reactStepTick !== ctx.tick) { sp.reactStepTick = ctx.tick; sp.reactStep = 0; }
  if (sp.reactStep >= COMBAT.reactionsPerStep) return -1;
  const e = statusColumns(ctx.enemies);
  const excl = spec.spellId ? REACTION_EXCLUSIONS[spec.spellId] : undefined;
  for (let k = 0; k < REACTION_COUNT; k++) {
    const r = REACTIONS[k];
    if (spec.fromReaction === k) continue;                      // a reaction never re-triggers itself
    if (r.element === 'heavy' ? !isHeavy(ctx, spec, amount) : !hasElement(spec, r.element)) continue;
    if (!hasStatus(e, i, r)) continue;
    if (excl && excl.indexOf(r.id) >= 0) continue;
    if (r.icd > 0 && e.rIcd[k][i] > 0) continue;
    if (k === R.windChill && weatherAdd(ctx, 'windChillOff') > 0) { e.wetT[i] = 0; continue; }
    e.rIcd[k][i] = r.icd;
    sp.reactStep++;
    return k;
  }
  return -1;
}

/** Multiplier a modifier reaction applies to the triggering hit (1 for normal reactions). */
export function reactionHitMul(ctx: SimCtx, k: number): number {
  if (k < 0) return 1;
  const m = REACTIONS[k].hitMul;
  return k === R.thermalCrack ? m * weatherMul(ctx, 'steamCrackBonus') : m;
}

function prep(src: HitSpec, k: number, depth: number, amount: number, els: readonly ElementId[]): HitSpec {
  const s = RS[Math.min(4, depth)];
  s.amount = amount; s.elements = els; s.spellId = src.spellId; s.slot = src.slot; s.depth = depth;
  s.groundOnly = false; s.dot = false; s.noCrit = true; s.reaction = true; s.world = false;
  s.status = undefined; s.statusPower = undefined; s.statusDur = undefined;
  s.status2 = undefined; s.status2Power = undefined; s.status2Dur = undefined;
  s.knock = 0; s.knockX = undefined; s.knockZ = undefined; s.originX = undefined; s.originZ = undefined;
  s.purge = false; s.heavy = false; s.shatter = false; s.lifesteal = 0;
  s.fromReaction = k;
  return s;
}

function emit(ctx: SimCtx, k: number, x: number, y: number, z: number, radius: number, els: readonly ElementId[]): void {
  const r = REACTIONS[k];
  const rc = ctx.stats?.reactionCounts;
  if (rc) rc[r.id] = (rc[r.id] ?? 0) + 1;
  if (!r.event) return;
  const sp = ctx.spells;
  const sec = Math.floor(ctx.tick / 60);
  if (sp.reactSec !== sec) { sp.reactSec = sec; sp.reactEvt.fill(0); }
  if (sp.reactEvt[k]++ >= COMBAT.reactionEventsPerKindPerSecond) return;   // still resolves, no VFX/audio
  ctx.events.push({ t: 'reaction', kind: r.id, x, y, z, radius, elements: els as ElementId[] });
}

function wide(ctx: SimCtx): number { return ctx.mods?.rules.has('wideReactions') ? REACTION_PARAMS.wideReactions : 1; }

/** Post-damage: apply reaction k on enemy i (triggered by `src`, which dealt `dealt`). Output depth = src depth + 1. */
export function fireReaction(ctx: SimCtx, k: number, i: number, src: HitSpec, dealt: number): void {
  const e = statusColumns(ctx.enemies);
  const r = REACTIONS[k];
  const depth = (src.depth ?? 0) + 1;
  const potency = 1 + (ctx.mods ? ctx.mods.reactionPotency : 0);
  const radius = r.radius * wide(ctx);
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  const q = QR[Math.min(4, depth)];
  const alive = () => e.state[i] === EnemyState.Alive;
  REACT_OUT.last = k;
  // run record: reactions caused per spell (stat preview / level-up screen)
  const rbs = ctx.stats?.reactionsBySpell;
  if (rbs && src.spellId) { const m = rbs[src.spellId] ??= {}; m[r.id] = (m[r.id] ?? 0) + 1; }
  let aff = 1;                       // enemies this reaction affected (the struck one + the ones it reached) → mana
  switch (k) {
    case R.shatter: {
      e.frozenT[i] = 0; e.freezeImmT[i] = STATUS.freezeImmunity;
      emit(ctx, k, x, y, z, radius, EL.ice);
      const s = prep(src, k, depth, dealt * REACTION_PARAMS.shatter.bonus * potency, src.elements);
      if (alive()) hitEnemy(ctx, i, s);
      const n = queryCircle(ctx, x, z, radius, q);
      const s2 = prep(src, k, depth, Math.max(4, dealt * REACTION_PARAMS.shatter.shardFrac * potency), EL.ice);
      s2.status = 'chill'; s2.statusPower = 1; s2.statusDur = 3;
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < REACTION_PARAMS.shatter.shards; j++) {
        const t = q[j];
        if (t === i) continue;
        pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        hitEnemy(ctx, t, s2);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'iceShards', points: pts, elements: EL.ice, power: 1 });
      aff = 1 + c;
      break;
    }
    case R.toxicDetonation: {
      const stacks = e.poisonN[i];
      e.poisonN[i] = 0; e.poisonT[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.poison);
      const dmg = stacks * REACTION_PARAMS.toxicDetonation.perStack * potency;
      const s = prep(src, k, depth, dmg, EL.poison);
      s.status = 'burn'; s.statusPower = STATUS.burn.power; s.statusDur = STATUS.burn.duration;
      if (alive()) hitEnemy(ctx, i, s);
      const s2 = prep(src, k, depth, dmg * REACTION_PARAMS.toxicDetonation.splash, EL.poison);
      s2.originX = x; s2.originZ = z; s2.knock = 2;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < 8; j++) { if (q[j] === i) continue; hitEnemy(ctx, q[j], s2); c++; }
      aff = 1 + c;
      break;
    }
    case R.conductiveSurge: {
      e.wetT[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.lightning);
      const s = prep(src, k, depth, dealt * REACTION_PARAMS.conductiveSurge.frac * potency, EL.lightning);
      s.status = 'shock'; s.statusPower = 1; s.statusDur = STATUS.shock.duration;
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < 10; j++) {
        const t = q[j];
        if (t === i || e.wetT[t] <= 0) continue;
        e.wetT[t] = 0;
        pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        hitEnemy(ctx, t, s);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'conductiveSurge', points: pts, elements: EL.lightning, power: 1 });
      aff = 1 + c;
      break;
    }
    case R.flashFreeze: {
      e.wetT[i] = 0;
      emit(ctx, k, x, y, z, 0.8, EL.ice);
      if (e.elite[i] > 0 || isBoss(e, i)) applyStatus(ctx, i, 'chill', REACTION_PARAMS.flashFreeze.eliteChill, STATUS.chill.duration, depth);
      else { e.freezeImmT[i] = 0; applyStatus(ctx, i, 'freeze', 1, REACTION_PARAMS.flashFreeze.freeze, depth); }
      break;
    }
    case R.steamBurst: {
      const P = REACTION_PARAMS.steamBurst;
      const remain = burnDps(e, i) * e.burnT[i];
      e.burnT[i] = 0; e.burnDps[i] = 0; e.heat[i] = 0;
      emit(ctx, k, x, y - 0.4, z, radius, EL.water);
      ctx.fx.spawn(ctx.rng.combat.next(), { kind: 'steamCloud', beh: 'envState', x, y: y - 1, z, radius: P.cloudRadius, life: P.cloudLife, owner: -1, elements: EL.water });
      const cap = P.cap + P.capPerMin * ctx.time / 60;
      const dmg = Math.min(cap, P.base + P.burnFrac * remain) * potency * weatherMul(ctx, 'steamCrackBonus');
      const s = prep(src, k, depth, dmg, EL.water);
      s.originX = x; s.originZ = z; s.knock = 3;
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j < r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      aff = Math.max(1, Math.min(n, r.maxTargets));
      break;
    }
    case R.purgingFlare: {
      const P = REACTION_PARAMS.purgingFlare;
      e.curseT[i] = 0; e.curseAmt[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.light);
      const frac = isBoss(e, i) ? P.maxHpBoss : e.elite[i] > 0 ? P.maxHpElite : P.maxHp;
      const dmg = Math.min(P.capHit * Math.max(1, dealt), P.base + frac * e.maxHp[i]) * potency;
      const s = prep(src, k, depth, dmg, EL.light);
      s.purge = true;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      if (alive()) { hitEnemy(ctx, i, s); c++; }
      for (let j = 0; j < n && c < 7; j++) { if (q[j] === i) continue; hitEnemy(ctx, q[j], s); c++; }
      if (c > 0) healPlayer(ctx, Math.min(P.healCap, c * P.healPer));   // emits playerHeal
      aff = Math.max(1, c);
      break;
    }
    case R.gravitySlam: {
      const P = REACTION_PARAMS.gravitySlam;
      e.airT[i] = 0;
      emit(ctx, k, x, y - 0.9, z, radius, EL.gravity);
      const dmg = (P.base + P.maxHp * e.maxHp[i]) * potency;
      const s = prep(src, k, depth, dmg, EL.gravity);
      s.heavy = true; s.status = 'stagger'; s.statusPower = 1; s.statusDur = STATUS.stagger.duration;
      s.status2 = 'grounded'; s.status2Power = 1; s.status2Dur = P.grounded;
      if (alive()) hitEnemy(ctx, i, s);
      s.amount = dmg * P.splash; s.status2 = undefined;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < 6; j++) { if (q[j] === i) continue; hitEnemy(ctx, q[j], s); c++; }
      aff = 1 + c;
      break;
    }
    case R.overload: {
      e.shockT[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.overload);
      const s = prep(src, k, depth, (REACTION_PARAMS.overload.base + REACTION_PARAMS.overload.frac * dealt) * potency, EL.overload);
      s.status = 'stagger'; s.statusPower = 1; s.statusDur = STATUS.stagger.duration; s.originX = x; s.originZ = z; s.knock = 2;
      const n = queryCircle(ctx, x, z, radius, q);
      for (let j = 0; j < n && j < r.maxTargets; j++) hitEnemy(ctx, q[j], s);
      aff = Math.max(1, Math.min(n, r.maxTargets));
      break;
    }
    case R.crystalConduct: {
      emit(ctx, k, x, y, z, 1, EL.lightning);
      REACT_OUT.extraJumps += REACTION_PARAMS.crystalConduct.jumps;
      break;
    }
    case R.thermalCrack: {
      e.chillAmt[i] = 0; e.chillT[i] = 0;
      if (e.frozenT[i] > 0) { e.frozenT[i] = 0; e.freezeImmT[i] = STATUS.freezeImmunity; }
      emit(ctx, k, x, y, z, 1, EL.fire);
      if (alive()) applyStatus(ctx, i, 'wet', 1, REACTION_PARAMS.thermalCrack.wet, depth);
      break;
    }
    case R.crushingSpire: {
      emit(ctx, k, x, y, z, 1, EL.earth);
      if (alive() && !isBoss(e, i) && e.staggerT[i] < REACTION_PARAMS.crushingSpire.stagger) e.staggerT[i] = REACTION_PARAMS.crushingSpire.stagger;
      break;
    }
    case R.wildfire: {
      // downwind: the weather wind in gale, else the hit direction (origin → target)
      const env = ctx.env;
      let dx = 0, dz = 0;
      if (env && env.weather === 'gale') { dx = env.windX; dz = env.windZ; }
      else {
        dx = x - (src.originX ?? ctx.player.x); dz = z - (src.originZ ?? ctx.player.z);
        const l = Math.hypot(dx, dz); if (l > 1e-4) { dx /= l; dz /= l; } else { dx = 0; dz = 1; }
      }
      emit(ctx, k, x, y, z, radius, EL.fire);
      const range = (radius + weatherAdd(ctx, 'wildfireRangeAdd')) * weatherMul(ctx, 'wildfireRangeMul');
      const dps = Math.max(STATUS.burn.power, e.burnDps[i]) * REACTION_PARAMS.wildfire.burnFrac;
      const n = queryCircle(ctx, x, z, range, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const t = q[j];
        if (t === i) continue;
        const ex = e.x[t] - x, ez = e.z[t] - z; const l = Math.hypot(ex, ez);
        if (l < 1e-4 || (ex * dx + ez * dz) / l < REACTION_PARAMS.wildfire.cone) continue;
        pts.push(x, y - 0.2, z, e.x[t], e.y[t] + 0.8, e.z[t]);
        applyStatus(ctx, t, 'burn', dps, STATUS.burn.duration, depth);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'wildfire', points: pts, elements: EL.fire, power: 1 });
      aff = 1 + c;
      break;
    }
    case R.windChill: {
      e.wetT[i] = 0;
      emit(ctx, k, x, y, z, 1, EL.wind);
      if (alive()) applyStatus(ctx, i, 'chill', REACTION_PARAMS.windChill.chill, STATUS.chill.duration, depth);
      break;
    }
    case R.corrosiveSpread: {
      const stacks = Math.max(1, Math.floor(e.poisonN[i] * REACTION_PARAMS.corrosiveSpread.frac));
      emit(ctx, k, x, y, z, radius, EL.poison);
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const t = q[j];
        if (t === i || e.wetT[t] <= 0) continue;
        pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        applyStatus(ctx, t, 'poison', stacks, STATUS.poison.duration, depth);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'corrosiveSpread', points: pts, elements: EL.poison, power: 0.7 });
      aff = 1 + c;
      break;
    }
    case R.blight: {
      emit(ctx, k, x, y, z, 1, EL.poison);
      e.blightT[i] = REACTION_PARAMS.blight.duration;
      break;
    }
    case R.magnetize: {
      emit(ctx, k, x, y, z, radius, EL.gravity);
      e.magnetT[i] = REACTION_PARAMS.magnetize.duration;
      applyStatus(ctx, i, 'grounded', 1, REACTION_PARAMS.magnetize.duration, depth);
      const s = prep(src, k, depth, REACTION_PARAMS.magnetize.arc * potency, EL.lightning);
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < 6; j++) {
        const t = q[j];
        if (t === i || e.shockT[t] <= 0) continue;
        pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        hitEnemy(ctx, t, s);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'magnetize', points: pts, elements: EL.lightning, power: 0.6 });
      aff = 1 + c;
      break;
    }
    case R.evaporate: {
      e.wetT[i] = 0;
      emit(ctx, k, x, y, z, 0, EL.fire);
      break;
    }
  }
  reactionMana(ctx, src, aff);
}

/** Combat v3 (2026-12-12): a reaction caused by a player spell refunds MANA.reactionPerEnemy × the enemies it affected,
 *  within a budget of MANA.reactionCapPerSec per whole second (ctx.spells.manaReactN = mana refunded this second). */
function reactionMana(ctx: SimCtx, src: HitSpec, aff: number): void {
  if (!src.spellId || !ctx.spells) return;
  const sp = ctx.spells, sec = Math.floor(ctx.tick / 60);
  if (sp.manaReactSec !== sec) { sp.manaReactSec = sec; sp.manaReactN = 0; }
  const amt = Math.min(MANA.reactionPerEnemy * aff, MANA.reactionCapPerSec - sp.manaReactN);
  if (amt <= 0) return;
  sp.manaReactN += amt;
  gainMana(ctx, amt, 'reaction');
}

/** R17 Barrier Break: Light broke the shield → stun (elite half, boss none) + flash damage. Called by hitEnemy. */
export function barrierBreak(ctx: SimCtx, i: number, src: HitSpec): void {
  const e = statusColumns(ctx.enemies);
  const P = REACTION_PARAMS.barrierBreak;
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  ctx.events.push({ t: 'reaction', kind: 'barrierBreak', x, y, z, radius: 1.2, elements: EL.light });
  const rc = ctx.stats?.reactionCounts;
  if (rc) rc.barrierBreak = (rc.barrierBreak ?? 0) + 1;
  if (!isBoss(e, i)) applyStatus(ctx, i, 'stun', 1, e.elite[i] > 0 ? P.eliteStun : P.stun, (src.depth ?? 0) + 1);
  const depth = (src.depth ?? 0) + 1;
  if (depth > maxReactionDepth(ctx) || e.state[i] !== EnemyState.Alive) return;
  const s = prep(src, -1, depth, P.flash, EL.light);
  s.fromReaction = undefined;
  hitEnemy(ctx, i, s);
}


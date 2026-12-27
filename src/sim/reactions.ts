// [W3] Enemy reactions R1–R18 — docs/ELEMENTAL_INTERACTIONS.md §2. Data in src/data/reactions.ts.
// Resolution (inside hitEnemy): pickReaction() looks at the target's statuses BEFORE the hit, takes the single
// highest-priority ICD-ready rule (both elements of a fused hit are tested), sets the per-target ICD and returns the
// rule index; modifier reactions multiply that same hit by the rule's hitMul.
// After damage, fireReaction() applies the effect (depth + 1 instances) and refunds mana by the enemies it affected
// (reactionMana; combat v3). Depth-2 instances never react
// (chainCodex relic: 3). Caps: 64 reactions per step (excess dropped), 40 `reaction` events per kind per second.
import { gainMana, healPlayer } from './player';
import { MANA } from '../data/spells/cast';
import type { SimCtx } from './ctx';
import { triggerLaw } from './worldLaws';
import type { ElementId } from '../data/elements';
import {
  COMBAT, REACTIONS, REACTION_COUNT, REACTION_PARAMS, REACTION_EXCLUSIONS, REACTION_PRIMERS, REACTION_SCALE,
  REACTION_CROWD_CAP as CROWD_CAP, REACTION_VISUAL_TARGETS, STATUS, type ReactionRule,
} from '../data/reactions';
import { EnemyState } from './api';
import type { EnemyRt } from './enemyStore';
import { hitEnemy, type HitSpec } from './combat';
import { applyStatus, setStatusSource, statusColumns, statusOwner, statusSourceIndex, burnDps, isBoss, type StatusColumns } from './statuses';
import { nearestEnemy, queryCircle } from './spatial';
import { weatherMul, weatherAdd } from './environment';

type ERt = EnemyRt & StatusColumns;

/** Side outputs read by spell code right after a hitEnemy call. */
export const REACT_OUT = { extraJumps: 0, last: -1 };
/** The `reaction` event of each reaction being resolved, by nesting level (its `count` is filled in at the end; nested
 *  reactions fired from inside a reaction get their own level). */
const WITNESSES:number[][]=[];
const EVS: Array<{ count: number; targets?:number[] } | null> = [];
let NEST = 0;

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
  mudRoot: IDX.mudRoot, refraction: IDX.refraction, curseDischarge: IDX.curseDischarge,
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
// ---- reaction ownership (statusOwner.ts): "a reaction needs two different spells"
/** True when EVERY status rule r reads on enemy i is owned exclusively by status source `src` (> 0) — then a hit from
 *  that spell may not fire r there. Two-status rules (chill2OrFreeze, groundedPull) are blocked only when each of the
 *  statuses present is the hitting spell's own. Shield (barrier break) has no owner. */
export function ownedOnlyBy(e: ERt, i: number, r: ReactionRule, src: number): boolean {
  if (src <= 0) return false;
  switch (r.status) {
    case 'freeze': return statusOwner(e, i, 'freeze') === src;
    case 'poison': case 'poison3': return statusOwner(e, i, 'poison') === src;
    case 'wet': return statusOwner(e, i, 'wet') === src;
    case 'burn': return statusOwner(e, i, 'burn') === src;
    case 'curse': return statusOwner(e, i, 'curse') === src;
    case 'airborne': return statusOwner(e, i, 'airborne') === src;
    case 'shock': return statusOwner(e, i, 'shock') === src;
    case 'groundedPull': return statusOwner(e, i, 'pull') === src;
    case 'chill2OrFreeze': {
      const c = e.chillAmt[i] >= 2, f = e.frozenT[i] > 0;
      return (!c || statusOwner(e, i, 'chill') === src) && (!f || statusOwner(e, i, 'freeze') === src) && (c || f);
    }
  }
  return false;
}
/** Status source of a hit for the ownership rule: its spell, or 0 for reactions' world parts / world / enemy hits. */
function hitSource(ctx: SimCtx, spec: HitSpec): number {
  return spec.world || !spec.spellId ? 0 : statusSourceIndex(ctx, spec.spellId);
}

/** HUD helper (FX_CONTRACT §9.7): can a hit from `spellId` fire reaction k on enemy i right now? Element / heavy,
 *  status present, the ownership rule, spell exclusions and the per-target ICD — everything pickReaction checks except
 *  the per-step cap and the hit's depth. `heavy` = the hit would be heavy (spellMakesHeavy for a slot). */
export function reactionReadyOn(ctx: SimCtx, spellId: string, elements: readonly ElementId[], heavy: boolean, k: number, i: number): boolean {
  const e = statusColumns(ctx.enemies);
  if (k < 0 || k >= REACTION_COUNT || i < 0 || i >= e.count || e.state[i] !== EnemyState.Alive) return false;
  const r = REACTIONS[k];
  if (r.element === 'heavy' ? !heavy : !elements.includes(r.element as ElementId)) return false;
  if (!hasStatus(e, i, r)) return false;
  const excl = REACTION_EXCLUSIONS[spellId];
  if (excl && excl.indexOf(r.id) >= 0) return false;
  if (r.icd > 0 && e.rIcd[k][i] > 0) return false;
  return !ownedOnlyBy(e, i, r, statusSourceIndex(ctx, spellId));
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
  const own = hitSource(ctx, spec);                               // reaction hits count as their trigger spell
  for (let k = 0; k < REACTION_COUNT; k++) {
    const r = REACTIONS[k];
    if (spec.fromReaction === k) continue;                      // a reaction never re-triggers itself
    if (r.element === 'heavy' ? !isHeavy(ctx, spec, amount) : !hasElement(spec, r.element)) continue;
    if (!hasStatus(e, i, r)) continue;
    if (excl && excl.indexOf(r.id) >= 0) continue;
    if (r.icd > 0 && e.rIcd[k][i] > 0) continue;
    if (own > 0 && ownedOnlyBy(e, i, r, own)) continue;         // never detonate the hitting spell's own status
    if (k === R.windChill && weatherAdd(ctx, 'windChillOff') > 0) { e.wetT[i] = 0; continue; }
    e.rIcd[k][i] = r.icd;
    sp.reactStep++;
    return k;
  }
  return -1;
}

/** Multiplier a modifier reaction applies to the triggering hit (1 for normal reactions). */
export function reactionHitMul(ctx: SimCtx, k: number, boss = false): number {
  if (k < 0) return 1;
  // 타격 증폭형도 반응이 더한 피해에만 위력을 적용한다. 원래 타격은 보존한다.
  const bonus = boss && k === R.crushingSpire ? REACTION_PARAMS.crushingSpire.bossBonus : 1;
  const m = 1 + (REACTIONS[k].hitMul - 1) * bonus * (1 + (ctx.mods?.reactionPotency ?? 0));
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
  s.fromReaction = k; s.reactionId = undefined;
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
  const minor = r.id === 'evaporate';
  if (sp.reactEvt[k]++ >= (minor ? COMBAT.minorReactionEventsPerSecond : COMBAT.reactionEventsPerKindPerSecond)) return;   // still resolves, no VFX/audio
  const ev = minor ? { t: 'reaction' as const, kind: r.id, x, y, z, radius, elements: els as ElementId[], count: 1, minor: true }
    : { t: 'reaction' as const, kind: r.id, x, y, z, radius, elements: els as ElementId[], count: 1 };
  ctx.events.push(ev);
  if (NEST > 0) EVS[NEST - 1] = ev;
}

function wide(ctx: SimCtx): number { return ctx.mods?.rules.has('wideReactions') ? REACTION_PARAMS.wideReactions : 1; }

/** Crowd buffers per output depth (a crowd collected at depth d is never overwritten by a nested reaction). */
const QG: Int32Array[] = [new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256), new Int32Array(256)];
/** Status source of the spell whose hit triggered the reaction being resolved (crowd ownership filter). */
const CROWD_OWN = { src: 0 };

/** Combat v3 crowd detonation: the other alive enemies within `radius` of (x, z) that carry rule k's status, at most
 *  CROWD_CAP (written to QG[depth], returned count). The caller consumes and detonates each. */
function crowdOf(ctx: SimCtx, e: ERt, k: number, i: number, x: number, z: number, radius: number, depth: number): number {
  const r = REACTIONS[k];
  if (!r.crowd || radius <= 0) return 0;
  const q = QR[Math.min(4, depth)], out = QG[Math.min(4, depth)];
  const n = queryCircle(ctx, x, z, radius, q);
  let c = 0;
  for (let j = 0; j < n && c < CROWD_CAP; j++) {
    const t = q[j];
    if (t === i || e.state[t] !== EnemyState.Alive || !hasStatus(e, t, r)) continue;
    // 잔여 중독이 다른 적의 연쇄 폭발에 매번 다시 소모되지 않도록 한다.
    if (k === R.toxicDetonation && e.rIcd[k][t] > 0) continue;
    if (CROWD_OWN.src > 0 && ownedOnlyBy(e, t, r, CROWD_OWN.src)) continue;   // the trigger spell's own statuses stay
    out[c++] = t;
  }
  return c;
}
function inCrowd(depth: number, n: number, t: number): boolean {
  const g = QG[Math.min(4, depth)];
  for (let k = 0; k < n; k++) if (g[k] === t) return true;
  return false;
}
function consumeFreeze(e: ERt, t: number): void {
  if (e.frozenT[t] > 0) { e.frozenT[t] = 0; e.freezeImmT[t] = STATUS.freezeImmunity; }
}

/** Post-damage: apply reaction k on enemy i (triggered by `src`, which dealt `dealt`). Output depth = src depth + 1.
 *  Combat v3: every reaction consumes the status it used; crowd reactions also detonate the primed enemies around. */
/** Player-level factor on the flat part of every reaction: 1 + REACTION_SCALE.perLevel × (level − 1). */
export function reactionLevelMul(ctx: SimCtx): number {
  return 1 + REACTION_SCALE.perLevel * Math.max(0, (ctx.player?.level ?? 1) - 1);
}

export function fireReaction(ctx: SimCtx, k: number, i: number, src: HitSpec, dealt: number): void {
  const e = statusColumns(ctx.enemies);
  const r = REACTIONS[k];
  const depth = (src.depth ?? 0) + 1;
  const potency = 1 + (ctx.mods ? ctx.mods.reactionPotency : 0);
  // combat v3 reaction power (REACTION_SCALE, one formula): base × L + frac × H, L = player-level factor, H = the
  // stronger of the triggering hit and the hit that primed this enemy (so a spread build's reactions stay strong)
  const L = reactionLevelMul(ctx);
  const pc = (e as unknown as { primeHit?: Float32Array }).primeHit;
  const H = Math.max(dealt, pc ? pc[i] * REACTION_SCALE.primerFrac : 0);
  if (pc) pc[i] = 0;
  const radius = r.radius * wide(ctx);
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  const q = QR[Math.min(4, depth)];
  const G = QG[Math.min(4, depth)];
  const alive = () => e.state[i] === EnemyState.Alive;
  REACT_OUT.last = k;
  const prevCrowdOwn = CROWD_OWN.src;
  CROWD_OWN.src = hitSource(ctx, src);
  const lvl = NEST++;
  EVS[lvl] = null;
  const wardCol = (e as unknown as { ward: Uint8Array }).ward;
  const brokeWard = wardCol[i] === k + 1;
  if (brokeWard) breakWard(ctx, i, src);
  // 중첩 반응마다 별도의 버퍼를 쓰고 실제 출력하는 이벤트에만 복사한다.
  const witness = WITNESSES[lvl] ??= [];
  witness.length=0;
  const remember=(t:number)=>{
    if(witness.length>=4*REACTION_VISUAL_TARGETS)return;
    for(let j=0;j<witness.length;j+=4)if(witness[j]===e.id[t])return;
    witness.push(e.id[t],e.x[t],e.y[t]+Math.max(1.1,e.radius[t]*2.5),e.z[t]);
  };
  remember(i);
  const deal=(t:number, spec:HitSpec)=>{ remember(t); return hitEnemy(ctx,t,spec); };
  let aff = 1;                       // enemies this reaction affected (the struck one + the ones it reached) → mana, event count
  switch (k) {
    case R.shatter: {
      const P = REACTION_PARAMS.shatter;
      consumeFreeze(e, i);
      emit(ctx, k, x, y, z, radius, EL.ice);
      const amt = (P.base * L + H * P.bonus) * potency;
      const s = prep(src, k, depth, amt, src.elements);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) consumeFreeze(e, G[j]);
      if (alive()) deal(i, s);
      for (let j = 0; j < g; j++) { const t = G[j]; if (e.state[t] === EnemyState.Alive) deal(t, s); }
      const n = queryCircle(ctx, x, z, radius, q);
      const s2 = prep(src, k, depth, Math.max(4, H * P.shardFrac * potency), EL.ice);
      s2.status = 'chill'; s2.statusPower = 1; s2.statusDur = 3;
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < P.shards; j++) {
        const t = q[j];
        if (t === i || inCrowd(depth, g, t)) continue;
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        deal(t, s2);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'iceShards', points: pts, elements: EL.ice, power: 1 });
      aff = 1 + g + c;
      break;
    }
    case R.toxicDetonation: {
      const P = REACTION_PARAMS.toxicDetonation;
      const stacks = e.poisonN[i];
      // 사망 시 독 전염에 필요한 최소 중첩을 보존한다. 재폭발은 대상별 ICD로 제한한다.
      e.poisonN[i] = Math.max(P.minStacks, Math.floor(stacks * P.keep));
      emit(ctx, k, x, y, z, radius, EL.poison);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      const dmg = (stacks * P.perStack * L + P.hitFrac * H) * potency;
      // 폭발의 중심이 보스여도 주변 일반 적에게는 보스 배율이 전파되지 않는다.
      const s = prep(src, k, depth, isBoss(e, i) ? dmg * P.bossMul : dmg, EL.poison);
      s.status = 'burn'; s.statusPower = STATUS.burn.power; s.statusDur = STATUS.burn.duration;
      if (alive()) deal(i, s);
      for (let j = 0; j < g; j++) {               // the primed crowd detonates on its own stacks
        const t = G[j], st = e.poisonN[t];
        e.poisonN[t] = Math.max(P.minStacks, Math.floor(st * P.keep));
        e.rIcd[k][t] = r.icd;
        s.amount = (st * P.perStack * L + P.hitFrac * H) * potency * (isBoss(e, t) ? P.bossMul : 1);
        if (e.state[t] === EnemyState.Alive) deal(t, s);
      }
      const splash = dmg * P.splash;
      const s2 = prep(src, k, depth, splash, EL.poison);
      s2.status = 'poison'; s2.statusPower = P.residue; s2.statusDur = STATUS.poison.duration;
      s2.originX = x; s2.originZ = z; s2.knock = 2;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const t = q[j];
        if (t === i || inCrowd(depth, g, t)) continue;
        s2.amount = isBoss(e, t) ? splash * P.bossMul : splash;
        deal(t, s2);
        c++;
      }
      aff = 1 + g + c;
      break;
    }
    case R.conductiveSurge: {
      const P = REACTION_PARAMS.conductiveSurge;
      e.wetT[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.lightning);
      const s = prep(src, k, depth, (P.base * L + H * P.frac) * potency, EL.lightning);
      s.status = 'shock'; s.statusPower = 1; s.statusDur = STATUS.shock.duration;
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);       // every wet enemy around (the surge IS a crowd)
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < g && c < r.maxTargets; j++) {
        const t = G[j];
        e.wetT[t] = 0;
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        deal(t, s);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'conductiveSurge', points: pts, elements: EL.lightning, power: 1 });
      aff = 1 + c;
      break;
    }
    case R.flashFreeze: {
      const P = REACTION_PARAMS.flashFreeze;
      const freezeOne = (t: number) => {
        e.wetT[t] = 0;
        if (e.elite[t] > 0 || isBoss(e, t)) applyStatus(ctx, t, 'chill', P.eliteChill, STATUS.chill.duration, depth);
        else { e.freezeImmT[t] = 0; applyStatus(ctx, t, 'freeze', 1, P.freeze, depth); }
      };
      emit(ctx, k, x, y, z, radius, EL.ice);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      const s = prep(src, k, depth, (P.base * L + P.hitFrac * H) * potency, EL.ice);
      freezeOne(i);
      for (let j = 0; j < g; j++) { const t = G[j]; remember(t); freezeOne(t); if (s.amount > 0 && e.state[t] === EnemyState.Alive) deal(t, s); }
      aff = 1 + g;
      break;
    }
    case R.steamBurst: {
      const P = REACTION_PARAMS.steamBurst;
      const remain = burnDps(e, i) * e.burnT[i];
      e.burnT[i] = 0; e.burnDps[i] = 0; e.heat[i] = 0;
      emit(ctx, k, x, y - 0.4, z, radius, EL.water);
      ctx.fx.spawn(ctx.rng.combat.next(), { kind: 'steamCloud', beh: 'envState', x, y: y - 1, z, radius: P.cloudRadius, life: P.cloudLife, owner: -1, elements: EL.water });
      const cap = P.cap + P.capPerMin * ctx.time / 60;
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      let extra = 0;                                               // every burning enemy around adds its own fire to the burst
      for (let j = 0; j < g; j++) { const t = G[j]; extra += burnDps(e, t) * e.burnT[t]; e.burnT[t] = 0; e.burnDps[t] = 0; e.heat[t] = 0; }
      const dmg = Math.min(cap, P.base * L + P.burnFrac * (remain + extra) + P.hitFrac * H) * potency * weatherMul(ctx, 'steamCrackBonus');
      const s = prep(src, k, depth, dmg, EL.water);
      s.originX = x; s.originZ = z; s.knock = 3;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        s.amount = dmg * (isBoss(e, q[j]) ? P.bossMul : 1);
        deal(q[j], s); c++;
      }
      aff = Math.max(1, c);
      break;
    }
    case R.purgingFlare: {
      const P = REACTION_PARAMS.purgingFlare;
      e.curseT[i] = 0; e.curseAmt[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.light);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) { e.curseT[G[j]] = 0; e.curseAmt[G[j]] = 0; }
      const frac = isBoss(e, i) ? P.maxHpBoss : e.elite[i] > 0 ? P.maxHpElite : P.maxHp;
      const dmg = Math.min(P.capHit * Math.max(1, H), P.base * L + frac * e.maxHp[i] + P.hitFrac * H) * potency;
      const s = prep(src, k, depth, dmg, EL.light);
      s.purge = true;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      if (alive()) { deal(i, s); c++; }
      for (let j = 0; j < g; j++) if (e.state[G[j]] === EnemyState.Alive) { deal(G[j], s); c++; }
      for (let j = 0; j < n && c < r.maxTargets + g; j++) { if (q[j] === i || inCrowd(depth, g, q[j])) continue; deal(q[j], s); c++; }
      if (c > 0) healPlayer(ctx, Math.min(P.healCap, c * P.healPer));   // emits playerHeal
      aff = Math.max(1, c);
      break;
    }
    case R.gravitySlam: {
      const P = REACTION_PARAMS.gravitySlam;
      e.airT[i] = 0;
      emit(ctx, k, x, y - 0.9, z, radius, EL.gravity);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) e.airT[G[j]] = 0;
      const dmg = (P.base * L + P.maxHp * e.maxHp[i] + P.hitFrac * H) * potency;
      const s = prep(src, k, depth, dmg, EL.gravity);
      s.heavy = true; s.status = 'stagger'; s.statusPower = 1; s.statusDur = STATUS.stagger.duration;
      s.status2 = 'grounded'; s.status2Power = 1; s.status2Dur = P.grounded;
      if (alive()) deal(i, s);
      for (let j = 0; j < g; j++) if (e.state[G[j]] === EnemyState.Alive) deal(G[j], s);   // the lifted crowd slams too
      s.amount = dmg * P.splash; s.status2 = undefined;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) { if (q[j] === i || inCrowd(depth, g, q[j])) continue; deal(q[j], s); c++; }
      aff = 1 + g + c;
      break;
    }
    case R.overload: {
      e.shockT[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.overload);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) e.shockT[G[j]] = 0;                // the shocked crowd discharges into the blast
      const P = REACTION_PARAMS.overload;
      const s = prep(src, k, depth, (P.base * L + P.frac * H) * potency * (1 + Math.min(P.bonusCap, P.perShock * g)), EL.overload);
      s.status = 'stagger'; s.statusPower = 1; s.statusDur = STATUS.stagger.duration; s.originX = x; s.originZ = z; s.knock = 2;
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets + g; j++) { deal(q[j], s); c++; }
      aff = Math.max(1, c);
      break;
    }
    case R.crystalConduct: {
      consumeFreeze(e, i);
      emit(ctx, k, x, y, z, 1, EL.lightning);
      REACT_OUT.extraJumps += REACTION_PARAMS.crystalConduct.jumps;
      break;
    }
    case R.thermalCrack: {
      e.chillAmt[i] = 0; e.chillT[i] = 0;
      consumeFreeze(e, i);
      emit(ctx, k, x, y, z, 1, EL.fire);
      if (alive()) applyStatus(ctx, i, 'wet', 1, REACTION_PARAMS.thermalCrack.wet, depth);
      break;
    }
    case R.crushingSpire: {
      e.pullT[i] = 0; e.groundedT[i] = 0;
      emit(ctx, k, x, y, z, 1, EL.earth);
      if (alive() && !isBoss(e, i) && e.staggerT[i] < REACTION_PARAMS.crushingSpire.stagger) e.staggerT[i] = REACTION_PARAMS.crushingSpire.stagger;
      break;
    }
    case R.mudRoot: {
      // 습윤 + 대지: the wet ground turns to mud — the wet group around is rooted and hit (consumes Wet)
      const P = REACTION_PARAMS.mudRoot;
      emit(ctx, k, x, y - 0.9, z, radius, EL.earth);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      const s = prep(src, k, depth, (P.base * L + P.frac * H) * potency, EL.earth);
      const rootOne = (t: number) => {
        e.wetT[t] = 0;
        const d = isBoss(e, t) ? 0 : e.elite[t] > 0 ? P.root * 0.5 : P.root;
        if (d > e.rootT[t]) e.rootT[t] = d;
        applyStatus(ctx, t, 'slow', P.slow, P.root + 1, depth);
      };
      rootOne(i);
      for (let j = 0; j < g; j++) { const t = G[j]; rootOne(t); if (e.state[t] === EnemyState.Alive) deal(t, s); }
      aff = 1 + g;
      break;
    }
    case R.refraction: {
      // 냉기(2+)/빙결 + 빛: the light refracts through the ice into the enemies around (consumes Chill / Freeze)
      const P = REACTION_PARAMS.refraction;
      e.chillAmt[i] = 0; e.chillT[i] = 0; consumeFreeze(e, i);
      emit(ctx, k, x, y, z, radius, EL.light);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) { const t = G[j]; e.chillAmt[t] = 0; e.chillT[t] = 0; consumeFreeze(e, t); }
      const s = prep(src, k, depth, (P.base * L + P.frac * H) * potency * (1 + Math.min(P.bonusCap, P.perChilled * g)), EL.light);
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets + Math.min(g, P.extraTargets); j++) {
        const t = q[j];
        if (t === i) continue;
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        deal(t, s);
        if (e.state[t] === EnemyState.Alive) e.dazzleT[t] = Math.max(e.dazzleT[t], P.dazzle);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'refraction', points: pts, elements: EL.light, power: 1 });
      aff = 1 + c;
      break;
    }
    case R.curseDischarge: {
      // 저주 + 번개: the curse discharges as lightning (consumes Curse) — the cursed crowd discharges with it — and the
      // curse jumps to the enemies around that were not cursed
      const P = REACTION_PARAMS.curseDischarge;
      const amt = e.curseAmt[i];
      e.curseT[i] = 0; e.curseAmt[i] = 0;
      emit(ctx, k, x, y, z, radius, EL.lightning);
      const g = crowdOf(ctx, e, k, i, x, z, radius, depth);
      for (let j = 0; j < g; j++) { e.curseT[G[j]] = 0; e.curseAmt[G[j]] = 0; }
      const dmg = (P.base * L + P.frac * H) * potency;
      const s = prep(src, k, depth, dmg, EL.lightning);
      s.status = 'shock'; s.statusPower = 1; s.statusDur = STATUS.shock.duration;
      const discharge = (t: number) => {
        s.amount = dmg * (isBoss(e, t) ? P.bossMul : 1);
        if (e.state[t] === EnemyState.Alive) deal(t, s);
      };
      discharge(i);
      const pts: number[] = [];
      for (let j = 0; j < g; j++) { const t = G[j]; remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]); discharge(t); }
      const n = queryCircle(ctx, x, z, radius, q);
      let c = 0;
      for (let j = 0; j < n && c < P.spread; j++) {
        const t = q[j];
        if (t === i || inCrowd(depth, g, t) || e.state[t] !== EnemyState.Alive) continue;
        applyStatus(ctx, t, 'curse', Math.max(STATUS.curse.power, amt / STATUS.curse.mul), STATUS.curse.duration, depth);
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        c++;
      }
      if (pts.length) ctx.events.push({ t: 'chain', kind: 'curseDischarge', points: pts, elements: EL.lightning, power: 0.8 });
      aff = 1 + g + c;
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
        remember(t); pts.push(x, y - 0.2, z, e.x[t], e.y[t] + 0.8, e.z[t]);
        applyStatus(ctx, t, 'burn', dps, STATUS.burn.duration, depth);
        c++;
      }
      if (c > 0) {
        e.burnT[i] = 0; e.burnDps[i] = 0; e.heat[i] = 0;
        ctx.events.push({ t: 'chain', kind: 'wildfire', points: pts, elements: EL.fire, power: 1 });
      }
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
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < r.maxTargets; j++) {
        const t = q[j];
        if (t === i || e.wetT[t] <= 0) continue;
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        applyStatus(ctx, t, 'poison', stacks, STATUS.poison.duration, depth);
        c++;
      }
      if (c > 0) {
        // 습윤을 통해 독이 퍼져도 원래 대상의 중독 중첩과 남은 시간은 유지한다.
        ctx.events.push({ t: 'chain', kind: 'corrosiveSpread', points: pts, elements: EL.poison, power: 0.7 });
      }
      aff = 1 + c;
      break;
    }
    case R.blight: {
      emit(ctx, k, x, y, z, 1, EL.poison);
      e.curseT[i] = 0; e.curseAmt[i] = 0;                    // combat v3: the curse turns into Blight (consumed)
      e.blightT[i] = REACTION_PARAMS.blight.duration;
      break;
    }
    case R.magnetize: {
      emit(ctx, k, x, y, z, radius, EL.gravity);
      e.shockT[i] = 0;                                       // combat v3: consumed
      e.magnetT[i] = REACTION_PARAMS.magnetize.duration;
      applyStatus(ctx, i, 'grounded', 1, REACTION_PARAMS.magnetize.duration, depth);
      const s = prep(src, k, depth, (REACTION_PARAMS.magnetize.arc * L + 0.4 * H) * potency, EL.lightning);
      const n = queryCircle(ctx, x, z, radius, q);
      const pts: number[] = [];
      let c = 0;
      for (let j = 0; j < n && c < 6; j++) {
        const t = q[j];
        if (t === i || e.shockT[t] <= 0) continue;
        remember(t); pts.push(x, y, z, e.x[t], e.y[t] + 1, e.z[t]);
        deal(t, s);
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
  // 실제 전파도 결계 파괴도 없으면 발동 기록, 연출과 연쇄 보상을 남기지 않는다.
  const spread = k === R.corrosiveSpread || k === R.wildfire;
  if (spread && (aff > 1 || brokeWard)) emit(ctx, k, x, y, z, radius, k === R.wildfire ? EL.fire : EL.poison);
  NEST = lvl;
  CROWD_OWN.src = prevCrowdOwn;
  if (spread && aff === 1 && !brokeWard) return;
  if (src.spellId && ctx.stats?.reactionDetails) {
    const detail = ctx.stats.reactionDetails[src.spellId] ??= {};
    (detail[r.id] ??= { damage: 0, targets: 0 }).targets += aff;
  }
  const rbs = ctx.stats?.reactionsBySpell;
  if (rbs && src.spellId) { const m = rbs[src.spellId] ??= {}; m[r.id] = (m[r.id] ?? 0) + 1; }
  const myEv = EVS[lvl] as { count: number; targets?:number[] } | null;     // (set by emit during the switch)
  if (myEv) { myEv.count=aff; myEv.targets=witness.slice(); }                           // one event per reaction, carrying the crowd it affected
  // 전파 대상이 없으면 원래 상태를 유지하고 마나도 돌려주지 않는다.
  if (!spread || aff > 1) reactionMana(ctx, src, aff, r);
  // 전장 효과로 감전만 전파한다. 추가 타격이나 반응 보상은 발생하지 않는다.
  if (triggerLaw(ctx, 'echo')) {
    const target = nearestEnemy(ctx, x, z, 6, e.id[i]);
    if (target >= 0) {
      const prev = setStatusSource(0);
      applyStatus(ctx, target, 'shock', 1, 3, depth);
      setStatusSource(prev);
      ctx.events.push({ t: 'chain', kind: 'echo', points: [x, y, z, e.x[target], e.y[target] + 1, e.z[target]], elements: EL.lightning, power: 0.8 });
    }
  }
}

/** 플레이어 마법의 직접 반응만 환급한다. 파생 타격의 재반응은 피해와 상태 효과만 낸다. */
function reactionMana(ctx: SimCtx, src: HitSpec, aff: number, rule: ReactionRule): void {
  if (!src.spellId || !ctx.spells || src.reaction || src.world) return;
  const sp = ctx.spells, sec = Math.floor(ctx.tick / 60);
  if (sp.manaReactSec !== sec) { sp.manaReactSec = sec; sp.manaReactN = 0; }
  const perEnemy = Math.min(MANA.reactionPerEnemy, rule.manaPerEnemy ?? MANA.reactionPerEnemy);
  const amt = Math.min(perEnemy * aff, MANA.reactionCapPerSec - sp.manaReactN);
  if (amt <= 0) return;
  sp.manaReactN += amt;
  gainMana(ctx, amt, 'reaction');
}

// ---------------------------------------------------------------------------------------------------------------
// Combat v3 elite wards: an elite takes × REACTION_PARAMS.ward.mul damage until its ONE matching reaction fires on it
// (breaks at once) or it has taken ward.erode × max HP (slow erosion). Break → `reaction` event kind 'wardBreak'
// (count 1) + stun + a flash hit. Enemy view: `ward` = REACTIONS index + 1 (0 = none).

/** Ward for a new elite: a reaction the run can actually make (trigger + a primer element both in the pool; 'heavy'
 *  needs earth). Returns REACTIONS index + 1, or 0 when none fits. Draws one number from `rng`. */
export function pickWard(pool: readonly ElementId[], rng: { next(): number }): number {
  let n = 0;
  // evaporate emits an event since 2026-12-12 (its VFX is ready) but stays out of the ward pool, as before
  const ok = (r: ReactionRule) => r.event && r.id !== 'evaporate' && (r.element === 'heavy' ? pool.includes('earth') : pool.includes(r.element))
    && REACTION_PRIMERS[r.status].some(el => pool.includes(el));
  for (const r of REACTIONS) if (ok(r)) n++;
  const roll = rng.next();
  if (n === 0) return 0;
  let pick = Math.floor(roll * n);
  for (let k = 0; k < REACTION_COUNT; k++) if (ok(REACTIONS[k]) && pick-- === 0) return k + 1;
  return 0;
}

/** Break enemy i's ward (matching reaction or erosion). */
export function breakWard(ctx: SimCtx, i: number, src: HitSpec): void {
  const e = statusColumns(ctx.enemies) as ERt & { ward: Uint8Array; wardDmg: Float32Array };
  if (!e.ward[i]) return;
  e.ward[i] = 0; e.wardDmg[i] = 0;
  const P = REACTION_PARAMS.ward;
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  ctx.events.push({ t: 'reaction', kind: 'wardBreak', x, y, z, radius: 1.5, elements: src.elements as ElementId[], count: 1 });
  const rc = ctx.stats?.reactionCounts;
  if (rc) rc.wardBreak = (rc.wardBreak ?? 0) + 1;
  if (src.spellId && ctx.stats?.reactionsBySpell) {
    const m = ctx.stats.reactionsBySpell[src.spellId] ??= {};
    m.wardBreak = (m.wardBreak ?? 0) + 1;
    const details = (ctx.stats.reactionDetails ??= {})[src.spellId] ??= {};
    (details.wardBreak ??= { damage: 0, targets: 0 }).targets++;
  }
  const depth = (src.depth ?? 0) + 1;
  if (!isBoss(e, i)) applyStatus(ctx, i, 'stun', 1, P.stun, depth);
  if (depth > maxReactionDepth(ctx) || e.state[i] !== EnemyState.Alive) return;
  const s = prep(src, -1, depth, P.flash, src.elements);
  s.fromReaction = undefined; s.reactionId = 'wardBreak';
  hitEnemy(ctx, i, s);
}

/** R17 Barrier Break: Light broke the shield → stun (elite half, boss none) + flash damage. Called by hitEnemy. */
export function barrierBreak(ctx: SimCtx, i: number, src: HitSpec): void {
  const e = statusColumns(ctx.enemies);
  const P = REACTION_PARAMS.barrierBreak;
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  ctx.events.push({ t: 'reaction', kind: 'barrierBreak', x, y, z, radius: 1.2, elements: EL.light });
  const rc = ctx.stats?.reactionCounts;
  if (rc) rc.barrierBreak = (rc.barrierBreak ?? 0) + 1;
  if (src.spellId && ctx.stats?.reactionsBySpell) {
    const m = ctx.stats.reactionsBySpell[src.spellId] ??= {};
    m.barrierBreak = (m.barrierBreak ?? 0) + 1;
    const details = (ctx.stats.reactionDetails ??= {})[src.spellId] ??= {};
    (details.barrierBreak ??= { damage: 0, targets: 0 }).targets++;
  }
  if (!isBoss(e, i)) applyStatus(ctx, i, 'stun', 1, e.elite[i] > 0 ? P.eliteStun : P.stun, (src.depth ?? 0) + 1);
  const depth = (src.depth ?? 0) + 1;
  if (depth > maxReactionDepth(ctx) || e.state[i] !== EnemyState.Alive) return;
  const s = prep(src, -1, depth, P.flash, EL.light);
  s.fromReaction = undefined; s.reactionId = 'barrierBreak';
  hitEnemy(ctx, i, s);
}


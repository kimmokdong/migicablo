// [W3] Damage pipeline — docs/SPELL_DATABASE.md §0.2 + docs/ELEMENTAL_INTERACTIONS.md §0–§2.
//
// final = Σ_parts (amount / nParts) × (1 + mods.damage + mods.elemDamage[e_p]) × elementMultiplier(type, mutation, e_p)
//         × (1 + vulnerability bucket, capped) × phase/env × groundOnly(0.5 vs floating unless Grounded)
//         × bulwark front (0.25) × (1 − armor) × takenMul × tier boosts × modifier reaction × crit
// Shield HP (EnemyStore.shield) absorbs first; Light / purge hits count ×2 against it (R17 Barrier Break on break).
// Order per hit (§0): reaction check vs PRE-hit statuses → damage → reaction effect → statuses → kill.
// Allies (enemies.ally) are never damaged.
import type { Mods, SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import { ELEMENTS } from '../data/elements';
import { MutationFlag, type SpellDef } from '../data/defs';
import { elementMultiplier, CONDUCTIVE_CHAIN_FLAG } from '../data/enemies';
import { REACTIONS, COMBAT, REACTION_PARAMS, STATUS, type ExtStatusId } from '../data/reactions';
import { RESONANCE } from '../data/environment';
import { chainMasteryBonus } from '../data/spellTraits';
import { SPELLS, CAST_PROFILES, MANA } from '../data/spells';
import { EnemyState, HitFlag } from './api';
import { EF } from './enemyStore';
import { killEnemy } from './deaths';
import { gainMana, healPlayer } from './player';
import { applyStatus, onKillSpread, setStatusSource, statusSourceIndex, vulnerability, isGrounded, STATUS_OVR } from './statuses';
import { pickReaction, fireReaction, reactionHitMul, barrierBreak, breakWard, R } from './reactions';
import { weatherMul, weatherAdd, resonanceFactor, phaseDamageMul } from './environment';
import { queryCircle } from './spatial';

export interface HitSpec {
  doubled?: boolean;        // combat v3: the rain's second lightning strike (never doubles again)
  amount: number;                      // base damage before mods
  elements: readonly ElementId[];      // split evenly (fusion); first element is the "killing" element
  spellId: string;                     // '' for world/reaction damage without a spell owner
  slot: number;                        // spell slot index or -1
  groundOnly?: boolean;
  dot?: boolean;                       // damage-over-time tick (no crit, no reaction, HitFlag.Dot)
  noCrit?: boolean;
  depth?: number;                      // reaction depth (0 direct, 1 reaction, 2 reaction-of-reaction)
  status?: ExtStatusId; statusPower?: number; statusDur?: number;  // optional status to apply on hit
  knock?: number; knockX?: number; knockZ?: number;                 // knockback impulse (m/s)
  originX?: number; originZ?: number;
  purge?: boolean;                     // strips shields (×2 vs shield HP) + applies nothing else by itself
  // ---- additive W3 fields
  heavy?: boolean;                     // heavy hit (Shatter trigger, knockback ×) — Earth hits are always heavy
  shatter?: boolean;                   // legacy alias of heavy for frozen targets
  reaction?: boolean;                  // damage produced by a reaction (HitFlag.Reaction)
  lifesteal?: number;                  // extra lifesteal fraction vs cursed targets
  status2?: ExtStatusId; status2Power?: number; status2Dur?: number; // second status (fusions apply both)
  volley?: Set<number>;
  bonusShot?: boolean;
  reactionId?: string;
  fromReaction?: number;               // REACTIONS index that produced this hit (never re-triggers itself)
  world?: boolean;                     // world-object damage (stats key 'world')
  chain?: boolean;                     // lightning chain / strike (ignores the bulwark frontal shield)
  noRefund?: boolean;                  // M2: a delayed follow-up of an earlier cast (re-strike) — never the rapid-hit mana gain
  release?: boolean;                   // M5b stasisHex: the stored-damage release (passes through Stasis)
  ionChain?: boolean;                  // M5b flashRail: an ionized-line chain hit (does not chain again)
  below?: boolean;                     // eruption from the ground under the target (ignores the bulwark frontal shield)
  conduct?: boolean;                   // shock conduct arc (does not conduct again)
  split?: readonly number[];           // fusion damage split per element part (defaults to even)
}

/** Weakness/resistance multiplier (W2 table + mutations). */
export function elementMul(typeIdx: number, element: ElementId, mutation = 0): number {
  return elementMultiplier(typeIdx, mutation, element);
}

// ---------------------------------------------------------------------------------------------------------------
// Pure damage calculation (tests use this directly)

export interface HitCalcArgs {
  amount: number;
  partMul: ArrayLike<number>;          // element multiplier per damage part
  partBonus?: ArrayLike<number>;       // mods.elemDamage bonus per part
  partSplit?: ArrayLike<number>;       // share per part (default even)
  damageMod?: number;                  // mods.damage
  statusMul?: number;                  // 1 + vulnerability bucket (already capped)
  envMul?: number;
  spellMul?: number;                   // relic tier boosts × modifier reactions
  groundOnly?: boolean; floating?: boolean; grounded?: boolean;
  frontal?: boolean;                   // origin inside a bulwark frontal arc
  purge?: boolean;
  armor?: number; takenMul?: number;
  dot?: boolean; noCrit?: boolean;
  critChance?: number; critMul?: number; critRoll?: number;     // roll in [0,1); crit if roll < chance
}
export interface HitCalcResult { damage: number; flags: number }
const CALC: HitCalcResult = { damage: 0, flags: 0 };

/** Pure damage formula. Returns a shared result object (copy the fields if you need to keep them). */
export function computeHitDamage(a: HitCalcArgs): HitCalcResult {
  const n = Math.max(1, a.partMul.length);
  const dmgMod = a.damageMod ?? 0;
  let sum = 0; let flags = 0;
  for (let p = 0; p < n; p++) {
    const m = a.partMul.length ? a.partMul[p] : 1;
    const bonus = a.partBonus ? a.partBonus[p] ?? 0 : 0;
    const share = a.partSplit && a.partSplit.length === n ? a.partSplit[p] : 1 / n;
    sum += a.amount * share * Math.max(0, 1 + dmgMod + bonus) * m;
    if (m > 1.0001) flags |= HitFlag.Weak;
    else if (m < 0.9999) flags |= HitFlag.Resist;
  }
  let d = sum * (a.statusMul ?? 1) * (a.envMul ?? 1) * (a.spellMul ?? 1);
  if (a.groundOnly && a.floating && !a.grounded) d *= COMBAT.groundOnlyMul;
  if (a.frontal && !a.purge) d *= COMBAT.frontShieldMul;
  d *= 1 - Math.min(0.9, Math.max(0, a.armor ?? 0));
  d *= a.takenMul ?? 1;
  if (a.dot) flags |= HitFlag.Dot;
  else if (!a.noCrit) {
    const chance = a.critChance ?? COMBAT.critChance;
    const roll = a.critRoll ?? 1;
    if (roll < chance) { d *= a.critMul ?? COMBAT.critMul; flags |= HitFlag.Crit; }
  }
  CALC.damage = d > 0 ? d : 0; CALC.flags = flags;
  return CALC;
}

/** Relic rules evolveBoost / fusionBoost: the additive spell-multiplier bonus for `def`'s tier (0 when none). Shared by
 *  hitEnemy and the stat preview (sim/statRows.ts). */
export function tierBoost(mods: Mods, def: SpellDef): number {
  let b = 0;
  if ((def.tier === 1 || def.tier === 2) && mods.rules.has('evolveBoost')) b += COMBAT.tierBoost;
  if ((def.tier === 3 || def.tier === 4) && mods.rules.has('fusionBoost')) b += COMBAT.tierBoost;
  return b;
}

// ---------------------------------------------------------------------------------------------------------------
// hitEnemy — the ONLY damage path for enemies

const PART_MUL = new Float32Array(4);
const PART_BONUS = new Float32Array(4);
const PART_SPLIT = new Float32Array(4);
const ARGS: HitCalcArgs = { amount: 0, partMul: PART_MUL, partBonus: PART_BONUS };
const PART_VIEW: Float32Array[] = [PART_MUL.subarray(0, 1), PART_MUL.subarray(0, 2), PART_MUL.subarray(0, 3), PART_MUL.subarray(0, 4)];
const BONUS_VIEW: Float32Array[] = [PART_BONUS.subarray(0, 1), PART_BONUS.subarray(0, 2), PART_BONUS.subarray(0, 3), PART_BONUS.subarray(0, 4)];
const SPLIT_VIEW: Float32Array[] = [PART_SPLIT.subarray(0, 1), PART_SPLIT.subarray(0, 2), PART_SPLIT.subarray(0, 3), PART_SPLIT.subarray(0, 4)];
const DEFAULT_ELEMENTS: ElementId[] = ['fire'];
const LIGHTNING: ElementId[] = ['lightning'];

/** Info about the hit that killed the last enemy (read by death hooks). */
export const KILL = { depth: 0, dealt: 0, spellId: '' };

function slotFor(ctx: SimCtx, slot: number, spellId: string): number {
  const slots = ctx.spells.slots;
  if (slot >= 0 && slot < slots.length && slots[slot].id === spellId) return slot;
  if (!spellId) return -1;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === spellId) return k;
  return -1;
}

function has(els: readonly ElementId[], el: ElementId): boolean {
  for (let k = 0; k < els.length; k++) if (els[k] === el) return true;
  return false;
}

const CONDUCT: HitSpec[] = [mkSpec(), mkSpec(), mkSpec(), mkSpec()];
function mkSpec(): HitSpec { return { amount: 0, elements: LIGHTNING, spellId: '', slot: -1 }; }
const QC = new Int32Array(512);

/** Deal damage to enemy i. Returns damage actually dealt (after mods). */
export function hitEnemy(ctx: SimCtx, i: number, spec: HitSpec): number {
  const e = ctx.enemies;
  if (i < 0 || i >= e.count || e.state[i] !== EnemyState.Alive || e.ally[i]) return 0;
  // M5b stasisHex: an enemy in Stasis cannot be hurt now — the raw amount is stored and released when Stasis ends
  const stT = (e as unknown as { stasisT?: Float32Array }).stasisT;
  if (stT && stT[i] > 0 && !spec.release) { (e as unknown as { stasisDmg: Float32Array }).stasisDmg[i] += spec.amount; return 0; }
  const mods = ctx.mods;
  const els = spec.elements.length ? spec.elements : DEFAULT_ELEMENTS;
  const np = Math.min(4, els.length);
  const type = e.type[i];
  const mut = e.mutation[i];
  let lightHit = false;
  let phase = 1;
  const corT = (e as unknown as { corrodeT?: Float32Array }).corrodeT;
  const corroded = !!corT && corT[i] > 0;
  const fearT = (e as unknown as { fearT?: Float32Array }).fearT;
  const feared = !!fearT && fearT[i] > 0;
  for (let p = 0; p < np; p++) {
    const el = els[p];
    PART_MUL[p] = ctx.dev?.neutralTrial ? 1 : elementMultiplier(type, mut, el);
    // M5c toxicCurrent Corroded: resistances become neutral, weaknesses +10 %
    if (corroded) PART_MUL[p] = PART_MUL[p] < 1 ? 1 : PART_MUL[p] > 1 ? PART_MUL[p] + 0.1 : 1;
    // M5c wailingGale: Terrified enemies take +15 % from Wind
    if (ctx.boss?.active && e.id[i]===ctx.boss.enemyId && ctx.boss.wardKeys.has('elementalVeil') && el===ctx.boss.element) PART_MUL[p] *= .75;
    if (el === 'wind' && feared) PART_MUL[p] *= 1.15;
    PART_BONUS[p] = mods ? mods.elemDamage[ELEMENTS[el].index] : 0;
    PART_SPLIT[p] = spec.split && spec.split.length === np ? spec.split[p] : 1 / np;
    if (el === 'light') lightHit = true;
    phase = Math.max(phase, phaseDamageMul(ctx, el));
  }
  const flagsE = e.flags[i];
  const boss = (flagsE & EF.Boss) !== 0;
  const ox = spec.originX ?? ctx.player.x, oz = spec.originZ ?? ctx.player.z;
  const purge = !!spec.purge || lightHit;
  let frontal = false;
  if ((flagsE & EF.Shielded) !== 0 && !spec.purge && !spec.chain && !spec.below && !spec.dot) {
    const dx = ox - e.x[i], dz = oz - e.z[i];
    const l = Math.hypot(dx, dz);
    if (l > 1e-4) {
      const fy = e.yaw[i];
      frontal = (dx * Math.sin(fy) + dz * Math.cos(fy)) / l >= COMBAT.frontCos;
    }
  }
  let spellMul = 1;
  // per-level `pw` balance factor of evolved/fused spells (sim-derived; scales the spell's own hits and DoTs)
  if (spec.spellId && !spec.reaction && !spec.world) {
    const k = slotFor(ctx, spec.slot, spec.spellId);
    if (k >= 0) { const sl = ctx.spells.slots[k]; const pw = sl.def.levels[sl.level - 1].pw; if (pw) spellMul *= pw; }
    const devMul = ctx.dev?.dmgMul?.[spec.spellId];              // playtest panel only (undefined in a normal run)
    if (devMul !== undefined) spellMul *= devMul;
  }
  if (spec.spellId && mods && mods.rules.size > 0) {
    const sd = SPELLS[spec.spellId];
    if (sd) spellMul += tierBoost(mods, sd);
  }
  // ---- reaction check against PRE-hit statuses (modifier reactions scale this hit)
  const rk = pickReaction(ctx, i, spec, spec.amount);
  const reactionMul = reactionHitMul(ctx, rk, boss);
  spellMul *= reactionMul;
  if(ctx.boss?.strike?.exposed && e.id[i]===ctx.boss.enemyId) spellMul*=1.35;
  const floating = ((flagsE & EF.Floating) !== 0 && (flagsE & EF.Boss) === 0) || e.airT[i] > 0;   // fifth pass: the Calamity is not 'floating' for ground-only damage (hovers())
  const eligibleCrit = !spec.dot && !spec.noCrit;
  // 동시 발사한 추가탄만 중복 피해를 줄인다. 나중에 도착한 기본탄은 항상 100%.
  const repeat = spec.bonusShot && spec.volley?.has(e.id[i]);
  spec.volley?.add(e.id[i]);
  // 탑·잔불·빙판 등 주 피해를 복제하지 않는 마법은 중첩 직격의 감쇠를 완화한다.
  const id = spec.spellId;
  const residual = id === 'crystalConductor' || id === 'rimeSkimmer' || id === 'tidalWave' ||
    id === 'greatTsunami' || id === 'frozenTide' ? 0.52 : id === 'fireball' ? 0.38 : 0.28;
  ARGS.amount = spec.amount * (repeat ? residual / 0.65 : 1);
  ARGS.partMul = PART_VIEW[np - 1]; ARGS.partBonus = BONUS_VIEW[np - 1]; ARGS.partSplit = SPLIT_VIEW[np - 1];
  ARGS.damageMod = mods ? mods.damage : 0;
  if (spec.spellId && !spec.world && !spec.reaction && mods?.rules.has('chainMastery')) {
    ARGS.damageMod += chainMasteryBonus(spec.spellId);
  }
  ARGS.statusMul = 1 + vulnerability(e, i); ARGS.envMul = phase; ARGS.spellMul = spellMul;
  ARGS.groundOnly = !!spec.groundOnly && rk !== R.crushingSpire; ARGS.floating = floating;
  ARGS.grounded = isGrounded(e, i);
  ARGS.frontal = frontal; ARGS.purge = !!spec.purge;
  const warded = (e as unknown as { ward?: Uint8Array }).ward?.[i] ?? 0;
  ARGS.armor = e.armor[i]; ARGS.takenMul = (e.takenMul[i] || 1) * (warded ? REACTION_PARAMS.ward.mul : 1);   // combat v3 elite ward
  ARGS.dot = !!spec.dot; ARGS.noCrit = !!spec.noCrit;
  ARGS.critChance = COMBAT.critChance + (mods ? mods.critChance : 0);
  ARGS.critMul = COMBAT.critMul + (mods ? mods.critMul : 0);
  ARGS.critRoll = eligibleCrit ? ctx.rng.combat.next() : 1;
  const res = computeHitDamage(ARGS);
  const dmg = res.damage;
  let eroded = false;
  if (warded && dmg > 0) {                                  // slow erosion of the ward
    const wd = (e as unknown as { wardDmg: Float32Array }).wardDmg;
    wd[i] += dmg;
    eroded = wd[i] >= REACTION_PARAMS.ward.erode * e.maxHp[i];
  }
  let flags = res.flags;
  if (spec.reaction || rk >= 0) flags |= HitFlag.Reaction;

  // ---- shield HP absorbs first (Light / purge ×2 vs shield)
  let hpDmg = dmg;
  let broke = false;
  if (e.shield[i] > 0) {
    const strip = purge ? COMBAT.lightVsShield : 1;
    const absorb = dmg * strip;
    flags |= HitFlag.Shield;
    if (absorb < e.shield[i]) { e.shield[i] -= absorb; hpDmg = 0; }
    else { hpDmg = (absorb - e.shield[i]) / strip; e.shield[i] = 0; broke = lightHit; }
  }
  if (boss && dmg>0 && ctx.boss?.active && e.id[i]===ctx.boss.enemyId && ctx.boss.introT<=0 &&
      ctx.boss.wardKeys.has('reflectPrism') && ctx.boss.fightT>=ctx.boss.reflectAt) {
    ctx.boss.reflectPending=true; ctx.boss.reflectAt=ctx.boss.fightT+6;
  }
  e.hp[i] -= hpDmg;
  e.hitFlash[i] = 1;
  e.lastEl[i] = ELEMENTS[els[0]].index;

  // ---- stats
  const st = ctx.stats;
  const key = spec.spellId || (spec.dot ? 'dot' : spec.world ? 'world' : spec.reaction ? 'reaction' : 'other');
  if (st) {
    st.damageBySpell[key] = (st.damageBySpell[key] ?? 0) + dmg;
    if (st.hitsBySpell) st.hitsBySpell[key] = (st.hitsBySpell[key] ?? 0) + 1;
    // 반응 자체의 타격은 전액, 증폭형은 같은 치명타·방어 보정 후 증가분만 분리한다.
    const extra = spec.reaction ? dmg : reactionMul > 1 ? dmg - dmg / reactionMul : 0;
    if (extra > 0 && st.reactionDamageBySpell) {
      const bySpell = st.reactionDamageBySpell;
      bySpell[key] = (bySpell[key] ?? 0) + extra;
      const id = spec.reaction ? spec.reactionId ?? REACTIONS[spec.fromReaction ?? -1]?.id : REACTIONS[rk]?.id;
      if (id && st.reactionDetails) {
        const detail = (st.reactionDetails[key] ??= {});
        (detail[id] ??= { damage: 0, targets: 0 }).damage += extra;
      }
    }
    if (spec.reaction) st.damageReaction = (st.damageReaction ?? 0) + dmg;
    else if (spec.dot) st.damageDot = (st.damageDot ?? 0) + dmg;
  }
  const probe = ctx.hooks?.onHit;
  if (probe) for (let h = 0; h < probe.length; h++) probe[h](ctx, i, spec, dmg);
  const sIdx = slotFor(ctx, spec.slot, spec.spellId);
  if (sIdx >= 0) {
    const sl = ctx.spells.slots[sIdx];
    sl.damageDealt += dmg;
    // combat v3 (2026-12-12): no mana on hit (the casting-model-v2 rapid-hit refund is gone)
  }

  // ---- knockback (elite ×0.33, mini-boss ×0.15, boss 0; heavy mass ×0.55)
  const knock = spec.knock ?? 0;
  if (knock > 0 && !boss) {
    let kx = spec.knockX, kz = spec.knockZ;
    if (kx === undefined || kz === undefined) {
      kx = e.x[i] - ox; kz = e.z[i] - oz;
      const l = Math.hypot(kx, kz);
      if (l > 1e-4) { kx /= l; kz /= l; } else { kx = 0; kz = 1; }
    }
    const mass = Math.max(0.25, e.mass[i] || 1);
    let mul = 1 / mass;
    if (mass >= 2 || (mut & MutationFlag.heavy) !== 0) mul *= COMBAT.knockHeavy;
    if (e.elite[i] === 1) mul *= COMBAT.knockElite; else if (e.elite[i] === 2) mul *= COMBAT.knockMiniBoss;
    mul *= weatherMul(ctx, 'knock');
    const rift = ctx.pois?.rift;
    if (rift && (e.x[i] - rift.x) ** 2 + (e.z[i] - rift.z) ** 2 <= 12 ** 2) mul *= 2;
    e.kx[i] += kx * knock * mul; e.kz[i] += kz * knock * mul;
    // wind resonance (RESONANCE.wind.collision; combat v3 implements the rule that existed only as data): an enemy a
    // wind hit knocks back slams into the enemies just behind it — it and up to 2 of them take collision × the hit
    // (doubled while the resonance is boosted). Collision hits carry no knock, so they never chain.
    const rf = has(els, 'wind') && !spec.reaction ? resonanceFactor(ctx, 'wind') : 0;
    if (rf > 0 && dmg > 0) windCollision(ctx, i, kx, kz, dmg * RESONANCE.wind.collision * rf, spec);
  }

  // ---- lifesteal (rate-limited budget): relic lifesteal + dark damage vs cursed (3 %)
  let ls = mods ? mods.lifesteal : 0;
  if (e.curseT[i] > 0 && has(els, 'dark')) ls += STATUS.curse.heal + (spec.lifesteal ?? 0);
  if (ls > 0 && dmg > 0) {
    const sp = ctx.spells;
    const heal = Math.min(sp.lifestealBudget, dmg * ls);
    if (heal > 0.01) { sp.lifestealBudget -= heal; healPlayer(ctx, heal); }
  }

  const dead = e.hp[i] <= 0;
  if (dead) flags |= HitFlag.Kill;
  ctx.events.push({ t: 'hit', dx:spec.knockX ?? e.x[i]-ox, dz:spec.knockZ ?? e.z[i]-oz, enemy: e.id[i], x: e.x[i], y: e.y[i] + 1, z: e.z[i], amount: dmg, element: els[0], flags });

  // ---- reaction effect, barrier break
  const depth = spec.depth ?? 0;
  if (rk >= 0) fireReaction(ctx, rk, i, spec, dmg);
  if (broke && e.state[i] === EnemyState.Alive) barrierBreak(ctx, i, spec);
  if (eroded && e.state[i] === EnemyState.Alive) breakWard(ctx, i, spec);

  // ---- statuses (only if still alive and not lethal)
  if (e.state[i] === EnemyState.Alive && e.hp[i] > 0) {
    // world hits (environment) own nothing: their statuses are shared (reaction ownership, statusOwner.ts)
    const prev = setStatusSource(spec.world ? 0 : statusSourceIndex(ctx, spec.spellId));
    STATUS_OVR.isIce = has(els, 'ice');
    const noBurn = rk === R.evaporate;
    if (spec.status && !(noBurn && spec.status === 'burn')) applyHitStatus(ctx, i, spec.status, spec.statusPower, spec.statusDur, depth);
    // combat v3: remember the priming hit (REACTION_SCALE: a later reaction uses the stronger of primer and trigger)
    if ((spec.status || spec.status2) && !spec.reaction && !spec.dot && !spec.world && spec.spellId && dmg > 0) {
      const ph = (e as unknown as { primeHit?: Float32Array }).primeHit;
      // 다음 반응의 기준 타격에 이번 반응의 증폭분을 다시 넣지 않는다.
      if (ph) ph[i] = dmg / reactionMul;
    }
    if (spec.status2 && !(noBurn && spec.status2 === 'burn')) applyHitStatus(ctx, i, spec.status2, spec.status2Power, spec.status2Dur, depth);
    if (!spec.dot) {
      if (weatherAdd(ctx, 'windHitChill') > 0 && has(els, 'wind')) applyStatus(ctx, i, 'chill', weatherAdd(ctx, 'windHitChill'), STATUS.chill.duration, depth);
      if (weatherAdd(ctx, 'waterLift') > 0 && has(els, 'water')) applyStatus(ctx, i, 'airborne', 1, weatherAdd(ctx, 'waterLift'), depth);
    }
    STATUS_OVR.isIce = false;
    setStatusSource(prev);
  }

  // ---- shock conduct: 10 % of Lightning damage arcs to the nearest Shocked enemy within 4 m
  if (!spec.dot && !spec.conduct && dmg > 0 && has(els, 'lightning') && depth < 3) conduct(ctx, i, spec, dmg, depth);
  // ---- M5b flashRail Ionized Line: a Lightning or Light hit on an ionized enemy chains to +1 target (50 %)
  const ionT = (e as unknown as { ionT?: Float32Array }).ionT;
  if (ionT && ionT[i] > 0 && !spec.dot && !spec.ionChain && dmg > 0 && (has(els, 'lightning') || has(els, 'light')) && depth < 3) ionChain(ctx, i, spec, dmg, depth);

  // ---- rain (WEATHER.rain.lightningDouble): a lightning spell hit may strike twice (the second strike never doubles)
  if (!spec.dot && !spec.reaction && !spec.world && !spec.conduct && !spec.ionChain && !spec.doubled && spec.spellId && dmg > 0 &&
      has(els, 'lightning') && e.state[i] === EnemyState.Alive && e.hp[i] > 0) {
    const dbl = weatherAdd(ctx, 'lightningDouble');
    if (dbl > 0 && ctx.rng.combat.next() < dbl) hitEnemy(ctx, i, { ...spec, doubled: true });
  }

  // ---- kill
  if (e.state[i] === EnemyState.Alive && e.hp[i] <= 0) {
    KILL.depth = depth; KILL.dealt = dmg; KILL.spellId = spec.spellId;
    if (st?.killsBySpell) st.killsBySpell[key] = (st.killsBySpell[key] ?? 0) + 1;
    killEnemy(ctx, i, els[0]);
  }
  return dmg;
}

function applyHitStatus(ctx: SimCtx, i: number, s: ExtStatusId, power: number | undefined, dur: number | undefined, depth: number): void {
  const sd = (STATUS as unknown as Record<string, { power: number; duration: number }>)[s];
  applyStatus(ctx, i, s, power ?? sd?.power ?? 1, dur ?? sd?.duration ?? 1, depth);
}

function conduct(ctx: SimCtx, i: number, src: HitSpec, dmg: number, depth: number): void {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const n = queryCircle(ctx, x, z, STATUS.shock.conductRange, QC);
  let best = -1, bd = Infinity;
  for (let j = 0; j < n; j++) {
    const k = QC[j];
    if (k === i || e.shockT[k] <= 0) continue;
    const dx = e.x[k] - x, dz = e.z[k] - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = k; }
  }
  if (best < 0) return;
  const s = CONDUCT[Math.min(3, depth)];
  s.amount = dmg * STATUS.shock.conductFrac; s.elements = LIGHTNING; s.spellId = src.spellId; s.slot = src.slot;
  s.depth = depth; s.noCrit = true; s.conduct = true; s.chain = true; s.reaction = false; s.status = undefined; s.status2 = undefined;
  s.dot = false; s.groundOnly = false; s.knock = 0; s.purge = false; s.heavy = false; s.world = false; s.fromReaction = undefined;
  ctx.events.push({ t: 'chain', kind: 'conduct', points: [x, e.y[i] + 1, z, e.x[best], e.y[best] + 1, e.z[best]], elements: LIGHTNING, power: 0.4 });
  hitEnemy(ctx, best, s);
}

const ION: HitSpec[] = [0, 1, 2, 3].map(() => ({ amount: 0, elements: [], spellId: '', slot: -1 }));
function ionChain(ctx: SimCtx, i: number, src: HitSpec, dmg: number, depth: number): void {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const n = queryCircle(ctx, x, z, 5, QC);
  let best = -1, bd = Infinity;
  for (let j = 0; j < n; j++) {
    const k = QC[j];
    if (k === i || e.state[k] !== EnemyState.Alive) continue;
    const dx = e.x[k] - x, dz = e.z[k] - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = k; }
  }
  if (best < 0) return;
  const s = ION[Math.min(3, depth)];
  s.amount = dmg * 0.5; s.elements = src.elements; s.split = src.split; s.spellId = src.spellId; s.slot = src.slot;
  s.depth = depth + 1; s.noCrit = true; s.ionChain = true; s.chain = true; s.conduct = true; s.reaction = false; s.status = undefined; s.status2 = undefined;
  s.dot = false; s.groundOnly = false; s.knock = 0; s.purge = false; s.heavy = false; s.world = false; s.fromReaction = undefined; s.noRefund = true;
  ctx.events.push({ t: 'chain', kind: 'ionChain', points: [x, e.y[i] + 1, z, e.x[best], e.y[best] + 1, e.z[best]], elements: src.elements as ElementId[], power: 0.5 });
  hitEnemy(ctx, best, s);
}

/** Chain-jump helpers for spells: conductiveHull enemies give +1 jump. */
export function conductiveBonus(ctx: SimCtx, i: number): number {
  return (ctx.enemies.mutation[i] & CONDUCTIVE_CHAIN_FLAG) !== 0 ? 1 : 0;
}
/** 번개 원소 공명은 감쇠를 없애고, 각인만 완성했을 때는 감소폭을 절반으로 줄인다. */
export function chainFalloff(ctx: SimCtx, falloff: number): number {
  if (resonanceFactor(ctx, 'lightning') > 0 && RESONANCE.lightning.noFalloff) return 1;
  return ctx.mods?.rules.has('chainMastery') ? (1 + falloff) / 2 : falloff;
}

// ---------------------------------------------------------------------------------------------------------------
// Hooks: death spreads (burn / poison contagion / curse contagion / ice shatter / spell death rules).

export function installCombatHooks(ctx: SimCtx): void {
  ctx.hooks.onKill.push(onKillSpread);
}

// ---- wind resonance collision (combat v3)
const QW = new Int32Array(64);
const COLL: HitSpec = { amount: 0, elements: ['wind'], spellId: '', slot: -1 };
function windCollision(ctx: SimCtx, i: number, kx: number, kz: number, amount: number, src: HitSpec): void {
  const e = ctx.enemies;
  const n = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] + 1.4, QW);
  COLL.amount = amount; COLL.spellId = src.spellId; COLL.slot = src.slot; COLL.noCrit = true; COLL.depth = (src.depth ?? 0) + 1;
  COLL.knock = 0; COLL.reaction = false; COLL.dot = false; COLL.world = false; COLL.status = undefined;
  let c = 0;
  for (let j = 0; j < n && c < 2; j++) {
    const t = QW[j];
    if (t === i || e.state[t] !== EnemyState.Alive) continue;
    const dx = e.x[t] - e.x[i], dz = e.z[t] - e.z[i], l = Math.hypot(dx, dz);
    if (l > 1e-4 && (dx * kx + dz * kz) / l < 0.3) continue;      // only the ones it is pushed into
    hitEnemy(ctx, t, COLL);
    c++;
  }
  if (c > 0 && e.state[i] === EnemyState.Alive) hitEnemy(ctx, i, COLL);
}

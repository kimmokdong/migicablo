// [W3] Damage pipeline: final = base × mods × elementMatch × statusMods × envMods; split-element for fusions;
// floating vs groundOnly; crits; armor; shields (purge); boss DR; reactions trigger; hit events; stats; lifesteal.
//
// final = Σ_parts (amount / nParts) × (1 + mods.damage + mods.elemDamage[e_p]) × elementMul(def, e_p)
//         × statusMul (1 + curse) × envMul × groundOnlyMul × shieldFrontMul × (1 − armor) × takenMul × spellMul × crit
// Shield HP (EnemyStore.shield) absorbs the final damage first (purge / light hits count ×3 against it).
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import { ELEMENTS } from '../data/elements';
import type { StatusId } from '../data/defs';
import { MutationFlag } from '../data/defs';
import { ENEMY_TYPES, MUTATIONS } from '../data/enemies';
import { COMBAT, STATUS } from '../data/reactions';
import { SPELLS } from '../data/spells';
import { EnemyState, HitFlag } from './api';
import { EF } from './enemyStore';
import { killEnemy } from './deaths';
import { healPlayer } from './player';
import { applyStatus, onKillSpread, setStatusSource, statusSourceIndex } from './statuses';
import { tryReaction } from './reactions';
import { weatherMul, resonanceAmt } from './environment';
import { queryCircle } from './spatial';

export interface HitSpec {
  amount: number;                      // base damage before mods
  elements: readonly ElementId[];      // split evenly (fusion); first element is the "killing" element
  spellId: string;                     // '' for world/reaction damage without a spell owner
  slot: number;                        // spell slot index or -1
  groundOnly?: boolean;
  dot?: boolean;                       // damage-over-time tick (no crit, HitFlag.Dot)
  noCrit?: boolean;
  depth?: number;                      // reaction depth of the source (0 direct, 1 reaction, 2 reaction-of-reaction)
  status?: StatusId; statusPower?: number; statusDur?: number;  // optional status to apply on hit
  knock?: number; knockX?: number; knockZ?: number;              // knockback impulse (m/s) along (knockX,knockZ) or away from hit origin
  originX?: number; originZ?: number;
  purge?: boolean;                     // strips shields
  // ---- additive W3 fields
  heavy?: boolean;                     // counts as a heavy hit (shatter trigger) regardless of amount
  shatter?: boolean;                   // frozen targets shatter even without earth (frostLances Lv4)
  reaction?: boolean;                  // damage produced by a reaction (HitFlag.Reaction)
  lifesteal?: number;                  // extra lifesteal fraction vs cursed targets (umbralField drain)
  status2?: StatusId; status2Power?: number; status2Dur?: number; // second status (fusions apply both)
  fromReaction?: number;               // index in REACTIONS of the reaction that produced this hit (never re-triggers itself)
}

// ---------------------------------------------------------------------------------------------------------------
// Element multipliers

const DEFAULT_ELEMENTS: ElementId[] = ['fire'];

/** Weakness/resistance multiplier of enemy type `typeIdx` against `element` (1.25 weak, 0.75 resist, 1 neutral). */
export function elementMul(typeIdx: number, element: ElementId): number {
  const def = ENEMY_TYPES[typeIdx];
  if (!def) return 1;
  return def.elementMul[element] ?? 1;
}

/** Mutation-driven element multiplier (fireCore/frostCore/corrosiveHull resist, conductiveHull weakness). */
function mutationMul(mask: number, element: ElementId): number {
  if (mask === 0) return 1;
  let m = 1;
  for (let k = 0; k < MUTATIONS.length; k++) {
    const def = MUTATIONS[k];
    if ((mask & def.flag) === 0 || def.element !== element) continue;
    if (def.params.resist) m *= def.params.resist;
    if (def.params.weakness) m *= def.params.weakness;
  }
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Pure damage calculation (tests use this directly)

export interface HitCalcArgs {
  amount: number;
  /** element multiplier per damage part (length = number of elements; 1 entry for single-element hits) */
  partMul: ArrayLike<number>;
  /** mods.elemDamage bonus per part (optional) */
  partBonus?: ArrayLike<number>;
  damageMod?: number;                  // mods.damage
  statusMul?: number;                  // 1 + curse (default 1)
  envMul?: number;                     // default 1
  spellMul?: number;                   // relic tier boosts (default 1)
  groundOnly?: boolean; floating?: boolean; grounded?: boolean; // grounded = airborne or pulled
  frontal?: boolean;                   // origin inside a frontal shield arc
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
  const per = a.amount / n;
  const dmgMod = a.damageMod ?? 0;
  let sum = 0; let flags = 0;
  for (let p = 0; p < n; p++) {
    const m = a.partMul.length ? a.partMul[p] : 1;
    const bonus = a.partBonus ? a.partBonus[p] ?? 0 : 0;
    sum += per * Math.max(0, 1 + dmgMod + bonus) * m;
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

// ---------------------------------------------------------------------------------------------------------------
// hitEnemy — the ONLY damage path for enemies

const PART_MUL = new Float32Array(4);
const PART_BONUS = new Float32Array(4);
const ARGS: HitCalcArgs = { amount: 0, partMul: PART_MUL, partBonus: PART_BONUS };
const PART_VIEW: Float32Array[] = [PART_MUL.subarray(0, 1), PART_MUL.subarray(0, 2), PART_MUL.subarray(0, 3), PART_MUL.subarray(0, 4)];
const BONUS_VIEW: Float32Array[] = [PART_BONUS.subarray(0, 1), PART_BONUS.subarray(0, 2), PART_BONUS.subarray(0, 3), PART_BONUS.subarray(0, 4)];

function slotFor(ctx: SimCtx, slot: number, spellId: string): number {
  const slots = ctx.spells.slots;
  if (slot >= 0 && slot < slots.length && slots[slot].id === spellId) return slot;
  if (!spellId) return -1;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === spellId) return k;
  return -1;
}

/** Deal damage to enemy i. Returns damage actually dealt (after mods). Handles kill via deaths.killEnemy. */
export function hitEnemy(ctx: SimCtx, i: number, spec: HitSpec): number {
  const e = ctx.enemies;
  if (i < 0 || i >= e.count || e.state[i] !== EnemyState.Alive) return 0;
  const mods = ctx.mods;
  const els = spec.elements.length ? spec.elements : DEFAULT_ELEMENTS;
  const np = Math.min(4, els.length);
  const type = e.type[i];
  const def = ENEMY_TYPES[type];
  const mut = e.mutation[i];
  let lightHit = false;
  for (let p = 0; p < np; p++) {
    const el = els[p];
    PART_MUL[p] = (def ? def.elementMul[el] ?? 1 : 1) * mutationMul(mut, el);
    PART_BONUS[p] = mods ? mods.elemDamage[ELEMENTS[el].index] : 0;
    if (el === 'light') lightHit = true;
  }
  const flagsE = e.flags[i];
  const boss = (flagsE & EF.Boss) !== 0;
  const ox = spec.originX ?? ctx.player.x, oz = spec.originZ ?? ctx.player.z;
  const purge = !!spec.purge || (lightHit && resonanceAmt(ctx, 'light', 'pierceShield') > 0);
  let frontal = false;
  if ((flagsE & EF.Shielded) !== 0 && !purge) {
    const dx = ox - e.x[i], dz = oz - e.z[i];
    const l = Math.hypot(dx, dz);
    if (l > 1e-4) {
      const fy = e.yaw[i];
      frontal = (dx * Math.sin(fy) + dz * Math.cos(fy)) / l >= COMBAT.frontCos;
    }
  }
  const curse = e.curseT[i] > 0 ? Math.min(boss ? STATUS.curse.bossCap : STATUS.curse.cap, e.curseAmt[i]) : 0;
  let spellMul = 1;
  if (spec.spellId && mods && mods.rules.size > 0) {
    const sd = SPELLS[spec.spellId];
    if (sd) {
      if ((sd.tier === 1 || sd.tier === 2) && mods.rules.has('evolveBoost')) spellMul += COMBAT.tierBoost;
      if ((sd.tier === 3 || sd.tier === 4) && mods.rules.has('fusionBoost')) spellMul += COMBAT.tierBoost;
    }
  }
  const eligibleCrit = !spec.dot && !spec.noCrit;
  ARGS.amount = spec.amount;
  ARGS.partMul = PART_VIEW[np - 1]; ARGS.partBonus = BONUS_VIEW[np - 1];
  ARGS.damageMod = mods ? mods.damage : 0;
  ARGS.statusMul = 1 + curse; ARGS.envMul = 1; ARGS.spellMul = spellMul;
  ARGS.groundOnly = !!spec.groundOnly; ARGS.floating = (flagsE & EF.Floating) !== 0;
  ARGS.grounded = e.airT[i] > 0 || e.pullT[i] > 0;
  ARGS.frontal = frontal; ARGS.purge = purge;
  ARGS.armor = e.armor[i]; ARGS.takenMul = e.takenMul[i] || 1;
  ARGS.dot = !!spec.dot; ARGS.noCrit = !!spec.noCrit;
  ARGS.critChance = COMBAT.critChance + (mods ? mods.critChance : 0);
  ARGS.critMul = COMBAT.critMul + (mods ? mods.critMul : 0);
  ARGS.critRoll = eligibleCrit ? ctx.rng.combat.next() : 1;
  const res = computeHitDamage(ARGS);
  const dmg = res.damage;
  let flags = res.flags;
  if (spec.reaction) flags |= HitFlag.Reaction;

  // ---- shield HP absorbs first
  let hpDmg = dmg;
  if (e.shield[i] > 0) {
    const strip = purge ? COMBAT.shieldStrip : 1;
    const absorb = dmg * strip;
    flags |= HitFlag.Shield;
    if (absorb <= e.shield[i]) { e.shield[i] -= absorb; hpDmg = 0; }
    else { hpDmg = (absorb - e.shield[i]) / strip; e.shield[i] = 0; }
  }
  e.hp[i] -= hpDmg;
  e.hitFlash[i] = 1;
  e.lastEl[i] = ELEMENTS[els[0]].index;

  // ---- stats
  const st = ctx.stats;
  const key = spec.spellId || (spec.dot ? 'dot' : 'world');
  if (st) st.damageBySpell[key] = (st.damageBySpell[key] ?? 0) + dmg;
  const sIdx = slotFor(ctx, spec.slot, spec.spellId);
  if (sIdx >= 0) ctx.spells.slots[sIdx].damageDealt += dmg;

  // ---- knockback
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
    if (mass >= 2 || (mut & MutationFlag.heavy) !== 0) mul *= COMBAT.heavyKnock;
    if (e.elite[i] > 0) mul *= COMBAT.eliteKnock;
    mul *= weatherMul(ctx, 'knock');
    e.kx[i] += kx * knock * mul; e.kz[i] += kz * knock * mul;
  }

  // ---- lifesteal (rate-limited through a per-second budget)
  let ls = mods ? mods.lifesteal : 0;
  if (spec.lifesteal && curse > 0) ls += spec.lifesteal;
  if (ls > 0 && dmg > 0) {
    const sp = ctx.spells;
    const heal = Math.min(sp.lifestealBudget, dmg * ls);
    if (heal > 0.01) { sp.lifestealBudget -= heal; healPlayer(ctx, heal); }
  }

  // ---- event + kill
  const dead = e.hp[i] <= 0;
  if (dead) flags |= HitFlag.Kill;
  ctx.events.push({ t: 'hit', enemy: e.id[i], x: e.x[i], y: e.y[i] + 1, z: e.z[i], amount: dmg, element: els[0], flags });
  if (dead) {
    killEnemy(ctx, i, els[0]);
  }

  // ---- reactions (direct hits only, depth-limited) then statuses (if still alive)
  const depth = spec.depth ?? 0;
  if (!spec.dot && depth < COMBAT.maxDepth) tryReaction(ctx, i, spec, dmg);
  if (e.state[i] === EnemyState.Alive) {
    if (spec.status) {
      const prev = setStatusSource(statusSourceIndex(ctx, spec.spellId));
      const sd = STATUS[spec.status];
      applyStatus(ctx, i, spec.status, spec.statusPower ?? sd.power, spec.statusDur ?? sd.duration, depth);
      if (spec.status2) {
        const sd2 = STATUS[spec.status2];
        applyStatus(ctx, i, spec.status2, spec.status2Power ?? sd2.power, spec.status2Dur ?? sd2.duration, depth);
      }
      setStatusSource(prev);
    }
  }
  return dmg;
}

// ---------------------------------------------------------------------------------------------------------------
// Hooks: death spreads (burn / poison contagion / umbral dark bolt) and the dashNova relic rule.

const QK = new Int32Array(2048);
const DASH_ELEMENTS: ElementId[] = ['fire'];
const DASH_SPEC: HitSpec = { amount: 0, elements: DASH_ELEMENTS, spellId: '', slot: -1 };

export function installCombatHooks(ctx: SimCtx): void {
  ctx.hooks.onKill.push(onKillSpread);
  ctx.hooks.onDash.push(c => {
    if (!c.mods.rules.has('dashNova')) return;
    const p = c.player;
    const r = COMBAT.dashNovaRadius * (1 + c.mods.area);
    c.events.push({ t: 'burst', kind: 'dashNova', x: p.x, y: 0.3, z: p.z, radius: r, elements: DASH_ELEMENTS, power: 1 });
    const n = queryCircle(c, p.x, p.z, r, QK);
    DASH_SPEC.amount = COMBAT.dashNovaDamage; DASH_SPEC.status = 'burn'; DASH_SPEC.knock = 4;
    DASH_SPEC.originX = p.x; DASH_SPEC.originZ = p.z;
    for (let j = 0; j < n; j++) hitEnemy(c, QK[j], DASH_SPEC);
  });
}

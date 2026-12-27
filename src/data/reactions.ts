// [W3] Status, combat and reaction tuning tables (pure data) — aligned to docs/ELEMENTAL_INTERACTIONS.md §1–§2.
// Seconds, metres, damage points. Elite = EnemyStore.elite 1, mini-boss = elite 2, boss = flags & EF.Boss.
import type { StatusId } from './defs';
import type { ElementId } from './elements';

export const STATUS = {
  // Burn: dps = max(current, new), duration = max; each re-application +1 Heat (+15 % dps per Heat, max 3).
  burn: { duration: 3, power: 4, heatDps: 0.15, heatCap: 3, bossDot: 0.75 },
  // Combat v3 Stage C (2026-12-12): statuses a player FEELS — wet 10 → 25 % slow, 4 → 6 s; chill 8 → 12 % per stack;
  // shock stun 0.15 → 0.35 s; curse ×2 of the spell's value (boss cap 15 %); stagger 0.4 → 0.7 s.
  // Wet: −25 % move speed; +1 extra Chill stack on Ice hits.
  wet: { duration: 6, power: 1, slow: 0.25, extraChill: 1 },
  // Chill: power = stacks added. −12 % speed per stack; threshold → Freeze; stacks expire 3 s after the last application.
  chill: { duration: 3, power: 1, perStack: 0.12, threshold: 5, eliteThreshold: 8, eliteSlowCap: 0.4, bossStackCap: 3 },
  // Freeze: 1.5 s (elite 0.8, boss immune); 3 s freeze immunity afterwards; frozen floaters are Grounded.
  freeze: { duration: 1.5, power: 1, elite: 0.8, immunity: 3 },
  // Shock: micro-stun on application (per-enemy ICD), conduct: 10 % of Lightning damage arcs to the nearest Shocked ≤ 4 m.
  shock: { duration: 3, power: 1, stun: 0.35, eliteStun: 0.15, stunIcd: 1.5, conductFrac: 0.2, conductRange: 4 },
  // Poison: dps per stack × potency, new stack refreshes all, contagion floor(stacks/2) to the 2 nearest within 3 m.
  poison: { duration: 5, power: 1, perStackDps: 2, maxStacks: 10, contagionRange: 3, contagionTargets: 2, bossDot: 0.75 },
  // Airborne: lifted, cannot act, counts as floating; ICD 2 s; elite → Stagger instead; boss immune.
  airborne: { duration: 0.8, power: 1, icd: 2, min: 0.4, max: 1.2 },
  // Stagger: interrupt + stop 0.4 s; ICD 2 s; elite 0.2 s; boss none.
  stagger: { duration: 0.7, power: 1, icd: 2, elite: 0.35 },
  // Curse: + (spell value × mul) damage taken (a 15 % curse → +30 %; boss at most +15 %); Dark damage to cursed enemies
  // heals 3 % (cap 2 HP/s).
  curse: { duration: 5, power: 0.15, mul: 2, boss: 0.15, heal: 0.03 },
  // Purge: strips buffs and shield regeneration; Light ×2 vs shield HP.
  purge: { duration: 3, power: 1 },
  // Pull: m/s toward the field centre (elite ×0.33, mini-boss ×0.15, boss 0); Grounded while pulled + 1 s.
  pull: { duration: 0.12, power: 3, elite: 0.33, miniBoss: 0.15, groundedAfter: 1 },
  // Crush: +20 % damage taken (boss +10 %).
  crush: { duration: 3, power: 0.2, boss: 0.1 },
  freezeImmunity: 3,
} as const;

/** Status ids accepted by applyStatus beyond defs.StatusId (W3 extension). */
export type ExtStatusId = StatusId | 'grounded' | 'crush' | 'stun' | 'slow';

export const COMBAT = {
  critChance: 0.05, critMul: 1.5,
  groundOnlyMul: 0.5,          // floating (or airborne) enemy vs groundOnly hit, unless Grounded
  frontShieldMul: 0.25,        // bulwark frontal shield
  frontCos: 0.5,               // cos 60°
  lightVsShield: 2,            // Light / purge hits deal ×2 to shield HP
  vulnCap: 0.5, vulnCapMiniBoss: 0.4, vulnCapBoss: 0.3,           // vulnerability bucket caps
  slowCap: 0.7, slowCapElite: 0.5, slowCapBoss: 0.3,              // slow bucket caps (fraction removed)
  knockElite: 0.33, knockMiniBoss: 0.15, knockHeavy: 0.55,        // knockback multipliers (boss 0)
  tenacityWindow: 8, tenacityK: 0.5, tenacityImmuneAt: 4, tenacityImmune: 5,
  dotInterval: 0.5,
  maxDepth: 2,
  heavyHit: 25,
  lifestealCapPerSecond: 2,
  echoCastChance: 0.15, tierBoost: 0.2,
  reactionsPerStep: 64, reactionEventsPerKindPerSecond: 40, minorReactionEventsPerSecond: 4,
} as const;

/** One reaction rule. `status` = what must be present on the target BEFORE the hit; `element` = incoming element
 *  ('heavy' = any heavy hit). `hitMul` multiplies the triggering hit (modifier reactions). */
export interface ReactionRule {
  id: string;
  status: 'freeze' | 'poison' | 'poison3' | 'wet' | 'burn' | 'curse' | 'airborne' | 'shock' | 'chill2OrFreeze' | 'groundedPull';
  element: ElementId | 'heavy';
  icd: number;
  radius: number;
  maxTargets: number;
  hitMul: number;
  /** 빠르게 반복되거나 별도 보상이 있는 반응의 대상당 마나 환급 상한. */
  manaPerEnemy?: number;
  event: boolean;              // emits a `reaction` event (all rules since 2026-12-12)
  /** combat v3: a burst reaction also detonates every enemy in its radius carrying the same status (each consumed). */
  crowd?: boolean;
}

// Priority order (docs §2.2). Index in this array = ICD column index.
export const REACTIONS: readonly ReactionRule[] = [
  // 재발동 대기 시간은 적마다 적용한다. 군중 반응은 같은 선행 상태를 가진 주변 적에게도 적용된다.
  { id: 'shatter', status: 'freeze', element: 'heavy', icd: 0.5, radius: 5, maxTargets: 10, hitMul: 1, event: true, crowd: true },
  { id: 'toxicDetonation', status: 'poison3', element: 'fire', icd: 1, radius: 5.5, maxTargets: 14, hitMul: 1, manaPerEnemy: 1, event: true, crowd: true },
  { id: 'conductiveSurge', status: 'wet', element: 'lightning', icd: 0.5, radius: 9, maxTargets: 18, hitMul: 1, event: true, crowd: true },
  { id: 'flashFreeze', status: 'wet', element: 'ice', icd: 0.5, radius: 4, maxTargets: 12, hitMul: 1, event: true, crowd: true },
  { id: 'steamBurst', status: 'burn', element: 'water', icd: 0.5, radius: 4.5, maxTargets: 14, hitMul: 1, manaPerEnemy: 1, event: true, crowd: true },
  { id: 'purgingFlare', status: 'curse', element: 'light', icd: 1, radius: 3.5, maxTargets: 5, hitMul: 1, manaPerEnemy: 1, event: true, crowd: true },
  { id: 'gravitySlam', status: 'airborne', element: 'gravity', icd: 0.5, radius: 7, maxTargets: 16, hitMul: 1, event: true, crowd: true },
  { id: 'overload', status: 'shock', element: 'fire', icd: 0.8, radius: 4.5, maxTargets: 12, hitMul: 1, manaPerEnemy: 1, event: true, crowd: true },
  { id: 'crystalConduct', status: 'freeze', element: 'lightning', icd: 0.5, radius: 0, maxTargets: 1, hitMul: 4.5, event: true },
  { id: 'thermalCrack', status: 'chill2OrFreeze', element: 'fire', icd: 1.4, radius: 0, maxTargets: 1, hitMul: 2.5, manaPerEnemy: 1, event: true },
  { id: 'crushingSpire', status: 'groundedPull', element: 'earth', icd: 0.5, radius: 0, maxTargets: 1, hitMul: 5, event: true },
  // combat v3 new (light / earth / dark were under-connected):
  { id: 'mudRoot', status: 'wet', element: 'earth', icd: 0.5, radius: 5, maxTargets: 15, hitMul: 1, event: true, crowd: true },
  { id: 'refraction', status: 'chill2OrFreeze', element: 'light', icd: 0.5, radius: 6, maxTargets: 7, hitMul: 1, manaPerEnemy: 2, event: true, crowd: true },
  { id: 'curseDischarge', status: 'curse', element: 'lightning', icd: 0.7, radius: 4.5, maxTargets: 7, hitMul: 1, manaPerEnemy: 1, event: true, crowd: true },
  { id: 'wildfire', status: 'burn', element: 'wind', icd: 0.5, radius: 7, maxTargets: 10, hitMul: 1, event: true },
  { id: 'windChill', status: 'wet', element: 'wind', icd: 0.5, radius: 0, maxTargets: 1, hitMul: 2.4, event: true },
  { id: 'corrosiveSpread', status: 'poison', element: 'water', icd: 0.5, radius: 6, maxTargets: 10, hitMul: 1, event: true },
  { id: 'blight', status: 'curse', element: 'poison', icd: 0.5, radius: 0, maxTargets: 1, hitMul: 1.6, manaPerEnemy: 1, event: true },
  { id: 'magnetize', status: 'shock', element: 'gravity', icd: 0.5, radius: 4, maxTargets: 6, hitMul: 1, event: true },
  // 증발은 습윤을 소모하며 발동 타격을 강화한다.
  // `minor` and capped at COMBAT.minorReactionEventsPerSecond (a rapid fire spell on a wet pack makes ~14/s); per-target
  // ICD 0.5 s like every reaction (was 0); mana refund under the shared per-second cap; never a ward kind
  { id: 'evaporate', status: 'wet', element: 'fire', icd: 0.5, radius: 0, maxTargets: 1, hitMul: 3, event: true },
];
export const REACTION_COUNT = REACTIONS.length;
// 표시용 좌표의 최대 개수. 최초 피격 1명, 상태가 전이된 군중, 추가 범위 타격을 모두 포함한다.
export const REACTION_CROWD_CAP = 24;
export const REACTION_VISUAL_TARGETS = 1 + REACTION_CROWD_CAP + Math.max(...REACTIONS.map(r => r.maxTargets));
export function reactionIndex(id: string): number { return REACTIONS.findIndex(r => r.id === id); }

/** Numbers of individual reactions (docs §2.1). */
// combat v3 second pass (2026-12-12): trimmed the strongest pair reactions (conductiveSurge frac 2.0→1.4 base 20→15,
// purgingFlare base 80→45 maxHp 0.12→0.05, flashFreeze hitFrac 1.5→1.1 base 15→12, refraction frac 1.2→0.9 base 15→12,
// thermalCrack ×2.5→×2.0, overload base 60→40); lifted fire's weak ones (wildfire burnFrac 0.75→1.25, toxicDetonation perStack 12→16).
export const REACTION_PARAMS = {
  // combat v3 Stage B: burst reactions about ×2 and scaling with the triggering hit (`hitFrac` × the hit's damage)
  shatter: { base: 45, bonus: 5, shards: 10, shardFrac: 1.6 },
  toxicDetonation: { minStacks: 3, perStack: 22, splash: 0.2, hitFrac: 1.05, keep: 0.7, residue: 2, bossMul: 0.5 },
  conductiveSurge: { frac: 4, base: 50 },
  flashFreeze: { base: 40, freeze: 1.5, eliteChill: 4, hitFrac: 3.5 },
  steamBurst: { base: 60, burnFrac: 5, hitFrac: 2.4, cap: 420, capPerMin: 16, cloudRadius: 3, cloudLife: 2, bossMul: 0.45 },
  purgingFlare: { base: 32, maxHp: 0.035, maxHpElite: 0.03, maxHpBoss: 0.005, capHit: 3.5, healPer: 1, healCap: 3, hitFrac: 0.55 },
  gravitySlam: { base: 110, maxHp: 0.15, splash: 0.85, grounded: 2, hitFrac: 2.8 },
  overload: { base: 48, frac: 2, perShock: 0.08, bonusCap: 0.48 },
  mudRoot: { base: 50, root: 1.6, frac: 3, slow: 0.4 },
  refraction: { base: 35, frac: 2, dazzle: 1.5, perChilled: 0.1, bonusCap: 0.5, extraTargets: 1 },
  curseDischarge: { base: 38, frac: 1.55, spread: 5, bossMul: 0.8 },
  crystalConduct: { jumps: 2 },
  thermalCrack: { wet: 2 },
  crushingSpire: { stagger: 0.5, bossBonus: 0.25 },
  wildfire: { cone: 0.5, burnFrac: 4, galeBonusRange: 0 },
  windChill: { chill: 3 },
  corrosiveSpread: { frac: 1 },
  blight: { duration: 3, tickMul: 2.5 },
  magnetize: { pullMul: 2, arc: 100, duration: 3 },
  barrierBreak: { stun: 0.6, eliteStun: 0.3, flash: 60 },
  // combat v3 Stage B: elites wear an elemental ward (damage × `mul`) that comes off at once by its matching reaction,
  // or slowly: after `erode` × max HP of (already reduced) damage. Break → stun `stun` s + flash.
  ward: { mul: 0.5, erode: 0.4, stun: 0.8, flash: 30 },
  wideReactions: 1.15,
} as const;

/** Combat v3 reaction power — ONE formula for every burst / crowd reaction (UI may show it):
 *    damage = (base × L + frac × H) × (1 + reaction potency)
 *    L = 1 + perLevel × (player level − 1)          — the flat part grows with the player, not with one spell's level
 *    H = max(triggering hit, primerFrac × priming hit) — the stronger of the two spells involved (the priming hit is the
 *        last player-spell hit that put a status on this enemy; it is used once, by the reaction that consumes it)
 *  `base` / `frac` are each reaction's own REACTION_PARAMS (frac = hitFrac / frac / bonus; toxicDetonation's per-stack
 *  value is also × L). Modifier reactions (hitMul) multiply the triggering hit only. */
export const REACTION_SCALE = { perLevel: 0.12, primerFrac: 1 } as const;

/** Combat v3: which elements put each reaction status on an enemy (for elite wards: a ward is only ever a reaction
 *  whose trigger element and one of its primer elements are both in the run's element pool). */
export const REACTION_PRIMERS: Readonly<Record<ReactionRule['status'], readonly ElementId[]>> = {
  freeze: ['ice'], poison: ['poison'], poison3: ['poison'], wet: ['water'], burn: ['fire'], curse: ['dark'],
  airborne: ['wind', 'gravity'], shock: ['lightning'], chill2OrFreeze: ['ice'], groundedPull: ['gravity'],
};

/** Spell-specific reaction exclusions (docs §2.2): a spell's own mechanic replaces a generic reaction. */
export const REACTION_EXCLUSIONS: Readonly<Record<string, readonly string[]>> = {
  // Combat v3 ownership rule (statusOwner.ts): a spell never detonates a status only it applied, so exclusions that
  // only stopped a spell from reacting with ITSELF are gone (infernoTornado → wildfire, steamGeyser → steamBurst).
  // The five left stop a DOUBLE MECHANIC that would still happen with another spell's (or the rain's) status:
  // stormDeluge's bolts already arc across every Wet enemy — a generic Conductive Surge on top would arc twice.
  stormDeluge: ['conductiveSurge'],
  // thermalShock's Heat phase already FRACTURES chilled / marked enemies — Thermal Crack on top would double it.
  thermalShock: ['thermalCrack'],
  // emSingularity's tethers already reel (pull + Grounded) Shocked targets and arc on snap — Magnetize would fire on
  // every 0.25 s tether tick of its gravity share on any Shocked enemy and double the mechanic.
  emSingularity: ['magnetize'],
  // eclipse's totality Eclipse Flare IS its own Purging Flare (consumes Curse) — the corona's Light ticks every 0.5 s
  // would otherwise also fire the generic one on any Cursed enemy.
  eclipse: ['purgingFlare'],
  // blazingBile's ignitions already detonate poison stacks (4 × stacks, consuming half) — Toxic Detonation on top
  // would detonate the same stacks twice. Another fire spell hitting a Volatile enemy still triggers it.
  blazingBile: ['toxicDetonation'],
};

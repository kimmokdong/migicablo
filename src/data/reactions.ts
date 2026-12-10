// [W3] Status, combat and reaction tuning tables (pure data). Seconds, metres, damage points.
// STATUS.<id>.power meaning: burn = DPS, poison = DPS per stack, chill = chill amount added (1 → freeze),
// curse = extra damage taken fraction, airborne/stagger/freeze/wet/shock = unused (1), pull = m/s.
import type { ReactionId, StatusId } from './defs';
import type { ElementId } from './elements';

export const STATUS = {
  burn: { duration: 3, power: 3, cap: 24, stackGain: 0.35, spreadRadius: 3.5, spreadTargets: 3 },
  wet: { duration: 3, power: 1 },
  chill: { duration: 3, power: 0.28, maxSlow: 0.5, freezeAt: 1, fastFreezeAt: 0.7, decay: 0.25 },
  freeze: { duration: 1.5, power: 1, eliteMul: 0.6 },
  shock: { duration: 1.25, power: 1, stun: 0.12, chance: 0.18, radius: 3.5, conductDmg: 4 },
  poison: { duration: 4, power: 1, maxStacks: 10, radius: 3, perStackDps: 1 },
  curse: { duration: 2, power: 0.2, cap: 0.5, bossCap: 0.3 },
  stagger: { duration: 0.4, power: 1 },
  airborne: { duration: 1, power: 1, min: 0.8, max: 1.2 },
  pull: { duration: 0.12, power: 5 },
  purge: { duration: 0, power: 1 },
} as const;

export const COMBAT = {
  critChance: 0.05, critMul: 1.5,
  groundOnlyMul: 0.5,          // floating enemy vs groundOnly hit (unless airborne/pulled)
  frontShieldMul: 0.25,        // bulwark frontal shield
  frontCos: 0.5,               // cos(60°): origin within ±60° of the enemy's facing
  shieldStrip: 3,              // purge/light hits deal ×3 to shield HP
  bossDRGain: 0.25, bossDRCap: 4, bossDRDecay: 0.35,  // boss status-duration diminishing returns (per application / per s)
  dotInterval: 0.5,            // DoT tick period (s)
  maxDepth: 2,                 // reaction depth limit
  heavyHit: 25,                // base amount ≥ this counts as a heavy hit (shatter)
  lifestealCapPerSecond: 2,    // max HP/s healed through lifesteal (all sources)
  darkLifesteal: 0.04,         // umbralField drain fraction of damage dealt to cursed enemies
  heavyKnock: 0.55, bossKnock: 0.0, eliteKnock: 0.5,  // knockback multipliers
  dashNovaRadius: 3, dashNovaDamage: 12,              // relic rule dashNova
  echoCastChance: 0.15, tierBoost: 0.2,               // relic rules echoCast / evolveBoost / fusionBoost
} as const;

/** Reaction rule: when a hit whose elements include `element` lands on an enemy that has `status`, the reaction fires.
 *  Damage = potency × trigger base amount × (1 + mods.reactionPotency) (floored at `minDmg`). */
export interface ReactionRule {
  id: ReactionId;
  status: StatusId;            // required status on the target ('freeze' = frozen, 'airborne' = lifted …)
  element: ElementId;          // triggering hit element
  elements: ElementId[];       // elements of the reaction damage
  icd: number;                 // per-target internal cooldown (s)
  radius: number;              // AoE / search radius (0 = single target)
  maxTargets: number;          // neighbour cap (primary excluded)
  potency: number;
  minDmg: number;
}

// Order = priority (first matching rule whose ICD is ready fires; one reaction per hit).
export const REACTIONS: readonly ReactionRule[] = [
  { id: 'thermalShock', status: 'freeze', element: 'fire', elements: ['fire', 'ice'], icd: 1.4, radius: 3.5, maxTargets: 10, potency: 3, minDmg: 20 },
  { id: 'shatter', status: 'freeze', element: 'earth', elements: ['ice'], icd: 0.8, radius: 5, maxTargets: 4, potency: 2, minDmg: 12 },
  { id: 'electrocute', status: 'wet', element: 'lightning', elements: ['lightning'], icd: 0.8, radius: 6, maxTargets: 12, potency: 0.6, minDmg: 6 },
  { id: 'flashFreeze', status: 'wet', element: 'ice', elements: ['ice'], icd: 1.2, radius: 0, maxTargets: 0, potency: 0, minDmg: 0 },
  { id: 'steamBurst', status: 'burn', element: 'water', elements: ['water', 'fire'], icd: 1, radius: 3.5, maxTargets: 12, potency: 0.9, minDmg: 8 },
  { id: 'toxicBlast', status: 'poison', element: 'fire', elements: ['poison', 'fire'], icd: 1.2, radius: 3.5, maxTargets: 12, potency: 1, minDmg: 6 },
  { id: 'purgeBurst', status: 'curse', element: 'light', elements: ['light'], icd: 1, radius: 3.5, maxTargets: 12, potency: 0.8, minDmg: 8 },
  { id: 'slam', status: 'airborne', element: 'gravity', elements: ['gravity', 'earth'], icd: 1.1, radius: 3, maxTargets: 10, potency: 1.25, minDmg: 10 },
  { id: 'wildfire', status: 'burn', element: 'wind', elements: ['fire'], icd: 1.5, radius: 6, maxTargets: 3, potency: 0.3, minDmg: 4 },
];

/** Extra numbers for specific reactions. */
export const REACTION_PARAMS = {
  toxicBlast: { perStack: 4 },               // detonation damage per poison stack (added to potency × amount)
  shatter: { shards: 4, shardMul: 0.5 },     // ice shards to the 4 nearest neighbours at 50% of the shatter damage
  slam: { stagger: 0.6 },
  wildfire: { burnDps: 4, burnDur: 3, cone: 0.5 }, // cos of the downwind cone half-angle (60°)
  electrocute: { primaryBonus: 0.5 },        // extra damage on the primary at ×0.5 of the trigger amount
  wideReactions: 1.15,                       // relic radius multiplier
} as const;

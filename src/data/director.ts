// [W2] Spawn, objective, reward and Calamity tuning for the headless simulation.
import type { EnemyFamily } from './defs';

// Minute-indexed. Spawn credits refill as kills open room under the alive target.
export const DIRECTOR = {
  alive: [8, 40, 56, 76, 98, 120, 143, 169, 197, 224, 250, 275, 301, 327, 354, 380, 401, 420, 432, 439, 450],
  creditsPerSecond: [4.8, 6.6, 8.7, 10.8, 13.2, 15.6, 18.0, 20.7, 23.4, 26.1, 28.8, 31.5, 34.2, 36.9, 39.6, 42.3, 45.0, 47.7, 50.4, 53.1, 55.8],
  minute: 60, creditCap: 40, startCredits: 8, spawnBatch: 12, cap: 450,
  rMin: 22, rMax: 30, forwardChance: 0.6, forwardHalfArc: 70 * Math.PI / 180, minMotion: 0.15, attempts: 10,
  recycleDistance: 60, waveFirst: 30, waveInterval: 30, waveStartSize: 6, waveSizePerMinute: 0.65,
  waveMaxSize: 19, waveHalfArc: Math.PI / 6,
  eliteFirst: 300, eliteInterval: 52, eliteIntervalMin: 45, eliteIntervalMax: 60, eliteHp: 4, eliteScale: 1.25, eliteDamage: 1.14,
  eliteSecondMutationAt: 1, wardenAt: [540, 900], wardenSealSkipWindow: 240,
  dominantWeight: 0.42, minorWeight: 0.16, mutationChance: 0.05, mutationChancePerInstability: 0.035,
  fallbackDominant: ['crystal', 'wisp'] as EnemyFamily[], fallbackMinor: ['rift'] as EnemyFamily[],
  instabilityStats: 0.1, instabilityBudget: 0.08,
  hpPerMinute: 0.16, hpPerMinuteSquared: 0.0035, damagePerMinute: 0.045, speedPerMinute: 0.012,
  collapseWarningAt: 1080, collapseAt: 1200, collapseWaveInterval: 10,
  collapseWaveStartSize: 8, collapseWaveGrowth: 3, collapseWaveMax: 50, collapseSlots: 16,
  collapseBudget: 1.5, collapseBudgetGrowth: 0.025,
  collapsePressure: 1.6,   // ×hp and ×damage per minute of Collapse for newly spawned enemies (exponential)
  bossBudget: 0.35, bossSummonFallback: 'crystal' as EnemyFamily,
  difficulties: [{ hp: 1, damage: 1, budget: 1 }, { hp: 1.3, damage: 1.25, budget: 1.15 }, { hp: 1.7, damage: 1.5, budget: 1.3 }],
};
/** Hostile fx timing shared by AI / hostile.ts. */
export const HOSTILE = {
  strikeFlash: 0.12,      // telegraph lifetime after the strike instant (phase 1)
  zoneTick: 0.5,          // hostile zone damage tick (s); damage per tick = dps × zoneTick
  zoneFade: 0.5,          // zone fade-out at the end of life
  fragmentLife: 0.45, linkLife: 0.6, linkMax: 6,
  playerChillSlow: 0.15, playerChillTime: 1.5,
};
export const LOOT = {
  healChance: 0.025, healFraction: 0.2, catalystChance: 0.15, catalystGrowth: 0.15, catalystGuarantee: 240,
  eliteShards: 1, wardenShards: 3, ultNormal: 0.004, ultElite: 0.05, ultWarden: 0.15,
};
export const OBJECTIVES = {
  interactRadius: 2.5, touchRadius: 1.5, coreRadius: 4, sealRadius: 9, sealStartRadius: 4, sealSeconds: 25,
  sealTrickleEvery: 2.5, sealElites: 2, sealMinRange: 10, sealMaxRange: 15, healFraction: 0.35,
  guardedChestGuards: 3, guardRange: 7, guardAmbushRange: 18, tabletXp: 12, resCrystalXp: 22, xpBurstGems: 4, resonanceSeconds: 20,
  requiredSeals: 3, sealProgressEvery: 1, sealWardenRange: 6,
};
export const CALAMITY = {
  wardHp: 0.15, wardSlots: 2, hpScaleTime: 1200, phaseTwoAt: 0.66, phaseThreeAt: 0.33,
  intro: 2.4, interval: [5.8, 4.8, 3.6], sweepWarn: 1.25, sweepLife: 2.5, sweepLength: 28,
  sweepRadius: 0.8, sweepAngle: 1.9, sweepDamage: 23,
  ringWarn: 1.1, ringLife: 1.75, ringLength: 31, ringWidth: 1.5, ringGapHalf: 0.23, ringDamage: 26,
  fragmentsWarn: 1.2, fragmentsRadius: 2.5, fragmentsBase: 8, fragmentsGrowth: 4,
  fragmentsLead: 5, fragmentsSpread: 12, fragmentsDamage: 24,
  summonWarn: 1.05, summonRadius: 7, summonBase: 5, summonGrowth: 3,
  phaseDamageGrowth: 0.08, instabilityDamage: 0.1,
  enrageAfter: 240, enrageSpeed: 0.5, enrageDamage: 0.6,   // anti-stalemate: per minute past 4:00 of fight
  leash: 6, moveSpeed: 0.9, sweepBeamHalfWidth: 0.8, ringGapsPhase: [2, 3, 3], hitEvery: 0.5,
  /** Pattern ids (also accepted from world.calamity.patterns, which are tried first in the cycle). */
  patterns: ['sweep', 'ring', 'fragments', 'summon'],
};

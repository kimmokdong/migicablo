// [W2] Spawn, objective, reward and Calamity tuning for the headless simulation.
import type { EnemyFamily } from './defs';

// Minute-indexed. Spawn credits refill as kills open room under the alive target.
// MANUAL CASTING density (2026-12-11): 20–40 alive normally, arriving in PACKS (one family, one direction, every
// packEvery s) with breathing room between them; the 30 s waves are larger packs; hordes (60–80 alive) only come from
// seal defence and the Collapse. No more per-step trickle.
export const DIRECTOR = {
  // combat v3: a little fewer (×0.85) now that trash takes 2–3 hits
  alive: [10, 17, 20, 23, 26, 27, 29, 30, 31, 31, 32, 33, 34, 34, 34, 34, 34, 34, 34, 34, 34],
  creditsPerSecond: [3.0, 3.6, 4.0, 4.4, 4.8, 5.2, 5.6, 6.0, 6.4, 6.8, 7.2, 7.6, 8.0, 8.4, 8.8, 9.2, 9.6, 10, 10.4, 10.8, 11.2],
  minute: 60, creditCap: 24, startCredits: 8, spawnBatch: 12, cap: 90,
  packEvery: [6, 8] as [number, number], packEveryHungry: 2, packSize: 3, packSizePerMinute: 0.25, packMaxSize: 9, packHalfArc: 0.18,
  waveOverflow: 8,         // a 30 s wave may push alive this far above the target
  // XP per enemy = def.xp × min(xpMax, xpBase + xpQuad·minute²): the alive count is flat (20–40), so the kill rate is
  // too; XP per kill grows instead, keeping ~38 level-ups in a 20-minute run (xpNext curve unchanged).
  xpBase: 1.5, xpQuad: 0.095, xpMax: 11,
  rMin: 22, rMax: 30, forwardChance: 0.6, forwardHalfArc: 70 * Math.PI / 180, minMotion: 0.15, attempts: 10,
  recycleDistance: 60, waveFirst: 30, waveInterval: 30, waveStartSize: 6, waveSizePerMinute: 0.35,
  surges: [{ at: 360, size: 12 }, { at: 660, size: 16 }], surgeWarning: 30,
  waveMaxSize: 12, waveHalfArc: Math.PI / 6,
  // combat v3: the first elite at 2:00 (was 5:00); every elite wears an elemental ward (REACTION_PARAMS.ward)
  eliteFirst: 120, eliteInterval: 52, eliteIntervalMin: 45, eliteIntervalMax: 60, eliteHp: 2.6, eliteScale: 1.25, eliteDamage: 1.14,
  eliteSecondMutationAt: 1, wardenAt: [540, 900], wardenSealSkipWindow: 240,
  wardenHpPerSeal: 0.15, // 감시자는 불안정의 공통 10%에 봉인당 15%를 더한 뒤 아래 배율을 곱한다.
  // 완료한 봉인 수 기준. 첫 봉인은 기존 체력을 유지하고 4개부터 추가 배율을 고정한다.
  sealHp: { elite: [1, 1.125, 1.25, 1.375, 1.5], warden: [1, 1.25, 1.5, 1.75, 2] } as const,
  dominantWeight: 0.42, minorWeight: 0.16, mutationChance: 0.05, mutationChancePerInstability: 0.035,
  fallbackDominant: ['crystal', 'wisp'] as EnemyFamily[], fallbackMinor: ['rift'] as EnemyFamily[],
  instabilityStats: 0.1, instabilityBudget: 0.08,
  hpPerMinute: 0.04, hpPerMinuteSquared: 0.0005,   // manual: trash stays 2–3 rapid hits (+ player damage growth)
  damagePerMinute: 0.045, speedPerMinute: 0.012,
  collapseWarningAt: 1080, collapseAt: 1200, collapseWaveInterval: 10,
  collapseWaveStartSize: 8, collapseWaveGrowth: 3, collapseWaveMax: 50, collapseSlots: 16,
  collapseBudget: 1.5, collapseBudgetGrowth: 0.025,
  collapsePressure: 1.6,   // ×hp and ×damage per minute of Collapse for newly spawned enemies (exponential)
  bossBudget: 0.35, bossSummonFallback: 'crystal' as EnemyFamily,
  // unlock: × enemy unlockTime (difficulty 0 "순례": later guardians / rifts / constructs). damage: × all enemy damage.
  // bossHp: × Calamity max hp. bossInterval: × time between Calamity patterns. bossEnrage: × CALAMITY.enrageAfter (fourth pass: 순례 2 → 240 s). regen: player hp/s. opening: soft start — until `until` s at most `alive` enemies, the first pack at `firstPack` s,
  // and enemies spawned in it deal ×`damage` (lets a first-time player read the controls and learn to aim).
  // 첫 봉인을 준비할 시간을 준 뒤 새로 나오는 적의 체력과 필드 유지 목표를 차례로 올린다.
  hpRamp: { startMinute: 3, endMinute: 8 },
  densityRamp: { startMinute: 5, endMinute: 10 },
  difficulties: [
    { startHp: 1, hp: 1, lateDensity: 1, requiredSeals: 3, damage: 0.65, budget: 1, unlock: 1.6, regen: 0.2, bossHp: 0.75, bossInterval: 1.3, bossEnrage: 2, opening: { until: 45, alive: 6, firstPack: 4, damage: 0.4 } },
    { startHp: 1.5, hp: 1.7, lateDensity: 1.1, requiredSeals: 3, damage: 1.1, budget: 1.15, unlock: 1, regen: 0, bossHp: 1, bossInterval: 0.92, bossEnrage: 1, opening: null },
    { startHp: 2, hp: 2.55, lateDensity: 1.2, requiredSeals: 4, damage: 1.5, budget: 1.3, unlock: 1, regen: 0, bossHp: 1.1, bossInterval: 0.85, bossEnrage: 1, opening: null },
  ] as Array<{ startHp: number; hp: number; lateDensity: number; requiredSeals: number; damage: number; budget: number; unlock: number; regen: number; bossHp: number; bossInterval: number; bossEnrage?: number; opening: { until: number; alive: number; firstPack: number; damage: number } | null }>,
};
export function sealHpMultiplier(kind: 'elite' | 'warden', completed: number): number {
  const steps = DIRECTOR.sealHp[kind];
  return steps[Math.min(completed, steps.length - 1)];
}

/** Hostile fx timing shared by AI / hostile.ts. */
export const HOSTILE = {
  strikeFlash: 0.12,      // telegraph lifetime after the strike instant (phase 1)
  zoneTick: 0.5,          // hostile zone damage tick (s); damage per tick = dps × zoneTick
  zoneFade: 0.5,          // zone fade-out at the end of life
  fragmentLife: 0.45, linkLife: 0.6, linkMax: 6,
  playerChillSlow: 0.15, playerChillTime: 1.5,
};
export const LOOT = {
  healChance: 0.025, healFraction: 0.2,
  eliteShards: 1, wardenShards: 2,
};
export const OBJECTIVES = {
  interactRadius: 2.5, coreRadius: 4, sealRadius: 9, sealStartRadius: 4, sealSeconds: 25,
  sealTrickleEvery: 2.5, sealTrickleCount: 3, sealElites: 2, sealMinRange: 10, sealMaxRange: 15, healFraction: 0.35,
  guardRange: 7, guardAmbushRange: 18, guardLeash: 24, xpBurstGems: 4, resonanceSeconds: 20,
  // 사용 시점의 한 레벨 비용 기준. 초반에는 기존 고정 보상을 보장한다.
  xpRewards: { tablet: { min: 12, fraction: 0.4 }, resCrystal: { min: 22, fraction: 0.3 } },
  wardRevealAt: 3, sealProgressEvery: 1, sealWardenRange: 6, crucibleEmptyNoticeEvery: 3,
};
// 봉인 해제 시점과 무관하게 난이도별 성장 속도를 유지한다.
const XP_BY_DIFFICULTY = [1, 1.30, 1.55] as const;
export function difficultyXpMultiplier(difficulty: 0 | 1 | 2): number {
  return XP_BY_DIFFICULTY[difficulty];
}

export const CALAMITY = {
  wardHp: 0.04, wardSlots: 2, hpScaleTime: 1200, phaseTwoAt: 0.66, phaseThreeAt: 0.33,
  intro: 2.4, interval: [5.8, 4.8, 3.6], sweepWarn: 1.25, sweepLife: 2.5, sweepLength: 28,
  sweepRadius: 0.8, sweepAngle: 1.9, sweepDamage: 23,
  ringWarn: 1.1, ringLife: 1.75, ringLength: 36, ringWidth: 1.5, ringGapHalf: 0.23, ringDamage: 26,
  fragmentsWarn: 1.2, fragmentsRadius: 2.5, fragmentsBase: 8, fragmentsGrowth: 4,
  fragmentsLead: 5, fragmentsSpread: 12, fragmentsDamage: 24,
  summonWarn: 1.05, summonRadius: 7, summonBase: 5,
  summonGrowth: 1,                           // fourth pass (2026-12-12): adds per summon 5 / 6 / 7 by phase (was 3 → 5 / 8 / 11)
  phaseDamageGrowth: 0.08, instabilityDamage: 0.1,
  // fourth pass (2026-12-12) knobs — build power decides the fight, not the adds. Neutral values here; tuned below.
  hpMul: 1.2,                                // × Calamity max hp (on top of difficulty bossHp) — fourth pass (was 1)
  phaseDamage: [0.7, 0.7, 0.7] as number[],  // × pattern damage per phase — fourth pass (was 1 / 1 / 1)
  summonDamage: 0.5,                         // × damage of summoned adds — fourth pass (was 1); they stay as mana / reaction fodder
  summonHp: 1,                               // × hp of summoned adds
  summonCap: 99,                             // a summon only tops the summoned adds up to this many alive (99 = no cap)
  // anti-stalemate → damage check (fourth pass): past enrageAfter s of fight (× difficulty bossEnrage) patterns come
  // faster and hit harder per minute. A build that cannot kill the boss in ~2 min loses to this clock.
  enrageAfter: 120,                          // was 240
  enrageSpeed: 1.5,                          // was 0.5
  enrageDamage: 3,                           // was 0.6
  leash: 13, moveSpeed: 1.9, sweepBeamHalfWidth: 0.8, hitEvery: 0.5,
  ringGapsPhase: [2, 3, 4],                  // fourth pass: phase 3 ring has 4 gaps (was [2, 3, 3])
  /** Pattern ids (also accepted from world.calamity.patterns, which are tried first in the cycle). */
  patterns: ['sweep', 'ring', 'fragments', 'summon'],
};

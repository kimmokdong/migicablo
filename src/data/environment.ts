// [W3] Environment rule tables aligned to docs/ELEMENTAL_INTERACTIONS.md §3 (world reactions), §4 (weather),
// §5 (resonances). Multipliers default to 1, additive fields to 0. Consumers are listed per field.
import type { Weather, EnvObjectKind } from '../world/types';
import type { ElementId } from './elements';

export interface WeatherRule {
  burnDuration?: number; burnDps?: number; wetDuration?: number;           // statuses
  freezeThresholdAdd?: number; freezeDurAdd?: number; freezeDurMul?: number; heatCapAdd?: number;
  waterSize?: number; puddleLife?: number;                                 // tidalWave, puddles
  cloudLife?: number; cloudRadius?: number; cloudDrift?: number;           // miasma clouds (drift m/s along the wind)
  beamLength?: number;                                                     // prismRay / light beams
  knock?: number; airborneDuration?: number;                               // wind
  pullStrength?: number; implosionRadius?: number; gravityRadius?: number; // gravity
  darkRadius?: number; curseDurationAdd?: number;                          // dark
  chainRangeAdd?: number; chainJumpsAdd?: number; lightningDouble?: number; // lightning
  targetRangeCap?: number;                                                 // auto-target cap (fog)
  earthDamage?: number;
  rainWetInterval?: number;                                                // all enemies near the player become Wet every N s
  galeBurnSpread?: number;                                                 // burning enemies spread Burn downwind every N s
  windHitChill?: number;                                                   // cold snap: every Wind hit +N Chill
  windChillOff?: number;                                                   // heatwave: Wind Chill only removes Wet
  steamCrackBonus?: number;                                                // cold snap: thermalCrack / steamBurst damage ×
  wildfireRangeAdd?: number; wildfireRangeMul?: number;
  waterLift?: number;                                                      // low gravity: wave hits lift (s)
  manaPhase?: number; manaBolt?: number;                                   // mana storm: phase cycle (s), bolt interval (s)
  crystalRecharge?: number;
}

export const WEATHER: Record<Weather, WeatherRule> = {
  clear: { beamLength: 1.1 },
  rain: { waterSize: 1.2, puddleLife: 2, rainWetInterval: 6, lightningDouble: 0.15, burnDuration: 0.7, wildfireRangeMul: 0.5, cloudLife: 0.75, beamLength: 0.85 },
  gale: { knock: 1.25, galeBurnSpread: 2, cloudDrift: 2, cloudRadius: 1.2 },
  coldSnap: { freezeThresholdAdd: -1, freezeDurAdd: 0.3, burnDps: 0.8, steamCrackBonus: 1.3, windHitChill: 1 },
  heatWave: { burnDuration: 1.5, heatCapAdd: 1, freezeDurMul: 0.7, wetDuration: 0.7, cloudRadius: 1.2, cloudLife: 0.8, wildfireRangeAdd: 2, windChillOff: 1 },
  fog: { targetRangeCap: 12, beamLength: 0.8, darkRadius: 1.25, curseDurationAdd: 2, cloudRadius: 1.2, chainRangeAdd: -1 },
  lowGravity: { airborneDuration: 1.5, knock: 1.3, pullStrength: 1.3, implosionRadius: 1.15, earthDamage: 0.85, waterLift: 0.5 },
  manaStorm: { chainJumpsAdd: 1, manaPhase: 45, manaBolt: 3 },
  crystalResonance: { crystalRecharge: 2 },
  dimensionalRift: { gravityRadius: 1.2 },
};
/** Mana-storm phase element: cooldown × and damage × for that element. */
export const MANA_PHASE = { cooldown: 0.9, damage: 1.15 } as const;
/** Baseline cloud drift (m/s at windStrength 1) outside gale. */
export const BASE_DRIFT = 0.6;

/** Resonance rule values (docs §5); doubled where stated while progress.resonanceBoostT > 0. */
export const RESONANCE = {
  fire: { keepBurnRange: 4, deathSpread: 1, boostedSpread: 2 },
  water: { wetNoExpire: 1 },
  ice: { threshold: 4, eliteThreshold: 7, deathShatter: 0.5, boostedFreezeAdd: 0.5 },
  lightning: { noFalloff: 1, stunIcd: 0.6, boostedJumps: 1 },
  poison: { stackCap: 5, contagionFull: 1, boostedRange: 5 },
  wind: { collision: 0.2 },
  earth: { allHeavy: 1, obstacleLife: 2, obstacleBlast: 30, boostedBlast: 60 },
  light: { killRefract: 6, refractFrac: 0.5 },
  dark: { curseContagion: 2, contagionRange: 4, lifestealCap: 2, boostedCurse: 0.05 },
  gravity: { groundedRange: 6 },
} as const;

export type RuntimeEnvKind = EnvObjectKind | 'poisonCloud';

/** World reaction rule (docs §3.2). duration: state length (0 = instant) · damage: per second for timed states, once
 *  for instant ones (scaled +4 %/min of run time) · cooldown: per-object ICD · env: `env` event kind (docs §6). */
export interface WorldRule { env: string; duration: number; damage: number; cooldown: number; chance?: number }
export const WORLD_REACTIONS: Partial<Record<RuntimeEnvKind, Partial<Record<ElementId | 'heavy', WorldRule>>>> = {
  puddle: {
    lightning: { env: 'puddleElectrify', duration: 3, damage: 15, cooldown: 1 },
    ice: { env: 'puddleFreeze', duration: 6, damage: 0, cooldown: 6 },
    fire: { env: 'puddleSteam', duration: 2, damage: 0, cooldown: 2 },
    poison: { env: 'puddleToxic', duration: 8, damage: 0, cooldown: 8 },
    earth: { env: 'puddleMud', duration: 6, damage: 0, cooldown: 6 },
    wind: { env: 'puddleSpray', duration: 0, damage: 0, cooldown: 1 },
    gravity: { env: 'puddleLift', duration: 1, damage: 20, cooldown: 3 },
  },
  poisonCloud: {
    fire: { env: 'gasExplosion', duration: 0, damage: 60, cooldown: 1 },
    wind: { env: 'gasPush', duration: 0, damage: 0, cooldown: 1 },
    light: { env: 'gasBurnOff', duration: 1, damage: 0, cooldown: 1 },
  },
  sporePod: {
    fire: { env: 'gasExplosion', duration: 0, damage: 60, cooldown: 2 },
    wind: { env: 'gasPush', duration: 0, damage: 0, cooldown: 2 },
  },
  dryBrush: {
    fire: { env: 'flammableIgnite', duration: 8, damage: 12, cooldown: 8 },
    lightning: { env: 'flammableIgnite', duration: 8, damage: 12, cooldown: 2, chance: 0.5 },
  },
  crystal: {
    light: { env: 'crystalRefract', duration: 3, damage: 40, cooldown: 3 },
    lightning: { env: 'crystalCapacitor', duration: 3, damage: 40, cooldown: 4 },
    heavy: { env: 'crystalShatter', duration: 0, damage: 50, cooldown: 20 },
  },
  rubble: { gravity: { env: 'rubblePull', duration: 0, damage: 25, cooldown: 2 } },
  heatVent: {
    ice: { env: 'ventThermal', duration: 0, damage: 40, cooldown: 10 },
    fire: { env: 'ventErupt', duration: 0, damage: 80, cooldown: 5 },
    water: { env: 'ventGeyser', duration: 0, damage: 0, cooldown: 3 },
  },
  manaConduit: {
    dark: { env: 'deviceOverload', duration: 0, damage: 60, cooldown: 20 },
    lightning: { env: 'deviceCharge', duration: 10, damage: 0, cooldown: 20 },
    light: { env: 'deviceBeam', duration: 6, damage: 30, cooldown: 20 },
  },
};

export const ENV = {
  weatherShiftWarning: 30,
  tick: 0.5,
  damagePerMinute: 0.04,
  electrifyArcRange: 4,
  iceSheetSlow: 0.3, iceSheetChill: 1, mudSlow: 0.6, steamRadius: 2, puddleReturn: 20,
  sprayRadius: 3, liftSplash: 2.5,
  gasExtraRadius: 1, gasPush: 6, gasGrow: 1.3, gasExtraLife: 1, sporeRegrow: 30, sporeCloudRadius: 2.2, sporeCloudLife: 4,
  igniteRadius: 2.5, igniteBurnDps: 6,
  refractRays: 2, refractAngle: 0.61, refractLength: 10, refractDamage: 20, refractRadius: 0.6, refractLife: 0.2, crystalPulseRadius: 4,
  capacitorTargets: 4, capacitorRange: 8, crystalShatterRadius: 4, crystalRespawn: 20,
  rubbleShrapnelRadius: 2,
  ventThermalRadius: 4, ventEruptRadius: 3, ventGeyserRadius: 2.5, ventGeyserLift: 1,
  deviceRadius: 6, deviceChargeRange: 8, deviceChargeCd: 0.85, deviceBeamInterval: 1, deviceBeamRange: 14,
  puddleRadius: 1.5, puddleLife: 6, puddleWetDuration: 1.2,
  manaDamage: 18, manaRadius: 1.6, manaRange: 20,
  maxDynamic: 256,
} as const;

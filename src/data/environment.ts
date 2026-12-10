// [W3] Environment rule tables: weather multipliers, resonance rule changes, world reactions with EnvObjects.
// Weather multipliers default to 1. Effectiveness multipliers (damage, chill, knock, cooldown, range) are clamped to
// [ENV.capMin, ENV.capMax] (±30 %); explicit duration / size multipliers (wet/burn duration, puddles, airborne,
// gravity size, drift, intervals) are not clamped.
import type { Weather, EnvObjectKind } from '../world/types';
import type { ElementId } from './elements';

export interface WeatherRule {
  wetDuration?: number; burnDuration?: number; puddleSize?: number; puddleLife?: number;
  knock?: number; drift?: number; chill?: number; burnDps?: number; range?: number;
  airborneDuration?: number; gravitySize?: number; cooldown?: number; lightningInterval?: number;
  crystalRecharge?: number;
}
/** Keys of WeatherRule that are clamped to ±30 % effectiveness. */
export const CAPPED_WEATHER_KEYS: ReadonlyArray<keyof WeatherRule> = ['knock', 'chill', 'burnDps', 'range', 'cooldown'];

export const WEATHER: Record<Weather, WeatherRule> = {
  clear: {},
  rain: { wetDuration: 1.5, burnDuration: 0.6, puddleSize: 1.5, puddleLife: 1.5 },
  gale: { knock: 1.4, drift: 2.4 },            // drift: m/s of wind drift at windStrength 1 for clouds/blades/tornado
  coldSnap: { chill: 1.25 },
  heatWave: { burnDps: 1.25, chill: 0.75 },
  fog: { range: 0.85 },
  lowGravity: { airborneDuration: 1.5, gravitySize: 1.2 },
  manaStorm: { cooldown: 0.92, lightningInterval: 3 },  // random lightning strike on an enemy every 3 s
  crystalResonance: { crystalRecharge: 2 },             // crystals recharge 2× faster
  dimensionalRift: {},
};
/** Baseline wind drift (m/s at windStrength 1) when the weather is not gale. */
export const BASE_DRIFT = 0.6;

/** Resonance of element X → one rule change for X's base spell (doubled while progress.resonanceBoostT > 0).
 *  fire: ember patches last +100 % and burn spreads on death from Lv1 · water: tidal wave leaves puddles from Lv1 ·
 *  ice: freeze threshold −0.3 (1 → 0.7) · lightning: +2 chain jumps · poison: clouds +50 % life · wind: +1 blade ·
 *  earth: +1 spire per line, stagger +0.3 s · light: beam purges and ignores frontal shields (pierceShield) ·
 *  dark: curse +0.1 · gravity: pull +30 %. */
export const RESONANCE = {
  fire: { emberLife: 1, spread: 1 }, water: { puddles: 1 }, ice: { chillThreshold: 0.3 },
  lightning: { chains: 2 }, poison: { cloudLife: 0.5 }, wind: { blades: 1 },
  earth: { spires: 1, stagger: 0.3 }, light: { pierceShield: 1 },
  dark: { curse: 0.1 }, gravity: { pull: 0.3 },
} as const satisfies Record<ElementId, Readonly<Record<string, number>>>;

export type RuntimeEnvKind = EnvObjectKind | 'poisonCloud';

/** duration: state length (s, 0 = instant) · damage: per tick (0.5 s) for timed states, once for instant ones ·
 *  cooldown: per-object re-trigger cooldown (s). */
export interface WorldRule { kind: string; duration: number; damage: number; cooldown: number }
export const WORLD_REACTIONS: Partial<Record<RuntimeEnvKind, Partial<Record<ElementId, WorldRule>>>> = {
  puddle: {
    lightning: { kind: 'puddleElectrified', duration: 3, damage: 4, cooldown: 3 },
    ice: { kind: 'puddleFrozen', duration: 6, damage: 0, cooldown: 6 },
    fire: { kind: 'puddleSteam', duration: 2.5, damage: 0, cooldown: 3 },
  },
  poisonCloud: {
    fire: { kind: 'gasExplosion', duration: 0, damage: 24, cooldown: 2 },
    wind: { kind: 'gasSpread', duration: 0, damage: 0, cooldown: 0.65 },
  },
  sporePod: {
    fire: { kind: 'gasExplosion', duration: 0, damage: 24, cooldown: 2 },
    wind: { kind: 'gasSpread', duration: 0, damage: 0, cooldown: 2 },
  },
  crystal: {
    lightning: { kind: 'crystalArc', duration: 0, damage: 16, cooldown: 5 },
    light: { kind: 'crystalPrism', duration: 0, damage: 14, cooldown: 5 },
  },
  rubble: { gravity: { kind: 'rubbleBarrage', duration: 0, damage: 20, cooldown: 2 } },
  dryBrush: { fire: { kind: 'brushfire', duration: 4, damage: 5, cooldown: 5 } },
  heatVent: { ice: { kind: 'steamVent', duration: 3, damage: 4, cooldown: 4 } },
};

export const ENV = {
  capMin: 0.7, capMax: 1.3,
  weatherShiftWarning: 30,     // s of warning before a scheduled weather shift
  tick: 0.5,                   // timed world-state tick
  crystalReach: 6, crystalArcTargets: 5, crystalBeamRadius: 0.65, crystalBeamLife: 0.18, crystalBeamLength: 8,
  steamSlow: 0.7, frozenPuddleSlow: 0.5, frostChill: 0.15, puddleWetDuration: 1.2,
  gasSpread: 1.75, gasSpreadGrow: 0.3, sporeRegrow: 30, sporeCloudRadius: 2.2, sporeCloudLife: 4,
  manaDamage: 18, manaRadius: 1.6, manaRange: 20,
  rubbleExtraRadius: 2, rubbleKnock: 5, gasExtraRadius: 1,
  brushBurnDps: 4,
  puddleRadius: 1.5, puddleLife: 6,
  maxDynamic: 256,
} as const;

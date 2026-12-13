// Stage g — per-run rolls: environment (time of day, weather, resonance, wind, one telegraphed shift), the 7-element
// pool, ecology (2 dominant families + 1 minor, mutation set, affinity) and the calamity. Each roll has its own named
// stream (env / ecology / calamity) so changing one table never perturbs the others or the layout.
// Roll tables and compatibility rules are documented in docs/ENVIRONMENT_SYSTEM.md §Generation.
import { Rng } from '../../core/rng';
import { ELEMENTS, ELEMENT_IDS, type ElementId } from '../../data/elements';
import { ENEMY_TYPES, MUTATIONS } from '../../data/enemies';
import type { EnemyFamily, MutationId } from '../../data/defs';
import type { CalamityRoll, EcologyRoll, EnvironmentRoll, PoiKind, StructuralPattern, TimeOfDay, Weather } from '../types';
import { TAU } from './dmath';

/** 지형 재시도와 독립적으로 한 판의 도가니 수를 결정한다. */
export function rollCrucibleCount(seed: string): number {
  const roll = new Rng(`${seed}/world:crucibles`).next();
  return roll < 0.5 ? 0 : roll < 0.9 ? 1 : 2;
}

export type RewardKind = Exclude<PoiKind, 'start' | 'core' | 'seal'>;

/** 첫 상자와 비밀 구역까지 포함한 한 판의 보상 수. 배치 재시도 시에도 유지한다. */
export function rollRewardCounts(seed: string): Record<RewardKind, number> {
  const rng = new Rng(`${seed}/world:rewards`);
  return {
    chest: rng.int(2, 3), guardedChest: rng.int(1, 2), altar: 2, cursedAltar: rng.int(0, 1),
    crucible: rollCrucibleCount(seed), spring: rng.int(1, 2), tablet: rng.int(2, 3), resCrystal: rng.int(2, 3),
  };
}

// ---- environment ----------------------------------------------------------------------------------------------------------
export const TOD_WEIGHTS: Record<TimeOfDay, number> = { dusk: 30, dawn: 15, noon: 12, blueNight: 15, starNight: 12, eclipse: 8, manaStorm: 8 };
export const WEATHER_WEIGHTS: Record<Weather, number> = {
  clear: 26, rain: 14, gale: 10, coldSnap: 8, heatWave: 8, fog: 10, lowGravity: 6, manaStorm: 6, crystalResonance: 7, dimensionalRift: 5,
};
/** Weather that never goes with a time of day (incompatible moods / readability). */
const WEATHER_EXCLUDE: Partial<Record<TimeOfDay, Weather[]>> = {
  blueNight: ['heatWave'], starNight: ['heatWave', 'fog'], noon: ['coldSnap'], manaStorm: ['clear', 'fog'], eclipse: ['heatWave'],
};
/** Weather multipliers by time of day / terrain pattern. */
const WEATHER_BIAS: Partial<Record<TimeOfDay, Partial<Record<Weather, number>>>> = {
  manaStorm: { manaStorm: 4, crystalResonance: 1.5, dimensionalRift: 1.5 }, eclipse: { dimensionalRift: 3, lowGravity: 1.5 },
  dawn: { fog: 2, coldSnap: 1.4 }, noon: { heatWave: 2, gale: 1.3 }, blueNight: { coldSnap: 1.8, rain: 1.3 },
};
const PATTERN_WEATHER: Record<StructuralPattern, Partial<Record<Weather, number>>> = {
  centralPlaza: {}, splitIsles: { gale: 1.6, lowGravity: 1.5 }, canyon: { heatWave: 1.4, gale: 1.3 },
  openRuins: { rain: 1.3, fog: 1.3 }, crystalDense: { crystalResonance: 2.5 },
};
/** Resonance bias by weather / time of day (the environment "favours" these elements). */
const RES_BIAS: Partial<Record<Weather | TimeOfDay, Partial<Record<ElementId, number>>>> = {
  rain: { water: 2, lightning: 2 }, coldSnap: { ice: 2.5 }, heatWave: { fire: 2.5 }, gale: { wind: 2.5 }, manaStorm: { lightning: 1.8, dark: 1.8 },
  crystalResonance: { light: 1.8, lightning: 1.8, earth: 1.3 }, lowGravity: { gravity: 2.5, wind: 1.3 }, dimensionalRift: { dark: 1.8, gravity: 1.8 },
  fog: { poison: 1.5, dark: 1.5 }, eclipse: { dark: 1.5, light: 1.5 }, dawn: { light: 1.3 }, blueNight: { ice: 1.3, water: 1.2 },
};
/** Telegraphed mid-run weather shifts (from → candidates). */
const SHIFTS: Record<Weather, Weather[]> = {
  clear: ['rain', 'gale', 'fog', 'manaStorm'], rain: ['manaStorm', 'gale', 'clear'], gale: ['rain', 'manaStorm', 'clear'], coldSnap: ['clear', 'gale', 'fog'],
  heatWave: ['gale', 'rain', 'clear'], fog: ['clear', 'rain', 'dimensionalRift'], lowGravity: ['clear', 'manaStorm', 'gale'],
  manaStorm: ['rain', 'clear', 'dimensionalRift'], crystalResonance: ['manaStorm', 'clear'], dimensionalRift: ['manaStorm', 'clear', 'lowGravity'],
};

export function rollEnvironment(rng: Rng, dominant: StructuralPattern, force: { timeOfDay?: TimeOfDay; weather?: Weather } = {}): EnvironmentRoll {
  const tods = Object.keys(TOD_WEIGHTS) as TimeOfDay[];
  const timeOfDay = force.timeOfDay ?? rng.weighted(tods, (t) => TOD_WEIGHTS[t]);
  const ws = Object.keys(WEATHER_WEIGHTS) as Weather[];
  const ex = WEATHER_EXCLUDE[timeOfDay] ?? [];
  const weather = force.weather ?? rng.weighted(ws, (w) => (ex.includes(w) ? 0 : WEATHER_WEIGHTS[w] * (WEATHER_BIAS[timeOfDay]?.[w] ?? 1) * (PATTERN_WEATHER[dominant][w] ?? 1)));
  const resonance = rng.weighted(ELEMENT_IDS, (e) => (RES_BIAS[weather]?.[e] ?? 1) * (RES_BIAS[timeOfDay]?.[e] ?? 1));
  const windDir = Math.round(rng.range(0, TAU) * 1000) / 1000;
  const windStrength = Math.round((weather === 'gale' ? rng.range(0.75, 1) : weather === 'clear' || weather === 'fog' ? rng.range(0.1, 0.4) : rng.range(0.2, 0.6)) * 100) / 100;
  const cand = SHIFTS[weather].filter((w) => !(WEATHER_EXCLUDE[timeOfDay] ?? []).includes(w));
  const shiftWeather = rng.pick(cand.length ? cand : SHIFTS[weather]);
  const shift: EnvironmentRoll['shift'] = rng.chance(0.6) ? { atSeal: 2, weather: shiftWeather } : { atTime: Math.round(rng.range(600, 780)), weather: shiftWeather };
  if (timeOfDay !== 'eclipse' && rng.chance(0.2)) shift.timeOfDay = 'eclipse';
  return { timeOfDay, weather, resonance, windDir, windStrength, shift };
}

/** Same algorithm and seed as src/sim/offers.ts buildElementPool → the HUD briefing and the offers agree. */
export function rollElementPool(seed: string, start: ElementId, resonance: ElementId, size = 7): ElementId[] {
  const pool: ElementId[] = [start];
  if (resonance !== start) pool.push(resonance);
  const rest = ELEMENT_IDS.filter((e) => !pool.includes(e));
  new Rng(`${seed}/pool`).shuffle(rest);
  for (const e of rest) { if (pool.length >= size) break; pool.push(e); }
  return pool.sort((a, b) => ELEMENTS[a].index - ELEMENTS[b].index);
}

// ---- ecology ----------------------------------------------------------------------------------------------------------------
export const FAMILIES: EnemyFamily[] = ['crystal', 'wisp', 'guardian', 'rift', 'construct'];
/** Family element multipliers, read from the sim team's ENEMY_TYPES (first type of each family). */
export function familyMul(f: EnemyFamily, e: ElementId): number {
  const t = ENEMY_TYPES.find((d) => d.family === f);
  return t?.elementMul[e] ?? 1;
}
const MUT_ELEMENT: Partial<Record<MutationId, ElementId>> = {};
for (const m of MUTATIONS) if (m.element) MUT_ELEMENT[m.id] = m.element;
/** Elemental mutations resist their element (except the conductive hull, which is a weakness). */
const MUT_RESISTS: Partial<Record<MutationId, ElementId>> = { fireCore: 'fire', frostCore: 'ice', corrosiveHull: 'poison' };

export function weakTo(fams: EnemyFamily[], e: ElementId): boolean { return fams.some((f) => familyMul(f, e) > 1); }
export function allResist(fams: EnemyFamily[], e: ElementId): boolean { return fams.every((f) => familyMul(f, e) < 1); }

export function rollEcology(rng: Rng, env: EnvironmentRoll, pool: ElementId[]): EcologyRoll {
  // tension rule: most runs, the resonance is NOT what the dominant monsters are weak to
  const aligned = rng.chance(0.25);
  let best: EcologyRoll | null = null, bestScore = -1e9;
  for (let t = 0; t < 24; t++) {
    const fams = rng.shuffle([...FAMILIES]);
    const dominant = fams.slice(0, 2), minor = fams.slice(2, 3), all = [...dominant, ...minor];
    // R1: no element resisted by every family; R2: every pool element has a non-resisting family
    if (ELEMENT_IDS.some((e) => allResist(all, e))) continue;
    if (pool.some((e) => all.every((f) => familyMul(f, e) < 1))) continue;
    const resWeak = weakTo(dominant, env.resonance);
    let score = rng.next();
    score += resWeak === aligned ? 3 : 0;
    // keep at least two pool elements effective against the dominant pair
    score += Math.min(3, pool.filter((e) => weakTo(dominant, e)).length) * 0.5;
    if (score > bestScore) { bestScore = score; best = { dominant, minor, mutations: [], affinity: [] }; }
  }
  if (!best) best = { dominant: ['crystal', 'wisp'], minor: ['rift'], mutations: [], affinity: [] };
  // affinity pair: elements of the elemental mutations, preferring pool elements that are not the resonance
  const elemental = MUTATIONS.filter((m) => m.element).map((m) => m.element!) as ElementId[];
  const affCand = [...new Set(elemental)];
  const a1 = rng.weighted(affCand, (e) => (pool.includes(e) ? 2 : 0.5) * (e === env.resonance ? 0.35 : 1));
  const a2cand = ELEMENT_IDS.filter((e) => e !== a1);
  const a2 = rng.weighted(a2cand, (e) => (pool.includes(e) ? 2 : 0.4) * (e === env.resonance ? 0.5 : 1) * (affCand.includes(e) ? 1.6 : 1));
  best.affinity = [a1, a2];
  // mutations: elemental ones matching the affinity + a few generic ones; exclusion rules honoured
  const chosen: MutationId[] = [], excluded = new Set<MutationId>();
  const add = (id: MutationId) => {
    const def = MUTATIONS.find((m) => m.id === id); if (!def || excluded.has(id) || chosen.includes(id)) return;
    // R3: never let a mutation resist an element that the ecology already resists everywhere else
    const r = MUT_RESISTS[id];
    if (r && [...best!.dominant, ...best!.minor].filter((f) => familyMul(f as EnemyFamily, r) < 1).length >= 2) return;
    chosen.push(id); excluded.add(id); for (const x of def.excludes) excluded.add(x);
  };
  for (const m of MUTATIONS) if (m.element && best.affinity.includes(m.element)) add(m.id);
  const generic = rng.shuffle(MUTATIONS.filter((m) => !m.element).map((m) => m.id));
  const tier1 = () => chosen.filter((id) => MUTATIONS.find((m) => m.id === id)!.tier === 1).length;
  for (const id of generic) {
    const def = MUTATIONS.find((m) => m.id === id)!;
    if (def.tier === 1 && tier1() < 3) add(id);
    else if (def.tier === 2 && chosen.filter((c) => MUTATIONS.find((m) => m.id === c)!.tier === 2).length < 1) add(id);
    else if (def.tier === 3 && rng.chance(0.5)) add(id);
  }
  best.mutations = chosen.sort();
  return best;
}

// ---- calamity ----------------------------------------------------------------------------------------------------------------
export const CALAMITIES: Record<string, { aspects: ElementId[]; patterns: string[] }> = {
  shatteredGuardian: { aspects: ['earth', 'lightning', 'ice', 'gravity'], patterns: ['fragmentRain', 'ringSweep', 'shardLance', 'orbitalCrush', 'sealEcho'] },
  rampantSun: { aspects: ['fire', 'light'], patterns: ['solarFlare', 'coronaRing', 'sunspotMines', 'prominenceBeam', 'heatDome'] },
  dimensionalCollapse: { aspects: ['dark', 'gravity', 'poison'], patterns: ['riftTear', 'voidSpiral', 'phaseBlink', 'eventHorizon', 'mirrorRift'] },
  elementalEngine: { aspects: ['fire', 'water', 'ice', 'lightning', 'poison', 'wind', 'earth', 'light', 'dark', 'gravity'], patterns: ['pistonSlam', 'elementCycle', 'conduitLash', 'overloadVent', 'gearStorm'] },
};
export const WARDS = ['aegisShell', 'regenCore', 'elementalVeil', 'hasteSigil', 'broodCrown', 'reflectPrism'];

export function rollCalamity(rng: Rng, env: EnvironmentRoll, eco: EcologyRoll, pool: ElementId[]): CalamityRoll {
  const types = Object.keys(CALAMITIES);
  const type = rng.weighted(types, (t) => (t === 'shatteredGuardian' ? 1.4 : 1));
  const C = CALAMITIES[type];
  const aspects = C.aspects.filter((e) => pool.includes(e));
  const aspect = rng.weighted(aspects.length ? aspects : C.aspects, (e) => (e === env.resonance ? 0.35 : 1));
  const patterns = rng.shuffle([...C.patterns]).slice(0, 2).sort();
  const wards = rng.shuffle([...WARDS]).slice(0, 2).sort();
  const fams = [...eco.dominant, ...eco.minor];
  const summons = rng.weighted(fams, (f) => (familyMul(f as EnemyFamily, aspect) < 1 ? 1.6 : 1));
  return { type, aspect, patterns, wards, summons };
}

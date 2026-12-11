// Designed spell catalogue for the codex (SPELL_DATABASE.md §1–§4). Data files may implement only a subset;
// the codex shows the full design with discovered / hinted / unknown states.
import type { ElementId } from '../data/elements';

export const BASE_BY_ELEMENT: Record<ElementId, string> = {
  fire: 'fireball', water: 'tidalWave', ice: 'frostLances', lightning: 'chainLightning', poison: 'miasma',
  wind: 'galeBlades', earth: 'stoneSpires', light: 'prismRay', dark: 'umbralField', gravity: 'gravityWell',
};
/** [Tier II, Tier III apex] per element. Sim M2: ice → glacierLances, lightning → arcLash (absoluteZero / thunderstorm
 *  are no longer obtainable and must not appear in the codex). */
export const EVOLUTION_CHAIN: Record<ElementId, [string, string]> = {
  fire: ['hellfire', 'supernova'], water: ['greatTsunami', 'abyssalMaelstrom'], ice: ['glacierLances', 'eternalGlacier'],
  lightning: ['arcLash', 'divineRetribution'], poison: ['plagueSpores', 'gardenOfDecay'], wind: ['eyeOfStorm', 'skyrend'],
  earth: ['tectonicShift', 'titansSpine'], light: ['sanctumPrisms', 'lightOfGenesis'], dark: ['voidVeil', 'endlessNight'],
  gravity: ['singularity', 'gravitationalCollapse'],
};
/** The 45 fusions: id → [a, b]. */
export const FUSIONS_45: Array<[string, ElementId, ElementId]> = [
  ['infernoTornado', 'fire', 'wind'], ['stormDeluge', 'water', 'lightning'], ['whiteout', 'ice', 'wind'],
  ['plagueFlood', 'water', 'poison'], ['magmaEruption', 'fire', 'earth'], ['emSingularity', 'lightning', 'gravity'],
  ['crystalGlacier', 'ice', 'earth'], ['artificialSun', 'light', 'gravity'], ['eventHorizon', 'dark', 'gravity'],
  ['venomHurricane', 'poison', 'wind'], ['thermalShock', 'fire', 'ice'], ['eclipse', 'light', 'dark'],
  ['plasmaOrb', 'fire', 'lightning'], ['steamGeyser', 'fire', 'water'], ['meteorFall', 'fire', 'gravity'],
  ['solarFocus', 'fire', 'light'], ['blackFlame', 'fire', 'dark'], ['blazingBile', 'fire', 'poison'],
  ['abyssGate', 'water', 'dark'], ['crystalConductor', 'ice', 'lightning'], ['stasisHex', 'ice', 'dark'],
  ['auroraVeil', 'ice', 'light'], ['thunderDiscs', 'lightning', 'wind'], ['flashRail', 'lightning', 'light'],
  ['thunderRavens', 'lightning', 'dark'], ['fungalColony', 'poison', 'earth'], ['sinkhole', 'earth', 'gravity'],
  ['frozenTide', 'water', 'ice'], ['waterspout', 'water', 'wind'], ['mudGolem', 'water', 'earth'],
  ['rainbowLens', 'water', 'light'], ['tidalLock', 'water', 'gravity'], ['rimeSkimmer', 'ice', 'poison'],
  ['cometOrbit', 'ice', 'gravity'], ['toxicCurrent', 'lightning', 'poison'], ['telluricSurge', 'lightning', 'earth'],
  ['toxicRadiance', 'poison', 'light'], ['plagueThralls', 'poison', 'dark'], ['toxicCondensate', 'poison', 'gravity'],
  ['duneWake', 'wind', 'earth'], ['mirage', 'wind', 'light'], ['wailingGale', 'wind', 'dark'],
  ['vacuumCorridor', 'wind', 'gravity'], ['sanctuaryMonolith', 'earth', 'light'], ['graveGrasp', 'earth', 'dark'],
];
export const LEGENDARIES: Array<[string, ElementId[]]> = [
  ['kalpaFirestorm', ['fire', 'wind', 'earth']], ['judgmentTyphoon', ['water', 'lightning', 'wind']],
  ['blackSun', ['light', 'dark', 'gravity']], ['crystalCathedral', ['ice', 'earth', 'light']],
  ['bigBang', ['light', 'gravity', 'fire']], ['seaOfTheDead', ['water', 'poison', 'dark']],
  ['endlessWinter', ['ice', 'wind', 'water']], ['magnetar', ['lightning', 'gravity', 'ice']],
];

const FUSION_BY_PAIR = new Map<string, string>();
for (const [id, a, b] of FUSIONS_45) { FUSION_BY_PAIR.set(`${a}+${b}`, id); FUSION_BY_PAIR.set(`${b}+${a}`, id); }
export function fusionFor(a: ElementId, b: ElementId): string | undefined { return FUSION_BY_PAIR.get(`${a}+${b}`); }

/** Elements + tier for any designed spell id. */
export function catalogEntry(id: string): { elements: ElementId[]; tier: 0 | 1 | 2 | 3 | 4 } | null {
  for (const e in BASE_BY_ELEMENT) if (BASE_BY_ELEMENT[e as ElementId] === id) return { elements: [e as ElementId], tier: 0 };
  for (const e in EVOLUTION_CHAIN) {
    const c = EVOLUTION_CHAIN[e as ElementId];
    if (c[0] === id) return { elements: [e as ElementId], tier: 1 };
    if (c[1] === id) return { elements: [e as ElementId], tier: 2 };
  }
  for (const [fid, a, b] of FUSIONS_45) if (fid === id) return { elements: [a, b], tier: 3 };
  for (const [lid, els] of LEGENDARIES) if (lid === id) return { elements: els, tier: 4 };
  return null;
}

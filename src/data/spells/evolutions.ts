// [W3] Tier-II evolutions (maxLevel 3) and their recipes (mastered base spell → evolution).
import type { EvolutionDef } from '../defs';
import { spell } from './base';

export const EVOLVED_SPELLS = [
  // hellfire — meteor cluster → spreading fire field. count: meteors · radius: impact r · life: field s ·
  // burn: burn DPS · spread: burn spreads on death · pulse: field pulses every 1 s and burns everything inside.
  spell('hellfire', '지옥불', ['fire'], 1, 'densest', 16, ['burn'], [
    { cd: 2.65, dmg: 44, count: 3, radius: 2.65, life: 3.1, burn: 6, spread: 1 },
    { cd: 2.55, dmg: 48, count: 5, radius: 2.8, life: 3.25, burn: 6.5, spread: 1 },
    { cd: 2.45, dmg: 54, count: 5, radius: 3, life: 4, burn: 7, spread: 1, pulse: 1 },
  ], { fxKind: 'hellfireMeteor', tags: ['aoe', 'zone'] }),
  // thunderstorm — storm cloud following the player. radius: strike search r · life · tick: s between strikes ·
  // bolts: strikes per tick · chains: jumps per strike · reach: jump r · allShocked: each strike also arcs to every shocked enemy within reach.
  spell('thunderstorm', '천둥 폭풍', ['lightning'], 1, 'self', 12, ['shock'], [
    { cd: 4.6, dmg: 40, radius: 12, life: 4, tick: 0.45, bolts: 2, chains: 5, reach: 5 },
    { cd: 4.5, dmg: 42, radius: 12, life: 4.2, tick: 0.4, bolts: 3, chains: 5, reach: 5 },
    { cd: 4.4, dmg: 40, radius: 12, life: 4.4, tick: 0.36, bolts: 3, chains: 5, reach: 5, allShocked: 1 },
  ], { fxKind: 'stormCloud', tags: ['chain', 'summon'] }),
  // absoluteZero — expanding freezing ring nova. radius: max ring r · width: ring thickness · count: rings ·
  // speed: m/s · freeze: freeze s · field: frost field life (s, 0 = none).
  spell('absoluteZero', '절대 영도', ['ice'], 1, 'self', 11, ['freeze', 'chill'], [
    { cd: 2.5, dmg: 70, radius: 10, width: 1.15, count: 1, speed: 12, freeze: 1.5 },
    { cd: 2.5, dmg: 60, radius: 11, width: 1.2, count: 2, speed: 13, freeze: 1.5 },
    { cd: 2.4, dmg: 66, radius: 11, width: 1.3, count: 2, speed: 13, freeze: 1.5, field: 3.5 },
  ], { fxKind: 'absoluteZeroRing', tags: ['nova', 'control'] }),
];

export const EVOLUTION_RECIPES: EvolutionDef[] = [
  { from: 'fireball', to: 'hellfire' },
  { from: 'chainLightning', to: 'thunderstorm' },
  { from: 'frostLances', to: 'absoluteZero' },
];

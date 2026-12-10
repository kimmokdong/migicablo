// [W3] Tier-3 fusions (maxLevel 3, split-element damage) and their unordered recipes.
import type { FusionDef } from '../defs';
import { spell } from './base';

export const FUSED_SPELLS = [
  // infernoTornado — roaming fire vortex. radius · life · tick · chase: m/s toward the densest cluster (retarget 0.5 s) ·
  // pull: m/s on light enemies (mass < 2) · ember: s between thrown embers · count: tornados.
  spell('infernoTornado', '지옥불 토네이도', ['fire', 'wind'], 3, 'densest', 15, ['burn', 'pull'], [
    { cd: 4.2, dmg: 15, radius: 4, life: 4, tick: 0.45, chase: 4, pull: 9, ember: 0.8, count: 1 },
    { cd: 4.15, dmg: 18, radius: 4.7, life: 4.7, tick: 0.45, chase: 4, pull: 10, ember: 0.8, count: 1 },
    { cd: 4, dmg: 21, radius: 4.9, life: 5.1, tick: 0.42, chase: 4.4, pull: 11, ember: 0.65, count: 2 },
  ], { fxKind: 'infernoTornado', tags: ['summon', 'zone', 'pull'] }),
  // stormDeluge — rain field following the densest cluster. radius · life · tick: strike period · chase: m/s ·
  // chains: jumps per strike · rods: lightning rods inside the field that arc every tick.
  spell('stormDeluge', '전격 폭우', ['water', 'lightning'], 3, 'densest', 15, ['wet', 'shock'], [
    { cd: 4.3, dmg: 22, radius: 7, life: 4, tick: 0.62, chase: 3, chains: 4 },
    { cd: 4.2, dmg: 26, radius: 8, life: 4.8, tick: 0.58, chase: 3.1, chains: 4 },
    { cd: 4.1, dmg: 31, radius: 8.3, life: 5, tick: 0.55, chase: 3.2, chains: 5, rods: 3 },
  ], { fxKind: 'stormDeluge', tags: ['zone', 'chain'] }),
  // emSingularity — singularity gathering enemies with arcs between everything it holds. radius: pull r · life ·
  // tick: arc period · pull: m/s · held: max enemies arced per tick · nova: collapses into a damaging nova on expiry.
  spell('emSingularity', '전자기 특이점', ['lightning', 'gravity'], 3, 'densest', 15, ['pull', 'shock'], [
    { cd: 4, dmg: 30, radius: 5.9, life: 2.9, tick: 0.4, pull: 17, held: 16 },
    { cd: 3.9, dmg: 34, radius: 6.8, life: 3.4, tick: 0.38, pull: 18, held: 20 },
    { cd: 3.8, dmg: 38, radius: 7, life: 3.6, tick: 0.36, pull: 19, held: 20, nova: 1 },
  ], { fxKind: 'emSingularity', tags: ['zone', 'pull', 'chain'] }),
  // thermalShock — alternating hot/cold pulse field. radius · life · tick: pulse period · chill: chill per cold pulse ·
  // burn: burn DPS per hot pulse · waves: pulses travel outward as rings.
  spell('thermalShock', '열충격', ['fire', 'ice'], 3, 'densest', 15, ['burn', 'chill', 'freeze'], [
    { cd: 4.1, dmg: 15, radius: 5.2, life: 3.2, tick: 0.65, chill: 0.62, burn: 4.5 },
    { cd: 4, dmg: 17, radius: 6.2, life: 3.9, tick: 0.58, chill: 0.72, burn: 5 },
    { cd: 3.9, dmg: 19, radius: 7, life: 4.3, tick: 0.56, chill: 0.78, burn: 6, waves: 1 },
  ], { fxKind: 'thermalShock', tags: ['zone', 'reaction'] }),
];

export const FUSION_RECIPES: FusionDef[] = [
  { a: 'fire', b: 'wind', result: 'infernoTornado' },
  { a: 'water', b: 'lightning', result: 'stormDeluge' },
  { a: 'lightning', b: 'gravity', result: 'emSingularity' },
  { a: 'fire', b: 'ice', result: 'thermalShock' },
];

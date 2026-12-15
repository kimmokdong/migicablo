// Pre-rendered ambience loops and sparse one-shots (the continuous wind bed is synthesised live in ambience.ts).

import { E, bell, bp, bubbles, crackle, fm, formant, hp, lp, noise, osc, swell, whoosh, type Recipe } from '../synth/layers';

export function ambientRecipes(): Recipe[] {
  const A = (r: Recipe): Recipe => ({ bus: 'amb', prio: 0, max: 2, ...r });
  const L = 10; // hold length for loop layers (> dur + xfade)
  return [
    A({ id: 'amb.rainCurtain', dur: 7, stereo: true, vol: .5,
      layers: [noise('white', .53, E(2, 1, 4), hp(1400), { filter2: lp(8400) }),
        noise('pink', .42, E(2, 1, 4), lp(550))] }),
    A({ id: 'amb.rain.loop', dur: 6, loop: true, stereo: true, vol: 0.5, xfade: 1,
      layers: [noise('white', 0.6, E(1, 0.01, L), hp(1400), { filter2: lp(9000) }), crackle(220, L, 0.5, bp(3200, 0.7)),
        crackle(90, L, 0.4, bp(1600, 1)), noise('pink', 0.4, E(1, 0.01, L), lp(500))] }),
    A({ id: 'amb.mana.loop', dur: 5, loop: true, stereo: true, vol: 0.35,
      layers: [crackle(22, L, 0.6, hp(3200)), osc('sawtooth', 50, undefined, 0.2, E(1, 0.01, L), { filter: lp(400), trem: { rate: 0.3, depth: 0.45 } }),
        noise('pink', 0.25, E(1, 0.01, L), bp(1800, 4), { trem: { rate: 0.17, depth: 0.45 } })] }),
    A({ id: 'amb.rift.loop', dur: 6, loop: true, stereo: true, vol: 0.5, voidSend: 0.3,
      layers: [noise('brown', 0.8, E(1, 0.01, L), lp(90)), osc('sine', 38, undefined, 0.5, E(1, 0.01, L)), osc('sine', 41.3, undefined, 0.4, E(1, 0.01, L)),
        formant(55, 'u', 0.2, E(1, 0.01, L), { stack: [-25, 0, 25] })] }),
    A({ id: 'amb.heat.loop', dur: 5, loop: true, stereo: true, vol: 0.3,
      layers: [osc('sine', 110, undefined, 0.3, E(1, 0.01, L), { trem: { rate: 0.6, depth: 0.45 } }), osc('sine', 165.4, undefined, 0.2, E(1, 0.01, L), { trem: { rate: 0.45, depth: 0.45 } }),
        noise('pink', 0.3, E(1, 0.01, L), bp(300, 4), { trem: { rate: 0.25, depth: 0.45 } }), crackle(6, L, 0.3, bp(2500, 1))] }),
    A({ id: 'amb.lowGrav.loop', dur: 6, loop: true, stereo: true, vol: 0.3, send: 0.4,
      layers: [osc('sine', 146.8, undefined, 0.3, E(1, 0.01, L), { stack: [-7, 7], trem: { rate: 0.13, depth: 0.5 } }), osc('sine', 220, undefined, 0.25, E(1, 0.01, L), { stack: [-6, 6], trem: { rate: 0.21, depth: 0.6 } }),
        osc('sine', 329.6, undefined, 0.15, E(1, 0.01, L), { trem: { rate: 0.09, depth: 0.8 } }), noise('pink', 0.15, E(1, 0.01, L), bp(1200, 1), { trem: { rate: 0.1, depth: 0.7 } })] }),
    A({ id: 'amb.fog.loop', dur: 6, loop: true, stereo: true, vol: 0.35,
      layers: [noise('brown', 0.7, E(1, 0.01, L), lp(350)), noise('pink', 0.3, E(1, 0.01, L), bp(800, 0.5), { trem: { rate: 0.12, depth: 0.6 } })] }),
    A({ id: 'amb.eclipse.loop', dur: 6, loop: true, stereo: true, vol: 0.35, voidSend: 0.3,
      layers: [osc('sawtooth', 36.7, undefined, 0.4, E(1, 0.01, L), { stack: [-12, 0, 12], filter: lp(180) }), formant(73.4, 'u', 0.2, E(1, 0.01, L), { stack: [-15, 15], vib: { rate: 0.2, cents: 20 } })] }),
    A({ id: 'amb.crystal.loop', dur: 6, loop: true, stereo: true, vol: 0.25, send: 0.5,
      layers: [osc('sine', 880, undefined, 0.15, E(1, 0.01, L), { stack: [-3, 3], trem: { rate: 0.15, depth: 0.45 } }), osc('sine', 1318.5, undefined, 0.1, E(1, 0.01, L), { trem: { rate: 0.23, depth: 0.45 } }),
        osc('sine', 1975.5, undefined, 0.07, E(1, 0.01, L), { trem: { rate: 0.31, depth: 0.45 } })] }),
    // one-shots
    A({ id: 'amb.thunderFar', dur: 5, stereo: true, vol: 0.55, send: 0.4, max: 1,
      layers: [noise('brown', 0.9, E(4, 0.15, 0.3), lp(420, 70, 4), { trem: { rate: 2.3, depth: 0.6 }, shape: 2 }), noise('white', 0.2, E(0.05, 0.002), lp(2500))] }),
    A({ id: 'amb.iceTick', dur: 0.4, vol: 0.25, send: 0.4, max: 2, layers: [crackle(120, 0.15, 0.6, hp(4500)), bell(3600, [1, 2.76], 0.3, E(0.2))] }),
    A({ id: 'amb.chime', dur: 3, stereo: true, vol: 0.25, send: 0.6, max: 2,
      layers: [bell(1760, [1, 1.47, 2.09, 2.56], 0.5, E(2.6), { spread: 0.01 }), bell(2637, [1, 1.47, 2.09], 0.3, E(2.2), { at: 0.3 })] }),
    A({ id: 'amb.bird', dur: 0.9, vol: 0.12, send: 0.5, max: 1,
      layers: [0, 0.12, 0.3].map((at) => osc('sine', 2600, 3700, 0.5, E(0.07, 0.005), { at, t: 0.06 })) }),
    A({ id: 'amb.twinkle', dur: 1.6, vol: 0.15, send: 0.7, max: 2, layers: [bell(3136, [1, 2.0, 3.0], 0.5, E(1.4)), bell(4186, [1, 2.0], 0.3, E(1.0), { at: 0.15 })] }),
    A({ id: 'amb.manaZap', dur: 0.8, vol: 0.3, send: 0.5, max: 1, layers: [crackle(300, 0.3, 0.7, hp(3000), { fade: 1 }), osc('sawtooth', 1800, 300, 0.2, E(0.15), { comb: { ms: 3, fb: 0.7 } })] }),
    A({ id: 'amb.riftGroan', dur: 4, stereo: true, vol: 0.4, voidSend: 0.6, max: 1,
      layers: [osc('sawtooth', 41, 33, 0.5, swell(1.6, 2), { stack: [-30, 0, 30], filter: lp(250) }), fm(60, 1.41, 3, 0.3, swell(1.5, 2), { f1: 40 })] }),
    A({ id: 'amb.stoneCreak', dur: 1.5, vol: 0.2, send: 0.6, max: 1, layers: [noise('brown', 0.7, E(1, 0.2), bp(220, 6, 180, 1), { trem: { rate: 14, depth: 0.7 } })] }),
    A({ id: 'amb.gust', dur: 4, stereo: true, vol: 0.35, max: 2, layers: [whoosh(250, 1400, 0.8, 3.5, { q: 0.9, rise: 0.45 }), whoosh(900, 3000, 0.3, 3, { q: 3, at: 0.4 })] }),
    A({ id: 'poi.sealHum', dur: 3.5, stereo: true, vol: 0.35, send: 0.5, max: 1,
      layers: [osc('sine', 73.4, undefined, 0.6, swell(1.2, 2)), formant(110, 'o', 0.25, swell(1.2, 2), { stack: [-6, 0, 6] }), osc('sine', 293.7, undefined, 0.1, swell(1, 1.8))] }),
    A({ id: 'poi.springWater', dur: 2.5, stereo: true, vol: 0.3, send: 0.3, max: 1,
      layers: [bubbles(18, 2, 400, 1600, 0.45, { rise: 2.2 }), noise('pink', 0.4, E(2, 0.3), bp(1100, 0.8))] }),
  ];
}

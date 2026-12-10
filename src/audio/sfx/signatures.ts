// Signature sounds for evolutions / fusions, plus the parametric fallback that derives a plausible sound for ANY
// element pair (so no spell is ever silent).

import type { ElementId } from '../../data/elements';
import { E, bell, bp, bubbles, crackle, grains, hp, lp, noise, osc, scaleLayers, swell, thump, whoosh, type Layer, type Recipe } from '../synth/layers';
import { PALETTES } from './elements';

const pal = PALETTES;

export function signatureRecipes(): Recipe[] {
  return [
    // --- fusions ---
    { id: 'sig.infernoTornado.loop', dur: 4, loop: true, stereo: true, bus: 'sfx', vol: 0.8, send: 0.25, prio: 3, max: 2, group: 'sig',
      layers: [
        ...scaleLayers(pal.fire.loop(), 0.8),
        noise('pink', 0.8, E(5, 0.01, 5), bp(380, 0.9, 520, 4), { trem: { rate: 1.6, depth: 0.55 } }),
        noise('brown', 0.9, E(5, 0.01, 5), lp(260), { shape: 4, trem: { rate: 0.9, depth: 0.4 } }),
        osc('sine', 760, undefined, 0.07, E(5, 0.01, 5), { vib: { rate: 0.7, cents: 120 } }),
      ] },
    { id: 'sig.infernoTornado.cast', dur: 1.6, stereo: true, vol: 0.9, send: 0.3, prio: 3, group: 'sig',
      layers: [whoosh(220, 2200, 0.9, 0.9, { color: 'brown', q: 0.9 }), ...scaleLayers(pal.fire.cast(0.6), 0.7, 0.3), ...scaleLayers(pal.wind.cast(0.6), 0.6, 0.1)] },

    { id: 'sig.stormDeluge.loop', dur: 4, loop: true, stereo: true, vol: 0.75, send: 0.25, prio: 3, max: 2, group: 'sig',
      layers: [
        noise('white', 0.6, E(5, 0.01, 5), hp(1800), { filter2: lp(9000) }),
        crackle(260, 5, 0.6, bp(3200, 0.6), { color: 'white' }),
        noise('pink', 0.4, E(5, 0.01, 5), lp(700), { trem: { rate: 0.3, depth: 0.4 } }),
        ...scaleLayers(pal.lightning.loop(), 0.35),
      ] },
    { id: 'sig.stormDeluge.cast', dur: 2.4, stereo: true, vol: 0.9, send: 0.4, prio: 3, group: 'sig',
      layers: [noise('brown', 0.9, E(2, 0.08, 0.1), lp(800, 120, 2), { shape: 2 }), ...scaleLayers(pal.water.cast(0.5), 0.6), ...scaleLayers(pal.lightning.cast(0.5), 0.7, 0.1)] },

    { id: 'sig.emSingularity.loop', dur: 4, loop: true, stereo: true, vol: 0.8, send: 0.2, voidSend: 0.3, prio: 3, max: 2, group: 'sig',
      layers: [
        osc('sawtooth', 50, undefined, 0.5, E(5, 0.01, 5), { stack: [-6, 6], filter: lp(700), trem: { rate: 25, depth: 0.25 } }),
        osc('sine', 36, undefined, 0.9, E(5, 0.01, 5), { trem: { rate: 0.5, depth: 0.4 } }),
        crackle(120, 5, 0.5, hp(4500)),
        noise('pink', 0.35, E(5, 0.01, 5), bp(300, 2), { comb: { ms: 7, fb: 0.88 }, trem: { rate: 0.7, depth: 0.6 } }),
      ] },
    { id: 'sig.emSingularity.cast', dur: 1.6, stereo: true, vol: 0.9, send: 0.25, voidSend: 0.3, prio: 3, group: 'sig',
      layers: [...scaleLayers(pal.gravity.impact(0.5), 0.8), ...scaleLayers(pal.lightning.cast(0.4), 0.6, 0.28)] },

    { id: 'sig.thermalShock.loop', dur: 4, loop: true, stereo: true, vol: 0.75, send: 0.25, prio: 3, max: 2, group: 'sig',
      layers: [
        noise('white', 0.6, E(5, 0.01, 5), bp(4500, 0.7), { trem: { rate: 0.75, depth: 0.9 } }),
        grains(70, 5, 2500, 8500, 0.4, { gd: 0.03, env: E(5, 0.01, 5) }),
        crackle(40, 5, 0.4, bp(2800, 1)),
        noise('brown', 0.5, E(5, 0.01, 5), lp(350), { trem: { rate: 0.75, depth: 0.6 } }),
      ] },
    { id: 'sig.thermalShock.impact', dur: 1.4, vol: 0.9, send: 0.3, prio: 3, group: 'sig',
      layers: [noise('white', 0.9, E(0.9, 0.004), hp(2500, 5000, 0.6)), noise('white', 1, E(0.03, 0.0008), hp(2500), { shape: 4, at: 0.05 }),
        grains(30, 0.4, 2500, 9000, 0.5, { gd: 0.02, at: 0.05 }), thump(120, 45, 0.7, 0.35)] },

    // --- evolutions ---
    { id: 'sig.hellfire.fall', dur: 1.3, stereo: true, vol: 0.85, send: 0.2, prio: 3, group: 'sig',
      layers: [whoosh(260, 1400, 0.9, 1.1, { color: 'brown', q: 0.8, rise: 0.9 }), osc('sawtooth', 900, 140, 0.2, swell(1.05, 0.1), { filter: lp(1600), vib: { rate: 7, cents: 25 } }), crackle(60, 1.1, 0.4, bp(2800, 1))] },
    { id: 'sig.hellfire.impact', dur: 3, stereo: true, vol: 1, send: 0.45, prio: 4, group: 'sig',
      layers: [...scaleLayers(pal.fire.impact(1), 1), ...scaleLayers(pal.earth.impact(0.8), 0.6), thump(60, 24, 1, 1.2)] },
    { id: 'sig.hellfire.loop', dur: 4, loop: true, stereo: true, vol: 0.6, send: 0.2, prio: 2, max: 2, group: 'sig',
      layers: [...scaleLayers(pal.fire.loop(), 0.9, 0, 0.8), noise('brown', 0.5, E(5, 0.01, 5), lp(180), { trem: { rate: 0.4, depth: 0.4 } })] },

    { id: 'sig.thunderstorm.loop', dur: 5, loop: true, stereo: true, vol: 0.7, send: 0.35, prio: 3, max: 1, group: 'sig',
      layers: [noise('brown', 0.9, E(6, 0.01, 6), lp(260), { trem: { rate: 0.2, depth: 0.45 }, shape: 2 }),
        noise('pink', 0.3, E(6, 0.01, 6), lp(900), { trem: { rate: 0.4, depth: 0.4 } }), crackle(20, 6, 0.3, hp(5000))] },
    { id: 'sig.thunderstorm.strike', dur: 3.2, stereo: true, vol: 1, send: 0.45, prio: 4, max: 4, gap: 0.05, group: 'sig',
      layers: [...scaleLayers(pal.lightning.impact(1), 1), noise('brown', 0.8, E(2.8, 0.2, 0.2), lp(400, 80, 2.8), { at: 0.25, trem: { rate: 3, depth: 0.5 } })] },

    { id: 'sig.absoluteZero.nova', dur: 3, stereo: true, vol: 1, send: 0.5, prio: 4, group: 'sig',
      layers: [thump(90, 28, 1, 0.9), noise('white', 0.7, swell(0.15, 0.9), hp(3000, 9000, 1)),
        ...scaleLayers(pal.ice.impact(1), 0.9, 0.12), bell(660, [1, 1.47, 2.09, 2.56, 3.8, 5.1], 0.45, E(2.6), { spread: 0.012 }),
        grains(60, 2.2, 3000, 10000, 0.35, { gd: 0.05, spread: 0.8, fall: 1 })] },
  ];
}

/** Generic parametric fallback for any element pair & action. Both palettes at 0.65, offset 30 ms, plus "fusion glue":
 *  a two-tone interval derived from the pair (so every pair has its own pitch identity) and a shared sub. */
export function pairRecipe(a: ElementId, b: ElementId, action: 'cast' | 'impact' | 'loop'): Recipe {
  const pa = pal[a], pb = pal[b];
  const ia = ELEMENT_PITCH[a], ib = ELEMENT_PITCH[b];
  const id = `pair.${a}+${b}.${action}`;
  if (action === 'loop') {
    return { id, dur: 4, loop: true, stereo: true, vol: 0.7, send: 0.25, prio: 3, max: 2, group: 'pair',
      layers: [...scaleLayers(pa.loop(), 0.6), ...scaleLayers(pb.loop(), 0.6, 0, 0.94),
        osc('sine', ia, undefined, 0.08, E(5, 0.01, 5), { stack: [-5, 5] }), osc('sine', ib, undefined, 0.08, E(5, 0.01, 5))] };
  }
  if (action === 'cast') {
    return { id, dur: Math.max(pa.castDur, pb.castDur) + 0.3, stereo: true, vol: 0.85, send: 0.25, prio: 3, max: 3, gap: 0.05, group: 'pair',
      layers: [...scaleLayers(pa.cast(0.5), 0.65), ...scaleLayers(pb.cast(0.5), 0.65, 0.03), bell(ia, [1, 2], 0.18, E(0.5)), bell(ib, [1, 2], 0.18, E(0.5), { at: 0.05 })] };
  }
  return { id, dur: Math.max(pa.impactDur, pb.impactDur) + 0.6, stereo: true, vol: 0.95, send: 0.35, prio: 3, max: 3, gap: 0.05, group: 'pair',
    layers: [...scaleLayers(pa.impact(0.7), 0.65), ...scaleLayers(pb.impact(0.7), 0.65, 0.03),
      osc('sine', ia / 2, undefined, 0.2, E(1.2, 0.05)), osc('sine', ib / 2, undefined, 0.2, E(1.2, 0.05)), thump(80, 30, 0.8, 0.7)] };
}

/** A pitch identity per element (Hz) used by the pair glue tones and the fusion jingles. D-centred. */
export const ELEMENT_PITCH: Record<ElementId, number> = {
  fire: 293.7, water: 329.6, ice: 440, lightning: 493.9, poison: 349.2, wind: 392, earth: 220, light: 587.3, dark: 174.6, gravity: 146.8,
};

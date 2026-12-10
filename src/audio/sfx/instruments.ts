// Music instrument samples (rendered offline at a few root pitches, repitched by playbackRate within ±3 semitones).

import { E, bell, bp, fm, formant, hp, lp, noise, osc, pluck, swell, thump, type Recipe } from '../synth/layers';

export const mtof = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export const INSTRUMENT_ROOTS: Record<string, number[]> = {
  harp: [45, 51, 57, 63, 69, 75, 81],
  bell: [69, 75, 81, 87],
  str: [45, 51, 57, 63, 69],
  choir: [50, 56, 62, 68],
  bass: [33, 39, 45],
};

export function instrumentRecipes(): Recipe[] {
  const R: Recipe[] = [];
  const M = (r: Recipe): Recipe => ({ bus: 'music', prio: 0, max: 64, variants: 1, ...r });
  for (const m of INSTRUMENT_ROOTS.harp) {
    const f = mtof(m);
    R.push(M({ id: `mus.harp.${m}`, dur: 2.6, variants: 2,
      layers: [pluck(f, 0.8, E(2.5, 0.001), 0.9975, { bright: 0.45 }), osc('sine', f, undefined, 0.18, E(1.6, 0.004)), osc('triangle', f * 2, undefined, 0.05, E(0.5, 0.002))] }));
  }
  for (const m of INSTRUMENT_ROOTS.bell) {
    const f = mtof(m);
    R.push(M({ id: `mus.bell.${m}`, dur: 3.5,
      layers: [fm(f, 3.5, 2.2, 0.45, E(2.6, 0.002), { index1: 0.1, it: 1.5 }), bell(f, [1, 2.0, 3.01, 4.2], 0.35, E(3.2))] }));
  }
  for (const m of INSTRUMENT_ROOTS.str) {
    const f = mtof(m);
    R.push(M({ id: `mus.str.${m}`, dur: 0.5,
      layers: [osc('sawtooth', f, undefined, 0.6, E(0.28, 0.018), { stack: [-9, 0, 9], filter: lp(2400, 900, 0.3), vib: { rate: 5.5, cents: 6 } }), noise('pink', 0.08, E(0.05, 0.005), bp(3000, 1))] }));
  }
  for (const m of INSTRUMENT_ROOTS.choir) {
    const f = mtof(m);
    R.push(M({ id: `mus.choir.${m}`, dur: 4.2, stereo: true,
      layers: [formant(f, 'a', 0.5, swell(0.7, 1.4, 1.6), { stack: [-10, -3, 4, 11], vib: { rate: 4.8, cents: 10 }, pan: -0.3 }),
        formant(f, 'o', 0.35, swell(0.8, 1.4, 1.5), { stack: [-6, 6], vib: { rate: 5.3, cents: 12 }, pan: 0.3 })] }));
  }
  for (const m of INSTRUMENT_ROOTS.bass) {
    const f = mtof(m);
    R.push(M({ id: `mus.bass.${m}`, dur: 1.6, layers: [osc('sine', f, undefined, 0.8, E(1.4, 0.01)), osc('triangle', f, undefined, 0.3, E(0.8, 0.01), { filter: lp(500) })] }));
  }
  R.push(M({ id: 'mus.frame', dur: 0.4, variants: 3, layers: [thump(190, 95, 0.7, 0.22), noise('pink', 0.5, E(0.07, 0.001), bp(900, 1.2)), noise('white', 0.2, E(0.02), hp(3000))] }));
  R.push(M({ id: 'mus.taiko', dur: 1.2, variants: 3, layers: [thump(95, 44, 1, 0.75), noise('brown', 0.6, E(0.4, 0.002), lp(450)), noise('pink', 0.4, E(0.05, 0.001), bp(220, 1.5))] }));
  R.push(M({ id: 'mus.shaker', dur: 0.12, variants: 4, layers: [noise('white', 0.6, E(0.06, 0.012), hp(5000), { filter2: bp(8000, 0.8) })] }));
  R.push(M({ id: 'mus.rim', dur: 0.2, variants: 3, layers: [noise('white', 0.6, E(0.03, 0.0008), bp(2200, 3)), osc('triangle', 820, 700, 0.3, E(0.05, 0.001))] }));
  return R;
}

/** Pick the nearest rendered root for MIDI note m → [soundId, playbackRate]. */
export function instrumentNote(kind: string, m: number): { id: string; rate: number } {
  const roots = INSTRUMENT_ROOTS[kind];
  let best = roots[0];
  for (const r of roots) if (Math.abs(r - m) < Math.abs(best - m)) best = r;
  return { id: `mus.${kind}.${best}`, rate: Math.pow(2, (m - best) / 12) };
}

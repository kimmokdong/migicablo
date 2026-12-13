// Per-element sound palettes. Each element provides layer stacks for: cast, impact, hit (tiny, aggregated), loop
// (seamless zone/beam/vortex bed) and status-apply. `s` (0..1) is the size/tier: bigger = lower, longer, more layers.
//
//  fire      roar (shaped brown noise) + crackle + low thump
//  water     splash (bright noise transient) + liquid bubbles + wash
//  ice       glassy crack + granular shatter + cold high shimmer (inharmonic bells)
//  lightning sharp snap transient + sizzle crackle + comb "zap" + thunder tail
//  poison    wet hiss + low gloopy bubbles + splat
//  wind      airy band-passed whoosh + flutter (tremolo) + whistle
//  earth     rock crack + rumble + debris crackle
//  light     pure harmonic bell chord + shimmer + beam hum
//  dark      reversed-like swell + detuned saw growl + whisper
//  gravity   sub drop + comb-glide warble ("time-stretch") + implosion "thoop"

import type { ElementId } from '../../data/elements';
import {
  E, bell, bp, bubbles, crackle, fm, formant, grains, hp, lp, noise, osc, swell, thump, whoosh, type Layer,
} from '../synth/layers';

export interface Palette {
  cast(s: number): Layer[];
  impact(s: number): Layer[];
  hit(): Layer[];
  loop(): Layer[];
  status(): Layer[];
  castDur: number; impactDur: number;
}

const P = (s: number): number => 1 - 0.28 * s;   // pitch multiplier
const D = (s: number): number => 1 + 0.75 * s;   // duration multiplier

export const PALETTES: Record<ElementId, Palette> = {
  fire: {
    castDur: 0.8, impactDur: 1.6,
    cast: (s) => [
      whoosh(280 * P(s), 1900 * P(s), 0.7, 0.4 * D(s), { color: 'brown', q: 1.1 }),
      fm(170 * P(s), 1.5, 4, 0.45, E(0.16, 0.004), { at: 0.22 * D(s), index1: 0, f1: 90 }),
      crackle(70, 0.55 * D(s), 0.55, bp(2600, 1.1), { at: 0.15, fade: 1 }),
      thump(95 * P(s), 55, 0.5, 0.4 * D(s), { at: 0.22 * D(s) }),
    ],
    impact: (s) => [
      noise('white', 0.6, E(0.22 * D(s), 0.002), lp(7000, 500, 0.3)),
      noise('brown', 1, E(0.95 * D(s), 0.015, 0.05), bp(240 * P(s), 0.7, 110, 1), { shape: 3 }),
      thump(150 * P(s), 42, 0.95, 0.42 * D(s)),
      crackle(85, 1.3 * D(s), 0.6, bp(3000, 0.9), { at: 0.04, fade: 1.5 }),
      ...(s > 0.4 ? [noise('pink', 0.5, E(1.4 * D(s), 0.05, 0.1), lp(900, 200, 1.4), { shape: 2 })] : []),
    ],
    hit: () => [
      noise('pink', 0.6, E(0.08), bp(1700, 1.2)),
      crackle(140, 0.13, 0.55, bp(3200, 1)),
      thump(210, 95, 0.4, 0.06),
    ],
    loop: () => [
      noise('brown', 0.9, E(3, 0.01, 3), lp(520), { trem: { rate: 3.1, depth: 0.25 }, shape: 2 }),
      noise('pink', 0.45, E(3, 0.01, 3), bp(950, 0.9), { trem: { rate: 7.3, depth: 0.35 } }),
      crackle(36, 3.6, 0.6, bp(2800, 1)),
    ],
    status: () => [noise('pink', 0.6, E(0.18, 0.02), bp(1200, 1.2, 2600, 0.15)), crackle(60, 0.2, 0.5, bp(3000, 1))],
  },

  water: {
    castDur: 0.7, impactDur: 1.5,
    cast: (s) => [
      whoosh(550 * P(s), 2100 * P(s), 0.6, 0.38 * D(s), { q: 1.3 }),
      bubbles(9, 0.35 * D(s), 380 * P(s), 1300 * P(s), 0.45, { at: 0.12, rise: 2.1 }),
      noise('white', 0.25, E(0.25, 0.08), bp(3500, 2)),
    ],
    impact: (s) => [
      noise('white', 0.85, E(0.32 * D(s), 0.004), bp(3200, 0.8, 1400, 0.3), { filter2: hp(900) }),
      noise('pink', 0.75, E(1.15 * D(s), 0.06, 0.05), lp(1900, 520, 1.2)),
      bubbles(20, 0.9 * D(s), 300 * P(s), 1500 * P(s), 0.45, { at: 0.06, rise: 2.2 }),
      thump(115 * P(s), 62, 0.45, 0.22 * D(s)),
    ],
    hit: () => [noise('white', 0.6, E(0.07, 0.002), bp(2600, 2)), bubbles(2, 0.05, 600, 1100, 0.5)],
    loop: () => [
      noise('pink', 0.7, E(3.2, 0.01, 3.2), bp(720, 0.6), { trem: { rate: 0.42, depth: 0.6 } }),
      bubbles(34, 3.5, 260, 1300, 0.4, { env: E(3.5, 0.01, 3.5), rise: 2 }),
      noise('white', 0.25, E(3.2, 0.01, 3.2), hp(3200), { trem: { rate: 0.27, depth: 0.7 } }),
    ],
    status: () => [bubbles(5, 0.15, 500, 1400, 0.6), noise('white', 0.3, E(0.1), bp(3000, 2))],
  },

  ice: {
    castDur: 0.6, impactDur: 1.6,
    cast: (s) => [
      // 32 kHz 렌더에서 피치 변형을 포함해 최상단 배음이 16 kHz 이내에 머물도록 한다.
      bell(1800 * P(s), [1, 2.76, 5.4, 7.8], 0.55, E(0.5 * D(s), 0.002)),
      noise('white', 0.4, E(0.3 * D(s), 0.04), hp(6200)),
      grains(10, 0.24 * D(s), 3000 * P(s), 7600, 0.45, { gd: 0.025 }),
    ],
    impact: (s) => [
      noise('white', 1, E(0.035, 0.0008), hp(2400), { shape: 4 }),
      grains(42, 0.42 * D(s), 2500 * P(s), 9000, 0.55, { gd: 0.02, fall: 1.2, wave: 'triangle' }),
      bell(1300 * P(s), [1, 1.47, 2.09, 2.56, 3.8], 0.5, E(1.0 * D(s), 0.002), { spread: 0.01 }),
      noise('white', 0.3, E(1.3 * D(s), 0.1), hp(7200), { at: 0.05 }),
      ...(s > 0.4 ? [thump(110 * P(s), 50, 0.5, 0.35)] : []),
    ],
    hit: () => [bell(2600, [1, 2.76], 0.5, E(0.1)), noise('white', 0.6, E(0.02, 0.0008), hp(5000))],
    loop: () => [
      grains(60, 3.4, 3000, 8200, 0.45, { gd: 0.06, env: E(3.4, 0.01, 3.4) }),
      noise('white', 0.3, E(3.2, 0.01, 3.2), hp(8000), { trem: { rate: 0.6, depth: 0.5 } }),
      osc('sine', 1320, undefined, 0.15, E(3.2, 0.01, 3.2), { stack: [-6, 6], trem: { rate: 0.9, depth: 0.6 } }),
    ],
    status: () => [noise('white', 0.6, E(0.06, 0.001), hp(3000), { shape: 3 }), grains(8, 0.12, 4000, 9000, 0.5, { gd: 0.015 })],
  },

  lightning: {
    castDur: 0.5, impactDur: 2.6,
    cast: (s) => [
      noise('white', 1, E(0.016, 0.0005), hp(3000), { shape: 6 }),
      crackle(320, 0.26 * D(s), 0.7, hp(3500), { fade: 1 }),
      osc('sawtooth', 2600 * P(s), 380, 0.35, E(0.13, 0.001), { comb: { ms: 3, fb: 0.7 } }),
    ],
    impact: (s) => [
      noise('white', 1.2, E(0.012, 0.0004), hp(2000), { shape: 8 }),
      crackle(420, 0.42 * D(s), 0.7, bp(4500, 0.8), { fade: 1.4 }),
      osc('sawtooth', 2400 * P(s), 300, 0.35, E(0.12, 0.001), { comb: { ms: 2.6, fb: 0.75 } }),
      noise('brown', 0.9, E(2.1 * D(s), 0.04, 0.1), lp(950, 120, 2), { at: 0.08, shape: 2 }),
      thump(70 * P(s), 34, 0.8, 0.6 * D(s), { at: 0.05 }),
    ],
    hit: () => [noise('white', 0.9, E(0.012, 0.0005), hp(4200), { shape: 5 }), crackle(300, 0.07, 0.6, hp(4000))],
    loop: () => [
      osc('sawtooth', 60, undefined, 0.5, E(3, 0.01, 3), { stack: [-8, 8], filter: lp(900), trem: { rate: 0.8, depth: 0.3 } }),
      osc('square', 240, undefined, 0.12, E(3, 0.01, 3), { filter: bp(1800, 3), trem: { rate: 11, depth: 0.5 } }),
      crackle(85, 3.5, 0.55, bp(5000, 0.8)),
    ],
    status: () => [crackle(260, 0.12, 0.7, hp(4000)), osc('sawtooth', 1800, 900, 0.25, E(0.08), { comb: { ms: 2, fb: 0.6 } })],
  },

  poison: {
    castDur: 0.6, impactDur: 1.3,
    cast: (s) => [
      noise('white', 0.6, E(0.38 * D(s), 0.08), bp(5200, 0.8)),
      bubbles(11, 0.36 * D(s), 170 * P(s), 650 * P(s), 0.6, { rise: 1.5, bd: 0.08 }),
      fm(95 * P(s), 2.01, 3, 0.25, E(0.3, 0.02), { trem: { rate: 14, depth: 0.7 } }),
    ],
    impact: (s) => [
      noise('white', 0.6, E(0.65 * D(s), 0.01), hp(3000)),
      bubbles(26, 0.8 * D(s), 140 * P(s), 600 * P(s), 0.7, { rise: 1.5, bd: 0.09, at: 0.03 }),
      noise('brown', 0.8, E(0.16, 0.003), lp(800)),
      thump(165 * P(s), 70, 0.5, 0.18 * D(s)),
      crackle(60, 0.6 * D(s), 0.35, bp(1500, 3)),
    ],
    hit: () => [bubbles(3, 0.05, 200, 520, 0.65, { rise: 1.5 }), noise('white', 0.45, E(0.05), bp(4200, 1.5))],
    loop: () => [
      bubbles(44, 3.5, 120, 520, 0.6, { env: E(3.5, 0.01, 3.5), rise: 1.5, bd: 0.1 }),
      noise('white', 0.3, E(3.2, 0.01, 3.2), bp(6000, 1), { trem: { rate: 0.5, depth: 0.6 } }),
      noise('brown', 0.5, E(3.2, 0.01, 3.2), lp(300), { trem: { rate: 3, depth: 0.5 } }),
    ],
    status: () => [noise('white', 0.5, E(0.2, 0.03), bp(5000, 1)), bubbles(4, 0.15, 180, 450, 0.6, { rise: 1.4 })],
  },

  wind: {
    castDur: 0.6, impactDur: 1.2,
    cast: (s) => [
      whoosh(480 * P(s), 3100 * P(s), 0.8, 0.36 * D(s), { q: 2 }),
      whoosh(1400 * P(s), 5200 * P(s), 0.35, 0.3 * D(s), { color: 'white', q: 3, at: 0.05 }),
      noise('pink', 0.4, E(0.3, 0.05), bp(1500, 1.5), { trem: { rate: 22, depth: 0.8 } }),
    ],
    impact: (s) => [
      whoosh(2600 * P(s), 380 * P(s), 0.9, 0.75 * D(s), { q: 1.5, rise: 0.3 }),
      osc('sine', 1500 * P(s), 880, 0.18, E(0.6, 0.06), { vib: { rate: 6, cents: 30 } }),
      noise('pink', 0.5, E(0.5, 0.02), bp(1200, 1), { trem: { rate: 18, depth: 0.8 } }),
      thump(100 * P(s), 60, 0.35, 0.2 * D(s)),
    ],
    hit: () => [noise('pink', 0.8, E(0.06, 0.008), bp(2200, 3)), noise('white', 0.3, E(0.04, 0.01), hp(6000))],
    loop: () => [
      noise('pink', 0.8, E(3.2, 0.01, 3.2), bp(420, 0.8), { trem: { rate: 0.7, depth: 0.5 } }),
      noise('pink', 0.45, E(3.2, 0.01, 3.2), bp(1500, 3), { trem: { rate: 1.3, depth: 0.6 } }),
      osc('sine', 900, undefined, 0.08, E(3.2, 0.01, 3.2), { vib: { rate: 0.6, cents: 80 } }),
    ],
    status: () => [whoosh(600, 2400, 0.6, 0.25, { q: 2 })],
  },

  earth: {
    castDur: 0.6, impactDur: 1.5,
    cast: (s) => [
      noise('brown', 0.9, E(0.3 * D(s), 0.01), bp(300 * P(s), 1), { shape: 4 }),
      crackle(55, 0.32 * D(s), 0.6, lp(1500)),
      thump(92 * P(s), 50, 0.6, 0.28 * D(s)),
    ],
    impact: (s) => [
      noise('white', 0.9, E(0.05, 0.001), bp(1800, 0.7), { shape: 3 }),
      noise('brown', 1, E(1.0 * D(s), 0.02, 0.05), lp(200 * P(s))),
      crackle(42, 0.95 * D(s), 0.65, bp(2500, 0.8), { at: 0.08, fade: 1.2 }),
      thump(125 * P(s), 34, 1, 0.5 * D(s)),
    ],
    hit: () => [thump(180, 80, 0.6, 0.05), noise('pink', 0.55, E(0.04), bp(900, 1), { shape: 2 })],
    loop: () => [
      noise('brown', 0.9, E(3.2, 0.01, 3.2), lp(130), { trem: { rate: 0.3, depth: 0.5 } }),
      crackle(16, 3.5, 0.5, bp(1200, 0.8)),
      osc('sine', 41, undefined, 0.5, E(3.2, 0.01, 3.2), { trem: { rate: 0.45, depth: 0.5 } }),
    ],
    status: () => [noise('brown', 0.7, E(0.12), bp(400, 1), { shape: 3 }), crackle(40, 0.12, 0.5, lp(1500))],
  },

  light: {
    castDur: 0.9, impactDur: 1.9,
    cast: (s) => [
      bell(880 * P(s), [1, 2, 3, 4.2], 0.45, E(0.8 * D(s))),
      bell(1108.7 * P(s), [1, 2, 3], 0.32, E(0.7 * D(s)), { at: 0.04 }),
      bell(1318.5 * P(s), [1, 2, 3], 0.3, E(0.7 * D(s)), { at: 0.08 }),
      grains(16, 0.4, 4000, 9500, 0.3, { gd: 0.04 }),
      noise('white', 0.18, E(0.4, 0.15), hp(7000)),
    ],
    impact: (s) => [
      osc('sine', 660 * P(s), undefined, 0.35, E(1.4 * D(s), 0.01), { stack: [-3, 3] }),
      osc('sine', 990 * P(s), undefined, 0.25, E(1.2 * D(s), 0.01), { stack: [-3, 3] }),
      osc('sine', 1320 * P(s), undefined, 0.22, E(1.0 * D(s), 0.01)),
      bell(1760 * P(s), [1, 2, 3, 4], 0.35, E(0.9 * D(s))),
      grains(32, 1.0 * D(s), 4000, 10000, 0.35, { gd: 0.05, fall: 1 }),
      noise('white', 0.35, E(0.7 * D(s), 0.02), hp(6000, 9000, 0.6)),
      thump(210 * P(s), 100, 0.4, 0.18),
    ],
    hit: () => [bell(2093, [1, 2, 3], 0.55, E(0.12)), noise('white', 0.15, E(0.03), hp(8000))],
    loop: () => [
      osc('sine', 440, undefined, 0.35, E(3, 0.01, 3), { stack: [-4, 4], trem: { rate: 6, depth: 0.15 } }),
      osc('sine', 660, undefined, 0.22, E(3, 0.01, 3), { stack: [-3, 3] }),
      osc('triangle', 220, undefined, 0.25, E(3, 0.01, 3), { filter: lp(1200) }),
      noise('white', 0.04, E(3, 0.01, 3), hp(6000), { trem: { rate: 0.5, depth: 0.5 } }),
    ],
    status: () => [bell(1568, [1, 2, 3], 0.5, E(0.3)), grains(6, 0.15, 5000, 9000, 0.4)],
  },

  dark: {
    castDur: 0.8, impactDur: 1.8,
    cast: (s) => [
      osc('sawtooth', 110 * P(s), undefined, 0.5, swell(0.42 * D(s), 0.1), { stack: [-25, -10, 10, 25], filter: lp(300, 2200, 0.42 * D(s)) }),
      noise('pink', 0.4, swell(0.4 * D(s), 0.08), bp(900, 2, 2400, 0.4)),
      fm(150 * P(s), 1.41, 5, 0.45, E(0.35, 0.003), { at: 0.42 * D(s), f1: 60 }),
    ],
    impact: (s) => [
      noise('pink', 0.45, swell(0.22, 0.06), bp(600, 2, 2400, 0.22)),
      osc('sawtooth', 55 * P(s), 44, 0.7, E(1.1 * D(s), 0.01, 0.05), { at: 0.2, stack: [-30, 0, 30], filter: lp(650, 150, 1), shape: 3 }),
      fm(210 * P(s), 1.41, 6, 0.6, E(0.5 * D(s), 0.003), { at: 0.2, f1: 58, index1: 1 }),
      noise('white', 0.25, E(0.9, 0.05), bp(3000, 5), { at: 0.25, trem: { rate: 9, depth: 0.7 } }),
      thump(90 * P(s), 38, 0.6, 0.45 * D(s), { at: 0.2 }),
    ],
    hit: () => [fm(150, 1.41, 3, 0.6, E(0.08), { f1: 80 }), noise('pink', 0.4, swell(0.03, 0.03), bp(600, 2))],
    loop: () => [
      osc('sawtooth', 55, undefined, 0.55, E(3.2, 0.01, 3.2), { stack: [-20, 0, 20], filter: lp(420), trem: { rate: 0.2, depth: 0.4 } }),
      formant(110, 'u', 0.35, E(3.2, 0.01, 3.2), { stack: [-12, 0, 12], vib: { rate: 0.3, cents: 15 } }),
      noise('white', 0.18, E(3.2, 0.01, 3.2), bp(2000, 6), { trem: { rate: 0.33, depth: 0.8 } }),
    ],
    status: () => [noise('pink', 0.6, swell(0.2, 0.05), bp(700, 3, 1500, 0.2)), fm(120, 1.41, 3, 0.3, E(0.2), { at: 0.15 })],
  },

  gravity: {
    castDur: 0.7, impactDur: 1.6,
    cast: (s) => [
      thump(170 * P(s), 34, 0.9, 0.52 * D(s)),
      osc('triangle', 420 * P(s), 160, 0.3, E(0.42 * D(s), 0.01), { comb: { ms: 4, ms1: 13, fb: 0.82 } }),
      whoosh(3200 * P(s), 300, 0.45, 0.32 * D(s), { rise: 0.8 }),
    ],
    impact: (s) => [
      noise('pink', 0.75, swell(0.26 * D(s), 0.04), bp(2200, 1.5, 150, 0.26 * D(s))),
      thump(82 * P(s), 27, 1.2, 0.85 * D(s), { at: 0.26 * D(s) }),
      osc('sawtooth', 200 * P(s), 70, 0.25, E(0.6 * D(s), 0.01), { at: 0.26, vib: { rate: 9, cents: 60 }, comb: { ms: 6, ms1: 15, fb: 0.8 }, filter: lp(1400) }),
      noise('brown', 0.7, E(1.2 * D(s), 0.02), lp(150), { at: 0.26 }),
    ],
    hit: () => [thump(125, 50, 0.7, 0.07), noise('pink', 0.4, E(0.03), bp(400, 1))],
    loop: () => [
      osc('sine', 42, undefined, 0.7, E(3.2, 0.01, 3.2), { trem: { rate: 0.5, depth: 0.5 } }),
      osc('sine', 63, undefined, 0.3, E(3.2, 0.01, 3.2)),
      noise('pink', 0.4, E(3.2, 0.01, 3.2), bp(320, 1.5), { comb: { ms: 8, fb: 0.85 }, trem: { rate: 0.8, depth: 0.6 } }),
      noise('brown', 0.5, E(3.2, 0.01, 3.2), lp(100)),
    ],
    status: () => [thump(140, 45, 0.7, 0.18), osc('triangle', 300, 120, 0.2, E(0.2), { comb: { ms: 5, ms1: 12, fb: 0.7 } })],
  },
};

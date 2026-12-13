// Combat feedback, reactions, player, pickups, progression, POIs, boss, hostile attacks, environment and UI.

import {
  E, bell, bp, bubbles, crackle, fm, formant, grains, hp, lp, noise, osc, pluck, scaleLayers, swell, thump, whoosh, type Recipe,
} from '../synth/layers';
import { PALETTES } from './elements';

const pal = PALETTES;
// D major-ish / Lydian bright pitches for jingles (Hz)
const N = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

export function feedbackRecipes(): Recipe[] {
  const R: Recipe[] = [];
  const add = (r: Recipe): void => { R.push(r); };

  // ---- hit modifiers ----
  add({ id: 'hit.weak', dur: 0.25, vol: 0.45, prio: 2, max: 3, gap: 0.04, group: 'hitmod',
    layers: [bell(N(100), [1, 1.5, 2], 0.6, E(0.16)), noise('white', 0.3, E(0.02), hp(6000))] });
  add({ id: 'hit.resist', dur: 0.2, vol: 0.45, prio: 1, max: 3, gap: 0.04, group: 'hitmod',
    layers: [thump(150, 90, 0.8, 0.08), noise('brown', 0.6, E(0.06), lp(350))] });
  add({ id: 'hit.crit', dur: 0.45, vol: 0.6, send: 0.15, prio: 3, max: 3, gap: 0.05, group: 'hitmod',
    layers: [noise('white', 1, E(0.015, 0.0005), hp(2500), { shape: 6 }), bell(N(93), [1, 2.4, 3.9], 0.5, E(0.3)), thump(120, 45, 0.8, 0.18)] });
  add({ id: 'hit.shield', dur: 0.35, vol: 0.45, prio: 2, max: 2, gap: 0.05, group: 'hitmod',
    layers: [bell(1250, [1, 2.32, 4.25, 6.63], 0.6, E(0.3)), noise('white', 0.5, E(0.01), bp(4000, 1))] });

  // ---- kill pops per material ----
  add({ id: 'kill.crystal', dur: 0.9, vol: 0.55, send: 0.2, prio: 2, max: 4, gap: 0.03, group: 'kill',
    layers: [noise('white', 0.8, E(0.03, 0.001), hp(3000), { shape: 3 }), grains(30, 0.35, 2800, 9500, 0.6, { gd: 0.018, fall: 1, wave: 'triangle' }),
      bell(1600, [1, 1.47, 2.09, 2.56], 0.4, E(0.7), { spread: 0.012 })] });
  add({ id: 'kill.stone', dur: 0.8, vol: 0.6, send: 0.15, prio: 2, max: 4, gap: 0.03, group: 'kill',
    layers: [thump(140, 55, 0.8, 0.2), crackle(70, 0.55, 0.7, bp(1500, 0.8), { fade: 1 }), noise('brown', 0.7, E(0.45, 0.005), lp(500))] });
  add({ id: 'kill.ethereal', dur: 0.7, vol: 0.5, send: 0.3, prio: 2, max: 4, gap: 0.03, group: 'kill',
    layers: [noise('white', 0.5, E(0.4, 0.01), bp(2500, 3, 7000, 0.4)), osc('sine', 600, 2200, 0.35, E(0.45, 0.005)), grains(10, 0.3, 3000, 7000, 0.3)] });
  add({ id: 'kill.void', dur: 0.6, vol: 0.6, voidSend: 0.35, prio: 2, max: 4, gap: 0.03, group: 'kill',
    layers: [noise('pink', 0.6, swell(0.1, 0.03), bp(900, 2, 160, 0.1)), osc('sine', 320, 55, 0.9, E(0.25, 0.003), { at: 0.1 }), thump(90, 40, 0.5, 0.2, { at: 0.1 })] });
  add({ id: 'kill.metal', dur: 1.2, vol: 0.5, send: 0.2, prio: 2, max: 4, gap: 0.03, group: 'kill',
    layers: [noise('white', 0.7, E(0.01, 0.0005), bp(3500, 1)), bell(420, [1, 2.32, 4.25, 6.63, 9.38], 0.7, E(0.9), { spread: 0.006 }), thump(160, 70, 0.4, 0.12)] });
  add({ id: 'death.elite', dur: 2, stereo: true, vol: 0.85, send: 0.4, prio: 4, max: 2, group: 'death',
    layers: [thump(90, 28, 1, 0.8), noise('white', 0.6, E(0.35, 0.002), lp(6000, 300, 0.4)), noise('brown', 0.8, E(1.4, 0.02), lp(400), { shape: 2 }),
      bell(N(62), [1, 2.76, 5.4], 0.35, E(1.6)), grains(40, 1, 1500, 8000, 0.35, { spread: 0.7, fall: 1 })] });
  add({ id: 'death.boss', dur: 5, stereo: true, vol: 1, send: 0.5, voidSend: 0.3, prio: 5, max: 1, group: 'death',
    layers: [thump(70, 20, 1, 2), noise('brown', 1, E(4.2, 0.05, 0.3), lp(600, 60, 4), { shape: 3 }), noise('white', 0.6, E(0.6, 0.002), lp(8000, 400, 0.6)),
      crackle(30, 3.5, 0.5, bp(1800, 0.7), { at: 0.2, fade: 1 }), bell(N(50), [1, 2.76, 5.4, 8.9], 0.4, E(4.5)), osc('sawtooth', 73.4, 55, 0.3, E(3.5, 0.3), { stack: [-15, 15], filter: lp(800, 150, 3.5) })] });

  // ---- reactions (each a distinct signature) ----
  add({ id: 'rx.conductiveSurge', dur: 1, stereo: true, vol: 0.75, send: 0.2, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [crackle(500, 0.7, 0.8, hp(3000), { fade: 1 }), osc('sawtooth', 120, 90, 0.4, E(0.6, 0.005), { comb: { ms: 4.2, fb: 0.8 }, filter: lp(4000), trem: { rate: 30, depth: 0.8 } }),
      noise('white', 1, E(0.012, 0.0005), hp(3000), { shape: 6 }), bubbles(6, 0.3, 600, 1400, 0.3)] });
  add({ id: 'rx.steamBurst', dur: 1.5, stereo: true, vol: 0.8, send: 0.3, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [noise('white', 1, E(1.2, 0.008), hp(1800, 4500, 1)), thump(110, 40, 0.9, 0.35), noise('brown', 0.6, E(0.2, 0.003), lp(900)), bubbles(10, 0.4, 400, 1200, 0.3)] });
  add({ id: 'rx.toxicDetonation', dur: 1.4, stereo: true, vol: 0.8, send: 0.25, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [noise('brown', 1, E(0.5, 0.003), lp(1200, 200, 0.5), { shape: 3 }), bubbles(30, 0.9, 140, 700, 0.6, { rise: 1.4, bd: 0.1 }), noise('white', 0.5, E(0.9, 0.02), bp(5000, 1)), thump(100, 38, 0.9, 0.4)] });
  add({ id: 'rx.shatter', dur: 1.3, stereo: true, vol: 0.8, send: 0.3, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [noise('white', 1, E(0.04, 0.0006), hp(2000), { shape: 5 }), grains(70, 0.7, 2000, 10000, 0.6, { gd: 0.02, fall: 1.2, spread: 0.8, wave: 'triangle' }),
      bell(980, [1, 1.47, 2.09, 2.56, 3.8], 0.4, E(1.1), { spread: 0.015 }), thump(130, 55, 0.6, 0.2)] });
  add({ id: 'rx.purgingFlare', dur: 1.8, stereo: true, vol: 0.75, send: 0.45, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [whoosh(800, 8000, 0.5, 0.5, { color: 'white', rise: 0.7 }), bell(N(74), [1, 2, 3, 4], 0.4, E(1.4), { at: 0.32 }), bell(N(78), [1, 2, 3], 0.3, E(1.3), { at: 0.34 }),
      bell(N(81), [1, 2, 3], 0.3, E(1.2), { at: 0.36 }), grains(30, 1, 5000, 11000, 0.35, { at: 0.32, fall: 1 })] });
  add({ id: 'rx.thermalCrack', dur: 1.3, stereo: true, vol: 0.8, send: 0.3, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [noise('white', 0.9, E(0.8, 0.004), hp(2500, 6000, 0.6)), noise('white', 1, E(0.03, 0.0008), hp(2200), { shape: 5, at: 0.06 }),
      grains(30, 0.4, 2500, 9000, 0.5, { at: 0.06, gd: 0.02 }), thump(120, 42, 0.8, 0.35)] });
  add({ id: 'rx.flashFreeze', dur: 1.1, vol: 0.65, send: 0.3, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [crackle(260, 0.5, 0.6, hp(4500)), bell(2200, [1, 2.76, 5.4], 0.5, E(0.9)),osc('sine', 3300, 1400, 0.2, E(0.6, 0.005)), noise('white', 0.3, swell(0.2, 0.5), hp(7000))] });
  add({ id: 'rx.gravitySlam', dur: 1.3, stereo: true, vol: 0.85, send: 0.25, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [noise('pink', 0.5, swell(0.12, 0.02), bp(2500, 1.5, 300, 0.12)), thump(95, 26, 1.2, 0.6, { at: 0.12 }), ...scaleLayers(pal.earth.impact(0.5), 0.6, 0.12)] });
  add({ id: 'rx.wildfire', dur: 1.2, stereo: true, vol: 0.7, send: 0.2, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [whoosh(400, 2600, 0.8, 0.7, { color: 'brown', q: 1 }), crackle(120, 1, 0.6, bp(3000, 1), { fade: 1 }), whoosh(900, 4000, 0.4, 0.5, { at: 0.1 })] });
  // 연쇄 반응은 한 타격보다 또렷하되 긴 시전음과 겹치지 않게 짧은 원소 레이어를 쓴다.
  const reaction = (id: string, dur: number, layers: Recipe['layers'], vol = 0.62, gap = 0.08): void =>
    add({ id: 'rx.' + id, dur, layers, vol, gap, send: 0.2, prio: 3, max: 2, variants: 2, group: 'reaction' });
  reaction('overload', 0.8, [
    ...pal.lightning.hit(), thump(180, 42, 1, 0.35, { at: 0.04 }), crackle(180, 0.45, 0.6, bp(1700, 1), { fade: 1 })]);
  reaction('crystalConduct', 0.72, [
    ...pal.lightning.hit(), bell(1450, [1, 2.76, 5.4], 0.6, E(0.6), { at: 0.025 }), ...scaleLayers(pal.ice.hit(), 0.5, 0.1)]);
  reaction('crushingSpire', 0.78, [
    ...pal.earth.hit(), crackle(90, 0.35, 0.85, bp(970, 1), { fade: 1 }), thump(120, 33, 1, 0.55, { at: 0.09 })]);
  reaction('mudRoot', 0.72, [
    ...pal.water.hit(), bubbles(10, 0.32, 100, 380, 0.8), ...scaleLayers(pal.earth.hit(), 1.2, 0.13)]);
  reaction('refraction', 0.87, [
    ...pal.ice.hit(), ...[74, 81, 90].map((n, i) => bell(N(n), [1, 2, 3], 0.4, E(0.6), { at: 0.045 * i }))]);
  reaction('curseDischarge', 0.86, [
    ...pal.dark.hit(), fm(360, 1.41, 5, 0.45, E(0.6), { f1: 56 }), ...scaleLayers(pal.lightning.hit(), 1, 0.11)]);
  reaction('windChill', 0.66, [
    whoosh(800, 6000, 0.65, 0.42, { rise: 0.35 }), ...scaleLayers(pal.ice.status(), 0.7, 0.12)], 0.51);
  reaction('corrosiveSpread', 0.82, [
    ...pal.water.hit(), bubbles(17, 0.48, 200, 950, 0.55), noise('white', 0.35, swell(0.12, 0.55), hp(3800))]);
  reaction('blight', 0.75, [
    ...pal.poison.hit(), formant(88, 'u', 0.52, swell(0.07, 0.55), { stack: [-7, 7] }), ...scaleLayers(pal.dark.hit(), 0.7, 0.08)]);
  reaction('magnetize', 0.8, [
    ...pal.gravity.hit(), osc('triangle', 700, 85, 0.4, E(0.58), { trem: { rate: 22, depth: 0.8 } }), ...scaleLayers(pal.lightning.hit(), 0.65, 0.18)]);
  reaction('evaporate', 0.38, [
    ...pal.water.status(), noise('white', 0.4, E(0.28, 0.018), bp(2200, 1, 5600, 0.22))], 0.37, 0.18);
  reaction('wardBreak', 0.9, [...pal.ice.hit(), bell(740, [1, 2.32, 4.25], 0.6, E(0.76)), thump(140, 55, 0.7, 0.34)]);
  reaction('barrierBreak', 0.74, [...pal.light.hit(), grains(20, 0.4, 1700, 6500, 0.6, { fall: 1 })]);
  add({ id: 'rx.generic', dur: 1.1, stereo: true, vol: 0.7, send: 0.3, prio: 3, max: 3, gap: 0.06, group: 'reaction',
    layers: [thump(110, 40, 0.8, 0.3), noise('white', 0.6, E(0.4, 0.003), bp(2500, 0.8, 600, 0.4)), bell(N(86), [1, 2.76], 0.35, E(0.7))] });

  // ---- status apply (tiny) ----
  for (const [st, el] of [
    ['burn', 'fire'], ['wet', 'water'], ['freeze', 'ice'], ['shock', 'lightning'], ['poison', 'poison'],
    ['curse', 'dark'], ['stagger', 'earth'], ['pull', 'gravity'], ['purge', 'light'], ['airborne', 'wind'],
    ['chill', 'ice'], ['crush', 'earth'], ['blackFlame', 'fire'], ['stasis', 'ice'], ['sunk', 'gravity'],
    ['fear', 'dark'], ['grounded', 'earth'], ['tenacity', 'light'],
  ] as const) {
    add({ id: `status.${st}`, dur: 0.35, vol: 0.3, prio: 1, max: 2, gap: 0.08, group: 'status', layers: pal[el].status() });
  }

  // ---- player ----
  add({ id: 'player.castFail', dur: 0.28, vol: 0.38, send: 0.04, prio: 4, max: 1, gap: 0.24, variants: 2,
    layers: [pluck(N(53), 0.5, E(0.12)), osc('triangle', N(51), N(45), 0.48, E(0.15), { at: 0.055, filter: lp(950) })] });
  add({ id: 'player.hurt', dur: 0.6, vol: 0.85, prio: 5, max: 2, gap: 0.12,
    layers: [thump(110, 45, 1, 0.25), noise('pink', 0.7, E(0.18, 0.002), lp(1400, 300, 0.18), { shape: 3 }), fm(200, 1.41, 4, 0.35, E(0.2), { f1: 90 })] });
  add({ id: 'player.heartbeat', dur: 0.7, vol: 0.7, prio: 4, max: 1, variants: 2,
    layers: [thump(70, 38, 1, 0.14, { filter: lp(200) }), thump(62, 36, 0.7, 0.16, { at: 0.24, filter: lp(200) })] });
  add({ id: 'player.dash', dur: 0.4, vol: 0.6, prio: 3, max: 2, gap: 0.08,
    layers: [whoosh(700, 3800, 0.9, 0.25, { q: 1.6, rise: 0.4 }), noise('white', 0.3, E(0.12, 0.02), hp(5000))] });
  add({ id: 'player.heal', dur: 1, vol: 0.5, send: 0.35, prio: 3, max: 1, gap: 0.2,
    layers: [bell(N(74), [1, 2, 3], 0.4, E(0.8)), bell(N(81), [1, 2], 0.35, E(0.7), { at: 0.08 }), noise('white', 0.15, swell(0.3, 0.4), hp(6000))] });
  add({ id: 'player.ultimate', dur: 3.2, stereo: true, vol: 1, send: 0.5, prio: 5, max: 1,
    layers: [noise('white', 0.5, swell(0.35, 0.05), bp(500, 1.2, 6000, 0.35)), thump(85, 24, 1.2, 1.1, { at: 0.35 }),
      noise('white', 0.8, E(0.4, 0.002), lp(9000, 500, 0.5), { at: 0.35 }), osc('sawtooth', 73.4, undefined, 0.4, E(2.4, 0.01), { at: 0.35, stack: [-12, 0, 12], filter: lp(3000, 300, 2.4) }),
      bell(N(74), [1, 2, 3, 4.2], 0.35, E(2.4), { at: 0.35 }), bell(N(81), [1, 2, 3], 0.3, E(2.2), { at: 0.36 }), grains(60, 2, 2000, 10000, 0.35, { at: 0.35, spread: 0.9, fall: 1 })] });
  add({ id: 'player.ultReady', dur: 1.2, vol: 0.45, send: 0.4, prio: 3, max: 1,
    layers: [osc('sine', N(62), N(74), 0.3, swell(0.6, 0.5), { stack: [-5, 5] }), grains(20, 1, 4000, 9000, 0.3), bell(N(86), [1, 2], 0.3, E(0.6), { at: 0.6 })] });
  add({ id: 'player.death', dur: 3.5, stereo: true, vol: 0.9, send: 0.5, prio: 5, max: 1,
    layers: [thump(80, 25, 1, 1.4), noise('brown', 0.8, E(2.8, 0.05), lp(900, 80, 2.8)), osc('sawtooth', N(50), N(38), 0.35, E(3, 0.02), { stack: [-14, 0, 14], filter: lp(1200, 150, 3) })] });

  // ---- pickups ----
  add({ id: 'pickup.xp', dur: 0.4, vol: 0.32, prio: 1, max: 3, gap: 0.035, variants: 3,
    layers: [pluck(N(74), 0.7, E(0.35), 0.994, { bright: 0.7 }), bell(N(86), [1, 2.0], 0.25, E(0.12))] });
  add({ id: 'pickup.xpBig', dur: 0.8, vol: 0.45, send: 0.3, prio: 2, max: 2, gap: 0.06,
    layers: [pluck(N(74), 0.6, E(0.6), 0.996, { bright: 0.8 }), bell(N(81), [1, 2, 3], 0.35, E(0.6), { at: 0.05 }), bell(N(86), [1, 2], 0.3, E(0.5), { at: 0.1 })] });
  add({ id: 'pickup.heal', dur: 0.7, vol: 0.45, send: 0.3, prio: 2, max: 2, gap: 0.08,
    layers: [bubbles(6, 0.25, 600, 1500, 0.4, { rise: 2.2 }), bell(N(79), [1, 2], 0.35, E(0.5), { at: 0.05 })] });
  add({ id: 'pickup.shard', dur: 0.6, vol: 0.45, send: 0.2, prio: 2, max: 2, gap: 0.05,
    layers: [bell(2400, [1, 1.47, 2.09], 0.5, E(0.45), { spread: 0.01 }), noise('white', 0.4, E(0.015), hp(6000))] });
  add({ id: 'pickup.magnet', dur: 1.2, vol: 0.55, send: 0.3, prio: 3, max: 1,
    layers: [whoosh(400, 4000, 0.6, 1, { rise: 0.9 }), osc('sine', N(62), N(86), 0.2, swell(0.9, 0.2)), grains(25, 1, 3000, 8000, 0.3)] });

  // ---- progression ----
  const arp = (notes: number[], step: number, g: number, d: number, partials = [1, 2, 3, 4.2]) =>
    notes.map((m, i) => bell(N(m), partials, g, E(d), { at: i * step }));
  add({ id: 'prog.levelup', dur: 2.6, stereo: true, vol: 0.75, send: 0.5, prio: 5, max: 1, group: 'prog',
    layers: [...arp([62, 69, 74, 76, 78, 81], 0.07, 0.32, 1.6), osc('sawtooth', N(50), undefined, 0.22, swell(0.4, 1.8), { stack: [-10, 0, 10], filter: lp(1800) }),
      grains(40, 1.6, 4000, 10000, 0.25, { at: 0.3, spread: 0.9, fall: 1 }), noise('white', 0.2, swell(0.5, 1), hp(6000))] });
  add({ id: 'prog.newSpell', dur: 1.6, stereo: true, vol: 0.6, send: 0.4, prio: 4, max: 1, group: 'prog',
    layers: [...arp([69, 74, 78], 0.06, 0.35, 1.2), whoosh(600, 5000, 0.35, 0.5, { rise: 0.8 })] });
  add({ id: 'prog.spellLevel', dur: 1, vol: 0.5, send: 0.35, prio: 4, max: 1, group: 'prog',
    layers: [...arp([74, 81], 0.06, 0.35, 0.8), grains(12, 0.5, 4000, 9000, 0.25)] });
  add({ id: 'prog.mastery', dur: 2.6, stereo: true, vol: 0.75, send: 0.5, prio: 4, max: 1, group: 'prog',
    layers: [...arp([50, 57, 62, 66, 69], 0.1, 0.35, 2, [1, 2, 3, 4.2, 5.4]), formant(N(62), 'a', 0.3, swell(0.5, 1.6), { stack: [-8, 0, 8], vib: { rate: 5, cents: 10 } }), thump(90, 40, 0.5, 0.6)] });
  // evolve / fuse / legendary: a rising charge, then an impact timed with the world visual (vfx/spells/ascend.ts:
  // impact at 0.45 / 0.75 / 0.9 s). Fusion is deeper and longer than evolve; legendary is the largest.
  const at = (ls: ReturnType<typeof arp>, t: number) => ls.map((l) => ({ ...l, at: (l.at ?? 0) + t }));
  add({ id: 'prog.evolve', dur: 2.8, stereo: true, vol: 0.9, send: 0.5, prio: 5, max: 1, group: 'prog',
    layers: [whoosh(250, 7000, 0.65, 0.5, { rise: 0.9 }), osc('sawtooth', N(50), N(62), 0.3, swell(0.45, 0.15), { stack: [-12, 0, 12], filter: lp(600, 4500, 0.45) }),
      thump(95, 30, 1.1, 0.8, { at: 0.45 }), noise('white', 0.5, E(0.7, 0.003), hp(2500, 8000, 0.7), { at: 0.45 }),
      ...at(arp([62, 69, 74, 78, 81, 86], 0.045, 0.3, 1.5), 0.45), grains(50, 1.5, 3000, 11000, 0.3, { at: 0.45, spread: 0.9, fall: 1 })] });
  // fusion: two tones gliding together over the charge, then a deep two-part impact (sub boom + rumble) and a long bloom
  add({ id: 'prog.fusion', dur: 4, stereo: true, vol: 1, send: 0.6, prio: 5, max: 1, group: 'prog',
    layers: [osc('triangle', N(45), N(50), 0.35, swell(0.75, 0.1), { pan: -0.7, vib: { rate: 5, cents: 10 } }), osc('triangle', N(57), N(50), 0.3, swell(0.75, 0.1), { pan: 0.7, vib: { rate: 5.5, cents: 10 } }),
      whoosh(150, 5000, 0.55, 0.75, { rise: 0.95, color: 'brown' }),
      thump(70, 20, 1.3, 1.4, { at: 0.75 }), noise('brown', 0.9, E(2.2, 0.01), lp(700, 120, 2.2), { at: 0.75, shape: 2 }), noise('white', 0.5, E(1.2, 0.003), hp(2500, 8000, 1.2), { at: 0.75 }),
      osc('sine', N(38), undefined, 0.4, E(2.6, 0.05), { at: 0.75 }), ...at(arp([50, 57, 62, 66, 69, 74], 0.03, 0.3, 2.6, [1, 2, 3, 4.2]), 0.75),
      grains(80, 2.4, 2500, 11000, 0.3, { at: 0.75, spread: 1, fall: 1 })] });
  add({ id: 'prog.legendary', dur: 5, stereo: true, vol: 1, send: 0.65, voidSend: 0.15, prio: 5, max: 1, group: 'prog',
    layers: [formant(N(50), 'a', 0.35, swell(0.9, 3.2), { stack: [-10, 0, 10], vib: { rate: 4.5, cents: 12 } }), formant(N(57), 'o', 0.3, swell(0.9, 3.2), { stack: [-8, 8] }),
      whoosh(120, 7000, 0.6, 0.9, { rise: 0.95, color: 'brown' }), thump(60, 17, 1.4, 1.8, { at: 0.9 }), noise('brown', 1, E(2.8, 0.01), lp(800, 100, 2.8), { at: 0.9, shape: 2 }),
      noise('white', 0.55, E(1.4, 0.003), hp(2500, 9000, 1.4), { at: 0.9 }), formant(N(62), 'a', 0.25, swell(0.9, 3)),
      ...at(arp([62, 69, 74, 78, 81, 86, 90], 0.06, 0.28, 2.8), 0.9), grains(90, 3, 3000, 12000, 0.3, { at: 0.9, spread: 1, fall: 0.6 })] });
  add({ id: 'prog.relic', dur: 1.5, stereo: true, vol: 0.6, send: 0.45, prio: 4, max: 1, group: 'prog',
    layers: [bell(N(65), [1, 2.76, 5.4], 0.4, E(1.3)), bell(N(72), [1, 2, 3], 0.35, E(1.2), { at: 0.1 }), noise('white', 0.2, swell(0.4, 0.6), hp(5000))] });
  add({ id: 'prog.curse', dur: 1.8, stereo: true, vol: 0.65, voidSend: 0.5, prio: 4, max: 1, group: 'prog',
    layers: [osc('sawtooth', N(39), N(38), 0.5, swell(0.6, 1), { stack: [-30, 0, 30], filter: lp(300, 900, 0.6) }), formant(N(50), 'u', 0.3, swell(0.6, 1)), fm(140, 1.41, 5, 0.4, E(0.6), { at: 0.6, f1: 50 })] });

  // ---- POIs / objectives ----
  add({ id: 'poi.chest', dur: 1.6, stereo: true, vol: 0.65, send: 0.35, prio: 4, max: 1,
    layers: [noise('brown', 0.7, E(0.35, 0.02), bp(250, 2), { shape: 2 }), thump(120, 60, 0.6, 0.15, { at: 0.3 }), ...arp([74, 78, 81, 86], 0.05, 0.28, 1, [1, 2, 3]).map((l) => ({ ...l, at: (l.at ?? 0) + 0.32 })),
      grains(30, 0.8, 4000, 10000, 0.25, { at: 0.32 })] });
  add({ id: 'poi.altar', dur: 3, stereo: true, vol: 0.7, send: 0.6, prio: 4, max: 1,
    layers: [bell(N(38), [1, 2.0, 2.76, 4.07, 5.4], 0.6, E(2.8), { spread: 0.005 }), formant(N(62), 'o', 0.25, swell(0.6, 2), { stack: [-8, 0, 8] }), thump(70, 40, 0.5, 0.5)] });
  add({ id: 'poi.cursed', dur: 2.4, stereo: true, vol: 0.7, voidSend: 0.55, prio: 4, max: 1,
    layers: [osc('sawtooth', N(38), undefined, 0.5, swell(0.8, 1.4), { stack: [-35, 0, 35], filter: lp(500) }), noise('white', 0.25, swell(0.8, 1), bp(3000, 6), { trem: { rate: 7, depth: 0.8 } }), bell(N(51), [1, 2.76], 0.35, E(1.6), { at: 0.8 })] });
  add({ id: 'poi.spring', dur: 1.6, stereo: true, vol: 0.55, send: 0.4, prio: 3, max: 1,
    layers: [bubbles(16, 0.8, 400, 1500, 0.45, { rise: 2.2 }), noise('pink', 0.4, E(1.2, 0.1), lp(1600)), bell(N(79), [1, 2, 3], 0.3, E(1), { at: 0.2 })] });
  add({ id: 'poi.tablet', dur: 2, stereo: true, vol: 0.55, send: 0.5, prio: 3, max: 1,
    layers: [noise('brown', 0.7, E(0.6, 0.1), bp(200, 1.5), { shape: 2 }), formant(N(57), 'u', 0.25, swell(0.6, 1.2), { at: 0.4, vib: { rate: 0.5, cents: 20 } })] });
  add({ id: 'poi.crystalShatter', dur: 1.6, stereo: true, vol: 0.7, send: 0.4, prio: 3, max: 2,
    layers: [...scaleLayers(pal.ice.impact(0.6), 0.8), bell(N(84), [1, 1.47, 2.09], 0.3, E(1.4), { at: 0.05 })] });
  add({ id: 'seal.start', dur: 2.2, stereo: true, vol: 0.7, send: 0.5, prio: 4, max: 1,
    layers: [osc('sine', N(38), N(50), 0.6, swell(1.4, 0.6), { stack: [-4, 4] }), formant(N(62), 'a', 0.2, swell(1.4, 0.6)), noise('white', 0.2, swell(1.4, 0.5), bp(2000, 2, 6000, 1.4))] });
  add({ id: 'seal.progress', dur: 1, vol: 0.5, send: 0.45, prio: 3, max: 2,
    layers: [bell(N(62), [1, 2, 3, 4.2], 0.5, E(0.9)), osc('sine', N(50), undefined, 0.2, E(0.6, 0.02))] });
  add({ id: 'seal.pause', dur: 0.9, vol: 0.45, send: 0.3, prio: 3, max: 1,
    layers: [osc('sine', N(57), N(50), 0.4, E(0.7, 0.01)), noise('pink', 0.2, E(0.5), lp(800))] });
  add({ id: 'seal.resume', dur: 0.8, vol: 0.45, send: 0.3, prio: 4, max: 1,
    layers: [osc('sine', N(50), N(57), 0.4, E(0.62, 0.01)), bell(N(69), [1, 2], 0.26, E(0.52), { at: 0.12 })] });
  add({ id: 'seal.complete', dur: 3.6, stereo: true, vol: 0.9, send: 0.6, prio: 5, max: 1,
    layers: [thump(80, 30, 1, 1), noise('white', 0.4, E(1.5, 0.004), hp(3000, 9000, 1.5)), ...arp([50, 57, 62, 66, 69, 74], 0.04, 0.32, 3, [1, 2, 3, 4.2]),
      formant(N(62), 'a', 0.25, swell(0.3, 3), { stack: [-8, 0, 8] }), grains(60, 2.5, 3000, 11000, 0.3, { spread: 1, fall: 1 })] });
  add({ id: 'core.open', dur: 5, stereo: true, vol: 1, send: 0.6, voidSend: 0.3, prio: 5, max: 1,
    layers: [bell(N(26), [1, 2.0, 2.76, 4.07, 5.4, 6.8], 0.7, E(4.8), { spread: 0.004 }), thump(55, 22, 1, 1.6), noise('brown', 0.6, swell(1.5, 2.5), lp(400, 2000, 3)),
      formant(N(50), 'o', 0.3, swell(1.5, 3), { stack: [-10, 0, 10] }), grains(80, 4, 2500, 11000, 0.25, { at: 1, spread: 1 })] });

  // ---- boss / warnings ----
  add({ id: 'boss.intro', dur: 5, stereo: true, vol: 1, send: 0.5, voidSend: 0.4, prio: 5, max: 1,
    layers: [osc('sawtooth', N(26), N(27), 0.7, swell(1.2, 3), { stack: [-20, -7, 7, 20], filter: lp(200, 1400, 2), shape: 2 }), thump(60, 22, 1, 1.5, { at: 1.2 }),
      noise('brown', 0.8, E(3, 0.1), lp(500), { at: 1.2, shape: 3 }), formant(N(38), 'o', 0.35, swell(1.2, 3), { stack: [-12, 0, 12] }), osc('sawtooth', N(39), undefined, 0.3, swell(1.4, 2.5), { stack: [-10, 10], filter: lp(900) })] });
  add({ id: 'boss.phase', dur: 3, stereo: true, vol: 1, send: 0.45, voidSend: 0.3, prio: 5, max: 1,
    layers: [noise('pink', 0.9, swell(0.4, 1.6), bp(300, 1.5, 900, 1), { shape: 4, trem: { rate: 11, depth: 0.5 } }), fm(80, 1.41, 7, 0.6, E(1.8, 0.3), { f1: 45 }), thump(70, 24, 1, 1, { at: 0.4 })] });
  add({ id: 'boss.defeat', dur: 5, stereo: true, vol: 1, send: 0.6, prio: 5, max: 1,
    layers: [thump(60, 20, 1, 2), noise('brown', 1, E(4, 0.05), lp(1200, 60, 4), { shape: 2 }), ...arp([58, 65, 70, 74, 77], 0.12, 0.3, 3.5).map((l) => ({ ...l, at: (l.at ?? 0) + 0.8 })),
      grains(80, 3.5, 2500, 11000, 0.3, { at: 0.5, spread: 1, fall: 1 })] });
  add({ id: 'warn.surge', dur: 1.8, vol: 0.75, send: 0.35, prio: 5, max: 1,
    layers: [thump(110, 42, 0.8, 0.48), thump(125, 48, 1, 0.5, { at: 0.36 }),
      osc('sawtooth', N(45), N(50), 0.5, swell(0.44, 1), { filter: lp(720), stack: [-7, 7] })] });
  add({ id: 'warn.collapse', dur: 2.6, stereo: true, vol: 0.85, send: 0.4, prio: 5, max: 1,
    layers: [osc('sawtooth', N(38), undefined, 0.5, E(0.6, 0.15, 0.2), { stack: [-15, 15], filter: lp(700) }), osc('sawtooth', N(39), undefined, 0.5, E(0.6, 0.15, 0.2), { at: 1, stack: [-15, 15], filter: lp(700) }),
      noise('brown', 0.6, E(2.2, 0.3), lp(200), { trem: { rate: 6, depth: 0.6 } })] });
  add({ id: 'warn.collapseStart', dur: 3.5, stereo: true, vol: 0.9, send: 0.4, prio: 5, max: 1,
    layers: [noise('brown', 1, E(3, 0.3, 0.3), lp(300), { shape: 3, trem: { rate: 2, depth: 0.5 } }), crackle(40, 3, 0.5, bp(1500, 0.8)), thump(55, 25, 0.8, 1.2)] });
  add({ id: 'warn.weather', dur: 2.2, stereo: true, vol: 0.55, send: 0.5, prio: 4, max: 1,
    layers: [bell(N(45), [1, 2.0, 2.76, 4.07], 0.5, E(2), { spread: 0.005 }), noise('pink', 0.3, swell(1.2, 0.8), bp(500, 1, 2000, 2))] });
  add({ id: 'env.weatherShift', dur: 3, stereo: true, vol: 0.7, send: 0.5, prio: 4, max: 1,
    layers: [whoosh(200, 3000, 0.7, 2.5, { rise: 0.6 }), osc('sine', N(45), N(52), 0.3, swell(1.5, 1.4), { stack: [-6, 6] })] });

  // ---- hostile attacks ----
  add({ id: 'hostile.bolt', dur: 0.5, vol: 0.45, voidSend: 0.2, prio: 3, max: 3, gap: 0.05,
    layers: [fm(330, 1.41, 4, 0.6, E(0.25, 0.005), { f1: 180 }), noise('pink', 0.35, E(0.2), bp(1500, 2))] });
  add({ id: 'hostile.fizzle', dur: 0.4, vol: 0.35, prio: 1, max: 3, gap: 0.05, layers: [noise('white', 0.6, E(0.25, 0.005), bp(3000, 1.5, 1200, 0.25)), fm(240, 1.41, 2, 0.3, E(0.15), { f1: 120 })] });
  add({ id: 'hostile.telegraph', dur: 0.6, vol: 0.4, prio: 4, max: 2, gap: 0.12, layers: [osc('square', N(57), undefined, 0.3, E(0.4, 0.01), { filter: lp(1600), stack: [-10, 10] }), osc('sine', N(45), undefined, 0.4, E(0.45, 0.01))] });
  add({ id: 'hostile.blink', dur: 0.5, vol: 0.45, voidSend: 0.3, prio: 2, max: 2, gap: 0.05, layers: [whoosh(4000, 400, 0.6, 0.25, { rise: 0.3 }), osc('sine', 1200, 200, 0.3, E(0.2))] });
  add({ id: 'hostile.summon', dur: 2, stereo: true, vol: 0.6, voidSend: 0.5, prio: 3, max: 2, gap: 0.2,
    layers: [noise('brown', 0.7, swell(1, 0.8), lp(300, 900, 1.5)), osc('sawtooth', 55, undefined, 0.4, swell(1, 0.8), { stack: [-25, 25], filter: lp(500) }), fm(120, 1.41, 6, 0.4, E(0.5), { at: 1, f1: 40 })] });
  add({ id: 'hostile.volatile', dur: 1.3, stereo: true, vol: 0.8, send: 0.3, prio: 3, max: 2, gap: 0.08,
    layers: [noise('white', 0.8, E(0.3, 0.002), lp(7000, 400, 0.3)), thump(120, 35, 1, 0.5), noise('brown', 0.7, E(0.9, 0.01), lp(600), { shape: 3 })] });
  add({ id: 'hostile.fragment', dur: 1.4, stereo: true, vol: 0.8, send: 0.3, prio: 3, max: 3, gap: 0.06, layers: [...scaleLayers(pal.earth.impact(0.7), 0.9)] });
  add({ id: 'hostile.split', dur: 0.5, vol: 0.5, prio: 2, max: 2, gap: 0.06, layers: [bubbles(8, 0.2, 200, 600, 0.6, { rise: 1.4 }), noise('pink', 0.5, E(0.12), bp(800, 2)), fm(300, 2.01, 3, 0.3, E(0.15), { f1: 150 })] });
  add({ id: 'hostile.beam.loop', dur: 2.5, loop: true, stereo: true, vol: 0.55, voidSend: 0.2, prio: 3, max: 2,
    layers: [osc('sawtooth', 98, undefined, 0.5, E(4, 0.01, 4), { stack: [-18, 18], filter: lp(1200), trem: { rate: 17, depth: 0.3 } }), noise('white', 0.25, E(4, 0.01, 4), bp(2500, 3))] });
  add({ id: 'hostile.zone.loop', dur: 3, loop: true, stereo: true, vol: 0.5, voidSend: 0.4, prio: 2, max: 2,
    layers: [noise('brown', 0.8, E(4, 0.01, 4), lp(250), { trem: { rate: 0.6, depth: 0.5 } }), formant(73, 'u', 0.3, E(4, 0.01, 4), { stack: [-20, 0, 20] })] });

  // ---- environment objects ----
  add({ id: 'env.freeze', dur: 0.9, vol: 0.55, send: 0.25, prio: 2, max: 2, gap: 0.1, layers: [crackle(200, 0.6, 0.7, hp(3500), { fade: 0.5 }), bell(1900, [1, 2.76], 0.3, E(0.6))] });
  add({ id: 'env.electrify', dur: 0.8, vol: 0.55, send: 0.2, prio: 2, max: 2, gap: 0.1, layers: [...scaleLayers(pal.lightning.cast(0), 0.8), crackle(200, 0.6, 0.5, hp(4000))] });
  add({ id: 'env.steam', dur: 1.2, vol: 0.55, send: 0.2, prio: 2, max: 2, gap: 0.1, layers: [noise('white', 0.8, E(1, 0.03), hp(2000, 4000, 1))] });
  add({ id: 'env.ignite', dur: 1, vol: 0.55, send: 0.2, prio: 2, max: 2, gap: 0.1, layers: [...scaleLayers(pal.fire.cast(0.3), 0.8)] });
  add({ id: 'env.gasSpread', dur: 0.8, vol: 0.4, prio: 1, max: 2, gap: 0.15, layers: [noise('white', 0.6, swell(0.3, 0.4), bp(4000, 1)), bubbles(5, 0.4, 200, 500, 0.4, { rise: 1.4 })] });
  add({ id: 'env.gasExplosion', dur: 1.8, stereo: true, vol: 0.9, send: 0.35, prio: 4, max: 2, gap: 0.08, layers: [...scaleLayers(pal.fire.impact(0.8), 0.8), ...scaleLayers(pal.poison.impact(0.5), 0.5)] });
  add({ id: 'env.crystalArc', dur: 0.8, vol: 0.55, send: 0.25, prio: 2, max: 2, gap: 0.08, layers: [...scaleLayers(pal.lightning.cast(0.2), 0.7), bell(2200, [1, 1.47, 2.09], 0.3, E(0.6))] });
  add({ id: 'env.crystalPrism', dur: 1.4, vol: 0.55, send: 0.4, prio: 2, max: 2, gap: 0.1, layers: [...scaleLayers(pal.light.cast(0.2), 0.8), bell(1500, [1, 1.47, 2.09], 0.3, E(1.1))] });
  add({ id: 'env.rubble', dur: 1.6, stereo: true, vol: 0.8, send: 0.25, prio: 3, max: 2, gap: 0.08, layers: [...scaleLayers(pal.earth.impact(0.6), 1), crackle(50, 1.2, 0.5, bp(2000, 0.8), { at: 0.2, fade: 1 })] });
  add({ id: 'env.manaStrike', dur: 2.6, stereo: true, vol: 0.85, send: 0.45, prio: 3, max: 2, gap: 0.1, layers: [...scaleLayers(pal.lightning.impact(0.6), 1), bell(N(81), [1, 2.76], 0.25, E(1.4), { at: 0.05 })] });
  add({ id: 'env.crystalBeam.loop', dur: 2.5, loop: true, stereo: true, vol: 0.45, send: 0.3, prio: 2, max: 2, layers: [...scaleLayers(pal.light.loop(), 0.7, 0, 1.5)] });
  add({ id: 'env.buzz.loop', dur: 2, loop: true, stereo: true, vol: 0.35, prio: 1, max: 2, layers: [osc('sawtooth', 120, undefined, 0.4, E(3, 0.01, 3), { filter: bp(1200, 2), trem: { rate: 23, depth: 0.5 } }), crackle(60, 3, 0.4, hp(4000))] });
  add({ id: 'env.steam.loop', dur: 3, loop: true, stereo: true, vol: 0.3, prio: 1, max: 2, layers: [noise('white', 0.6, E(4, 0.01, 4), hp(2200), { trem: { rate: 0.5, depth: 0.5 } })] });
  add({ id: 'player.dashNova', dur: 0.9, stereo: true, vol: 0.6, send: 0.25, prio: 3, max: 1, gap: 0.1, layers: [whoosh(300, 3000, 0.7, 0.4, { rise: 0.3 }), thump(110, 45, 0.7, 0.3), ...scaleLayers(pal.fire.hit(), 0.5)] });

  // ---- UI ----
  add({ id: 'ui.offer-legendary', dur: 1, bus: 'ui', vol: 0.42, send: 0.32, prio: 4, max: 1,
    layers: [whoosh(300, 3400, 0.5, 0.35), ...arp([74, 81, 86], 0.09, 0.35, 0.7)] });
  add({ id: 'ui.banish', dur: 0.45, bus: 'ui', vol: 0.35, send: 0.1, prio: 3, max: 1,
    layers: [whoosh(3200, 260, 0.6, 0.3, { rise: 0.25 }), ...scaleLayers(pal.dark.hit(), 0.55, 0.08)] });
  add({ id: 'ui.hover', dur: 0.08, bus: 'ui', vol: 0.18, prio: 2, max: 2, gap: 0.03, variants: 3, layers: [osc('sine', 2300, 2100, 0.5, E(0.04, 0.001)), noise('white', 0.15, E(0.01), hp(8000))] });
  add({ id: 'ui.click', dur: 0.12, bus: 'ui', vol: 0.3, prio: 3, max: 2, gap: 0.03, variants: 3, layers: [noise('white', 0.6, E(0.012, 0.0005), bp(3500, 1.5)), osc('sine', 1400, 900, 0.4, E(0.05, 0.001))] });
  add({ id: 'ui.confirm', dur: 0.6, bus: 'ui', vol: 0.4, send: 0.2, prio: 4, max: 1, variants: 2, layers: [pluck(N(74), 0.6, E(0.4), 0.995, { bright: 0.7 }), pluck(N(81), 0.6, E(0.45), 0.995, { at: 0.07, bright: 0.7 }), bell(N(86), [1, 2], 0.2, E(0.3), { at: 0.07 })] });
  add({ id: 'ui.deny', dur: 0.4, bus: 'ui', vol: 0.4, prio: 4, max: 1, variants: 2, layers: [osc('triangle', N(57), undefined, 0.5, E(0.12, 0.002), { filter: lp(1200) }), osc('triangle', N(51), undefined, 0.5, E(0.18, 0.002), { at: 0.1, filter: lp(900) })] });
  add({ id: 'ui.cardflip', dur: 0.35, bus: 'ui', vol: 0.35, prio: 3, max: 3, gap: 0.04, layers: [whoosh(1200, 5000, 0.5, 0.16, { color: 'white', rise: 0.5 }), noise('white', 0.4, E(0.02), bp(2500, 1.5), { at: 0.15 })] });
  add({ id: 'ui.open', dur: 0.6, bus: 'ui', vol: 0.35, send: 0.3, prio: 3, max: 1, layers: [whoosh(300, 2500, 0.5, 0.35), bell(N(81), [1, 2, 3], 0.3, E(0.4), { at: 0.25 })] });
  add({ id: 'ui.close', dur: 0.4, bus: 'ui', vol: 0.3, prio: 3, max: 1, layers: [whoosh(2500, 300, 0.5, 0.3, { rise: 0.3 })] });
  add({ id: 'ui.reroll', dur: 0.6, bus: 'ui', vol: 0.35, prio: 3, max: 1, layers: [whoosh(800, 4000, 0.4, 0.3, { color: 'white' }), ...[0, 1, 2, 3].map((i) => noise('white', 0.3, E(0.02), bp(2500 + i * 400, 2), { at: 0.1 + i * 0.07 }))] });
  add({ id: 'ui.pause', dur: 0.5, bus: 'ui', vol: 0.3, prio: 3, max: 1, layers: [osc('sine', N(69), N(62), 0.4, E(0.3, 0.01))] });

  // ---- run end stingers (sfx side) ----
  add({ id: 'run.victory', dur: 4, stereo: true, vol: 0.85, send: 0.6, prio: 5, max: 1,
    layers: [...arp([58, 65, 70, 74, 76, 81], 0.12, 0.3, 3), formant(N(58), 'a', 0.25, swell(0.8, 3), { stack: [-8, 0, 8] }), thump(80, 35, 0.5, 0.8)] });
  add({ id: 'run.defeat', dur: 4, stereo: true, vol: 0.8, send: 0.6, voidSend: 0.3, prio: 5, max: 1,
    layers: [osc('sawtooth', N(50), N(45), 0.35, E(3.5, 0.3), { stack: [-12, 0, 12], filter: lp(900, 200, 3.5) }), bell(N(38), [1, 2.0, 2.76, 4.07], 0.5, E(3.8)), noise('brown', 0.4, E(3, 0.2), lp(200))] });

  return R;
}

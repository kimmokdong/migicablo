// [W3] The ten base spells (tier 0, Lv1–5). Seconds, metres, base damage per hit (before mods).
// Every level row is ABSOLUTE (not a delta). Common keys: cd (s), dmg (per hit / per tick). Spell-specific keys are
// documented above each spell. A numeric flag = 1 enables a rule; absent/0 = off. `levelLines[i]` = i18n key
// `spell.<id>.lv<i+1>` describing what changes at that level (meanings listed in tools/sim/fx_fragments/W3.md).
import type { SpellDef, SpellLevel, StatusId, Targeting } from '../defs';
import type { ElementId } from '../elements';

export interface SpellOpts { groundOnly?: boolean; fxKind?: string; tags?: string[] }

export function spell(
  id: string, nameKo: string, elements: ElementId[], tier: SpellDef['tier'], targeting: Targeting,
  range: number, statuses: StatusId[], levels: SpellLevel[], opts: SpellOpts = {},
): SpellDef {
  return {
    id, nameKo, i18n: `spell.${id}`, elements, tier, kind: id, fxKind: opts.fxKind ?? id, maxLevel: levels.length,
    targeting, range, groundOnly: opts.groundOnly ?? false, statuses, levels,
    levelLines: levels.map((_, i) => [`spell.${id}.lv${i + 1}`]),
    tags: opts.tags ?? [],
  };
}

export const BASE_SPELLS: SpellDef[] = [
  // fireball — arcing homing orbs → explosion. count: orbs · radius: blast r · speed: m/s · burn: burn DPS (3 s) ·
  // ember: ember patch life (s, 0 = none) · spread: burn spreads on death · split: mini-explosions on impact.
  spell('fireball', '화염구', ['fire'], 0, 'densest', 14, ['burn'], [
    { cd: 1.7, dmg: 21, count: 1, radius: 2.5, speed: 15, burn: 3 },
    { cd: 1.65, dmg: 22, count: 2, radius: 2.5, speed: 15, burn: 3 },
    { cd: 1.6, dmg: 23, count: 2, radius: 2.5, speed: 15, burn: 3.5, ember: 2 },
    { cd: 1.55, dmg: 25, count: 2, radius: 2.6, speed: 16, burn: 4, ember: 2, spread: 1 },
    { cd: 1.5, dmg: 28, count: 2, radius: 3, speed: 16, burn: 4.5, ember: 2, spread: 1, split: 3 },
  ], { fxKind: 'fireball', tags: ['projectile', 'aoe'] }),
  // tidalWave — crescent wave sweeping outward. reach: m · width: crest thickness · arc: rad · speed: m/s ·
  // knock: m/s impulse · puddles: puddles left at the end · reverse: 2nd wave opposite · arc 2π = full ring.
  spell('tidalWave', '해일', ['water'], 0, 'aim', 11, ['wet'], [
    { cd: 2.1, dmg: 27, reach: 10, width: 0.8, arc: 1.25, speed: 14, knock: 6 },
    { cd: 2.05, dmg: 30, reach: 10, width: 0.9, arc: 1.8, speed: 14, knock: 6 },
    { cd: 2, dmg: 34, reach: 10, width: 0.9, arc: 1.8, speed: 14, knock: 7, puddles: 3 },
    { cd: 1.95, dmg: 40, reach: 10, width: 1, arc: 1.8, speed: 14, knock: 7, puddles: 3, reverse: 1 },
    { cd: 1.85, dmg: 54, reach: 11, width: 1.2, arc: 6.283185307179586, speed: 15, knock: 8, puddles: 5 },
  ], { fxKind: 'tidalWave', tags: ['wave', 'aoe'] }),
  // frostLances — fan of piercing lances. count · radius: capsule r · speed · reach: max travel · pierce: extra
  // targets · chill: chill per hit · fan: total fan angle (rad) · shatter: frozen targets shatter without earth ·
  // split: lances in the second fan spawned at the last pierce.
  spell('frostLances', '서리 창', ['ice'], 0, 'nearest', 13, ['chill', 'freeze'], [
    { cd: 1.65, dmg: 15, count: 3, radius: 0.42, speed: 22, reach: 13, pierce: 2, chill: 0.28, fan: 0.3 },
    { cd: 1.6, dmg: 16, count: 5, radius: 0.42, speed: 22, reach: 13, pierce: 2, chill: 0.28, fan: 0.48 },
    { cd: 1.55, dmg: 18, count: 5, radius: 0.44, speed: 23, reach: 14, pierce: 4, chill: 0.4, fan: 0.48 },
    { cd: 1.5, dmg: 21, count: 5, radius: 0.46, speed: 23, reach: 14, pierce: 4, chill: 0.4, fan: 0.48, shatter: 1 },
    { cd: 1.45, dmg: 25, count: 5, radius: 0.48, speed: 24, reach: 15, pierce: 4, chill: 0.5, fan: 0.5, shatter: 1, split: 3 },
  ], { fxKind: 'frostLance', tags: ['projectile', 'pierce'] }),
  // chainLightning — instant strike + jumps. chains: jumps · radius: jump range · falloff: dmg × per jump ·
  // strikes: strikes per cast · fork: each jump may branch once (35 %) · skyEvery: every Nth cast a sky bolt (skyRadius).
  spell('chainLightning', '연쇄 번개', ['lightning'], 0, 'strongest', 14, ['shock'], [
    { cd: 1.65, dmg: 22, chains: 3, radius: 5, falloff: 0.83, strikes: 1 },
    { cd: 1.65, dmg: 23, chains: 5, radius: 5, falloff: 0.85, strikes: 1 },
    { cd: 1.6, dmg: 26, chains: 5, radius: 5, falloff: 0.87, strikes: 1, fork: 1 },
    { cd: 1.55, dmg: 30, chains: 5, radius: 5.4, falloff: 0.88, strikes: 2, fork: 1 },
    { cd: 1.5, dmg: 34, chains: 5, radius: 5.7, falloff: 0.9, strikes: 2, fork: 1, skyEvery: 4, skyRadius: 3.4 },
  ], { fxKind: 'chainLightning', tags: ['chain', 'instant'] }),
  // miasma — lobbed vial → drifting poison cloud. count: vials · radius: cloud r · life: s · stacks: poison stacks
  // per tick · tick: s · chase: m/s drift toward nearest enemy · merge: overlapping clouds merge & linger ·
  // contagion: death-spread multiplier (1 = half the stacks, 2 = all).
  spell('miasma', '독안개', ['poison'], 0, 'densest', 13, ['poison'], [
    { cd: 3.1, dmg: 4, count: 1, radius: 3, life: 3.8, stacks: 1, tick: 0.5 },
    { cd: 3, dmg: 4.6, count: 1, radius: 3.8, life: 4, stacks: 1, tick: 0.5 },
    { cd: 2.9, dmg: 5.1, count: 2, radius: 3.8, life: 4.2, stacks: 1, tick: 0.5 },
    { cd: 2.8, dmg: 6.4, count: 2, radius: 3.9, life: 4.5, stacks: 1, tick: 0.5, chase: 2.1 },
    { cd: 2.7, dmg: 7.9, count: 2, radius: 4.2, life: 5.5, stacks: 2, tick: 0.5, chase: 2.5, merge: 1, contagion: 2 },
  ], { fxKind: 'miasmaCloud', tags: ['zone', 'dot'] }),
  // galeBlades — boomerang blades. count · reach: out distance · radius: blade r · life: total flight s ·
  // knock: m/s · lift: airborne s on hit (Lv3+) · orbit: orbit the player once before returning · cyclone: cyclone life.
  spell('galeBlades', '바람 칼날', ['wind'], 0, 'self', 9, ['airborne'], [
    { cd: 1.8, dmg: 18, count: 2, reach: 7, radius: 0.95, life: 0.95, knock: 5 },
    { cd: 1.75, dmg: 20, count: 3, reach: 7, radius: 0.95, life: 0.95, knock: 5 },
    { cd: 1.7, dmg: 23, count: 3, reach: 7, radius: 1.05, life: 0.95, knock: 5, lift: 0.9 },
    { cd: 1.65, dmg: 27, count: 3, reach: 7.5, radius: 1.05, life: 1.35, knock: 6, lift: 1, orbit: 1 },
    { cd: 1.6, dmg: 31, count: 3, reach: 8, radius: 1.18, life: 1.35, knock: 6, lift: 1, orbit: 1, cyclone: 3 },
  ], { fxKind: 'galeBlade', tags: ['projectile', 'knockback'] }),
  // stoneSpires — lines of erupting spires (groundOnly, heavy). count: spires per line · lines · spacing: m ·
  // radius: spire r · delay: s between spires · fan: angle between lines (rad) · pillar: spires stay as pillars (s) ·
  // aftershock: ring radius at the end of each line.
  spell('stoneSpires', '대지 송곳', ['earth'], 0, 'nearest', 13, ['stagger'], [
    { cd: 2.15, dmg: 30, count: 5, lines: 1, spacing: 1.55, radius: 0.98, delay: 0.055 },
    { cd: 2.1, dmg: 34, count: 7, lines: 1, spacing: 1.55, radius: 0.98, delay: 0.05 },
    { cd: 2.05, dmg: 37, count: 7, lines: 3, spacing: 1.55, radius: 1.02, delay: 0.05, fan: 0.66 },
    { cd: 2, dmg: 41, count: 7, lines: 3, spacing: 1.55, radius: 1.1, delay: 0.045, fan: 0.66, pillar: 3 },
    { cd: 1.9, dmg: 50, count: 8, lines: 3, spacing: 1.55, radius: 1.2, delay: 0.04, fan: 0.72, pillar: 3, aftershock: 4 },
  ], { groundOnly: true, fxKind: 'stoneSpire', tags: ['line', 'heavy'] }),
  // prismRay — sweeping piercing beam from the player. radius: beam half-width · reach: length · arc: sweep (rad) ·
  // life: sweep duration · rays: 2 = twin rays sweeping in opposite directions · refract: side beams on the first hit.
  spell('prismRay', '프리즘 광선', ['light'], 0, 'farthest', 18, ['purge'], [
    { cd: 2, dmg: 27, radius: 0.56, reach: 18, arc: 1.0472, life: 0.56, rays: 1 },
    { cd: 1.95, dmg: 29, radius: 0.81, reach: 18, arc: 1.0472, life: 0.56, rays: 1 },
    { cd: 1.9, dmg: 33, radius: 0.81, reach: 18, arc: 1.7453, life: 0.6, rays: 1 },
    { cd: 1.85, dmg: 38, radius: 0.9, reach: 18, arc: 1.7453, life: 0.6, rays: 1, refract: 2 },
    { cd: 1.8, dmg: 46, radius: 1, reach: 18, arc: 1.7453, life: 0.64, rays: 2, refract: 2 },
  ], { fxKind: 'prismRay', tags: ['beam', 'pierce'] }),
  // umbralField — curse zone. radius · life · count: zones · tick: s · curse: +damage taken · chase: m/s toward
  // densest cluster · deathBolt: cursed enemies dying release a dark bolt to a neighbour.
  spell('umbralField', '저주의 장', ['dark'], 0, 'densest', 14, ['curse'], [
    { cd: 3.8, dmg: 6.5, radius: 3.5, life: 4, count: 1, tick: 0.55, curse: 0.2 },
    { cd: 3.7, dmg: 7.5, radius: 4.4, life: 4, count: 1, tick: 0.55, curse: 0.2 },
    { cd: 3.6, dmg: 8.7, radius: 4.4, life: 4.2, count: 1, tick: 0.5, curse: 0.2, chase: 2 },
    { cd: 3.5, dmg: 10, radius: 4.5, life: 4.4, count: 1, tick: 0.5, curse: 0.2, chase: 2, deathBolt: 1 },
    { cd: 3.4, dmg: 12, radius: 4.6, life: 4.6, count: 2, tick: 0.5, curse: 0.3, chase: 2.2, deathBolt: 1 },
  ], { fxKind: 'umbralField', tags: ['zone', 'debuff', 'lifesteal'] }),
  // gravityWell — thrown singularity: pull, then implode (dmg = implosion). count · radius: pull r · life: pull s ·
  // pull: m/s · crush: crush field after implosion · collide: bonus fraction per neighbour at implosion · link: wells
  // pull toward their common midpoint.
  spell('gravityWell', '중력장', ['gravity'], 0, 'densest', 14, ['pull'], [
    { cd: 3.2, dmg: 39, count: 1, radius: 4.1, life: 2, pull: 9 },
    { cd: 3.15, dmg: 43, count: 1, radius: 5.3, life: 2, pull: 10 },
    { cd: 3.05, dmg: 48, count: 1, radius: 5.3, life: 2, pull: 11, crush: 1 },
    { cd: 2.95, dmg: 55, count: 1, radius: 5.55, life: 2, pull: 12, crush: 1, collide: 0.14 },
    { cd: 2.85, dmg: 63, count: 2, radius: 5.8, life: 2, pull: 13, crush: 1, collide: 0.14, link: 1 },
  ], { fxKind: 'gravityWell', tags: ['zone', 'pull'] }),
];

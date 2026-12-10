// Manual-casting profiles (control redesign 2026-12-11, GAME_DESIGN top box). Pure data.
//
// Every spell has ONE obvious limiter:
//   * rapid spells (manaCost 0): the cooldown is the only limiter — the player can always act;
//   * big spells: a short cooldown, mana is the real limiter (sustained cadence = cost / MANA.regen).
//
// The four PROTOTYPE spells (frostLances, fireball, chainLightning, stoneSpires) are designed for manual play: their
// `levels` rows are replaced by `MANUAL_LEVELS` below (absolute numbers, every level still changes behaviour). Every
// other spell goes through the GENERIC profile (`genericProfile`): cast at/toward the aim point with the castType listed
// in `GENERIC_CAST`, cooldown = max(0.5, autoCd × 0.6), mana = round(autoCd × 6) (0 when the cooldown ≤ 0.8 s). Those
// numbers are untuned (prototype), never broken.
//
// Field meanings (CastProfile):
//   castType  aimed | target | ground | cone | beam | self (api.ts CastType) — drives the reticle and aim resolution
//   range     max distance player → aim point (aim point is clamped to it), or the reach of the spell
//   aoe       reticle radius drawn at the aim point for ground spells (0 = none); also the auto-cast "useful area"
//   mana      mana per cast, per level (index = level − 1)
//   useful    auto-cast guard: an auto slot only fires if a living enemy is within `useful` m of the aim point
//             (ground/target) or of the aim LINE up to `range` (aimed/cone/beam); self: within `useful` of the player
//   channel   beam spells: seconds of slowed movement after a cast (player.channelT)

import type { SpellLevel } from '../defs';
import type { CastType } from '../../sim/api';

export const MANA = {
  max: 100,
  regen: 6,              // per second
  autoReserve: 0.3,      // auto-cast never takes mana below this fraction of max (manual presses ignore it)
  snap: 4,               // 'target' spells: enemy nearest the aim point within this radius
  faceAimT: 0.35,        // player.yaw faces the aim direction for this long after a cast
  channelSlow: 0.5,      // move speed multiplier while channelling a beam
  legacyAim: 25,         // no aim point given: aim at the nearest enemy within this range (bots / legacy callers)
} as const;

export interface CastProfile {
  castType: CastType;
  range: number;
  aoe: number;
  mana: number[];        // per level
  useful: number;
  channel: number;
  prototype: boolean;
}

// ---------------------------------------------------------------------------------------------------------------
// emberPilgrim's rapid starter: fireball's starter version (0 mana, small blast). Not in the offer pool
// (STARTER_SPELLS in data/spells/index.ts); uses the fireball behaviour and fx.
export const EMBER_BOLT_LEVELS: SpellLevel[] = [
  { cd: 0.42, dmg: 9, count: 1, radius: 1.2, speed: 24, burn: 1.5 },
  { cd: 0.40, dmg: 10, count: 1, radius: 1.3, speed: 24, burn: 2 },
  { cd: 0.40, dmg: 11, count: 1, radius: 1.4, speed: 25, burn: 2.5 },
  { cd: 0.38, dmg: 13, count: 2, radius: 2.0, speed: 25, burn: 3, spread: 1.2 },
  { cd: 0.36, dmg: 16, count: 2, radius: 2.2, speed: 26, burn: 3.5, spread: 1.4 },
];

// Prototype spells — absolute per-level overrides merged into SpellDef.levels by data/spells/index.ts.
// Numbers at a glance (Lv1 → Lv5):
//   frostLances    aimed   cd 0.40→0.32  mana 0      dmg 9→12 per lance   range 16  (1 → 3 lances, pierce 2 → 5)
//   chainLightning target  cd 0.55→0.45  mana 0      dmg 7→10 first hit   range 14  (4 → 6 targets, ×0.88 per jump)
//   fireball       aimed   cd 1.1→0.9    mana 14→18  dmg 30→40 blast r2.5→3  range 16  (impact or aim point; 1 → 2 orbs at Lv4)
//   stoneSpires    ground  cd 0.9→0.8    mana 28→32  dmg 60→100 r2.6→3.2 after 0.45→0.4 s  range 13 (+ ring of 6–8 spires)
//   emberBolt      aimed   cd 0.42→0.36  mana 0      dmg 9→16 blast r1.2→2.2 (2 bolts at Lv4)  range 14  (emberPilgrim's starter)
export const MANUAL_LEVELS: Record<string, Array<Partial<SpellLevel>>> = {
  frostLances: [
    { cd: 0.40, dmg: 9, count: 1, fan: 0, pierce: 2, speed: 28, reach: 16, width: 0.3, chill: 1 },
    { cd: 0.38, dmg: 9.5, count: 2, fan: 0.12, pierce: 3, speed: 28, reach: 16, width: 0.3, chill: 1 },
    { cd: 0.36, dmg: 10, count: 3, fan: 0.18, pierce: 3, speed: 30, reach: 17, width: 0.3, chill: 1, splinter: 3, shardDmg: 4 },
    { cd: 0.34, dmg: 11.5, count: 3, fan: 0.18, pierce: 4, speed: 30, reach: 18, width: 0.3, chill: 1, splinter: 3, shardDmg: 4, frostLine: 2 },
    { cd: 0.32, dmg: 12, count: 3, fan: 0.18, pierce: 5, speed: 32, reach: 18, width: 0.32, chill: 1, splinter: 3, shardDmg: 6, frostLine: 2, glacierEvery: 6, glacierDmg: 40, glacierShard: 6 },
  ],
  chainLightning: [
    { cd: 0.55, dmg: 7, chains: 3, jumpR: 5, falloff: 0.88, restrike: 0, bolts: 1 },
    { cd: 0.55, dmg: 7.5, chains: 4, jumpR: 5.5, falloff: 0.88, restrike: 0, bolts: 2 },
    { cd: 0.5, dmg: 8, chains: 4, jumpR: 6, falloff: 0.88, restrike: 0, bolts: 2, fork: 0.35 },
    { cd: 0.5, dmg: 9, chains: 5, jumpR: 6, falloff: 0.88, restrike: 0, bolts: 2, fork: 0.35, overcharge: 1 },
    { cd: 0.45, dmg: 10, chains: 5, jumpR: 6.5, falloff: 0.9, restrike: 0, bolts: 2, fork: 0.35, overcharge: 1, skyEvery: 6, skyDmg: 70, skyBlast: 25 },
  ],
  fireball: [
    { cd: 1.1, dmg: 30, count: 1, radius: 2.5, speed: 20, burn: 4 },
    { cd: 1.1, dmg: 34, count: 1, radius: 2.7, speed: 20, burn: 4.5 },
    { cd: 1.0, dmg: 38, count: 1, radius: 2.9, speed: 21, burn: 5, kindling: 1, kindleDmg: 12 },
    { cd: 1.0, dmg: 36, count: 2, radius: 2.9, speed: 22, burn: 5.5, spread: 2.4, kindling: 1, kindleDmg: 14, pool: 3, poolDps: 7 },
    { cd: 0.9, dmg: 40, count: 2, radius: 3.0, speed: 22, burn: 6, spread: 2.4, kindling: 1, kindleDmg: 16, pool: 3, poolDps: 8, greatEvery: 4, greatDmg: 110, greatR: 5, ring: 4, ringDps: 12 },
  ],
  stoneSpires: [
    { cd: 0.9, dmg: 60, radius: 2.6, delay: 0.45, ring: 0 },
    { cd: 0.9, dmg: 66, radius: 2.8, delay: 0.45, ring: 6, ringR: 1, ringDmg: 30 },
    { cd: 0.85, dmg: 73, radius: 3.0, delay: 0.42, ring: 6, ringR: 1, ringDmg: 34, pillar: 4 },
    { cd: 0.85, dmg: 82, radius: 3.0, delay: 0.42, ring: 8, ringR: 1, ringDmg: 38, pillar: 4, aftershock: 0.5 },
    { cd: 0.8, dmg: 100, radius: 3.2, delay: 0.4, ring: 8, ringR: 1, ringDmg: 48, pillar: 4, aftershock: 0.5, starEvery: 4, pillarBlast: 30 },
  ],
};

const PROTOTYPE: Record<string, Omit<CastProfile, 'prototype'>> = {
  emberBolt: { castType: 'aimed', range: 14, aoe: 0, mana: [0, 0, 0, 0, 0], useful: 1.5, channel: 0 },
  frostLances: { castType: 'aimed', range: 16, aoe: 0, mana: [0, 0, 0, 0, 0], useful: 1.2, channel: 0 },
  chainLightning: { castType: 'target', range: 14, aoe: 0, mana: [0, 0, 0, 0, 0], useful: MANA.snap, channel: 0 },
  fireball: { castType: 'aimed', range: 16, aoe: 2.5, mana: [14, 15, 16, 17, 18], useful: 3, channel: 0 },
  stoneSpires: { castType: 'ground', range: 13, aoe: 2.6, mana: [28, 29, 30, 31, 32], useful: 2.6, channel: 0 },
};

/** Generic cast types (all non-prototype spells). Fusions inherit the majority parent's type; a 1–1 tie is broken by
 *  the fused spell's own shape (noted per entry). */
export const GENERIC_CAST: Record<string, { castType: CastType; aoe: number; channel?: number; manaMul?: number }> = {
  tidalWave: { castType: 'cone', aoe: 0 },
  miasma: { castType: 'ground', aoe: 3 },
  galeBlades: { castType: 'aimed', aoe: 0 },
  prismRay: { castType: 'beam', aoe: 0, channel: 1.0, manaMul: 1.6 },   // outlier cap: in-run DPS was ~3.6× the generic median
  umbralField: { castType: 'ground', aoe: 3.5 },
  gravityWell: { castType: 'ground', aoe: 5 },
  hellfire: { castType: 'ground', aoe: 4 },            // evolves fireball (aimed) but lands meteors on a point
  thunderstorm: { castType: 'self', aoe: 0 },
  absoluteZero: { castType: 'self', aoe: 0 },
  infernoTornado: { castType: 'aimed', aoe: 0 },       // fireball aimed + galeBlades aimed → aimed (majority)
  stormDeluge: { castType: 'ground', aoe: 7 },         // tidalWave cone + chainLightning target → tie → ground (rain field)
  emSingularity: { castType: 'ground', aoe: 6 },       // chainLightning target + gravityWell ground → tie → ground (singularity)
  thermalShock: { castType: 'aimed', aoe: 5 },         // fireball aimed + frostLances aimed → aimed (field at the aim point)
};

export function genericProfile(id: string, autoCds: readonly number[], range: number): CastProfile {
  const g = GENERIC_CAST[id] ?? { castType: 'aimed' as CastType, aoe: 0 };
  const mana = autoCds.map(cd => (cd <= 0.8 ? 0 : Math.round(cd * 6 * (g.manaMul ?? 1))));
  const useful = g.castType === 'self' ? Math.max(4, range * 0.6) : g.aoe > 0 ? g.aoe : 1.5;
  return { castType: g.castType, range, aoe: g.aoe, mana, useful, channel: g.channel ?? 0, prototype: false };
}
/** Manual cooldown for generic spells (short: mana is their limiter). */
export function genericCooldown(autoCd: number): number { return Math.max(0.5, Math.round(autoCd * 0.6 * 100) / 100); }

export function prototypeProfile(id: string): CastProfile | null {
  const p = PROTOTYPE[id];
  return p ? { ...p, prototype: true } : null;
}

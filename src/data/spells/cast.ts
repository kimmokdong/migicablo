// Manual-casting profiles — CASTING MODEL v2 (GAME_DESIGN.md top box 2, SPELL_DATABASE.md §0.6). Pure data.
// ALL NUMBERS ARE PLACEHOLDERS (user decision 2026-12-11: balance comes later).
//
// Every spell sits in one cell of the grid  input model × aim:
//   input  rapid     hold; small mana per cast + short cooldown (combat v3, 2026-12-12: no free attack any more; at
//                    empty mana a held rapid spell fires whenever regeneration has paid for the next cast)
//          tap       one cast per ready cooldown while held; mana per cast (tidalWave: limited by its long cooldown)
//          channel   active while held; drains `mana[level]` PER SECOND (regen keeps running); no cooldown; needs
//                    MANA.channelMin to start; stops on release or at 0 mana; the player moves at MANA.channelSlow
//          sustained one press starts an effect lasting N s; mana per cast; the cooldown starts when the effect ENDS
//                    (the effect = the spell's `anchor` FxEntity kind; while one is alive the cooldown does not tick)
//   aim    direction from the player toward the cursor · point at the cursor's ground point · none around the player
//
// Field meanings (CastProfile):
//   input / aim / shape  see above; shape = reticle hint ('line' | 'cone' | 'beam' | 'circle' | 'self')
//   castType  @deprecated mapping for old UI code: direction → aimed/cone/beam, point → ground, none → self
//   range     max distance player → aim point (the aim point is clamped to it), or the reach of the spell
//   aoe       reticle radius at the aim point for point spells (0 = none)
//   mana      per level: mana per cast (rapid: small) — channel: mana PER SECOND
//   anchor    sustained: FxEntity kind whose lifetime is "the effect" (cooldown waits for it)
//   prototype true = the level `radius` param is the real hit radius at the aim point (reticle uses it)

import type { SpellLevel } from '../defs';
import type { AimType, CastType, InputModel } from '../../sim/api';

export const MANA = {
  max: 100,
  regen: 6,              // per second (runs while channelling too)
  faceAimT: 0.35,        // player.yaw faces the aim direction for this long after a cast
  channelSlow: 0.5,      // move speed multiplier while channelling
  channelMin: 10,        // a channel needs this much mana to START
  legacyAim: 25,         // no aim point given: aim at the nearest enemy within this range (bots / legacy callers)
  snap: 4,               // direction/point spells: t.idx = the enemy nearest the aim point within this radius (info only)
  lineAssist: 1,         // chainLightning: assist half-width of the aim line (m, + enemy radius)
  // ---- mana recovery — COMBAT v3 Stage A (2026-12-12, docs/game/combat-v3-mana-reactions.md): three sources only —
  // base regeneration, passives (manaRegen / maxMana mods) and elemental reactions. No mana on hit, none on kill.
  reactionPerEnemy: 3,   // a reaction caused by a player spell refunds this × the enemies it affected (target included)
  reactionCapPerSec: 9,  // at most this much reaction mana per second (budget resets every whole second)
  costCap: 0.5,          // max manaCost reduction (ModValues.manaCost)
} as const;

export type Shape = 'line' | 'cone' | 'beam' | 'circle' | 'self';

export interface CastProfile {
  input: InputModel;
  aim: AimType;
  shape: Shape;
  castType: CastType;
  range: number;
  aoe: number;
  mana: number[];        // per level (channel: per second)
  anchor: string;        // sustained only ('' otherwise)
  prototype: boolean;
}

/** Old cast type for the deprecated SpellSlotView.castType / offer-card label. */
export function legacyCastType(aim: AimType, shape: Shape): CastType {
  if (aim === 'point') return 'ground';
  if (aim === 'none') return 'self';
  return shape === 'cone' ? 'cone' : shape === 'beam' ? 'beam' : 'aimed';
}

// ---------------------------------------------------------------------------------------------------------------
// Level rows. MANUAL_LEVELS are merged over the authored rows (base.ts) so every other key survives; REPLACE_LEVELS
// (the spells re-cut for v2) replace the authored rows entirely.
// Numbers at a glance (Lv1 → Lv5):
// (combat v3 Stage A, 2026-12-12: rapid spells cost mana; chainLightning is a tap; fireball is the fire rapid)
//   frostLances    rapid × direction  cd 0.40→0.34  3 mana   12→19 per lance, ONE line, pierce 2 → 4
//   chainLightning tap × direction    cd 1.2→1.1    9→11     24→34 first hit along the aim line (4 → 6 targets)
//   fireball       rapid × direction  cd 0.5→0.46   4 mana   15→23 blast r1.5→1.7 + Burn
//   tidalWave      tap × direction    cd 7→6        8→10     wall half-width 2.5→3.5, 18–20 m, carries 4→7 m
//   stoneSpires    tap × point        cd 0.9→0.8    28→32    60→100 r2.6→3.2 after 0.45→0.4 s
//   prismRay       channel × direction  11→13 /s (v3; was 16→18)   5→7 per 0.1 s tick, reach 12→16, width 0.7→1.1
//   umbralField    channel × point      9→10 /s (v3; was 12→14)   7→10 per 0.25 s tick, r3→3.8, follows the cursor ≤ 9 m/s
//   galeBlades     sustained × none   cd 12 after   26       6→7.5 s of blades r3.2, 0.25 s ticks
//   miasma         sustained × none   cd 11→10 after 18      5→6 s of trail, a cloud every 1.2 m
//   gravityWell    sustained × point  cd 8→7 after  24       3 s pull → implosion
// Combat v3 second pass (2026-12-12) — every base spell's Lv5 verdict into 0.75–1.3× of the base median (balance harness
// at ×24 enemy HP; chainLightning stays ≈1.45×, all of it Shock control + reaction-partner value, its damage is median):
//   fireball 17→28 · tidalWave 41.5→63 · frostLances 9.5→16.5 · chainLightning 11→17.5, chains 3→5 · miasma poison cap
//   24→44 (its damage is the poison stacks; the puff 12→13.5) · galeBlades 109.5→150 per hit, r 4.5→5 (contact is rare
//   while kiting) · stoneSpires 75→125 · prismRay 4.5→5.6 per tick · umbralField 6→10 per tick · gravityWell via TUNE.
// The per-level lines above this block are the Stage A drafts.
// M2 (rows authored in evolutions.ts / fusions.ts, DESIGNED_ROWS):
//   hellfire       rapid × direction  cd 0.6→0.58   5 mana     30→36 blast r2→2.2 (heavy) + burning patch r1.5, ≤ 4  (v3)
//   glacierLances  rapid × direction  cd 0.42→0.40  3 mana   16→18 per lance (1 → 2, one line), statues shatter 4→6 shards
//   arcLash        tap × direction    cd 1.2→1.1    12→13    36→40 first hit, 6→8 jumps, fork 30→50 %, re-strike  (v3)
//   stormDeluge    sustained × none   cd 9 after    30→34    6→7 s of rain r9→10 around the player, bolts on wet enemies
// M3 (rows in evolutions.ts, DESIGNED_ROWS):
//   greatTsunami   tap × direction    cd 7→6.5      11→13    wall hw 4.5, 24 m + backwash 10 m
//   plagueSpores   sustained × none   cd 11→10 after 22→24   trail 6 s, spores → burst clouds (cap 4→6)
//   eyeOfStorm     sustained × none   cd 12 after   30→34    7→7.5 s storm growing +40 %, 6→8 blades thrown every 1.5→1 s
//   tectonicShift  tap × point        cd 1→0.95     36→40    centre 120→140 + fault line(s) 55→65, rubble at the ends
//   sanctumPrisms  channel × direction  13 /s (v3)   3→5 beams from a prism 2.5 m ahead, 5→6 per 0.1 s
//   voidVeil       channel × point      11→12 /s (v3)   field r3.6→4.2, blind 1 s, shades 2→4
//   singularity    sustained × point  cd 9→8.5 after 26→27  pull 4 s, implosion r3.5→4, 4→6 orbiting debris
// M4 fusions (rows in fusions.ts, DESIGNED_ROWS):
//   infernoTornado sustained × direction cd 10→9 after 32→36  launched 12 m along the aim, 6→8 s
//   emSingularity  sustained × point   cd 9→8.5 after 22→24  core at the cursor, tethers 8, discharge after 3 s
//   thermalShock   tap × point         cd 1.5→1.4    18→22    cold r4→4.5 + meteor heat after 0.8 s, fractures
export const MANUAL_LEVELS: Record<string, Array<Partial<SpellLevel>>> = {
  // combat v3 Stage A (2026-12-12): frostLances stays rapid with a small cost — ONE narrow line (count 1; extra
  // projectiles from passives fly 0.05 rad apart, still one line), pierce 2 → 4.
  frostLances: [
    { cd: 0.40, dmg: 9.5, count: 1, fan: 0.05, pierce: 2, speed: 28, reach: 16, width: 0.3, chill: 1 },
    { cd: 0.38, dmg: 11, count: 1, fan: 0.05, pierce: 3, speed: 28, reach: 16, width: 0.3, chill: 1 },
    { cd: 0.36, dmg: 12.5, count: 1, fan: 0.05, pierce: 3, speed: 30, reach: 17, width: 0.3, chill: 1, splinter: 3, shardDmg: 4 },
    { cd: 0.35, dmg: 14.5, count: 1, fan: 0.05, pierce: 4, speed: 30, reach: 18, width: 0.3, chill: 1, splinter: 3, shardDmg: 5, frostLine: 2 },
    { cd: 0.34, dmg: 16.5, count: 1, fan: 0.05, pierce: 4, speed: 32, reach: 18, width: 0.32, chill: 1, splinter: 3, shardDmg: 6, frostLine: 2, glacierEvery: 6, glacierDmg: 35, glacierShard: 6 },
  ],
  // combat v3 Stage A: chainLightning leaves the rapid cell → tap × direction, ~10 mana, 1.2 s; chain identity unchanged
  // (aim line → first enemy → jumps with falloff, Shock), damage raised for a costly spell, chains 4 → 6.
  chainLightning: [
    { cd: 1.2, dmg: 11, chains: 3, jumpR: 5.5, falloff: 0.88, restrike: 0, bolts: 1 },
    { cd: 1.2, dmg: 13, chains: 4, jumpR: 5.5, falloff: 0.88, restrike: 0, bolts: 1 },
    { cd: 1.15, dmg: 14, chains: 4, jumpR: 6, falloff: 0.88, restrike: 0, bolts: 2, fork: 0.35 },
    { cd: 1.15, dmg: 15.5, chains: 5, jumpR: 6, falloff: 0.88, restrike: 0, bolts: 2, fork: 0.35, overcharge: 1 },
    { cd: 1.1, dmg: 17.5, chains: 5, jumpR: 6.5, falloff: 0.9, restrike: 0, bolts: 2, fork: 0.35, overcharge: 1, skyEvery: 4, skyDmg: 48, skyBlast: 16 },
  ],
  // combat v3 Stage A: fireball becomes the fire RAPID spell — short cooldown, small cost, a small blast (r 1.5) that
  // still applies Burn. One orb per cast (extra orbs only from passives); Lv5 Great Orb every 8th cast.
  fireball: [
    { cd: 0.5, dmg: 17, count: 1, radius: 1.8, speed: 22, burn: 3 },
    { cd: 0.5, dmg: 21, count: 1, radius: 1.8, speed: 22, burn: 3.5 },
    { cd: 0.48, dmg: 26, count: 1, radius: 1.9, speed: 23, burn: 4, kindling: 1, kindleDmg: 8 },
    { cd: 0.47, dmg: 27, count: 1, radius: 1.9, speed: 24, burn: 4, spread: 1.6, kindling: 1, kindleDmg: 10, pool: 2, poolDps: 5 },
    { cd: 0.46, dmg: 28, count: 1, radius: 2.0, speed: 24, burn: 4.5, spread: 1.6, kindling: 1, kindleDmg: 12, pool: 2, poolDps: 6, greatEvery: 8, greatDmg: 70, greatR: 3.5, ring: 3, ringDps: 10 },
  ],
  stoneSpires: [
    { cd: 1.3, dmg: 75, radius: 2.6, delay: 0.45, ring: 0 },
    { cd: 1.3, dmg: 82.5, radius: 2.8, delay: 0.45, ring: 6, ringR: 1, ringDmg: 37.5 },
    { cd: 1.25, dmg: 100, radius: 3.0, delay: 0.42, ring: 6, ringR: 1, ringDmg: 42.5, pillar: 4 },
    { cd: 1.2, dmg: 110.5, radius: 3.0, delay: 0.42, ring: 8, ringR: 1, ringDmg: 47.5, pillar: 4, aftershock: 0.5 },
    { cd: 1.2, dmg: 125, radius: 3.2, delay: 0.4, ring: 8, ringR: 1, ringDmg: 60, pillar: 4, aftershock: 0.5, starEvery: 4, pillarBlast: 37.5 },
  ],
  // gravityWell keeps its authored behaviour rows; v2 only changes the cadence (long cooldown after the effect, 3 s pull)
  gravityWell: [
    { cd: 8, life: 3 }, { cd: 8, life: 3 }, { cd: 7.5, life: 3 }, { cd: 7.5, life: 3 }, { cd: 7, life: 3 },
  ],
};

export const REPLACE_LEVELS: Record<string, SpellLevel[]> = {
  // tidalWave: a wide wall of water launched along the aim. width = half-width of the wall front · reach = travel ·
  // speed m/s · thick = wall depth · carry = metres an enemy is swept along (elite ×0.33, mini-boss ×0.15, boss 0) ·
  // wet s · puddleEvery = one puddle per N m travelled (puddleR, puddleLife) · second = a second wave N s later ·
  // tall = the wall hits floating enemies fully (no groundOnly half damage).
  tidalWave: [
    { cd: 7, dmg: 41.5, width: 2.5, reach: 18, speed: 11, thick: 1.4, carry: 4, wet: 4, puddleEvery: 6, puddleR: 1.6, puddleLife: 7 },
    { cd: 7, dmg: 46, width: 3.5, reach: 18, speed: 11, thick: 1.4, carry: 4, wet: 4, puddleEvery: 6, puddleR: 1.6, puddleLife: 7 },
    { cd: 6.5, dmg: 52, width: 3.5, reach: 20, speed: 12, thick: 1.4, carry: 7, wet: 4.5, puddleEvery: 6, puddleR: 1.6, puddleLife: 7 },
    { cd: 6.5, dmg: 57.5, width: 3.5, reach: 20, speed: 12, thick: 1.4, carry: 7, wet: 4.5, puddleEvery: 3.5, puddleR: 2, puddleLife: 8 },
    { cd: 6, dmg: 63, width: 3.5, reach: 20, speed: 12, thick: 1.6, carry: 7, wet: 5, puddleEvery: 3.5, puddleR: 2, puddleLife: 8, second: 0.6, tall: 1 },
  ],
  // prismRay: channelled beam. dmg per tick (tick s) to everything on the beam · reach · width (full) · turn rad/s cap ·
  // refract: first enemy hit splits the beam ±30°, 8 m, 50 % · twin: two beams at ±twin rad around the aim.
  // cd is unused (channels have no cooldown).
  prismRay: [
    { cd: 0.2, dmg: 4.5, tick: 0.1, reach: 12, width: 0.7, turn: 5 },
    { cd: 0.2, dmg: 4.6, tick: 0.1, reach: 12, width: 1.1, turn: 5 },
    { cd: 0.2, dmg: 5.6, tick: 0.1, reach: 16, width: 1.1, turn: 5.5 },
    { cd: 0.2, dmg: 5.6, tick: 0.1, reach: 16, width: 1.1, turn: 5.5, refract: 1 },
    { cd: 0.2, dmg: 5.6, tick: 0.1, reach: 16, width: 1.1, turn: 6, refract: 1, twin: 0.14 },
  ],
  // umbralField: channelled dark field at the cursor. dmg per tick (tick s) · radius · speed = max m/s toward the cursor ·
  // curse (+taken) · linger s after leaving · slow inside · wraiths (death rule) · drain = extra lifesteal fraction vs
  // cursed (capped by COMBAT.lifestealCapPerSecond) · second = radius fraction of a second field around the player.
  umbralField: [
    { cd: 0.2, dmg: 6, tick: 0.25, radius: 3, speed: 9, curse: 0.15, linger: 1.5, drain: 0.12 },
    { cd: 0.2, dmg: 6.5, tick: 0.25, radius: 3.8, speed: 9, curse: 0.15, linger: 1.5, drain: 0.12 },
    { cd: 0.2, dmg: 7.5, tick: 0.25, radius: 3.8, speed: 9, curse: 0.15, linger: 1.5, drain: 0.12, slow: 0.25, wraiths: 1 },
    { cd: 0.2, dmg: 9, tick: 0.25, radius: 3.8, speed: 10, curse: 0.15, linger: 1.5, drain: 0.3, slow: 0.25, wraiths: 1 },
    { cd: 0.2, dmg: 10, tick: 0.25, radius: 3.8, speed: 10, curse: 0.2, linger: 1.5, drain: 0.3, slow: 0.25, wraiths: 1, second: 0.6 },
  ],
  // galeBlades: blades whirl around the player for `dur` s. dmg per hit, one hit per enemy per `rehit` s, ticking every
  // 0.25 s inside `radius` · count blades (damage × count / 3; visual blades) · knock m outward · lift: Airborne s
  // (at most once per enemy per 2.5 s) · cyclone: on expiry a cyclone stays this many s (cycloneDmg per 0.5 s).
  galeBlades: [
    { cd: 12, dmg: 109.5, dur: 6, radius: 4.5, count: 3, rehit: 0.5, knock: 1.2 },
    { cd: 12, dmg: 112.5, dur: 7.5, radius: 4.5, count: 3, rehit: 0.5, knock: 1.2 },
    { cd: 12, dmg: 128, dur: 7.5, radius: 4.8, count: 3, rehit: 0.5, knock: 1.2, lift: 0.8 },
    { cd: 12, dmg: 146, dur: 7.5, radius: 4.8, count: 5, rehit: 0.5, knock: 1.4, lift: 0.8 },
    { cd: 12, dmg: 150, dur: 7.5, radius: 5, count: 5, rehit: 0.5, knock: 1.4, lift: 0.8, cyclone: 3, cycloneDmg: 105 },
  ],
  // miasma: for `dur` s after the cast the player leaves a poison cloud every `drop` m walked. dmg = the first puff's
  // impact (r = radius) · radius / life of each cloud · tick s, stacks per tick · contagion (death rule) · drift: clouds
  // creep toward enemies (m/s; 0 = stay) · pulse s / burst / stackCap as the authored cloud behaviour.
  miasma: [
    { cd: 11, dmg: 12, dur: 5, drop: 1.2, radius: 1.5, life: 3.5, tick: 0.5, stacks: 1, drift: 0, stackCap: 24 },
    { cd: 11, dmg: 12.5, dur: 5, drop: 1.2, radius: 2, life: 3.5, tick: 0.5, stacks: 1, drift: 0, stackCap: 28 },
    { cd: 11, dmg: 13, dur: 5.5, drop: 1.2, radius: 2, life: 5, tick: 0.5, stacks: 2, drift: 0, contagion: 1, stackCap: 32 },
    { cd: 10.5, dmg: 13, dur: 5.5, drop: 1.2, radius: 2, life: 5, tick: 0.5, stacks: 2, drift: 0.7, contagion: 1, stackCap: 36 },
    { cd: 10, dmg: 13.5, dur: 6, drop: 1.2, radius: 2, life: 5, tick: 0.5, stacks: 2, drift: 0.7, contagion: 1, pulse: 2, burst: 3, stackCap: 44 },
  ],
};

// ---------------------------------------------------------------------------------------------------------------
type ProfileRow = Omit<CastProfile, 'prototype' | 'castType' | 'anchor'> & { anchor?: string };
const BASE: Record<string, ProfileRow> = {
  // combat v3 Stage A (2026-12-12): the rapid cell is fireball + frostLances (small cost); chainLightning is a tap
  frostLances: { input: 'rapid', aim: 'direction', shape: 'line', range: 16, aoe: 0, mana: [3, 3, 3, 3, 3] },
  chainLightning: { input: 'tap', aim: 'direction', shape: 'line', range: 14, aoe: 0, mana: [9, 9, 10, 10, 11] },
  fireball: { input: 'rapid', aim: 'direction', shape: 'line', range: 16, aoe: 1.8, mana: [4, 4, 4, 4, 4] },
  tidalWave: { input: 'tap', aim: 'direction', shape: 'beam', range: 18, aoe: 0, mana: [8, 8, 9, 9, 10] },
  // third pass: 28→32 mana per 0.8–0.9 s was ~35 mana/s held — it starved the starter (pair-earth died at 2.4 min)
  stoneSpires: { input: 'tap', aim: 'point', shape: 'circle', range: 13, aoe: 2.6, mana: [16, 17, 18, 19, 20] },
  // combat v3 Stage A: channels re-tuned for the income without hit / kill refunds (see the header table)
  prismRay: { input: 'channel', aim: 'direction', shape: 'beam', range: 12, aoe: 0, mana: [11, 11, 12, 12, 13] },
  umbralField: { input: 'channel', aim: 'point', shape: 'circle', range: 12, aoe: 3, mana: [9, 9, 10, 10, 10] },
  galeBlades: { input: 'sustained', aim: 'none', shape: 'self', range: 3.2, aoe: 0, mana: [26, 26, 27, 27, 28], anchor: 'galeStorm' },
  miasma: { input: 'sustained', aim: 'none', shape: 'self', range: 2, aoe: 0, mana: [18, 18, 19, 19, 20], anchor: 'miasmaTrail' },
  gravityWell: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 5, mana: [24, 24, 25, 25, 26], anchor: 'gravityWell' },
  // ---- milestone M2 (2026-12-11): evolutions keep their base spell's cell and mana class (SPELL_DATABASE §0.6 rule 1);
  // tier II cost ≈ ×1.25 of the base's top cost. Fusions may change cells.
  hellfire: { input: 'rapid', aim: 'direction', shape: 'line', range: 16, aoe: 2, mana: [5] },             // = fireball (combat v3: rapid)
  glacierLances: { input: 'rapid', aim: 'direction', shape: 'line', range: 18, aoe: 0, mana: [3] },       // = frostLances
  arcLash: { input: 'tap', aim: 'direction', shape: 'line', range: 15, aoe: 0, mana: [13] },            // = chainLightning (combat v3: tap)
  stormDeluge: { input: 'sustained', aim: 'none', shape: 'self', range: 9, aoe: 0, mana: [34], anchor: 'stormDeluge' },
  // ---- milestone M3 (2026-12-11): the other seven evolutions, each in its base spell's cell and mana class
  greatTsunami: { input: 'tap', aim: 'direction', shape: 'beam', range: 24, aoe: 0, mana: [13] },              // = tidalWave (cd-limited)
  plagueSpores: { input: 'sustained', aim: 'none', shape: 'self', range: 2, aoe: 0, mana: [24], anchor: 'miasmaTrail' },
  eyeOfStorm: { input: 'sustained', aim: 'none', shape: 'self', range: 3.6, aoe: 0, mana: [34], anchor: 'galeStorm' },
  tectonicShift: { input: 'tap', aim: 'point', shape: 'circle', range: 13, aoe: 6, mana: [24] },                // = stoneSpires
  sanctumPrisms: { input: 'channel', aim: 'direction', shape: 'beam', range: 14, aoe: 0, mana: [13] },         // per second (v3: was 20–22)
  voidVeil: { input: 'channel', aim: 'point', shape: 'circle', range: 12, aoe: 3.6, mana: [12] },               // per second (v3: was 15–17)
  singularity: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [27], anchor: 'gravityWell' },
  // ---- milestone M4 (2026-12-11): the three classified-only fusions, re-authored (cell from SPELL_DATABASE §0.6 index)
  infernoTornado: { input: 'sustained', aim: 'direction', shape: 'line', range: 14, aoe: 0, mana: [36], anchor: 'infernoTornado' }, // high: a lasting summon, 가끔
  emSingularity: { input: 'sustained', aim: 'point', shape: 'circle', range: 14, aoe: 8, mana: [24], anchor: 'emSingularity' },   // mid: eats the lightning rapid
  thermalShock: { input: 'tap', aim: 'point', shape: 'circle', range: 12, aoe: 4, mana: [22] },                                 // mid: 자주, eats the ice rapid
  // ---- milestone M5a (2026-12-11): Tier S batch A (reasons in each behaviour file header)
  whiteout: { input: 'sustained', aim: 'direction', shape: 'line', range: 22, aoe: 0, mana: [24], anchor: 'whiteoutFront' },     // mid: eats the ice rapid, control
  plagueFlood: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [22], anchor: 'plagueFlood' },      // mid: slow area denial
  magmaEruption: { input: 'sustained', aim: 'point', shape: 'circle', range: 14, aoe: 8, mana: [34], anchor: 'magmaVent' },     // high: artillery that reshapes ground
  crystalGlacier: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 7, mana: [24], anchor: 'glacierWall' },  // mid: defensive wall, eats the ice rapid
  artificialSun: { input: 'sustained', aim: 'none', shape: 'self', range: 12, aoe: 0, mana: [36], anchor: 'artificialSun' },     // high: long autonomous uptime
  eventHorizon: { input: 'sustained', aim: 'point', shape: 'circle', range: 14, aoe: 8, mana: [32], anchor: 'eventHorizon' },   // high: erases enemies
  venomHurricane: { input: 'sustained', aim: 'none', shape: 'self', range: 12, aoe: 0, mana: [26], anchor: 'venomHurricane' }, // mid: no-aim tax
  eclipse: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [22], anchor: 'eclipse' },              // mid: slow debuff zone
  // ---- milestone M5b (2026-12-11): Tier A (reasons in each behaviour file header). Taps: 자주 = short cd / mid mana,
  // 가끔 = long cd. Channels: mana per second.
  plasmaOrb: { input: 'tap', aim: 'direction', shape: 'line', range: 12, aoe: 3.5, mana: [18] },                      // mid, 자주 (cd 3)
  steamGeyser: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 5, mana: [22], anchor: 'geyserRune' },  // mid: trap field
  meteorFall: { input: 'tap', aim: 'point', shape: 'circle', range: 16, aoe: 4.5, mana: [34] },                       // high, 가끔 (cd 6)
  solarFocus: { input: 'channel', aim: 'point', shape: 'circle', range: 14, aoe: 2, mana: [15] },                     // per second (v3: was 18–20)
  blackFlame: { input: 'tap', aim: 'direction', shape: 'line', range: 14, aoe: 1.5, mana: [16] },                     // mid, 자주 (cd 3)
  blazingBile: { input: 'channel', aim: 'direction', shape: 'cone', range: 8, aoe: 0, mana: [14] },                    // per second (v3: was 16–18)
  abyssGate: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 4, mana: [24], anchor: 'abyssGateA' },  // mid: control
  crystalConductor: { input: 'rapid', aim: 'direction', shape: 'line', range: 12, aoe: 0, mana: [3] },                   // rapid, small cost (combat v3)
  stasisHex: { input: 'tap', aim: 'point', shape: 'circle', range: 12, aoe: 4, mana: [22] },                          // mid, 가끔 (cd 7)
  auroraVeil: { input: 'sustained', aim: 'direction', shape: 'line', range: 6, aoe: 0, mana: [24], anchor: 'auroraVeil' },  // mid: defence
  thunderDiscs: { input: 'tap', aim: 'direction', shape: 'line', range: 10, aoe: 0, mana: [14] },                     // low-mid, 자주 (cd 2.5)
  flashRail: { input: 'tap', aim: 'direction', shape: 'beam', range: 30, aoe: 0, mana: [18] },                        // mid, 자주 (cd 3)
  thunderRavens: { input: 'tap', aim: 'direction', shape: 'line', range: 14, aoe: 0, mana: [24] },                    // mid, 가끔 (cd 7)
  fungalColony: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [22], anchor: 'fungalColony' },  // mid: slow ramp
  sinkhole: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 4, mana: [30], anchor: 'sinkhole' },  // high: removal
  // ---- milestone M5c (2026-12-11): Tier B (reasons in each behaviour file header)
  frozenTide: { input: 'sustained', aim: 'direction', shape: 'cone', range: 9, aoe: 0, mana: [24], anchor: 'iceSheet' },          // mid: control surface
  waterspout: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 3, mana: [24], anchor: 'waterspout' },      // mid: lift and slam
  mudGolem: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 0, mana: [34], anchor: 'mudGolem' },         // high: 12 s tank summon
  rainbowLens: { input: 'channel', aim: 'direction', shape: 'cone', range: 16, aoe: 0, mana: [14] },                     // per second (v3: was 16–18)
  tidalLock: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 7, mana: [24], anchor: 'tidalLock' },       // mid: displacement
  rimeSkimmer: { input: 'tap', aim: 'direction', shape: 'line', range: 10, aoe: 0, mana: [16] },                        // mid, 자주 (cd 3)
  cometOrbit: { input: 'sustained', aim: 'none', shape: 'self', range: 14, aoe: 0, mana: [26], anchor: 'iceComet' },        // mid: no-aim uptime
  toxicCurrent: { input: 'tap', aim: 'direction', shape: 'line', range: 12, aoe: 0, mana: [12] },                       // low, 자주 (cd 1.6)
  telluricSurge: { input: 'tap', aim: 'direction', shape: 'line', range: 16, aoe: 0, mana: [16] },                      // mid, 자주 (cd 2.6)
  toxicRadiance: { input: 'sustained', aim: 'none', shape: 'self', range: 7, aoe: 0, mana: [24], anchor: 'toxicRadiance' },  // mid: no-aim uptime
  plagueThralls: { input: 'tap', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [18] },                        // mid, 자주 (cd 4)
  toxicCondensate: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [22], anchor: 'condenser' },  // mid: redistributor
  duneWake: { input: 'sustained', aim: 'none', shape: 'self', range: 4, aoe: 0, mana: [22], anchor: 'duneWake' },          // mid: kiting uptime
  mirage: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 2.5, mana: [24], anchor: 'mirageDecoy' },      // mid: decoys
  wailingGale: { input: 'tap', aim: 'direction', shape: 'cone', range: 10, aoe: 0, mana: [16] },                        // mid, 자주 (cd 3)
  vacuumCorridor: { input: 'tap', aim: 'direction', shape: 'beam', range: 18, aoe: 0, mana: [22] },                     // mid, 자주 (cd 4.5)
  sanctuaryMonolith: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 6, mana: [30], anchor: 'sanctuaryMonolith' }, // high: heal + ward
  graveGrasp: { input: 'sustained', aim: 'point', shape: 'circle', range: 12, aoe: 8, mana: [24], anchor: 'graveGrasp' },     // mid: snare + execute
};
/** Spells whose authored level rows are already manual-casting numbers (no auto → manual cooldown conversion). */
export const DESIGNED_ROWS: ReadonlySet<string> = new Set(['hellfire', 'glacierLances', 'arcLash', 'stormDeluge',
  'greatTsunami', 'plagueSpores', 'eyeOfStorm', 'tectonicShift', 'sanctumPrisms', 'voidVeil', 'singularity',
  'infernoTornado', 'emSingularity', 'thermalShock',
  'whiteout', 'plagueFlood', 'magmaEruption', 'crystalGlacier', 'artificialSun', 'eventHorizon', 'venomHurricane', 'eclipse',
  'plasmaOrb', 'steamGeyser', 'meteorFall', 'solarFocus', 'blackFlame', 'blazingBile', 'abyssGate', 'crystalConductor',
  'stasisHex', 'auroraVeil', 'thunderDiscs', 'flashRail', 'thunderRavens', 'fungalColony', 'sinkhole',
  'frozenTide', 'waterspout', 'mudGolem', 'rainbowLens', 'tidalLock', 'rimeSkimmer', 'cometOrbit', 'toxicCurrent', 'telluricSurge',
  'toxicRadiance', 'plagueThralls', 'toxicCondensate', 'duneWake', 'mirage', 'wailingGale', 'vacuumCorridor', 'sanctuaryMonolith', 'graveGrasp']);
/** Spells whose level `radius` is the hit radius at the aim point (reticle). */
const RADIUS_RETICLE = new Set(['fireball', 'stoneSpires', 'umbralField', 'hellfire', 'voidVeil', 'thermalShock', 'meteorFall', 'stasisHex', 'sinkhole', 'waterspout', 'tidalLock']);

/** Fused spells not redesigned yet: classified into the cell their CURRENT behaviour already has.
 *  Mana / cooldown stay on the generic formula (genericProfile / genericCooldown). */
export const GENERIC_CAST: Record<string, { input: InputModel; aim: AimType; shape: Shape; aoe: number; anchor?: string; manaMul?: number }> = {
  // M4 (2026-12-11): empty — infernoTornado, emSingularity and thermalShock were re-authored (BASE table, DESIGNED_ROWS).
};

export function genericProfile(id: string, autoCds: readonly number[], range: number): CastProfile {
  const g = GENERIC_CAST[id] ?? { input: 'tap' as InputModel, aim: 'direction' as AimType, shape: 'line' as Shape, aoe: 0 };
  const mana = autoCds.map(cd => (cd <= 0.8 ? 0 : Math.round(cd * 6 * (g.manaMul ?? 1))));
  return {
    input: g.input, aim: g.aim, shape: g.shape, castType: legacyCastType(g.aim, g.shape), range, aoe: g.aoe, mana,
    anchor: g.anchor ?? '', prototype: false,
  };
}
/** Manual cooldown for generic spells (short: mana is their limiter). */
export function genericCooldown(autoCd: number): number { return Math.max(0.5, Math.round(autoCd * 0.6 * 100) / 100); }

/** Designed profile of a base spell (null = generic). */
export function baseProfile(id: string): CastProfile | null {
  const p = BASE[id];
  if (!p) return null;
  return { ...p, anchor: p.anchor ?? '', castType: legacyCastType(p.aim, p.shape), prototype: RADIUS_RETICLE.has(id) };
}

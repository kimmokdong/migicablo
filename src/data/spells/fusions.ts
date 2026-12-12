// [W3] Tier-3 fusions (maxLevel 3) — transcribed from docs/SPELL_DATABASE.md §3 (v1 slice: 4 of 45).
// Rows are ABSOLUTE per fusion level; FLDM 1.00 / 1.25 / 1.50 is applied to damage numbers. `split` = share of the
// FIRST element in `elements` (fusion damage split, see common.ts splitFor). `dr` = Densest(r) targeting radius.
import type { FusionDef, SpellLevel } from '../defs';
import { spell } from './base';

/** The complete form (combat v3, 2026-12-12: evolved and fused spells have no levels — one form carrying every
 *  behaviour the old Lv1–3 rows unlocked). `damage` lists the keys dealt as damage (the retune lever; kept for tools). */
function form(row: SpellLevel, damage: string[]): SpellLevel[] {
  void damage;
  return [{ ...row }];
}

export const FUSED_SPELLS = [
  // 1 infernoTornado (Fire 60 / Wind 40) — CASTING MODEL v2 M4: sustained × direction (cast.ts DESIGNED_ROWS: `cd` is the
  // manual cooldown that starts when the tornado dies; anchor 'infernoTornado'; high mana). A firestorm LAUNCHED along the
  // aim: it runs `lane` m straight out at `roam` m/s, pulling enemies (r`pullR`, `pull` m/s) into its path, and holds at
  // the end of the lane. Core r`core`: dmg per `tick` + Burn + Airborne `air` s; burning trail [G] (`trailLife` s,
  // `trailDps` + Burn `trailBurn`); its fire and wind act on the world every tick (brush ignites, clouds explode/drift).
  // II-2 `feed`: Burning enemies it touches are consumed (tornado +0.15 m core / +5 % dmg, cap +1.5 m / +50 %) and
  // `seek`: after the lane it chases the densest pack · II-3 longer life, `eject` ember bolts + trail flare on expiry.
  // Never within 3 m of the player. ALL NUMBERS ARE PLACEHOLDERS.
  spell('infernoTornado', '지옥불 토네이도', ['fire', 'wind'], 3, 'aim', 14, ['burn', 'airborne', 'pull'], form(
    { cd: 9, dmg: 101, dr: 5, split: 0.6, count: 1, life: 8, core: 2.5, tick: 0.25, air: 0.5, pull: 2, pullR: 5,
      roam: 4, lane: 12, trailLife: 3, trailDps: 69.3, trailBurn: 8, feed: 1, seek: 1, eject: 8, ejectDmg: 139 },
    ['dmg', 'trailDps', 'ejectDmg'],
  ), { fxKind: 'infernoTornado', tags: ['summon', 'zone', 'pull'] }),

  // 2 stormDeluge (Water 30 / Lightning 70) — CASTING MODEL v2 M2: sustained × none (cast.ts DESIGNED_ROWS: `cd` is the
  // manual cooldown that starts when the downpour ends). A downpour over a wide disc around the player for `life` s
  // (follows the player with `lag` s lag) · radius · everything inside Wet `wet` s · every `interval` s `bolts` bolt(s)
  // on a random Wet enemy inside (not hit in the last 1 s preferred): dmg + Shock · arc `arc` × dmg to Wet enemies
  // ≤ `arcR` m of the struck one (max `arcMax`) · a puddle (r`puddleR`, `puddleLife` s) every `puddleEvery` s ·
  // torrent: in the last 1 s every Wet enemy inside takes `torrent` + Shock, 6 puddles (8 s) electrified.
  // ALL NUMBERS ARE PLACEHOLDERS.
  spell('stormDeluge', '전격 폭우', ['water', 'lightning'], 3, 'self', 9, ['wet', 'shock'], form(
    { cd: 9, dmg: 301, split: 0.3, radius: 10, life: 7, lag: 0.6, wet: 4, interval: 0.4, bolts: 2, arc: 0.5, arcR: 3,
      arcMax: 6, puddleEvery: 1.5, puddleR: 1.5, puddleLife: 6, torrent: 532 },
    ['dmg', 'torrent'],
  ), { fxKind: 'stormDeluge', tags: ['zone', 'chain'] }),

  // 6 emSingularity (Lightning 70 / Gravity 30) — CASTING MODEL v2 M4: sustained × point (DESIGNED_ROWS: `cd` starts when
  // the core is gone; anchor 'emSingularity'; mid mana — it consumes the lightning rapid, so it must stay affordable). A
  // stationary magnetic core placed at the cursor tethers the nearest untethered enemy within `reach` every 0.25 s (max
  // `tethers`); tethered: dmg per 0.25 s + Shock, reeled `reel` m/s; tether lines hit non-tethered enemies they touch
  // (`lineDmg`). After `flip` s all tethered are yanked in and the core Discharges r3 (`discharge` + `perTether` each, cap
  // `perCap`; Shock + Stagger; lightning + heavy gravity world reactions); snapped tethers arc once (`snap`).
  // II-2 `second`: tethered enemies tether a neighbour ≤ 4 m (a net through the pack, max 16) · II-3 `magnetar`: the core
  // stays N s after the discharge, pulling r`reach` and swallowing enemy projectiles within 3 m. ALL NUMBERS ARE PLACEHOLDERS.
  spell('emSingularity', '전자기 특이점', ['lightning', 'gravity'], 3, 'aim', 14, ['shock', 'pull', 'stagger'], form(
    { cd: 8.5, dmg: 352, dr: 5, split: 0.7, tethers: 8, reach: 8, reel: 2, lineDmg: 352, flip: 3, discharge: 701,
      perTether: 210, perCap: 2112, snap: 529, second: 1, magnetar: 2 },
    ['dmg', 'lineDmg', 'discharge', 'perTether', 'perCap', 'snap'],
  ), { fxKind: 'emSingularity', tags: ['zone', 'pull', 'chain'] }),

  // 11 thermalShock (Fire 50 / Ice 50) — CASTING MODEL v2 M4: tap × point (DESIGNED_ROWS; mid mana, short cooldown: the
  // "often" cadence, unlike the expensive earth point nuke; it consumes the ice rapid, so mid rather than high). Cold at
  // the cursor point: r`radius` dmg (Ice) + `chill` Chill + Thermal Mark (`mark` s) and ice world reaction; a meteor
  // (reused from the parked meteor pits) falls during `delay` s and lands as the Heat phase: `heatDmg` (Fire; Burn on
  // non-marked only), fire world reaction; every marked enemy FRACTURES (`fracture` + `hpPct` max HP, elite 2 %, boss
  // 0.5 %; Frozen ×2) and throws `shards` shards (4 m, `shard`, they mark). II-2 `pit`: the meteor opens a burning pit
  // (parked meteorPit: r`pitR`, `pitLife` s, `pitDps` + Burn `burn`; +`heat` Heat per 0.5 s → Combust at `combustAt`:
  // `combust` + `combustHp` max HP r2; ≤ `maxPits` pits) · II-3 `chainFracture`: a Fracture on an enemy with ≥ 3 Chill
  // fractures marked neighbours ≤ 3 m (max N per cast). This spell's Fire never triggers the generic Thermal Crack.
  // ALL NUMBERS ARE PLACEHOLDERS.
  spell('thermalShock', '열충격', ['fire', 'ice'], 3, 'aim', 12, ['burn', 'chill', 'freeze'], form(
    { cd: 1.4, dmg: 81.2, dr: 5, split: 0.5, radius: 4.5, chill: 3, mark: 3, delay: 0.8, heatDmg: 101, fracture: 203,
      hpPct: 0.06, shards: 3, shard: 60.9, pit: 1, pitR: 3, pitLife: 4, pitDps: 65.2, burn: 6, heat: 1, combustAt: 5,
      combust: 162, combustHp: 0.04, maxPits: 2, chainFracture: 6 },
    ['dmg', 'heatDmg', 'fracture', 'shard', 'pitDps', 'combust'],
  ), { fxKind: 'thermalShock', tags: ['zone', 'reaction'] }),

  // ---- CASTING MODEL v2 M5a (2026-12-11): Tier S batch A (§3.1). Rows are manual numbers (DESIGNED_ROWS); every level
  // changes behaviour as §3.1 lists; cell / mana class reasons are in each behaviour file header. ALL NUMBERS ARE
  // PLACEHOLDERS. `split` = share of the FIRST element.

  // 3 whiteout (Ice 60 / Wind 40) — sustained × direction: a Blizzard Front launched along the aim.
  spell('whiteout', '백색 폭풍', ['ice', 'wind'], 3, 'aim', 22, ['chill', 'freeze', 'airborne'], form(
    { cd: 8.5, dmg: 1178, split: 0.6, width: 22, depth: 4, start: 4, travel: 22, speed: 5, elitePush: 1.5, pinned: 2933,
      blind: 3, blindAhead: 8, drift: 1, driftSlow: 0.4, squall: 8252, backFront: 1 },
    ['dmg', 'pinned', 'squall'],
  ), { fxKind: 'whiteoutFront', tags: ['zone', 'knockback'] }),

  // 4 plagueFlood (Water 40 / Poison 60) — sustained × point: a spreading poisoned flood from a Source at the cursor.
  spell('plagueFlood', '역병의 홍수', ['water', 'poison'], 3, 'aim', 12, ['wet', 'poison'], form(
    { cd: 8.5, dmg: 413, split: 0.4, cellR: 2.5, cells: 16, life: 7, drift: 1.2, stackCap: 12, deathStacks: 2,
      riseAt: 5 },
    ['dmg'],
  ), { groundOnly: true, fxKind: 'plagueFlood', tags: ['zone', 'dot'] }),

  // 5 magmaEruption (Fire 55 / Earth 45) — sustained × point: vents at the cursor and nearby packs, lava bombs, pools
  // that cool into basalt mounds.
  spell('magmaEruption', '용암 분출', ['fire', 'earth'], 3, 'aim', 14, ['burn', 'stagger', 'airborne'], form(
    { cd: 7.5, dmg: 539, split: 0.55, vents: 3, bombs: 6, bombDmg: 268, poolDps: 161, pyro: 404, river: 1,
      riverDps: 180 },
    ['dmg', 'bombDmg', 'poolDps', 'pyro', 'riverDps'],
  ), { fxKind: 'magmaVent', tags: ['zone', 'heavy'] }),

  // 7 crystalGlacier (Ice 50 / Earth 50) — sustained × point: a growing crystal wall at the cursor that shatters.
  spell('crystalGlacier', '수정 빙하', ['ice', 'earth'], 3, 'aim', 12, ['chill', 'freeze', 'stagger'], form(
    { cd: 8.5, dmg: 1772, split: 0.5, segments: 9, life: 6, growDmg: 1772, encase: 1.5, smash: 1331, shatter: 2216, arcR: 5,
      encaseBonus: 1, backWall: 1, spike: 1331 },
    ['dmg', 'growDmg', 'smash', 'shatter', 'spike'],
  ), { fxKind: 'glacierWall', tags: ['wall', 'control'] }),

  // 8 artificialSun (Light 70 / Gravity 30) — sustained × none: a Sun over the player with orbiting planets, rays, flares.
  spell('artificialSun', '인공 태양', ['light', 'gravity'], 3, 'self', 12, ['purge', 'pull'], form(
    { cd: 6, dmg: 245, split: 0.7, life: 14, planets: 4, planetDmg: 245, rayDmg: 369, flare: 489, flareEvery: 6,
      ground: 1, orbitPull: 0.8, corona: 1, coronaDps: 163 },
    ['dmg', 'planetDmg', 'rayDmg', 'flare', 'coronaDps'],
  ), { fxKind: 'artificialSun', tags: ['summon', 'orbit'] }),

  // 9 eventHorizon (Dark 60 / Gravity 40) — sustained × point: a drifting disc that dilates time and erases the weak.
  spell('eventHorizon', '사건의 지평선', ['dark', 'gravity'], 3, 'aim', 14, ['curse', 'pull'], form(
    { cd: 8.5, dmg: 161, split: 0.6, life: 6, dilation: 8, horizon: 2.5, threshold: 0.45, hawking: 428 },
    ['dmg', 'hawking'],
  ), { fxKind: 'eventHorizon', tags: ['zone', 'execute'] }),

  // 10 venomHurricane (Poison 60 / Wind 40) — sustained × none: spiral gas arms rotating around the player.
  spell('venomHurricane', '맹독 허리케인', ['poison', 'wind'], 3, 'self', 12, ['poison', 'airborne'], form(
    { cd: 10, dmg: 189, split: 0.6, life: 8, arms: 4, spin: 120, armW: 2, stacks: 2, lift: 1, disperse: 1 },
    ['dmg'],
  ), { fxKind: 'venomHurricane', tags: ['zone', 'knockback'] }),

  // 12 eclipse (Light 50 / Dark 50) — sustained × point (see eclipse.ts): a breathing annulus at the cursor, totality flares.
  spell('eclipse', '일식', ['light', 'dark'], 3, 'aim', 12, ['curse', 'purge'], form(
    { cd: 7.5, dmg: 280, split: 0.5, life: 8, corona: 6, umbraDmg: 280, coronaDmg: 196, flare: 560, drift: 1.5, twin: 1 },
    ['dmg', 'umbraDmg', 'coronaDmg', 'flare'],
  ), { fxKind: 'eclipse', tags: ['zone', 'debuff'] }),
  // ---- M5b (2026-12-11): Tier A, SPELL_DATABASE §3.2 #13–27. Cells / mana classes / mechanics: each behaviour file header.
  // Sustained rows: `cd` is the cooldown AFTER the effect ends (doc cd minus the effect's life, ≥ 2 s).
  // Channel rows: `cd` unused (mana per second). ALL NUMBERS ARE PLACEHOLDERS.
  // 13 plasmaOrb (Fire 50 / Lightning 50) — tap × direction: ricocheting, charging orb → Overload.
  spell('plasmaOrb', '플라스마 구체', ['fire', 'lightning'], 3, 'aim', 12, ['burn', 'shock'], form(
    { cd: 3, dmg: 54.6, split: 0.5, count: 2, speed: 16, bounces: 12, burn: 5, arc: 0.3, over: 77.7, overPer: 10.1,
      pair: 1, pool: 1, poolDps: 48.6 },
    ['dmg', 'over', 'overPer', 'poolDps'],
  ), { fxKind: 'plasmaOrb', tags: ['projectile', 'chain'] }),
  // 14 steamGeyser (Water 50 / Fire 50) — sustained × point: geyser-rune minefield.
  spell('steamGeyser', '증기 간헐천', ['water', 'fire'], 3, 'aim', 12, ['wet', 'burn', 'airborne'], form(
    { cd: 2, dmg: 425, split: 0.5, runes: 6, life: 10, burn: 6, colDps: 94.1, chainRunes: 1, splash: 237 },
    ['dmg', 'colDps', 'splash'],
  ), { fxKind: 'geyserRune', tags: ['trap', 'zone'] }),
  // 15 meteorFall (Fire 60 / Gravity 40) — tap × point: lens pull, meteor, burning crater (parked meteor reused).
  // fifth pass: `crush` 5 — a meteor landing on a boss / elite deals ×5 of the impact to it (was none)
  spell('meteorFall', '유성 낙하', ['fire', 'gravity'], 3, 'aim', 16, ['burn', 'stagger', 'pull'], form(
    { cd: 4.5, dmg: 119, split: 0.6, radius: 5.5, tele: 1.2, pull: 3, burn: 10, pitLife: 5, pitDps: 14.2, frags: 3,
      frag: 44.7, yank: 1, crush: 5 },
    ['dmg', 'pitDps', 'frag'],
  ), { fxKind: 'meteorLens', tags: ['aoe', 'pull'] }),
  // 16 solarFocus (Fire 50 / Light 50) — channel × point: mirrors converge on a wandering focal point.
  spell('solarFocus', '태양 초점', ['fire', 'light'], 3, 'aim', 14, ['burn', 'purge'], form(
    { cd: 0.2, dmg: 54.5, split: 0.5, mirrors: 6, speed: 6, rayDmg: 54.5, burn: 8, purge: 1, heat: 545 },
    ['dmg', 'rayDmg', 'heat'],
  ), { fxKind: 'solarFocus', tags: ['beam', 'zone'] }),
  // 17 blackFlame (Fire 50 / Dark 50) — tap × direction: contagious, snowballing black fire.
  spell('blackFlame', '흑염', ['fire', 'dark'], 3, 'aim', 14, ['burn', 'curse'], form(
    { cd: 3, dmg: 235, split: 0.5, bf: 110, leaps: 3, leapR: 8, soul: 629 },
    ['dmg', 'bf', 'soul'],
  ), { fxKind: 'blackFireball', tags: ['projectile', 'dot'] }),
  // 18 blazingBile (Poison 50 / Fire 50) — channel × direction: bile cone breath, chain ignition.
  // fifth pass: `bigIgn` 9 — an ignition on a boss / elite deals ×9 to it (was none)
  spell('blazingBile', '맹화 독액', ['poison', 'fire'], 3, 'aim', 8, ['poison', 'burn'], form(
    { cd: 0.2, dmg: 0.7, split: 0.5, angle: 70, reach: 10, wave: 1.2, ign: 3.3, burn: 6, poolDps: 2, twin: 1,
      smoke: 1, bigIgn: 9 },
    ['dmg', 'ign', 'poolDps'],
  ), { fxKind: 'bileBreath', tags: ['cone', 'dot'] }),
  // 19 abyssGate (Water 50 / Dark 50) — sustained × point: intake gate → outfall in the player's zones.
  // fifth pass: `bigCurrent` 0.3 — a boss / elite in the intake takes 0.3 × dmg per second (was 0: it cannot be teleported)
  spell('abyssGate', '심연의 문', ['water', 'dark'], 3, 'aim', 12, ['wet', 'curse', 'pull'], form(
    { cd: 2, dmg: 1217, split: 0.5, life: 5, current: 4, pull: 3, cap: 12, throw: 1, collide: 607, geyser: 912, bigCurrent: 0.3 },
    ['dmg', 'collide', 'geyser'],
  ), { fxKind: 'abyssGateA', tags: ['zone', 'control'] }),
  // 20 crystalConductor (Ice 45 / Lightning 55) — rapid × direction: crystal shots plant pylons, arc fence.
  spell('crystalConductor', '결정 전도체', ['ice', 'lightning'], 3, 'aim', 12, ['chill', 'freeze', 'shock'], form(
    { cd: 0.45, dmg: 58.7, split: 0.45, pylons: 5, pylonLife: 8, plantEvery: 0.8, fence: 98.1, pulse: 172, shatter: 246,
      web: 1 },
    ['dmg', 'fence', 'pulse', 'shatter'],
  ), { fxKind: 'crystalShard', tags: ['projectile', 'construct'] }),
  // 21 stasisHex (Ice 50 / Dark 50) — tap × point: time stasis, stored-damage release.
  spell('stasisHex', '정지의 저주', ['ice', 'dark'], 3, 'aim', 12, ['chill', 'curse'], form(
    { cd: 7, dmg: 311, split: 0.5, radius: 5, stasis: 2.5, mul: 1.5, nova: 936, ring: 1 },
    ['dmg', 'nova'],
  ), { fxKind: 'stasisBubble', tags: ['zone', 'control'] }),
  // 22 auroraVeil (Ice 40 / Light 60) — sustained × direction: curtain arc reflecting enemy bolts.
  spell('auroraVeil', '오로라 장막', ['ice', 'light'], 3, 'self', 6, ['chill', 'purge'], form(
    { cd: 3, dmg: 384, split: 0.4, life: 6, arc: 180, refl: 617, pierce: 3, ripple: 463, ring: 1, freeze: 1 },
    ['dmg', 'refl', 'ripple'],
  ), { fxKind: 'auroraVeil', tags: ['barrier', 'zone'] }),
  // 23 thunderDiscs (Lightning 60 / Wind 40) — tap × direction: boomerang discs strung with arcs.
  spell('thunderDiscs', '뇌풍 원반', ['lightning', 'wind'], 3, 'aim', 10, ['shock'], form(
    { cd: 2.5, dmg: 124, split: 0.6, discs: 4, out: 10, arcDmg: 83.6, orbit: 1, splitDisc: 1 },
    ['dmg', 'arcDmg'],
  ), { fxKind: 'thunderDisc', tags: ['projectile', 'chain', 'knockback'] }),
  // 24 flashRail (Lightning 50 / Light 50) — tap × direction: charged instant rail + perpendicular forks.
  spell('flashRail', '섬광 레일', ['lightning', 'light'], 3, 'aim', 30, ['shock', 'purge'], form(
    { cd: 3, dmg: 1084, split: 0.5, charge: 0.4, length: 30, width: 2, fork: 0.4, rails: 2, ion: 1 },
    ['dmg'],
  ), { fxKind: 'flashRail', tags: ['beam', 'chain'] }),
  // 25 thunderRavens (Lightning 60 / Dark 40) — tap × direction: a released flock diving on marked targets.
  spell('thunderRavens', '뇌조 떼', ['lightning', 'dark'], 3, 'aim', 14, ['shock', 'curse'], form(
    { cd: 7, dmg: 103, split: 0.6, ravens: 8, life: 6, storm: 308, spawn: 1, cascade: 1 },
    ['dmg', 'storm'],
  ), { fxKind: 'thunderRaven', tags: ['summon', 'chain'] }),
  // 26 fungalColony (Poison 70 / Earth 30) — sustained × point: self-replicating mushroom colony.
  spell('fungalColony', '독버섯 군락', ['poison', 'earth'], 3, 'aim', 12, ['poison'], form(
    { cd: 2, dmg: 657, split: 0.7, life: 12, seeds: 5, sprout: 0.25, mycelium: 1, burst: 28.8 },
    ['dmg'],
  ), { fxKind: 'fungalMushroom', tags: ['construct', 'zone', 'dot'] }),
  // 27 sinkhole (Earth 60 / Gravity 40) — sustained × point: pit trap removing a pack, ejection, heavy close.
  spell('sinkhole', '지반 함몰', ['earth', 'gravity'], 3, 'aim', 12, ['stagger', 'pull'], form(
    { cd: 2.5, dmg: 1255, split: 0.6, radius: 4, life: 4, pull: 2, fallR: 2, fall: 1.2, eject: 1255, close: 2515, pits: 2,
      thrown: 630 },
    ['dmg', 'eject', 'close', 'thrown'],
  ), { fxKind: 'sinkhole', tags: ['zone', 'control'] }),
  // ---- M5c (2026-12-11): Tier B, SPELL_DATABASE §3.3 #28–45 (cells / mana / mechanics: each behaviour file header).
  // Sustained rows: `cd` is the cooldown AFTER the effect ends. Channel rows: `cd` unused. ALL NUMBERS ARE PLACEHOLDERS.
  // 28 frozenTide — sustained × direction: a wave that freezes into a slick ice sheet.
  spell('frozenTide', '결빙 해류', ['water', 'ice'], 3, 'aim', 12, ['wet', 'chill', 'freeze'], form(
    { cd: 2, dmg: 782, split: 0.5, reach: 11, angle: 140, life: 6, coll: 782, edgeChill: 1, crack: 1955 },
    ['dmg', 'coll', 'crack'],
  ), { fxKind: 'iceSheet', tags: ['zone', 'control'] }),
  // 29 waterspout — sustained × point: lift-and-juggle column, slam scaled by the held count.
  // fifth pass: `grind` 6 — a boss / elite in the column takes ×6 of the column tick (was none: it cannot be lifted)
  spell('waterspout', '물기둥 회오리', ['water', 'wind'], 3, 'aim', 12, ['airborne', 'wet'], form(
    { cd: 3, dmg: 45.1, split: 0.5, radius: 3, life: 3, slam: 152, perHeld: 38.4, columns: 2, pull: 1, bounce: 1, grind: 6 },
    ['dmg', 'slam', 'perHeld'],
  ), { fxKind: 'waterspout', tags: ['zone', 'control'] }),
  // 30 mudGolem — sustained × point: a taunting tank ally (sim/allies.ts).
  spell('mudGolem', '진흙 골렘', ['water', 'earth'], 3, 'aim', 12, ['wet', 'stagger'], form(
    { cd: 2, dmg: 562, split: 0.4, hp: 4481, hpMin: 40, life: 12, puddleGrow: 1, mudlings: 1 },
    ['dmg', 'hp'],
  ), { fxKind: 'mudGolem', tags: ['summon', 'ally'] }),
  // 31 rainbowLens — channel × direction: a wiping fan of rays, Dazzle.
  spell('rainbowLens', '무지개 렌즈', ['water', 'light'], 3, 'aim', 12, ['wet', 'purge'], form(
    { cd: 0.2, dmg: 19.3, split: 0.4, rays: 9, reach: 16, hop: 1, refract: 1 },
    ['dmg'],
  ), { fxKind: 'rainbowLens', tags: ['beam'] }),
  // 32 tidalLock — sustained × point: flow / ebb field, collisions and crests.
  spell('tidalLock', '조석 고정', ['water', 'gravity'], 3, 'aim', 12, ['wet', 'pull'], form(
    { cd: 2, dmg: 508, split: 0.5, radius: 8, life: 6, period: 1.2, pull: 3, push: 4, coll: 508, crest: 589, lock: 1 },
    ['dmg', 'coll', 'crest'],
  ), { fxKind: 'tidalLock', tags: ['zone', 'pull'] }),
  // 33 rimeSkimmer — tap × direction: zig-zag ground skimmers, frost-venom trail, Crystallize.
  spell('rimeSkimmer', '서리독 활강체', ['ice', 'poison'], 3, 'aim', 12, ['chill', 'freeze', 'poison'], form(
    { cd: 2.5, dmg: 84.6, split: 0.5, skimmers: 3, passes: 10, trail: 6, fork: 1 },
    ['dmg'],
  ), { fxKind: 'rimeSkimmer', tags: ['projectile', 'dot'] }),
  // 34 cometOrbit — sustained × none: a Kepler-orbit comet around the player.
  spell('cometOrbit', '얼음 혜성', ['ice', 'gravity'], 3, 'self', 12, ['chill', 'freeze', 'pull'], form(
    { cd: 2, dmg: 983, split: 0.6, life: 10, period: 4, aph: 14, pulse: 492, comets: 2, perihelion: 1 },
    ['dmg', 'pulse'],
  ), { fxKind: 'iceComet', tags: ['orbit', 'zone'] }),
  // 35 toxicCurrent — tap × direction: a chain that only jumps between poisoned enemies, Corrode.
  spell('toxicCurrent', '독전류', ['lightning', 'poison'], 3, 'aim', 12, ['shock', 'poison'], form(
    { cd: 1.6, dmg: 702, split: 0.5, seed: 5, cap: 20, bolts: 2, nova: 1 },
    ['dmg'],
  ), { fxKind: 'toxicCurrent', tags: ['chain'] }),
  // 36 telluricSurge — tap × direction: a forking ground crack (ground-only).
  spell('telluricSurge', '지전류', ['lightning', 'earth'], 3, 'aim', 12, ['shock', 'stagger'], form(
    { cd: 2.6, dmg: 453, split: 0.5, heads: 9, crackDps: 153, relay: 757, spire: 757 },
    ['dmg', 'crackDps', 'relay', 'spire'],
  ), { fxKind: 'telluricHead', tags: ['chain', 'ground'] }),
  // 37 toxicRadiance — sustained × none: alternating light / poison novas, Irradiate.
  spell('toxicRadiance', '독광 맥동', ['poison', 'light'], 3, 'self', 12, ['poison', 'purge'], form(
    { cd: 2, dmg: 319, split: 0.5, radius: 8.5, life: 8, mini: 255, amp: 0.1, melt: 1018 },
    ['dmg', 'mini', 'melt'],
  ), { fxKind: 'toxicRadiance', tags: ['nova', 'dot'] }),
  // 38 plagueThralls — tap × point: Hex; hexed deaths rise as allied thralls.
  // fifth pass: `rot` 12 — the hex deals 12 × thrallDps at once to a boss / elite, which never rises as a thrall (was none)
  spell('plagueThralls', '역병 노예', ['poison', 'dark'], 3, 'aim', 12, ['poison', 'curse'], form(
    { cd: 4, dmg: 81.3, split: 0.6, hexN: 5, thrallLife: 8, thrallDps: 81.3, thralls: 12, burst: 327, hexHit: 1, rot: 12 },
    ['dmg', 'thrallDps', 'burst'],
  ), { fxKind: 'plagueThrall', tags: ['summon', 'ally', 'dot'] }),
  // 39 toxicCondensate — sustained × point: inhale stacks and clouds, fire them at another pack.
  spell('toxicCondensate', '맹독 응축핵', ['poison', 'gravity'], 3, 'aim', 12, ['poison', 'pull'], form(
    { cd: 4.5, dmg: 235, split: 0.6, life: 2.5, minStore: 20, coreDmg: 354, splitCore: 1, well: 1 },
    ['dmg', 'coreDmg'],
  ), { fxKind: 'condenser', tags: ['zone', 'pull', 'dot'] }),
  // 40 duneWake — sustained × none: dunes dropped by movement fire synchronized gusts.
  spell('duneWake', '모래 물결', ['wind', 'earth'], 3, 'self', 12, ['stagger'], form(
    { cd: 2, dmg: 301, split: 0.5, life: 10, absorb: 1, storm: 238 },
    ['dmg', 'storm'],
  ), { fxKind: 'duneWake', tags: ['zone', 'knockback'] }),
  // 41 mirage — sustained × point: decoy allies that draw aggro and flash.
  spell('mirage', '신기루', ['wind', 'light'], 3, 'aim', 12, ['purge'], form(
    { cd: 2, dmg: 134, split: 0.4, mirages: 3, life: 8, hits: 5, gust: 134, flash: 448, flashR: 5, swap: 1 },
    ['dmg', 'gust', 'flash'],
  ), { fxKind: 'mirageDecoy', tags: ['summon', 'ally'] }),
  // 42 wailingGale — tap × direction: a fear cone, panic collisions.
  spell('wailingGale', '통곡의 바람', ['wind', 'dark'], 3, 'aim', 12, ['curse', 'stagger'], form(
    { cd: 3, dmg: 634, split: 0.5, angle: 120, reach: 12, fear: 1.5, coll: 946, spread: 1, back: 1 },
    ['dmg', 'coll'],
  ), { fxKind: 'wailingGale', tags: ['cone', 'control'] }),
  // 43 vacuumCorridor — tap × direction: a line pull, then a sonic boom down the line.
  spell('vacuumCorridor', '진공 회랑', ['wind', 'gravity'], 3, 'aim', 12, ['airborne', 'pull'], form(
    { cd: 4.5, dmg: 940, split: 0.5, length: 18, corridors: 2, wakeDps: 208 },
    ['dmg', 'wakeDps'],
  ), { fxKind: 'vacuumCorridor', tags: ['beam', 'pull', 'knockback'] }),
  // 44 sanctuaryMonolith — sustained × point: a defensive zone construct that topples at the end.
  spell('sanctuaryMonolith', '성역의 석비', ['earth', 'light'], 3, 'aim', 12, ['purge', 'stagger'], form(
    { cd: 5, dmg: 149, split: 0.4, radius: 7, life: 10, beam: 297, slam: 791, topple: 1581 },
    ['dmg', 'beam', 'slam', 'topple'],
  ), { fxKind: 'sanctuaryMonolith', tags: ['zone', 'defense'] }),
  // 45 graveGrasp — sustained × point: snaring hands that drag the weak under.
  spell('graveGrasp', '무덤의 손아귀', ['earth', 'dark'], 3, 'aim', 12, ['curse'], form(
    { cd: 1.8, dmg: 1991, split: 0.5, hands: 20, root: 1.5, drag: 3319, exec: 0.3, share: 1, graves: 1 },
    ['dmg', 'drag'],
  ), { fxKind: 'graveHand', tags: ['zone', 'control'] }),
];
/** Sim-derived balance factor per tier level (`pw`, multiplied into every hit/DoT this spell deals; reactions excluded).
 *  Fitted so the benchmark (tests/spells.test.ts, SPELL_DATABASE §0.4) lands on the doc's power-unit targets
 *  (F1/F2/F3 = 2.0/2.5/3.0 PU ≈ 560/700/840 pack DPS); clamped to 0.2–2.0. */

export const FUSION_RECIPES: FusionDef[] = [
  { a: 'fire', b: 'wind', result: 'infernoTornado' },
  { a: 'water', b: 'lightning', result: 'stormDeluge' },
  { a: 'lightning', b: 'gravity', result: 'emSingularity' },
  { a: 'fire', b: 'ice', result: 'thermalShock' },
  // M5a (2026-12-11): Tier S batch A
  { a: 'ice', b: 'wind', result: 'whiteout' },
  { a: 'water', b: 'poison', result: 'plagueFlood' },
  { a: 'fire', b: 'earth', result: 'magmaEruption' },
  { a: 'ice', b: 'earth', result: 'crystalGlacier' },
  { a: 'light', b: 'gravity', result: 'artificialSun' },
  { a: 'dark', b: 'gravity', result: 'eventHorizon' },
  { a: 'poison', b: 'wind', result: 'venomHurricane' },
  { a: 'light', b: 'dark', result: 'eclipse' },
  // M5b (2026-12-11): Tier A
  { a: 'fire', b: 'lightning', result: 'plasmaOrb' },
  { a: 'water', b: 'fire', result: 'steamGeyser' },
  { a: 'fire', b: 'gravity', result: 'meteorFall' },
  { a: 'fire', b: 'light', result: 'solarFocus' },
  { a: 'fire', b: 'dark', result: 'blackFlame' },
  { a: 'poison', b: 'fire', result: 'blazingBile' },
  { a: 'water', b: 'dark', result: 'abyssGate' },
  { a: 'ice', b: 'lightning', result: 'crystalConductor' },
  { a: 'ice', b: 'dark', result: 'stasisHex' },
  { a: 'ice', b: 'light', result: 'auroraVeil' },
  { a: 'lightning', b: 'wind', result: 'thunderDiscs' },
  { a: 'lightning', b: 'light', result: 'flashRail' },
  { a: 'lightning', b: 'dark', result: 'thunderRavens' },
  { a: 'poison', b: 'earth', result: 'fungalColony' },
  { a: 'earth', b: 'gravity', result: 'sinkhole' },
  // M5c (2026-12-11): Tier B
  { a: 'water', b: 'ice', result: 'frozenTide' },
  { a: 'water', b: 'wind', result: 'waterspout' },
  { a: 'water', b: 'earth', result: 'mudGolem' },
  { a: 'water', b: 'light', result: 'rainbowLens' },
  { a: 'water', b: 'gravity', result: 'tidalLock' },
  { a: 'ice', b: 'poison', result: 'rimeSkimmer' },
  { a: 'ice', b: 'gravity', result: 'cometOrbit' },
  { a: 'lightning', b: 'poison', result: 'toxicCurrent' },
  { a: 'lightning', b: 'earth', result: 'telluricSurge' },
  { a: 'poison', b: 'light', result: 'toxicRadiance' },
  { a: 'poison', b: 'dark', result: 'plagueThralls' },
  { a: 'poison', b: 'gravity', result: 'toxicCondensate' },
  { a: 'wind', b: 'earth', result: 'duneWake' },
  { a: 'wind', b: 'light', result: 'mirage' },
  { a: 'wind', b: 'dark', result: 'wailingGale' },
  { a: 'wind', b: 'gravity', result: 'vacuumCorridor' },
  { a: 'earth', b: 'light', result: 'sanctuaryMonolith' },
  { a: 'earth', b: 'dark', result: 'graveGrasp' },
];

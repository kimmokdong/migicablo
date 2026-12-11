// [W3] Tier-3 fusions (maxLevel 3) — transcribed from docs/SPELL_DATABASE.md §3 (v1 slice: 4 of 45).
// Rows are ABSOLUTE per fusion level; FLDM 1.00 / 1.25 / 1.50 is applied to damage numbers. `split` = share of the
// FIRST element in `elements` (fusion damage split, see common.ts splitFor). `dr` = Densest(r) targeting radius.
import type { FusionDef, SpellLevel } from '../defs';
import { spell } from './base';

const FLDM = [1, 1.25, 1.5] as const;
const r1 = (v: number) => Math.round(v * 10) / 10;
function rows(base: SpellLevel, scaled: string[], lv: Array<Partial<SpellLevel>>): SpellLevel[] {
  const out: SpellLevel[] = [];
  let cur: SpellLevel = { ...base };
  for (let l = 0; l < 3; l++) {
    cur = { ...cur, ...(lv[l] ?? {}) } as SpellLevel;
    const row: SpellLevel = { ...cur };
    for (const k of scaled) if (row[k] !== undefined) row[k] = r1(row[k] * FLDM[l]);
    out.push(row);
  }
  return out;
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
  spell('infernoTornado', '지옥불 토네이도', ['fire', 'wind'], 3, 'aim', 14, ['burn', 'airborne', 'pull'], rows(
    { cd: 10, dmg: 22, dr: 5, split: 0.6, count: 1, life: 6, core: 2.5, tick: 0.25, air: 0.5, pull: 2, pullR: 5, roam: 4,
      lane: 12, trailLife: 3, trailDps: 15, trailBurn: 8 },
    ['dmg', 'trailDps', 'ejectDmg'],
    [{}, { feed: 1, seek: 1 }, { cd: 9, life: 8, eject: 8, ejectDmg: 30 }],
  ), { fxKind: 'infernoTornado', tags: ['summon', 'zone', 'pull'] }),

  // 2 stormDeluge (Water 30 / Lightning 70) — CASTING MODEL v2 M2: sustained × none (cast.ts DESIGNED_ROWS: `cd` is the
  // manual cooldown that starts when the downpour ends). A downpour over a wide disc around the player for `life` s
  // (follows the player with `lag` s lag) · radius · everything inside Wet `wet` s · every `interval` s `bolts` bolt(s)
  // on a random Wet enemy inside (not hit in the last 1 s preferred): dmg + Shock · arc `arc` × dmg to Wet enemies
  // ≤ `arcR` m of the struck one (max `arcMax`) · a puddle (r`puddleR`, `puddleLife` s) every `puddleEvery` s ·
  // torrent: in the last 1 s every Wet enemy inside takes `torrent` + Shock, 6 puddles (8 s) electrified.
  // ALL NUMBERS ARE PLACEHOLDERS.
  spell('stormDeluge', '전격 폭우', ['water', 'lightning'], 3, 'self', 9, ['wet', 'shock'], rows(
    { cd: 9, dmg: 34, split: 0.3, radius: 9, life: 6, lag: 0.6, wet: 4, interval: 0.4, bolts: 1, arc: 0.5, arcR: 3, arcMax: 6,
      puddleEvery: 1.5, puddleR: 1.5, puddleLife: 6 },
    ['dmg', 'torrent'],
    [{}, { bolts: 2, radius: 10 }, { torrent: 60, life: 7 }],
  ), { fxKind: 'stormDeluge', tags: ['zone', 'chain'] }),

  // 6 emSingularity (Lightning 70 / Gravity 30) — CASTING MODEL v2 M4: sustained × point (DESIGNED_ROWS: `cd` starts when
  // the core is gone; anchor 'emSingularity'; mid mana — it consumes the lightning rapid, so it must stay affordable). A
  // stationary magnetic core placed at the cursor tethers the nearest untethered enemy within `reach` every 0.25 s (max
  // `tethers`); tethered: dmg per 0.25 s + Shock, reeled `reel` m/s; tether lines hit non-tethered enemies they touch
  // (`lineDmg`). After `flip` s all tethered are yanked in and the core Discharges r3 (`discharge` + `perTether` each, cap
  // `perCap`; Shock + Stagger; lightning + heavy gravity world reactions); snapped tethers arc once (`snap`).
  // II-2 `second`: tethered enemies tether a neighbour ≤ 4 m (a net through the pack, max 16) · II-3 `magnetar`: the core
  // stays N s after the discharge, pulling r`reach` and swallowing enemy projectiles within 3 m. ALL NUMBERS ARE PLACEHOLDERS.
  spell('emSingularity', '전자기 특이점', ['lightning', 'gravity'], 3, 'aim', 14, ['shock', 'pull', 'stagger'], rows(
    { cd: 9, dmg: 20, dr: 5, split: 0.7, tethers: 8, reach: 8, reel: 2, lineDmg: 20, flip: 3, discharge: 40, perTether: 12, perCap: 120, snap: 30 },
    ['dmg', 'lineDmg', 'discharge', 'perTether', 'perCap', 'snap'],
    [{}, { second: 1 }, { cd: 8.5, magnetar: 2 }],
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
  spell('thermalShock', '열충격', ['fire', 'ice'], 3, 'aim', 12, ['burn', 'chill', 'freeze'], rows(
    { cd: 1.5, dmg: 20, dr: 5, split: 0.5, radius: 4, chill: 3, mark: 3, delay: 0.8, heatDmg: 25, fracture: 50, hpPct: 0.06,
      shards: 3, shard: 15 },
    ['dmg', 'heatDmg', 'fracture', 'shard', 'pitDps', 'combust'],
    [{}, { pit: 1, pitR: 3, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5, combust: 40, combustHp: 0.04, maxPits: 2 },
      { cd: 1.4, radius: 4.5, chainFracture: 6 }],
  ), { fxKind: 'thermalShock', tags: ['zone', 'reaction'] }),

  // ---- CASTING MODEL v2 M5a (2026-12-11): Tier S batch A (§3.1). Rows are manual numbers (DESIGNED_ROWS); every level
  // changes behaviour as §3.1 lists; cell / mana class reasons are in each behaviour file header. ALL NUMBERS ARE
  // PLACEHOLDERS. `split` = share of the FIRST element.

  // 3 whiteout (Ice 60 / Wind 40) — sustained × direction: a Blizzard Front launched along the aim.
  spell('whiteout', '백색 폭풍', ['ice', 'wind'], 3, 'aim', 22, ['chill', 'freeze', 'airborne'], rows(
    { cd: 9, dmg: 10, split: 0.6, width: 18, depth: 4, start: 4, travel: 22, speed: 5, elitePush: 1.5, pinned: 25, blind: 3, blindAhead: 8 },
    ['dmg', 'pinned', 'squall'],
    [{}, { width: 22, drift: 1, driftSlow: 0.4 }, { cd: 8.5, squall: 70, backFront: 1 }],
  ), { fxKind: 'whiteoutFront', tags: ['zone', 'knockback'] }),

  // 4 plagueFlood (Water 40 / Poison 60) — sustained × point: a spreading poisoned flood from a Source at the cursor.
  spell('plagueFlood', '역병의 홍수', ['water', 'poison'], 3, 'aim', 12, ['wet', 'poison'], rows(
    { cd: 9, dmg: 6, split: 0.4, cellR: 2.5, cells: 12, life: 7, drift: 1.2, stackCap: 12 },
    ['dmg'],
    [{}, { cells: 16, deathStacks: 2 }, { cd: 8.5, riseAt: 5 }],
  ), { groundOnly: true, fxKind: 'plagueFlood', tags: ['zone', 'dot'] }),

  // 5 magmaEruption (Fire 55 / Earth 45) — sustained × point: vents at the cursor and nearby packs, lava bombs, pools
  // that cool into basalt mounds.
  spell('magmaEruption', '용암 분출', ['fire', 'earth'], 3, 'aim', 14, ['burn', 'stagger', 'airborne'], rows(
    { cd: 8, dmg: 60, split: 0.55, vents: 2, bombs: 5, bombDmg: 30, poolDps: 18 },
    ['dmg', 'bombDmg', 'poolDps', 'pyro', 'riverDps'],
    [{}, { vents: 3, bombs: 6 }, { cd: 7.5, pyro: 45, river: 1, riverDps: 20 }],
  ), { fxKind: 'magmaVent', tags: ['zone', 'heavy'] }),

  // 7 crystalGlacier (Ice 50 / Earth 50) — sustained × point: a growing crystal wall at the cursor that shatters.
  spell('crystalGlacier', '수정 빙하', ['ice', 'earth'], 3, 'aim', 12, ['chill', 'freeze', 'stagger'], rows(
    { cd: 9, dmg: 40, split: 0.5, segments: 7, life: 6, growDmg: 40, encase: 1.5, smash: 30, shatter: 50 },
    ['dmg', 'growDmg', 'smash', 'shatter', 'spike'],
    [{}, { segments: 9, arcR: 5, encaseBonus: 1 }, { cd: 8.5, backWall: 1, spike: 30 }],
  ), { fxKind: 'glacierWall', tags: ['wall', 'control'] }),

  // 8 artificialSun (Light 70 / Gravity 30) — sustained × none: a Sun over the player with orbiting planets, rays, flares.
  spell('artificialSun', '인공 태양', ['light', 'gravity'], 3, 'self', 12, ['purge', 'pull'], rows(
    { cd: 6, dmg: 30, split: 0.7, life: 12, planets: 3, planetDmg: 30, rayDmg: 45, flare: 60, flareEvery: 6 },
    ['dmg', 'planetDmg', 'rayDmg', 'flare', 'coronaDps'],
    [{}, { planets: 4, ground: 1 }, { life: 14, orbitPull: 0.8, corona: 1, coronaDps: 20 }],
  ), { fxKind: 'artificialSun', tags: ['summon', 'orbit'] }),

  // 9 eventHorizon (Dark 60 / Gravity 40) — sustained × point: a drifting disc that dilates time and erases the weak.
  spell('eventHorizon', '사건의 지평선', ['dark', 'gravity'], 3, 'aim', 14, ['curse', 'pull'], rows(
    { cd: 9, dmg: 30, split: 0.6, life: 6, dilation: 8, horizon: 2.5, threshold: 0.35 },
    ['dmg', 'hawking'],
    [{}, { hawking: 80 }, { cd: 8.5, threshold: 0.45 }],
  ), { fxKind: 'eventHorizon', tags: ['zone', 'execute'] }),

  // 10 venomHurricane (Poison 60 / Wind 40) — sustained × none: spiral gas arms rotating around the player.
  spell('venomHurricane', '맹독 허리케인', ['poison', 'wind'], 3, 'self', 12, ['poison', 'airborne'], rows(
    { cd: 10, dmg: 16, split: 0.6, life: 6, arms: 3, spin: 90, armW: 2, stacks: 2 },
    ['dmg'],
    [{}, { arms: 4, spin: 120, lift: 1 }, { life: 8, disperse: 1 }],
  ), { fxKind: 'venomHurricane', tags: ['zone', 'knockback'] }),

  // 12 eclipse (Light 50 / Dark 50) — sustained × point (see eclipse.ts): a breathing annulus at the cursor, totality flares.
  spell('eclipse', '일식', ['light', 'dark'], 3, 'aim', 12, ['curse', 'purge'], rows(
    { cd: 8, dmg: 20, split: 0.5, life: 8, corona: 6, umbraDmg: 20, coronaDmg: 14, flare: 40 },
    ['dmg', 'umbraDmg', 'coronaDmg', 'flare'],
    [{}, { drift: 1.5 }, { cd: 7.5, twin: 1 }],
  ), { fxKind: 'eclipse', tags: ['zone', 'debuff'] }),
  // ---- M5b (2026-12-11): Tier A, SPELL_DATABASE §3.2 #13–27. Cells / mana classes / mechanics: each behaviour file header.
  // Sustained rows: `cd` is the cooldown AFTER the effect ends (doc cd minus the effect's life, ≥ 2 s).
  // Channel rows: `cd` unused (mana per second). ALL NUMBERS ARE PLACEHOLDERS.
  // 13 plasmaOrb (Fire 50 / Lightning 50) — tap × direction: ricocheting, charging orb → Overload.
  spell('plasmaOrb', '플라스마 구체', ['fire', 'lightning'], 3, 'aim', 12, ['burn', 'shock'], rows(
    { cd: 3, dmg: 28, split: 0.5, count: 1, speed: 16, bounces: 12, burn: 5, arc: 0.3, over: 40, overPer: 5 },
    ['dmg', 'over', 'overPer', 'poolDps'],
    [{}, { count: 2, pair: 1 }, { pool: 1, poolDps: 25 }],
  ), { fxKind: 'plasmaOrb', tags: ['projectile', 'chain'] }),
  // 14 steamGeyser (Water 50 / Fire 50) — sustained × point: geyser-rune minefield.
  spell('steamGeyser', '증기 간헐천', ['water', 'fire'], 3, 'aim', 12, ['wet', 'burn', 'airborne'], rows(
    { cd: 2, dmg: 45, split: 0.5, runes: 4, life: 10, burn: 6, colDps: 10 },
    ['dmg', 'colDps', 'splash'],
    [{}, { chainRunes: 1 }, { runes: 6, splash: 25 }],
  ), { fxKind: 'geyserRune', tags: ['trap', 'zone'] }),
  // 15 meteorFall (Fire 60 / Gravity 40) — tap × point: lens pull, meteor, burning crater (parked meteor reused).
  spell('meteorFall', '유성 낙하', ['fire', 'gravity'], 3, 'aim', 16, ['burn', 'stagger', 'pull'], rows(
    { cd: 6, dmg: 160, split: 0.6, radius: 4.5, tele: 1.2, pull: 3, burn: 10, pitLife: 5, pitDps: 20 },
    ['dmg', 'pitDps', 'frag'],
    [{}, { frags: 3, frag: 60 }, { radius: 5.5, yank: 1 }],
  ), { fxKind: 'meteorLens', tags: ['aoe', 'pull'] }),
  // 16 solarFocus (Fire 50 / Light 50) — channel × point: mirrors converge on a wandering focal point.
  spell('solarFocus', '태양 초점', ['fire', 'light'], 3, 'aim', 14, ['burn', 'purge'], rows(
    { cd: 0.2, dmg: 12, split: 0.5, mirrors: 4, speed: 6, rayDmg: 12, burn: 8 },
    ['dmg', 'rayDmg', 'heat'],
    [{}, { mirrors: 6, purge: 1 }, { heat: 120 }],
  ), { fxKind: 'solarFocus', tags: ['beam', 'zone'] }),
  // 17 blackFlame (Fire 50 / Dark 50) — tap × direction: contagious, snowballing black fire.
  spell('blackFlame', '흑염', ['fire', 'dark'], 3, 'aim', 14, ['burn', 'curse'], rows(
    { cd: 3, dmg: 30, split: 0.5, bf: 14, leaps: 2, leapR: 6 },
    ['dmg', 'bf', 'soul'],
    [{}, { leaps: 3, leapR: 8 }, { soul: 80 }],
  ), { fxKind: 'blackFireball', tags: ['projectile', 'dot'] }),
  // 18 blazingBile (Poison 50 / Fire 50) — channel × direction: bile cone breath, chain ignition.
  spell('blazingBile', '맹화 독액', ['poison', 'fire'], 3, 'aim', 8, ['poison', 'burn'], rows(
    { cd: 0.2, dmg: 4, split: 0.5, angle: 50, reach: 8, wave: 1.2, ign: 20, burn: 6, poolDps: 12 },
    ['dmg', 'ign', 'poolDps'],
    [{}, { angle: 70, reach: 10, twin: 1 }, { smoke: 1 }],
  ), { fxKind: 'bileBreath', tags: ['cone', 'dot'] }),
  // 19 abyssGate (Water 50 / Dark 50) — sustained × point: intake gate → outfall in the player's zones.
  spell('abyssGate', '심연의 문', ['water', 'dark'], 3, 'aim', 12, ['wet', 'curse', 'pull'], rows(
    { cd: 2, dmg: 40, split: 0.5, life: 5, current: 4, pull: 3, cap: 12 },
    ['dmg', 'collide', 'geyser'],
    [{}, { throw: 1, collide: 20 }, { geyser: 30 }],
  ), { fxKind: 'abyssGateA', tags: ['zone', 'control'] }),
  // 20 crystalConductor (Ice 45 / Lightning 55) — rapid × direction: crystal shots plant pylons, arc fence.
  spell('crystalConductor', '결정 전도체', ['ice', 'lightning'], 3, 'aim', 12, ['chill', 'freeze', 'shock'], rows(
    { cd: 0.45, dmg: 12, split: 0.45, pylons: 4, pylonLife: 8, plantEvery: 0.8, fence: 20, pulse: 35 },
    ['dmg', 'fence', 'pulse', 'shatter'],
    [{}, { pylons: 5, shatter: 50 }, { web: 1 }],
  ), { fxKind: 'crystalShard', tags: ['projectile', 'construct'] }),
  // 21 stasisHex (Ice 50 / Dark 50) — tap × point: time stasis, stored-damage release.
  spell('stasisHex', '정지의 저주', ['ice', 'dark'], 3, 'aim', 12, ['chill', 'curse'], rows(
    { cd: 7, dmg: 10, split: 0.5, radius: 4, stasis: 2.5, mul: 1.3 },
    ['dmg', 'nova'],
    [{}, { nova: 30 }, { radius: 5, mul: 1.5, ring: 1 }],
  ), { fxKind: 'stasisBubble', tags: ['zone', 'control'] }),
  // 22 auroraVeil (Ice 40 / Light 60) — sustained × direction: curtain arc reflecting enemy bolts.
  spell('auroraVeil', '오로라 장막', ['ice', 'light'], 3, 'self', 6, ['chill', 'purge'], rows(
    { cd: 3, dmg: 25, split: 0.4, life: 6, arc: 120, refl: 40, pierce: 1, ripple: 30 },
    ['dmg', 'refl', 'ripple'],
    [{}, { arc: 180, pierce: 3 }, { ring: 1, freeze: 1 }],
  ), { fxKind: 'auroraVeil', tags: ['barrier', 'zone'] }),
  // 23 thunderDiscs (Lightning 60 / Wind 40) — tap × direction: boomerang discs strung with arcs.
  spell('thunderDiscs', '뇌풍 원반', ['lightning', 'wind'], 3, 'aim', 10, ['shock'], rows(
    { cd: 2.5, dmg: 18, split: 0.6, discs: 3, out: 10, arcDmg: 12 },
    ['dmg', 'arcDmg'],
    [{}, { discs: 4, orbit: 1 }, { splitDisc: 1 }],
  ), { fxKind: 'thunderDisc', tags: ['projectile', 'chain', 'knockback'] }),
  // 24 flashRail (Lightning 50 / Light 50) — tap × direction: charged instant rail + perpendicular forks.
  spell('flashRail', '섬광 레일', ['lightning', 'light'], 3, 'aim', 30, ['shock', 'purge'], rows(
    { cd: 3, dmg: 80, split: 0.5, charge: 0.4, length: 30, width: 1.2, fork: 0.4, rails: 1 },
    ['dmg'],
    [{}, { rails: 2 }, { ion: 1 }],
  ), { fxKind: 'flashRail', tags: ['beam', 'chain'] }),
  // 25 thunderRavens (Lightning 60 / Dark 40) — tap × direction: a released flock diving on marked targets.
  spell('thunderRavens', '뇌조 떼', ['lightning', 'dark'], 3, 'aim', 14, ['shock', 'curse'], rows(
    { cd: 7, dmg: 20, split: 0.6, ravens: 6, life: 6, storm: 60 },
    ['dmg', 'storm'],
    [{}, { ravens: 8, spawn: 1 }, { cascade: 1 }],
  ), { fxKind: 'thunderRaven', tags: ['summon', 'chain'] }),
  // 26 fungalColony (Poison 70 / Earth 30) — sustained × point: self-replicating mushroom colony.
  spell('fungalColony', '독버섯 군락', ['poison', 'earth'], 3, 'aim', 12, ['poison'], rows(
    { cd: 2, dmg: 15, split: 0.7, life: 12, seeds: 3, sprout: 0.25 },
    ['dmg'],
    [{}, { mycelium: 1 }, { burst: 1 }],
  ), { fxKind: 'fungalMushroom', tags: ['construct', 'zone', 'dot'] }),
  // 27 sinkhole (Earth 60 / Gravity 40) — sustained × point: pit trap removing a pack, ejection, heavy close.
  spell('sinkhole', '지반 함몰', ['earth', 'gravity'], 3, 'aim', 12, ['stagger', 'pull'], rows(
    { cd: 2.5, dmg: 60, split: 0.6, radius: 4, life: 4, pull: 2, fallR: 2, fall: 1.2, eject: 60, close: 120, pits: 1 },
    ['dmg', 'eject', 'close', 'thrown'],
    [{}, { pits: 2 }, { thrown: 30 }],
  ), { fxKind: 'sinkhole', tags: ['zone', 'control'] }),
  // ---- M5c (2026-12-11): Tier B, SPELL_DATABASE §3.3 #28–45 (cells / mana / mechanics: each behaviour file header).
  // Sustained rows: `cd` is the cooldown AFTER the effect ends. Channel rows: `cd` unused. ALL NUMBERS ARE PLACEHOLDERS.
  // 28 frozenTide — sustained × direction: a wave that freezes into a slick ice sheet.
  spell('frozenTide', '결빙 해류', ['water', 'ice'], 3, 'aim', 12, ['wet', 'chill', 'freeze'], rows(
    { cd: 2, dmg: 20, split: 0.5, reach: 9, angle: 90, life: 6, coll: 20 },
    ['dmg', 'coll', 'crack'],
    [{}, { reach: 11, angle: 140, edgeChill: 1 }, { crack: 50 }],
  ), { fxKind: 'iceSheet', tags: ['zone', 'control'] }),
  // 29 waterspout — sustained × point: lift-and-juggle column, slam scaled by the held count.
  spell('waterspout', '물기둥 회오리', ['water', 'wind'], 3, 'aim', 12, ['airborne', 'wet'], rows(
    { cd: 3, dmg: 12, split: 0.5, radius: 3, life: 3, slam: 40, perHeld: 10, columns: 1 },
    ['dmg', 'slam', 'perHeld'],
    [{}, { pull: 1 }, { columns: 2, bounce: 1 }],
  ), { fxKind: 'waterspout', tags: ['zone', 'control'] }),
  // 30 mudGolem — sustained × point: a taunting tank ally (sim/allies.ts).
  spell('mudGolem', '진흙 골렘', ['water', 'earth'], 3, 'aim', 12, ['wet', 'stagger'], rows(
    { cd: 2, dmg: 50, split: 0.4, hp: 400, hpMin: 40, life: 12 },
    ['dmg', 'hp'],
    [{}, { puddleGrow: 1 }, { mudlings: 1 }],
  ), { fxKind: 'mudGolem', tags: ['summon', 'ally'] }),
  // 31 rainbowLens — channel × direction: a wiping fan of rays, Dazzle.
  spell('rainbowLens', '무지개 렌즈', ['water', 'light'], 3, 'aim', 12, ['wet', 'purge'], rows(
    { cd: 0.2, dmg: 10, split: 0.4, rays: 7, reach: 16 },
    ['dmg'],
    [{}, { rays: 9, hop: 1 }, { refract: 1 }],
  ), { fxKind: 'rainbowLens', tags: ['beam'] }),
  // 32 tidalLock — sustained × point: flow / ebb field, collisions and crests.
  spell('tidalLock', '조석 고정', ['water', 'gravity'], 3, 'aim', 12, ['wet', 'pull'], rows(
    { cd: 2, dmg: 30, split: 0.5, radius: 7, life: 6, period: 1.5, pull: 3, push: 4, coll: 30, crest: 35 },
    ['dmg', 'coll', 'crest'],
    [{}, { period: 1.2, radius: 8 }, { lock: 1 }],
  ), { fxKind: 'tidalLock', tags: ['zone', 'pull'] }),
  // 33 rimeSkimmer — tap × direction: zig-zag ground skimmers, frost-venom trail, Crystallize.
  spell('rimeSkimmer', '서리독 활강체', ['ice', 'poison'], 3, 'aim', 12, ['chill', 'freeze', 'poison'], rows(
    { cd: 3, dmg: 22, split: 0.5, skimmers: 2, passes: 10, trail: 4 },
    ['dmg'],
    [{}, { skimmers: 3, trail: 6 }, { fork: 1 }],
  ), { fxKind: 'rimeSkimmer', tags: ['projectile', 'dot'] }),
  // 34 cometOrbit — sustained × none: a Kepler-orbit comet around the player.
  spell('cometOrbit', '얼음 혜성', ['ice', 'gravity'], 3, 'self', 12, ['chill', 'freeze', 'pull'], rows(
    { cd: 2, dmg: 40, split: 0.6, life: 10, period: 4, aph: 14, pulse: 20, comets: 1 },
    ['dmg', 'pulse'],
    [{}, { comets: 2 }, { perihelion: 1 }],
  ), { fxKind: 'iceComet', tags: ['orbit', 'zone'] }),
  // 35 toxicCurrent — tap × direction: a chain that only jumps between poisoned enemies, Corrode.
  spell('toxicCurrent', '독전류', ['lightning', 'poison'], 3, 'aim', 12, ['shock', 'poison'], rows(
    { cd: 1.6, dmg: 20, split: 0.5, seed: 3, cap: 20, bolts: 1 },
    ['dmg'],
    [{}, { bolts: 2, seed: 5 }, { nova: 1 }],
  ), { fxKind: 'toxicCurrent', tags: ['chain'] }),
  // 36 telluricSurge — tap × direction: a forking ground crack (ground-only).
  spell('telluricSurge', '지전류', ['lightning', 'earth'], 3, 'aim', 12, ['shock', 'stagger'], rows(
    { cd: 2.6, dmg: 30, split: 0.5, heads: 6, crackDps: 10 },
    ['dmg', 'crackDps', 'relay', 'spire'],
    [{}, { heads: 9, relay: 50 }, { spire: 50 }],
  ), { fxKind: 'telluricHead', tags: ['chain', 'ground'] }),
  // 37 toxicRadiance — sustained × none: alternating light / poison novas, Irradiate.
  spell('toxicRadiance', '독광 맥동', ['poison', 'light'], 3, 'self', 12, ['poison', 'purge'], rows(
    { cd: 2, dmg: 25, split: 0.5, radius: 7, life: 8, mini: 20, amp: 0 },
    ['dmg', 'mini', 'melt'],
    [{}, { radius: 8.5, amp: 0.1 }, { melt: 80 }],
  ), { fxKind: 'toxicRadiance', tags: ['nova', 'dot'] }),
  // 38 plagueThralls — tap × point: Hex; hexed deaths rise as allied thralls.
  spell('plagueThralls', '역병 노예', ['poison', 'dark'], 3, 'aim', 12, ['poison', 'curse'], rows(
    { cd: 4, dmg: 15, split: 0.6, hexN: 5, thrallLife: 8, thrallDps: 15, thralls: 8, burst: 0 },
    ['dmg', 'thrallDps', 'burst'],
    [{}, { hexHit: 1 }, { thralls: 12, burst: 60 }],
  ), { fxKind: 'plagueThrall', tags: ['summon', 'ally', 'dot'] }),
  // 39 toxicCondensate — sustained × point: inhale stacks and clouds, fire them at another pack.
  spell('toxicCondensate', '맹독 응축핵', ['poison', 'gravity'], 3, 'aim', 12, ['poison', 'pull'], rows(
    { cd: 4.5, dmg: 20, split: 0.6, life: 2.5, minStore: 20, coreDmg: 30 },
    ['dmg', 'coreDmg'],
    [{}, { splitCore: 1 }, { well: 1 }],
  ), { fxKind: 'condenser', tags: ['zone', 'pull', 'dot'] }),
  // 40 duneWake — sustained × none: dunes dropped by movement fire synchronized gusts.
  spell('duneWake', '모래 물결', ['wind', 'earth'], 3, 'self', 12, ['stagger'], rows(
    { cd: 2, dmg: 25, split: 0.5, life: 10 },
    ['dmg', 'storm'],
    [{}, { absorb: 1 }, { storm: 20 }],
  ), { fxKind: 'duneWake', tags: ['zone', 'knockback'] }),
  // 41 mirage — sustained × point: decoy allies that draw aggro and flash.
  spell('mirage', '신기루', ['wind', 'light'], 3, 'aim', 12, ['purge'], rows(
    { cd: 2, dmg: 15, split: 0.4, mirages: 3, life: 8, hits: 3, gust: 15, flash: 50, flashR: 4 },
    ['dmg', 'gust', 'flash'],
    [{}, { hits: 5, flashR: 5 }, { swap: 1 }],
  ), { fxKind: 'mirageDecoy', tags: ['summon', 'ally'] }),
  // 42 wailingGale — tap × direction: a fear cone, panic collisions.
  spell('wailingGale', '통곡의 바람', ['wind', 'dark'], 3, 'aim', 12, ['curse', 'stagger'], rows(
    { cd: 3, dmg: 20, split: 0.5, angle: 80, reach: 10, fear: 1.5, coll: 30 },
    ['dmg', 'coll'],
    [{}, { angle: 120, reach: 12, spread: 1 }, { back: 1 }],
  ), { fxKind: 'wailingGale', tags: ['cone', 'control'] }),
  // 43 vacuumCorridor — tap × direction: a line pull, then a sonic boom down the line.
  spell('vacuumCorridor', '진공 회랑', ['wind', 'gravity'], 3, 'aim', 12, ['airborne', 'pull'], rows(
    { cd: 4.5, dmg: 90, split: 0.5, length: 18, corridors: 1 },
    ['dmg', 'wakeDps'],
    [{}, { corridors: 2 }, { wakeDps: 20 }],
  ), { fxKind: 'vacuumCorridor', tags: ['beam', 'pull', 'knockback'] }),
  // 44 sanctuaryMonolith — sustained × point: a defensive zone construct that topples at the end.
  spell('sanctuaryMonolith', '성역의 석비', ['earth', 'light'], 3, 'aim', 12, ['purge', 'stagger'], rows(
    { cd: 5, dmg: 15, split: 0.4, radius: 6, life: 10, beam: 30 },
    ['dmg', 'beam', 'slam', 'topple'],
    [{}, { radius: 7, slam: 80 }, { topple: 160 }],
  ), { fxKind: 'sanctuaryMonolith', tags: ['zone', 'defense'] }),
  // 45 graveGrasp — sustained × point: snaring hands that drag the weak under.
  spell('graveGrasp', '무덤의 손아귀', ['earth', 'dark'], 3, 'aim', 12, ['curse'], rows(
    { cd: 2.5, dmg: 30, split: 0.5, hands: 10, root: 1.5, drag: 50, exec: 0.2 },
    ['dmg', 'drag'],
    [{}, { hands: 14, share: 1 }, { exec: 0.3, graves: 1 }],
  ), { fxKind: 'graveHand', tags: ['zone', 'control'] }),
];
/** Sim-derived balance factor per tier level (`pw`, multiplied into every hit/DoT this spell deals; reactions excluded).
 *  Fitted so the benchmark (tests/spells.test.ts, SPELL_DATABASE §0.4) lands on the doc's power-unit targets
 *  (F1/F2/F3 = 2.0/2.5/3.0 PU ≈ 560/700/840 pack DPS); clamped to 0.2–2.0. */
export const FUSED_PW: Readonly<Record<string, readonly number[]>> = {
  infernoTornado: [0.46, 0.23, 0.2],
  stormDeluge: [2.0, 1.07, 0.81],
  emSingularity: [0.77, 0.51, 0.52],
  thermalShock: [1.26, 0.66, 0.52],
};
for (const d of FUSED_SPELLS) d.levels.forEach((l, i) => { l.pw = FUSED_PW[d.id]?.[i] ?? 1; });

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

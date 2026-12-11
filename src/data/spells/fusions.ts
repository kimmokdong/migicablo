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
];

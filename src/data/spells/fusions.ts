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
  // 1 infernoTornado (Fire 60 / Wind 40) — roaming firestorm. Spawns 6 m toward Densest(5); roams `roam` m/s toward
  // Densest (re-target 1 s), never within 3 m of the player. dmg per `tick` in core r`core` + Burn + Airborne `air` s ·
  // pull r`pullR` at `pull` m/s · trail [G] (w2, `trailLife` s, `trailDps` + Burn `trailBurn`) · feeding: Burning
  // enemies touched lose Burn, tornado +0.15 m core / +5 % dmg (cap +1.5 m / +50 %) · count · binary: tornadoes ≤ 5 m
  // lock 2 s at +30 % · eject: on expiry N ember bolts (10 m, ejectDmg, Burn) + trail flare ×2 for 1 s.
  spell('infernoTornado', '지옥불 토네이도', ['fire', 'wind'], 3, 'densest', 14, ['burn', 'airborne', 'pull'], rows(
    { cd: 6, dmg: 22, dr: 5, split: 0.6, count: 1, life: 6, core: 2.5, tick: 0.25, air: 0.5, pull: 2, pullR: 5, roam: 4,
      trailLife: 3, trailDps: 15, trailBurn: 8 },
    ['dmg', 'trailDps', 'ejectDmg'],
    [{}, { count: 2, binary: 1 }, { life: 8, eject: 8, ejectDmg: 30 }],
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

  // 6 emSingularity (Lightning 70 / Gravity 30) — stationary magnetic core on Densest(5). Tethers the nearest
  // untethered enemy ≤ `reach` m every 0.25 s (max `tethers`); tethered: dmg per 0.25 s + Shock, reeled `reel` m/s
  // (Grounded); tether lines hit non-tethered enemies they touch (w0.6) for `lineDmg` per 0.25 s. After `flip` s all
  // tethered are yanked in and the core Discharges r3: `discharge` + `perTether` each (cap +`perCap`), Shock + Stagger;
  // snapped tethers arc once (`snap`). second: tethered enemies also tether a neighbour ≤ 4 m (max 16) ·
  // magnetar: core stays N s pulling (r8) and absorbing enemy projectiles.
  spell('emSingularity', '전자기 특이점', ['lightning', 'gravity'], 3, 'densest', 14, ['shock', 'pull', 'stagger'], rows(
    { cd: 6, dmg: 20, dr: 5, split: 0.7, tethers: 8, reach: 8, reel: 2, lineDmg: 20, flip: 3, discharge: 40, perTether: 12, perCap: 120, snap: 30 },
    ['dmg', 'lineDmg', 'discharge', 'perTether', 'perCap', 'snap'],
    [{}, { second: 1 }, { magnetar: 2 }],
  ), { fxKind: 'emSingularity', tags: ['zone', 'pull', 'chain'] }),

  // 11 thermalShock (Fire 50 / Ice 50) — mark-and-detonate on Densest(5). Cold phase r`radius`: dmg + `chill` Chill +
  // Mark (`mark` s) · Heat phase `delay` s later, same spot: `heat` dmg (Burn on non-marked only); every marked enemy
  // Fractures: `fracture` + maxHp% (`hpPct`, elite 2 %, boss 0.5 %; Frozen ×2) and 3 shards (4 m, `shard` dmg, mark) ·
  // cycles: per cast (2nd at the next densest point) · chainFracture: Fracture on ≥ 3 Chill fractures marked
  // neighbours ≤ 3 m (max 6 per cycle).
  spell('thermalShock', '열충격', ['fire', 'ice'], 3, 'densest', 12, ['burn', 'chill', 'freeze'], rows(
    { cd: 3.5, dmg: 20, dr: 5, split: 0.5, radius: 5, chill: 3, mark: 3, delay: 0.8, heat: 25, fracture: 50, hpPct: 0.06,
      shards: 3, shard: 15, cycles: 1 },
    ['dmg', 'heat', 'fracture', 'shard'],
    [{}, { cycles: 2 }, { chainFracture: 6 }],
  ), { fxKind: 'thermalShock', tags: ['zone', 'reaction'] }),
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
];

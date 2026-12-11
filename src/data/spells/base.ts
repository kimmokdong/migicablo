// [W3] The ten base spells (tier 0, Lv1–5) — transcribed from docs/SPELL_DATABASE.md §1.
// Every level row is ABSOLUTE (LDM 1.00/1.10/1.22/1.36/1.50 already applied to damage numbers that the doc lists as
// Lv1 values; numbers the doc marks "absolute" are not scaled). Seconds, metres, damage per hit / per tick, angles in
// radians. A numeric flag = 1 enables a rule; absent/0 = off. `dr` = Densest(r) cluster radius for targeting.
// `levelLines[i]` = i18n key `spell.<id>.lv<i+1>`.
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
    // evolved / fused spells are ONE complete form (combat v3, 2026-12-12): its card / tooltip lists every line the old
    // Lv1–3 rows had (`spell.<id>.lv1..lv3`), since the form carries all of those behaviours
    levelLines: tier > 0 && levels.length === 1 ? [[1, 2, 3].map(l => `spell.${id}.lv${l}`)] : levels.map((_, i) => [`spell.${id}.lv${i + 1}`]),
    tags: opts.tags ?? [],
  };
}

/** Level Damage Multiplier (SPELL_DATABASE §0.2). */
export const LDM = [1, 1.1, 1.22, 1.36, 1.5] as const;
const r1 = (v: number) => Math.round(v * 10) / 10;
const deg = (d: number) => d * Math.PI / 180;
/** Sim-derived balance factor per spell and level, multiplied into the LDM-scaled damage keys. Fitted so the headless
 *  benchmark (tests/spells.test.ts: 30 immortal dummies in a 10 m disc, SPELL_DATABASE §0.4) reproduces the doc's
 *  per-spell pack-DPS targets (§1 summary table; Lv2/Lv4 = geometric interpolation). The doc's own numbers are
 *  design-time assumptions that "the headless sim must re-derive" (§0.4); mechanics are unchanged. Keeps every base
 *  spell within 0.6–1.6× of the median pack DPS at equal level (director balance rule). */
// combat v3 second pass (2026-12-12): only gravityWell's damage still comes from these rows (every other base spell's
// damage is set in cast.ts MANUAL_LEVELS / REPLACE_LEVELS); gravityWell ×2.39 → ×3.44 over Lv1 → Lv5 (was 0.57 → 1.16).
export const TUNE: Readonly<Record<string, readonly number[]>> = {
  fireball: [0.44, 0.44, 0.48, 0.26, 0.3],
  tidalWave: [2.55, 1.46, 1.86, 1.3, 0.92],
  frostLances: [2.92, 1.76, 2.16, 2.56, 2.63],
  chainLightning: [5.63, 2.41, 2.32, 1.55, 1.46],
  miasma: [0.11, 0.17, 0.54, 1.02, 1.27],
  galeBlades: [0.87, 0.98, 1.1, 0.56, 0.61],
  stoneSpires: [0.72, 0.66, 0.85, 0.47, 0.4],
  prismRay: [1.09, 1.16, 1.61, 1.09, 0.73],
  umbralField: [0.43, 0.47, 0.54, 0.49, 0.65],
  gravityWell: [2.39, 3.19, 3.85, 3.21, 3.44],
};

/** Build 5 absolute rows: `base` (Lv1) + per-level overrides; keys in `scaled` are multiplied by LDM × tune. */
function rows(base: SpellLevel, scaled: string[], lv: Array<Partial<SpellLevel>>, tune: readonly number[] = [1, 1, 1, 1, 1]): SpellLevel[] {
  const out: SpellLevel[] = [];
  let cur: SpellLevel = { ...base };
  for (let l = 0; l < 5; l++) {
    cur = { ...cur, ...(lv[l] ?? {}) } as SpellLevel;
    const row: SpellLevel = { ...cur };
    for (const k of scaled) if (row[k] !== undefined) row[k] = r1(row[k] * LDM[l] * tune[l]);
    out.push(row);
  }
  return out;
}

export const BASE_SPELLS: SpellDef[] = [
  // 1.1 fireball — homing orb(s) → blast. count [+N] · radius: blast r · speed 14 m/s · burn: dps (3 s, +1 Heat) ·
  // kindling: burning enemies dying burst r2 for kindleDmg + Burn (cap 8/s) · pool: ember pool life (r2, poolDps, [G]) ·
  // greatEvery: every Nth cast one Great Orb (greatDmg abs, greatR) leaving a Fire Ring (annulus 4.5–5, ring s, ringDps [G]).
  spell('fireball', '화염구', ['fire'], 0, 'nearest', 14, ['burn'], rows(
    { cd: 1.3, dmg: 26, count: 1, radius: 2.5, speed: 14, burn: 4 },
    ['dmg', 'burn', 'kindleDmg', 'poolDps', 'ringDps'],
    [{}, { count: 2 }, { radius: 3, kindling: 1, kindleDmg: 10 }, { count: 3, pool: 3, poolDps: 6 },
      { greatEvery: 4, greatDmg: 80, greatR: 5, ring: 4, ringDps: 10 }], TUNE.fireball,
  ), { fxKind: 'fireball', tags: ['projectile', 'aoe'] }),

  // 1.2 tidalWave — expanding annulus sector [G]. arc · reach · width 1.5 · speed 12 · knock (m; elite 1, boss 0) ·
  // wet (s) · puddles [+N] (puddleR, puddleLife) · undertow: return pass fraction · twin: opposite wave ·
  // springEvery: every Nth cast a 360° Spring Tide (springReach, ×springMul dmg, springKnock, 6 puddles on a 10 m ring).
  spell('tidalWave', '해일', ['water'], 0, 'densest', 11, ['wet'], rows(
    { cd: 2.2, dmg: 14, dr: 4, arc: deg(70), reach: 10, width: 1.5, speed: 12, knock: 3, wet: 4, puddles: 1, puddleR: 1.5, puddleLife: 6 },
    ['dmg'],
    [{}, { arc: deg(110), reach: 12, puddles: 2 }, { undertow: 0.6 }, { twin: 1, puddleR: 2, puddles: 3 },
      { springEvery: 3, springReach: 14, springMul: 1.4, springKnock: 4, puddleLife: 8, wet: 6 }], TUNE.tidalWave,
  ), { groundOnly: true, fxKind: 'tidalWave', tags: ['wave', 'aoe'] }),

  // 1.3 frostLances — fan of piercing lances (chest height). count [+N] · fan (total angle) · speed 24 · reach 16 ·
  // pierce · width (capsule r) · chill: stacks per hit · splinter: shards on Frozen hit / pierce spent (3, 30°, 5 m,
  // shardDmg, +1 Chill, pierce 1) · frostLine: [G] line life (w 0.8, +1 Chill / 0.5 s) · glacierEvery: Glacier Spear
  // every Nth cast (glacierDmg abs, w 1.6, 20 m, Freeze non-elites 1.5 s / elites +3 Chill, 8 shards 6 m glacierShard dmg).
  spell('frostLances', '서리 창', ['ice'], 0, 'aim', 16, ['chill', 'freeze'], rows(
    { cd: 1.1, dmg: 12, count: 3, fan: deg(15), speed: 24, reach: 16, pierce: 3, width: 0.25, chill: 1 },
    ['dmg', 'shardDmg'],
    [{}, { count: 5, fan: deg(40), pierce: 4 }, { splinter: 3, shardDmg: 5 }, { pierce: 999, frostLine: 2 },
      { glacierEvery: 3, glacierDmg: 45, glacierShard: 8 }], TUNE.frostLances,
  ), { fxKind: 'frostLance', tags: ['projectile', 'pierce'] }),

  // 1.4 chainLightning — instant chain from Strongest. chains: jumps (targets − 1) [+N] · jumpR · falloff · restrike:
  // fraction when no unhit target (max 2) · bolts: per cast (2nd from Nearest) · fork: chance per jump (cap 12 targets) ·
  // overcharge: first target ×2 + re-strike 0.5 s later at 40 % · skyEvery: Sky Bolt every Nth cast on Strongest ≤ 16 m
  // (skyDmg abs + r3 blast skyBlast abs) · revisit: chains may revisit each hit target once at that fraction.
  spell('chainLightning', '연쇄 번개', ['lightning'], 0, 'strongest', 12, ['shock'], rows(
    { cd: 1.2, dmg: 18, chains: 3, jumpR: 5, falloff: 0.88, restrike: 0.35, bolts: 1 },
    ['dmg'],
    [{}, { bolts: 2 }, { fork: 0.35, jumpR: 6 }, { overcharge: 1, chains: 5 },
      { skyEvery: 5, skyDmg: 90, skyBlast: 30, revisit: 0.5 }], TUNE.chainLightning,
  ), { fxKind: 'chainLightning', tags: ['chain', 'instant'] }),

  // 1.5 miasma — lobbed vial (0.7 s) → drifting poison cloud. dmg = impact (r3) · count [+N] (2nd ≥ 6 m apart) ·
  // radius · life · tick 0.5 (+stacks per tick) · drift 0.6 m/s toward the enemy centroid ≤ 8 m · contagion: deaths
  // with ≥ 3 stacks spawn mini-clouds (r1.5, 2.5 s, cap 8) · merge: overlapping clouds merge (cap r5, 10 s) ·
  // stackCap · pulse: every N s a ring r+1 adds +2 stacks · burst: on expiry dmg per stack, −30 % stacks.
  spell('miasma', '독안개', ['poison'], 0, 'densest', 12, ['poison'], rows(
    { cd: 3, dmg: 8, dr: 3, count: 1, radius: 3, life: 5, tick: 0.5, stacks: 1, drift: 0.6 },
    ['dmg', 'burst'],
    [{}, { radius: 3.6, count: 2 }, { contagion: 1 }, { merge: 1, stackCap: 15 }, { pulse: 2, burst: 3 }], TUNE.miasma,
  ), { fxKind: 'miasmaCloud', tags: ['zone', 'dot'] }),

  // 1.6 galeBlades — boomerang blades (Aim ±30°). count [+N] · reach (out) · speed 12 out / 14 back · radius 0.6 ·
  // knock (m, outbound, non-elite) · spiral: widening spiral + Airborne `lift` s when hit out & back · orbit: returning
  // blades orbit r2.5 for 0.8 s (orbitDmg, knock 2) · cycloneEvery: Cyclone every N s (r2.5, roams 4 m/s 4 s,
  // cycloneDmg abs per 0.5 s, pull 1.5, Airborne; blades through it ×2 speed, +50 %).
  spell('galeBlades', '바람 칼날', ['wind'], 0, 'self', 9, ['airborne'], rows(
    { cd: 1.6, dmg: 8, count: 2, reach: 7, speed: 12, back: 14, radius: 0.6, knock: 1.5 },
    ['dmg', 'orbitDmg'],
    [{}, { count: 3, reach: 8 }, { spiral: 1, lift: 0.6 }, { count: 4, orbit: 1, orbitDmg: 8 },
      { cycloneEvery: 6, cycloneDmg: 12 }], TUNE.galeBlades,
  ), { fxKind: 'galeBlade', tags: ['projectile', 'knockback'] }),

  // 1.7 stoneSpires — lines of eruptions [G], heavy, Stagger. count per line · lines [+N] · fan (between lines) ·
  // spacing 1.2 · start 1.5 · radius 1 · delay 0.06 · pillar: last spire stays (s; obstacle r0.8, 3 hits, max 6) ·
  // aftershock: line re-erupts 0.5 s later at that fraction · starEvery: radial star of 8 lines (10 m) every Nth cast ·
  // pillarBlast: expiring pillars explode r2.5 (abs, Stagger).
  spell('stoneSpires', '대지 송곳', ['earth'], 0, 'aim', 10, ['stagger'], rows(
    { cd: 1.8, dmg: 34, count: 6, lines: 1, fan: 0, spacing: 1.2, start: 1.5, radius: 1, delay: 0.06 },
    ['dmg'],
    [{}, { lines: 2, fan: deg(20), count: 7 }, { pillar: 4 }, { lines: 3, fan: deg(25), aftershock: 0.5 },
      { starEvery: 4, pillarBlast: 30 }], TUNE.stoneSpires,
  ), { groundOnly: true, fxKind: 'stoneSpire', tags: ['line', 'heavy'] }),

  // 1.8 prismRay — sweeping beam on Best line(14, 0.8). reach · width 0.8 · sweep (angle over sweepT 0.5 s) · hold 0.5 s
  // (holdDmg per 0.1 s) · Purge · refract: once per sweep split at the first elite/shielded/reflective (±30°, 8 m, 50 %) ·
  // twin: mirrored beam · verdict: the hold becomes a lance on Strongest (1.2 s, verdictDmg per 0.1 s, +5 %/tick) ·
  // shards: kills burst into N homing shards (8 m, 10 dmg).
  spell('prismRay', '프리즘 광선', ['light'], 0, 'aim', 14, ['purge'], rows(
    { cd: 2, dmg: 16, reach: 14, width: 0.8, sweep: deg(40), sweepT: 0.5, hold: 0.5, holdDmg: 3 },
    ['dmg', 'holdDmg', 'verdictDmg'],
    [{}, { sweep: deg(70), reach: 18 }, { refract: 1 }, { twin: 1 }, { verdict: 1.2, verdictDmg: 6, shards: 3 }], TUNE.prismRay,
  ), { fxKind: 'prismRay', tags: ['beam', 'pierce', 'bestLine'] }),

  // 1.9 umbralField — curse zone (fade-in 0.4 s, tick 0.5 s). dmg per tick · radius · life · count [+N] (2nd ≥ 6 m) ·
  // curse (+15 % taken, linger 2 s after leaving) · slow inside · wraiths: deaths inside release a homing wraith
  // (9 m/s, 3 s, 12 dmg + Curse, cap 6) · collapse: on expiry each enemy inside ≥ 1 s takes that fraction of the damage
  // it received inside (cap 80 + 8/min, elites ×3).
  spell('umbralField', '저주의 장', ['dark'], 0, 'densest', 10, ['curse'], rows(
    { cd: 3.5, dmg: 6, dr: 3.5, radius: 3.5, life: 4, count: 1, tick: 0.5, curse: 0.15, linger: 2 },
    ['dmg'],
    [{}, { radius: 4.2, slow: 0.2 }, { wraiths: 1 }, { count: 2 }, { collapse: 0.2 }], TUNE.umbralField,
  ), { fxKind: 'umbralField', tags: ['zone', 'debuff', 'lifesteal'] }),

  // 1.10 gravityWell — thrown (0.5 s) → pull zone → implosion (heavy). dmg = implosion base (+perEnemy per enemy
  // inside, bonus ≤ +100 %) · radius: pull r · pull m/s · life 2.5 · tickDmg per 0.5 s · implR · count [+N] ·
  // debris: implosion throws N shards (6 m, 10 dmg ×LDM, pierce 2, Stagger) · tether: wells ≤ 10 m linked (1 m, −50 %,
  // 6 dps) · repulse: 0.4 s later a wave r6 (knock 4 m, Stagger) · crush: implosion hits are Crushed (s, +20 %).
  spell('gravityWell', '중력장', ['gravity'], 0, 'densest', 12, ['pull'], rows(
    { cd: 4, dmg: 16, dr: 5, count: 1, radius: 5, pull: 3, life: 2.5, tickDmg: 2, implR: 2.5, perEnemy: 2 },
    ['dmg', 'tickDmg', 'perEnemy', 'debrisDmg', 'tetherDps'],
    [{}, { radius: 6, implR: 3 }, { debris: 6, debrisDmg: 10 }, { count: 2, tether: 1, tetherDps: 6 },
      { repulse: 6, crush: 3 }], TUNE.gravityWell,
  ), { fxKind: 'gravityWell', tags: ['zone', 'pull'] }),
];

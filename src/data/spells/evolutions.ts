// [W3] Tier-II evolutions (maxLevel 3 = II-1..II-3, absolute numbers per tier level) — docs/SPELL_DATABASE.md §2.1,
// §2.3, §2.4 — and their recipes (mastered base spell → evolution). Tier III apexes are out of scope for v1.
import type { EvolutionDef } from '../defs';
import { spell } from './base';

export const EVOLVED_SPELLS = [
  // 2.1 hellfire — meteor (0.5 s telegraph, impact hits all, heavy) → Hellfire Pit zone [G].
  // dmg = impact (radius) · dr: Densest(r) · count: meteors per cast · pitR · pitLife · pitDps (+ burn dps) per 0.5 s
  // tick · heat: Heat per 0.5 s inside a pit; at combustAt Heat → Combust (r2, combust + combustHp × max HP; elite 1 %,
  // boss 0.25 %; Heat reset) · maxPits · wall: pits ≤ wallRange apart joined by a Fire Wall (width wallW, wallDps + Burn)
  // · chain: Combust gives chainHeat Heat to every enemy within r3 (rate cap 10/s).
  spell('hellfire', '지옥불', ['fire'], 1, 'densest', 14, ['burn'], [
    { cd: 1.6, dmg: 55, dr: 3.5, count: 1, radius: 3, pitR: 3.5, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
      combust: 40, combustHp: 0.04, maxPits: 3 },
    { cd: 1.6, dmg: 55, dr: 3.5, count: 2, radius: 3, pitR: 3.5, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
      combust: 40, combustHp: 0.04, maxPits: 3, wall: 1, wallRange: 9, wallW: 1.2, wallDps: 20 },
    { cd: 1.6, dmg: 55, dr: 3.5, count: 2, radius: 3, pitR: 4, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
      combust: 40, combustHp: 0.04, maxPits: 3, wall: 1, wallRange: 9, wallW: 1.2, wallDps: 20, chain: 1, chainHeat: 2 },
  ], { fxKind: 'hellfireMeteor', tags: ['aoe', 'zone'] }),

  // 2.4 thunderstorm — persistent Storm Cloud following the player with `lag` s lag (re-cast refreshes it).
  // radius: cloud zone · tick: s between strikes (random enemy inside, Shocked/Wet weighted ×weight) · dmg per strike
  // + Shock · chains: extra targets within jumpR at falloff · electrify: strikes electrify puddles/conductive ≤ 2 m ·
  // second: a 2nd cloud roams to Densest ≤ 18 m at roam m/s · clapEvery: every Nth strike of a cloud is a Thunderclap
  // (clapR, clapDmg, Stagger).
  spell('thunderstorm', '천둥 폭풍', ['lightning'], 1, 'self', 12, ['shock'], [
    { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.3, weight: 3, chains: 2, jumpR: 5, falloff: 0.7 },
    { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.22, weight: 3, chains: 2, jumpR: 5, falloff: 0.7, electrify: 2 },
    { cd: 1, dmg: 30, radius: 9, lag: 1, tick: 0.22, weight: 3, chains: 2, jumpR: 5, falloff: 0.7, electrify: 2,
      second: 1, roam: 6, roamRange: 18, clapEvery: 10, clapR: 4, clapDmg: 80 },
  ], { fxKind: 'stormCloud', tags: ['chain', 'summon'] }),

  // 2.3 absoluteZero — self-centred Frost Nova + permanent Cold Aura. dmg = nova · radius: nova r · chill: stacks per
  // nova hit · aura: Cold Aura r (+auraChill per 0.5 s) · freeze: Freeze duration from this spell (s) · statueChill:
  // enemies touching a Statue +1 Chill per 0.5 s · shatter: statues shatter (next nova / Freeze end) r shatterR for
  // shatter dmg + shardChill.
  spell('absoluteZero', '절대 영도', ['ice'], 1, 'self', 8, ['freeze', 'chill'], [
    { cd: 2.5, dmg: 40, radius: 6, chill: 3, aura: 3, auraChill: 1, freeze: 1.5 },
    { cd: 2.5, dmg: 40, radius: 7.5, chill: 3, aura: 3, auraChill: 1, freeze: 2, statueChill: 1 },
    { cd: 2.5, dmg: 40, radius: 7.5, chill: 3, aura: 3, auraChill: 1, freeze: 2, statueChill: 1, shatter: 60, shatterR: 3, shardChill: 2 },
  ], { fxKind: 'absoluteZeroNova', tags: ['nova', 'control'] }),
];

/** Sim-derived balance factor per tier level (`pw`, multiplied into every hit/DoT this spell deals; reactions excluded).
 *  Fitted so the benchmark (tests/spells.test.ts, SPELL_DATABASE §0.4) lands on the doc's power-unit targets
 *  (II-1/II-2/II-3 = 1.4/1.7/2.0 PU ≈ 390/475/560 pack DPS); clamped to 0.2–2.0. */
export const EVOLVED_PW: Readonly<Record<string, readonly number[]>> = {
  hellfire: [0.26, 0.42, 0.44],
  thunderstorm: [1.07, 0.91, 0.33],
  absoluteZero: [2.0, 2.0, 1.33],
};
for (const d of EVOLVED_SPELLS) d.levels.forEach((l, i) => { l.pw = EVOLVED_PW[d.id]?.[i] ?? 1; });

export const EVOLUTION_RECIPES: EvolutionDef[] = [
  { from: 'fireball', to: 'hellfire' },
  { from: 'chainLightning', to: 'thunderstorm' },
  { from: 'frostLances', to: 'absoluteZero' },
];

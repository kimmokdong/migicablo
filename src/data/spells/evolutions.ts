// Tier-II evolutions (maxLevel 3 = II-1..II-3) and their recipes (mastered base spell → evolution).
// CASTING MODEL v2 milestone M2 (2026-12-11, SPELL_DATABASE §0.6 rule 1): an evolution stays in its base spell's cell
// (input model × aim) and mana class, and keeps the slot. These rows are MANUAL-CASTING numbers already (cast.ts
// DESIGNED_ROWS: no auto → manual cooldown conversion). ALL NUMBERS ARE PLACEHOLDERS (balance comes after identities).
// The pre-M2 evolutions are parked, not registered: absoluteZero (self nova) → src/sim/spells/parked/frostNova.ts,
// thunderstorm (cloud over the player) → parked/stormCloud.ts (its idea now drives the fusion stormDeluge), the old
// hellfire meteor pits → parked/meteorPits.ts. Tier III apexes are out of scope.
import type { EvolutionDef } from '../defs';
import { spell } from './base';

export const EVOLVED_SPELLS = [
  // hellfire 지옥불 — tap × direction (fireball's cell), mana 18→22. A heavier, slower fireball flies to the aim point,
  // explodes bigger (heavy) and leaves burning ground (hellfirePit: Burn ticks, Heat → Combust, fire world reactions).
  // dmg = blast · radius = blast r · speed m/s · burn dps · pitR / pitLife / pitDps (per 0.5 s tick = pitDps × 0.5) ·
  // heat per tick, combustAt, combust + combustHp × max HP (elite 1 %, boss 0.25 %) · maxPits ·
  // II-2 trailEvery m → path burst r trailR, trailDmg · II-3 erupt: the ground erupts on expiry (eruptDmg, r = pit r).
  spell('hellfire', '지옥불', ['fire'], 1, 'aim', 16, ['burn'], [
    { cd: 1.2, dmg: 60, radius: 3.6, speed: 16, burn: 6, pitR: 3, pitLife: 3, pitDps: 14, heat: 1, combustAt: 5,
      combust: 30, combustHp: 0.03, maxPits: 3 },
    { cd: 1.2, dmg: 66, radius: 3.8, speed: 16, burn: 6, pitR: 3, pitLife: 3.5, pitDps: 14, heat: 1, combustAt: 5,
      combust: 30, combustHp: 0.03, maxPits: 3, trailEvery: 3, trailR: 1.6, trailDmg: 18 },
    { cd: 1.1, dmg: 72, radius: 3.8, speed: 17, burn: 7, pitR: 3.5, pitLife: 3.5, pitDps: 16, heat: 1, combustAt: 5,
      combust: 30, combustHp: 0.03, maxPits: 3, trailEvery: 3, trailR: 1.6, trailDmg: 20, erupt: 1, eruptDmg: 50 },
  ], { fxKind: 'hellfire', tags: ['projectile', 'aoe', 'zone'] }),

  // glacierLances 빙하 창 — rapid × direction (frostLances' cell), 0 mana. Thick heavy lances; enemies frozen after a hit
  // become ice statues that shatter (death or freeze end) into shards hitting neighbours.
  // dmg per lance · count, fan rad · pierce · speed · reach · width = capsule r · chill stacks per hit ·
  // shards per shatter, shardDmg, shardRange m · II-3 shardChill stacks per shard hit, chainShatter: a shard that
  // leaves an enemy frozen makes one more statue (one generation).
  spell('glacierLances', '빙하 창', ['ice'], 1, 'aim', 18, ['chill', 'freeze'], [
    { cd: 0.42, dmg: 16, count: 1, fan: 0, pierce: 2, speed: 24, reach: 18, width: 0.45, chill: 2, shards: 4, shardDmg: 8, shardRange: 5 },
    { cd: 0.42, dmg: 17, count: 2, fan: 0.14, pierce: 3, speed: 24, reach: 18, width: 0.45, chill: 2, shards: 6, shardDmg: 9, shardRange: 6 },
    { cd: 0.4, dmg: 18, count: 2, fan: 0.14, pierce: 3, speed: 26, reach: 18, width: 0.5, chill: 2, shards: 6, shardDmg: 10, shardRange: 6,
      shardChill: 1, chainShatter: 1 },
  ], { fxKind: 'frostLances', tags: ['projectile', 'line'] }),

  // arcLash 뇌격 사슬 — rapid × direction (chainLightning's cell), 0 mana. The chain along the aim line with more jumps,
  // forks and a re-strike on the first target.
  // dmg first hit · chains = jumps · jumpR · falloff per jump · fork chance per jump · bolts · restrike × dmg on the
  // first target `echo` s after the chain · II-3 echoChain: the re-strike jumps on to this many more enemies.
  spell('arcLash', '뇌격 사슬', ['lightning'], 1, 'aim', 15, ['shock'], [
    { cd: 0.5, dmg: 10, chains: 5, jumpR: 6, falloff: 0.9, fork: 0.3, bolts: 1, restrike: 0.6, echo: 0.35 },
    { cd: 0.5, dmg: 10.5, chains: 6, jumpR: 6.5, falloff: 0.9, fork: 0.5, bolts: 2, restrike: 0.6, echo: 0.35 },
    { cd: 0.45, dmg: 11, chains: 7, jumpR: 6.5, falloff: 0.9, fork: 0.5, bolts: 2, restrike: 0.7, echo: 0.35, echoChain: 3 },
  ], { fxKind: 'chainLightning', tags: ['chain'] }),
];

/** Sim-derived balance factor per tier level (`pw`, multiplied into every hit/DoT this spell deals). The M2 evolutions
 *  are not fitted yet (placeholders, pw 1); balance comes after the identities are settled. */
export const EVOLVED_PW: Readonly<Record<string, readonly number[]>> = {};
for (const d of EVOLVED_SPELLS) d.levels.forEach((l, i) => { l.pw = EVOLVED_PW[d.id]?.[i] ?? 1; });

export const EVOLUTION_RECIPES: EvolutionDef[] = [
  { from: 'fireball', to: 'hellfire' },
  { from: 'chainLightning', to: 'arcLash' },
  { from: 'frostLances', to: 'glacierLances' },
];

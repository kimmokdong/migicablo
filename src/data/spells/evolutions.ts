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
  // hellfire 지옥불 — RAPID × direction (fireball's cell since combat v3, 2026-12-12), mana 5 per cast, cd 0.6→0.58.
  // Heavier, slower bolts than fireball fly to the aim point, explode (heavy, r 2) and leave SMALL burning patches
  // (hellfirePit r 1.5, 2–2.5 s, at most 4: Burn ticks, Heat → Combust, fire world reactions).
  // dmg = blast · radius = blast r · speed m/s · burn dps · pitR / pitLife / pitDps (per 0.5 s tick = pitDps × 0.5) ·
  // heat per tick, combustAt, combust + combustHp × max HP (elite 1 %, boss 0.25 %) · maxPits ·
  // II-2 trailEvery m → path burst r trailR, trailDmg · II-3 erupt: the ground erupts on expiry (eruptDmg, r = pit r).
  spell('hellfire', '지옥불', ['fire'], 1, 'aim', 16, ['burn'], [
    { cd: 0.6, dmg: 34, radius: 2.2, speed: 18, burn: 5, pitR: 1.5, pitLife: 2, pitDps: 8, heat: 1, combustAt: 5,
      combust: 24, combustHp: 0.03, maxPits: 4 },
    { cd: 0.6, dmg: 37, radius: 2.3, speed: 18, burn: 5, pitR: 1.5, pitLife: 2.5, pitDps: 8, heat: 1, combustAt: 5,
      combust: 24, combustHp: 0.03, maxPits: 4, trailEvery: 5, trailR: 1, trailDmg: 8 },
    { cd: 0.58, dmg: 40, radius: 2.4, speed: 19, burn: 6, pitR: 1.6, pitLife: 2.5, pitDps: 10, heat: 1, combustAt: 5,
      combust: 24, combustHp: 0.03, maxPits: 4, trailEvery: 5, trailR: 1, trailDmg: 9, erupt: 1, eruptDmg: 24 },
  ], { fxKind: 'hellfire', tags: ['projectile', 'aoe', 'zone'] }),

  // glacierLances 빙하 창 — rapid × direction (frostLances' cell), 3 mana per cast (combat v3); lances stay one line. Thick heavy lances; enemies frozen after a hit
  // become ice statues that shatter (death or freeze end) into shards hitting neighbours.
  // dmg per lance · count, fan rad · pierce · speed · reach · width = capsule r · chill stacks per hit ·
  // shards per shatter, shardDmg, shardRange m · II-3 shardChill stacks per shard hit, chainShatter: a shard that
  // leaves an enemy frozen makes one more statue (one generation).
  spell('glacierLances', '빙하 창', ['ice'], 1, 'aim', 18, ['chill', 'freeze'], [
    { cd: 0.42, dmg: 16, count: 1, fan: 0.05, pierce: 3, speed: 24, reach: 18, width: 0.45, chill: 2, shards: 4, shardDmg: 8, shardRange: 5 },
    { cd: 0.42, dmg: 17, count: 2, fan: 0.06, pierce: 3, speed: 24, reach: 18, width: 0.45, chill: 2, shards: 6, shardDmg: 9, shardRange: 6 },
    { cd: 0.4, dmg: 18, count: 2, fan: 0.06, pierce: 4, speed: 26, reach: 18, width: 0.5, chill: 2, shards: 6, shardDmg: 10, shardRange: 6,
      shardChill: 1, chainShatter: 1 },
  ], { fxKind: 'frostLances', tags: ['projectile', 'line'] }),

  // arcLash 뇌격 사슬 — TAP × direction (chainLightning's cell since combat v3, 2026-12-12), 12→13 mana, cd 1.2→1.1. The chain along the aim line with more jumps,
  // forks and a re-strike on the first target.
  // dmg first hit · chains = jumps · jumpR · falloff per jump · fork chance per jump · bolts · restrike × dmg on the
  // first target `echo` s after the chain · II-3 echoChain: the re-strike jumps on to this many more enemies.
  spell('arcLash', '뇌격 사슬', ['lightning'], 1, 'aim', 15, ['shock'], [
    { cd: 1.2, dmg: 30, chains: 6, jumpR: 6, falloff: 0.9, fork: 0.3, bolts: 1, restrike: 0.6, echo: 0.35 },
    { cd: 1.15, dmg: 31, chains: 7, jumpR: 6.5, falloff: 0.9, fork: 0.5, bolts: 2, restrike: 0.6, echo: 0.35 },
    { cd: 1.1, dmg: 32, chains: 8, jumpR: 6.5, falloff: 0.9, fork: 0.5, bolts: 2, restrike: 0.7, echo: 0.35, echoChain: 3 },
  ], { fxKind: 'chainLightning', tags: ['chain'] }),

  // ---- milestone M3 (2026-12-11): the seven other first-tier evolutions (SPELL_DATABASE §0.6 "v2"). Each row keeps the
  // base behaviour's keys (the base machinery runs them) plus the new keys documented in its behaviour file.

  // greatTsunami 대해일 — tap × direction, cooldown-limited (tidalWave's cell), low mana. Wider/farther wall + BACKWASH
  // (backwash m back toward the caster, backDmg × dmg, backCarry m drag) · II-2 backPuddles · II-3 second + tall.
  spell('greatTsunami', '대해일', ['water'], 1, 'aim', 24, ['wet'], [
    { cd: 7, dmg: 40, width: 4.5, reach: 24, speed: 13, thick: 1.6, carry: 8, wet: 5, puddleEvery: 4, puddleR: 2, puddleLife: 8,
      backwash: 10, backDmg: 0.5, backCarry: 5 },
    { cd: 7, dmg: 44, width: 4.5, reach: 24, speed: 13, thick: 1.6, carry: 10, wet: 5, puddleEvery: 4, puddleR: 2, puddleLife: 8,
      backwash: 10, backDmg: 0.5, backCarry: 5, backPuddles: 1 },
    { cd: 6.5, dmg: 48, width: 4.5, reach: 24, speed: 13, thick: 1.8, carry: 10, wet: 5, puddleEvery: 4, puddleR: 2, puddleLife: 8,
      backwash: 10, backDmg: 0.5, backCarry: 5, backPuddles: 1, second: 0.6, tall: 1 },
  ], { groundOnly: true, fxKind: 'tidalWave', tags: ['wave', 'aoe'] }),

  // plagueSpores 역병 포자 — sustained × none movement trail (miasma's cell), mid mana. Clouds SPORE enemies (sporeDur s);
  // a spored enemy that dies bursts into a cloud (burstR, burstLife, ≤ burstCap alive) · II-2 sporeChain (burst clouds
  // spore too), drift · II-3 burstStacks puff.
  spell('plagueSpores', '역병 포자', ['poison'], 1, 'self', 12, ['poison'], [
    { cd: 11, dmg: 9, dur: 6, drop: 1.2, radius: 2, life: 4.5, tick: 0.5, stacks: 1, drift: 0, stackCap: 15,
      spores: 1, sporeDur: 4, burstR: 2, burstLife: 3, burstCap: 4 },
    { cd: 11, dmg: 9.5, dur: 6, drop: 1.2, radius: 2, life: 4.5, tick: 0.5, stacks: 1, drift: 0.7, stackCap: 15,
      spores: 1, sporeDur: 4, burstR: 2, burstLife: 3, burstCap: 6, sporeChain: 1 },
    { cd: 10, dmg: 10, dur: 6, drop: 1.2, radius: 2, life: 4.5, tick: 0.5, stacks: 1, drift: 0.7, stackCap: 15,
      spores: 1, sporeDur: 4, burstR: 2.5, burstLife: 3, burstCap: 6, sporeChain: 1, burstStacks: 3 },
  ], { fxKind: 'miasma', tags: ['zone', 'dot'] }),

  // eyeOfStorm 폭풍의 눈 — sustained × none (galeBlades' cell), high mana. The storm GROWS (grow) and THROWS throwN blades
  // outward every throwEvery s (throwDmg, throwRange, throwPierce) · II-2 lift · II-3 faster throws, pierce, cyclone.
  spell('eyeOfStorm', '폭풍의 눈', ['wind'], 1, 'self', 9, ['airborne'], [
    { cd: 12, dmg: 13, dur: 7, radius: 3.6, count: 5, rehit: 0.5, knock: 1.4, grow: 0.4,
      throwEvery: 1.5, throwN: 6, throwDmg: 12, throwRange: 9, throwPierce: 2 },
    { cd: 12, dmg: 14, dur: 7, radius: 3.6, count: 5, rehit: 0.5, knock: 1.4, grow: 0.4, lift: 0.8,
      throwEvery: 1.5, throwN: 8, throwDmg: 13, throwRange: 9, throwPierce: 2 },
    { cd: 12, dmg: 15, dur: 7.5, radius: 3.6, count: 5, rehit: 0.5, knock: 1.4, grow: 0.4, lift: 0.8,
      throwEvery: 1, throwN: 8, throwDmg: 14, throwRange: 10, throwPierce: 4, cyclone: 3, cycloneDmg: 16 },
  ], { fxKind: 'galeBlades', tags: ['zone', 'knockback'] }),

  // tectonicShift 지각 변동 — tap × point (stoneSpires' cell), high mana. Centre spire + FAULT LINE through the aim point
  // (lineLen m each way, spacing, lineR, lineDmg); rubble at the line ends · II-2 ring · II-3 cross line + aftershock.
  spell('tectonicShift', '지각 변동', ['earth'], 1, 'aim', 13, ['stagger'], [
    { cd: 1, dmg: 120, radius: 3, delay: 0.45, lineLen: 6, spacing: 1.3, lineR: 1.1, lineDmg: 55, rubble: 1 },
    { cd: 1, dmg: 130, radius: 3, delay: 0.45, lineLen: 6, spacing: 1.3, lineR: 1.1, lineDmg: 60, rubble: 1, ring: 8, ringR: 1.1, ringDmg: 60 },
    { cd: 0.95, dmg: 140, radius: 3, delay: 0.42, lineLen: 7, spacing: 1.3, lineR: 1.1, lineDmg: 65, rubble: 1, ring: 8, ringR: 1.1, ringDmg: 65,
      cross: 1, aftershock: 0.5 },
  ], { groundOnly: true, fxKind: 'stoneSpires', tags: ['line', 'heavy'] }),

  // sanctumPrisms 성광의 프리즘 — channel × direction (prismRay's cell), mana per second. The beam splits at a PRISM
  // (prismAt m ahead) into `beams` thinner beams over ±prism rad · II-2 refraction per beam · II-3 5 beams, reach.
  // `cd` is the damage tick bookkeeping only (channels have no cooldown).
  spell('sanctumPrisms', '성광의 프리즘', ['light'], 1, 'aim', 14, ['purge'], [
    { cd: 0.2, dmg: 5, tick: 0.1, reach: 14, width: 0.6, turn: 5.5, prism: 0.3, beams: 3, prismAt: 2.5 },
    { cd: 0.2, dmg: 5.5, tick: 0.1, reach: 14, width: 0.6, turn: 5.5, prism: 0.3, beams: 3, prismAt: 2.5, refract: 1 },
    { cd: 0.2, dmg: 6, tick: 0.1, reach: 16, width: 0.6, turn: 6, prism: 0.35, beams: 5, prismAt: 2.5, refract: 1 },
  ], { fxKind: 'prismRay', tags: ['beam', 'pierce'] }),

  // voidVeil 공허의 장막 — channel × point (umbralField's cell), mana per second. The held field BLINDS (blind s) and raises
  // SHADES from deaths inside (≤ shades alive, shadeLife s, shadeDmg per 0.5 s) · II-2 slow, more shades · II-3 bigger
  // field, shades burst (shadeBurst) as they fade.
  spell('voidVeil', '공허의 장막', ['dark'], 1, 'aim', 12, ['curse'], [
    { cd: 0.2, dmg: 10, tick: 0.25, radius: 3.6, speed: 10, curse: 0.2, linger: 1.5, drain: 0.3, blind: 1,
      shades: 2, shadeLife: 4, shadeDmg: 12 },
    { cd: 0.2, dmg: 11, tick: 0.25, radius: 3.6, speed: 10, curse: 0.2, linger: 1.5, drain: 0.3, blind: 1, slow: 0.25,
      shades: 4, shadeLife: 4, shadeDmg: 13 },
    { cd: 0.2, dmg: 12, tick: 0.25, radius: 4.2, speed: 10, curse: 0.2, linger: 1.5, drain: 0.3, blind: 1, slow: 0.25,
      shades: 4, shadeLife: 4, shadeDmg: 14, shadeBurst: 30 },
  ], { fxKind: 'umbralField', tags: ['zone', 'debuff', 'lifesteal'] }),

  // singularity 특이점 — sustained × point (gravityWell's cell), mid mana. Longer/stronger pull, bigger implosion, ORBITING
  // debris (orbit pieces at orbitR, orbitDmg) · II-2 more debris + crush · II-3 fling debris outward + repulse.
  spell('singularity', '특이점', ['gravity'], 1, 'aim', 12, ['pull'], [
    { cd: 9, dmg: 45, count: 1, radius: 6, pull: 4, life: 4, tickDmg: 4, implR: 3.5, perEnemy: 4, orbit: 4, orbitR: 3.5, orbitDmg: 9 },
    { cd: 9, dmg: 50, count: 1, radius: 6, pull: 4, life: 4, tickDmg: 4.5, implR: 3.5, perEnemy: 4, orbit: 6, orbitR: 3.5, orbitDmg: 10,
      crush: 3 },
    { cd: 8.5, dmg: 55, count: 1, radius: 6.5, pull: 4.5, life: 4, tickDmg: 5, implR: 4, perEnemy: 4, orbit: 6, orbitR: 3.5, orbitDmg: 11,
      crush: 3, fling: 1, debrisDmg: 18, repulse: 6 },
  ], { fxKind: 'gravityWell', tags: ['zone', 'pull'] }),
];

/** Sim-derived balance factor per tier level (`pw`, multiplied into every hit/DoT this spell deals). The M2 evolutions
 *  are not fitted yet (placeholders, pw 1); balance comes after the identities are settled. */
export const EVOLVED_PW: Readonly<Record<string, readonly number[]>> = {};
for (const d of EVOLVED_SPELLS) d.levels.forEach((l, i) => { l.pw = EVOLVED_PW[d.id]?.[i] ?? 1; });

export const EVOLUTION_RECIPES: EvolutionDef[] = [
  { from: 'fireball', to: 'hellfire' },
  { from: 'chainLightning', to: 'arcLash' },
  { from: 'frostLances', to: 'glacierLances' },
  // M3
  { from: 'tidalWave', to: 'greatTsunami' },
  { from: 'miasma', to: 'plagueSpores' },
  { from: 'galeBlades', to: 'eyeOfStorm' },
  { from: 'stoneSpires', to: 'tectonicShift' },
  { from: 'prismRay', to: 'sanctumPrisms' },
  { from: 'umbralField', to: 'voidVeil' },
  { from: 'gravityWell', to: 'singularity' },
];

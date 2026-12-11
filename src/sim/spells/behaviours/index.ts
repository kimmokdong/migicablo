// [W3] Behaviour registry: SpellDef.kind → behaviour module. Importing this file registers every spell fx updater.
import type { SpellBehaviour } from '../common';
import { fireball } from './fireball';
import { tidalWave } from './tidalWave';
import { frostLances } from './frostLances';
import { chainLightning } from './chainLightning';
import { miasma } from './miasma';
import { galeBlades } from './galeBlades';
import { stoneSpires } from './stoneSpires';
import { prismRay } from './prismRay';
import { umbralField } from './umbralField';
import { gravityWell } from './gravityWell';
import { hellfire } from './hellfire';
import { glacierLances } from './glacierLances';
import { arcLash } from './arcLash';
import { greatTsunami } from './greatTsunami';
import { plagueSpores } from './plagueSpores';
import { eyeOfStorm } from './eyeOfStorm';
import { tectonicShift } from './tectonicShift';
import { sanctumPrisms } from './sanctumPrisms';
import { voidVeil } from './voidVeil';
import { singularity } from './singularity';
import { infernoTornado } from './infernoTornado';
import { stormDeluge } from './stormDeluge';
import { emSingularity } from './emSingularity';
import { thermalShock } from './thermalShock';
import { whiteout } from './whiteout';
import { plagueFlood } from './plagueFlood';
import { magmaEruption } from './magmaEruption';
import { crystalGlacier } from './crystalGlacier';
import { artificialSun } from './artificialSun';
import { eventHorizon } from './eventHorizon';
import { venomHurricane } from './venomHurricane';
import { eclipse } from './eclipse';
import { plasmaOrb } from './plasmaOrb';
import { steamGeyser } from './steamGeyser';
import { meteorFall } from './meteorFall';
import { solarFocus } from './solarFocus';
import { blackFlame } from './blackFlame';
import { blazingBile } from './blazingBile';
import { abyssGate } from './abyssGate';
import { crystalConductor } from './crystalConductor';
import { stasisHex } from './stasisHex';
import { auroraVeil } from './auroraVeil';
import { thunderDiscs } from './thunderDiscs';
import { flashRail } from './flashRail';
import { thunderRavens } from './thunderRavens';
import { fungalColony } from './fungalColony';
import { sinkhole } from './sinkhole';
import { frozenTide } from './frozenTide';
import { waterspout } from './waterspout';
import { mudGolem } from './mudGolem';
import { rainbowLens } from './rainbowLens';
import { tidalLock } from './tidalLock';
import { rimeSkimmer } from './rimeSkimmer';
import { cometOrbit } from './cometOrbit';
import { toxicCurrent } from './toxicCurrent';
import { telluricSurge } from './telluricSurge';
import { toxicRadiance } from './toxicRadiance';
import { plagueThralls } from './plagueThralls';
import { toxicCondensate } from './toxicCondensate';
import { duneWake } from './duneWake';
import { mirage } from './mirage';
import { wailingGale } from './wailingGale';
import { vacuumCorridor } from './vacuumCorridor';
import { sanctuaryMonolith } from './sanctuaryMonolith';
import { graveGrasp } from './graveGrasp';

const LIST: SpellBehaviour[] = [
  fireball, tidalWave, frostLances, chainLightning, miasma, galeBlades, stoneSpires, prismRay, umbralField, gravityWell,
  hellfire, glacierLances, arcLash,
  greatTsunami, plagueSpores, eyeOfStorm, tectonicShift, sanctumPrisms, voidVeil, singularity,
  infernoTornado, stormDeluge, emSingularity, thermalShock,
  whiteout, plagueFlood, magmaEruption, crystalGlacier, artificialSun, eventHorizon, venomHurricane, eclipse,
  // M5b (2026-12-11): Tier A
  plasmaOrb, steamGeyser, meteorFall, solarFocus, blackFlame, blazingBile, abyssGate, crystalConductor,
  stasisHex, auroraVeil, thunderDiscs, flashRail, thunderRavens, fungalColony, sinkhole,
  // M5c (2026-12-11): Tier B
  frozenTide, waterspout, mudGolem, rainbowLens, tidalLock, rimeSkimmer, cometOrbit, toxicCurrent, telluricSurge,
  toxicRadiance, plagueThralls, toxicCondensate, duneWake, mirage, wailingGale, vacuumCorridor, sanctuaryMonolith, graveGrasp,
];

// Parked (not registered, not obtainable): ../parked/meteorPits.ts (old hellfire; its fx updaters are reused by
// thermalShock and meteorFall), ../parked/frostNova.ts (old
// absoluteZero), ../parked/stormCloud.ts (old thunderstorm) — reuse candidates for later fusions (M2, 2026-12-11).
export const BEHAVIOURS: Record<string, SpellBehaviour> = Object.fromEntries(LIST.map(b => [b.kind, b]));

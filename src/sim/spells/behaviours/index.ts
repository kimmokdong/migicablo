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

const LIST: SpellBehaviour[] = [
  fireball, tidalWave, frostLances, chainLightning, miasma, galeBlades, stoneSpires, prismRay, umbralField, gravityWell,
  hellfire, glacierLances, arcLash,
  greatTsunami, plagueSpores, eyeOfStorm, tectonicShift, sanctumPrisms, voidVeil, singularity,
  infernoTornado, stormDeluge, emSingularity, thermalShock,
  whiteout, plagueFlood, magmaEruption, crystalGlacier, artificialSun, eventHorizon, venomHurricane, eclipse,
];

// Parked (not registered, not obtainable): ../parked/meteorPits.ts (old hellfire), ../parked/frostNova.ts (old
// absoluteZero), ../parked/stormCloud.ts (old thunderstorm) — reuse candidates for later fusions (M2, 2026-12-11).
export const BEHAVIOURS: Record<string, SpellBehaviour> = Object.fromEntries(LIST.map(b => [b.kind, b]));

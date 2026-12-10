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
import { thunderstorm } from './thunderstorm';
import { absoluteZero } from './absoluteZero';
import { infernoTornado } from './infernoTornado';
import { stormDeluge } from './stormDeluge';
import { emSingularity } from './emSingularity';
import { thermalShock } from './thermalShock';

const LIST: SpellBehaviour[] = [
  fireball, tidalWave, frostLances, chainLightning, miasma, galeBlades, stoneSpires, prismRay, umbralField, gravityWell,
  hellfire, thunderstorm, absoluteZero,
  infernoTornado, stormDeluge, emSingularity, thermalShock,
];

export const BEHAVIOURS: Record<string, SpellBehaviour> = Object.fromEntries(LIST.map(b => [b.kind, b]));

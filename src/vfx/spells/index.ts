// Registers every spell visual with a VfxSystem. New spell visuals: add a register*() call here (see docs/VFX_GUIDE.md).
import type { VfxSystem } from '../system';
import { registerFireball } from './fireball';
import { registerChainLightning } from './chainLightning';
import { registerInfernoTornado } from './infernoTornado';
import { registerFrostLances } from './frostLances';
import { registerGravityWell } from './gravityWell';
import { registerGeneric } from './generic';
import { registerStoneSpires } from './stoneSpires';
import { registerFallbacks } from './fallback';
import { registerTidalWave } from './tidalWave';
import { registerPrismRay } from './prismRay';
import { registerUmbralField } from './umbralField';
import { registerGaleBlades } from './galeBlades';
import { registerMiasma } from './miasma';
import { registerPuddle } from './puddle';
import { registerHellfire } from './hellfire';
import { registerGlacier } from './glacier';
import { registerStormDeluge } from './stormDeluge';
import { registerEmSingularity } from './emSingularity';
import { registerThermalShock } from './thermalShock';
import { registerFusionsA1 } from './fusionsA1';
import { registerFusionsA2 } from './fusionsA2';
import { registerFusionsB1 } from './fusionsB1';
import { registerFusionsB2 } from './fusionsB2';
import { registerFusionsC1 } from './fusionsC1';
import { registerFusionsC2 } from './fusionsC2';
import { registerFusionsC3 } from './fusionsC3';
import { registerSeal } from './seal';
import { registerReactions } from './reactions';
import { registerAscend } from './ascend';
import { registerDeaths } from './deaths';

export function registerAllVfx(sys: VfxSystem): void {
  registerFallbacks(sys);   // first: bespoke modules below override the '*' handlers they care about
  registerGeneric(sys);
  registerFireball(sys);
  registerChainLightning(sys);
  registerInfernoTornado(sys);
  registerFrostLances(sys);
  registerGravityWell(sys);
  registerStoneSpires(sys);
  registerTidalWave(sys);
  registerPrismRay(sys);
  registerUmbralField(sys);
  registerGaleBlades(sys);
  registerMiasma(sys);
  registerPuddle(sys);
  registerHellfire(sys);
  registerGlacier(sys);
  registerStormDeluge(sys);
  registerEmSingularity(sys);
  registerThermalShock(sys);
  registerFusionsA1(sys);   // after registerGlacier: overrides the shared glacierShatter handler
  registerFusionsA2(sys);
  registerFusionsB1(sys);
  registerFusionsB2(sys);
  registerFusionsC1(sys);
  registerFusionsC2(sys);
  registerFusionsC3(sys);
  registerSeal(sys);
  registerReactions(sys);   // last: owns every reaction kind + the reaction `chain` links (overrides puddle's conductiveSurge)
  registerDeaths(sys);
  registerAscend(sys);
}

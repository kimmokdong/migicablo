// Registers every spell visual with a VfxSystem. New spell visuals: add a register*() call here (see docs/VFX_GUIDE.md).
import type { VfxSystem } from '../system';
import { registerFireball } from './fireball';
import { registerChainLightning } from './chainLightning';
import { registerInfernoTornado } from './infernoTornado';
import { registerFrostLances } from './frostLances';
import { registerGravityWell } from './gravityWell';
import { registerGeneric } from './generic';
import { registerStoneSpires } from './stoneSpires';

export function registerAllVfx(sys: VfxSystem): void {
  registerGeneric(sys);
  registerFireball(sys);
  registerChainLightning(sys);
  registerInfernoTornado(sys);
  registerFrostLances(sys);
  registerGravityWell(sys);
  registerStoneSpires(sys);
}

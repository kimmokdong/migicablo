// [W3] Damage pipeline: final = base × mods × elementMatch × statusMods × envMods; split-element for fusions;
// floating vs groundOnly; crits; armor; shields (purge); boss DR; reactions trigger; hit events; stats; lifesteal.
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import type { StatusId } from '../data/defs';

export interface HitSpec {
  amount: number;                      // base damage before mods
  elements: readonly ElementId[];      // split evenly (fusion); first element is the "killing" element
  spellId: string;                     // '' for world/reaction damage without a spell owner
  slot: number;                        // spell slot index or -1
  groundOnly?: boolean;
  dot?: boolean;                       // damage-over-time tick (no crit, HitFlag.Dot)
  noCrit?: boolean;
  depth?: number;                      // reaction depth of the source (0 direct, 1 reaction, 2 reaction-of-reaction)
  status?: StatusId; statusPower?: number; statusDur?: number;  // optional status to apply on hit
  knock?: number; knockX?: number; knockZ?: number;              // knockback impulse (m/s) along (knockX,knockZ) or away from hit origin
  originX?: number; originZ?: number;
  purge?: boolean;                     // strips shields
}
/** Deal damage to enemy i. Returns damage actually dealt (after mods). Handles kill via deaths.killEnemy. */
export function hitEnemy(ctx: SimCtx, i: number, spec: HitSpec): number { return 0; }

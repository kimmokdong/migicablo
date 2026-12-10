// [W2] POIs: start, chests, altars, crucible, cursed altar, spring, tablet, resonance crystal, seals (channel), core.
import type { SimCtx } from './ctx';
import type { InputState } from './api';
export interface PoiRt { count: number }
export function createPois(ctx: SimCtx): PoiRt { return { count: 0 }; }
export function updatePois(ctx: SimCtx, input: InputState): void {}

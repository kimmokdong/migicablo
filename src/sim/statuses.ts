// [W3] Status application & ticking (burn, wet, chill→freeze, shock, poison stacks/contagion, curse, stagger, airborne, pull).
import type { SimCtx } from './ctx';
import type { StatusId } from '../data/defs';
export function applyStatus(ctx: SimCtx, i: number, status: StatusId, power: number, duration: number, depth: number): void {}
export function updateStatuses(ctx: SimCtx): void {}

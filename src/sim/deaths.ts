// [W2] Kill bookkeeping: state → Dying, kill event, XP/heal/catalyst drops (elite catalyst pity), ult charge, stats,
// mutation death effects (splitting, volatile), splitter children, then ctx.hooks.onKill.
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
export function killEnemy(ctx: SimCtx, i: number, element: ElementId | null, opts?: { noDrop?: boolean; fell?: boolean }): void {}

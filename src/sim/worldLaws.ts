import { WORLD_LAWS, type WorldLawId } from '../data/worldLaws';
import type { SimCtx } from './ctx';

export function hasLaw(ctx: SimCtx, id: WorldLawId): boolean {
  return ctx.offers?.laws?.includes(id) ?? false;
}

// 한 프레임에 적 수십 마리가 쓰러져도 법칙별로 한 번만 장판과 군중 제어 효과를 만든다.
export function triggerLaw(ctx: SimCtx, id: WorldLawId): boolean {
  if (!hasLaw(ctx, id) || ctx.time < (ctx.offers.lawReady[id] ?? 0)) return false;
  ctx.offers.lawReady[id] = ctx.time + WORLD_LAWS[id].interval;
  return true;
}

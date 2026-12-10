// [W2] Calamity v1: shatteredGuardian (부서진 세계의 수호자), 3 phases, telegraphed patterns, runEnd.
import type { SimCtx } from './ctx';
export interface BossRt { active: boolean }
export function createBoss(ctx: SimCtx): BossRt { return { active: false }; }
export function startBoss(ctx: SimCtx): void {}
export function updateBoss(ctx: SimCtx): void {}

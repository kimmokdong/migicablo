// [W3] Spell framework: slots, cooldowns, targeting, behaviour dispatch, level/evolve/fuse/master rules.
import type { SimCtx, SpellSlotRt } from '../ctx';
export const MAX_SPELL_SLOTS = 5;
export interface SpellRt { slots: SpellSlotRt[] }
export function createSpells(ctx: SimCtx): SpellRt { return { slots: [] }; }
export function updateSpells(ctx: SimCtx): void {}
export function grantSpell(ctx: SimCtx, id: string, level?: number): boolean { return false; }
export function removeSpell(ctx: SimCtx, id: string): void {}
export function levelUpSpell(ctx: SimCtx, id: string): boolean { return false; }
export function evolveSpell(ctx: SimCtx, fromId: string, toId: string): boolean { return false; }
/** Fuse two mastered base spells into `resultId` at Lv1. The result takes the slot of `aId`; `bId`'s slot is freed. */
export function fuseSpells(ctx: SimCtx, aId: string, bId: string, resultId: string): boolean { return false; }
export function eligibleEvolutions(ctx: SimCtx): Array<{ from: string; to: string }> { return []; }
export function eligibleFusions(ctx: SimCtx): Array<{ a: string; b: string; result: string }> { return []; }
/** 원소 폭주 opening shock nova. */
export function ultimateNova(ctx: SimCtx): void {}

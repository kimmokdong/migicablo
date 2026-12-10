// Contract between GameUI (src/ui/index.ts) and the full-screen menus in src/ui/screens/*.
import type { SimApi, RunStats, PlayerState } from '../../sim/api';
import type { WorldData } from '../../world/types';
import type { ElementId } from '../../data/elements';
import type { UiHooks, ScreenId, Settings } from '../types';

export interface RunContext { sim: SimApi; world: WorldData; elementPool: ElementId[]; characterId: string; difficulty: number; }
export interface EndInfo {
  victory: boolean; seed: string; stats: RunStats; player: PlayerState; world: WorldData; elementPool: ElementId[];
  shardsEarned: number; characterId: string; difficulty: number;
}

export interface ScreenCtx {
  hooks: UiHooks;
  nav: {
    /** Replace the top screen (or push when `push`). */
    show(id: ScreenId, params?: Record<string, unknown>, push?: boolean): void;
    /** Pop to the previous screen in the stack (e.g. settings → pause/title). */
    back(): void;
  };
  getRun(): RunContext | null;
  getEnd(): EndInfo | null;
  settings(): Settings;
  applySettings(patch: Partial<Settings>): void;
  sound(cue: string): void;
  /** Selection built on title → character → difficulty, consumed by hooks.onStartRun. */
  pending: { seed?: string; characterId: string; difficulty: 0 | 1 | 2 };
}

export interface Screen {
  el: HTMLElement;
  /** keydown while this screen is top-most; return true if consumed (Escape/Backspace = back is handled here). */
  onKey?(e: KeyboardEvent): boolean;
  update?(dt: number): void;
  dispose?(): void;
}
export type ScreenFactory = (ctx: ScreenCtx, params?: Record<string, unknown>) => Screen;

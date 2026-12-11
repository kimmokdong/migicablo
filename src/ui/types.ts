// Public UI types shared by GameUI, screens and the save store.
import type { Lang } from '../i18n/index';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';
export interface Settings {
  graphics: GraphicsPreset;
  resolutionScale: number;     // 0.5 .. 1
  masterVolume: number;        // 0..1
  musicVolume: number;
  sfxVolume: number;
  screenShake: number;         // 0..1 (shown as %)
  flashReduction: boolean;
  damageNumbers: boolean;
  uiScale: number;             // 0.8 .. 1.3
  language: Lang;
  keyHints: boolean;
  /** key bindings that differ from the defaults (action id → code); see src/core/bindings.ts */
  keys?: Partial<Record<string, string>>;
}
export const DEFAULT_SETTINGS: Settings = {
  graphics: 'high', resolutionScale: 1, masterVolume: 0.8, musicVolume: 0.6, sfxVolume: 0.8, screenShake: 0.7,
  flashReduction: false, damageNumbers: true, uiScale: 1, language: 'ko', keyHints: true, keys: {},
};

export interface RunRecord { seed: string; characterId: string; difficulty: number; victory: boolean; time: number; level: number; kills: number; date: number; }
export interface MetaSave {
  shards: number;
  unlockedCharacters: string[];
  unlockedDifficulties: number[];
  runs: number; wins: number; bestWinTime: number; totalKills: number;
  history: RunRecord[];        // newest first, capped
  lastSeed: string | null;
}
export interface CodexSave {
  spells: Record<string, 1 | 2>;     // 1 = seen (hint), 2 = discovered/cast
  mastered: string[];                // mastered base spell ids (drives fusion "? + ?" hints)
  enemies: Record<string, number>;   // enemy id → kills
  /** elemental reaction id → times triggered over all runs (> 0 = discovered in the reaction codex). Added 2026-12-12;
   *  older saves load it as {} through the default-merge in saveStore.load (no version bump). */
  reactions?: Record<string, number>;
}

export type ScreenId =
  | 'none' | 'title' | 'seed' | 'character' | 'difficulty' | 'briefing' | 'hud' | 'pause' | 'settings'
  | 'spellCodex' | 'monsterCodex' | 'records' | 'gameover' | 'victory' | 'results' | 'loading' | 'error';

export interface StartRunOptions { seed?: string; characterId: string; difficulty: 0 | 1 | 2; }

/** Callbacks the game scene implements. Every hook is optional except the offer resolution hooks. */
export interface UiHooks {
  onOfferChoice(key: string): void;
  onReroll(): void;
  onBanish(key: string): void;
  onSkip(): void;
  onStartRun?(opts: StartRunOptions): void;
  /** Called when the player confirms the briefing card ("세계로 내려가기"). */
  onBriefingDone?(): void;
  onSettingsChanged?(settings: Settings): void;
  onPause?(paused: boolean): void;
  onAbandon?(): void;
  /** Spend one catalyst (opens a crucible-style offer). Return false if nothing happened. */
  onSpendCatalyst?(): boolean | void;
  onRetrySameSeed?(seed: string): void;
  onNewWorld?(): void;
  onQuitToTitle?(): void;
  /** UI sound cue (hover / confirm / back / offer-open / legendary…). Audio layer may ignore. */
  onUiSound?(cue: string): void;
}

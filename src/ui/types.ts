// Public UI types shared by GameUI, screens and the save store.
import type { Lang } from '../i18n/index';

import type { Quality, GraphicsMode } from '../core/graphics';
export type GraphicsPreset = Quality;
export interface Settings {
  graphics: GraphicsMode;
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
  /** 기기별로 기억하는 첫 여정 안내. 기존 모험 기록이 있으면 자동으로 켜지 않는다. */
  journey?: { enabled: boolean; learned: string[] };
  /** key bindings that differ from the defaults (action id → code); see src/core/bindings.ts */
  keys?: Partial<Record<string, string>>;
}
export const DEFAULT_SETTINGS: Settings = {
  graphics: 'auto', resolutionScale: 1, masterVolume: 0.8, musicVolume: 0.6, sfxVolume: 0.8, screenShake: 0.7,
  flashReduction: false, damageNumbers: true, uiScale: 1, language: 'ko', keyHints: true, keys: {},
};

export interface RunRecord { seed: string; characterId: string; difficulty: number; victory: boolean; time: number; level: number; kills: number; date: number; }
export interface MetaSave {
  story?: import('../data/echoes').Story;
  wardrobe: import('../data/skins').Wardrobe;
  memoryGoal?: string;
  shards: number;
  research: import('../data/research').Research;
  workshop: import('../data/ornaments').Workshop;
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
  | 'none' | 'title' | 'prologue' | 'sanctuary' | 'chronicle' | 'facilities' | 'seed' | 'character' | 'difficulty' | 'briefing' | 'starter' | 'hud' | 'pause' | 'settings'
  | 'spellCodex' | 'monsterCodex' | 'records' | 'rankings' | 'research' | 'gameover' | 'victory' | 'results' | 'loading' | 'error';

export interface StartRunOptions { finale?: boolean; seed?: string; characterId: string; difficulty: 0 | 1 | 2; }

/** Callbacks the game scene implements. Every hook is optional except the offer resolution hooks. */
export interface UiHooks {
  onOfferChoice(key: string): void;
  onReroll(): void;
  onBanish(key: string): void;
  onSkip(): void;
  onStartRun?(opts: StartRunOptions): void;
  updateOutfit?():void;
  previewOrnament?(id?: import('../data/ornaments').Ornament): void;
  finishPrologue?(): void;
  prologueAudio?(scene?: import('../data/prologue').Shot['scene'], elapsed?: number, paused?: boolean): void;
  sanctuary?(): { nearest?: import('../data/sanctuary').Site; markers: Partial<Record<import('../data/sanctuary').Site, { x: number; y: number }>>; interact: boolean; moved?: boolean; edge?: boolean; hero?: { x: number; y: number } };
  /** 세계 관측 후 시작 마법을 확정한다. */
  onBriefingDone?(spellId: string): void;
  currentQuality?(): Quality;
  onSettingsChanged?(settings: Settings): void;
  onPause?(paused: boolean): void;
  onAbandon?(): void;
  onRetrySameSeed?(seed: string): void;
  onNewWorld?(): void;
  onQuitToTitle?(): void;
  /** UI sound cue (hover / confirm / back / offer-open / legendary…). Audio layer may ignore. */
  onUiSound?(cue: string): void;
}

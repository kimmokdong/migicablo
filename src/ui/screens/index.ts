// Registry of full-screen menus. GameUI instantiates SCREENS[id](ctx, params) and handles stacking/focus.
import './screens.css';
import type { ScreenId } from '../types';
import type { ScreenFactory } from './types';
import { titleScreen, seedScreen } from './title';
import { characterScreen, difficultyScreen, briefingScreen } from './runSetup';
import { pauseScreen, settingsScreen } from './pause';
import { spellCodexScreen, monsterCodexScreen, recordsScreen } from './codex';
import { gameoverScreen, victoryScreen, resultsScreen } from './end';
import { loadingScreen, errorScreen } from './system';

export { setLoadingProgress } from './system';
export type { ScreenCtx, Screen, ScreenFactory, RunContext, EndInfo } from './types';

export const SCREENS: Partial<Record<ScreenId, ScreenFactory>> = {
  title: titleScreen,
  seed: seedScreen,
  character: characterScreen,
  difficulty: difficultyScreen,
  briefing: briefingScreen,
  pause: pauseScreen,
  settings: settingsScreen,
  spellCodex: spellCodexScreen,
  monsterCodex: monsterCodexScreen,
  records: recordsScreen,
  gameover: gameoverScreen,
  victory: victoryScreen,
  results: resultsScreen,
  loading: loadingScreen,
  error: errorScreen,
};

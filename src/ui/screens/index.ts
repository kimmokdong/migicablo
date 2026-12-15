import { chronicleScreen } from './chronicle';
// Registry of full-screen menus. GameUI instantiates SCREENS[id](ctx, params) and handles stacking/focus.
import './screens.css';
import type { ScreenId } from '../types';
import type { ScreenFactory } from './types';
import { titleScreen, seedScreen } from './title';
import { prologueScreen } from './prologue';
import { sanctuaryScreen, facilitiesScreen } from './sanctuary';
import { characterScreen, difficultyScreen, briefingScreen } from './runSetup';
import { starterScreen } from './starter';
import { researchScreen } from './research';
import { pauseScreen, settingsScreen } from './pause';
import { spellCodexScreen, monsterCodexScreen, recordsScreen } from './codex';
import { rankingsScreen } from './rankings';
import { gameoverScreen, victoryScreen, resultsScreen } from './end';
import { loadingScreen, errorScreen } from './system';

export { setLoadingProgress } from './system';
export type { ScreenCtx, Screen, ScreenFactory, RunContext, EndInfo } from './types';

export const SCREENS: Partial<Record<ScreenId, ScreenFactory>> = {
  title: titleScreen,
  prologue: prologueScreen,
  sanctuary: sanctuaryScreen,
  chronicle: chronicleScreen,
  facilities: facilitiesScreen,
  seed: seedScreen,
  character: characterScreen,
  difficulty: difficultyScreen,
  briefing: briefingScreen,
  starter: starterScreen,
  research: researchScreen,
  pause: pauseScreen,
  settings: settingsScreen,
  spellCodex: spellCodexScreen,
  monsterCodex: monsterCodexScreen,
  records: recordsScreen,
  rankings: rankingsScreen,
  gameover: gameoverScreen,
  victory: victoryScreen,
  results: resultsScreen,
  loading: loadingScreen,
  error: errorScreen,
};

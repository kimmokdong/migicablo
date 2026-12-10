// TEMPORARY screens preview harness (screens worker). Delete once ?scene=ui exists.
import { installTheme } from '../../src/ui/theme';
import { SCREENS } from '../../src/ui/screens/index';
import type { ScreenCtx, Screen } from '../../src/ui/screens/types';
import { saveStore } from '../../src/ui/saveStore';
import { DEFAULT_SETTINGS } from '../../src/ui/types';

installTheme();
const root = document.getElementById('ui')!;
root.className = 'ui-root';

const world: any = {
  seed: 'ASH-4471', pattern: { centralPlaza: 0.55, splitIsles: 0.3, canyon: 0.05, openRuins: 0.1, crystalDense: 0 },
  environment: { timeOfDay: 'dusk', weather: 'rain', resonance: 'lightning', windDir: 0, windStrength: 0.4, shift: { atSeal: 2, weather: 'manaStorm' } },
  ecology: { dominant: ['crystal', 'wisp'], minor: ['guardian'], mutations: [], affinity: ['fire', 'ice'] },
  calamity: { type: 'shatteredGuardian', aspect: 'light', patterns: [], wards: [], summons: 'construct' },
};
const player: any = {
  spells: [
    { id: 'fireball', elements: ['fire'], level: 5, maxLevel: 5, tier: 0, mastered: true, damageDealt: 48211 },
    { id: 'infernoTornado', elements: ['fire', 'wind'], level: 2, maxLevel: 3, tier: 3, mastered: false, damageDealt: 91230 },
    { id: 'chainLightning', elements: ['lightning'], level: 3, maxLevel: 5, tier: 0, mastered: false, damageDealt: 22014 },
    { id: 'gravityWell', elements: ['gravity'], level: 1, maxLevel: 5, tier: 0, mastered: false, damageDealt: 3020 },
  ],
  passives: [{ id: 'arcaneHaste', level: 2 }, { id: 'expansion', level: 1 }, { id: 'lodestone', level: 3 }],
  relics: [{ id: 'emberHeart' }, { id: 'stormEye' }, { id: 'fourthCard' }, { id: 'twinCast' }],
  catalysts: 1,
};
const stats: any = {
  time: 1234, kills: 4210, level: 31, sealsActivated: 3, chestsOpened: 4, exploredPct: 0.62,
  killsByFamily: { crystal: 2410, wisp: 1300, guardian: 420, construct: 80 },
  damageBySpell: { infernoTornado: 91230, fireball: 48211, chainLightning: 22014, gravityWell: 3020, galeBlades: 15000 },
  statusCounts: { burn: 3200, shock: 1200, wet: 800, pull: 300 },
  reactionCounts: { electrocute: 210, steamBurst: 90, wildfire: 340 },
  timeline: [
    { time: 30, type: 'new', id: 'chainLightning' }, { time: 200, type: 'new', id: 'galeBlades' }, { time: 420, type: 'master', id: 'fireball' },
    { time: 520, type: 'seal', id: 'seal' }, { time: 610, type: 'fuse', id: 'infernoTornado' }, { time: 700, type: 'relic', id: 'emberHeart' },
    { time: 860, type: 'seal', id: 'seal' }, { time: 980, type: 'new', id: 'gravityWell' }, { time: 1100, type: 'seal', id: 'seal' },
  ],
};
saveStore.inject({
  meta: { shards: 1240, unlockedCharacters: ['emberPilgrim'], unlockedDifficulties: [0, 1], runs: 14, wins: 3, bestWinTime: 1302, totalKills: 48211, lastSeed: 'ASH-4471',
    history: [{ seed: 'ASH-4471', characterId: 'emberPilgrim', difficulty: 1, victory: true, time: 1302, level: 33, kills: 5100, date: 0 },
      { seed: 'KOR-1180', characterId: 'emberPilgrim', difficulty: 0, victory: false, time: 811, level: 19, kills: 2100, date: 0 }] },
  codex: { spells: { fireball: 2, chainLightning: 2, galeBlades: 2, gravityWell: 2, tidalWave: 1, hellfire: 2, infernoTornado: 2, stormDeluge: 2 },
    mastered: ['fireball', 'chainLightning', 'galeBlades'], enemies: { shardling: 2100, dartling: 400, wisp: 1300, sentinel: 40, geode: 120 } },
});
let settings = { ...DEFAULT_SETTINGS };
const stack: Array<{ id: string; s: Screen }> = [];
const ctx: ScreenCtx = {
  hooks: { onOfferChoice() {}, onReroll() {}, onBanish() {}, onSkip() {}, onStartRun: () => show('briefing'), onBriefingDone: () => {} },
  nav: { show: (id, p, push) => show(id, p, push), back: () => { if (stack.length > 1) { stack.pop()!.s.el.remove(); root.append(stack[stack.length - 1].s.el); } } },
  getRun: () => ({ sim: { player, time: 734 } as any, world, elementPool: ['fire', 'water', 'lightning', 'wind', 'earth', 'dark', 'gravity'], characterId: 'emberPilgrim', difficulty: 1 }),
  getEnd: () => ({ victory: true, seed: 'ASH-4471', stats, player, world, elementPool: [], shardsEarned: 182, characterId: 'emberPilgrim', difficulty: 1 }),
  settings: () => settings,
  applySettings: (p) => { settings = { ...settings, ...p }; },
  sound: () => {},
  pending: { characterId: 'emberPilgrim', difficulty: 0 },
};
function show(id: string, params?: Record<string, unknown>, push = false): void {
  if (!push) { while (stack.length) stack.pop()!.s.el.remove(); } else if (stack.length) stack[stack.length - 1].s.el.remove();
  const f = (SCREENS as any)[id];
  if (!f) return;
  const s = f(ctx, params);
  stack.push({ id, s });
  root.append(s.el);
  (s.el.querySelector('[data-autofocus]') as HTMLElement)?.focus();
}
document.addEventListener('keydown', (e) => { stack[stack.length - 1]?.s.onKey?.(e); });
(window as any).__dev = { show };
document.body.style.background = 'radial-gradient(ellipse at 60% 40%, #3a2a4a, #120c1a 60%, #06040a)';
const q = new URLSearchParams(location.search).get('s');
if (q) show(q);
(window as any).__ready = true;

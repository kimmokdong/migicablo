// UI sandbox (?scene=ui): the whole GameUI against a mock SimApi over a dark gradient (or `&bg=art` for the live
// 3D art scene). Scriptable for screenshots:
//   window.__dev.show('title'|'character'|'difficulty'|'seed'|'briefing'|'hud'|'boss'|'collapse'|'offer:levelUp'|'offer:fuse'|
//                     'offer:evolve'|'offer:legendary'|'offer:chest'|'offer:altar'|'offer:crucible'|'offer:seal'|
//                     'offer:cursedAltar'|'offer:four'|'pause'|'settings'|'codex'|'monsterCodex'|'records'|'results'|
//                     'gameover'|'victory'|'loading'|'error'|'icons')
//   window.__dev.quiet(true) stops ambient hits/events; window.__dev.ui / .sim expose the instances.
import type { Engine } from '../render/engine';
import type { SceneController } from '../main';
import { GameUI } from '../ui/index';
import { MockSim, makeMockWorld, sampleOffer, mockEndInfo, type MockOfferKind } from '../ui/mock';
import { saveStore } from '../ui/saveStore';
import { BASE_SPELLS, SPELL_IDS } from '../data/spells';
import { ENEMY_TYPES } from '../data/enemies';
import { REACTION_INFO } from '../ui/reactionInfo';
import { buildIconSheet } from '../ui/iconSheet';
import type { ScreenId } from '../ui/types';

export async function createUiSandbox(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  let art: SceneController | null = null;
  const app = document.getElementById('app')!;
  if (params.get('bg') === 'art') {
    const { createArtScene } = await import('./art');
    art = await createArtScene(engine, params);
  } else {
    (document.getElementById('gl') as HTMLCanvasElement).style.visibility = 'hidden';
    const bg = document.createElement('div');
    bg.style.cssText = 'position:absolute;inset:0;pointer-events:none;background:' +
      'radial-gradient(ellipse 60% 45% at 50% 58%, rgba(120,70,60,0.35) 0%, transparent 70%),' +
      'radial-gradient(ellipse 90% 70% at 50% 110%, #3a2440 0%, transparent 60%),' +
      'linear-gradient(180deg, #2a1f38 0%, #1a1324 45%, #0d0913 100%)';
    app.insertBefore(bg, app.firstChild);
  }

  const world = makeMockWorld();
  let sim = new MockSim(world);
  // A few codex entries so the codex screens are not empty.
  saveStore.inject({
    codex: {
      spells: { fireball: 2, chainLightning: 2, galeBlades: 2, gravityWell: 2, tidalWave: 1, hellfire: 2, infernoTornado: 2, stormDeluge: 1 },
      mastered: ['fireball', 'galeBlades', 'chainLightning'],
      enemies: { shardling: 912, dartling: 140, geode: 61, wisp: 301, ringOrb: 210, sentinel: 12 },
    },
    meta: {
      ...saveStore.meta, shards: 482, runs: 7, wins: 2, bestWinTime: 1286, totalKills: 9612, lastSeed: 'ASH-4471',
      history: [
        { seed: 'ASH-4471', characterId: 'emberPilgrim', difficulty: 1, victory: true, time: 1286, level: 31, kills: 2410, date: Date.now() - 864e5 },
        { seed: 'VEX-0192', characterId: 'emberPilgrim', difficulty: 0, victory: false, time: 1043, level: 24, kills: 1702, date: Date.now() - 2 * 864e5 },
      ],
    },
  });

  // ?scene=ui&show=monsterCodex&full=1 등 도감의 전체 발견 상태는 이 탭에서만 유지한다.
  if (params.get('full') === '1') {
    saveStore.readOnly = true;
    saveStore.inject({ codex: {
      ...saveStore.codex, mastered: BASE_SPELLS.map(({ id }) => id),
      spells: Object.fromEntries(SPELL_IDS.map(id => [id, 2 as const])),
      enemies: Object.fromEntries(ENEMY_TYPES.map(({ id }) => [id, saveStore.codex.enemies[id] ?? 1])),
      reactions: Object.fromEntries(REACTION_INFO.map(({ id }) => [id, 1])),
    } });
  }

  const ui: GameUI = new GameUI(document.getElementById('ui')!, {
    onOfferChoice: (k) => sim.chooseOffer(k),
    onReroll: () => sim.rerollOffer(),
    onBanish: (k) => sim.banishOffer(k),
    onSkip: () => sim.skipOffer(),
    onStartRun: () => { sim = new MockSim(world); ui.bindRun(sim, world); ui.setScreen('briefing'); },
    onBriefingDone: (id) => { if (sim?.chooseStarter(id)) ui.setScreen('hud'); },
    onPause: () => { /* mock pauses implicitly while a menu is open */ },
    onAbandon: () => { ui.unbindRun(); ui.setScreen('title'); },
    onRetrySameSeed: () => { sim = new MockSim(world); ui.bindRun(sim, world); ui.setScreen('briefing'); },
    onNewWorld: () => ui.setScreen('character'),
    onQuitToTitle: () => { ui.unbindRun(); ui.setScreen('title'); },
  });
  ui.autoEndScreens = true;
  ui.bindRun(sim, world);

  // Simple projection: high 3/4 camera centred on the player.
  ui.setWorldToScreen((x, y, z, out) => {
    const W = innerWidth, H = innerHeight, s = H / 34;
    out.x = W / 2 + (x - sim.player.x) * s;
    out.y = H * 0.55 + (z - sim.player.z) * s * 0.72 - y * s;
    out.visible = out.x > -50 && out.x < W + 50 && out.y > -50 && out.y < H + 50;
  });

  let iconSheet: HTMLElement | null = null;
  const ensureRun = () => { if (ui.screen === 'none' || !(ui as unknown as { run: unknown }).run) ui.bindRun(sim, world); };
  const show = (name: string): string => {
    iconSheet?.remove(); iconSheet = null;
    sim.pendingOffer = null;
    if (name.startsWith('offer:')) {
      ensureRun(); ui.setScreen('hud');
      ui.offer.hide();
      sim.pendingOffer = sampleOffer(name.slice(6) as MockOfferKind);
      return 'ok';
    }
    switch (name) {
      case 'hud': ensureRun(); ui.setScreen('hud'); return 'ok';
      case 'boss': ensureRun(); if (!sim.bossActive) sim.startBoss(); ui.setScreen('hud'); return 'ok';
      case 'collapse':
        ensureRun(); sim.time = 18 * 60 + 3; ui.setScreen('hud');
        ui.handleEvents([{ t: 'announce', key: 'announce.collapseWarning' }]);
        return 'ok';
      case 'codex': ui.setScreen('spellCodex'); return 'ok';
      case 'reactions': ui.setScreen('spellCodex', { tab: 'reactions' }); return 'ok';
      case 'results': case 'gameover': case 'victory':
        ensureRun(); ui.setEndInfo(mockEndInfo(sim, name !== 'gameover')); ui.setScreen(name); return 'ok';
      case 'briefing': case 'pause': ensureRun(); ui.setScreen(name); return 'ok';
      case 'loading': ui.showLoading(0.62, 'loading.step.assets'); return 'ok';
      case 'error': ui.showError(new Error('WebGL context lost (sandbox demo)')); return 'ok';
      case 'icons': ui.setScreen('none'); iconSheet = buildIconSheet(); document.getElementById('ui')!.append(iconSheet); return 'ok';
      default: ui.setScreen(name as ScreenId); return 'ok';
    }
  };
  const w = window as unknown as Record<string, unknown>;
  w.__dev = { show, ui, get sim() { return sim; }, quiet: (q = true) => { sim.ambient = !q; } };

  const first = params.get('show');
  if (params.get('quiet')) sim.ambient = false;
  show(first ?? 'title');
  w.__ready = true;

  return {
    update(dt: number) {
      art?.update(dt);
      const menuOpen = ui.screen !== 'hud';
      if (!menuOpen) sim.tick(dt);
      ui.handleEvents(sim.drainEvents());
      ui.update(dt);
    },
    dispose() { ui.dispose(); art?.dispose?.(); },
  };
}

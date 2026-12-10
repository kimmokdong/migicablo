// The game application: title → character → difficulty → briefing → run → results.   ?scene=game
// Dev shortcuts: &run=1 (skip menus) &seed= &world=gen|arena|art &auto=1 (auto-pick offers) &god=1 &nospawn=1 &fxdebug=1 &mute=1
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { Assets } from '../render/assets';
import { WorldView, WORLD_PACKS } from '../render/worldView';
import { EnemyRenderer, ENEMY_PACKS } from '../render/enemies';
import { PlayerView } from '../render/player';
import { PickupRenderer } from '../render/pickups';
import { FxDebug } from '../render/fxDebug';
import { CameraRig } from '../render/camera';
import { WeatherFx } from '../render/weather';
import { GU, QUALITY } from '../render/globals';
import { texturesPending } from '../render/materials';
import { VfxSystem } from '../vfx/system';
import { registerAllVfx } from '../vfx/spells';
import { vfxTexturesPending } from '../vfx/core/textures';
import { AudioDirector } from '../audio';
import { GameUI, type Settings, type StartRunOptions } from '../ui';
import { ELEMENTS, type ElementId } from '../data/elements';
import { ENEMY_TYPES } from '../data/enemies';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import { createSim } from '../sim/sim';
import { SIM_DT, type InputState, type SimApi, type SimEvent } from '../sim/api';
import { makeArenaWorld } from '../world/testWorld';
import { makeArtWorld } from '../world/artWorld';
import { heightAt, type WorldData } from '../world/types';
import { randomSeedString } from '../core/rng';
import type { SceneController } from '../main';

/** Dev profiler: exponential moving averages (ms) per frame section, read through window.__dev.prof. */
export const PROF: Record<string, number> = { sim: 0, sync: 0, vfx: 0, audio: 0, ui: 0, misc: 0 };
const mark = (key: string, t0: number): number => { const t = performance.now(); PROF[key] += (t - t0 - PROF[key]) * 0.05; return t; };

/** Presentation objects that live for the whole session and are re-used by every run. */
class Stage {
  readonly rig: CameraRig; readonly enemies: EnemyRenderer; readonly player: PlayerView; readonly pickups = new PickupRenderer();
  readonly vfx: VfxSystem; readonly weather: WeatherFx; readonly fxDebug: FxDebug | null = null;
  world: WorldData | null = null; view: WorldView | null = null;
  shakeScale = 1; flashScale = 1;

  constructor(readonly engine: Engine, readonly assets: Assets, readonly audio: AudioDirector | null, params: URLSearchParams) {
    this.rig = new CameraRig(engine.camera);
    this.enemies = new EnemyRenderer(assets, ENEMY_TYPES.map((e) => ({ model: e.id, radius: e.radius })));
    this.player = new PlayerView(assets);
    this.weather = new WeatherFx(engine);
    this.vfx = new VfxSystem(engine, { heightAt: (x, z) => (this.world ? heightAt(this.world, x, z) : 0), rig: this.rig });
    registerAllVfx(this.vfx);
    engine.scene.add(this.enemies.group, this.player.root, this.pickups.group);
    if (params.get('fxdebug')) { this.fxDebug = new FxDebug(); engine.scene.add(this.fxDebug.group); }
  }

  /** Swap the visible world (frees the previous one). */
  setWorld(world: WorldData): void {
    this.view?.dispose();
    this.world = world; this.view = new WorldView(this.engine, world, this.assets);
    const env = world.environment;
    this.engine.setTimeOfDay(env.timeOfDay); this.weather.syncBase(); this.weather.set(env.weather, env.windDir, env.windStrength, true);
    this.audio?.setEnvironment({ timeOfDay: env.timeOfDay, weather: env.weather, windStrength: env.windStrength });
    this.vfx.reset(0);
  }
  shake(a: number): void { this.rig.addShake(a * this.shakeScale); }
  flash(color: number, a: number): void { this.engine.flash(color, a * this.flashScale); }
}

/** One run: owns the sim; drives the shared stage from it. */
class Run {
  readonly sim: SimApi; readonly input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  paused = true; timeScale = 1; hitStop = 0; ended = false;
  /** dev autopilot (&bot=): overrides the input every sim step and observes the drained events */
  pilot: { input(sim: SimApi, out: InputState): void; observe(ev: readonly SimEvent[]): void } | null = null;
  private acc = 0; private castAnimT = 0; private edges = { dash: false, ultimate: false, interact: false };
  private fwd = new THREE.Vector3(); private right = new THREE.Vector3(); private padBits = 0;

  constructor(readonly stage: Stage, readonly world: WorldData, readonly opts: { seed: string; characterId: string; difficulty: 0 | 1 | 2 }, private keys: Set<string>, dev?: { invincible?: boolean; noSpawn?: boolean }) {
    this.sim = createSim({ seed: opts.seed, characterId: opts.characterId, difficulty: opts.difficulty, world, dev });
    stage.setWorld(world);
    stage.player.revive();
    const p = this.sim.player; stage.rig.snap(p.x, p.y, p.z); stage.rig.zoomBoost = 0;
  }

  key(code: string): void {
    if (code === 'Space') this.edges.dash = true;
    if (code === 'KeyQ' || code === 'KeyR') this.edges.ultimate = true;
    if (code === 'KeyE' || code === 'KeyF') this.edges.interact = true;
  }

  private readInput(): void {
    const k = this.keys; let mx = 0, mz = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1; if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1; if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g) continue;
      const ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0; if (Math.hypot(ax, ay) > 0.22) { mx += ax; mz -= ay; }
      const b = (i: number) => !!g.buttons[i]?.pressed; let bits = 0;
      if (b(0) || b(5)) bits |= 1; if (b(3) || b(7)) bits |= 2; if (b(2)) bits |= 4;
      const down = bits & ~this.padBits; this.padBits = bits;
      if (down & 1) this.edges.dash = true; if (down & 2) this.edges.ultimate = true; if (down & 4) this.edges.interact = true;
      break;
    }
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    this.stage.rig.basis(this.fwd, this.right);
    this.input.moveX = this.right.x * mx + this.fwd.x * mz; this.input.moveZ = this.right.z * mx + this.fwd.z * mz;
  }

  private onEvents(ev: SimEvent[]): void {
    const st = this.stage; const p = this.sim.player;
    for (const e of ev) {
      switch (e.t) {
        case 'cast': if (this.castAnimT <= 0) { st.player.play(e.tier >= 1 ? 'CastBig' : 'Cast'); this.castAnimT = e.tier >= 1 ? 1.4 : 0.7; } break;
        case 'dash': st.player.play('Dash', 0.04); break;
        case 'playerHit': st.player.play('Hit', 0.04); st.shake(0.3); st.engine.grade.u('uHurt').value = 0.6 * st.flashScale; break;
        case 'burst': {
          const d = Math.hypot(e.x - p.x, e.z - p.z); const k = (e.radius / (4 + d * 0.5)) * e.power;
          if (k > 0.15) { st.shake(Math.min(0.5, k * 0.22)); if (d > 0.5) st.rig.addKick((p.x - e.x) / d, (p.z - e.z) / d, Math.min(0.6, k * 0.25) * st.shakeScale); }
          break;
        }
        case 'kill': if (e.elite >= 1) { this.hitStop = Math.max(this.hitStop, 0.06); st.shake(0.3); } break;
        case 'levelUp': st.flash(0xffe2a0, 0.25); break;
        case 'spellChange':
          if (e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary') {
            st.flash(ELEMENTS[this.sim.player.spells.find((s) => s.id === e.spellId)?.elements[0] ?? 'light'].core, 0.5); st.shake(0.5); st.player.play('CastBig');
          }
          break;
        case 'ultimate': st.flash(0xffffff, 0.45); st.shake(0.7); st.player.play('CastBig'); break;
        case 'boss': if (e.stage === 'defeated') { this.hitStop = 0.25; st.flash(0xffffff, 0.8); } else st.shake(0.6); break;
        case 'runEnd': if (!this.ended) { this.ended = true; st.player.play(e.victory ? 'Victory' : 'Death', 0.1); } break;
      }
    }
  }

  /** @returns the events of this frame (for the UI) */
  update(dtReal: number): SimEvent[] {
    const sim = this.sim, st = this.stage, p = sim.player;
    let tp = performance.now();
    this.readInput();
    let dt = dtReal * this.timeScale;
    if (this.hitStop > 0) { this.hitStop -= dtReal; dt *= 0.08; }
    if (!this.paused && !sim.pendingOffer) {
      this.acc += dt; let steps = 0;
      while (this.acc >= SIM_DT && steps < 5) {
        this.input.dash = this.edges.dash; this.input.ultimate = this.edges.ultimate; this.input.interact = this.edges.interact;
        this.edges.dash = this.edges.ultimate = this.edges.interact = false;
        if (this.pilot) this.pilot.input(sim, this.input);
        sim.step(this.input); this.acc -= SIM_DT; steps++;
        if (sim.pendingOffer) { this.acc = 0; break; }
      }
      if (steps === 5) this.acc = 0;
    } else { this.edges.dash = this.edges.ultimate = this.edges.interact = false; dt = 0; }
    const events = sim.drainEvents();
    if (events.length) { this.onEvents(events); this.pilot?.observe(events); }
    tp = mark('sim', tp);

    this.castAnimT -= dt;
    const maxSpeed = CHARACTERS[sim.config.characterId]?.moveSpeed ?? 6.5;
    st.player.update(dt, p.x, p.y, p.z, p.yaw, Math.hypot(p.vx, p.vz) / maxSpeed);
    GU.uPlayerPos.value.set(p.x, p.y, p.z);
    st.enemies.sync(sim.enemies); st.pickups.sync(sim.pickups); st.fxDebug?.sync(sim.fx);
    tp = mark('sync', tp);
    st.vfx.setFocus(p.x, p.y, p.z); st.vfx.sync(sim.fx, events); st.vfx.update(dt); st.vfx.budget.reportFrame(dtReal);
    tp = mark('vfx', tp);
    st.rig.zoomBoost = sim.bossActive ? 6 : Math.min(5, sim.enemies.count / 90);
    st.rig.update(dtReal, p.x, p.y, p.z, p.vx, p.vz);
    st.engine.focus.set(p.x, p.y, p.z);
    const hurt = st.engine.grade.u('uHurt');
    hurt.value = Math.max(p.alive && p.hp / p.maxHp < 0.3 ? (0.16 + 0.06 * Math.sin(performance.now() * 0.006)) * st.flashScale : 0, hurt.value - dtReal * 2.2);
    const au = st.audio;
    if (au) { au.setListener(p.x, p.y, p.z, st.rig.yaw); au.syncFx(sim.fx); au.setTimeScale(this.hitStop > 0 ? 0.3 : this.timeScale); if (events.length) au.handleEvents(events, sim); }
    mark('audio', tp);
    return events;
  }
}

async function buildWorld(seed: string, kind: string | null, characterId: string): Promise<WorldData> {
  if (kind === 'art') return makeArtWorld();
  if (kind !== 'arena') {
    try {
      const gen = await import('../world/index');
      return gen.generateWorld(seed, { startElement: (CHARACTERS[characterId] as { element?: ElementId } | undefined)?.element });
    } catch (e) { console.warn('[game] world generator unavailable, using the test arena', e); }
  }
  return makeArenaWorld(seed);
}

export async function createGameScene(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  const uiRoot = document.getElementById('ui')!;
  const dev = !!params.get('dev');
  let run: Run | null = null; let titleT = 0; let busy = false;
  let last: StartRunOptions = { characterId: DEFAULT_CHARACTER, difficulty: 0 };

  // dev: &bot=objective|kite plays the run with the headless balance bot (tools/sim/bots.ts); &speed=N multiplies sim time
  const botPolicy = dev ? params.get('bot') : null; const devSpeed = dev ? Math.min(5, Math.max(1, +(params.get('speed') ?? 1) || 1)) : 1;
  let botCards: ((sim: SimApi) => void) | null = null;
  const attachBot = async (r: Run): Promise<void> => {
    if (devSpeed !== 1) r.timeScale = devSpeed;
    if (!botPolicy) return;
    const B = await import('../../tools/sim/bots');
    const bot = B.createBot(r.sim, botPolicy === 'kite' ? 'kite' : 'objective', r.opts.seed);
    const cards = B.createCardBot('balanced', r.opts.seed);
    r.pilot = { input: (sim, out) => { B.botInput(bot, sim, out); }, observe: (ev) => B.botObserve(bot, ev) };
    botCards = (sim) => B.resolveOffer(cards, sim, false);
  };
  const startRun = async (o: StartRunOptions): Promise<void> => {
    if (busy) return; busy = true;
    try {
      ui.showLoading(0.2, 'loading.world');
      await new Promise((r) => setTimeout(r, 30));                       // let the loading screen paint
      const seed = (o.seed && o.seed.trim()) || randomSeedString();
      last = { ...o, seed };
      const world = await buildWorld(seed, params.get('world'), o.characterId);
      ui.showLoading(0.7, 'loading.world');
      await new Promise((r) => setTimeout(r, 30));
      ui.unbindRun();
      run = new Run(stage, world, { seed, characterId: o.characterId, difficulty: o.difficulty }, keys, dev ? { invincible: params.get('god') === '1', noSpawn: params.get('nospawn') === '1' } : undefined);
      await Promise.all(texturesPending);
      await attachBot(run);
      ui.bindRun(run.sim, world, { characterId: o.characterId, difficulty: o.difficulty });
      audio?.setMusicState('exploration', 0.2);
      if (params.get('run') === '1') { ui.setScreen('hud'); run.paused = false; } else ui.setScreen('briefing');
      Object.assign((window as any).__dev, { sim: run.sim, world, run });
    } catch (e) { console.error(e); ui.showError(e); } finally { busy = false; }
  };
  const toTitle = (): void => {
    ui.unbindRun(); run = null;
    stage.setWorld(titleWorld); stage.player.revive(); stage.enemies.sync(EMPTY_ENEMIES); stage.pickups.sync(EMPTY_PICKUPS);
    engine.grade.u('uHurt').value = 0; audio?.setMusicState('title'); ui.setScreen('title');
  };
  const applySettings = (s: Settings): void => {
    if (QUALITY[s.graphics] && s.graphics !== engine.quality) engine.setQuality(s.graphics);
    audio?.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume });
    stage.shakeScale = s.screenShake; stage.flashScale = s.flashReduction ? 0.3 : 1;
  };

  const ui = new GameUI(uiRoot, {
    onOfferChoice: (key) => run?.sim.chooseOffer(key),
    onReroll: () => run?.sim.rerollOffer(),
    onBanish: (key) => run?.sim.banishOffer(key),
    onSkip: () => run?.sim.skipOffer(),
    onStartRun: (o) => { void startRun(o); },
    onBriefingDone: () => { ui.setScreen('hud'); if (run) run.paused = false; },
    onSettingsChanged: (s) => applySettings(s),
    onPause: (p) => { if (run && !run.ended) run.paused = p; },
    onAbandon: () => toTitle(),
    onSpendCatalyst: () => { const ok = !!run?.sim.useCatalyst(); if (ok) { ui.setScreen('hud'); run!.paused = false; } return ok; },
    onRetrySameSeed: (seed) => { void startRun({ ...last, seed }); },
    onNewWorld: () => { void startRun({ ...last, seed: undefined }); },
    onQuitToTitle: () => toTitle(),
    onUiSound: (cue) => audio?.ui(cue),
  });
  ui.showLoading(0.05, 'loading.assets');

  const assets = new Assets();
  const packs = [...WORLD_PACKS, ...ENEMY_PACKS, 'char_player']; let loaded = 0;
  await Promise.all(packs.map((p) => assets.loadPack(p).then(() => ui.showLoading(0.05 + 0.6 * (++loaded / packs.length), 'loading.assets'))));
  const audio = params.get('mute') === '1' ? null : new AudioDirector({ seed: 'arcane' });
  const stage = new Stage(engine, assets, audio, params);
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => { if (e.repeat) return; keys.add(e.code); if (e.code === 'Space') e.preventDefault(); run?.key(e.code); };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  const blur = () => keys.clear();
  const wheel = (e: WheelEvent) => { if (run && !run.paused) stage.rig.zoom(Math.sign(e.deltaY) * 2); };
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur); addEventListener('wheel', wheel, { passive: true });

  const titleWorld = makeArtWorld();
  const EMPTY_ENEMIES = { count: 0 } as SimApi['enemies']; const EMPTY_PICKUPS = { count: 0 } as SimApi['pickups'];
  stage.setWorld(titleWorld);
  await Promise.all([...texturesPending, ...vfxTexturesPending]);
  applySettings(ui.settings);

  // damage numbers: world → screen (CSS pixels)
  const v = new THREE.Vector3();
  ui.setWorldToScreen((x, y, z, out) => {
    v.set(x, y, z).project(engine.camera);
    out.visible = v.z > -1 && v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1;
    out.x = (v.x * 0.5 + 0.5) * engine.width; out.y = (-v.y * 0.5 + 0.5) * engine.height;
  });

  const auto = params.get('auto') === '1'; let offerT = 0; let inRunCam = false;
  // dev: &hide=ui,vfx,enemies,pickups,weather,shadows,grass,props — switch presentation layers off to locate frame cost
  const hide = new Set((params.get('hide') ?? '').split(',').filter(Boolean));
  const applyHide = (): void => {
    if (hide.has('ui')) uiRoot.style.display = 'none';
    if (hide.has('vfx')) stage.vfx.root.visible = false;
    for (const c of stage.vfx.root.children) if (hide.has(c.name)) c.visible = false;   // e.g. hide=vfx.lights,vfx.particles.add
    if (hide.has('enemies')) stage.enemies.group.visible = false;
    if (hide.has('pickups')) stage.pickups.group.visible = false;
    if (hide.has('weather')) stage.weather.group.visible = false;
    if (hide.has('shadows')) engine.sun.castShadow = false;
    if (hide.has('grass') && stage.view) stage.view.grass.group.visible = false;
    if (hide.has('props') && stage.view) stage.view.props.group.visible = false;
  };
  (window as any).__perfExtra = () => (run ? { t: Math.floor(run.sim.time), enemies: run.sim.enemies.count, fx: run.sim.fx.length, level: run.sim.player.level, vfx: stage.vfx.stats(), drawn: [stage.vfx.particles.add.drawn, stage.vfx.particles.alpha.drawn], prof: Object.fromEntries(Object.entries(PROF).map(([k, v]) => [k, +v.toFixed(2)])) } : {});
  (window as any).__dev = { engine, assets, stage, ui, audio, prof: PROF, rig: stage.rig, start: (o?: Partial<StartRunOptions>) => startRun({ ...last, ...o }), title: toTitle };
  if (params.get('run') === '1') await startRun({ seed: params.get('seed') ?? undefined, characterId: params.get('char') ?? DEFAULT_CHARACTER, difficulty: (+(params.get('diff') ?? 0) as 0 | 1 | 2) });
  else toTitle();

  return {
    update(dt: number) {
      const rig = stage.rig;
      if (run) {
        if (!inRunCam) { inRunCam = true; rig.maxDistance = 38; rig.distance = 23; rig.pitch = THREE.MathUtils.degToRad(42); rig.yaw = 0; const p = run.sim.player; rig.snap(p.x, p.y, p.z); }
        const events = run.update(dt);
        if (events.length) { const t0 = performance.now(); ui.handleEvents(events); PROF.ui += (performance.now() - t0) * 0.05; }
        const o = run.sim.pendingOffer;
        if (o && (auto || botCards)) { offerT += dt; if (offerT > 0.4) { if (botCards) botCards(run.sim); else run.sim.chooseOffer(o.cards[0].key); offerT = 0; } }
      } else {
        // title backdrop: slow drift around the sanctuary plaza
        inRunCam = false; titleT += dt;
        rig.yaw = 0.5 + Math.sin(titleT * 0.05) * 0.5; rig.pitch = THREE.MathUtils.degToRad(17); rig.maxDistance = 60; rig.distance = 44;
        const y = heightAt(titleWorld, 6, 4);
        stage.player.update(dt, 0, heightAt(titleWorld, 0, 8), 8, Math.PI * 0.85, 0);
        GU.uPlayerPos.value.set(0, y, 8);
        rig.update(dt, 8, y + 3, 2); engine.focus.set(4, y, 2);
        stage.vfx.update(dt);
      }
      if (hide.size) applyHide();
      let tp = performance.now();
      stage.view?.update(dt); stage.weather.update(dt);
      audio?.update(dt); tp = mark('misc', tp);
      ui.update(dt); mark('ui', tp);
    },
    dispose() {
      removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); removeEventListener('wheel', wheel);
      ui.dispose(); stage.view?.dispose();
    },
  };
}

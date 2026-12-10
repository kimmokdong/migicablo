// The actual game: seeded world → sim (fixed 60 Hz) → renderers / VFX / audio / UI.  ?scene=game[&seed=…]
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { Assets } from '../render/assets';
import { WorldView, WORLD_PACKS } from '../render/worldView';
import { EnemyRenderer, ENEMY_PACKS } from '../render/enemies';
import { PlayerView } from '../render/player';
import { PickupRenderer } from '../render/pickups';
import { FxDebug } from '../render/fxDebug';
import { CameraRig } from '../render/camera';
import { GU } from '../render/globals';
import { texturesPending } from '../render/materials';
import { ELEMENTS } from '../data/elements';
import { ENEMY_TYPES } from '../data/enemies';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import { createSim } from '../sim/sim';
import { SIM_DT, type InputState, type SimApi, type SimEvent } from '../sim/api';
import { makeArenaWorld } from '../world/testWorld';
import { makeArtWorld } from '../world/artWorld';
import type { WorldData } from '../world/types';
import { randomSeedString } from '../core/rng';
import { AudioDirector } from '../audio';
import { WeatherFx } from '../render/weather';
import type { SceneController } from '../main';

/** Optional presentation layers. They are attached by the scene once those modules exist; the loop works without them. */
export interface GameLayers {
  vfx?: { sync(sim: SimApi, dt: number): void; handleEvents(ev: SimEvent[], sim: SimApi): void };
  audio?: AudioDirector;
  ui?: { update(dt: number): void; handleEvents(ev: SimEvent[]): void };
}

export interface GameOptions { seed?: string; characterId?: string; difficulty?: 0 | 1 | 2; world?: WorldData; }

export class Game {
  readonly sim: SimApi; readonly world: WorldData; readonly rig: CameraRig;
  readonly view: WorldView; readonly enemies: EnemyRenderer; readonly player: PlayerView; readonly pickups = new PickupRenderer();
  readonly layers: GameLayers = {};
  readonly input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  paused = false; timeScale = 1; hitStop = 0;
  private acc = 0; private castAnimT = 0; private keys = new Set<string>(); private edges = { dash: false, ultimate: false, interact: false };
  private fwd = new THREE.Vector3(); private right = new THREE.Vector3();
  private fxDebug: FxDebug | null = null; private ended = false;
  readonly weather: WeatherFx;
  private offs: Array<() => void> = [];

  constructor(readonly engine: Engine, readonly assets: Assets, opts: GameOptions, params: URLSearchParams) {
    const seed = opts.seed ?? randomSeedString();
    this.world = opts.world ?? makeArenaWorld(seed);
    const dev = params.get('dev') ? { invincible: params.get('god') === '1', noSpawn: params.get('nospawn') === '1' } : undefined;
    this.sim = createSim({ seed, characterId: opts.characterId ?? DEFAULT_CHARACTER, difficulty: opts.difficulty ?? 0, world: this.world, dev });
    engine.setTimeOfDay(this.world.environment.timeOfDay);
    const env = this.world.environment;
    this.weather = new WeatherFx(engine); this.weather.syncBase(); this.weather.set(env.weather, env.windDir, env.windStrength, true);

    this.view = new WorldView(engine, this.world, assets);
    this.enemies = new EnemyRenderer(assets, ENEMY_TYPES.map((e) => ({ model: e.id, radius: e.radius })));
    this.player = new PlayerView(assets);
    engine.scene.add(this.enemies.group, this.player.root, this.pickups.group);
    if (params.get('fxdebug')) { this.fxDebug = new FxDebug(); engine.scene.add(this.fxDebug.group); }

    this.rig = new CameraRig(engine.camera);
    const p = this.sim.player; this.rig.snap(p.x, p.y, p.z);

    const kd = (e: KeyboardEvent) => {
      if (e.repeat) return; this.keys.add(e.code);
      if (e.code === 'Space') { this.edges.dash = true; e.preventDefault(); }
      if (e.code === 'KeyQ' || e.code === 'KeyR') this.edges.ultimate = true;
      if (e.code === 'KeyE' || e.code === 'KeyF') this.edges.interact = true;
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.code);
    const blur = () => this.keys.clear();
    const wheel = (e: WheelEvent) => this.rig.zoom(Math.sign(e.deltaY) * 2);
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur); addEventListener('wheel', wheel, { passive: true });
    this.offs.push(() => { removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); removeEventListener('wheel', wheel); });
  }

  private readInput(): void {
    const k = this.keys; let mx = 0, mz = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1; if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1; if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    const pads = navigator.getGamepads?.() ?? [];
    for (const g of pads) {
      if (!g) continue;
      const ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0; if (Math.hypot(ax, ay) > 0.22) { mx += ax; mz -= ay; }
      const b = (i: number) => !!g.buttons[i]?.pressed; const prev = (this as any)._pad ?? 0; let bits = 0;
      if (b(0) || b(5)) bits |= 1; if (b(3) || b(7)) bits |= 2; if (b(2)) bits |= 4;
      if (bits & 1 && !(prev & 1)) this.edges.dash = true; if (bits & 2 && !(prev & 2)) this.edges.ultimate = true; if (bits & 4 && !(prev & 4)) this.edges.interact = true;
      (this as any)._pad = bits; break;
    }
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    this.rig.basis(this.fwd, this.right);
    this.input.moveX = this.right.x * mx + this.fwd.x * mz; this.input.moveZ = this.right.z * mx + this.fwd.z * mz;
  }

  private onEvents(ev: SimEvent[]): void {
    const p = this.sim.player;
    for (const e of ev) {
      switch (e.t) {
        case 'cast': if (this.castAnimT <= 0) { this.player.play(e.tier >= 1 ? 'CastBig' : 'Cast'); this.castAnimT = e.tier >= 1 ? 1.4 : 0.7; } break;
        case 'dash': this.player.play('Dash', 0.04); break;
        case 'playerHit': this.player.play('Hit', 0.04); this.rig.addShake(0.3); this.engine.grade.uniforms.get('uHurt')!.value = 0.6; break;
        case 'burst': {
          const d = Math.hypot(e.x - p.x, e.z - p.z); const k = e.radius / (4 + d * 0.5) * e.power;
          if (k > 0.15) { this.rig.addShake(Math.min(0.5, k * 0.22)); if (d > 0.5) this.rig.addKick((p.x - e.x) / d, (p.z - e.z) / d, Math.min(0.6, k * 0.25)); }
          break;
        }
        case 'kill': if (e.elite >= 1) { this.hitStop = Math.max(this.hitStop, 0.06); this.rig.addShake(0.3); } break;
        case 'levelUp': this.engine.flash(0xffe2a0, 0.25); break;
        case 'spellChange':
          if (e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary') { this.engine.flash(ELEMENTS[this.sim.player.spells.find((s) => s.id === e.spellId)?.elements[0] ?? 'light'].core, 0.5); this.rig.addShake(0.5); this.player.play('CastBig'); }
          break;
        case 'ultimate': this.engine.flash(0xffffff, 0.45); this.rig.addShake(0.7); this.player.play('CastBig'); break;
        case 'boss': if (e.stage === 'defeated') { this.hitStop = 0.25; this.engine.flash(0xffffff, 0.8); } else this.rig.addShake(0.6); break;
        case 'runEnd': if (!this.ended) { this.ended = true; this.player.play(e.victory ? 'Victory' : 'Death', 0.1); } break;
      }
    }
  }

  update(dtReal: number): void {
    const sim = this.sim; const p = sim.player;
    this.readInput();
    let dt = dtReal * this.timeScale;
    if (this.hitStop > 0) { this.hitStop -= dtReal; dt *= 0.08; }
    if (!this.paused && !sim.pendingOffer) {
      this.acc += dt; let steps = 0;
      while (this.acc >= SIM_DT && steps < 5) {
        this.input.dash = this.edges.dash; this.input.ultimate = this.edges.ultimate; this.input.interact = this.edges.interact;
        this.edges.dash = this.edges.ultimate = this.edges.interact = false;
        sim.step(this.input); this.acc -= SIM_DT; steps++;
        if (sim.pendingOffer) { this.acc = 0; break; }
      }
      if (steps === 5) this.acc = 0;
    } else { this.edges.dash = this.edges.ultimate = this.edges.interact = false; dt = 0; }
    const events = sim.drainEvents();
    if (events.length) { this.onEvents(events); this.layers.vfx?.handleEvents(events, sim); this.layers.audio?.handleEvents(events, sim); this.layers.ui?.handleEvents(events); }

    this.castAnimT -= dt;
    const maxSpeed = CHARACTERS[sim.config.characterId]?.moveSpeed ?? 6.5;
    this.player.update(dt, p.x, p.y, p.z, p.yaw, Math.hypot(p.vx, p.vz) / maxSpeed);
    GU.uPlayerPos.value.set(p.x, p.y, p.z);
    this.enemies.sync(sim.enemies); this.pickups.sync(sim.pickups); this.fxDebug?.sync(sim.fx);
    this.layers.vfx?.sync(sim, dt);
    this.rig.zoomBoost = sim.bossActive ? 6 : Math.min(5, sim.enemies.count / 90);
    this.rig.update(dtReal, p.x, p.y, p.z, p.vx, p.vz);
    this.engine.focus.set(p.x, p.y, p.z);
    const hurt = this.engine.grade.uniforms.get('uHurt')!; hurt.value = Math.max(p.alive && p.hp / p.maxHp < 0.3 ? 0.16 + 0.06 * Math.sin(performance.now() * 0.006) : 0, hurt.value - dtReal * 2.2);
    this.view.update(dt); this.weather.update(dtReal);
    const au = this.layers.audio; if (au) { au.setListener(p.x, p.y, p.z, this.rig.yaw); au.syncFx(sim.fx); au.setTimeScale(this.hitStop > 0 ? 0.3 : this.timeScale); }
    this.layers.audio?.update(dtReal); this.layers.ui?.update(dtReal);
  }

  dispose(): void { for (const f of this.offs) f(); this.view.dispose(); this.weather.dispose(); this.engine.scene.remove(this.enemies.group, this.player.root, this.pickups.group); if (this.fxDebug) this.engine.scene.remove(this.fxDebug.group); }
}

export async function createGameScene(engine: Engine, params: URLSearchParams): Promise<SceneController> {
  const assets = new Assets();
  await Promise.all([...WORLD_PACKS, ...ENEMY_PACKS, 'char_player'].map((p) => assets.loadPack(p)));
  const seed = params.get('seed') ?? undefined;
  const world = params.get('world') === 'art' ? makeArtWorld() : undefined;
  const game = new Game(engine, assets, { seed, world }, params);
  if (params.get('mute') !== '1') {
    const audio = new AudioDirector({ seed: game.sim.config.seed });
    audio.setEnvironment({ timeOfDay: game.world.environment.timeOfDay, weather: game.world.environment.weather, windStrength: game.world.environment.windStrength });
    game.layers.audio = audio;
  }
  await Promise.all(texturesPending);

  // --- temporary dev HUD + offer picker (replaced by src/ui once it lands) ---------------------------------------
  const ui = document.getElementById('ui')!;
  const hud = document.createElement('pre');
  hud.style.cssText = 'position:absolute;left:12px;top:10px;margin:0;color:#f3e6c8;font:13px/1.45 Consolas,monospace;text-shadow:0 1px 2px #000;pointer-events:none;white-space:pre';
  ui.appendChild(hud);
  const auto = params.get('auto') === '1'; let offerT = 0; let hudT = 0;
  const pick = (e: KeyboardEvent) => { const o = game.sim.pendingOffer; if (!o) return; const i = +e.key - 1; if (i >= 0 && i < o.cards.length) game.sim.chooseOffer(o.cards[i].key); };
  addEventListener('keydown', pick);
  (window as any).__dev = { game, sim: game.sim, world: game.world, rig: game.rig, engine, assets };

  return {
    update(dt: number) {
      game.update(dt);
      const sim = game.sim; const o = sim.pendingOffer;
      if (o && auto) { offerT += dt; if (offerT > 0.25) { sim.chooseOffer(o.cards[0].key); offerT = 0; } }
      hudT -= dt; if (hudT > 0 && !o) return; hudT = 0.2;
      const p = sim.player; const t = sim.time;
      let s = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}  Lv ${p.level}  HP ${Math.ceil(p.hp)}/${Math.ceil(p.maxHp)}  XP ${Math.floor(p.xp)}/${Math.floor(p.xpNext)}  적 ${sim.enemies.count}  FX ${sim.fx.length}  봉인 ${sim.sealsActivated}/${sim.sealsRequired}\n`;
      s += p.spells.map((sp) => `${sp.id} Lv${sp.level}${sp.mastered ? '★' : ''}`).join('  ·  ');
      if (o) s += `\n\n[${o.reason}] 1–${o.cards.length} 선택\n` + o.cards.map((c, i) => `  ${i + 1}. ${c.kind}  ${c.id}  ${c.fromLevel}→${c.toLevel}  ${c.lines.join(' / ')}`).join('\n');
      hud.textContent = s;
    },
    dispose() { removeEventListener('keydown', pick); hud.remove(); game.dispose(); },
  };
}

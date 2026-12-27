import { canFinish, finaleWorld } from '../data/echoes';
import { ImpactEffects } from '../render/impactEffects';
// 타이틀 → 성역 → 차원의 문 → 난이도 → 세계 관측 → 전투 → 성역
// Dev shortcuts: &run=1 (skip menus) &seed= &world=gen|arena|art &auto=1 (auto-pick offers) &god=1 &nospawn=1 &fxdebug=1 &mute=1
import * as THREE from 'three';
import type { Engine } from '../render/engine';
import { Assets } from '../render/assets';
import { WorldView, WORLD_PACKS } from '../render/worldView';
import { EnemyRenderer, ENEMY_PACKS } from '../render/enemies';
import { PLAYER_PACK, PlayerView } from '../render/player';
import { createPlayerImpact } from '../render/playerImpact';
import { hitFeedback } from '../core/hitFeedback';
import { PickupRenderer } from '../render/pickups';
import { FxDebug } from '../render/fxDebug';
import { CameraRig } from '../render/camera';
import { WeatherFx } from '../render/weather';
import { BossEffects } from '../render/bossEffects';
import { AimReticle } from '../render/aimReticle';
import { graphicsMode } from '../core/graphics';
import { GU } from '../render/globals';
import { prepareTextures, texturesPending } from '../render/materials';
import { VfxSystem } from '../vfx/system';
import { registerAllVfx } from '../vfx/spells';
import { vfxTexturesPending } from '../vfx/core/textures';
import { AudioDirector } from '../audio';
import { GameUI, type Settings, type StartRunOptions } from '../ui';
import { FIRST_WORLD, guiding, needsPrologue } from '../ui/journey';
import { PrologueScore } from '../audio/prologue';
import { startLoading } from '../ui/startup';
import { preloadUiArt } from '../ui/art';
import { ELEMENTS, type ElementId } from '../data/elements';
import { ENEMY_TYPES } from '../data/enemies';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import { createSim, type Sim } from '../sim/sim';
import { saveStore } from '../ui/saveStore';
import { connectCloud, cloud, beginRun, continueRun, leaveRun } from '../ui/cloud';
import { savedRun, settleRun, writeRun, type RunSave } from '../ui/runSave';
import { nearestPoiIndex, SIM_DT, type InputState, type SimApi, type SimEvent } from '../sim/api';
import { makeArenaWorld } from '../world/testWorld';
import { makeArtWorld } from '../world/artWorld';
import { heightAt, type WorldData } from '../world/types';
import { randomSeedString } from '../core/rng';
import type { SceneController } from '../main';
import { DEV_TOOLS } from '../core/devtools';
import { BIND, keyLabel, setBindings, wheelBound } from '../core/bindings';
import { Sanctuary } from './sanctuary';
import { portrait, touchDevice, type TouchInput } from '../ui/touch';
import { TouchControls } from '../ui/touchControls';

/** Dev profiler: exponential moving averages (ms) per frame section, read through window.__dev.prof. */
export const PROF: Record<string, number> = { sim: 0, sync: 0, vfx: 0, audio: 0, ui: 0, misc: 0 };
const mark = (key: string, t0: number): number => { const t = performance.now(); PROF[key] += (t - t0 - PROF[key]) * 0.05; return t; };

/** Presentation objects that live for the whole session and are re-used by every run. */
class Stage {
  readonly rig: CameraRig; readonly enemies: EnemyRenderer; readonly player: PlayerView; readonly pickups = new PickupRenderer();
  readonly playerImpact: ReturnType<typeof createPlayerImpact>;
  readonly vfx: VfxSystem; readonly weather: WeatherFx; readonly fxDebug: FxDebug | null = null;
  readonly impacts=new ImpactEffects((x,z)=>this.vfx.ground(x,z));
  readonly bossFx = new BossEffects((x,z) => this.vfx.ground(x,z));
  readonly reticle = new AimReticle();
  world: WorldData | null = null; view: WorldView | null = null;
  shakeScale = 1; flashScale = 1;

  constructor(readonly engine: Engine, readonly assets: Assets, readonly audio: AudioDirector | null, params: URLSearchParams) {
    this.rig = new CameraRig(engine.camera);
    this.enemies = new EnemyRenderer(assets, ENEMY_TYPES.map((e) => ({ model: e.id, radius: e.radius })));
    this.enemies.setDetail(engine.q.combatDetail);
    this.player = new PlayerView(assets);
    this.player.dress(saveStore.meta.wardrobe.equipped);
    this.playerImpact = createPlayerImpact(this.player, engine.scene);
    this.weather = new WeatherFx(engine);
    this.vfx = new VfxSystem(engine, { heightAt: (x, z) => (this.world ? heightAt(this.world, x, z) : 0), rig: this.rig });
    registerAllVfx(this.vfx);
    this.vfx.root.add(this.impacts.root, this.bossFx.root);
    engine.scene.add(this.enemies.group, this.player.root, this.pickups.group, this.reticle.group);
    if (params.get('fxdebug')) { this.fxDebug = new FxDebug(); engine.scene.add(this.fxDebug.group); }
  }

  /** Swap the visible world (frees the previous one). */
  setWorld(world: WorldData): void {
    this.playerImpact.reset();
    this.view?.dispose();
    this.world = world; this.view = new WorldView(this.engine, world, this.assets);
    const env = world.environment;
    this.engine.setTimeOfDay(env.timeOfDay); this.weather.syncBase(); this.weather.set(env.weather, env.windDir, env.windStrength, true);
    this.audio?.setEnvironment({ timeOfDay: env.timeOfDay, weather: env.weather, windStrength: env.windStrength });
    this.vfx.reset(0); this.bossFx.reset(); this.impacts.reset();this.enemies.resetHits();
  }
  shake(a: number): void { this.rig.addShake(a * this.shakeScale); }
  flash(color: number, a: number): void { this.engine.flash(color, a * this.flashScale); }
}

/** One run: owns the sim; drives the shared stage from it. */
class Run {
  readonly sim: Sim; readonly input: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };
  paused = true; timeScale = 1; hitStop = 0; ended = false;
  /** dev autopilot (&bot=): overrides the input every sim step and observes the drained events */
  pilot: { input(sim: SimApi, out: InputState): void; observe(ev: readonly SimEvent[]): void } | null = null;
  private acc = 0; private castAnimT = 0; private edges = { dash: false, interact: false };
  /** a wheel notch bound to a spell slot holds that slot's button for a moment (seconds left, per slot) */
  private tapBits = 0; private toggleLockUntil = 0; private hadOffer = false; private wheelHold = BIND.slots.map(() => 0); private lastInputT = performance.now();
  private fwd = new THREE.Vector3(); private right = new THREE.Vector3(); private padBits = 0;
  /** mouse position in normalised device coordinates; null until the mouse has moved (then the sim aims at the nearest enemy) */
  mouse: { x: number; y: number } | null = null;
  private ray = new THREE.Raycaster(); private ndc = new THREE.Vector2(); private aim = new THREE.Vector3(); private hasAim = false;
  private padAim = false;
  touch?: TouchInput;
  get mouseGround() { return this.hasAim && !this.padAim && !this.pilot ? this.aim : null; }
  mouseMoved(): void { this.padAim = false; }
  /** slot whose button was pressed last (drives the reticle's area ring / aim line) and its fade 1→0 */
  focusSlot = 0; focusT = 0;
  /** a number key was pressed on a slot position that is not an auto slot (the HUD shows why nothing happened) */
  private coreApproved = false;
  onCore: ((reply: (yes: boolean) => void) => void) | null = null;
  onAutoDenied: ((slot: number) => void) | null = null;

  constructor(readonly stage: Stage, readonly world: WorldData, readonly opts: { seed: string; characterId: string; difficulty: 0 | 1 | 2; chooseStarter: boolean }, private keys: Set<string>, dev?: { invincible?: boolean; noSpawn?: boolean }, saved?: RunSave | null) {
    const { research, memoryGoal } = saved ?? saveStore.meta;
    this.sim = createSim({ ...opts, world, dev, research, memoryGoal });
    if (saved) this.sim.restore(saved.sim);
    stage.setWorld(world);
    stage.player.revive();
    const p = this.sim.player; stage.rig.snap(p.x, p.y, p.z); stage.rig.zoomBoost = 0;
  }

  /** One wheel notch on a bound direction: edge actions fire once, a spell slot is held for 0.12 s. */
  wheel(code: 'WheelUp' | 'WheelDown'): void {
    this.key(code);
    const slot = BIND.slots.indexOf(code); if (slot >= 0) this.wheelHold[slot] = 0.12;
  }

  key(code: string): void {
    if (this.paused || this.ended || this.sim.pendingOffer) return;   // menu / card keys (1–4, Space …) must not leak into the run
    if (BIND.dash.includes(code)) this.edges.dash = true;
    if (BIND.interact.includes(code)) this.edges.interact = true;
    const slot = BIND.slots.indexOf(code);
    if (slot >= 0) this.tapBits |= 1 << slot;   // latch: reaches the next sim step even if the button is already up again
    // 1–4: auto-cast toggle of that slot POSITION — only positions unlocked as auto slots (casting model v2)
    const at = BIND.autoToggle.indexOf(code);
    if (at >= 0 && !this.paused && performance.now() > this.toggleLockUntil) {
      const p = this.sim.player, sp = p.spells[at];
      const capable = sp ? !!sp.autoCapable : at >= BIND.slots.length - (p.autoSlots ?? 0);
      if (!capable) this.onAutoDenied?.(at);
      else if (sp) this.sim.setAutoCast?.(at, !sp.auto);     // an empty auto slot has nothing to switch
    }
  }

  private readInput(): void {
    const k = this.keys; let mx = 0, mz = 0; let cast = 0, padAimX = 0, padAimZ = 0;
    const touch = this.touch;
    if (touch) {
      touch.sample(performance.now());
      mx = touch.dash?.x ?? touch.moveX;
      mz = -(touch.dash?.y ?? touch.moveY);
      cast = touch.cast;
    }
    if (k.has('KeyW') || k.has('ArrowUp')) mz += 1; if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) mx += 1; if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
    for (const g of navigator.getGamepads?.() ?? []) {
      if (!g) continue;
      const ax = g.axes[0] ?? 0, ay = g.axes[1] ?? 0; if (Math.hypot(ax, ay) > 0.22) { mx += ax; mz -= ay; }
      const b = (i: number) => !!g.buttons[i]?.pressed; let bits = 0;
      // pad: A dash · B interact · RT / RB / LT / LB = spell slots 1–4 · right stick aims
      if (b(0)) bits |= 1; if (b(1)) bits |= 4;
      const down = bits & ~this.padBits; this.padBits = bits;
      if (down & 1) this.edges.dash = true; if (down & 4) this.edges.interact = true;
      const PAD_SLOTS = [7, 5, 6, 4];
      for (let i = 0; i < PAD_SLOTS.length; i++) if (b(PAD_SLOTS[i])) cast |= 1 << i;
      const rx = g.axes[2] ?? 0, ry = g.axes[3] ?? 0;
      if (Math.hypot(rx, ry) > 0.3) { padAimX = rx; padAimZ = -ry; this.padAim = true; }
      break;
    }
    const nowT = performance.now(), idt = Math.min(0.1, (nowT - this.lastInputT) / 1000); this.lastInputT = nowT;
    for (let i = 0; i < BIND.slots.length; i++) {
      if (k.has(BIND.slots[i])) cast |= 1 << i;
      if (this.wheelHold[i] > 0) { cast |= 1 << i; this.wheelHold[i] -= idt; }
    }
    this.input.cast = cast;
    const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
    this.stage.rig.basis(this.fwd, this.right);
    this.input.moveX = this.right.x * mx + this.fwd.x * mz; this.input.moveZ = this.right.z * mx + this.fwd.z * mz;
    // ---- aim point: mouse cursor projected on the ground (two refinement steps for slopes), or the right stick
    const p = this.sim.player; this.hasAim = false;
    if (touch?.aim) {
      const { dx, dy, slot } = touch.aim;
      this.focusSlot = slot; this.focusT = 1;
      this.aim.set(p.x + this.right.x * dx - this.fwd.x * dy, p.y, p.z + this.right.z * dx - this.fwd.z * dy);
      this.hasAim = true;
    } else if (padAimX !== 0 || padAimZ !== 0) {
      const ax = this.right.x * padAimX + this.fwd.x * padAimZ, az = this.right.z * padAimX + this.fwd.z * padAimZ;
      this.aim.set(p.x + ax * 12, p.y, p.z + az * 12); this.hasAim = true;
    } else if (this.mouse && !this.padAim && !touch?.cast) {
      this.ndc.set(this.mouse.x, this.mouse.y); this.ray.setFromCamera(this.ndc, this.stage.engine.camera);
      const o = this.ray.ray.origin, d = this.ray.ray.direction;
      if (d.y < -1e-4) {
        // March the cursor ray over the height field and take the first ground it enters, so the aim point is exactly what
        // the cursor covers on screen (a cliff top above the player, a lower terrace …). Iterating on height planes
        // instead jumped between tiers at cliffs and could land behind the player (QA FINDING-01).
        const t0 = Math.max(0, (p.y + 30 - o.y) / d.y), t1 = (p.y - 30 - o.y) / d.y, step = 0.5;
        let prev = t0, hit = -1;
        for (let t = t0; t <= t1; t += step) {
          const h = heightAt(this.world, o.x + d.x * t, o.z + d.z * t);
          if (Number.isFinite(h) && o.y + d.y * t <= h) { hit = t; break; }
          prev = t;
        }
        if (hit >= 0) {
          let a = prev, b = hit;
          for (let it = 0; it < 6; it++) {
            const m = (a + b) * 0.5, h = heightAt(this.world, o.x + d.x * m, o.z + d.z * m);
            if (Number.isFinite(h) && o.y + d.y * m <= h) b = m; else a = m;
          }
          const x = o.x + d.x * b, z = o.z + d.z * b, h = heightAt(this.world, x, z);
          this.aim.set(x, Number.isFinite(h) ? h : o.y + d.y * b, z);
        } else {                                 // cursor over the void: aim on the player's height plane
          const t = (p.y - o.y) / d.y; this.aim.set(o.x + d.x * t, p.y, o.z + d.z * t);
        }
        this.hasAim = true;
      }
    }
    if (this.hasAim) { this.input.targetX = this.aim.x; this.input.targetZ = this.aim.z; } else { this.input.targetX = undefined; this.input.targetZ = undefined; }
  }

  /** Reticle (casting model v2): cursor ring at the aim point plus the focused slot's shape — point: circle of `aoe` at
   *  the range-clamped point · direction: line / beam / cone of length `range` · none: ring of `range` around the player.
   *  A slot whose button is held, or a channel that is running, keeps its reticle fully visible. */
  private updateReticle(dt: number): void {
    const st = this.stage, p = this.sim.player;
    const slot = p.spells[this.focusSlot];
    // 대기 중에는 사거리 제한도 풀어 실제 마우스 위치에 커서만 남긴다.
    const sp = slot && (slot.cooldown <= 0 || (slot.active ?? 0) > 0) ? slot : undefined;
    const held = sp && (((this.input.cast ?? 0) >> this.focusSlot) & 1) === 1;
    const running = (sp?.active ?? 0) > 0;
    this.focusT = !sp ? 0 : held || running ? 1 : Math.max(0, this.focusT - dt / 1.6);
    const aim = sp?.aim ?? 'direction', range = sp?.range ?? 0, shape = sp?.shape ?? 'line';
    let x = this.aim.x, z = this.aim.z;
    if (this.focusT > 0 && aim === 'point' && range > 0) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d > range) { x = p.x + (dx / d) * range; z = p.z + (dz / d) * range; } }
    const y = heightAt(this.world, x, z);
    const el = sp?.elements[0];
    st.reticle.update(dt, {
      visible: this.hasAim && !this.paused && !this.ended && !this.pilot && !this.sim.pendingOffer, x, y: Number.isFinite(y) ? y : p.y, z, px: p.x, py: p.y, pz: p.z,
      aoe: sp && aim === 'point' ? (sp.aoe ?? 0) : 0,
      line: sp && aim === 'direction' ? (range || 14) : 0,
      lineWidth: shape === 'beam' ? 1.2 : shape === 'cone' ? 3 : 0.5,
      around: running && aim === 'none' ? Math.max(1.5, range) : 0,
      focus: this.focusT, color: el ? ELEMENTS[el].core : 0xffffff,
    });
  }

  private heavyAt=-10;
  private onEvents(ev: SimEvent[]): void {
    const st = this.stage; const p = this.sim.player;
    for (const e of ev) {
      switch (e.t) {
        case 'cast':
          // 실제로 발동한 수동 시전만 조준 범위를 바꾼다. 자동 시전과 추가 발동은 제외한다.
          if (e.manualSlot !== undefined) { this.focusSlot = e.manualSlot; this.focusT = 1; }
          if (!st.playerImpact.reacting && this.castAnimT <= 0) { st.player.play(e.tier >= 1 ? 'CastBig' : 'Cast'); this.castAnimT = e.tier >= 1 ? 1.4 : 0.7; }
          break;
        case 'hit': {
          if(e.flags&8)break;
          st.enemies.recoil(e.enemy,e.dx??0,e.dz??0,e.amount);
          if(e.amount>=170 && this.sim.time-this.heavyAt>.28 && Math.hypot(e.x-p.x,e.z-p.z)<14){
            this.heavyAt=this.sim.time;
            const amount=Math.min(.22,.045+Math.sqrt(e.amount)*.005);
            st.shake(amount);
          }
          break;
        }
        case 'dash': st.player.play('Dash', 0.04); break;
        case 'playerHit': {
          const { blocked, force } = hitFeedback(e, p.maxHp);
          const { dx, dz } = st.playerImpact.start(p.x - e.x, p.z - e.z, force, blocked);
          st.player.play('Hit', .04);
          st.shake(.67 * force);
          st.rig.addKick(dx, dz, .48 * force * st.shakeScale);
          break;
        }
        case 'burst': {
          const d = Math.hypot(e.x - p.x, e.z - p.z); const k = (e.radius / (4 + d * 0.5)) * e.power;
          if (k > 0.15) { st.shake(Math.min(0.5, k * 0.22)); if (d > 0.5) st.rig.addKick((p.x - e.x) / d, (p.z - e.z) / d, Math.min(0.6, k * 0.25) * st.shakeScale); }
          break;
        }
        case 'kill': if (e.elite >= 1) { this.hitStop = Math.max(this.hitStop, 0.06); st.shake(0.3); } break;
        case 'levelUp': st.flash(0xffe2a0, 0.25); break;
        case 'spellChange':
          if (e.change === 'evolve' || e.change === 'fuse' || e.change === 'legendary') {
            // No full-screen element tint here: it washed the whole frame in a flat colour. The colour lives in the world
            // (src/vfx/spells/ascend.ts) and on the HUD title card; only a brief neutral flash marks the beat.
            st.flash(0xffffff, 0.1); st.shake(0.5); st.player.play('CastBig');
          }
          break;
        case 'boss': if (e.stage === 'defeated') { this.hitStop = 0.31; st.flash(0xffedc7, 0.4); st.shake(.65); } else st.shake(0.6); break;
        case 'runEnd': if (!this.ended) { this.ended = true; st.player.play(e.victory ? 'Victory' : 'Death', 0.1); } break;
      }
    }
  }

  /** @returns the events of this frame (for the UI) */
  update(dtReal: number, pace = 1): SimEvent[] {
    const sim = this.sim, st = this.stage, p = sim.player;
    let tp = performance.now();
    this.readInput();
    let dt = dtReal * this.timeScale * pace;
    if (this.hitStop > 0) { this.hitStop -= dtReal; dt *= 0.08; }
    // a card picked with a number key: the same key pressed again right after must not toggle that slot's auto-cast
    const offerNow = !!sim.pendingOffer; if (this.hadOffer && !offerNow) this.toggleLockUntil = performance.now() + 900; this.hadOffer = offerNow;
    if (!this.paused && !sim.pendingOffer) {
      this.acc += dt; let steps = 0;
      while (this.acc >= SIM_DT && steps < 5) {
        this.input.dash = this.edges.dash || !!this.touch?.dash; this.input.interact = this.edges.interact;
        this.edges.dash = this.edges.interact = false;
        if (this.tapBits) { this.input.cast = (this.input.cast ?? 0) | this.tapBits; this.tapBits = 0; }
        if (this.pilot) this.pilot.input(sim, this.input);
        if (this.input.interact && !this.pilot && !this.coreApproved && this.onCore && sim.coreOpen && !sim.bossActive) {
          const views = sim.poiViews?.() ?? [], v = views[nearestPoiIndex(views,p.x,p.z)];
          if (v?.kind === 'core' && v.usable) {
            this.paused = true; this.acc = 0; this.tapBits = 0;
            this.onCore(yes => { this.paused = false; this.coreApproved = this.edges.interact = yes; });
            break;
          }
        }
        this.coreApproved = false;
        sim.step(this.input); this.acc -= SIM_DT; steps++;
        this.touch?.stepped();
        if (sim.pendingOffer) { this.acc = 0; break; }
      }
      if (steps === 5) this.acc = 0;
    } else { this.edges.dash = this.edges.interact = false; this.tapBits = 0; dt = 0; }
    const events = sim.drainEvents();
    if (events.length) { this.onEvents(events); this.pilot?.observe(events); }
    tp = mark('sim', tp);

    this.castAnimT -= dt;
    const maxSpeed = CHARACTERS[sim.config.characterId]?.moveSpeed ?? 6.5;
    // 카드 선택이나 전투 종료로 시뮬레이션이 멈춰도 섬광은 실제 시간에 맞춰 사라진다.
    st.playerImpact.update(dtReal, p.x, p.y, p.z, st.flashScale);
    st.player.update(dt, p.x, p.y, p.z, p.yaw, Math.hypot(p.vx, p.vz) / maxSpeed);
    GU.uPlayerPos.value.set(p.x, p.y, p.z);
    st.enemies.sync(sim.enemies, st.bossFx.custom(sim), st.engine.camera); st.pickups.sync(sim.pickups); st.fxDebug?.sync(sim.fx);
    this.updateReticle(dtReal);
    tp = mark('sync', tp);
    st.impacts.update(this.paused?0:dt,sim,events,st.flashScale);
    st.bossFx.update(dt,sim,events);
    st.vfx.setFocus(p.x, p.y, p.z); st.vfx.sync(sim.fx, events, sim.enemies); st.vfx.update(dt); st.vfx.budget.reportFrame(dtReal);
    // POI beacons: an empty crucible / a locked core show dimmed (the sim caches its views; a few POIs per frame)
    const poiViews = sim.poiViews?.();
    if (poiViews) st.vfx.beacons.setViews(poiViews);
    tp = mark('vfx', tp);
    const boss=sim.bossArena;
    const dx=boss?sim.enemies.x[boss.hint]-p.x:0,dz=boss?sim.enemies.z[boss.hint]-p.z:0;
    const distance=Math.hypot(dx,dz);
    // 보스가 화면 위로 멀어질 때 왕관·날개가 HUD에 가리지 않게 한다. 수동 휠 거리는 보존한다.
    const lean=Math.min(.41,4.4/Math.max(distance,.01)), lead=boss ? .48 : 1;
    const grasp=boss?.strike?.id==='voidClasp'?boss.strike:null;
    const wide=grasp?.blend ?? 0;
    const handX=grasp?grasp.tx-p.x:0,handZ=grasp?grasp.tz-p.z:0;
    st.rig.zoomBoost = boss ? 6+distance*.29+Math.max(0,distance-8)*.65+wide*3 : Math.min(5, sim.enemies.count / 90);
    st.rig.update(dtReal,p.x+dx*lean+handX*.24*wide,p.y+(boss ? 1.2 : 0),p.z+dz*lean+handZ*.24*wide,p.vx*lead,p.vz*lead);
    st.engine.focus.set(p.x, p.y, p.z);
    const au = st.audio;
    if (au) {
      au.setListener(p.x, p.y, p.z, st.rig.yaw);
      if (!this.ended) au.syncFx(sim.fx);
      au.setTimeScale(this.hitStop > 0 ? 0.3 : this.timeScale * pace);
      if (events.length) au.handleEvents(events, sim);
    }
    mark('audio', tp);
    return events;
  }
}

async function buildWorld(seed: string, kind: string | null, characterId: string): Promise<WorldData> {
  if (kind === 'art') return makeArtWorld();
  // spell gallery (?scene=gallery): the flat arena, fixed clear weather (rain would wet every target and skew reactions)
  if (kind === 'gallery') return makeArenaWorld('gallery', { environment: { weather: 'clear', timeOfDay: 'noon' } });
  if (kind !== 'arena') {
    try {
      const gen = await import('../world/index');
      return gen.generateWorld(seed, { startElement: (CHARACTERS[characterId] as { element?: ElementId } | undefined)?.element });
    } catch (e) { console.warn('[game] world generator unavailable, using the test arena', e); }
  }
  return makeArenaWorld(seed);
}

/** gallery (dev / QA only, ?scene=gallery): start a dev run on the arena at once and hand it to src/ui/gallery. */
export async function createGameScene(engine: Engine, params: URLSearchParams, opts: { gallery?: boolean } = {}): Promise<SceneController> {
  const uiRoot = document.getElementById('ui')!;
  const gallery = __DEV_TOOLS__ && !!opts.gallery;
  if (gallery) saveStore.readOnly = true;      // gallery runs never write the save (last seed, codex, run records)
  const dev = DEV_TOOLS && (!!params.get('dev') || gallery);
  const startup = !gallery && params.get('run') !== '1' && document.getElementById('first-light') ? startLoading() : null;
  if (!dev && !['run','world','auto','bot','god','nospawn','speed'].some(k => params.has(k))) await connectCloud();
  // 계정 동기화를 마쳐 시청을 끝낸 계정은 영상을 요청하지 않는다.
  startup?.prepareStory();
  /** spell gallery per-frame hook: after the run stepped, before the UI sees its events / offer */
  let galleryFrame: ((events: SimEvent[], dt: number) => void) | null = null;
  let run: Run | null = null; let home: Sanctuary | undefined; let busy = false;
  let last: StartRunOptions & { seed: string } = { seed: '', characterId: DEFAULT_CHARACTER, difficulty: 0 };

  // 이어하기 저장(src/ui/runSave.ts). 개발용 실행은 저장하지 않는다. owner는 이 탭이 저장본의 주인이라는 뜻이다.
  const resumable = !dev && !params.has('run') && !params.has('world');
  let owner = false, saveT = 0, offerSaved = false;
  /** 저장하지 못했을 때만 false. */
  const saveRun = (): boolean => {
    if (!run || !owner || run.ended || run.sim.time <= 0) return true;
    saveT = 0;
    ui.flushCodex();
    return writeRun(run.sim, last, ui.runMemo());
  };
  const dropSave = (): void => { if (owner) saveStore.clearRun(); owner = false; };

  // dev: &bot=objective|kite plays the run with the headless balance bot (tools/sim/bots.ts); &speed=N multiplies sim time
  const botPolicy = dev ? params.get('bot') : null; const devSpeed = dev ? Math.min(5, Math.max(1, +(params.get('speed') ?? 1) || 1)) : 1;
  let botCards: ((sim: SimApi) => void) | null = null;
  const attachBot = async (r: Run): Promise<void> => {
    if (devSpeed !== 1) r.timeScale = devSpeed;
    if (__DEV_TOOLS__ && botPolicy) {
      const B = await import('../../tools/sim/bots');
      const bot = B.createBot(r.sim, botPolicy === 'kite' ? 'kite' : 'objective', r.opts.seed);
      const cards = B.createCardBot('balanced', r.opts.seed);
      r.pilot = { input: (sim, out) => { B.botInput(bot, sim, out); }, observe: (ev) => B.botObserve(bot, ev) };
      botCards = (sim) => B.resolveOffer(cards, sim, false);
    }
  };
  const startRun = async (o: StartRunOptions): Promise<void> => {
    if (busy) return; busy = true;
    try {
      // 진행 중인 모험이 있으면 어디에서 출발해도 그 모험을 잇는다.
      const saved = resumable ? savedRun() : null;
      if (saved) o = saved.options;
      ui.showLoading(0.2, 'loading.world');
      await new Promise((r) => setTimeout(r, 30));                       // let the loading screen paint
      const seed = (o.seed && o.seed.trim()) || randomSeedString();
      last = { ...o, seed };
      const base = await buildWorld(seed, gallery ? 'gallery' : params.get('world'), o.characterId);
      const world = o.finale && (saved || canFinish(saveStore.meta)) ? finaleWorld(base) : base;
      ui.showLoading(0.7, 'loading.world');
      await new Promise((r) => setTimeout(r, 30));
      ui.unbindRun();
      home?.leave();
      keys.clear();
      stage.vfx.root.visible = stage.reticle.group.visible = true;
      const quickStart = params.get('run') === '1' || gallery;
      try {
        run = new Run(stage, world, { seed, characterId: o.characterId, difficulty: o.difficulty, chooseStarter: !quickStart }, keys,
          gallery ? { invincible: true, noSpawn: true } : dev ? { invincible: params.get('god') === '1', noSpawn: params.get('nospawn') === '1' } : undefined, saved);
      } catch (e) {
        if (!saved) throw e;
        console.error(e);
        settleRun(saved, '저장한 모험을 불러오지 못해 정산했습니다');
        goHome(false);
        return;
      }
      run.touch = touch?.input;
      owner = resumable; saveT = 0;
      audio?.setRun(run.sim);
      audio?.setMusicState('exploration', 0.2);
      run.onCore = reply => { keys.clear(); ui.askCore(reply); };
      run.onAutoDenied = (slot) => ui.hud.autoDenied(slot);
      aimFromCursor();   // the cursor may not move before the first cast
      await Promise.all(texturesPending);
      // Pre-compile every material in the scene (enemy types not spawned yet, VFX layers, props of the new world) while the
      // loading screen is up — first-use shader compilation was the worst remaining hitch (100–470 ms frames).
      ui.showLoading(0.85, 'loading.world');
      prepareTextures(engine.renderer);
      try { await engine.prepareScene(); } catch (err) { console.warn('[game] shader pre-warm failed', err); }
      await attachBot(run);
      if (saved) continueRun(saved.ticket); else beginRun(world.seed, o.difficulty, world.calamity.type !== 'echoCore');
      ui.bindRun(run.sim, world, { characterId: o.characterId, difficulty: o.difficulty, memo: saved?.memo });
      if (saved) { ui.setScreen('hud'); run.paused = false; if (!run.sim.pendingOffer) ui.pause(); }   // 준비할 틈을 준다
      else if (quickStart) { ui.setScreen('hud'); run.paused = false; }
      else if (guiding() && seed === FIRST_WORLD && o.difficulty === 0) ui.setScreen('starter', { journey: true });
      else ui.setScreen('briefing');
      if (DEV_TOOLS) Object.assign((window as any).__dev, { sim: run.sim, world, run });
    } catch (e) { console.error(e); ui.showError(e); } finally { busy = false; }
  };
  const goHome = (returning = true): void => {
    ui.unbindRun(); run = null; keys.clear();
    leaveRun();
    stage.view?.dispose(); stage.view = null; stage.world = null;
    stage.vfx.reset(0);
    stage.vfx.root.visible = stage.reticle.group.visible = false;
    stage.enemies.sync(EMPTY_ENEMIES); stage.pickups.sync(EMPTY_PICKUPS);
    home ??= new Sanctuary(engine, assets, stage.player);
    stage.playerImpact.reset();
    stage.playerImpact.redress(() => stage.player.dress(saveStore.meta.wardrobe.equipped));
    home.enter(returning && !needsPrologue());
    stage.weather.syncBase(); stage.weather.set('clear', 0, .25, true);
    audio?.setRun(null);
    audio?.setEnvironment({ timeOfDay: 'dusk', weather: 'clear', windStrength: .25 });
    audio?.setMusicState('title', 0);
    ui.setScreen(returning ? 'sanctuary' : 'title');
  };
  const applySettings = (s: Settings): void => {
    engine.configureGraphics(params.has('quality') ? graphicsMode(params.get('quality')) : s.graphics, s.resolutionScale);
    stage.player.light.visible = engine.q.maxLights > 0;
    // 효과음 슬라이더로 메뉴음과 환경음도 조절한다. 기본값 0.8에서 환경음은 기존 0.7을 유지한다.
    audio?.setVolumes({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume,
      ui: s.sfxVolume, ambience: s.sfxVolume * (0.7 / 0.8) });
    stage.shakeScale = s.screenShake; stage.flashScale = stage.bossFx.flashScale = s.flashReduction ? 0.3 : 1;
    setBindings(s.keys);
    ui.hud.slotKeys = BIND.slots.map((code, i) => touch ? String(i + 1) : keyLabel(code));
    ui.hud.dashKey = touch ? '대시' : keyLabel(BIND.dash[0]);
    ui.hud.interactKey = touch ? '터치' : keyLabel(BIND.interact[0]);
    ui.hud.refreshKeys();
  };

  const ui = new GameUI(uiRoot, {
    onOfferChoice: (key) => run?.sim.chooseOffer(key),
    onReroll: () => run?.sim.rerollOffer(),
    onBanish: (key) => run?.sim.banishOffer(key),
    onSkip: () => run?.sim.skipOffer(),
    onStartRun: (o) => { void startRun(o); },
    onBriefingDone: (id) => {
      if (!run?.sim.chooseStarter(id)) return;
      keys.clear();
      ui.setScreen('hud');
      run.paused = false;
    },
    currentQuality: () => engine.quality,
    onSettingsChanged: (s) => applySettings(s),
    onPause: (p) => {
      if (!run || run.ended) return;
      if (p && !run.paused) audio?.ui('pause');
      run.paused = p;
      if (p) { touch?.sync('off'); saveRun(); }
    },
    sanctuary: () => home!.prompt(),
    finishPrologue: () => home?.finishPrologue(),
    prologueAudio: (scene, elapsed, paused) => score?.update(scene, elapsed, paused),
    updateOutfit: () => {
      stage.playerImpact.redress(() => stage.player.dress(saveStore.meta.wardrobe.equipped));
      ui.hud.refreshPortrait();
    },
    previewOrnament: (id) => { if (home) home.preview = id; },
    onAbandon: () => { dropSave(); goHome(); },
    onRetrySameSeed: (seed) => { void startRun({ ...last, seed }); },
    onNewWorld: () => { void startRun({ ...last, finale: false, seed: undefined }); },
    onQuitToTitle: () => goHome(),
    onUiSound: (cue) => audio?.ui(cue),
  });
  const touch = touchDevice && !gallery ? new TouchControls(ui,
    () => run?.key(BIND.interact[0]),
    delta => {
      if (run) stage.rig.zoom(delta);
      else home?.zoom(delta);
    }) : null;
  document.documentElement.classList.toggle('touch-game', !!touch);
  if (!startup) ui.showLoading(0.05, 'loading.assets');
  startup?.step(10, '흩어진 기억을 모으는 중…');

  const assets = new Assets();
  const packs = [...WORLD_PACKS, ...ENEMY_PACKS, PLAYER_PACK]; let loaded = 0;
  // UI art (frames + painted spell icons) loads with the asset packs so nothing pops in later
  const audio = params.get('mute') === '1' ? null : new AudioDirector({ seed: 'arcane' });
  const packDone = () => {
    const fraction = ++loaded / (packs.length + 1);
    if (startup) startup.step(10 + 55 * fraction, '흩어진 기억을 모으는 중…');
    else ui.showLoading(.05 + .6 * fraction, 'loading.assets');
  };
  await Promise.all([...packs.map(p => assets.loadPack(p).then(packDone)), preloadUiArt().then(packDone), startup?.fonts]);
  startup?.step(70, '섬에 빛과 색을 입히는 중…');
  const score = audio ? new PrologueScore(audio) : null;
  const stage = new Stage(engine, assets, audio, params);
  const keys = new Set<string>();
  const kd = (e: KeyboardEvent) => {
    if (e.repeat || e.defaultPrevented) return;
    if (!run && ui.screen !== 'sanctuary') return;
    keys.add(e.code);
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (run) run.key(e.code); else home?.key(e.code);
  };
  const ku = (e: KeyboardEvent) => keys.delete(e.code);
  // 다른 창이나 탭으로 넘어가면 전투를 멈춘다. 카드 선택과 메뉴에서는 이미 멈춰 있다. 개발용 자동 실행은 계속 돌린다.
  const blur = () => {
    keys.clear();
    touch?.reset();
    if (run && !dev && !run.paused && !run.ended && !run.sim.pendingOffer && ui.screen === 'hud') ui.pause();
  };
  const rotate = () => {
    keys.clear();
    touch?.reset();
    if (portrait?.matches) ui.pause();
  };
  portrait?.addEventListener('change', rotate);
  const hidden = () => { if (document.hidden) { blur(); saveRun(); } };
  // 저장하지 못했을 때만 창을 닫기 전에 브라우저 확인 창을 띄운다.
  const unload = (e: BeforeUnloadEvent) => { if (!saveRun()) e.preventDefault(); };
  // 다른 탭에서 같은 모험을 이어가면 이 탭은 더는 저장본을 건드리지 않는다.
  const elsewhere = (e: StorageEvent) => { if (e.key?.endsWith(':run')) owner = false; };
  let wheelAcc = 0;
  const wheel = (e: WheelEvent) => {
    if (e.deltaY === 0) return;
    const code = e.deltaY < 0 ? 'WheelUp' : 'WheelDown';
    const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 300 : e.deltaY;   // lines / pages → pixels
    if (!run && ui.screen === 'sanctuary') {
      if (wheelBound(code)) home?.key(code);
      else home?.zoom(THREE.MathUtils.clamp(px / 100,-1,1)*2.5);
      return;
    }
    if (!run || run.paused || run.sim.pendingOffer) return;
    if (wheelBound(code)) {                       // one action per ~notch; touchpads send many small deltas
      if (Math.sign(px) !== Math.sign(wheelAcc)) wheelAcc = 0;
      wheelAcc += px; if (Math.abs(wheelAcc) >= 60) { wheelAcc = 0; run.wheel(code); }
    } else stage.rig.zoom(Math.max(-1, Math.min(1, px / 100)) * 2);
  };
  // mouse: cursor = aim point, buttons = spell slots (codes 'Mouse0' / 'Mouse2'); clicks on UI controls are left to the UI
  const onUi = (e: Event) => !!(e.target as HTMLElement | null)?.closest?.('button, input, select, a, [data-ui-click]');
  const cursor = { x: 0, y: 0, seen: false, overUi: false };
  const aimFromCursor = (): void => { if (run && cursor.seen) run.mouse = { x: (cursor.x / innerWidth) * 2 - 1, y: -(cursor.y / innerHeight) * 2 + 1 }; };
  // PC에서는 여러 마우스 버튼을 동시에 누르는 경우에도 버튼별 down/up을 받는다.
  const mouseEvents = touch ? ['pointermove', 'pointerdown', 'pointerup'] as const : ['mousemove', 'mousedown', 'mouseup'] as const;
  const isTouch = (e: MouseEvent) => 'pointerType' in e && e.pointerType === 'touch';
  const mm = (e: MouseEvent) => {
    if (isTouch(e)) return;
    cursor.overUi = onUi(e) || !!(e.target as Element)?.closest?.('[data-tip], .hud-map');
    run?.mouseMoved();
    cursor.x = e.clientX; cursor.y = e.clientY; cursor.seen = true; aimFromCursor();
    // a button released outside the window never sends mouseup: drop it as soon as the cursor reports it is up
    if (!(e.buttons & 1)) keys.delete('Mouse0'); if (!(e.buttons & 2)) keys.delete('Mouse2'); if (!(e.buttons & 4)) keys.delete('Mouse1');
  };
  const md = (e: MouseEvent) => {
    if (isTouch(e) || onUi(e)) return;
    const code = 'Mouse' + e.button;
    if (!run && ui.screen === 'sanctuary') { home?.key(code); return; }
    if (!run || run.paused || run.sim.pendingOffer) return;
    mm(e); keys.add(code); run.key(code); if (e.button !== 0) e.preventDefault();
  };
  const mu = (e: MouseEvent) => { if (!isTouch(e)) keys.delete('Mouse' + e.button); };
  const cm = (e: Event) => { if (!(e.target as HTMLElement | null)?.closest?.('input, textarea')) e.preventDefault(); };
  const leave = () => { cursor.seen = false; ui.hud.rx.clearGround(); };
  document.addEventListener('mouseleave', leave);
  document.addEventListener('visibilitychange', hidden);
  addEventListener('beforeunload', unload);
  addEventListener('storage', elsewhere);
  addEventListener(mouseEvents[0], mm); addEventListener(mouseEvents[1], md); addEventListener(mouseEvents[2], mu); addEventListener('contextmenu', cm);
  addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('blur', blur); addEventListener('wheel', wheel, { passive: true }); addEventListener('resize', aimFromCursor);

  const EMPTY_ENEMIES = { count: 0 } as SimApi['enemies']; const EMPTY_PICKUPS = { count: 0 } as SimApi['pickups'];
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
  if (DEV_TOOLS) (window as any).__dev = { engine, assets, stage, ui, audio, prof: PROF, rig: stage.rig, start: (o?: Partial<StartRunOptions>) => startRun({ ...last, ...o }), title: () => goHome(false) };
  // 테스트 설정 (F2 playtest panel): dev server + QA build only — the literal keeps the chunk out of the release build
  if (__DEV_TOOLS__ && !gallery) void import('../ui/playtest/panel').then((m) => m.installPlaytest({ ui, getRun: () => run }));
  // 마법 전시장 link on the title screen (dev / QA only; the gallery module owns it)
  if (__DEV_TOOLS__ && !gallery) void import('../ui/gallery/titleLink').then((m) => m.installTitleLink(ui));
  if (params.get('run') === '1' || gallery) await startRun({ seed: params.get('seed') ?? undefined, characterId: params.get('char') ?? DEFAULT_CHARACTER, difficulty: (+(params.get('diff') ?? 0) as 0 | 1 | 2) });
  else {
    startup?.step(82, '성역의 등불을 밝히는 중…');
    home = new Sanctuary(engine, assets, stage.player);
    // 성역 소품이 추가로 요청한 공유 재질도 기다려 임시 2×2 이미지로 GPU 메모리가 고정되지 않게 한다.
    await Promise.all([home.view.ready, ...texturesPending]);
    if (startup && audio) {
      startup.step(92, '정령의 소리를 조율하는 중…');
      // 선택 음향의 다운로드가 늦어져도 첫 진입은 막지 않는다.
      await Promise.race([audio.loading, new Promise(resolve => setTimeout(resolve, 1500))]);
    }
    startup?.step(98, '성역을 여는 중…');
    goHome(cloud.openAfterLogin);
    startup?.step(100, '준비 완료');
    if (cloud.openAfterLogin) ui.setScreen('rankings', { account:true }, true);
  }
  if (__DEV_TOOLS__ && gallery) {
    const { installGallery } = await import('../ui/gallery/gallery');
    galleryFrame = installGallery({ ui, vfx: stage.vfx, rig: stage.rig, getRun: () => run });
  }

  let wasAiming = false;
  return {
    suspendRender: () => ui.screen === 'prologue',
    choosingCard: () => !!run?.sim.pendingOffer,
    autoQualityActive: () => run ? ui.screen === 'hud' && !run.paused && !run.ended && !run.sim.pendingOffer : ui.screen === 'sanctuary',
    update(dt: number) {
      // 서장에서는 화면·믹서만 갱신한다. 끝난 프레임에는 성역 카메라를 되돌린 뒤 그린다.
      if (ui.screen === 'prologue') {
        audio?.update(dt);
        ui.update(dt);
        if (ui.screen !== 'prologue') home?.update(0, keys, false, false);
        return;
      }
      stage.vfx.applyQuality();
      stage.enemies.setDetail(engine.q.combatDetail);
      ui.damage.detail = engine.q.combatDetail;
      stage.player.light.visible = engine.q.maxLights > 0;
      const rig = stage.rig;
      // crosshair while aiming; normal pointer over menus / cards (buttons keep their own cursor)
      const aiming = !!run && !run.paused && !run.ended && !run.sim.pendingOffer;
      if (aiming !== wasAiming) { wasAiming = aiming; document.documentElement.classList.toggle('aiming', aiming); }
      if (run) {
        if (!inRunCam) { inRunCam = true; rig.maxDistance = 38; rig.distance = 23; rig.pitch = THREE.MathUtils.degToRad(42); rig.yaw = 0; const p = run.sim.player; rig.snap(p.x, p.y, p.z); }
        const events = run.update(dt, ui.hud.journeyPace);
        galleryFrame?.(events, dt);
        if (events.length) { const t0 = performance.now(); ui.handleEvents(events); PROF.ui += (performance.now() - t0) * 0.05; }
        const o = run.sim.pendingOffer;
        // 카드가 열릴 때마다, 그리고 30초마다 저장해 컴퓨터가 갑자기 꺼져도 조금만 되돌아가게 한다.
        if (run.ended) dropSave();
        else if (!run.paused && !o) saveT += dt;
        if (saveT > 30 || (o && !offerSaved)) saveRun();
        offerSaved = !!o;
        if (o && (auto || botCards)) { offerT += dt; if (offerT > 0.4) { if (botCards) botCards(run.sim); else run.sim.chooseOffer(o.cards[0].key); offerT = 0; } }
      } else {
        inRunCam = false;
        const stick = touch?.input;
        if (stick?.dash && ui.screen === 'sanctuary') home?.key(BIND.dash[0]);
        home?.update(dt, keys, ui.screen === 'title', ui.screen === 'sanctuary', stick);
        stick?.stepped();
      }
      if (hide.size) applyHide();
      let tp = performance.now();
      stage.view?.update(dt, run?.sim); stage.weather.update(dt);
      audio?.update(dt); tp = mark('misc', tp);
      const ground = aiming && run && cursor.seen && !cursor.overUi && ui.screen === 'hud' ? run.mouseGround : null;
      if (ground && run && !run.sim.pendingOffer) ui.hud.rx.groundAt(ground.x, ground.z, run.sim.fx, stage.vfx.reactionMarks, stage.vfx.time);
      else ui.hud.rx.clearGround();
      ui.update(dt); mark('ui', tp);
      touch?.sync(ui.screen === 'sanctuary' ? 'home' :
        run && ui.screen === 'hud' && !run.paused && !run.ended && !run.sim.pendingOffer && !ui.offer.isOpen ? 'combat' : 'off', run?.sim.player);
    },
    dispose() {
      document.removeEventListener('mouseleave', leave);
      document.removeEventListener('visibilitychange', hidden);
      removeEventListener('beforeunload', unload);
      removeEventListener('storage', elsewhere);
      removeEventListener(mouseEvents[0], mm); removeEventListener(mouseEvents[1], md); removeEventListener(mouseEvents[2], mu); removeEventListener('contextmenu', cm);
      portrait?.removeEventListener('change', rotate);
      removeEventListener('resize', aimFromCursor);
      touch?.reset();
      document.documentElement.classList.remove('touch-game');
      removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('blur', blur); removeEventListener('wheel', wheel);
      ui.dispose(); stage.playerImpact.dispose(); stage.view?.dispose(); home?.dispose();
    },
  };
}

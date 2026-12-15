// VfxSystem: owns every VFX layer, maps FxEntity.kind → pooled EntityVisual and SimEvents → one-shot handlers,
// and runs the budget manager. Usage per rendered frame (after the sim stepped):
//   vfx.setFocus(player.x, player.y, player.z);  vfx.sync(sim.fx, sim.drainEvents());  vfx.update(dt);
import * as THREE from 'three';
import type { FxEntity, SimEvent, EnemyStore } from '../sim/api';
import { sporePods } from './spells/miasma';
import type { Engine } from '../render/engine';
import { initVfxTextures, VU } from './core/textures';
import { Particles } from './core/particles';
import { Ribbons } from './core/ribbons';
import { MeshFx, MeshFxPool } from './core/meshfx';
import { Decals } from './core/decals';
import { LightPool } from './core/lights';
import { Screen, Feedback, DistortFx, type ShakeTarget } from './core/screen';
import { Budget } from './core/budget';
import { LightningBolt } from './core/lightning';
import { VRng } from './core/rng';
import { StatusMarks } from './core/marks';
import { PoiBeacons } from './core/poiBeacons';
import { StatusBands } from './core/statusBands';
import { REACT_GLOW } from '../render/enemies';
import type { WorldData } from '../world/types';
import type { EntityVisual, OneShotVisual } from './core/visual';

export type EventType = SimEvent['t'];
export type EventHandler<E extends SimEvent = SimEvent> = (sys: VfxSystem, ev: E) => void;

export interface VfxOptions {
  heightAt?: (x: number, z: number) => number;
  rig?: ShakeTarget | null;
}

interface LiveEntry { kind: string; v: EntityVisual; e: FxEntity | null; frame: number; }

export class VfxSystem {
  /** VFX clock (seconds). Drives every VFX shader (VU.uVfxTime). Deterministic: advanced only by update(dt). */
  time = 0;
  // 렌더링에 채택된 흔적만 기록한다. 충돌 판정이 없는 장식이므로 시뮬레이션과 분리한다.
  readonly reactionMarks = Array.from({ length: 6 }, () => ({ id: '', x: 0, z: 0, radius: 0, until: 0 }));
  readonly reactionMarkTimes = new Float64Array(6).fill(-Infinity);
  readonly reactionRecent = new Map<string, { time: number; x: number; z: number }>();
  readonly root = new THREE.Group();
  readonly budget = new Budget();
  readonly particles: Particles;
  readonly ribbons: Ribbons;
  readonly meshes = new MeshFxPool();
  readonly decals: Decals;
  readonly lights: LightPool;
  readonly screen: Screen;
  readonly feedback: Feedback;
  /** visual-only RNG for event handlers */
  readonly rng = new VRng(99);
  /** player / camera focus position (XP sparkle, level-up pillar, light scoring) */
  readonly focus = new THREE.Vector3();
  /** hovering hex / root / dazzle / irradiate marks (one instanced draw) */
  readonly marks = new StatusMarks();
  /** "this does something" beacons + emblems on functional POIs (one instanced draw) */
  readonly beacons = new PoiBeacons();
  /** ground band under statused enemies + ward shells of warded elites (one instanced draw each) */
  readonly bands = new StatusBands();
  private shownWorld: WorldData | null = null;
  private enemyStore: EnemyStore | null = null;
  private enemyAge = 99;

  private factories = new Map<string, () => EntityVisual>();
  private entityPools = new Map<string, EntityVisual[]>();
  private live = new Map<number, LiveEntry>();
  private entryPool: LiveEntry[] = [];
  private ending: Array<{ kind: string; v: EntityVisual }> = [];
  private handlers = new Map<string, EventHandler<any>>();
  private oneShotFactories = new Map<string, () => OneShotVisual>();
  private oneShotPools = new Map<string, OneShotVisual[]>();
  private oneShots: Array<{ kind: string; v: OneShotVisual }> = [];
  private bolts: LightningBolt[] = [];
  private frame = 0;
  private warmDistort: THREE.Mesh | null = null;
  private updates = 0;
  private warned = new Set<string>();
  private heightFn: (x: number, z: number) => number = () => 0;

  constructor(readonly engine: Engine, opts: VfxOptions = {}) {
    initVfxTextures();
    const q = engine.q.vfx;
    this.root.name = 'vfx';
    this.particles = new Particles(Math.round(32768 * q), Math.round(16384 * q), this.budget);
    this.particles.density = q;
    this.ribbons = new Ribbons(384, 96, this.budget);
    this.decals = new Decals(768, 384);
    this.lights = new LightPool(engine.q.maxLights, this.decals);
    this.screen = new Screen(engine.distortScene);
    this.screen.enabled = engine.q.distortion;
    this.applyQuality();
    // 왜곡 셰이더는 첫 전투 초반에 한 번만 미리 준비한다.
    if (engine.q.distortion) {
      const wg = new THREE.PlaneGeometry(1, 1); wg.setDrawRange(0, 0);
      this.warmDistort = new THREE.Mesh(wg, new DistortFx(this.screen).mesh.material); this.warmDistort.frustumCulled = false; this.warmDistort.name = 'vfx.warmDistort';
    }
    this.feedback = new Feedback(engine);
    this.feedback.rig = opts.rig ?? null;
    if (opts.heightAt) this.setHeightSource(opts.heightAt);
    this.root.add(this.decals.alpha.mesh, this.decals.add.mesh, this.meshes.group, this.particles.alpha.mesh, this.particles.add.mesh,
      this.ribbons.alpha.mesh, this.ribbons.add.mesh, this.lights.group, this.marks.mesh, this.beacons.mesh, this.bands.band, this.bands.shell);
    this.root.add(this.makeWarmGroup());
    engine.scene.add(this.root);
  }

  /** Always-visible, zero-draw-range meshes carrying the VFX materials whose real meshes are hidden until first use
   *  (FX-surface meshes add/alpha × double/front side, the alpha particle pages): renderer.compileAsync at run load only
   *  compiles visible objects, so without these the first cast of a mesh-based spell compiled its programs mid-fight.
   *  Zero draw range → nothing is rasterised; the cost is a few render-list entries. */
  private makeWarmGroup(): THREE.Group {
    const g = new THREE.Group(); g.name = 'vfx.warm';
    // the attribute SET matters for the program key (position / normal / uv like the real geometry), the draw range is empty
    const surf = new THREE.PlaneGeometry(1, 1); surf.setDrawRange(0, 0);
    const pts = new THREE.BufferGeometry(); pts.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3)); pts.setDrawRange(0, 0);
    for (const additive of [true, false]) for (const side of [THREE.DoubleSide, THREE.FrontSide]) {
      const fx = new MeshFx(this.meshes, additive);
      fx.mat.side = side; fx.mesh.geometry = surf; fx.mesh.visible = true; fx.mesh.frustumCulled = false;
      g.add(fx.mesh);
    }
    for (const pool of [this.particles.add, this.particles.alpha]) {
      const page = pool.mesh.children[0] as THREE.Mesh | undefined;
      if (page) { const m = new THREE.Mesh(pts, page.material); m.frustumCulled = false; g.add(m); }
    }
    return g;
  }

  setHeightSource(fn: (x: number, z: number) => number): void { this.heightFn = fn; this.decals.setHeightSource(fn); }
  /** ground height at (x, z) */
  ground(x: number, z: number): number { return this.heightFn(x, z); }
  private readonly groundFn = (x: number, z: number): number => this.heightFn(x, z);
  /** the enemy store of the last sync (null when none is being synced) */
  get enemies(): EnemyStore | null { return this.enemyAge <= 3 ? this.enemyStore : null; }
  private appliedQuality?: Engine['quality'];
  applyQuality(): void {
    const q = this.engine.q;
    if (this.appliedQuality === this.engine.quality) return;
    this.appliedQuality = this.engine.quality;
    const detail = q.combatDetail;
    this.lights.maxFake = detail === 'very-low' ? 8 : detail ? 16 : 48;
    this.meshes.budget = detail === 'very-low' ? 58 : detail ? 90 : 160;
    this.decals.add.setDetail(detail);
    this.particles.density = q.vfx;
    this.particles.add.setCapacity(Math.round(32768 * q.vfx));
    this.particles.alpha.setCapacity(Math.round(16384 * q.vfx));
    this.screen.enabled = q.distortion;
    this.lights.setCount(q.maxLights);
  }

  setFocus(x: number, y: number, z: number): void { this.focus.set(x, y, z); }

  // ---- registry ---------------------------------------------------------------------------------------------------
  /** Register a pooled visual for FxEntity.kind. The factory is called only when the pool is empty. */
  register(kind: string, factory: () => EntityVisual): void { this.factories.set(kind, factory); }
  /** Register a one-shot visual type (acquired with oneShot(kind)). */
  registerOneShot(kind: string, factory: () => OneShotVisual): void { this.oneShotFactories.set(kind, factory); }
  /** Handle a SimEvent type, optionally only for one `kind` (burst / chain / reaction events carry a kind).
   *  Lookup order: `${t}:${kind}` → `${t}:*`. For hit/kill events the key is `${t}:${element}`. */
  on<T extends EventType>(t: T, kind: string, fn: EventHandler<Extract<SimEvent, { t: T }>>): void { this.handlers.set(`${t}:${kind}`, fn); }
  hasEntity(kind: string): boolean { return this.factories.has(kind); }
  /** Visual used for FxEntity kinds without a registered factory (see spells/fallback.ts). */
  setFallback(factory: () => EntityVisual): void { this.fallback = factory; }
  private fallback: (() => EntityVisual) | null = null;
  listKinds(): string[] { return [...this.factories.keys()]; }
  /** Read-only (spell gallery): which visual a kind gets. fx = FxEntity kind; burst / chain / reaction = event kind.
   *  'bespoke' = registered for exactly this kind · 'fallback' = the shared '*' / fallback visual · 'none' = nothing. */
  visualOf(t: 'fx' | 'burst' | 'chain' | 'reaction', kind: string): 'bespoke' | 'fallback' | 'none' {
    if (t === 'fx') return this.factories.has(kind) ? 'bespoke' : this.fallback ? 'fallback' : 'none';
    return this.handlers.has(`${t}:${kind}`) ? 'bespoke' : this.handlers.has(`${t}:*`) ? 'fallback' : 'none';
  }

  /** Acquire a one-shot visual; set its public fields, then call start(). */
  oneShot<T extends OneShotVisual = OneShotVisual>(kind: string): T | null {
    const pool = this.oneShotPools.get(kind);
    let v = pool?.pop();
    if (!v) { const f = this.oneShotFactories.get(kind); if (!f) { this.warn('oneShot:' + kind); return null; } v = f(); v.sys = this; }
    this.oneShots.push({ kind, v });
    return v as T;
  }
  /** Pooled lightning bolt (auto-updated; returns to the pool when its life ends). */
  boltFromPool(): LightningBolt {
    for (const b of this.bolts) if (!b.alive && !b.reserved) { b.reserved = true; b.gen++; return b; }
    const b = new LightningBolt(this.ribbons); b.reserved = true; b.gen++; this.bolts.push(b); return b;
  }

  // ---- per frame --------------------------------------------------------------------------------------------------
  /** Create visuals for new entity ids, mark live ones, start the end phase for vanished ones, dispatch events. */
  sync(fx: readonly FxEntity[], events: readonly SimEvent[] = [], enemies: EnemyStore | null = null): void {
    const f = ++this.frame;
    this.enemyStore = enemies; this.enemyAge = 0;
    for (let i = 0; i < fx.length; i++) {
      const e = fx[i];
      let entry = this.live.get(e.id);
      if (!entry) {
        const v = this.acquire(e.kind);
        if (!v) continue;
        entry = this.entryPool.pop() ?? { kind: '', v, e: null, frame: 0 };
        entry.kind = e.kind; entry.v = v; entry.e = e; entry.frame = f;
        this.live.set(e.id, entry);
        v.init(e);
      }
      entry.e = e; entry.frame = f;
    }
    for (const [id, entry] of this.live) {
      if (entry.frame !== f) {
        this.live.delete(id);
        entry.v.end();
        this.ending.push({ kind: entry.kind, v: entry.v });
        entry.e = null; this.entryPool.push(entry);
      }
    }
    for (let i = 0; i < events.length; i++) this.dispatch(events[i]);
  }

  dispatch(ev: SimEvent): void {
    if (ev.t === 'poi') this.beacons.onPoi(ev.poi, ev.state);
    const kind = 'kind' in ev ? (ev as { kind: string }).kind : ev.t === 'hit' || ev.t === 'kill' ? ev.element : '';
    const h = this.handlers.get(`${ev.t}:${kind}`) ?? this.handlers.get(`${ev.t}:*`);
    if (h) h(this, ev);
  }

  update(dt: number): void {
    if (this.warmDistort && ++this.updates >= 3) { this.engine.distortScene.add(this.warmDistort); this.warmDistort = null; }
    this.time += dt;
    VU.uVfxTime.value = this.time;
    REACT_GLOW.now = this.time;   // reaction glow on enemy bodies (written by spells/reactions.ts)
    const now = this.time;
    this.particles.update(now);
    this.ribbons.update(now);
    this.decals.update(now);
    this.screen.update(now);
    this.decals.updateFocus(this.focus.x, this.focus.z);
    // live entity visuals
    for (const entry of this.live.values()) if (entry.e) entry.v.update(entry.e, dt);
    for (let i = this.ending.length - 1; i >= 0; i--) {
      const it = this.ending[i];
      if (it.v.tickEnd(dt)) { this.recycle(it.kind, it.v); this.ending[i] = this.ending[this.ending.length - 1]; this.ending.pop(); }
    }
    for (let i = this.oneShots.length - 1; i >= 0; i--) {
      const it = this.oneShots[i];
      if (it.v.finished || it.v.tick(dt)) {
        let pool = this.oneShotPools.get(it.kind); if (!pool) { pool = []; this.oneShotPools.set(it.kind, pool); }
        pool.push(it.v); this.oneShots[i] = this.oneShots[this.oneShots.length - 1]; this.oneShots.pop();
      }
    }
    for (const b of this.bolts) if (b.alive) { b.update(dt); if (!b.alive) b.reserved = false; }
    this.lights.update(dt, this.focus.x, this.focus.z);
    // status marks follow the store handed to the last sync (cleared when sync stops being called, e.g. on the title)
    const es = this.enemyAge++ <= 2 ? this.enemyStore : null;
    this.marks.update(es);
    if (es) sporePods(this, dt);
    this.bands.update(es, this.groundFn, dt);
    // the world on screen (WorldView publishes it on scene.userData.world): a new world resets the POI beacons
    const w = (this.engine.scene.userData.world as WorldData | undefined) ?? null;
    if (w !== this.shownWorld) { this.shownWorld = w; this.beacons.setWorld(w); }
    this.beacons.update();
    this.feedback.update(dt);
    this.budget.update(dt, this.particles.pressure(), this.ribbons.pressure(), this.meshes.used / this.meshes.budget);
    this.particles.flush(); this.ribbons.flush(); this.decals.flush();
  }

  /** Remove everything instantly and rewind the clock (Spell Lab seek / scene restart). */
  reset(time = 0): void {
    for (const m of this.reactionMarks) m.until = time;
    this.reactionMarkTimes.fill(-Infinity);
    this.reactionRecent.clear();
    REACT_GLOW.t.fill(-Infinity);
    REACT_GLOW.now = time;
    for (const entry of this.live.values()) { entry.v.release(); this.recycle(entry.kind, entry.v); }
    this.live.clear();
    for (const it of this.ending) { it.v.release(); this.recycle(it.kind, it.v); }
    this.ending.length = 0;
    for (const it of this.oneShots) { it.v.releaseLayers(); it.v.finished = true; const p = this.oneShotPools.get(it.kind) ?? []; p.push(it.v); this.oneShotPools.set(it.kind, p); }
    this.oneShots.length = 0;
    for (const b of this.bolts) { b.release(); b.reserved = false; }
    this.particles.clear(); this.ribbons.clear(); this.lights.clear(); this.decals.clear(); this.lights.dropFakes(); this.screen.clear();
    this.budget.reset();
    this.enemyStore = null; this.marks.update(null); this.bands.update(null, this.groundFn, 0);
    this.shownWorld = null;   // re-read the world (fresh POI states) on the next update
    this.time = time; VU.uVfxTime.value = time;
    this.particles.update(time); this.ribbons.update(time); this.decals.update(time);
    this.particles.flush(); this.ribbons.flush(); this.decals.flush();
    this.rng.seed(1); this.particles.rng.seed(2);
  }

  private acquire(kind: string): EntityVisual | null {
    const pool = this.entityPools.get(kind);
    const v = pool?.pop();
    if (v) return v;
    const f = this.factories.get(kind) ?? this.fallback;
    if (!f) { this.warn(kind); return null; }
    const nv = f(); nv.sys = this; return nv;
  }
  private recycle(kind: string, v: EntityVisual): void {
    let pool = this.entityPools.get(kind); if (!pool) { pool = []; this.entityPools.set(kind, pool); }
    pool.push(v);
  }
  private warn(kind: string): void { if (!this.warned.has(kind)) { this.warned.add(kind); console.warn('[vfx] no visual registered for', kind); } }

  stats(): { particles: number; particlesAlpha: number; ribbons: number; meshes: number; decals: number; lights: string; distort: number; visuals: number; stress: number } {
    return {
      particles: this.particles.add.liveCount(this.time), particlesAlpha: this.particles.alpha.liveCount(this.time),
      ribbons: this.ribbons.used, meshes: this.meshes.used, decals: this.decals.used,
      lights: `${this.lights.stats.real}/${this.lights.real.length} (+${this.lights.stats.fake} fake)`, distort: this.screen.count,
      visuals: this.live.size + this.ending.length + this.oneShots.length, stress: +this.budget.level.toFixed(2),
    };
  }
}

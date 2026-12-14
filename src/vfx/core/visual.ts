// Base classes for pooled spell visuals. A visual owns layer handles (meshes, ribbons, decals, lights, distortions,
// bolts) through the helpers below; release() frees them all, so a visual can never leak pool slots.
import type * as THREE from 'three';
import type { FxEntity } from '../../sim/api';
import type { ElementId } from '../../data/elements';
import type { VfxSystem } from '../system';
import { VRng } from './rng';
import { Emitter } from './particles';
import type { Threads } from './sculpt';
import type { MeshFx, SurfacePreset } from './meshfx';
import type { Ribbon } from './ribbons';
import type { Decal, DecalType } from './decals';
import type { VLight } from './lights';
import type { DistortFx } from './screen';
import type { LightningBolt } from './lightning';

/** Copy of the FxEntity fields a visual needs (kept after the sim entity disappears, for the end phase). */
export class FxState {
  id = 0; kind = ''; spellId = ''; elements: ElementId[] = []; level = 1; tier: 0 | 1 | 2 | 3 | 4 = 0;
  x = 0; y = 0; z = 0; dx = 0; dz = 1; radius = 1; length = 0; age = 0; life = Infinity; power = 1; phase = 0; seed = 0;
  thickness = 1;
  hostile = false; data = new Float32Array(64); dataLen = 0;
  /** world velocity estimated from position changes (m/s) */
  vx = 0; vz = 0; vy = 0;
  copy(e: FxEntity, dt: number): void {
    if (dt > 0 && this.id === e.id) { const k = 1 / dt; this.vx = (e.x - this.x) * k; this.vy = (e.y - this.y) * k; this.vz = (e.z - this.z) * k; }
    else { this.vx = this.vy = this.vz = 0; }
    this.id = e.id; this.kind = e.kind; this.spellId = e.spellId; this.elements = e.elements; this.level = e.level; this.tier = e.tier;
    this.x = e.x; this.y = e.y; this.z = e.z; this.dx = e.dx; this.dz = e.dz; this.radius = e.radius; this.length = e.length;
    this.age = e.age; this.life = e.life; this.power = e.power; this.phase = e.phase; this.seed = e.seed; this.thickness = e.thickness ?? 1; this.hostile = e.hostile;
    const n = e.data?.length ?? 0;
    if (n > this.data.length) this.data = new Float32Array(n);
    if (n) this.data.set(e.data);
    this.dataLen = n;
  }
}

/** Visual "grade": 0 = Lv1 … 1 = Lv5 for base spells; evolved / fused tiers add on top (see VFX_GUIDE.md). */
export function grade(level: number, tier: number): number {
  return Math.min(1, Math.max(0, (level - 1) / 4)) + (tier >= 3 ? 1 + (level - 1) * 0.35 : tier > 0 ? 0.6 + tier * 0.3 : 0);
}

export abstract class LayerOwner {
  sys!: VfxSystem;
  readonly rng = new VRng(1);
  readonly em = new Emitter();
  // handles + the generation they had when acquired (a handle recycled by its pool is never touched again)
  private _m: MeshFx[] = []; private _mg: number[] = [];
  private _r: Ribbon[] = []; private _rg: number[] = [];
  private _d: Decal[] = []; private _dg: number[] = [];
  private _l: VLight[] = []; private _lg: number[] = [];
  private _x: DistortFx[] = []; private _xg: number[] = [];
  private _b: LightningBolt[] = []; private _bg: number[] = [];

  /** Pooled FX-surface mesh. priority ≥ 2 meshes are optional: under budget stress an inert mesh is returned. */
  protected mesh(geo: THREE.BufferGeometry, preset: SurfacePreset, blend: 'add' | 'alpha' = 'add', priority: 0 | 1 | 2 | 3 = 1): MeshFx {
    const pool = this.sys.meshes;
    const m = (priority >= 2 && !this.sys.budget.allow(priority) ? pool.nullFx : pool.acquire(geo, blend)).apply(preset); this._m.push(m); this._mg.push(m.gen); return m;
  }
  protected threadMesh(pattern: Threads, priority: 1 | 2 | 3 = 2): MeshFx {
    const f = this.mesh(pattern.geometry(), pattern.surface, 'add', priority);
    f.seed = this.sys.time * 0.37;
    f.alpha = 0;
    return f;
  }
  protected ribbon(priority: 0 | 1 | 2 | 3 = 1, blend: 'add' | 'alpha' = 'add'): Ribbon {
    const r = this.sys.ribbons.alloc(priority, blend); r.spawn = this.sys.time; this._r.push(r); this._rg.push(r.gen); return r;
  }
  protected decal(type: DecalType): Decal { const d = this.sys.decals.alloc(type); d.spawn = this.sys.time; this._d.push(d); this._dg.push(d.gen); return d; }
  protected light(x: number, y: number, z: number, r: number, g: number, b: number, intensity: number, distance: number, attack = 0.15, priority = 1, flicker = 0): VLight {
    const l = this.sys.lights.hold(x, y, z, r, g, b, intensity, distance, attack, priority, flicker); this._l.push(l); this._lg.push(l.gen); return l;
  }
  protected haze(x: number, y: number, z: number, w: number, h: number, strength: number, priority: 0 | 1 | 2 | 3 = 2): DistortFx {
    const f = this.sys.budget.allow(priority) ? this.sys.screen.haze(x, y, z, w, h, strength) : this.sys.screen.nullFx; this._x.push(f); this._xg.push(f.gen); return f;
  }
  protected lens(x: number, y: number, z: number, r: number, strength: number, swirl: number, priority: 0 | 1 | 2 | 3 = 2): DistortFx {
    const f = this.sys.budget.allow(priority) ? this.sys.screen.lens(x, y, z, r, strength, swirl) : this.sys.screen.nullFx; this._x.push(f); this._xg.push(f.gen); return f;
  }
  protected bolt(): LightningBolt { const b = this.sys.boltFromPool(); this._b.push(b); this._bg.push(b.gen); return b; }

  /** Free every layer handle held by this visual (ribbons / persistent decals fade out over `fade` s if > 0). */
  releaseLayers(fade = 0): void {
    const now = this.sys.time;
    for (let i = 0; i < this._m.length; i++) if (this._m[i].gen === this._mg[i]) this._m[i].release();
    for (let i = 0; i < this._r.length; i++) {
      const r = this._r[i]; if (r.gen !== this._rg[i] || !r.active) continue;
      if (fade > 0) r.fadeAway(now, fade); else r.release();
    }
    for (let i = 0; i < this._d.length; i++) {
      const d = this._d[i]; if (d.gen !== this._dg[i] || !d.active || d.life < 1e8) continue;
      if (fade > 0) d.fadeAway(now, fade); else d.release();
    }
    for (let i = 0; i < this._l.length; i++) if (this._l[i].gen === this._lg[i]) this._l[i].release(fade > 0 ? fade : 0.2);
    for (let i = 0; i < this._x.length; i++) if (this._x[i].gen === this._xg[i]) this._x[i].release();
    for (let i = 0; i < this._b.length; i++) if (this._b[i].gen === this._bg[i]) this._b[i].release();
    this._m.length = this._r.length = this._d.length = this._l.length = this._x.length = this._b.length = 0;
    this._mg.length = this._rg.length = this._dg.length = this._lg.length = this._xg.length = this._bg.length = 0;
  }
}

/** Visual bound to a persistent FxEntity. Override onInit / onUpdate / onEnd; the base handles bookkeeping. */
export abstract class EntityVisual extends LayerOwner {
  readonly s = new FxState();
  age = 0; ending = false; endAge = 0; finished = false;
  /** seconds the dissipate phase lasts after the entity disappears */
  endDuration = 0.5;
  get endT(): number { return Math.min(1, this.endAge / this.endDuration); }

  init(e: FxEntity): void {
    this.s.id = -1; this.s.copy(e, 0);
    this.rng.seed(e.seed * 0.618 + e.id * 0.137);
    this.em.reset(); this.em.groundY = this.sys.ground(e.x, e.z);
    this.age = 0; this.ending = false; this.endAge = 0; this.finished = false;
    this.onInit(this.s);
  }
  update(e: FxEntity, dt: number): void { this.s.copy(e, dt); this.age += dt; this.onUpdate(this.s, dt); }
  end(): void { this.ending = true; this.endAge = 0; this.onEnd(this.s); }
  tickEnd(dt: number): boolean {
    this.endAge += dt; this.age += dt;
    this.onEndUpdate(this.s, dt, this.endT);
    if (this.endAge >= this.endDuration) { this.release(); return true; }
    return false;
  }
  release(): void { this.releaseLayers(); this.finished = true; }

  protected abstract onInit(s: FxState): void;
  protected abstract onUpdate(s: FxState, dt: number): void;
  protected onEnd(_s: FxState): void {}
  protected onEndUpdate(_s: FxState, _dt: number, _t: number): void {}
}

/** Fire-and-forget visual for SimEvents (explosions, deaths). Acquire via sys.oneShot(kind), set fields, start(). */
export abstract class OneShotVisual extends LayerOwner {
  x = 0; y = 0; z = 0; radius = 1; power = 1; level = 1; tier = 0; dx = 0; dz = 0; seed = 0; element: ElementId = 'fire';
  age = 0; duration = 1; finished = true;
  start(): void {
    this.age = 0; this.finished = false;
    this.rng.seed(this.seed + this.x * 0.013 + this.z * 0.029);
    this.em.reset(); this.em.groundY = this.sys.ground(this.x, this.z);
    this.onStart();
  }
  tick(dt: number): boolean {
    this.age += dt;
    this.onTick(dt, Math.min(1, this.age / this.duration));
    if (this.age >= this.duration) { this.releaseLayers(); this.finished = true; return true; }
    return false;
  }
  protected abstract onStart(): void;
  protected onTick(_dt: number, _t: number): void {}
}

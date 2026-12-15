// 서리 창 frostLances. FxEntity 'frostLances' = one piercing lance (x,y,z, dx/dz heading, radius = hit radius, level).
// Layers: MESH faceted shard body (alpha, icy ramp) + additive fresnel rim shell + inner glow core · RIBBON cold mist
// streak · PARTICLES mist puffs, snow sparkle · GROUND frost-creep decals laid along the path · LIGHT cold glow.
// End (entity removed = lance spent): shatter burst — shard sprites + snowflakes with gravity, flash, frost patch.
import { place, sculpt, strands } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, smooth } from './common';

const BODY: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.32, rampHi: 0.82, rampGain: 1.16, intensity: 1.16, dark: 0.86, alpha: 0.92,
  solid: 0.8, heatV: [0.64, 1.35],
  noiseA: [1, 2, 0, 0], chanA: 'cracks', noiseB: [1, 1, 0, 0], chanB: 'worley', mix: 0.2, distort: 0,
  erode: [-0.2, 0.1, 0.01, 0], fresnel: [2, 0.6, 0, 0], side: 'front',
};
const RIM: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.6, rampHi: 0.85, rampGain: 2, intensity: 1.12,
  noiseA: [2, 3, 0, -1.5], chanA: 'cracks', mix: 0, erode: [0.0, 0.25, 0.01, 0], fresnel: [2.5, 0.8, 0, 0.9], side: 'front',
};
const CORE: SurfacePreset = { ramp: RAMP.ice, rampLo: 0.8, rampHi: 0.95, intensity: 2.6, mix: 0, erode: [0, 0.3, 0.01, 0], fresnel: [1.2, 0, 0.8, 0], side: 'front' };

const MIST: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.4, 0.7], sizeEnd: 1.8, speed: [0.2, 0.8], drag: 2, gravity: 0.3, sprite: SPRG.smoke, spin: [0.2, 0.8], ramp: RAMP.ice, ramp0: 0.55, ramp1: 0.4, rampTex: 0.4, intensity: 0.9, alpha: [0.12, 0.2], additive: 0, fadeIn: 0.15, fadeOut: 0.3, priority: 2 };
const SNOW: PSpec = { life: [0.5, 1.0], size: [0.08, 0.16], speed: [0.3, 1.2], gravity: 1.2, drag: 1, sprite: SPR.star_4pt, spin: [1, 3], ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.7, intensity: [1.6, 2.4], turb: 0.2, turbFreq: 2, fadeOut: 0.5, ground: true, priority: 3 };
const SHARD: PSpec = { life: [0.5, 0.9], size: [0.22, 0.42], sizeEnd: 0.6, speed: [4, 9], gravity: 12, drag: 0.8, sprite: SPRG.ice, spin: [5, 12], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.75, rampTex: 0.5, intensity: [2.2, 3.2], fadeOut: 0.65, ground: true, priority: 1 };
const FLAKE: PSpec = { life: [0.6, 1.1], size: [0.18, 0.3], speed: [1.5, 4], gravity: 2, drag: 1.6, sprite: SPRG.snow, spin: [1, 3], ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.7, intensity: [1.6, 2.4], fadeOut: 0.5, ground: true, priority: 2 };
const BURST_FLASH: PSpec = { life: [0.1, 0.14], size: [1.2, 1.6], sizeEnd: 1.5, sprite: SPR.star_6pt, ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.7, intensity: [2, 2.6], fadeIn: 0.01, priority: 0 };
const BURST_MIST: PSpec = { ...MIST, life: [0.6, 1.0], size: [0.7, 1.1], speed: [1, 2.5], alpha: [0.2, 0.3] };

// 창 뒤에서 펼쳐지는 세 갈래의 얼음 날. 파편에는 생성하지 않는다.
const FLETCHING = strands(3, 20, 1.8, [0.87,2.35,2.9], [0.11,0.42,1.45], (i,u,w,p) => {
  const a = i*2*Math.PI/3+0.73*u, r = 0.08+0.36*Math.sin(Math.PI*u)+0.124*w;
  p.set(r*Math.cos(a), r*Math.sin(a), 0.51-u*(1.46+0.16*i));
});

export class FrostLanceVisual extends EntityVisual {
  private fins?: MeshFx;
  private rim?: MeshFx; private parts: MeshFx[] = [];
  private trail!: Ribbon; private lamp!: VLight;
  private lastFrost = 0; private sx = 0; private sz = 0; private len = 1.6; private lv = 0;
  private w = 1; private small = false;

  protected onInit(s: FxState): void {
    this.endDuration = 0.25;
    this.lv = clamp01((s.level - 1) / 4);
    this.len = 2.15 + this.lv * 0.65; this.w = 1.23 + this.lv * 0.38;
    // glacierLances (M2): thicker, heavier lance scaled by its capsule radius; iceShard: a small spinning shard
    this.small = s.kind === 'iceShard';
    if (this.small) { this.len = 0.9; this.w = 0.7; }
    else if (s.spellId === 'glacierLances') {
      this.w = Math.max(2.04, s.radius / 0.24); this.len = Math.max(3.4, (s.length || 2) * 1.65);
    } else if (s.radius >= 0.4) { this.w = 1.7; this.len = Math.max(2.6, (s.length || 2) * 1.35); }
    const glacial = s.spellId === 'glacierLances' && !this.small;
    this.fins = this.small || glacial ? undefined : this.threadMesh(FLETCHING);
    const crystal = glacial ? sculpt(Geo.shard(0.28, 8, 0.36), 'fluke') : Geo.shard(0.27, 6, 0.3);
    const detail = this.sys.engine.q.combatDetail;
    this.parts.length = 0;
    this.parts.push(this.mesh(crystal, BODY, 'alpha'));
    this.rim = this.small && detail ? undefined : this.mesh(crystal, RIM);
    if (this.rim) this.parts.push(this.rim);
    if (!detail || (!this.small && detail === 'low')) this.parts.push(this.mesh(Geo.shard(0.09, 4, 0.22), CORE));
    this.trail = this.ribbon(2);
    this.trail.tex = RibbonTex.Wind; this.trail.noise = 0.7; this.trail.scroll = 1.5; this.trail.uvScale = 0.5; this.trail.seed = this.rng.next();
    this.trail.halo = [0.15, 0.45, 1.1]; this.trail.core = [0.6, 1.2, 2.0]; this.trail.coreWidth = 0.15; this.trail.taper0 = 1; this.trail.taper1 = 0; this.trail.width = this.small ? 0.16 : 0.35 * Math.max(1, this.w * 0.8) + this.lv * 0.1; this.trail.alpha = 0.8;
    this.trail.tex = glacial ? RibbonTex.Prism : RibbonTex.Wind;
    this.trail.coreWidth = glacial ? 0.23 : 0.13;
    if (!glacial) this.trail.core = [0.23, 1.53, 2.54];
    this.lamp = this.light(s.x, s.y, s.z, 0.3, 0.6, 1, this.small ? 3 : 7 * Math.min(1.6, this.w), 4, 0.03, 3);
    this.lastFrost = 0; this.sx = s.x; this.sz = s.z;
  }
  protected onUpdate(s: FxState, dt: number): void {
    const yaw = Math.atan2(s.dx, s.dz), sc = this.len * smooth(0, 0.06, this.age), w = this.w;
    for (const m of this.parts) { m.mesh.position.set(s.x, s.y, s.z); m.mesh.rotation.set(0, yaw, this.age * 2); m.mesh.scale.set(w, w, sc); }
    this.rim?.mesh.scale.set(w * 1.06, w * 1.06, sc * 1.02);
    if (this.fins) {
      place(this.fins, s.x, s.y, s.z, w, w, yaw, 1.25, sc);
      this.fins.mesh.rotation.z = this.age*2;
    }
    this.trail.trailPush(s.x - s.dx * sc * 0.25, s.y, s.z - s.dz * sc * 0.25, 0.3, 16); this.trail.commit();
    this.lamp.set(s.x, s.y, s.z);
    const P = this.sys.particles, em = this.em;
    em.at(s.x - s.dx * 0.4, s.y, s.z - s.dz * 0.4); em.groundY = this.sys.ground(s.x, s.z); em.vx = s.vx * 0.08; em.vz = s.vz * 0.08; em.vy = 0;
    if (this.small) { P.point(SNOW, 10 * dt, em); return; }
    if (!this.small && this.sys.budget.allow(2)) {
      P.ring(SNOW, dt * 21, em, 0.31*w, 0.78, 0.15, -0.6, 0.04);
    }
    P.point(MIST, 9 * dt * Math.min(2, this.w), em);
    P.sphere(SNOW, 14 * dt * Math.min(2, this.w), em, 0.25 * this.w);
    // frost creep along the path every ~1.1 m
    const d = Math.hypot(s.x - this.sx, s.z - this.sz);
    // combat v3: 서리 창 is a rapid spell (~3 casts/s) — a sparse, short frost trail so the ground does not fill up
    const detail = this.sys.engine.q.combatDetail;
    if (d - this.lastFrost >= (detail === 'very-low' ? 6 : detail ? 4 : 2.6)) {
      this.lastFrost = d;
      const f = this.sys.decals.alloc(DecalType.Frost);
      f.x = s.x + this.rng.sym(0.15); f.z = s.z + this.rng.sym(0.15); f.hx = (0.45 + this.lv * 0.15) * Math.min(1.6, this.w); f.hz = 1.1 + this.lv * 0.2; f.rot = -yaw + this.rng.sym(0.3);
      const glacial = s.spellId === 'glacierLances';
      f.color = [0.22, 0.38, 0.6]; f.color2 = [0.15, 0.4, 0.9]; f.alpha = glacial ? 0.93 : 0.58;
      f.p0 = 0.85; f.seed = this.rng.next(); f.spawn = this.sys.time; f.fadeIn = 0.12; f.life = 1.3; f.fadeOut = 0.7; f.commit();
      if (glacial && !detail) {
        const fracture = this.sys.decals.alloc(DecalType.Cracks);
        fracture.x = f.x; fracture.z = f.z; fracture.size(1.7); fracture.cell = RAMP.ice;
        fracture.p0 = 1; fracture.color = [0.55, 1.1, 1.6]; fracture.spawn = this.sys.time;
        fracture.fadeIn = 0.13; fracture.life = 0.65; fracture.fadeOut = 0.38; fracture.commit();
      }
    }
  }
  protected override onEnd(s: FxState): void {
    for (const part of this.parts) part.release();
    this.fins?.release();
    this.trail.fadeAway(this.sys.time, 0.25);
    this.lamp.release(0.05);
    // shatter
    const sys = this.sys, P = sys.particles, em = this.em, lv = this.lv;
    em.at(s.x, s.y, s.z); em.vx = s.dx * 3; em.vz = s.dz * 3; em.vy = 0; em.groundY = sys.ground(s.x, s.z);
    if (this.small) { P.sphere(SHARD, 4, em, 0.1, 0.4); em.vx = em.vz = 0; P.sphere(BURST_MIST, 1, em, 0.2); return; }
    P.sphere(SHARD, 6 + 4 * lv, em, 0.2, 0.4);
    P.sphere(FLAKE, 4 + 3 * lv, em, 0.3, 0.3);
    em.vx = em.vz = 0;
    P.point(BURST_FLASH, 1, em); P.sphere(BURST_MIST, 2, em, 0.3);
    sys.lights.pulse(s.x, s.y + 0.4, s.z, 0.3, 0.6, 1, 12, 4, 0.01, 0.04, 0.2, 3);
    const fr = sys.decals.alloc(DecalType.Frost); fr.x = s.x; fr.z = s.z; fr.size(1.4 + lv * 0.5); fr.color = [0.22, 0.38, 0.6]; fr.color2 = [0.2, 0.5, 1.1]; fr.p0 = 0.9; fr.seed = this.rng.next(); fr.spawn = sys.time; fr.fadeIn = 0.15; fr.life = 1.6; fr.fadeOut = 0.8; fr.commit();
  }
}

class FrostLineVisual extends EntityVisual {
  private strip!: Decal;
  protected onInit(s: FxState): void {
    const d = this.strip = this.decal(DecalType.Frost);
    d.x = s.x + s.dx * s.length * 0.5; d.z = s.z + s.dz * s.length * 0.5;
    d.hx = s.radius; d.hz = s.length * 0.5 + s.radius; d.rot = Math.atan2(-s.dx, s.dz);
    d.color = [0.12, 0.31, 0.47]; d.color2 = [0.25, 0.62, 0.89]; d.seed = this.rng.next(); d.p0 = 1.2;
    this.onUpdate(s);
  }
  protected onUpdate(s: FxState): void { this.strip.alpha = 0.36 * s.power; this.strip.commit(); }
}

export function registerFrostLances(sys: VfxSystem): void {
  sys.register('frostLine', () => new FrostLineVisual());
  sys.register('frostLances', () => new FrostLanceVisual());
  // sim v1 names: 'frostLance' = one lance, 'glacierSpear' = the Lv5 spear (same look, the sim gives it a larger radius)
  sys.register('frostLance', () => new FrostLanceVisual());
  sys.register('glacierSpear', () => new FrostLanceVisual());
  sys.register('iceShard', () => new FrostLanceVisual());   // glacierLances statue shards (small mode)
}

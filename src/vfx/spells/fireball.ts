// 화염구 fireball. FxEntity 'fireball' = travelling orb (x,y,z moving, dx/dz heading, radius = explosion radius, level).
// SimEvent burst kind 'fireball' = explosion (radius = gameplay radius; power = level/5 by convention, ≥ 0.99 → Lv5 extras).
// Orb: MESH flame shell(s) + white-hot core · PARTICLES embers, flame licks, smoke trail · RIBBON flame trail · LIGHT.
// Explosion: core flash → expanding eroding fire shell(s) · shock ring decal + distortion ring · stretched sparks with
// gravity · lingering dark smoke · scorch decal · light pulse · shake/flash. Lv5: triple shell + burning ground patch.
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth } from './common';

const ORB_SHELL: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.35, rampHi: 0.92, rampGain: 1.8, intensity: 2.6,
  noiseA: [2, 1.5, 0.15, -1.4], chanA: 'perlin', noiseB: [3, 2, 0.3, -0.8], chanB: 'swirl', mix: 0.55, distort: 0.5,
  erode: [0.28, 0.22, 0.06, 0.2], fresnel: [1.6, 0.4, 0.2, 0.0],
};
const ORB_CORE: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.8, rampHi: 1, rampGain: 2, intensity: 6,
  noiseA: [3, 2, 0.4, -2], chanA: 'perlin', mix: 0.2, erode: [0.05, 0.3, 0.02, 0], fresnel: [1.5, 0, 0.7, 0],
};
const BLAST: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.15, rampHi: 0.95, rampGain: 1.6, intensity: 3.2,
  noiseA: [3, 2, 0.1, -0.7], chanA: 'perlin', noiseB: [2, 2, -0.1, -0.4], chanB: 'worley', mix: 0.7, distort: 0.6,
  erode: [0.2, 0.18, 0.08, 0.3], fresnel: [1.4, 0.3, 0.25, 0.0], displace: [0.18, 2, 0.6],
};
const BLAST_SMOKE: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.02, rampHi: 0.12, rampGain: 1, intensity: 0.6, dark: 0.85,
  noiseA: [3, 2, 0.05, -0.3], chanA: 'perlin', noiseB: [2, 2, 0.1, -0.2], chanB: 'swirl', mix: 0.7, distort: 0.5,
  erode: [0.3, 0.25, 0.05, 0], fresnel: [1.5, 0, 0.3, 0], displace: [0.25, 2, 0.3],
};
const FLASH: SurfacePreset = { ramp: RAMP.fire, rampLo: 0.96, rampHi: 1, intensity: 9, mix: 0, erode: [0, 0.2, 0.01, 0], fresnel: [1.3, 0, 0.8, 0], side: 'front' };

const TRAIL_EMBER: PSpec = { life: [0.35, 0.7], size: [0.08, 0.16], sizeEnd: 0.4, speed: [0.5, 2], gravity: 2, drag: 1.5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.fire, ramp0: 1, ramp1: 0.55, intensity: [4, 7], turb: 0.12, turbFreq: 2, priority: 2 };
const TRAIL_LICK: PSpec = { life: [0.18, 0.32], size: [0.5, 0.8], sizeEnd: 0.3, sprite: SPRG.flame, orient: Orient.Billboard, rot: [-0.4, 0.4], ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.45, rampTex: 0.7, intensity: [2.2, 3.2], fadeIn: 0.05, fadeOut: 0.3, priority: 1 };
const TRAIL_SMOKE: PSpec = { blend: 'alpha', life: [0.6, 1.0], size: [0.35, 0.6], sizeEnd: 2.2, sprite: SPRG.smoke, gravity: -1.2, drag: 1, ramp: RAMP.fire, ramp0: 0.12, ramp1: 0.04, intensity: 0.8, alpha: [0.25, 0.45], fadeIn: 0.1, fadeOut: 0.4, priority: 3 };

const SPARK: PSpec = { life: [0.5, 1.1], size: [0.07, 0.14], sizeEnd: 0.5, speed: [7, 16], gravity: 14, drag: 1.4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.045, ramp: RAMP.fire, ramp0: [0.9, 1], ramp1: 0.5, intensity: [5, 9], fadeOut: 0.6, ground: true, priority: 1 };
const BURST_FLAME: PSpec = { life: [0.3, 0.55], size: [1.0, 1.8], sizeEnd: 1.5, speed: [2, 5], drag: 3, gravity: -2, sprite: SPRG.flame, rot: [-0.6, 0.6], ramp: RAMP.fire, ramp0: [0.9, 1], ramp1: 0.3, rampTex: 0.8, intensity: [2.5, 3.5], fadeIn: 0.05, fadeOut: 0.35, priority: 1 };
const PUFF: PSpec = { blend: 'alpha', life: [1.6, 2.6], size: [1.2, 2], sizeEnd: [1.8, 2.6], speed: [1, 3], drag: 2.2, gravity: -0.9, sprite: SPRG.smoke, spin: [0.2, 0.7], ramp: RAMP.fire, ramp0: 0.14, ramp1: 0.03, rampTex: 0.6, intensity: 0.8, alpha: [0.5, 0.75], fadeIn: 0.12, fadeOut: 0.45, delay: [0.05, 0.2], priority: 2 };
const PATCH_FLAME: PSpec = { life: [0.4, 0.8], size: [0.6, 1.1], sizeEnd: 0.4, sprite: SPRG.flame, orient: Orient.Upright, speed: [1, 2], ramp: RAMP.fire, ramp0: [0.85, 0.95], ramp1: 0.3, rampTex: 0.7, intensity: [2, 3], fadeIn: 0.15, fadeOut: 0.5, priority: 2 };

export class FireballVisual extends EntityVisual {
  private shells: MeshFx[] = [];
  private core!: MeshFx;
  private trail!: Ribbon;
  private lamp!: VLight;
  private size = 0.45;
  private lv = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.35;
    this.lv = clamp01((s.level - 1) / 4);
    this.size = 0.42 + this.lv * 0.28;
    this.shells.length = 0;
    const n = this.lv >= 0.99 ? 3 : this.lv >= 0.5 ? 2 : 1;
    for (let i = 0; i < n; i++) { const m = this.mesh(Geo.sphere(32, 20), ORB_SHELL); m.seed = i * 3.7 + this.rng.next(); this.shells.push(m); }
    this.core = this.mesh(Geo.sphere(24, 16), ORB_CORE);
    this.trail = this.ribbon(1);
    this.trail.tex = RibbonTex.Flame; this.trail.noise = 0.9; this.trail.scroll = 2.5; this.trail.uvScale = 0.6; this.trail.seed = this.rng.next();
    this.trail.halo = [3.0, 0.9, 0.18]; this.trail.core = [5, 3.2, 1.2]; this.trail.coreWidth = 0.35; this.trail.taper0 = 1; this.trail.taper1 = 0; this.trail.width = this.size * 1.3;
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.5, 0.15, 30 + 20 * this.lv, 7, 0.05, 2, 0.4);
  }
  protected onUpdate(s: FxState, dt: number): void {
    const t = this.sys.time, sz = this.size * smooth(0, 0.08, this.age);
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i], k = 1 + i * 0.28;
      m.mesh.position.set(s.x, s.y, s.z);
      // teardrop: stretched backwards along the heading
      m.mesh.scale.set(sz * k, sz * k, sz * k * 1.35);
      m.mesh.rotation.set(0, Math.atan2(s.dx, s.dz), t * (3 + i));
      m.mesh.position.x -= s.dx * sz * 0.25 * k; m.mesh.position.z -= s.dz * sz * 0.25 * k;
    }
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(sz * 0.55);
    this.trail.trailPush(s.x, s.y, s.z, 0.25, 22); this.trail.commit();
    this.lamp.set(s.x, s.y, s.z);
    const P = this.sys.particles, em = this.em;
    em.at(s.x, s.y, s.z); em.vx = s.vx * 0.15; em.vy = 0; em.vz = s.vz * 0.15; em.groundY = this.sys.ground(s.x, s.z);
    em.size = 0.8 + this.lv * 0.6;
    P.sphere(TRAIL_EMBER, (40 + 40 * this.lv) * dt, em, sz * 0.8, 0.3);
    em.vx = s.vx * 0.5; em.vz = s.vz * 0.5;
    P.sphere(TRAIL_LICK, (36 + 20 * this.lv) * dt, em, sz * 0.3);
    em.vx = s.vx * 0.05; em.vz = s.vz * 0.05;
    P.point(TRAIL_SMOKE, 14 * dt, em);
    em.size = 1;
  }
  protected override onEnd(_s: FxState): void {
    for (const m of this.shells) m.release();
    this.core.release();
    this.shells.length = 0;
    this.trail.fadeAway(this.sys.time, 0.3);
    this.lamp.release(0.1);
  }
}

export class FireballExplosion extends OneShotVisual {
  private shells: MeshFx[] = [];
  private smoke!: MeshFx;
  private flash!: MeshFx;
  private lamp!: VLight;
  private patch: Decal | null = null;
  private big = false;

  protected onStart(): void {
    const R = this.radius, sys = this.sys, P = sys.particles, em = this.em, gy = em.groundY;
    this.big = this.power >= 0.99;
    const lvl = clamp01(this.power);
    this.duration = this.big ? 3.2 : 1.6;
    const y = Math.max(this.y, gy + 0.4);
    // meshes
    this.flash = this.mesh(Geo.sphere(24, 16), FLASH);
    this.flash.mesh.position.set(this.x, y, this.z);
    this.shells.length = 0;
    const n = this.big ? 3 : lvl >= 0.6 ? 2 : 1;
    for (let i = 0; i < n; i++) { const m = this.mesh(Geo.sphere(40, 24), BLAST); m.seed = this.rng.next() * 9; m.mesh.position.set(this.x, y, this.z); m.mesh.rotation.set(this.rng.next() * 6, this.rng.next() * 6, 0); this.shells.push(m); }
    this.smoke = this.mesh(Geo.sphere(32, 20), BLAST_SMOKE, 'alpha'); this.smoke.seed = this.rng.next() * 9; this.smoke.mesh.position.set(this.x, y, this.z);
    // ground
    const shock = this.decal(DecalType.Shock); shock.x = this.x; shock.z = this.z; shock.size(R * 1.25); shock.color = [3.2, 1.3, 0.35]; shock.p2 = 0.15; shock.p3 = 0.07; shock.life = 0.45; shock.commit();
    const scorch = this.decal(DecalType.Scorch); scorch.x = this.x; scorch.z = this.z; scorch.size(R * 0.85); scorch.rot = this.rng.next() * 6;
    scorch.color = [0.02, 0.012, 0.01]; scorch.color2 = [2.2, 0.6, 0.1]; scorch.p0 = 1; scorch.seed = this.rng.next(); scorch.fadeIn = 0.1; scorch.life = this.big ? 9 : 6; scorch.fadeOut = 2.5; scorch.commit();
    const glow = this.decal(DecalType.Glow); glow.x = this.x; glow.z = this.z; glow.size(R * 1.6); glow.color = [2.2, 0.8, 0.2]; glow.life = 0.7; glow.fadeOut = 0.6; glow.commit();
    if (this.big) {
      const p = this.decal(DecalType.Cracks); p.x = this.x; p.z = this.z; p.size(R * 0.8); p.cell = RAMP.fire; p.color = [3, 2.4, 1.8]; p.p0 = 1; p.seed = this.rng.next(); p.fadeIn = 0.3; p.life = 3.2; p.fadeOut = 1.2; p.commit();
      this.patch = p;
    } else this.patch = null;
    sys.screen.shock(this.x, gy, this.z, R * 1.6, 0.05, 0.45, 0.12);
    this.lamp = sys.lights.pulse(this.x, y + 0.8, this.z, 1, 0.5, 0.15, 160 + 120 * lvl, R * 4.5, 0.02, 0.06, 0.55, 1);
    // particles
    em.at(this.x, y, this.z); em.vx = em.vy = em.vz = 0;
    em.size = R / 2.5;
    P.sphere(SPARK, 40 + 80 * lvl, em, 0.3, 0.45);
    P.sphere(BURST_FLAME, 14 + 10 * lvl, em, R * 0.25, 0.25);
    P.sphere(PUFF, 6 + 6 * lvl, em, R * 0.35, 0.4);
    em.size = 1;
    sys.feedback.shake(0.1 + 0.1 * lvl);
    sys.feedback.flash(1, 0.55, 0.25, 0.05 + 0.04 * lvl);
  }
  protected override onTick(dt: number, t: number): void {
    const R = this.radius, a = this.age;
    // flash: 0 → 0.6R in 60 ms, gone by 180 ms
    const f = smooth(0, 0.06, a) * (1 - smooth(0.06, 0.18, a));
    this.flash.mesh.scale.setScalar(R * (0.2 + 0.45 * easeOut(a / 0.08)) + 0.01);
    this.flash.alpha = f;
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i], d = i * 0.06;
      const g = easeOut((a - d) / (0.32 + i * 0.08));
      m.mesh.scale.setScalar(Math.max(0.01, R * (0.25 + 0.8 * g) * (1 - i * 0.12)));
      m.erode = 0.15 + smooth(0.08 + d, 0.9 + d, a) * 0.85;
      m.intensity = 3.2 * (1 - smooth(0.2, 0.9, a) * 0.5);
      m.alpha = a < d ? 0 : 1;
    }
    const sg = easeOut(a / 0.6);
    this.smoke.mesh.scale.setScalar(R * (0.35 + 0.65 * sg));
    this.smoke.mesh.position.y += dt * 0.6;
    this.smoke.erode = 0.25 + smooth(0.25, 1.5, a) * 0.75;
    this.smoke.alpha = smooth(0.06, 0.25, a);
    if (this.big && this.patch && a < 2.6) {
      this.em.at(this.x, this.em.groundY + 0.1, this.z);
      this.sys.particles.disc(PATCH_FLAME, 22 * dt, this.em, R * 0.7);
    }
  }
}

export function registerFireball(sys: VfxSystem): void {
  sys.register('fireball', () => new FireballVisual());
  sys.registerOneShot('fireballExplosion', () => new FireballExplosion());
  sys.on('burst', 'fireball', (s, ev) => {
    const v = s.oneShot<FireballExplosion>('fireballExplosion'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

// 중력장 gravityWell. FxEntity 'gravityWell': phase 0 = thrown (singularity flies in an arc), phase 1 = active pull
// (radius = pull radius R, power ramps 0→1), entity removal = implosion.
// Layers: MESH dark core sphere (alpha) + pink fresnel event-horizon shell + tilted accretion disc/torus · PARTICLES
// debris spiralling inward (orbit mode, alpha rocks + pink sparks), inward dust streaks · GROUND eye sigil at R,
// glow ring at R, soft dark well · SCREEN gravitational lens (radial pull + swirl) · LIGHT magenta.
// Implosion: inward streaks from R → centre, core collapses, then a sharp shock ring decal + distortion + flash.
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

const CORE: SurfacePreset = { ramp: RAMP.gravity, rampLo: 0.0, rampHi: 0.06, intensity: 0.4, dark: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], fresnel: [2, 0, 0, 0], side: 'front' };
const HORIZON: SurfacePreset = {
  ramp: RAMP.gravity, rampLo: 0.55, rampHi: 1, rampGain: 1.6, intensity: 3.2,
  noiseA: [3, 2, 0.6, 0.1], chanA: 'swirl', mix: 0.3, erode: [0.05, 0.3, 0.02, 0], fresnel: [3, 1.0, 0, 1], side: 'front',
};
const DISC: SurfacePreset = {
  ramp: RAMP.gravity, rampLo: 0.3, rampHi: 0.98, rampGain: 2, intensity: 2.8,
  noiseA: [6, 1, -0.9, 0], chanA: 'streaks', noiseB: [3, 1, -0.4, 0.05], chanB: 'swirl', mix: 0.7, twist: -1.2, distort: 0.3,
  erode: [0.3, 0.2, 0.05, 0.25], fresnel: [1, 0, 0, 0], maskV: [0.0, 0.25, 0.6, 1.0],
};

const TORUS: SurfacePreset = { ...DISC, maskV: [-1, 0, 1, 2], intensity: 2.2, twist: 0, noiseA: [8, 1, -1.4, 0] };

const DEBRIS: PSpec = { blend: 'alpha', life: [1.0, 1.6], size: [0.3, 0.6], sizeEnd: 0.4, sprite: SPRG.rock, spin: [2, 6], ramp: RAMP.earth, ramp0: 0.22, ramp1: 0.12, rampTex: 0.6, intensity: 1, fadeIn: 0.15, fadeOut: 0.8, priority: 2 };
const SPARK: PSpec = { life: [0.8, 1.4], size: [0.08, 0.14], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.gravity, ramp0: 1, ramp1: 0.7, intensity: [4, 7], fadeIn: 0.1, fadeOut: 0.8, priority: 2 };
const DUST: PSpec = { blend: 'alpha', life: [1.0, 1.4], size: [1.0, 1.6], sizeEnd: 0.3, sprite: SPRG.smoke, spin: [1, 2], ramp: RAMP.gravity, ramp0: 0.2, ramp1: 0.05, rampTex: 0.5, intensity: 0.9, alpha: [0.25, 0.4], fadeIn: 0.3, fadeOut: 0.8, priority: 3 };
const STREAK_IN: PSpec = { life: [0.3, 0.36], size: [0.12, 0.2], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.06, ramp: RAMP.gravity, ramp0: 0.82, ramp1: 0.7, intensity: [2.5, 4], fadeIn: 0.2, fadeOut: 0.8, priority: 1 };
const POP: PSpec = { life: [0.15, 0.22], size: [2.4, 3], sizeEnd: 1.8, sprite: SPR.glow_ring_soft, ramp: RAMP.gravity, ramp0: 0.8, ramp1: 0.6, intensity: [1.6, 2], fadeIn: 0.01, priority: 0 };
const BURST_SPARK: PSpec = { life: [0.4, 0.8], size: [0.08, 0.14], speed: [8, 15], drag: 2.5, gravity: 4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.gravity, ramp0: 1, ramp1: 0.7, intensity: [5, 8], fadeOut: 0.6, ground: true, priority: 1 };

export class GravityWellVisual extends EntityVisual {
  private core!: MeshFx; private horizon!: MeshFx; private disc!: MeshFx; private torus!: MeshFx;
  private sigil!: Decal; private ring!: Decal; private well!: Decal; private grounds: Decal[] = [];
  private lamp!: VLight; private lensFx!: DistortFx;
  private act = 0; private lv = 0; private cx = 0; private cy = 0; private cz = 0; private imploded = false;

  protected onInit(s: FxState): void {
    this.endDuration = 0.75;
    this.lv = clamp01((s.level - 1) / 4); this.act = 0; this.imploded = false;
    this.core = this.mesh(Geo.sphere(32, 20), CORE, 'alpha');
    this.horizon = this.mesh(Geo.sphere(40, 24), HORIZON);
    this.disc = this.mesh(Geo.ring(0.3, 64, 4), DISC);
    this.torus = this.mesh(Geo.torus(0.05, 64, 8), TORUS);
    const R = s.radius;
    this.well = this.decal(DecalType.Shadow); this.well.size(R * 0.8); this.well.color = [0.01, 0.0, 0.02]; this.well.alpha = 0;
    this.ring = this.decal(DecalType.GlowRing); this.ring.size(R); this.ring.p2 = 0.04; this.ring.color = [2.2, 0.5, 1.8]; this.ring.alpha = 0;
    this.sigil = this.decal(DecalType.Sigil); this.sigil.size(R * 0.96); this.sigil.cell = 3; this.sigil.color = [2.4, 0.6, 2.0]; this.sigil.color2 = [0.5, 0.12, 0.6]; this.sigil.spin = 0.5; this.sigil.p0 = 0; this.sigil.p3 = 4; this.sigil.alpha = 0;
    this.grounds.length = 0; this.grounds.push(this.well, this.ring, this.sigil);
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.35, 0.9, 25, R * 2.5, 0.1, 1, 0.15);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.5, 1);
  }
  protected onUpdate(s: FxState, dt: number): void {
    this.cx = s.x; this.cy = s.y; this.cz = s.z;
    if (s.phase >= 1) this.act = Math.min(1, this.act + dt / 0.35);
    this.pose(s, dt, 1);
  }
  private pose(s: FxState, dt: number, live: number): void {
    const R = s.radius, a = this.act, t = this.sys.time, lv = this.lv;
    const cr = (0.35 + 0.35 * a + 0.15 * lv) * live;           // core radius
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(cr * 0.82 + 0.001);
    this.horizon.mesh.position.set(s.x, s.y, s.z); this.horizon.mesh.scale.setScalar(cr + 0.001);
    const dr = (cr * 2.8 + a * 0.6) * live;
    this.disc.mesh.position.set(s.x, s.y, s.z); this.disc.mesh.scale.set(dr, 1, dr); this.disc.mesh.rotation.set(0.38, t * 0.4, 0.12);
    this.disc.alpha = 0.4 + 0.6 * a;
    this.torus.mesh.position.set(s.x, s.y, s.z); this.torus.mesh.scale.set(dr * 0.75, dr * 0.75, dr * 0.75); this.torus.mesh.rotation.set(0.38, -t * 0.7, 0.12);
    const gy = this.sys.ground(s.x, s.z);
    for (const d of this.grounds) { d.x = s.x; d.z = s.z; }
    this.well.alpha = 0.85 * a * live; this.ring.alpha = a * live; this.sigil.alpha = 0.9 * a * live; this.sigil.p0 = a;
    for (const d of this.grounds) d.commit();
    this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = (25 + 60 * a) * live;
    this.lensFx.at(s.x, s.y, s.z); this.lensFx.u.uSize.value.set(R * 1.3, R * 1.3); this.lensFx.u.uStrength.value = (0.012 + 0.05 * a) * live;
    if (a > 0 && live > 0.5 && !this.ending) {
      const P = this.sys.particles, em = this.em;
      em.at(s.x, gy, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
      const k = a * dt * (1 + lv * 0.6);
      P.orbit(DEBRIS, 16 * k, em, R * 0.7, R * 1.05, [1.5, 2.6], [-R * 0.75, -R * 0.55], [0.6, 1.3], 0.2, 0.8);
      em.at(s.x, s.y - 0.4, s.z);
      P.orbit(SPARK, 40 * k, em, R * 0.4, R * 1.0, [2.5, 4], [-R * 0.85, -R * 0.6], [-0.2, 0.3], -0.6, 0.6);
      em.at(s.x, gy + 0.2, s.z);
      P.orbit(DUST, 8 * k, em, R * 0.8, R * 1.05, [0.8, 1.4], [-R * 0.8, -R * 0.6], [0.2, 0.6], 0, 0.3);
    }
  }
  protected override onEnd(s: FxState): void {
    // implosion begins: streaks rush inward from the rim
    const P = this.sys.particles, em = this.em, R = s.radius, n = 48 + 30 * this.lv;
    em.at(s.x, s.y, s.z); em.vx = em.vy = em.vz = 0;
    const cnt = P.count(n, 1);
    for (let i = 0; i < cnt; i++) {
      const th = this.rng.next() * TAU, ph = this.rng.range(-0.5, 0.9), r = R * this.rng.range(0.8, 1.1);
      const dx = Math.cos(th) * Math.cos(ph), dy = Math.sin(ph), dz = Math.sin(th) * Math.cos(ph);
      const life = 0.33, sp = r / life;
      P.spawn(STREAK_IN, em, s.x + dx * r, s.y + dy * r * 0.6, s.z + dz * r, -dx * sp, -dy * sp * 0.6, -dz * sp);
    }
    this.sys.feedback.shake(0.06);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void {
    const collapse = 1 - easeOut(t / 0.45);
    this.pose(s, dt, Math.max(0, collapse));
    if (!this.imploded && t >= 0.45) {
      this.imploded = true;
      const sys = this.sys, R = s.radius, P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z);
      const sh = sys.decals.alloc(DecalType.Shock); sh.x = s.x; sh.z = s.z; sh.size(R * 1.15); sh.color = [2.0, 0.35, 1.6]; sh.p2 = 0.05; sh.p3 = 0.04; sh.spawn = sys.time; sh.life = 0.4; sh.commit();
      const cr = sys.decals.alloc(DecalType.Cracks); cr.x = s.x; cr.z = s.z; cr.size(R * 0.55); cr.cell = RAMP.gravity; cr.color = [1.2, 0.8, 1.2]; cr.p0 = 1; cr.seed = this.rng.next(); cr.spawn = sys.time; cr.fadeIn = 0.05; cr.life = 1.6; cr.fadeOut = 1.2; cr.commit();
      sys.screen.shock(s.x, gy, s.z, R * 1.4, 0.06, 0.4, 0.08);
      sys.lights.pulse(s.x, s.y, s.z, 1, 0.3, 0.8, 60, R * 3, 0.01, 0.05, 0.35, 1);
      em.at(s.x, s.y, s.z); em.groundY = gy;
      P.point(POP, 1, em);
      P.sphere(BURST_SPARK, 30 + 20 * this.lv, em, 0.2, 0.1);
      sys.feedback.shake(0.16); sys.feedback.flash(1, 0.45, 0.9, 0.06);
    }
  }
}

export function registerGravityWell(sys: VfxSystem): void {
  sys.register('gravityWell', () => new GravityWellVisual());
}

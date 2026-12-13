// 중력장 gravityWell. FxEntity 'gravityWell': phase 0 = thrown (singularity flies in an arc), phase 1 = active pull
// (radius = pull radius R, power ramps 0→1), entity removal = implosion.
// Layers: MESH dark core sphere (alpha) + pink fresnel event-horizon shell + tilted accretion disc/torus · PARTICLES
// debris spiralling inward (orbit mode, alpha rocks + pink sparks), inward dust streaks · GROUND eye sigil at R,
// glow ring at R, soft dark well · SCREEN gravitational lens (radial pull + swirl) · LIGHT magenta.
// Implosion: inward streaks from R → centre, core collapses, then a sharp shock ring decal + distortion + flash.
// singularity 특이점 (spellId): the well grown up — a bigger, darker core (the bright horizon shell thins), a camera-facing
// photon ring around it, a darker ground well and stronger lensing.
//   'debrisShard' (base Lv3 fling, singularity orbit + Lv3 fling): a tumbling faceted rock shard (alpha earth body + faint
//   violet rim) with a faint violet trail; orbiting pieces crumble into chips when they vanish at the implosion.
//   burst 'gravityRepulse' (base Lv5, singularity Lv3): an OUTWARD wave — expanding pink-violet shock ring, outward
//   screen shock, a ring of dust thrown out.
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { RibbonTex, type Ribbon } from '../core/ribbons';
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
const PHOTON: PSpec = { life: [0.05, 0.07], size: [1, 1], sprite: SPR.glow_ring_soft, ramp: RAMP.gravity, ramp0: 0.86, ramp1: 0.8, intensity: [0.9, 1.0], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const BURST_SPARK: PSpec = { life: [0.4, 0.8], size: [0.08, 0.14], speed: [8, 15], drag: 2.5, gravity: 4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.gravity, ramp0: 1, ramp1: 0.7, intensity: [5, 8], fadeOut: 0.6, ground: true, priority: 1 };

const INFALL = strands(4,44,0.76,[0.22,0.05,0.28],[1.86,0.39,1.34],(i,u,w,p)=>{
  const r = 0.99-0.83*u;
  polar(p,i*TAU/4+3.8*u*u,r+0.027*w, u*u+0.028*w);
});
const POLAR_JETS = strands(8,36,1.4,[1.55,0.34,1.26],[0.43,0.32,2.1],(i,u,w,p)=>{
  const side = i%2 ? -1 : 1;
  polar(p,i*Math.PI/4+side*u*5,0.22+0.82*Math.pow(1-u,3)+w*0.053,side*(0.12+1.5*u));
});

export class GravityWellVisual extends EntityVisual {
  private infall!: MeshFx;
  private core!: MeshFx; private horizon!: MeshFx; private disc!: MeshFx; private torus!: MeshFx;
  private sigil!: Decal; private ring!: Decal; private well!: Decal; private grounds: Decal[] = [];
  private lamp!: VLight; private lensFx!: DistortFx;
  private act = 0; private lv = 0; private cx = 0; private cy = 0; private cz = 0; private imploded = false;
  private sing = false;

  protected onInit(s: FxState): void {
    this.endDuration = 0.75;
    this.sing = s.spellId === 'singularity';
    this.infall = this.threadMesh(this.sing ? POLAR_JETS : INFALL, 1);
    this.lv = this.sing ? 0.75 : clamp01((s.level - 1) / 4); this.act = 0; this.imploded = false;
    this.core = this.mesh(Geo.sphere(32, 20), CORE, 'alpha');
    this.horizon = this.mesh(Geo.sphere(40, 24), HORIZON);
    this.disc = this.mesh(sculpt(Geo.ring(0.3, 72, 12), 'orbit'), DISC);
    this.torus = this.mesh(Geo.torus(0.05, 64, 8), TORUS);
    const R = s.radius;
    this.well = this.decal(DecalType.Shadow); this.well.size(R * 0.8); this.well.color = [0.01, 0.0, 0.02]; this.well.alpha = 0;
    this.ring = this.decal(DecalType.GlowRing); this.ring.size(R); this.ring.p2 = 0.04; this.ring.color = [2.2, 0.5, 1.8]; this.ring.alpha = 0;
    this.sigil = this.decal(DecalType.Sigil); this.sigil.size(R * 0.96); this.sigil.cell = 3; this.sigil.color = [2.4, 0.6, 2.0]; this.sigil.color2 = [0.5, 0.12, 0.6]; this.sigil.spin = 0.5; this.sigil.p0 = 0; this.sigil.p3 = 4; this.sigil.alpha = 0;
    this.grounds.length = 0; this.grounds.push(this.well, this.ring, this.sigil);
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.35, 0.9, 25, R * 2.5, 0.1, 1, 0.15);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.5, 1);
    if (this.sing) {      // sustained for 4 s: a thin dim rim, faint web, dark core carries it
      this.horizon.intensity = 2.0; this.well.size(R * 0.95);
      this.ring.p2 = 0.016; this.ring.color = [0.9, 0.22, 0.75];
      this.sigil.color = [0.8, 0.2, 0.7]; this.sigil.color2 = [0.12, 0.03, 0.15];
    }
  }
  protected onUpdate(s: FxState, dt: number): void {
    this.cx = s.x; this.cy = s.y; this.cz = s.z;
    if (s.phase >= 1) this.act = Math.min(1, this.act + dt / 0.35);
    this.pose(s, dt, 1);
  }
  private pose(s: FxState, dt: number, live: number): void {
    const R = s.radius, a = this.act, t = this.sys.time, lv = this.lv;
    const sing = this.sing;
    // 위성 파편은 실제 궤도에 남겨 두고 주위의 광륜만 마지막 0.55초 동안 중심으로 접는다.
    const pinch = sing ? smooth(0, 0.55, 0.55 - (s.life - s.age)) : 0;
    const cr = (0.35 + 0.35 * a + 0.15 * lv) * live * (sing ? 1.72 - pinch * 0.79 : 0.9);
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(cr * (sing ? 0.93 : 0.82) + 0.001);
    this.horizon.mesh.position.set(s.x, s.y, s.z); this.horizon.mesh.scale.setScalar(cr + 0.001);
    const dr = (cr * 2.65 + a * 0.6) * live;
    const tilt = sing ? 0.74 + pinch * 0.55 : 0.32;
    this.disc.mesh.position.set(s.x, s.y, s.z);
    this.disc.mesh.scale.set(dr, 1, dr); this.disc.mesh.rotation.set(tilt, t * 0.6, 0.12);
    this.disc.alpha = (0.4 + 0.6 * a) * (sing ? 0.85 + pinch * 0.4 : 0.62);
    this.torus.alpha = sing ? 0.91 : 0.62;
    this.torus.mesh.position.set(s.x, s.y, s.z); this.torus.mesh.scale.setScalar(dr * 0.75);
    this.torus.mesh.rotation.set(sing ? -tilt : tilt, -t * 0.7, sing ? 0.7 : 0.12);
    const gy = this.sys.ground(s.x, s.z);
    place(this.infall, s.x,sing ? s.y : gy+0.1,s.z,sing ? dr*0.82 : R,sing ? cr*1.74 : s.y-gy,t*(sing ? -1.35 : -0.72),a*live*0.84);
    for (const d of this.grounds) { d.x = s.x; d.z = s.z; }
    this.well.alpha = (sing ? 0.95 : 0.61) * a * live;
    this.ring.alpha = (sing ? 0.39 : 0.25) * a * live;
    this.sigil.alpha = (sing ? 0.28 : 0.22) * a * live; this.sigil.p0 = a;
    for (const d of this.grounds) d.commit();
    this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = (sing ? 15 + 38 * a + 26 * pinch : 12 + 21 * a) * live;
    const lk = sing ? 1.05 + 0.5 * pinch : 0.54;
    this.lensFx.at(s.x, s.y, s.z); this.lensFx.u.uSize.value.set(R * 1.3, R * 1.3); this.lensFx.u.uStrength.value = (0.012 + 0.05 * a) * live * lk;
    if (sing && dt > 0 && live > 0.05) {                       // photon ring hugging the core (camera-facing)
      const em = this.em; em.at(s.x, s.y, s.z); em.vx = em.vy = em.vz = 0; em.size = cr * 2.7; em.intensity = 0.28 + 0.36 * a + 0.22 * pinch;
      this.sys.particles.point(PHOTON, 1, em); em.size = 1; em.intensity = 1;
    }
    if (a > 0 && live > 0.5 && !this.ending) {
      const P = this.sys.particles, em = this.em;
      em.at(s.x, gy, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
      const k = a * dt * (1 + lv * 0.6);
      P.orbit(DEBRIS, 16 * k, em, R * 0.7, R * 1.05, [1.5, 2.6], [-R * 0.75, -R * 0.55], [0.6, 1.3], 0.2, 0.8);
      em.at(s.x, s.y - 0.4, s.z);
      P.orbit(SPARK, 40 * k * (this.sing ? 1.05 : 0.53), em, R * 0.4, R * 1.0, [2.5, 4], [-R * 0.85, -R * 0.6], [-0.2, 0.3], -0.6, 0.6);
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

const DEBRIS_ROCK: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.18, rampHi: 0.58, rampGain: 1.0, intensity: 1.0, dark: 0.9, alpha: 1,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'worley', mix: 0.45,
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [2.2, 0.3, 0, 0], side: 'front',
};
const DEBRIS_RIM: SurfacePreset = {
  ramp: RAMP.gravity, rampLo: 0.6, rampHi: 0.9, rampGain: 1.4, intensity: 0.8,
  noiseA: [2, 2, 0.2, 0.3], chanA: 'perlin', mix: 0, erode: [-0.3, 0.1, 0.01, 0], fresnel: [2.6, 0.4, 0, 1], side: 'front',
};
const CHIP: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.1, 0.2], speed: [1.5, 4], gravity: 12, drag: 0.6, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.35, ramp1: 0.25, rampTex: 0.6, intensity: 0.9, fadeOut: 0.7, ground: true, priority: 2 };

/** A tumbling rock shard (orbiting a singularity, or flung out by an implosion). */
export class DebrisShardVisual extends EntityVisual {
  private rock!: MeshFx; private rim!: MeshFx; private trail!: Ribbon;
  private fade = 1; private ax = 0; private ay = 0; private az = 0; private px = 0; private pz = 0; private spd = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.15; this.fade = 1;
    this.ax = this.rng.range(2, 5); this.ay = this.rng.range(1, 3); this.az = this.rng.range(2, 4);
    this.rock = this.mesh(Geo.shard(0.58, 5, 0.45), DEBRIS_ROCK, 'alpha');
    this.rim = this.mesh(Geo.shard(0.58, 5, 0.45), DEBRIS_RIM, 'add', 2);
    this.rock.seed = this.rng.next() * 10; this.rim.seed = this.rock.seed;
    const t = this.trail = this.ribbon(2);
    t.tex = RibbonTex.Plain; t.noise = 0.5; t.scroll = 2; t.uvScale = 0.6; t.seed = this.rng.next();
    t.halo = [0.32, 0.07, 0.4]; t.core = [0.6, 0.25, 0.75]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0;
    this.px = s.x; this.pz = s.z; this.spd = 0;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    if (dt > 0) { const v = Math.hypot(s.x - this.px, s.z - this.pz) / dt; this.spd += (v - this.spd) * Math.min(1, dt * 10); }
    this.px = s.x; this.pz = s.z;
    const pw = clamp01(s.power + 0.3) * this.fade, a = this.age, sc = Math.max(0.45, s.radius * 2.2) * (0.4 + 0.6 * this.fade);
    const rm = this.rock.mesh, im = this.rim.mesh;
    rm.position.set(s.x, s.y, s.z); rm.rotation.set(a * this.ax, a * this.ay, a * this.az); rm.scale.set(sc, sc * 0.85, sc);
    im.position.copy(rm.position); im.quaternion.copy(rm.quaternion); im.scale.set(sc * 1.06, sc * 1.06, sc * 1.26);
    this.rock.alpha = this.fade; this.rim.alpha = 0;
    if (!this.ending) {
      const fast = this.spd > 9;
      const t = this.trail; t.trailPush(s.x, s.y, s.z, fast ? 0.12 : 0.3, 10); t.width = fast ? 0.12 : 0.1; t.alpha = (fast ? 0.7 : 0.45) * pw; t.commit();
    }
  }
  protected override onEnd(s: FxState): void {
    this.trail.fadeAway(this.sys.time, 0.15);
    const em = this.em; em.at(s.x, s.y, s.z); em.groundY = this.sys.ground(s.x, s.z); em.vx = em.vy = em.vz = 0;
    this.sys.particles.sphere(CHIP, 5, em, 0.2, 0.3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

const RING_DUST: PSpec = { ...DUST, life: [0.5, 0.8], size: [0.6, 1.0], sizeEnd: 2.2, speed: [7, 11], drag: 3, alpha: [0.22, 0.32], fadeIn: 0.05, ground: true, priority: 1 };
const OUT_STREAK: PSpec = { life: [0.25, 0.35], size: [0.12, 0.2], speed: [12, 18], drag: 2, sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.gravity, ramp0: 0.85, ramp1: 0.7, intensity: [2, 3], fadeOut: 0.6, priority: 1 };
function repulseWave(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles, em = REM;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  P.ring(RING_DUST, 22 + 2 * r, em, 0.8, 1, 0.1, 0);
  em.y = Math.max(y, gy + 0.8); P.ring(OUT_STREAK, 26, em, 0.5, 1, 0.05, 0);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [1.3, 0.25, 1.1]; sh.p2 = 0.1; sh.p3 = 0.06; sh.spawn = sys.time; sh.life = 0.45; sh.commit();
  sys.screen.shock(x, gy, z, r * 1.1, 0.05, 0.45, 0.1);
  sys.lights.pulse(x, gy + 1, z, 1, 0.3, 0.8, 30, r * 2, 0.01, 0.05, 0.35, 1);
  sys.feedback.shake(0.12);
}
const REM = new Emitter();

class WellTetherVisual extends EntityVisual {
  private tetherRibbons: Ribbon[] = [];
  protected onInit(s: FxState): void {
    this.tetherRibbons.length = 0;
    for (let k = 0; k < 2; k++) {
      const r = this.ribbon(1);
      r.tex = RibbonTex.Wind; r.noise = 0.82; r.scroll = k ? -2 : 2; r.uvScale = 0.4;
      r.halo = [0.38, 0.14, 0.64]; r.core = [0.85, 0.42, 1.25]; r.coreWidth = 0.18;
      r.width = 0.26; r.seed = this.rng.next(); this.tetherRibbons.push(r);
    }
    this.onUpdate(s);
  }
  protected onUpdate(s: FxState): void {
    for (let k = 0; k < 2; k++) {
      const r = this.tetherRibbons[k];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10, a = t * TAU + this.age * 3.2 + k * Math.PI;
        const w = Math.sin(t * Math.PI) * s.radius * 0.62;
        const x = s.x + s.dx * s.length * t + s.dz * w * Math.cos(a);
        const z = s.z + s.dz * s.length * t - s.dx * w * Math.cos(a);
        r.setPoint(i, x, this.sys.ground(x, z) + 0.94 + w * Math.sin(a), z);
      }
      r.n = 11; r.alpha = 0.85 * s.power; r.commit();
    }
  }
}

export function registerGravityWell(sys: VfxSystem): void {
  sys.register('wellTether', () => new WellTetherVisual());
  sys.on('burst', 'gravityImplode', (s, ev) => {
    const r = ev.radius, gy = s.ground(ev.x, ev.z);
    REM.reset(); REM.at(ev.x, gy + 0.7, ev.z); REM.groundY = gy;
    s.particles.orbit(OUT_STREAK, 18, REM, 0.68 * r, r, [0.5, 1.1], [-3.5 * r, -3 * r], [0, 0.4], 0, 0.3);
  });
  sys.register('gravityWell', () => new GravityWellVisual());
  sys.register('debrisShard', () => new DebrisShardVisual());
  sys.on('burst', 'gravityRepulse', (s, ev) => { if (ev.t === 'burst') repulseWave(s, ev.x, ev.y, ev.z, ev.radius); });
}

// 전자기 특이점 emSingularity (fusion lightning 70 / gravity 30; v2: sustained × point at the cursor).
//   'emSingularity': x,z core (y = ground + 1.2), radius = tether reach (8), length = discharge radius (3); phase 1 tethering
//   (3 s) · 2 yank (0.3 s) · 3 Magnetar (Lv3, 2 s) · 4 fade-out (0.35 s); data[0] = live tethers, data[1] = discharge
//   flash 1 → 0.
// Look: a SMALL dark core with a magenta-violet rim, two thin field rings spinning around it and tiny electric arcs
// crackling off its surface; on the ground a soft shadow and a faint violet ring at the discharge radius. Sustained
// budget: dim violet light, no screen flash until the discharge.
//   chain 'emTether' (every 0.25 s, pairs anchor → enemy; Lv2 enemy → enemy): thin TAUT electric lines (2-point
//   self-freeing ribbons, Electric texture — cheap uploads), each kept ~0.3 s, plus a spark running from the enemy
//   toward the anchor (the reel-in).
//   chain 'emSnap' (pairs): one short arc bolt each.
//   burst 'emDischarge': ONE strong flash — bright core flare, radial ground bolts, violet-white shock ring, scorch star,
//   screen shock, short strong light.
//   Magnetar (phase 3): the core swells a little, a gravitational lens and violet "iron filing" streaks drawn inward.
import { place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { RibbonTex } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, TAU } from './common';

const CORE: SurfacePreset = { ramp: RAMP.gravity, rampLo: 0.0, rampHi: 0.05, intensity: 0.4, dark: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'front' };
const RIM: SurfacePreset = {
  ramp: RAMP.gravity, rampLo: 0.6, rampHi: 0.95, rampGain: 1.5, intensity: 1.6,
  noiseA: [4, 2, 0.8, 0.2], chanA: 'swirl', mix: 0.3, erode: [0.0, 0.3, 0.02, 0], fresnel: [2.6, 0.8, 0, 1], side: 'front',
};
const FIELD: SurfacePreset = {
  ramp: RAMP.lightning, rampLo: 0.55, rampHi: 0.9, rampGain: 1.6, intensity: 1.1,
  noiseA: [8, 1, -2.5, 0], chanA: 'streaks', noiseB: [3, 1, -1, 0], chanB: 'perlin', mix: 0.6, erode: [0.25, 0.25, 0.04, 0.2],
};

const CORE_ARC: Partial<BoltStyle> = {
  width: 0.03, halo: [0.45, 0.22, 1.3], core: [1.4, 1.2, 2.2], outer: [0, 0, 0], outerWidth: 0, roughness: 0.3, forks: 1, forkLen: 0.4,
  rejitter: 0.04, segments: 3, arch: 0,
};
const SNAP: Partial<BoltStyle> = {
  width: 0.06, halo: [0.5, 0.25, 1.6], core: [1.8, 1.6, 2.8], outer: [0, 0, 0], outerWidth: 0, roughness: 0.2, forks: 1, forkLen: 0.3,
  rejitter: 0.04, segments: 4, arch: 0.3,
};
const RADIAL: Partial<BoltStyle> = {
  width: 0.08, halo: [0.6, 0.3, 2.0], core: [2.4, 2.1, 3.4], outer: [0.08, 0.04, 0.3], outerWidth: 0.4, roughness: 0.2, forks: 2, forkLen: 0.35,
  rejitter: 0.05, segments: 4, arch: 0.6,
};

const FILING: PSpec = {            // magnetar: violet streaks drawn into the core
  life: [0.5, 0.7], size: [0.08, 0.12], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.gravity, ramp0: [0.75, 0.85], ramp1: 0.6, intensity: [1.4, 2.0], fadeIn: 0.2, fadeOut: 0.6, priority: 2,
};
const GLINT: PSpec = { life: [0.1, 0.16], size: [0.12, 0.2], sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.lightning, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2.2], fadeOut: 0.5, priority: 3 };
const REEL: PSpec = {               // the reel-in: a spark running down the tether toward the anchor
  life: [0.25, 0.25], size: [0.07, 0.1], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.lightning, ramp0: 0.92, ramp1: 0.8, intensity: [2.0, 2.6], fadeIn: 0.1, fadeOut: 0.3, priority: 2,
};
const FLASH: PSpec = { life: [0.12, 0.16], size: [3.2, 3.6], sizeEnd: 1.4, sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.92, ramp1: 0.8, intensity: [2.4, 2.8], fadeIn: 0.01, priority: 0 };
const FLARE: PSpec = { life: [0.1, 0.14], size: [2.0, 2.4], sizeEnd: 1.6, sprite: SPR.lightning_flare, rot: [0, 6.28], ramp: RAMP.lightning, ramp0: 0.95, ramp1: 0.85, intensity: [2, 2.4], fadeIn: 0.01, priority: 0 };
const SPARK: PSpec = {
  life: [0.3, 0.6], size: [0.06, 0.1], speed: [6, 12], drag: 2.5, gravity: 5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.lightning, ramp0: [0.85, 0.95], ramp1: 0.7, intensity: [3, 4.5], fadeOut: 0.6, ground: true, priority: 1,
};

const FLUX = strands(7, 38, 1.47, [0.31,0.72,2.33], [1.2,0.13,1.45], (i,u,w,p)=>{
  const meridian = Math.PI*u, r = Math.sin(meridian)*(1.08+0.042*w);
  polar(p,i*TAU/7+0.28*Math.sin(meridian*2)+w*0.04,r,Math.cos(meridian)*(0.69+0.09*w));
});

export class EmSingularityVisual extends EntityVisual {
  private flux!: MeshFx;
  private core!: MeshFx; private rim!: MeshFx; private f0!: MeshFx; private f1!: MeshFx;
  private shadow!: Decal; private ring!: Decal; private lamp!: VLight; private lensFx!: DistortFx;
  private poles: MeshFx[] = [];
  private arcT = 0; private fade = 1; private spin = 0; private mag = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.arcT = 0; this.fade = 1; this.spin = this.rng.next() * TAU; this.mag = 0;
    this.core = this.mesh(Geo.sphere(24, 16), CORE, 'alpha');
    this.rim = this.mesh(Geo.sphere(24, 16), RIM);
    this.poles.length = 0;
    for (let j = 0; j < 4; j++) this.poles.push(this.mesh(Geo.shard(0.26, 5, 0.48), RIM, 'add', 2));
    this.f0 = this.mesh(Geo.torus(0.035, 48, 6), FIELD, 'add', 2);
    this.f1 = this.mesh(Geo.torus(0.035, 48, 6), FIELD, 'add', 2);
    this.rim.seed = this.rng.next() * 10; this.f0.seed = this.rng.next() * 10; this.f1.seed = this.rng.next() * 10;
    this.flux = this.threadMesh(FLUX, 1);
    this.shadow = this.decal(DecalType.Shadow); this.shadow.color = [0.01, 0.0, 0.02]; this.shadow.fadeIn = 0.2;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.025; this.ring.color = [0.45, 0.18, 0.95]; this.ring.fadeIn = 0.25;
    this.lamp = this.light(s.x, s.y, s.z, 0.6, 0.35, 1, 0, 6, 0.15, 2);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.5, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), pw = clamp01(s.power) * this.fade, t = this.age;
    const yank = s.phase === 2 ? 1 : 0, magT = s.phase === 3 ? 1 : 0, flash = s.dataLen > 1 ? s.data[1] : 0;
    this.mag += (magT - this.mag) * Math.min(1, dt * 4);
    const grow = easeOut(t / 0.25);
    const charge = Math.min(1, s.data[0] / 8);
    const cr = (0.5 + 0.14 * charge + 0.14 * this.mag - 0.2 * yank) * grow * (0.4 + 0.6 * pw);
    const height = s.y + 0.9 * grow;
    for (let j = 0; j < 4; j++) {
      const a = t * 1.3 + j * TAU / 4, pole = this.poles[j];
      const d = (1.55 + 1.3 * charge) * (1 - 0.72 * yank) * grow;
      pole.mesh.position.set(s.x + Math.sin(a) * d, height + Math.sin(2 * a) * 0.45, s.z + Math.cos(a) * d);
      pole.mesh.rotation.set(0.24, a, t * 2);
      pole.mesh.scale.setScalar(0.83 + 0.45 * charge);
      pole.alpha = pw * (1 - this.mag); pole.intensity = 2 + 1.2 * yank;
    }
    this.core.mesh.position.set(s.x, height, s.z); this.core.mesh.scale.setScalar(cr * 0.9 + 0.001);
    this.rim.mesh.position.set(s.x, height, s.z); this.rim.mesh.scale.setScalar(cr + 0.001);
    this.rim.intensity = 1.6 * (1 + 0.8 * yank + 1.5 * flash); this.rim.alpha = pw;
    this.spin += dt * (2.5 + 4 * yank);
    const fr = cr * 2.6;
    this.f0.mesh.position.set(s.x, height, s.z); this.f0.mesh.scale.setScalar(fr); this.f0.mesh.rotation.set(1.1, this.spin, 0.3);
    this.f1.mesh.position.set(s.x, height, s.z); this.f1.mesh.scale.setScalar(fr * 1.25); this.f1.mesh.rotation.set(-0.7, -this.spin * 0.8, 1.2);
    this.f0.alpha = 0.43 * pw; this.f1.alpha = 0.5 * pw;
    place(this.flux, s.x,height,s.z,fr*(1.24+charge*0.41-yank*0.65),fr,this.spin+t*1.8,pw*(0.52+charge*0.31+flash));
    const sh = this.shadow; sh.x = s.x; sh.z = s.z; sh.size(1.4 + this.mag); sh.alpha = 0.7 * pw; sh.commit();
    const rg = this.ring; rg.x = s.x; rg.z = s.z; rg.size(Math.max(1, s.length)); rg.alpha = (0.35 + 0.4 * yank) * pw; rg.commit();
    this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = (8 + 10 * yank + 6 * this.mag) * pw;
    this.lensFx.at(s.x, s.y, s.z); this.lensFx.u.uSize.value.set(3, 3); this.lensFx.u.uStrength.value = 0.035 * this.mag * pw;
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    // tiny arcs crackling off the core surface
    this.arcT -= dt;
    if (this.arcT <= 0) {
      this.arcT = this.rng.range(0.08, 0.16) * (yank ? 0.5 : 1);
      const a = this.rng.next() * TAU, b = this.rng.range(-0.8, 0.8), r1 = cr * 1.05, r2 = cr + this.rng.range(0.5, 1.1);
      const cx = Math.cos(a) * Math.cos(b), cy = Math.sin(b), cz = Math.sin(a) * Math.cos(b);
      sys.boltFromPool().strike(s.x + cx * r1, s.y + cy * r1, s.z + cz * r1, s.x + cx * r2, s.y + cy * r2, s.z + cz * r2, sys.time, 0.09, this.rng.next() * 100, CORE_ARC, 3);
      const em = this.em; em.at(s.x + cx * r2, s.y + cy * r2, s.z + cz * r2); em.vx = em.vy = em.vz = 0; sys.particles.point(GLINT, 1, em);
    }
    if (this.mag > 0.2) {
      const em = this.em; em.at(s.x, s.y, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
      sys.particles.orbit(FILING, 40 * dt * this.mag * pw, em, 2.0, 4.0, [1.5, 2.5], [-6, -4], [-0.8, 0.8], -0.4, 0.4);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

const em = new Emitter();
const TETHER_HALO: [number, number, number] = [0.42, 0.22, 1.25], TETHER_CORE: [number, number, number] = [1.2, 1.1, 2.0];
function tether(sys: VfxSystem, p: number[], power: number): void {
  const n = Math.min(16, Math.floor(p.length / 6)), now = sys.time;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const r = sys.ribbons.alloc(2, 'add');
    if (r.slot >= 0) {
      r.play(now, 0.3, 0.04, 0.1);
      r.tex = RibbonTex.Electric; r.noise = 0.9; r.scroll = 7; r.uvScale = 0.8; r.seed = sys.rng.next();
      r.halo = TETHER_HALO; r.core = TETHER_CORE; r.coreWidth = 0.35; r.width = 0.074 + 0.035 * power; r.taper0 = 1; r.taper1 = 1;
      r.setPoint(0, ax, ay, az); r.setPoint(1, bx, by, bz); r.n = 2; r.commit(); r.pool.autoFree(r);
    }
    // reel-in spark: enemy end → anchor
    em.reset(); em.at(bx, by, bz);
    sys.particles.spawn(REEL, em, bx, by, bz, (ax - bx) / 0.25, (ay - by) / 0.25, (az - bz) / 0.25);
  }
}
function snap(sys: VfxSystem, p: number[]): void {
  const n = Math.min(8, Math.floor(p.length / 6));
  for (let i = 0; i < n; i++) {
    const o = i * 6;
    sys.boltFromPool().strike(p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], sys.time, 0.16, sys.rng.next() * 100, SNAP, 2);
  }
}
function discharge(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.at(x, y, z); em.groundY = gy;
  P.point(FLASH, 1, em); P.point(FLARE, 1, em);
  P.sphere(SPARK, 36, em, 0.3, 0.3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + sys.rng.sym(0.25), rr = r * sys.rng.range(0.8, 1.05), x1 = x + Math.cos(a) * rr, z1 = z + Math.sin(a) * rr;
    sys.boltFromPool().strike(x, y, z, x1, sys.ground(x1, z1) + 0.05, z1, sys.time, 0.2, sys.rng.next() * 100, RADIAL, 1);
  }
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r * 1.2); sh.color = [1.1, 0.6, 2.2]; sh.p2 = 0.1; sh.p3 = 0.06; sh.spawn = sys.time; sh.life = 0.35; sh.commit();
  const cr = sys.decals.alloc(DecalType.Cracks); cr.x = x; cr.z = z; cr.size(r * 0.8); cr.cell = RAMP.lightning; cr.color = [0.9, 0.7, 1.6]; cr.p0 = 1; cr.seed = sys.rng.next();
  cr.spawn = sys.time; cr.fadeIn = 0.03; cr.life = 1.4; cr.fadeOut = 1.0; cr.commit();
  sys.screen.shock(x, gy, z, r * 1.5, 0.05, 0.35, 0.08);
  sys.lights.pulse(x, y, z, 0.6, 0.45, 1, 60, r * 3.5, 0.01, 0.04, 0.25, 0);
  sys.feedback.shake(0.18); sys.feedback.flash(0.7, 0.55, 1, 0.05);
}

export function registerEmSingularity(sys: VfxSystem): void {
  sys.register('emSingularity', () => new EmSingularityVisual());
  sys.on('chain', 'emTether', (s, ev) => { if (ev.t === 'chain') tether(s, ev.points, ev.power); });
  sys.on('chain', 'emSnap', (s, ev) => { if (ev.t === 'chain') snap(s, ev.points); });
  sys.on('burst', 'emDischarge', (s, ev) => { if (ev.t === 'burst') discharge(s, ev.x, ev.y, ev.z, ev.radius); });
}

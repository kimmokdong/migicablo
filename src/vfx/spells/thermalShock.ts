// 열충격 thermalShock (fusion fire 50 / ice 50; v2: tap × point at the cursor, fired every ~1.5 s). Identity = CONTRAST:
// cold first, heat second, both colours visible at once at the moment they meet.
//   'thermalShock': x,z centre, radius = phase radius (4–4.5); phase 0 cold (0.8 s) → 1 heat → 2 done; data[0] =
//   temperature −1 → +1; power 0 while a second cycle waits. Look: a frost bloom on the ground (Frost decal growing to
//   the radius) with an ice-blue ring AT the radius, cold mist, and the meteor's landing telegraph — an orange ring
//   closing in on the centre over the 0.8 s fall; fire cracks open through the frost as the temperature rises.
//   burst 'thermalCold': a quick bloom — ice shards skating outward low, a cold puff ring, an ice-blue shock ring.
//   'hellfireMeteor' (beh thermalMeteor): a compact glowing meteor falling 14 → 0 m onto the cast point, drawn coming in
//   along its tilt (dx,dz) so it lands exactly on x,z; short flame trail, sparks, a small light.
//   burst 'thermalHeat' (the landing): orange core flash + a few flames, WHITE steam billowing out, BLUE ice shards
//   thrown, an orange shock ring with a thin ice-blue ring inside it, a small scorch; short, low light.
//   burst 'thermalFracture' (per marked enemy, at its chest): blue shards + orange sparks + a puff of steam.
//   chain 'thermalShard' (pairs fracture → target): ice shards streaking along each pair, a frost glint where they land.
//   'meteorPit' (Lv2, ≤ 2): the hellfire pit look (low light) — registered in hellfire.ts.
// Fires often: no meshes except the meteor, light pulses short and low, every particle burst small.
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

const ICE_RING: [number, number, number] = [0.4, 0.78, 1.45], HOT_RING: [number, number, number] = [1.5, 0.55, 0.12];

const MIST: PSpec = {
  blend: 'alpha', life: [0.7, 1.1], size: [0.8, 1.3], sizeEnd: 1.8, speed: [0.1, 0.4], drag: 1, sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.7, rampTex: 0.4, intensity: 1, alpha: [0.14, 0.22], additive: 0.3, fadeIn: 0.2, fadeOut: 0.5, ground: true, priority: 3,
};
const SKATE: PSpec = {             // ice shards skating outward low (cold bloom)
  life: [0.3, 0.5], size: [0.12, 0.22], speed: [5, 9], drag: 3, gravity: 4, sprite: SPRG.ice, spin: [4, 10],
  ramp: RAMP.ice, ramp0: [0.85, 0.95], ramp1: 0.7, intensity: [1.5, 2.2], fadeOut: 0.5, ground: true, priority: 2,
};
const COLD_PUFF: PSpec = { ...MIST, life: [0.4, 0.6], size: [0.7, 1.0], sizeEnd: 2.0, speed: [3, 5], drag: 3, alpha: [0.2, 0.3], priority: 2 };
const SNOW: PSpec = { life: [0.6, 1.0], size: [0.07, 0.12], speed: [0.2, 0.6], gravity: -0.2, sprite: SPRG.snow, spin: [1, 3], ramp: RAMP.ice, ramp0: 0.92, ramp1: 0.8, intensity: [1.3, 1.8], fadeIn: 0.2, fadeOut: 0.5, priority: 3 };

const M_SPARK: PSpec = { life: [0.2, 0.35], size: [0.06, 0.1], speed: [0.5, 2], gravity: 2, sprite: SPR.ember, ramp: RAMP.fire, ramp0: [0.82, 0.95], ramp1: 0.5, intensity: [2.5, 3.5], fadeOut: 0.5, priority: 2 };
const M_GLOW: PSpec = { life: [0.05, 0.06], size: [1.2, 1.4], sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.85, ramp1: 0.8, intensity: [1.2, 1.4], fadeIn: 0.2, fadeOut: 0.5, priority: 1 };
const METEOR: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.62, rampHi: 1.0, rampGain: 1.6, intensity: 2.0,
  noiseA: [3, 2, 0.5, -2], chanA: 'perlin', noiseB: [2, 2, -0.3, -1], chanB: 'worley', mix: 0.5, distort: 0.4,
  erode: [-0.2, 0.2, 0.02, 0], fresnel: [1.5, 0.4, 0, 0], side: 'front',
};

const H_FLASH: PSpec = { life: [0.1, 0.14], size: [2.6, 3.0], sizeEnd: 1.4, sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.9, ramp1: 0.8, intensity: [1.8, 2.1], fadeIn: 0.01, priority: 0 };
const H_FLAME: PSpec = {
  blend: 'alpha', life: [0.3, 0.5], size: [0.8, 1.2], sizeEnd: 0.4, speed: [2, 4], drag: 2.5, gravity: -3, sprite: SPRG.flame, spin: [0.5, 1.5],
  ramp: RAMP.fire, ramp0: [0.7, 0.82], ramp1: 0.35, rampTex: 0.85, intensity: [1.5, 1.9], alpha: [0.75, 0.9], additive: 0.35, fadeOut: 0.5, priority: 1,
};
const STEAM: PSpec = {             // white steam: alpha, near-white — the meeting of fire and ice
  blend: 'alpha', life: [0.8, 1.3], size: [1.0, 1.5], sizeEnd: 2.6, speed: [2, 4.5], drag: 2.5, gravity: -1.2, sprite: SPRG.smoke, spin: [0.3, 0.9],
  ramp: RAMP.neutral, ramp0: [0.9, 0.97], ramp1: 0.85, rampTex: 0.35, intensity: 1.05, alpha: [0.4, 0.55], fadeIn: 0.04, fadeOut: 0.55, ground: true, priority: 1,
};
const SHARD: PSpec = {             // blue ice shards thrown out
  life: [0.5, 0.8], size: [0.28, 0.46], speed: [5, 10], drag: 1, gravity: 12, sprite: SPRG.ice, spin: [5, 12],
  ramp: RAMP.ice, ramp0: [0.7, 0.85], ramp1: 0.6, rampTex: 0.6, intensity: [2.2, 3.0], fadeOut: 0.5, ground: true, priority: 1,
};
const F_SPARK: PSpec = {
  life: [0.25, 0.45], size: [0.05, 0.09], speed: [3, 7], drag: 2, gravity: 8, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.fire, ramp0: [0.85, 0.95], ramp1: 0.55, intensity: [2.5, 3.5], fadeOut: 0.5, ground: true, priority: 2,
};
const STREAK: PSpec = {            // thermalShard: an ice shard streaking along a pair
  life: [0.2, 0.2], size: [0.1, 0.14], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.ice, ramp0: 0.92, ramp1: 0.8, intensity: [2, 2.6], fadeIn: 0.05, fadeOut: 0.3, priority: 2,
};
const LAND: PSpec = { life: [0.12, 0.16], size: [0.5, 0.6], sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2.0], delay: [0.18, 0.2], priority: 2 };

// 냉각 균열 위로 열이 번진 뒤 얼음 조각이 바깥으로 들린다.
const FISSURES = strands(15,15,1.08,[2.2,0.37,0.035],[0.24,1.24,2.08],(i,u,w,p)=>{
  const k = Math.sin(4.13*i), a = i*TAU/15+0.13*Math.sin(19*u+i)+w*(0.06-0.034*u);
  polar(p,a,(0.15+0.79*u)*(0.91+0.09*k),Math.pow(u,3)*(0.86+0.26*k)+0.047*w);
});

export class ThermalShockVisual extends EntityVisual {
  private fissures!: MeshFx;
  private frost!: Decal; private ring!: Decal; private tele!: Decal; private cracks!: Decal; private lamp!: VLight;
  private fade = 1; private hot = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.35; this.fade = 1; this.hot = 0;
    const R = s.radius;
    const f = this.frost = this.decal(DecalType.Frost); f.size(R); f.rot = this.rng.next() * TAU; f.color = [0.22, 0.38, 0.6]; f.color2 = [0.2, 0.5, 1.1]; f.seed = this.rng.next();
    const r = this.ring = this.decal(DecalType.GlowRing); r.size(R); r.p2 = 0.03;
    const t = this.tele = this.decal(DecalType.GlowRing); t.p2 = 0.12; t.color = HOT_RING;
    const c = this.cracks = this.decal(DecalType.Cracks); c.size(R * 0.8); c.cell = RAMP.fire; c.color = [2.1, 0.36, 0.07]; c.seed = this.rng.next();
    this.lamp = this.light(s.x, s.y + 1, s.z, 0.4, 0.7, 1, 0, R * 2, 0.05, 2);
    this.fissures = this.threadMesh(FISSURES, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, pw = clamp01(s.power) * this.fade, temp = s.dataLen > 0 ? s.data[0] : -1;
    if (s.phase >= 1) this.hot = Math.min(1, this.hot + dt / 0.12);
    const warm = clamp01((temp + 1) / 2), hot = this.hot, cold = 1 - hot;
    const f = this.frost; f.x = s.x; f.z = s.z; f.p0 = 0.95 * easeOut(this.age / 0.25); f.alpha = 0.9 * pw * (1 - 0.7 * hot); f.commit();
    const r = this.ring; r.x = s.x; r.z = s.z;
    for (let i = 0; i < 3; i++) r.color[i] = ICE_RING[i] + (HOT_RING[i] - ICE_RING[i]) * hot;
    r.alpha = (0.75 - 0.35 * hot) * pw; r.commit();
    // landing telegraph: an orange ring closing in on the centre while the meteor falls
    const t = this.tele, k = clamp01(this.age / 0.8);
    t.x = s.x; t.z = s.z; t.size(0.7 + (R * 0.55 - 0.7) * (1 - k)); t.alpha = (0.3 + 0.6 * k) * pw * cold; t.commit();
    const c = this.cracks; c.x = s.x; c.z = s.z; c.p0 = 0.2 + 0.8 * Math.max(warm, hot); c.alpha = (0.11 + 0.87 * warm) * pw * (1 - 0.5 * hot * (this.ending ? 1 : 0)); c.commit();
    this.lamp.set(s.x, sys.ground(s.x, s.z) + 1, s.z);
    place(this.fissures, s.x,sys.ground(s.x,s.z)+0.08,s.z,R,0.12+hot*1.21,s.seed,pw*(0.29+0.69*warm));
    const lp = this.lamp; lp.r = 0.4 + 0.6 * warm; lp.g = 0.7 - 0.35 * warm; lp.b = 1 - 0.9 * warm; this.lamp.intensity = (5 + 3 * warm) * pw * (1 - hot);
    if (dt <= 0 || pw < 0.05 || hot > 0.5) return;
    const P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.15, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
    P.disc(MIST, 2.5 * R * dt, em, R * 0.85);
    em.y = gy + 0.4; P.disc(SNOW, 3 * R * dt, em, R * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

export class ThermalMeteorVisual extends EntityVisual {
  private body!: MeshFx; private trail!: Ribbon; private lamp!: VLight; private k = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05;
    // meteorFall (M5b): the main meteor is much bigger, its F2 fragments a little bigger than thermalShock's
    this.k = s.spellId === 'meteorFall' ? (s.radius >= 3 ? 2.3 : 1.15) : 1;
    this.body = this.mesh(sculpt(Geo.sphere(24, 16), s.spellId === 'meteorFall' ? 'basalt' : 'molten'), METEOR); this.body.seed = this.rng.next() * 10;
    const t = this.trail = this.ribbon(1);
    t.tex = RibbonTex.Flame; t.noise = 0.7; t.scroll = 4; t.uvScale = 0.6; t.seed = this.rng.next();
    t.halo = [1.6, 0.3, 0.04]; t.core = [2.4, 1.1, 0.25]; t.coreWidth = 0.35; t.taper0 = 1; t.taper1 = 0; t.width = 0.32 * this.k;
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.45, 0.12, 0, 6, 0.05, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), h = Math.max(0, s.y - gy);
    const l = Math.hypot(s.dx, s.dz) || 1, ox = (s.dx / l) * h * 0.4, oz = (s.dz / l) * h * 0.4;   // comes in along its tilt
    const x = s.x - ox, y = gy + h, z = s.z - oz;
    const m = this.body.mesh; m.position.set(x, y, z); m.scale.setScalar(0.53 * this.k); m.rotation.set(this.age * 3, this.age * 2, 0);
    this.body.alpha = this.ending ? 0 : 1;
    if (!this.ending) { const t = this.trail; t.trailPush(x, y, z, 0.16, 10); t.alpha = 1; t.commit(); }
    this.lamp.set(x, y, z); this.lamp.intensity = this.ending ? 0 : 12;
    if (dt <= 0 || this.ending) return;
    const P = sys.particles, em = this.em;
    em.at(x, y, z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.size = this.k; P.point(M_GLOW, 1, em); em.size = 1; P.sphere(M_SPARK, 40 * this.k * dt, em, 0.25 * this.k, 0.3);
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.12); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}

const em = new Emitter();
function cold(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  P.ring(SKATE, 18, em, 0.4, 1, 0.15, 0.2);
  P.ring(COLD_PUFF, 8, em, 0.5, 1, 0.1, 0.1);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [0.4, 0.75, 1.4]; sh.p2 = 0.15; sh.p3 = 0.05; sh.spawn = sys.time; sh.life = 0.3; sh.commit();
}
function heat(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.5, z);
  P.point(H_FLASH, 1, em);
  P.sphere(H_FLAME, 9, em, 0.4, 0.4);
  em.y = gy + 0.3; P.ring(STEAM, 12, em, 0.6, 1, 0.35, 0.2);
  em.y = gy + 0.6; P.sphere(SHARD, 26, em, 0.3, 0.5);
  P.sphere(F_SPARK, 18, em, 0.3, 0.5);
  const a = sys.decals.alloc(DecalType.Shock); a.x = x; a.z = z; a.size(r * 0.85); a.color = [1.5, 0.5, 0.1]; a.p2 = 0.1; a.p3 = 0.07; a.spawn = sys.time; a.life = 0.35; a.commit();
  const b = sys.decals.alloc(DecalType.Shock); b.x = x; b.z = z; b.size(r * 0.55); b.color = [0.45, 0.8, 1.5]; b.p2 = 0.05; b.p3 = 0.04; b.spawn = sys.time; b.life = 0.3; b.commit();
  const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(1.6); sc.rot = sys.rng.next() * TAU; sc.color = [0.04, 0.02, 0.015]; sc.color2 = [1.2, 0.3, 0.05];
  sc.p0 = 1; sc.seed = sys.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.05; sc.life = 1.8; sc.fadeOut = 1.0; sc.commit();
  sys.lights.pulse(x, gy + 1, z, 1, 0.45, 0.15, 26, r * 1.6, 0.01, 0.04, 0.25, 1);
  sys.feedback.shake(0.12);
}
function fracture(sys: VfxSystem, x: number, y: number, z: number, power: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.6), z); em.size = 0.6;
  P.sphere(SHARD, 8 + 6 * power, em, 0.2, 0.4); em.size = 1;
  P.sphere(F_SPARK, 6, em, 0.15, 0.4);
  P.sphere(STEAM, 2, em, 0.2, 0.3);
}
function shards(sys: VfxSystem, p: number[]): void {
  const n = Math.min(12, Math.floor(p.length / 6)), P = sys.particles;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    em.reset(); em.at(ax, ay, az);
    P.spawn(STREAK, em, ax, ay, az, (bx - ax) / 0.2, (by - ay) / 0.2, (bz - az) / 0.2);
    em.at(bx, by, bz); P.point(LAND, 1, em);
  }
}

export function registerThermalShock(sys: VfxSystem): void {
  sys.register('thermalShock', () => new ThermalShockVisual());
  sys.register('hellfireMeteor', () => new ThermalMeteorVisual());
  sys.on('burst', 'thermalCold', (s, ev) => { if (ev.t === 'burst') cold(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'thermalHeat', (s, ev) => { if (ev.t === 'burst') heat(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'thermalFracture', (s, ev) => { if (ev.t === 'burst') fracture(s, ev.x, ev.y, ev.z, ev.power); });
  sys.on('chain', 'thermalShard', (s, ev) => { if (ev.t === 'chain') shards(s, ev.points); });
}

// 바람 칼날 galeBlades (casting model v2: sustained × none). For 6–7.5 s blades whirl around the player.
//   'galeStorm' (anchor): x,z = player, radius = whirl radius (hit radius), data[0] = spin angle (rad, +7 rad/s),
//                         data[1] = blade count; power envelope 0.2 s in / 0.3 s out.
//   'galeBlade' (visual only): x,z = blade position on the orbit (radius × 0.85), dx,dz = tangent, radius 0.6.
//   'cyclone'   (Lv5, where the storm ends): x,z roams, radius = hit radius, data[0] spin angle, ~3 s.
// Storm layers: MESH airy ring wall at the whirl radius (rim-weighted so the player in the middle stays clear) ·
// RIBBONS wind streak arcs circling at several heights · PARTICLES dust lifted off the ground and spun outward, wind
// streaks, a few leaves · GROUND glow ring at the radius · LIGHT dim mint. Blade layers: MESH crescent (additive) +
// RIBBON trail + sparkles. Enemies hit by the storm get an outward gust puff (wind hit events near a live storm).
// Cyclone: MESH funnel (additive streaks) + dusty skin (alpha) · PARTICLES orbiting dust / leaves · GROUND ring.
// eyeOfStorm 폭풍의 눈 (spellId): the storm grown up — its radius GROWS over its life (every layer reads s.radius each
// frame), more and wider wind arcs crowd the rim (dense rim), dust and streaks stay in the outer band, and a calm EYE
// around the player: a faint mint eye-wall ring at ~1.3 m with slow motes and nothing inside it.
//   'stormBlade' (new): thrown blade, x,z position (y 1), dx,dz flight, 14 m/s, radius 0.5, ~0.65 s. A THIN mint crescent
//   (smaller and slimmer than a galeBlade) with a short trail; 6–8 at once, so no lights and no particles per frame.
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
import type { SimEvent } from '../../sim/api';
import { hit as defaultHit } from './generic';
import { clamp01, easeOut, smooth, TAU } from './common';

const RING: SurfacePreset = {
  ramp: RAMP.wind, rampLo: 0.42, rampHi: 0.8, rampGain: 1.6, intensity: 1.0, dark: 0.45, alpha: 0.75,
  noiseA: [2, 3.2, -1.1, 0.05], chanA: 'swirl', noiseB: [3, 1.5, -0.6, 0], chanB: 'perlin', mix: 0.55, twist: 0.25, distort: 0.4,
  erode: [0.3, 0.22, 0.04, 0.15], fresnel: [1.3, 0.4, 0, 0.5], maskV: [0.0, 0.3, 0.55, 1.0],
};
const BLADE: SurfacePreset = {
  ramp: RAMP.wind, rampLo: 0.72, rampHi: 0.97, rampGain: 1.8, intensity: 1.35,
  noiseA: [3, 1, -2.5, 0], chanA: 'perlin', noiseB: [2, 1, -1, 0.2], chanB: 'swirl', mix: 0.3, distort: 0.2,
  erode: [-0.1, 0.35, 0.04, 0.2], maskV: [0.0, 0.25, 0.75, 1.0],
};
const FUNNEL: SurfacePreset = {
  ramp: RAMP.wind, rampLo: 0.42, rampHi: 0.85, rampGain: 1.6, intensity: 1.05, dark: 0.45, alpha: 0.8,
  noiseA: [3, 1.6, -1.4, -0.4], chanA: 'swirl', noiseB: [2, 1, -0.7, -0.2], chanB: 'perlin', mix: 0.5, twist: 0.6, distort: 0.4,
  erode: [0.27, 0.22, 0.04, 0.15], fresnel: [1.4, 0.3, 0, 0.5], maskV: [0.0, 0.08, 0.6, 1.0],
};
const FUNNEL_DUST: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.25, rampHi: 0.5, rampGain: 1.2, intensity: 0.9, dark: 0.55, alpha: 0.5,
  noiseA: [3, 1.2, -1.0, -0.3], chanA: 'perlin', noiseB: [2, 1, -0.5, -0.1], chanB: 'swirl', mix: 0.6, twist: 0.5, distort: 0.5,
  erode: [0.42, 0.22, 0.04, 0], fresnel: [1.2, 0, 0, 0.4], maskV: [0.0, 0.05, 0.35, 0.8],
};

const DUST: PSpec = {
  blend: 'alpha', life: [0.8, 1.3], size: [0.5, 1.0], sizeEnd: 2.0, sprite: SPRG.smoke, spin: [0.5, 1.5],
  ramp: RAMP.earth, ramp0: 0.48, ramp1: 0.38, rampTex: 0.5, intensity: 0.9, alpha: [0.22, 0.35], fadeIn: 0.2, fadeOut: 0.5, priority: 3,
};
const STREAK: PSpec = {
  life: [0.35, 0.55], size: [0.35, 0.6], sprite: SPRG.wind, orient: Orient.Stretch, stretch: 0.02,
  ramp: RAMP.wind, ramp0: [0.82, 0.92], ramp1: 0.7, intensity: [0.9, 1.4], fadeIn: 0.2, fadeOut: 0.5, priority: 2,
};
const LEAF: PSpec = {
  blend: 'alpha', life: [0.8, 1.2], size: [0.12, 0.2], sprite: SPR.leaf_petal, spin: [3, 7], ramp: RAMP.wind, ramp0: 0.6, ramp1: 0.5,
  intensity: 1.1, fadeIn: 0.1, fadeOut: 0.6, priority: 3,
};
const SPARK: PSpec = {
  life: [0.25, 0.4], size: [0.06, 0.1], speed: [0.2, 0.8], sprite: SPRG.sparkle, ramp: RAMP.wind, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2.4],
  fadeOut: 0.5, priority: 3,
};
const GUST: PSpec = {           // outward puff on an enemy the storm hits
  life: [0.3, 0.45], size: [0.45, 0.7], speed: [4, 7], drag: 3, sprite: SPRG.wind, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.wind, ramp0: 0.9, ramp1: 0.7, intensity: [1.2, 1.7], fadeOut: 0.5, priority: 2,
};
const GUST_DUST: PSpec = {
  blend: 'alpha', life: [0.5, 0.8], size: [0.6, 0.9], sizeEnd: 1.8, speed: [2, 4], drag: 3, sprite: SPRG.smoke, spin: [0.5, 1.5],
  ramp: RAMP.earth, ramp0: 0.5, ramp1: 0.4, rampTex: 0.5, intensity: 0.9, alpha: [0.25, 0.35], ground: true, priority: 3,
};
const BURST: PSpec = {
  life: [0.35, 0.5], size: [0.5, 0.8], speed: [6, 10], drag: 3.5, sprite: SPRG.wind, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.wind, ramp0: 0.92, ramp1: 0.7, intensity: [1.3, 1.8], fadeOut: 0.5, priority: 1,
};

/** live storms, for the gust hook */
const STORMS: GaleStormVisual[] = [];
const ARC_MAX = 11, ARC_PTS = 16;
const EYE_R = 1.3;
const EYE_MOTE: PSpec = {
  life: [0.9, 1.3], size: [0.05, 0.08], sprite: SPRG.sparkle, ramp: RAMP.wind, ramp0: 0.9, ramp1: 0.8, intensity: [1.2, 1.7],
  fadeIn: 0.25, fadeOut: 0.6, priority: 3,
};
const STORM_BLADE: SurfacePreset = { ...BLADE, intensity: 1.2, erode: [-0.05, 0.3, 0.04, 0.15] };

// 안쪽은 낮게 스치는 칼날, 폭풍의 눈은 외곽을 타고 치솟는 역방향 기류.
const JETSTREAM = strands(5, 30, 1.24, [0.13,0.63,0.55], [0.79,1.7,1.46], (i,u,w,p) => {
  const a = i*TAU/5 + 1.76*u, bell = Math.sin(Math.PI*u);
  polar(p,a,0.96-0.31*u+w*0.042*bell,0.1+0.48*bell+0.05*w);
});
const EYE_WALL = strands(8, 36, 0.81, [0.11,0.57,0.37], [0.52,1.56,1.48], (i,u,w,p) => {
  const a = i*TAU/8-2.46*u, h = u*u*(0.82+0.22*Math.sin(i*4));
  polar(p,a,0.54+0.43*u+0.03*w,0.07+h+0.087*w*Math.sin(Math.PI*u));
});

export class GaleStormVisual extends EntityVisual {
  private jetstream!: MeshFx;
  private ring!: MeshFx; private glow!: Decal; private gring!: Decal; private lamp!: VLight;
  private arcs: Ribbon[] = []; private arcR: number[] = []; private arcH: number[] = []; private arcPh: number[] = []; private arcSpan: number[] = []; private arcW: number[] = [];
  private lv = 0; private fade = 1; private spin = 0;
  private eye = false; private eyeRing: Decal | null = null;
  cx = 0; cz = 0; R = 1; act = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.5;
    this.eye = s.spellId === 'eyeOfStorm';
    this.jetstream = this.threadMesh(this.eye ? EYE_WALL : JETSTREAM, 1);
    this.lv = this.eye ? 1 : clamp01((s.level - 1) / 4); this.fade = 1; this.spin = s.dataLen > 0 ? s.data[0] : 0;
    this.ring = this.mesh(Geo.beam(48, 6), RING, 'alpha');   // alpha: the teal film also reads over bright ground
    this.ring.seed = this.rng.next() * 10;
    this.gring = this.decal(DecalType.GlowRing); this.gring.p2 = 0.035; this.gring.color = [0.45, 0.85, 0.7]; this.gring.fadeIn = 0.2;
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.06, 0.16, 0.12]; this.glow.fadeIn = 0.2;
    this.lamp = this.light(s.x, s.y + 1, s.z, 0.6, 1, 0.85, 0, s.radius * 2.2, 0.2, 2);
    this.eyeRing = null;
    if (this.eye) { const e = this.eyeRing = this.decal(DecalType.GlowRing); e.p2 = 0.06; e.color = [0.35, 0.75, 0.6]; e.fadeIn = 0.3; }
    const n = this.eye ? 11 : 5 + Math.round(3 * this.lv);
    this.arcs.length = this.arcR.length = this.arcH.length = this.arcPh.length = this.arcSpan.length = this.arcW.length = 0;
    for (let i = 0; i < Math.min(ARC_MAX, n); i++) {
      const r = this.ribbon(2);
      r.tex = RibbonTex.Wind; r.noise = 0.8; r.scroll = 2.5; r.uvScale = 0.6; r.seed = this.rng.next(); r.tipSoft = 0.1;
      r.halo = [0.3, 0.8, 0.6]; r.core = [0.65, 1.0, 0.9]; r.coreWidth = 0.25; r.taper0 = 1; r.taper1 = 0.1;
      this.arcs.push(r);
      this.arcR.push(this.eye ? this.rng.range(0.81, 1.03) : this.rng.range(0.6, 1.02)); this.arcH.push(this.rng.range(0.25, this.eye ? 2.75 : 1.22)); this.arcPh.push((i / n) * TAU + this.rng.sym(0.4));
      this.arcSpan.push(this.rng.range(1.2, 2.2)); this.arcW.push(this.rng.range(0.09, 0.17));
    }
    STORMS.push(this);
    // opening gust
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.8, s.z); em.groundY = gy;
    P.ring(BURST, 18 + 10 * this.lv, em, 0.8, 1, 0.1, 0.6);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void {
    if (s.dataLen > 0) this.spin = s.data[0];
    this.pose(s, dt);
  }

  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, lv = this.lv, gy = sys.ground(s.x, s.z);
    const pw = clamp01(s.power) * this.fade;
    const grow = this.ending ? 1 + 0.35 * easeOut(this.endT) : 0.6 + 0.4 * easeOut(this.age / 0.3);
    this.cx = s.x; this.cz = s.z; this.R = R; this.act = pw;
    const H = 1.5 + 0.3 * lv;
    this.ring.mesh.position.set(s.x, gy + 0.05, s.z);
    this.ring.mesh.scale.set(R * 0.97 * grow, H, R * 0.97 * grow);
    this.ring.mesh.rotation.set(0, -this.spin * 0.25, 0);
    this.ring.alpha = 0.75 * pw;
    place(this.jetstream, s.x, gy+0.09, s.z, R*grow, this.eye ? H*1.72 : H, this.spin*(this.eye ? 0.65 : -0.72), pw*0.82);
    const gr = this.gring; gr.x = s.x; gr.z = s.z; gr.size(R * grow); gr.alpha = 0.6 * pw; gr.commit();
    const gl = this.glow; gl.x = s.x; gl.z = s.z; gl.size(R * 1.1 * grow); gl.alpha = 0.5 * pw; gl.commit();
    this.lamp.set(s.x, gy + 1.2, s.z); this.lamp.intensity = 7 * pw;
    const er = this.eyeRing;
    if (er) { er.x = s.x; er.z = s.z; er.size(EYE_R * grow); er.alpha = (0.54 + 0.14 * Math.sin(this.age * 3)) * pw; er.commit(); }
    // wind arcs: heads lead in the spin direction (the blades' orbit angle increases)
    const spin = this.spin;
    for (let i = 0; i < this.arcs.length; i++) {
      const r = this.arcs[i], rad = R * this.arcR[i] * grow, h = gy + this.arcH[i] + 0.12 * Math.sin(this.age * 2.7 + i);
      const a0 = spin * (0.85 + 0.1 * (i & 1)) + this.arcPh[i], span = this.arcSpan[i];
      for (let k = 0; k < ARC_PTS; k++) {
        const a = a0 - span * (k / (ARC_PTS - 1)), wob = 1 + 0.04 * Math.sin(a * 3 + this.age * 4);
        r.setPoint(k, s.x + Math.sin(a) * rad * wob, h - 0.15 * (k / ARC_PTS), s.z + Math.cos(a) * rad * wob);
      }
      r.n = ARC_PTS; r.width = this.arcW[i] * (0.8 + 0.4 * lv); r.alpha = 0.85 * pw; r.commit();
    }
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    // dust lifted at the rim, spun outward
    const eye = this.eye, rIn = eye ? 0.75 : 0.55;           // the eye keeps the inner band clear
    em.at(s.x, gy + 0.1, s.z);
    P.orbit(DUST, (4 + 3 * R) * dt * pw * (eye ? 1.5 : 1), em, R * 0.75, R * 1.05, [3, 4.5], [0.3, 0.9], [0.3, 0.8], 0, 0.2);
    em.at(s.x, gy, s.z);
    P.orbit(STREAK, (14 + 10 * lv) * dt * pw * (eye ? 1.3 : 1), em, R * rIn, R * 1.0, [5.5, 7.5], [0, 0.4], [-0.2, 0.4], 0.3, 1.7);
    P.orbit(LEAF, 3 * dt * pw, em, R * (rIn + 0.05), R * 1.0, [4, 6], [0.2, 0.8], [0.5, 1.5], 0.2, 1.2);
    if (eye) { em.at(s.x, gy + 0.3, s.z); P.orbit(EYE_MOTE, 7 * dt * pw, em, EYE_R * 0.9, EYE_R * 1.05, [1.2, 1.8], [0, 0.6], [0, 0.15], 0, 0.1); }
  }

  protected override onEnd(s: FxState): void {
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.9, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
    P.ring(BURST, 14 + 8 * this.lv, em, s.radius * 0.8, 1, 0.1, 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0, 1, t); this.pose(s, dt); }
  override release(): void {
    const i = STORMS.indexOf(this); if (i >= 0) { STORMS[i] = STORMS[STORMS.length - 1]; STORMS.pop(); }
    super.release();
  }
}

export class GaleBladeVisual extends EntityVisual {
  private blade!: MeshFx; private trail!: Ribbon;
  private lv = 0; private fade = 1;

  protected onInit(s: FxState): void {
    this.endDuration = 0.3;
    this.lv = clamp01((s.level - 1) / 4); this.fade = 1;
    this.blade = this.mesh(sculpt(Geo.crescent(2.2, 0.37, 38, 6), 'scythe'), BLADE, 'add');
    this.blade.seed = this.rng.next() * 10;
    const t = this.trail = this.ribbon(1);
    t.tex = RibbonTex.Wind; t.noise = 0.5; t.scroll = 3; t.uvScale = 0.8; t.seed = this.rng.next();
    t.halo = [0.5, 0.95, 0.8]; t.core = [0.9, 1.2, 1.1]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0; t.width = 0.28;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power) * this.fade;
    const sc = (0.75 + 0.2 * this.lv) * (0.5 + 0.5 * pw);
    const yaw = Math.atan2(s.dx, s.dz);
    const m = this.blade.mesh;
    // the crescent's arc is centred on its origin at radius 1: shift the origin back so the blade sits on (x, z)
    m.position.set(s.x - s.dx * sc * 0.95, s.y + 0.05 * Math.sin(this.age * 11), s.z - s.dz * sc * 0.95);
    m.rotation.set(0.25 * Math.sin(this.age * 7 + s.seed * 6), yaw, 0);
    m.scale.setScalar(sc);
    this.blade.alpha = pw;
    if (!this.ending) {
      const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.18, 12); t.alpha = 0.8 * pw; t.width = 0.24 + 0.08 * this.lv; t.commit();
    }
    if (dt > 0 && pw > 0.1) { const em = this.em; em.at(s.x, s.y, s.z); this.sys.particles.point(SPARK, 10 * dt, em); }
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.2); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

/** eyeOfStorm thrown blade: a thin, small mint crescent with a short trail (no light, no per-frame particles). */
export class StormBladeVisual extends EntityVisual {
  private blade!: MeshFx; private trail!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.15; this.fade = 1;
    this.blade = this.mesh(sculpt(Geo.crescent(2.0, 0.25, 32, 5), 'squall'), STORM_BLADE, 'add');
    this.blade.seed = this.rng.next() * 10;
    const t = this.trail = this.ribbon(2);
    t.tex = RibbonTex.Wind; t.noise = 0.4; t.scroll = 3; t.uvScale = 0.8; t.seed = this.rng.next();
    t.halo = [0.4, 0.85, 0.7]; t.core = [0.8, 1.1, 1.0]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0; t.width = 0.23;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const pw = clamp01(s.power) * this.fade, sc = 0.62;
    const m = this.blade.mesh;
    m.position.set(s.x - s.dx * sc * 0.95, s.y, s.z - s.dz * sc * 0.95);
    m.rotation.set(0.15 * Math.sin(this.age * 9 + s.seed * 6), Math.atan2(s.dx, s.dz), 0);
    m.scale.setScalar(sc);
    this.blade.alpha = pw;
    if (!this.ending) { const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.1, 8); t.alpha = 0.7 * pw; t.commit(); }
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.12); }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}

export class CycloneVisual extends EntityVisual {
  private funnel!: MeshFx; private skin!: MeshFx; private gring!: Decal; private shadow!: Decal;
  private fade = 1; private H = 5;

  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    this.H = 4 + 0.6 * s.radius;
    this.funnel = this.mesh(sculpt(Geo.vortex(0.22, 1, 1.5, 0, 40, 24), 'current'), FUNNEL, 'alpha');
    this.skin = this.mesh(Geo.vortex(0.25, 1, 1.4, 0, 40, 24), FUNNEL_DUST, 'alpha', 2);
    this.funnel.seed = this.rng.next() * 10; this.skin.seed = this.rng.next() * 10;
    this.gring = this.decal(DecalType.GlowRing); this.gring.p2 = 0.04; this.gring.color = [0.45, 0.85, 0.7]; this.gring.fadeIn = 0.2;
    this.shadow = this.decal(DecalType.Shadow); this.shadow.color = [0.03, 0.04, 0.035]; this.shadow.fadeIn = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, gy = sys.ground(s.x, s.z);
    const pw = clamp01(s.power) * this.fade, rise = easeOut(this.age / 0.35);
    const spin = s.dataLen > 0 ? s.data[0] : this.age * 9;
    const top = R * 1.05;
    this.funnel.mesh.position.set(s.x, gy, s.z); this.funnel.mesh.scale.set(top, this.H * rise, top); this.funnel.mesh.rotation.set(0, -spin * 0.3, 0);
    this.skin.mesh.position.set(s.x, gy, s.z); this.skin.mesh.scale.set(top * 0.92, this.H * 0.9 * rise, top * 0.92); this.skin.mesh.rotation.set(0, -spin * 0.22, 0);
    this.funnel.alpha = 0.8 * pw; this.skin.alpha = 0.6 * pw;
    this.gring.x = this.shadow.x = s.x; this.gring.z = this.shadow.z = s.z;
    this.gring.size(R); this.gring.alpha = 0.5 * pw; this.gring.commit();
    this.shadow.size(R * 0.9); this.shadow.alpha = 0.35 * pw; this.shadow.commit();
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = s.vx; em.vy = 0; em.vz = s.vz;
    em.at(s.x, gy + 0.1, s.z);
    P.orbit(DUST, (10 + 4 * R) * dt * pw, em, R * 0.5, R * 1.0, [3.5, 5], [-0.6, 0.2], [1, 2.5], 0, 0.4);
    P.orbit(STREAK, 18 * dt * pw, em, R * 0.3, R * 0.9, [6, 8], [0, 0.3], [1, 3], 0.2, 2.5);
    P.orbit(LEAF, 5 * dt * pw, em, R * 0.4, R * 0.9, [4, 6], [0, 0.4], [1.5, 3], 0.2, 1.5);
    em.vx = em.vz = 0;
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0, 1, t); this.pose(s, dt); }
}

const gem = new Emitter();
/** Wind hits close to a live storm: an outward gust puff at the enemy (the storm knocks it back). */
function windHit(sys: VfxSystem, ev: Extract<SimEvent, { t: 'hit' }>): void {
  defaultHit(sys, ev);
  for (let i = 0; i < STORMS.length; i++) {
    const v = STORMS[i]; if (v.ending || v.act < 0.2) continue;
    let dx = ev.x - v.cx, dz = ev.z - v.cz; const d2 = dx * dx + dz * dz;
    if (d2 > (v.R + 1) * (v.R + 1)) continue;
    const d = Math.sqrt(d2) || 1; dx /= d; dz /= d;
    const gy = sys.ground(ev.x, ev.z);
    gem.reset().at(ev.x, ev.y, ev.z); gem.groundY = gy; gem.vx = dx * 3; gem.vz = dz * 3;
    sys.particles.cone(GUST, 4, gem, dx, 0.15, dz, 0.35, 0.3);
    gem.y = gy + 0.2; gem.vx = dx; gem.vz = dz;
    sys.particles.cone(GUST_DUST, 2, gem, dx, 0.2, dz, 0.6, 0.3);
    return;
  }
}

export function registerGaleBlades(sys: VfxSystem): void {
  sys.register('galeStorm', () => new GaleStormVisual());
  sys.register('galeBlade', () => new GaleBladeVisual());
  sys.register('stormBlade', () => new StormBladeVisual());
  sys.register('cyclone', () => new CycloneVisual());
  sys.on('hit', 'wind', windHit);
}

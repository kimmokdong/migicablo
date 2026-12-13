// 저주의 장 umbralField (casting model v2: channel × point). FxEntity 'umbralField': x,z = field centre (follows the
// cursor at ≤ 9–10 m/s), radius = hit radius, phase 1 active / 2 ending, data[1] = 1 for the Lv5 second field centred
// on the player; power envelope (0.25 s in, 0.15 s out). life = Infinity while held.
// Look: a pool of darkness on the ground that stays readable on dark ground because of its violet rim light.
// Layers: GROUND soft dark pool (alpha) + violet glow ring exactly at the radius + slowly turning sigil ·
// MESH dark swirl disc (alpha, spiral noise drawn inward) + thin violet tendrils (additive) turning the other way ·
// PARTICLES dark wisps rising, violet motes spiralling inward · LIGHT a dim violet light ·
// DRAIN thin wisps of life drawn out of each enemy the field hits (dark hit events inside a live field) and arcing
// into the player. A sustained effect: kept dim, the ground and the player stay readable through it.
// voidVeil 공허의 장막 (spellId): the field grown darker — a deeper pool and swirl, and a VEIL: a low dark dome over the
// field (alpha, rim-weighted: the centre stays clear so silhouettes inside read) whose streaked curtain hangs at the
// rim, plus a slow band of dark fog drifting at head height inside ("those inside cannot see"). No hostile magenta.
//   'voidShade' (new, allied): x,z position (7 m/s), y = ground + 0.9, dx,dz heading, data[0] strike flash 1 → 0. A small
//   hooded wisp: a dark-violet hood (alpha cone, leaning into its heading) with a PALE lavender rim, a smoky tail ribbon
//   trailing behind, shedding dark wisps. Lower contrast than enemies, no light. A strike flares the rim and throws a
//   small dark-violet slash forward. Bursts: 'shadeRise' (dark wisps and pale motes rising from the corpse, small ring)
//   and 'shadeBurst' (Lv3 fade: dark puff + violet motes outward + a dim violet shock ring at r2).
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import * as THREE from 'three';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import type { SimEvent } from '../../sim/api';
import { hit as defaultHit } from './generic';
import { clamp01, easeOut, smooth } from './common';

const SWIRL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.02, rampHi: 0.32, rampGain: 1.4, intensity: 0.9, dark: 0.92, alpha: 0.75,
  noiseA: [5, 1.0, 0, 0.3], chanA: 'perlin', noiseB: [3, 0.8, 0.03, 0.16], chanB: 'swirl', mix: 0.45, twist: 0.45, distort: 0.35,
  erode: [0.3, 0.3, 0.06, 0.25], maskV: [0.02, 0.3, 0.86, 1.0],
};
const TENDRIL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.62, rampHi: 0.86, rampGain: 1.8, intensity: 0.85,
  noiseA: [6, 0.9, 0, 0.45], chanA: 'ridged', noiseB: [3, 0.8, -0.05, 0.25], chanB: 'perlin', mix: 0.5, twist: 0.7, distort: 0.3,
  erode: [0.4, 0.16, 0.04, 0.2], maskV: [0.25, 0.6, 0.93, 1.0],
};

const VEIL: SurfacePreset = {       // low dark dome: streaks falling down a curtain that is densest at the rim
  ramp: RAMP.dark, rampLo: 0.03, rampHi: 0.3, rampGain: 1.3, intensity: 0.8, dark: 0.95, alpha: 0.55,
  noiseA: [10, 1.5, 0.02, 0.35], chanA: 'streaks', noiseB: [4, 1.2, -0.03, 0.2], chanB: 'perlin', mix: 0.5, distort: 0.3,
  erode: [-0.04, 0.38, 0.04, 0], fresnel: [1.2, 0.3, 0, 0.75], maskV: [0.0, 0.04, 0.5, 0.95], side: 'double',
};
const HOOD: SurfacePreset = {        // near-black smoky violet (NOT a crystal: soft, matte, desaturated)
  ramp: RAMP.void, rampLo: 0.0, rampHi: 0.08, rampGain: 1.0, intensity: 0.5, dark: 0.95, alpha: 0.95,
  noiseA: [5, 3, 0.1, 0.9], chanA: 'perlin', noiseB: [3, 2, -0.1, 1.2], chanB: 'swirl', mix: 0.5, distort: 0.5,
  erode: [0.02, 0.32, 0.04, 0], side: 'front',
};
const TAIL: SurfacePreset = {        // the smoky tail under the hood, frayed toward its tip
  ...HOOD, alpha: 0.85, noiseA: [4, 2, 0.05, 1.2], erode: [-0.12, 0.42, 0.04, 0], maskV: [0.0, 0.5, 2, 3], side: 'double',
};
const HOOD_RIM: SurfacePreset = {   // pale lavender rim light (lower contrast than the enemies' rims)
  ramp: RAMP.dark, rampLo: 0.86, rampHi: 0.97, rampGain: 1.5, intensity: 0.7,
  noiseA: [3, 2, 0.1, 0.6], chanA: 'perlin', mix: 0, erode: [-0.05, 0.3, 0.02, 0], fresnel: [2.2, 0.3, 0, 1], side: 'front',
};
const BLIND_FOG: PSpec = {
  blend: 'alpha', life: [1.8, 2.6], size: [1.3, 2.0], sizeEnd: 1.4, speed: [0.05, 0.2], drag: 0.5, sprite: SPR.smoke_wisp, spin: [0.1, 0.4],
  ramp: RAMP.dark, ramp0: 0.1, ramp1: 0.05, rampTex: 0.5, intensity: 1, alpha: [0.14, 0.22], turb: 0.12, fadeIn: 0.4, fadeOut: 0.5, priority: 2,
};
const SHED: PSpec = {
  blend: 'alpha', life: [0.5, 0.8], size: [0.3, 0.5], sizeEnd: 1.6, speed: [0.1, 0.4], gravity: -0.3, drag: 1, sprite: SPR.smoke_wisp, spin: [0.5, 1.5],
  ramp: RAMP.dark, ramp0: 0.14, ramp1: 0.06, rampTex: 0.5, intensity: 1, alpha: [0.35, 0.5], fadeIn: 0.15, fadeOut: 0.6, priority: 2,
};
const SLASH: PSpec = {
  life: [0.16, 0.22], size: [0.9, 1.1], sizeEnd: 1.3, sprite: SPRG.crescent, orient: Orient.Billboard, rot: [0, 6.28],
  ramp: RAMP.dark, ramp0: 0.8, ramp1: 0.65, intensity: [1.1, 1.4], fadeIn: 0.05, fadeOut: 0.6, priority: 1,
};
const RISE_WISP: PSpec = { ...WISP_BASE(), life: [0.7, 1.1], size: [0.5, 0.8], speed: [1.0, 2.0], gravity: -1.2, alpha: [0.4, 0.55], priority: 1 };
const PALE_MOTE: PSpec = {
  life: [0.6, 1.0], size: [0.06, 0.1], speed: [1, 3], drag: 1.5, gravity: -0.8, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.dark, ramp0: [0.85, 0.92], ramp1: 0.7, intensity: [1.3, 1.8], fadeOut: 0.6, priority: 2,
};
const BURST_PUFF: PSpec = { ...WISP_BASE(), life: [0.5, 0.8], size: [0.8, 1.2], sizeEnd: 2.2, speed: [2.5, 4.5], drag: 3, alpha: [0.4, 0.55], priority: 1 };
function WISP_BASE(): PSpec {
  return {
    blend: 'alpha', life: [1.0, 1.6], size: [0.6, 1.1], sizeEnd: 1.6, speed: [0.4, 0.9], drag: 0.6, sprite: SPR.smoke_wisp, spin: [0.3, 1],
    ramp: RAMP.dark, ramp0: 0.12, ramp1: 0.04, rampTex: 0.5, intensity: 1, alpha: [0.35, 0.55], turb: 0.2, fadeIn: 0.2, fadeOut: 0.5, priority: 2,
  };
}

const WISP: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [0.6, 1.1], sizeEnd: 1.6, speed: [0.4, 0.9], drag: 0.6, sprite: SPR.smoke_wisp, spin: [0.3, 1],
  ramp: RAMP.dark, ramp0: 0.12, ramp1: 0.04, rampTex: 0.5, intensity: 1, alpha: [0.35, 0.55], turb: 0.2, fadeIn: 0.2, fadeOut: 0.5, priority: 2,
};
const MOTE_IN: PSpec = {
  life: [1.0, 1.4], size: [0.06, 0.1], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.dark, ramp0: [0.78, 0.88], ramp1: 0.65, intensity: [1.8, 2.8], fadeIn: 0.15, fadeOut: 0.7, priority: 2,
};
// drain: a short stream of streaks along one ballistic arc enemy → player (same p0 / v0, staggered by `delay`)
const DRAIN_T = 0.55, DRAIN_G = 9;
const DRAIN: PSpec = {
  life: [DRAIN_T, DRAIN_T], size: [0.12, 0.18], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.22, gravity: DRAIN_G,
  ramp: RAMP.dark, ramp0: [0.8, 0.86], ramp1: 0.93, intensity: [2.4, 3.2], fadeIn: 0.12, fadeOut: 0.75, delay: [0, 0.16], priority: 2,
};
const DRAIN_SMOKE: PSpec = {
  blend: 'alpha', life: [DRAIN_T, DRAIN_T], size: [0.5, 0.7], sizeEnd: 0.4, sprite: SPR.smoke_wisp, spin: [2, 4], gravity: DRAIN_G,
  ramp: RAMP.dark, ramp0: 0.2, ramp1: 0.5, rampTex: 0.4, intensity: 1, alpha: 0.6, fadeIn: 0.2, fadeOut: 0.6, delay: [0, 0.05], priority: 3,
};
const SINK: PSpec = {           // the player end of the drain: a small violet pulse at the chest
  life: [0.18, 0.24], size: [0.5, 0.6], sizeEnd: 0.4, sprite: SPR.glow_soft, ramp: RAMP.dark, ramp0: 0.84, ramp1: 0.75, intensity: 0.7,
  fadeIn: 0.3, delay: [DRAIN_T * 0.85, DRAIN_T * 0.95], priority: 3,
};

const DRAIN_HALO: [number, number, number] = [0.42, 0.1, 0.9], DRAIN_CORE: [number, number, number] = [0.75, 0.3, 1.1];
const TETHER_N = 12;

/** live fields, for the drain hook */
const LIVE: UmbralFieldVisual[] = [];

// 바닥 그림자가 솟구쳤다가 구덩이 안쪽으로 꺾인다.
const THORNS = strands(11, 22, -0.52, [0.14,0.035,0.34], [1.01,0.22,1.79], (i,u,w,p) => {
  const t = Math.sin(Math.PI*u), a = 6.283185*i/11 + u*u*1.7;
  polar(p,a,0.95-u*0.68+w*0.062*t,t*t*(0.48+0.33*Math.sin(i*5))+0.084*w*t);
});
const VAULT = strands(9, 30, -0.72, [0.27,0.056,0.43], [0.88,0.49,2.18], (i,u,w,p) => {
  const a = i*6.283185/9+1.65*u+0.061*w;
  polar(p,a,Math.cos(u*1.42)*(0.96+0.036*w), Math.sin(u*1.42)*(1+0.06*w));
});

export class UmbralFieldVisual extends EntityVisual {
  private thorns!: MeshFx;
  private pool!: Decal; private rim!: Decal; private sigil!: Decal;
  private swirl!: MeshFx; private tendril!: MeshFx; private lamp!: VLight;
  private second = false; private fade = 1; private rotA = 0; private rotB = 0;
  private veil = false; private dome: MeshFx | null = null;
  cx = 0; cz = 0; R = 1; act = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.35;
    this.second = s.dataLen > 1 && s.data[1] > 0.5;
    this.fade = 1; this.rotA = this.rng.next() * 6; this.rotB = this.rng.next() * 6;
    this.pool = this.decal(DecalType.Shadow); this.pool.color = [0.012, 0.0, 0.025];
    this.rim = this.decal(DecalType.GlowRing); this.rim.p2 = 0.05; this.rim.color = [0.62, 0.2, 1.25];
    this.sigil = this.decal(DecalType.Sigil); this.sigil.cell = 2; this.sigil.color = [0.55, 0.16, 1.0]; this.sigil.color2 = [0.09, 0.02, 0.16];
    this.sigil.spin = -0.22; this.sigil.p3 = 2; this.sigil.p0 = 0; this.sigil.seed = this.rng.next();
    this.swirl = this.mesh(Geo.disc(48, 8), SWIRL, 'alpha');
    this.tendril = this.mesh(sculpt(Geo.disc(64, 12), 'eddy'), TENDRIL, 'add', 2);
    this.swirl.seed = this.rng.next() * 10; this.tendril.seed = this.rng.next() * 10;
    this.lamp = this.light(s.x, s.y + 1, s.z, 0.55, 0.2, 1, 0, s.radius * 2, 0.2, 2);
    this.veil = s.spellId === 'voidVeil'; this.dome = null;
    this.thorns = this.threadMesh(this.veil ? VAULT : THORNS, 1);
    if (this.veil) {
      this.pool.color = [0.006, 0.0, 0.014]; this.rim.color = [0.5, 0.16, 1.05]; this.sigil.color = [0.4, 0.12, 0.8];
      this.dome = this.mesh(sculpt(Geo.dome(64, 16), 'veil'), VEIL, 'alpha'); this.dome.seed = this.rng.next() * 10;
    }
    LIVE.push(this);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }

  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, gy = sys.ground(s.x, s.z);
    const pw = clamp01(s.power) * this.fade, k2 = this.second ? 0.7 : 1;
    this.cx = s.x; this.cz = s.z; this.R = R; this.act = pw;
    const p = this.pool, r = this.rim, g = this.sigil;
    p.x = r.x = g.x = s.x; p.z = r.z = g.z = s.z;
    p.size(R * 1.15); p.alpha = (this.veil ? 0.95 : 0.75) * pw * k2; p.commit();
    r.size(R); r.alpha = (0.7 + 0.15 * Math.sin(this.age * 2.3)) * pw; r.commit();
    g.size(R * 0.94); g.p0 = Math.min(1, this.age / 0.45); g.alpha = 0.45 * pw * k2; g.commit();
    this.rotA += dt * 0.35; this.rotB -= dt * 0.6;
    this.swirl.mesh.position.set(s.x, gy + 0.06, s.z); this.swirl.mesh.scale.set(R * 0.98, 1, R * 0.98); this.swirl.mesh.rotation.set(0, this.rotA, 0);
    this.tendril.mesh.position.set(s.x, gy + 0.09, s.z); this.tendril.mesh.scale.set(R, 1, R); this.tendril.mesh.rotation.set(0, this.rotB, 0);
    const vk = this.veil ? 1.18 : 1;                                       // voidVeil: darker pool / swirl
    this.swirl.alpha = Math.min(1, 0.75 * vk) * pw * k2; this.tendril.alpha = pw * (this.veil ? 0.8 : 1);
    place(this.thorns, s.x,gy+0.09,s.z,R,this.veil ? 2.95 : Math.min(1.85,R*0.49),this.rotB*0.78,pw*k2*0.8);
    this.lamp.set(s.x, gy + 1.2, s.z); this.lamp.intensity = (this.veil ? 6 : 5) * pw * k2;
    const d = this.dome;
    if (d) {
      const rise = easeOut(this.age / 0.4);
      d.mesh.position.set(s.x, gy - 0.05, s.z); d.mesh.scale.set(R * 1.02, (2.95 + 0.16 * Math.sin(this.age * 3)) * rise + 0.01, R * 1.02); d.mesh.rotation.set(0, -this.rotA * 0.5, 0);
      d.alpha = 0.67 * pw;
    }
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.at(s.x, gy + 0.1, s.z);
    P.disc(WISP, (3 + R * 1.6) * dt * pw * k2, em, R * 0.85);
    em.at(s.x, gy + 0.15, s.z);
    P.orbit(MOTE_IN, (6 + R * 3) * dt * pw, em, R * 0.85, R * 1.0, [1.0, 1.8], [-R * 0.75, -R * 0.6], [0.05, 0.3], 0, 0.5);
    if (this.veil) { em.at(s.x, gy + 1.1, s.z); P.disc(BLIND_FOG, (1.5 + R * 0.5) * dt * pw, em, R * 0.75); }
  }

  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0, 1, t); this.pose(s, dt); }
  override release(): void {
    const i = LIVE.indexOf(this); if (i >= 0) { LIVE[i] = LIVE[LIVE.length - 1]; LIVE.pop(); }
    super.release();
  }
}

const EUL = new THREE.Euler();
/** voidVeil allied shade: a small hooded wisp hunting enemies. */
export class VoidShadeVisual extends EntityVisual {
  private hood!: MeshFx; private rim!: MeshFx; private body!: MeshFx; private tail!: Ribbon;
  private fade = 1; private flash = 0; private lean = 0; private yaw = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.35; this.fade = 1; this.flash = 0; this.lean = 0; this.yaw = Math.atan2(s.dx, s.dz);
    this.hood = this.mesh(Geo.dome(16, 6), HOOD, 'alpha');                   // rounded hood
    this.body = this.mesh(sculpt(Geo.cone(28, 12, false), 'cloak'), TAIL, 'alpha');            // tapering smoky body below it
    this.rim = this.mesh(Geo.dome(16, 6), HOOD_RIM, 'add', 2);
    this.hood.seed = this.rng.next() * 10; this.rim.seed = this.hood.seed; this.body.seed = this.hood.seed + 3;
    const t = this.tail = this.ribbon(2, 'alpha');
    t.tex = RibbonTex.Flame; t.noise = 0.7; t.scroll = 2; t.uvScale = 0.7; t.seed = this.rng.next();
    t.halo = [0.02, 0.01, 0.035]; t.core = [0.05, 0.03, 0.08]; t.coreWidth = 0.4; t.taper0 = 1; t.taper1 = 0;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void {
    const f = s.dataLen > 0 ? s.data[0] : 0;
    if (f > this.flash + 0.4) this.strike(s);
    this.flash = f;
    this.pose(s, dt);
  }
  private strike(s: FxState): void {
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z);
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.at(s.x + s.dx * 0.7, s.y, s.z + s.dz * 0.7); P.point(SLASH, 1, em);
    em.vx = s.dx * 2; em.vz = s.dz * 2; P.sphere(PALE_MOTE, 5, em, 0.2, 0.3);
    em.vx = em.vz = 0;
  }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power) * this.fade, rise = easeOut(this.age / 0.3);
    const want = Math.atan2(s.dx, s.dz);
    let dy = want - this.yaw; dy -= Math.round(dy / (Math.PI * 2)) * Math.PI * 2;
    this.yaw += dy * Math.min(1, dt * 10);
    const sp = Math.hypot(s.vx, s.vz); this.lean += (Math.min(0.45, sp * 0.06) - this.lean) * Math.min(1, dt * 6);
    const y = s.y - 0.55 + 0.08 * Math.sin(this.age * 4 + s.seed * 6), sc = (0.6 + 0.4 * rise) * (this.ending ? 1 - 0.5 * (1 - this.fade) : 1);
    const hm = this.hood.mesh, rm = this.rim.mesh, bm = this.body.mesh;
    // body: inverted cone (point at the bottom), 0.75 m tall; the hood dome sits on top of it, both leaning into the heading
    bm.quaternion.setFromEuler(EUL.set(this.lean, this.yaw, 0, 'YXZ'));
    bm.position.set(s.x, y - 0.55, s.z); bm.scale.set(0.32 * sc, 1.2 * sc, 0.32 * sc);
    hm.quaternion.copy(bm.quaternion); rm.quaternion.copy(bm.quaternion);
    const tx = Math.sin(this.yaw) * Math.sin(this.lean) * 1.1 * sc, tz = Math.cos(this.yaw) * Math.sin(this.lean) * 1.1 * sc;
    hm.position.set(s.x + tx, y - 0.55 + 1.12 * sc, s.z + tz); hm.scale.set(0.23 * sc, 0.42 * sc, 0.23 * sc);
    rm.position.copy(hm.position); rm.scale.set(0.245 * sc, 0.44 * sc, 0.245 * sc);
    this.hood.alpha = 0.82 * pw; this.body.alpha = 0.75 * pw; this.rim.alpha = (0.7 + 1.0 * this.flash) * pw;
    if (!this.ending) { const t = this.tail; t.trailPush(s.x, y - 0.1, s.z, 0.4, 10); t.width = 0.2 * sc; t.alpha = 0.6 * pw; t.commit(); }
    if (dt <= 0 || pw < 0.1) return;
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z);
    em.groundY = gy; em.vx = em.vy = em.vz = 0; em.at(s.x, y + 0.2, s.z);
    P.sphere(SHED, 14 * dt * pw, em, 0.22, -0.3);
  }
  protected override onEnd(): void { this.tail.fadeAway(this.sys.time, 0.3); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

const bem = new Emitter();
function shadeRise(sys: VfxSystem, x: number, y: number, z: number): void {
  const P = sys.particles, gy = sys.ground(x, z);
  bem.reset(); bem.groundY = gy; bem.at(x, gy + 0.2, z);
  P.disc(RISE_WISP, 6, bem, 0.5);
  bem.y = Math.max(y, gy + 0.4); P.sphere(PALE_MOTE, 8, bem, 0.4, 0.7);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(1.1); sh.color = [0.22, 0.07, 0.42]; sh.p2 = 0.2; sh.p3 = 0.08; sh.spawn = sys.time; sh.life = 0.35; sh.commit();
}
function shadeBurst(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const P = sys.particles, gy = sys.ground(x, z);
  bem.reset(); bem.groundY = gy; bem.at(x, Math.max(y, gy + 0.5), z);
  P.sphere(BURST_PUFF, 7, bem, 0.3, 0.2);
  P.sphere(PALE_MOTE, 14, bem, 0.3, 0.3);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [0.32, 0.1, 0.65]; sh.p2 = 0.15; sh.p3 = 0.08; sh.spawn = sys.time; sh.life = 0.4; sh.commit();
  sys.lights.pulse(x, gy + 0.8, z, 0.55, 0.2, 1, 14, r * 2.5, 0.02, 0.05, 0.3, 2);
}

const em = new Emitter();
/** Dark hits inside a live field draw a wisp of life from the enemy to the player. */
function darkHit(sys: VfxSystem, ev: Extract<SimEvent, { t: 'hit' }>): void {
  defaultHit(sys, ev);
  if (LIVE.length === 0) return;
  const f = sys.focus;
  const fdx = ev.x - f.x, fdz = ev.z - f.z;
  if (fdx * fdx + fdz * fdz < 2.2) return;                   // touching the player: nothing to draw
  for (let i = 0; i < LIVE.length; i++) {
    const v = LIVE[i]; if (v.ending || v.act < 0.3) continue;
    const dx = ev.x - v.cx, dz = ev.z - v.cz;
    if (dx * dx + dz * dz > (v.R + 0.6) * (v.R + 0.6)) continue;
    if (sys.rng.next() > 0.55) return;                          // a few wisps, not one per tick per enemy
    const P = sys.particles, T = DRAIN_T * (0.85 + sys.rng.next() * 0.3);
    const x0 = ev.x, y0 = ev.y + 0.2, z0 = ev.z, x1 = f.x, y1 = f.y + 1.1, z1 = f.z;
    // a thin tether of life that flows from the enemy into the player (ribbon, auto-freed when its life ends)
    const r = sys.ribbons.alloc(2, 'add');
    if (r.slot >= 0) {
      r.play(sys.time, 0.5, 0.06, 0.32);
      r.tex = RibbonTex.Plain; r.noise = 0.85; r.scroll = 5; r.uvScale = 0.9; r.seed = sys.rng.next();
      r.halo = DRAIN_HALO; r.core = DRAIN_CORE; r.coreWidth = 0.3; r.width = 0.09; r.taper0 = 1; r.taper1 = 0.3;
      const len = Math.hypot(x1 - x0, z1 - z0) || 1, sx = -(z1 - z0) / len, sz = (x1 - x0) / len, side = sys.rng.sym(0.25 * len), up = 0.6 + 0.08 * len;
      for (let i = 0; i < TETHER_N; i++) {               // point 0 = player end (the texture flows toward point 0)
        const t = 1 - i / (TETHER_N - 1), b = Math.sin(Math.PI * t);
        r.setPoint(i, x0 + (x1 - x0) * t + sx * side * b, y0 + (y1 - y0) * t + up * b, z0 + (z1 - z0) * t + sz * side * b);
      }
      r.n = TETHER_N; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.life = T / DRAIN_T;
    const vx = (x1 - x0) / T, vz = (z1 - z0) / T, vy = (y1 - y0) / T + 0.5 * DRAIN_G * T;
    em.at(x0, y0, z0);
    for (let k = 0; k < 3; k++) P.spawn(DRAIN, em, x0, y0, z0, vx, vy, vz);
    P.spawn(DRAIN_SMOKE, em, x0, y0, z0, vx, vy, vz);
    em.life = 1; em.at(x1, y1, z1); P.point(SINK, 1, em);
    return;
  }
}

export function registerUmbralField(sys: VfxSystem): void {
  sys.register('umbralField', () => new UmbralFieldVisual());
  sys.register('voidShade', () => new VoidShadeVisual());
  sys.on('burst', 'shadeRise', (s, ev) => { if (ev.t === 'burst') shadeRise(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'shadeBurst', (s, ev) => { if (ev.t === 'burst') shadeBurst(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.on('hit', 'dark', darkHit);
}

// 지옥불 토네이도 (infernoTornado, fire + wind fusion) — the hero effect.
// FxEntity: x/z = base centre (roams), radius = gameplay pull/damage radius R (a crisp fire ring on the ground marks it),
// level 1..3 (fusion tier-relative), age/life.
// Form: a leaning, twisting column ~9–11 m tall (fits the gameplay camera), narrow waist at the ground flaring upward.
// MESH   4–5 nested vortex shells: dark smoke skin + 2 alpha-blended flame shells (deep red edges → saturated orange) +
//        additive white-hot core near the base; noise displacement for a ragged silhouette, per-height sway/wobble.
// RIBBON a few broken flame arcs as accents + low ground skirts.
// PART.  embers spiralling up the funnel, dark rock chunks orbiting the base, dust/flame skirt sucked inward,
//        charcoal-violet smoke shearing off the top third.
// GROUND scorch (lingers), hot inner contact ring, fire ring at R (hit radius), glowing cracks, fake-light glow.
// LIGHT  strong flickering orange point light.  SCREEN heat-haze column, ignition shock.
// Phases: ignition (column rises in 0.4 s) → sustain (breathing) → end 1.2 s (collapses upward into smoke + sparks).
// v2 (M4): the tornado runs a 12 m lane along the aim, then holds (Lv2: grows by feeding, then chases). The column
// LEANS with its motion (top trailing behind the travel direction, measured from the position change) and settles to a
// slow precession when it holds; the radius is read every frame (growth scales the waist / flare / height / ground).
// Light kept moderate (a strong point light washes the enemies out).
//   'tornadoTrail' [G]: a scorched strip segment with low flames; data[0] = 1 flaring (Lv3 expiry) → taller flames.
//   'emberBolt' (Lv3, 8 on expiry): a glowing ember with a short flame trail and sparks; no light.
import { sculpt } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

// ---- surfaces (fire ramp: 0.1 maroon · 0.4 red · 0.6–0.7 saturated orange · 0.8 yellow-orange · 0.95 white) -------
const SMOKE_SKIN: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.04, rampHi: 0.22, rampGain: 1.2, intensity: 0.6, dark: 0.6,
  noiseA: [4, 1.1, 0.12, -0.35], chanA: 'perlin', noiseB: [3, 1.5, -0.06, -0.25], chanB: 'swirl', mix: 0.8, twist: 0.45, distort: 0.5,
  erode: [0.42, 0.2, 0.05, 0.0], maskV: [0.4, 0.7, 0.82, 1.0], displace: [0.18, 2, 0.3],
};
const OUTER: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.1, rampHi: 0.74, rampGain: 2.0, intensity: 2.2, dark: 0.92, heatV: [1.25, 0.75],
  noiseA: [6, 1.0, 0.2, -0.75], chanA: 'streaks', noiseB: [3, 1.4, -0.05, -0.4], chanB: 'swirl', mix: 0.7, twist: 0.6, distort: 0.5,
  erode: [0.3, 0.14, 0.07, 0.06], fresnel: [1.4, 0.0, 0.3, 0.0], maskV: [0.0, 0.06, 0.6, 0.97], displace: [0.14, 2, 0.5],
};
const MID: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.25, rampHi: 0.8, rampGain: 2.2, intensity: 2.5, dark: 0.7, heatV: [1.35, 0.7],
  noiseA: [7, 1.3, 0.32, -1.0], chanA: 'streaks', noiseB: [3, 2, 0.1, -0.6], chanB: 'perlin', mix: 0.65, twist: 0.8, distort: 0.4,
  erode: [0.34, 0.13, 0.06, 0.08], fresnel: [1.6, 0.0, 0.4, 0.0], maskV: [0.0, 0.05, 0.5, 0.88], displace: [0.1, 3, 0.7],
};
const INNER: SurfacePreset = {   // Lv2+: additive inner sheet (adds depth between body and core)
  ramp: RAMP.fire, rampLo: 0.35, rampHi: 0.8, rampGain: 2.0, intensity: 1.3, heatV: [1.3, 0.6],
  noiseA: [5, 1.5, 0.5, -1.25], chanA: 'streaks', noiseB: [2, 2, 0.2, -0.8], chanB: 'swirl', mix: 0.6, twist: 1.0, distort: 0.35,
  erode: [0.45, 0.15, 0.05, 0.05], fresnel: [1.8, 0.0, 0.5, 0.0], maskV: [0.0, 0.05, 0.5, 0.85],
};
const CORE: SurfacePreset = {    // white-hot core only near the base
  ramp: RAMP.fire, rampLo: 0.6, rampHi: 0.96, rampGain: 2.2, intensity: 2.4, heatV: [1.4, 0.35],
  noiseA: [4, 1.6, 0.6, -1.5], chanA: 'streaks', noiseB: [2, 2, 0.2, -1.0], chanB: 'swirl', mix: 0.5, twist: 1.1, distort: 0.3,
  erode: [0.4, 0.18, 0.05, 0.05], fresnel: [2.0, 0.0, 0.6, 0.0], maskV: [0.0, 0.04, 0.3, 0.62],
};

// ---- particles ----------------------------------------------------------------------------------------------------
const EMBER_UP: PSpec = {
  life: [1.0, 1.8], size: [0.09, 0.16], sizeEnd: 0.4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.035,
  ramp: RAMP.fire, ramp0: [0.78, 0.9], ramp1: 0.45, intensity: [2.5, 4.5], fadeOut: 0.6, turb: 0.2, turbFreq: 1.5, priority: 2,
};
const EMBER_OUT: PSpec = {
  life: [0.7, 1.3], size: [0.08, 0.14], sizeEnd: 0.5, gravity: 7, drag: 0.6, sprite: SPR.spark_core,
  orient: Orient.Stretch, stretch: 0.045, ramp: RAMP.fire, ramp0: [0.8, 0.9], ramp1: 0.45, intensity: [2.5, 4], fadeOut: 0.6, ground: true, priority: 3,
};
const ROCK: PSpec = {
  blend: 'alpha', life: [2.0, 2.8], size: [0.3, 0.6], sizeEnd: 0.9, sprite: SPRG.rock, spin: [1, 3],
  ramp: RAMP.fire, ramp0: 0.1, ramp1: 0.05, rampTex: 0.7, intensity: 1, fadeIn: 0.1, fadeOut: 0.8, priority: 3,
};
const SKIRT_DUST: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [1.4, 2.4], sizeEnd: 0.6, sprite: SPRG.smoke, spin: [0.4, 1.0],
  ramp: RAMP.earth, ramp0: 0.3, ramp1: 0.18, rampTex: 0.5, intensity: 0.85, alpha: [0.3, 0.45], fadeIn: 0.25, fadeOut: 0.6, ground: true, priority: 3,
};
const SKIRT_FLAME: PSpec = {
  life: [0.45, 0.75], size: [0.9, 1.5], sizeEnd: 0.5, sprite: SPRG.flame, orient: Orient.Upright,
  ramp: RAMP.fire, ramp0: [0.66, 0.76], ramp1: 0.35, rampTex: 0.8, intensity: [1.8, 2.6], fadeIn: 0.2, fadeOut: 0.5, priority: 2,
};
const SMOKE_TOP: PSpec = {
  blend: 'alpha', life: [1.25, 1.9], size: [1.6, 2.6], sizeEnd: [1.5, 2.05], sprite: SPRG.smoke, spin: [0.1, 0.4], speed: [0.8, 1.8], drag: 0.5, gravity: -0.8,
  ramp: RAMP.dark, ramp0: 0.3, ramp1: 0.15, rampTex: 0.6, intensity: 1.0, alpha: [0.3, 0.45], fadeIn: 0.12, fadeOut: 0.5, priority: 2,
};
const SMOKE_LIT: PSpec = {        // underside of the smoke catching the fire light
  blend: 'alpha', life: [1.2, 1.8], size: [1.8, 2.6], sizeEnd: 1.8, sprite: SPRG.smoke, spin: [0.1, 0.4], speed: [0.6, 1.4], drag: 0.6, gravity: -0.8,
  ramp: RAMP.fire, ramp0: 0.28, ramp1: 0.08, rampTex: 0.7, intensity: 1.0, alpha: [0.25, 0.4], additive: 0.15, fadeIn: 0.1, fadeOut: 0.4, priority: 3,
};
const IGNITE: PSpec = {
  life: [0.35, 0.6], size: [1.6, 2.6], sizeEnd: 1.6, speed: [3, 7], drag: 3, gravity: -3, sprite: SPRG.flame, rot: [-0.5, 0.5],
  ramp: RAMP.fire, ramp0: [0.75, 0.85], ramp1: 0.3, rampTex: 0.8, intensity: [2, 3], fadeIn: 0.05, fadeOut: 0.4, priority: 1,
};
const BODY_FLAME: PSpec = {      // big flame sprites riding the shell: gives the column mass between the mesh sheets
  blend: 'alpha', life: [0.4, 0.7], size: [1.4, 2.4], sizeEnd: 0.6, sprite: SPRG.flame, orient: Orient.Upright,
  ramp: RAMP.fire, ramp0: [0.6, 0.72], ramp1: 0.3, rampTex: 0.85, intensity: [1.6, 2.2], alpha: [0.6, 0.85], additive: 0.55, fadeIn: 0.2, fadeOut: 0.5, priority: 1,
};
const END_SPARK: PSpec = {
  life: [0.8, 1.4], size: [0.08, 0.15], speed: [3, 8], drag: 1, gravity: 3, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.fire, ramp0: 0.88, ramp1: 0.5, intensity: [3, 5], fadeOut: 0.6, priority: 1,
};

const RIB_PTS = 28;

export class InfernoTornadoVisual extends EntityVisual {
  private shells: MeshFx[] = [];
  private shellK: number[] = [];          // radius multiplier per shell
  private shellE: number[] = [];          // base erosion threshold per shell
  private shellI: number[] = [];          // base intensity per shell
  private ribs: Ribbon[] = [];
  private ribP: number[] = [];            // per-arc params: phase, height0, height span, radius mult
  private sweeps: Ribbon[] = [];
  private ring!: Decal; private contact!: Decal; private scorch!: Decal; private glow!: Decal; private cracks!: Decal; private grounds: Decal[] = [];
  private lamp!: VLight; private hazeFx!: DistortFx;
  private R = 3; private H = 9; private rb = 1; private rt = 3; private lv = 0; private leanA = 0;
  private px = 0; private pz = 0; private vx = 0; private vz = 0; private lx = 0; private lz = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 1.2;
    const R = (this.R = Math.max(1, s.radius));
    this.lv = clamp01((s.level - 1) / 2);              // 0 at Lv1 … 1 at Lv3
    this.H = Math.min(10.5, 6.5 + 0.6 * R);            // 8.3 m at R=3 … 10.1 m at R=6
    this.rb = 0.45 + 0.1 * R;                          // waist radius at the ground
    this.rt = 1.1 + 0.36 * R;                          // flare radius at the top
    const lv = this.lv, rt = this.rt;
    this.shells.length = this.shellK.length = this.shellE.length = this.shellI.length = 0;
    this.ribs.length = this.ribP.length = this.sweeps.length = 0;
    const rbN = this.rb / rt;                          // geometry is unit-top-radius; base radius normalised
    const add = (p: SurfacePreset, k: number, curve: number, blend: 'add' | 'alpha') => {
      const m = this.mesh(sculpt(Geo.vortex(+Math.min(0.9, rbN / k).toFixed(2), 1, curve, 0.0, 48, 40), 'inferno'), p, blend);
      m.seed = this.rng.next() * 10; this.shells.push(m); this.shellK.push(k);
      this.shellE.push(p.erode ? p.erode[0] : 0.3); this.shellI.push(p.intensity ?? 1);
    };
    add(SMOKE_SKIN, 1.18, 1.5, 'alpha');
    add(OUTER, 1.0, 1.6, 'alpha');
    add(MID, 0.74, 1.7, 'alpha');
    if (lv > 0.25) add(INNER, 0.55, 1.8, 'add');
    add(CORE, 0.36, 2.0, 'add');
    // flame arcs (accents, broken by noise)
    const nr = 2 + Math.round(lv);
    for (let i = 0; i < nr; i++) {
      const r = this.ribbon(2);
      r.tex = RibbonTex.Flame; r.noise = 1; r.scroll = 1.6; r.uvScale = 0.6; r.seed = this.rng.next();
      r.halo = [1.8, 0.2, 0.02]; r.core = [2.6, 0.7, 0.1]; r.coreWidth = 0.15; r.taper0 = 0.2; r.taper1 = 1; r.tipSoft = 0.3;
      this.ribs.push(r);
      this.ribP.push(this.rng.next() * TAU, this.rng.range(0.15, 0.45), this.rng.range(0.35, 0.55), this.rng.range(1.05, 1.3));
    }
    // ground skirts: low arcs sucked toward the waist
    const ns = 1 + Math.round(lv);
    for (let i = 0; i < ns; i++) {
      const r = this.ribbon(3);
      r.tex = RibbonTex.Flame; r.noise = 1; r.scroll = 2.0; r.uvScale = 0.25; r.seed = this.rng.next();
      r.halo = [2.0, 0.22, 0.02]; r.core = [2.6, 0.8, 0.1]; r.coreWidth = 0.18; r.taper0 = 0; r.taper1 = 1; r.tipSoft = 0.3;
      this.sweeps.push(r);
    }
    // ground
    this.scorch = this.decal(DecalType.Scorch); this.scorch.size(R * 1.05); this.scorch.color = [0.015, 0.01, 0.01]; this.scorch.color2 = [1.3, 0.16, 0.02]; this.scorch.p0 = 1; this.scorch.seed = this.rng.next(); this.scorch.fadeIn = 0.6;
    this.glow = this.decal(DecalType.Glow); this.glow.size(R * 1.3); this.glow.color = [0.4, 0.06, 0.008];
    this.cracks = this.decal(DecalType.Cracks); this.cracks.size(R * 0.55); this.cracks.cell = RAMP.fire; this.cracks.color = [1.0, 0.6, 0.5]; this.cracks.p0 = 0; this.cracks.seed = this.rng.next();
    this.contact = this.decal(DecalType.GlowRing); this.contact.size(this.rb * 1.6); this.contact.p2 = 0.35; this.contact.color = [3.0, 0.55, 0.08];
    this.ring = this.decal(DecalType.FireRing); this.ring.size(R * 1.04); this.ring.cell = RAMP.fire; this.ring.p2 = 0.07; this.ring.p3 = 2.5; this.ring.color = [1.5, 1.0, 1.0]; this.ring.fadeIn = 0.3; this.ring.spin = 0.5;
    this.grounds.length = 0; this.grounds.push(this.scorch, this.glow, this.cracks, this.contact, this.ring);
    for (const d of this.grounds) { d.x = s.x; d.z = s.z; d.commit(); }
    const gy = this.em.groundY;
    this.lamp = this.light(s.x, gy + 2.5, s.z, 1, 0.32, 0.07, 22 * R, R * 3.2, 0.25, 0, 0.8);
    this.hazeFx = this.haze(s.x, gy, s.z, rt * 2.6, this.H * 1.15, 0, 2);
    // ignition burst
    this.sys.screen.shock(s.x, gy, s.z, R * 1.8, 0.03, 0.5, 0.1);
    this.em.at(s.x, gy + 0.5, s.z); this.em.size = R / 4;
    this.sys.particles.ring(IGNITE, 10 + 8 * lv, this.em, this.rb, 1, 0.4);
    this.em.size = 1;
    this.sys.feedback.shake(0.1 + 0.08 * lv);
    this.leanA = this.rng.next() * TAU;
    this.px = s.x; this.pz = s.z; this.vx = this.vz = this.lx = this.lz = 0;
  }

  protected onUpdate(s: FxState, dt: number): void { this.animate(s, dt); }
  protected override onEnd(s: FxState): void {
    const now = this.sys.time;
    for (const r of this.ribs) r.fadeAway(now, 0.5);
    for (const r of this.sweeps) r.fadeAway(now, 0.4);
    this.ring.fadeAway(now, 0.6); this.contact.fadeAway(now, 0.5); this.glow.fadeAway(now, 1.0); this.cracks.fadeAway(now, 2.0);
    this.scorch.fadeAway(now, 5);
    this.lamp.release(0.9);
    // collapse upward: a burst of smoke + sparks from the top third
    const em = this.em, P = this.sys.particles, gy = this.sys.ground(s.x, s.z);
    em.at(s.x, gy + this.H * 0.75, s.z); em.vx = em.vz = 0; em.vy = 2;
    P.disc(SMOKE_TOP, 6 + 4 * this.lv, em, this.rt * 0.7, 0.4);
    P.sphere(END_SPARK, 30 + 20 * this.lv, em, this.rt * 0.6, 0.8);
    em.vy = 0;
  }
  protected override onEndUpdate(s: FxState, dt: number): void { this.animate(s, dt); }

  private animate(s: FxState, dt: number): void {
    // live radius (feeding growth): the column and the ground follow it smoothly
    if (!this.ending && s.radius > 0) {
      const R0 = this.R + (Math.max(1, s.radius) - this.R) * Math.min(1, dt * 3);
      this.R = R0; this.H = Math.min(10.5, 6.5 + 0.6 * R0); this.rb = 0.45 + 0.1 * R0; this.rt = 1.1 + 0.36 * R0;
      this.scorch.size(R0 * 1.05); this.glow.size(R0 * 1.3); this.cracks.size(R0 * 0.55); this.contact.size(this.rb * 1.6); this.ring.size(R0 * 1.04);
    }
    // motion → lean: the top trails behind the travel direction; settles when the tornado holds
    if (dt > 0) {
      const k = Math.min(1, dt * 4);
      this.vx += ((s.x - this.px) / dt - this.vx) * k; this.vz += ((s.z - this.pz) / dt - this.vz) * k;
    }
    this.px = s.x; this.pz = s.z;
    const R = this.R, H = this.H, rb = this.rb, rt = this.rt, lv = this.lv, P = this.sys.particles, em = this.em, rng = this.rng, t = this.sys.time;
    const gy = this.sys.ground(s.x, s.z);
    em.groundY = gy;
    const rise = easeOut(this.age / 0.4);               // ignition: the column shoots up
    const endT = this.ending ? this.endT : 0;
    const live = 1 - endT;
    const breathe = 1 + 0.068 * Math.sin(t * 3.1) + 0.034 * Math.sin(t * 7.3);
    // lean precesses slowly; wobble travels up the column
    this.leanA += dt * 0.5;
    const sp = Math.hypot(this.vx, this.vz), mv = Math.min(1, sp / 3);
    const wantX = Math.cos(this.leanA) * 0.22 * rt * (1 - mv) - (sp > 0.01 ? this.vx / sp : 0) * 0.45 * rt * mv;
    const wantZ = Math.sin(this.leanA) * 0.22 * rt * (1 - mv) - (sp > 0.01 ? this.vz / sp : 0) * 0.45 * rt * mv;
    const lk = Math.min(1, dt * 3); this.lx += (wantX - this.lx) * lk; this.lz += (wantZ - this.lz) * lk;
    const leanX = this.lx, leanZ = this.lz;
    const lift = endT * endT * H * 0.6;                 // end: the column lifts off and stretches upward
    const hh = H * (0.08 + 0.92 * rise) * (1 + endT * 0.35);
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i], k = this.shellK[i], e0 = this.shellE[i];
      m.mesh.position.set(s.x, gy - 0.15 + lift, s.z);
      m.mesh.scale.set(rt * k * breathe, hh, rt * k * breathe);
      // sway in object units (object x/z are scaled by rt·k) → divide so all shells bend together
      const sc = 1 / (rt * k);
      m.u.uSway.value.set(leanX * sc, leanZ * sc, 0.12 * rt * sc, 0.8);
      m.erode = e0 + (1 - rise) * (1 - e0) * 0.6 + endT * (1 - e0) * 1.1;
      m.intensity = this.shellI[i] * (0.92 + 0.08 * Math.sin(t * 9 + i * 1.7)) * (1 - endT * 0.5);
    }
    // flame arcs: broken helical accents hugging the shell at varying radius / height
    const spin = t * (2.0 + lv * 0.5);
    for (let k = 0; k < this.ribs.length; k++) {
      const r = this.ribs[k], o = k * 4, ph = this.ribP[o], h0 = this.ribP[o + 1], hs = this.ribP[o + 2], rm = this.ribP[o + 3];
      for (let i = 0; i < RIB_PTS; i++) {
        const u = i / (RIB_PTS - 1), v = Math.min(1, h0 + u * hs * rise);
        const rad = (rb + (rt - rb) * Math.pow(v, 1.6)) * rm;
        const a = ph + u * 0.55 * TAU + spin * (1 + v * 0.5);
        r.setPoint(i, s.x + Math.cos(a) * rad + leanX * v * v, gy + v * hh + lift, s.z + Math.sin(a) * rad + leanZ * v * v);
      }
      r.n = RIB_PTS; r.width = 0.18 + 0.04 * R; r.alpha = rise * live; r.commit();
    }
    for (let k = 0; k < this.sweeps.length; k++) {
      const r = this.sweeps[k], ph = k * Math.PI + 0.7;
      for (let i = 0; i < RIB_PTS; i++) {
        const u = i / (RIB_PTS - 1);
        const a = ph + u * 0.55 * TAU + spin * 0.8;
        const rad = rb * 1.2 + (R * 0.85 - rb * 1.2) * (1 - u);
        r.setPoint(i, s.x + Math.cos(a) * rad, gy + 0.25 + u * u * 1.6, s.z + Math.sin(a) * rad);
      }
      r.n = RIB_PTS; r.width = 0.22 + 0.04 * R; r.alpha = rise * live * 0.8; r.commit();
    }
    // ground decals follow the (roaming) tornado
    if (!this.ending) {
      this.cracks.p0 = smooth(0.1, 0.8, this.age);
      this.contact.alpha = 0.85 + 0.15 * Math.sin(t * 11);
      for (const d of this.grounds) { d.x = s.x; d.z = s.z; d.commit(); }
    }
    this.lamp.set(s.x + leanX * 0.2, gy + 2.5, s.z + leanZ * 0.2); this.lamp.intensity = 22 * R * (0.3 + 0.7 * rise);
    this.hazeFx.at(s.x, gy, s.z); this.hazeFx.u.uStrength.value = 0.016 * live * rise;
    // particles (rates per second × dt; P.count() applies quality + budget)
    em.vx = s.vx; em.vz = s.vz; em.vy = 0;
    const rs = (0.6 + R / 7.5) * (1 + lv * 0.5) * live * rise * dt;
    // embers spiralling up the funnel: orbit near the shell, slightly inward, rising
    em.at(s.x, gy, s.z);
    P.orbit(EMBER_UP, 80 * rs, em, rb * 0.9, rb * 1.6, [2.8, 4.2], [0.2, 0.6], [H * 0.2, H * 0.35], 0, H * 0.4);
    // body flames: spawned on the funnel surface in height bands, swirling with the column
    for (let b = 0; b < 4 && !this.ending; b++) {
      const v0 = 0.08 + b * 0.18, rad = rb + (rt - rb) * Math.pow(v0 + 0.09, 1.6);
      em.at(s.x + leanX * v0 * v0, gy + v0 * hh, s.z + leanZ * v0 * v0); em.size = 0.5 + rad * 0.16;
      P.orbit(BODY_FLAME, 16 * rs * (1.2 - b * 0.2), em, rad * 0.8, rad * 1.05, [2.2, 3.2], [0.1, 0.4], [1.0, 2.0], 0, hh * 0.18);
    }
    em.size = 1; em.at(s.x, gy, s.z);
    // a few embers flung out of the top half
    const nOut = P.count(14 * rs, 3);
    for (let i = 0; i < nOut; i++) {
      const v = rng.range(0.4, 0.9), a = rng.next() * TAU, rad = (rb + (rt - rb) * Math.pow(v, 1.6));
      const sp = rng.range(4, 8), c = Math.cos(a), sn = Math.sin(a);
      P.spawn(EMBER_OUT, em, s.x + c * rad + leanX * v * v, gy + v * hh, s.z + sn * rad + leanZ * v * v, (c - sn) * sp + s.vx, sp * 0.3, (sn + c) * sp + s.vz);
    }
    // dark rock chunks orbiting the base
    P.orbit(ROCK, 4 * rs, em, rb * 1.4, rb * 2.4, [1.6, 2.4], [-0.3, 0.1], [0.4, 1.2], 0.3, 1.6);
    // skirt: dust + low flames sucked inward from the hit radius toward the waist
    em.at(s.x, gy + 0.3, s.z);
    P.orbit(SKIRT_DUST, 9 * rs, em, R * 0.75, R * 1.0, [1.0, 1.6], [-(R - rb) * 0.7, -(R - rb) * 0.5], [0, 0.4], 0, 0.3);
    em.size = 0.7 + R / 10;
    P.orbit(SKIRT_FLAME, 26 * rs, em, rb * 1.1, R * 0.7, [1.6, 2.4], [-R * 0.5, -R * 0.3], [1.0, 2.0], 0, 0.4);
    em.size = 1;
    // smoke shearing off the top third (drifts with the wind side)
    em.at(s.x + leanX, gy + hh * 0.82 + lift, s.z + leanZ); em.vx = s.vx + 1.2; em.vz = s.vz + 0.4;
    P.ring(SMOKE_TOP, 5 * rs, em, rt * 0.75, 0.8, 0.5, 0.6, rt * 0.2);
    P.ring(SMOKE_LIT, 3 * rs, em.at(s.x + leanX * 0.6, gy + hh * 0.65 + lift, s.z + leanZ * 0.6), rt * 0.7, 0.5, 0.4, 0.5);
    em.vx = em.vz = 0;
  }
}

// ---- tornadoTrail: burning strip segment -------------------------------------------------------------------------
const TRAIL_FLAME: PSpec = {
  blend: 'alpha', life: [0.35, 0.6], size: [0.4, 0.7], sizeEnd: 0.3, speed: [0.3, 0.8], gravity: -2, drag: 1.5,
  sprite: SPRG.flame, orient: Orient.Upright, rot: [-0.25, 0.25], ramp: RAMP.fire, ramp0: [0.6, 0.75], ramp1: 0.3, rampTex: 0.85,
  intensity: [1.3, 1.7], alpha: [0.6, 0.85], additive: 0.3, fadeIn: 0.1, fadeOut: 0.45, priority: 3,
};
const TRAIL_FLARE: PSpec = { ...TRAIL_FLAME, size: [0.7, 1.2], speed: [1, 2.5], priority: 2 };
class TornadoTrailVisual extends EntityVisual {
  private scorch!: Decal; private glow!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const r = Math.max(0.6, s.radius);
    const sc = this.scorch = this.decal(DecalType.Scorch); sc.x = s.x; sc.z = s.z; sc.size(r * 1.1); sc.rot = this.rng.next() * TAU;
    sc.color = [0.03, 0.015, 0.01]; sc.color2 = [1.2, 0.18, 0.02]; sc.seed = this.rng.next(); sc.fadeIn = 0.2;
    const g = this.glow = this.decal(DecalType.Glow); g.x = s.x; g.z = s.z; g.size(r * 1.4); g.color = [0.45, 0.08, 0.01]; g.fadeIn = 0.1;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power) * this.fade, flare = s.dataLen > 0 && s.data[0] > 0.5 ? 1 : 0, r = Math.max(0.6, s.radius);
    this.scorch.p0 = 0.4 + 0.4 * pw + 0.2 * flare; this.scorch.alpha = 0.6 * pw; this.scorch.commit();
    this.glow.alpha = (0.12 + 0.5 * flare) * pw; this.glow.commit();
    if (dt <= 0 || pw < 0.1) return;
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.05, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
    P.disc(flare ? TRAIL_FLARE : TRAIL_FLAME, (flare ? 14 : 3) * r * dt * pw, em, r * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

// ---- emberBolt ----------------------------------------------------------------------------------------------------
const BOLT_CORE: PSpec = { life: [0.05, 0.06], size: [0.55, 0.65], sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.85, ramp1: 0.8, intensity: [1.6, 1.8], fadeIn: 0.2, fadeOut: 0.5, priority: 1 };
const BOLT_SPARK: PSpec = {
  life: [0.2, 0.35], size: [0.05, 0.09], speed: [0.5, 1.5], gravity: 3, sprite: SPR.ember, ramp: RAMP.fire, ramp0: [0.8, 0.92], ramp1: 0.5,
  intensity: [2, 3], fadeOut: 0.5, priority: 3,
};
class EmberBoltVisual extends EntityVisual {
  private trail!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.15; this.fade = 1;
    const t = this.trail = this.ribbon(1);
    t.tex = RibbonTex.Flame; t.noise = 0.6; t.scroll = 3; t.uvScale = 0.7; t.seed = this.rng.next();
    t.halo = [1.6, 0.3, 0.04]; t.core = [2.4, 1.1, 0.25]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0; t.width = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power + 0.3) * this.fade;
    if (!this.ending) { const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.12, 8); t.alpha = 0.9 * pw; t.commit(); }
    if (dt <= 0) return;
    const P = this.sys.particles, em = this.em;
    em.at(s.x, s.y, s.z); em.groundY = this.sys.ground(s.x, s.z); em.vx = em.vy = em.vz = 0; em.intensity = pw;
    P.point(BOLT_CORE, 1, em); P.point(BOLT_SPARK, 18 * dt, em);
    em.intensity = 1;
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.15); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

export function registerInfernoTornado(sys: VfxSystem): void {
  sys.register('tornadoTrail', () => new TornadoTrailVisual());
  sys.register('emberBolt', () => new EmberBoltVisual());
  sys.register('infernoTornado', () => new InfernoTornadoVisual());
}

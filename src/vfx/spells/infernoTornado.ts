// 지옥불 토네이도 (infernoTornado, fire + wind fusion) — the hero effect.
// FxEntity: x/z = base centre (roams), radius = gameplay pull/damage radius R (VFX matches it: ground fire ring at R),
// level 1..3 (fusion tier-relative), power 0..1, age/life.
// Build (per ART_DIRECTION §4): MESH 3–5 nested twisting vortex shells (+ dark soot shell) · RIBBONS 4–8 flame ribbons
// spiralling up + 2–3 wide ground-sweep arcs · GROUND fire ring at R, scorch, sigil, glowing cracks, fake-light glow ·
// PARTICLES embers flung out, embers spiralling up, debris sucked in, base flame tongues, base dust, top smoke ·
// LIGHT flickering orange point light · SCREEN heat-haze column, start shock.
// Phases: start 0.7 s (funnel grows out of the ground, sigil draws in) → sustain → end 1.1 s (funnel lifts & erodes).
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

// ---- surfaces -----------------------------------------------------------------------------------------------------
const SOOT: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.02, rampHi: 0.16, rampGain: 1.2, intensity: 0.55, alpha: 0.85, dark: 0.9,
  noiseA: [2, 1.3, 0.18, -0.55], chanA: 'perlin', noiseB: [3, 2, -0.1, -0.35], chanB: 'swirl', mix: 0.75, twist: 1.6, distort: 0.45,
  erode: [0.36, 0.22, 0.05, 0.0], fresnel: [1.5, 0, 0.0, 0.0], maskV: [0.0, 0.22, 0.6, 1.0],
};
const OUTER: SurfacePreset = {
  ramp: RAMP.hellfire, rampLo: 0.3, rampHi: 0.86, rampGain: 1.7, intensity: 2.4,
  noiseA: [3, 1.1, 0.32, -0.85], chanA: 'streaks', noiseB: [2, 1.6, -0.05, -0.45], chanB: 'swirl', mix: 0.6, twist: 1.9, distort: 0.4,
  erode: [0.34, 0.2, 0.07, 0.18], fresnel: [1.4, 0.3, 0.35, 0.0], maskV: [0.0, 0.1, 0.72, 0.98],
};
const MID: SurfacePreset = {
  ramp: RAMP.hellfire, rampLo: 0.45, rampHi: 0.95, rampGain: 1.9, intensity: 3.0,
  noiseA: [4, 1.4, 0.5, -1.15], chanA: 'streaks', noiseB: [3, 2, 0.1, -0.7], chanB: 'perlin', mix: 0.65, twist: 2.4, distort: 0.35,
  erode: [0.38, 0.18, 0.06, 0.2], fresnel: [1.6, 0.2, 0.45, 0.0], maskV: [0.0, 0.08, 0.6, 0.92],
};
const CORE: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.7, rampHi: 1.0, rampGain: 2.2, intensity: 4.2,
  noiseA: [3, 2.2, 0.9, -1.6], chanA: 'streaks', noiseB: [2, 2, 0.2, -1.0], chanB: 'swirl', mix: 0.5, twist: 3.0, distort: 0.3,
  erode: [0.4, 0.2, 0.05, 0.1], fresnel: [2.0, 0.0, 0.6, 0.0], maskV: [0.0, 0.05, 0.42, 0.8],
};
const WISP: SurfacePreset = {   // Lv3 extra: loose outer wind shell, pale gold streaks (wind shape language)
  ramp: RAMP.hellfire, rampLo: 0.55, rampHi: 0.98, rampGain: 2.5, intensity: 1.8,
  noiseA: [5, 0.8, 0.6, -0.5], chanA: 'streaks', noiseB: [2, 1, 0.1, -0.2], chanB: 'perlin', mix: 0.9, twist: 1.2, distort: 0.6,
  erode: [0.5, 0.12, 0.04, 0.3], fresnel: [1.2, 0.2, 0.55, 0.0], maskV: [0.05, 0.25, 0.7, 0.95],
};

// ---- particles ----------------------------------------------------------------------------------------------------
const EMBER_OUT: PSpec = {
  life: [0.7, 1.4], size: [0.1, 0.2], sizeEnd: 0.5, speed: [5, 10], gravity: 7, drag: 0.6, sprite: SPR.spark_core,
  orient: Orient.Stretch, stretch: 0.05, ramp: RAMP.fire, ramp0: [0.85, 1], ramp1: 0.45, intensity: [4, 7], fadeOut: 0.6, ground: true, priority: 2,
};
const EMBER_UP: PSpec = {
  life: [1.2, 2.2], size: [0.1, 0.2], sizeEnd: 0.4, sprite: SPR.ember, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.fire, ramp0: [0.85, 1], ramp1: 0.5, intensity: [4, 8], fadeOut: 0.65, turb: 0.25, turbFreq: 1.5, priority: 2,
};
const DEBRIS_IN: PSpec = {
  blend: 'alpha', life: [1.2, 1.8], size: [0.25, 0.5], sizeEnd: 0.8, sprite: SPRG.rock, spin: [1, 4],
  ramp: RAMP.earth, ramp0: 0.18, ramp1: 0.1, rampTex: 0.6, intensity: 1, alpha: 1, additive: 0, fadeIn: 0.1, fadeOut: 0.8, priority: 3,
};
const DEBRIS_GLOW: PSpec = {   // burning edge of debris (additive, follows the same orbit with a tiny size)
  life: [1.2, 1.8], size: [0.12, 0.22], sprite: SPR.glow_tight, ramp: RAMP.fire, ramp0: 0.85, ramp1: 0.6, intensity: [3, 5], fadeOut: 0.7, priority: 3,
};
const TONGUE: PSpec = {
  life: [0.5, 0.9], size: [1.0, 1.8], sizeEnd: [0.4, 0.7], sprite: SPRG.flame, orient: Orient.Upright,
  ramp: RAMP.hellfire, ramp0: [0.85, 0.98], ramp1: 0.3, rampTex: 0.7, intensity: [2.2, 3.2], fadeIn: 0.15, fadeOut: 0.45, priority: 1,
};
const DUST: PSpec = {
  blend: 'alpha', life: [1.6, 2.6], size: [2.0, 3.5], sizeEnd: [1.4, 1.9], sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.earth, ramp0: 0.42, ramp1: 0.3, rampTex: 0.5, intensity: 0.75, alpha: [0.25, 0.4], fadeIn: 0.2, fadeOut: 0.5, ground: true, drag: 0.8, priority: 3,
};
const TOP_SMOKE: PSpec = {
  blend: 'alpha', life: [2, 3], size: [2.5, 4], sizeEnd: [1.6, 2.2], sprite: SPRG.smoke, spin: [0.1, 0.4], gravity: -0.6, drag: 0.4,
  ramp: RAMP.fire, ramp0: 0.12, ramp1: 0.03, rampTex: 0.6, intensity: 0.8, alpha: [0.35, 0.55], fadeIn: 0.15, fadeOut: 0.5, priority: 3,
};
const BASE_FLARE: PSpec = {
  life: [0.4, 0.7], size: [2.5, 4], sizeEnd: 1.4, sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.6, intensity: [1.5, 2.2], fadeIn: 0.2, priority: 2,
};

const RIB_PTS = 40;

export class InfernoTornadoVisual extends EntityVisual {
  private shells: MeshFx[] = [];
  private shellK: number[] = [];          // radius multiplier per shell
  private shellE: number[] = [];          // base erosion threshold per shell
  private ribs: Ribbon[] = [];
  private ribPhase: number[] = [];
  private sweeps: Ribbon[] = [];
  private ring!: Decal; private scorch!: Decal; private sigil!: Decal; private glow!: Decal; private cracks!: Decal;
  private lamp!: VLight; private hazeFx!: DistortFx; private grounds: Decal[] = [];
  private R = 3; private H = 9; private lv = 0; private spinA = 0; private grow = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 1.1;
    this.R = Math.max(1, s.radius); this.H = this.R * 3;
    this.lv = clamp01((s.level - 1) / 2);              // 0 at Lv1 … 1 at Lv3
    const R = this.R, lv = this.lv;
    this.shells.length = 0; this.shellK.length = 0; this.shellE.length = 0; this.ribs.length = 0; this.ribPhase.length = 0; this.sweeps.length = 0;
    // mesh shells: outer → inner. Geometry is unit (radius ≈ 1 at top, height 1) and leans; scale per shell.
    const lean = 0.22;
    const add = (geo: ReturnType<typeof Geo.vortex>, p: SurfacePreset, k: number, blend: 'add' | 'alpha' = 'add') => {
      const m = this.mesh(geo, p, blend); m.seed = this.rng.next() * 10; this.shells.push(m); this.shellK.push(k); this.shellE.push(p.erode ? p.erode[0] : 0.3); return m;
    };
    add(Geo.vortex(0.24, 1, 1.35, 0.05, 48, 40, lean), SOOT, 1.22, 'alpha');
    if (lv > 0.5) add(Geo.vortex(0.3, 1.05, 1.2, 0.08, 48, 32, lean), WISP, 1.38);
    add(Geo.vortex(0.2, 1, 1.4, 0.04, 48, 40, lean), OUTER, 1.08);
    add(Geo.vortex(0.16, 0.92, 1.55, 0.0, 48, 40, lean), MID, 0.78);
    if (lv > 0.25) add(Geo.vortex(0.14, 0.85, 1.6, 0.0, 40, 32, lean), MID, 0.56);
    add(Geo.vortex(0.08, 0.6, 1.8, 0.0, 32, 32, lean), CORE, 0.42);
    // helical flame ribbons
    const nr = 4 + Math.round(lv * 3);
    for (let i = 0; i < nr; i++) {
      const r = this.ribbon(1);
      r.tex = RibbonTex.Flame; r.noise = 0.85; r.scroll = 1.4; r.uvScale = 0.22; r.seed = this.rng.next();
      r.halo = [3.2, 1.05, 0.22]; r.core = [4.5, 2.6, 0.9]; r.coreWidth = 0.28; r.taper0 = 0.35; r.taper1 = 1; r.tipSoft = 0.18;
      this.ribs.push(r); this.ribPhase.push((i / nr) * TAU + this.rng.sym(0.3));
    }
    // wide ground-sweep arcs (concept: spirals sweeping around the base)
    const ns = 2 + Math.round(lv);
    for (let i = 0; i < ns; i++) {
      const r = this.ribbon(2);
      r.tex = RibbonTex.Flame; r.noise = 0.9; r.scroll = 1.8; r.uvScale = 0.16; r.seed = this.rng.next();
      r.halo = [2.6, 0.8, 0.15]; r.core = [4, 2.2, 0.7]; r.coreWidth = 0.22; r.taper0 = 0.0; r.taper1 = 1; r.tipSoft = 0.25;
      this.sweeps.push(r);
    }
    // ground
    const gx = s.x, gz = s.z;
    this.scorch = this.decal(DecalType.Scorch); this.scorch.hx = this.scorch.hz = R * 1.25; this.scorch.color = [0.02, 0.012, 0.01]; this.scorch.color2 = [2.5, 0.7, 0.12]; this.scorch.p0 = 1; this.scorch.seed = this.rng.next(); this.scorch.fadeIn = 0.8;
    this.glow = this.decal(DecalType.Glow); this.glow.hx = this.glow.hz = R * 2.0; this.glow.color = [0.9, 0.3, 0.06];
    this.cracks = this.decal(DecalType.Cracks); this.cracks.hx = this.cracks.hz = R * 0.95; this.cracks.cell = RAMP.fire; this.cracks.color = [3.2, 2.6, 2.0]; this.cracks.p0 = 0; this.cracks.seed = this.rng.next();
    this.ring = this.decal(DecalType.FireRing); this.ring.hx = this.ring.hz = R * 1.12; this.ring.cell = RAMP.hellfire; this.ring.p2 = 0.14; this.ring.p3 = 2.5; this.ring.color = [2.4, 2.0, 1.8]; this.ring.fadeIn = 0.5; this.ring.spin = 0.6;
    this.sigil = this.decal(DecalType.Sigil); this.sigil.hx = this.sigil.hz = R * 0.98; this.sigil.cell = 0; this.sigil.color = [3.4, 1.7, 0.45]; this.sigil.color2 = [1.2, 0.35, 0.05]; this.sigil.spin = -0.35; this.sigil.p0 = 0; this.sigil.p3 = 3; this.sigil.alpha = 0.85;
    this.grounds.length = 0; this.grounds.push(this.scorch, this.glow, this.cracks, this.ring, this.sigil);
    for (const d of this.grounds) { d.x = gx; d.z = gz; d.commit(); }
    // light + haze
    const gy = this.em.groundY;
    this.lamp = this.light(gx, gy + this.H * 0.3, gz, 1, 0.45, 0.12, 90 * R, R * 7, 0.4, 0, 0.7);
    this.hazeFx = this.haze(gx, gy, gz, R * 2.6, this.H * 1.05, 0.0, 2);
    // start: ground shock + base flare burst
    this.sys.screen.shock(gx, gy, gz, R * 2.2, 0.035, 0.6, 0.1);
    this.em.at(gx, gy + 0.6, gz);
    this.sys.particles.ring(BASE_FLARE, 6 + 4 * lv, this.em, R * 0.4, 1, 0.2);
    this.sys.particles.ring(DUST, 10 + 8 * lv, this.em.at(gx, gy + 0.4, gz), R * 0.7, 1, 0.1, 0.6, R * 0.2);
    this.sys.feedback.shake(0.12 + 0.08 * lv);
    this.spinA = this.rng.next() * TAU; this.grow = 0;
  }

  protected onUpdate(s: FxState, dt: number): void { this.animate(s, dt, 0); }
  protected override onEnd(s: FxState): void {
    const now = this.sys.time;
    for (const r of this.ribs) r.fadeAway(now, 0.7);
    for (const r of this.sweeps) r.fadeAway(now, 0.5);
    this.ring.fadeAway(now, 0.8); this.sigil.fadeAway(now, 0.9); this.glow.fadeAway(now, 1.0); this.cracks.fadeAway(now, 1.6);
    this.scorch.fadeAway(now, 4.5);
    this.lamp.release(1.0);
    // dissipating puff of smoke from the top
    this.em.at(s.x, this.em.groundY + this.H * 0.85, s.z);
    this.sys.particles.disc(TOP_SMOKE, 6 + 6 * this.lv, this.em, this.R * 0.8, 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.animate(s, dt, t); }

  private animate(s: FxState, dt: number, endT: number): void {
    const R = this.R, H = this.H, lv = this.lv, P = this.sys.particles, em = this.em, rng = this.rng;
    const gy = this.sys.ground(s.x, s.z);
    em.groundY = gy;
    const start = smooth(0, 0.7, this.age);
    this.grow = easeOut(this.age / 0.7);
    const live = this.ending ? 1 - endT : 1;
    this.spinA += dt * 0.9;
    // shells: height grows during start, lifts during end; erosion from dissolve-in / dissolve-out
    const lift = this.ending ? endT * H * 0.25 : 0;
    const hh = H * (0.15 + 0.85 * this.grow) * (1 + endT * 0.1);
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i], k = this.shellK[i];
      m.mesh.position.set(s.x, gy - 0.2 + lift, s.z);
      m.mesh.scale.set(R * k, hh, R * k);
      m.mesh.rotation.y = this.spinA * 0.6;          // same precession for all shells → coherent lean
      const base = this.shellE[i];
      m.erode = base + (1 - start) * (1 - base) * 0.9 + endT * (1 - base);
    }
    // ribbons: helices hugging the funnel, rotating faster near the top
    const spin = this.sys.time * (2.2 + lv * 0.6);
    for (let k = 0; k < this.ribs.length; k++) {
      const r = this.ribs[k], ph = this.ribPhase[k];
      const turns = 1.6 + (k % 2) * 0.4;
      const span = 0.12 + 0.82 * this.grow;
      for (let i = 0; i < RIB_PTS; i++) {
        const v = (i / (RIB_PTS - 1)) * span + 0.04;
        const rad = R * (0.3 + 0.95 * Math.pow(v, 1.3)) * (1.12 + 0.1 * Math.sin(ph * 3 + v * 7 + this.sys.time * 2));
        const a = ph + v * turns * TAU + spin * (0.8 + v * 0.6);
        const lx = 0.22 * R * v * v * Math.cos(this.spinA * 0.6);     // follow the lean of the shells
        const lz = 0.22 * R * v * v * -Math.sin(this.spinA * 0.6);
        r.setPoint(i, s.x + Math.cos(a) * rad + lx, gy + v * hh * 0.98 + lift, s.z + Math.sin(a) * rad + lz);
      }
      r.n = RIB_PTS; r.width = R * (0.2 + 0.06 * lv); r.alpha = start; r.commit();
    }
    for (let k = 0; k < this.sweeps.length; k++) {
      const r = this.sweeps[k], ph = k * (TAU / this.sweeps.length) + 0.5;
      for (let i = 0; i < RIB_PTS; i++) {
        const v = i / (RIB_PTS - 1);
        const a = ph + v * 1.35 * TAU + spin * 0.9;
        const rad = R * (1.55 - 0.65 * v) * (0.85 + 0.15 * this.grow);
        r.setPoint(i, s.x + Math.cos(a) * rad, gy + 0.35 + v * v * H * 0.28, s.z + Math.sin(a) * rad);
      }
      r.n = RIB_PTS; r.width = R * 0.22; r.alpha = start * 0.9; r.commit();
    }
    // ground decals follow the (roaming) tornado
    if (!this.ending) {
      this.sigil.p0 = clamp01(this.age / 0.6);
      this.cracks.p0 = smooth(0.1, 0.9, this.age) * 1.0;
      for (const d of this.grounds) { d.x = s.x; d.z = s.z; d.commit(); }
    }
    // light & haze
    this.lamp.set(s.x, gy + H * 0.3, s.z); this.lamp.intensity = 90 * R * (0.4 + 0.6 * start);
    this.hazeFx.at(s.x, gy, s.z); this.hazeFx.u.uStrength.value = 0.018 * live * start;
    // particles (rates per second × dt; P.count() applies quality + budget)
    em.vx = s.vx; em.vz = s.vz; em.vy = 0;
    const rs = (R / 3) * (1 + lv * 0.6) * live * dt;
    em.at(s.x, gy, s.z);
    // embers flung outward from random heights
    const nOut = P.count(55 * rs, 2);
    for (let i = 0; i < nOut; i++) {
      const v = rng.next() * 0.6, a = rng.next() * TAU, rad = R * (0.3 + 0.9 * Math.pow(v, 1.3));
      const sp = rng.range(5, 10) * (R / 4 + 0.4), c = Math.cos(a), sn = Math.sin(a);
      P.spawn(EMBER_OUT, em, s.x + c * rad, gy + v * hh, s.z + sn * rad, (c - sn * 0.8) * sp + s.vx, sp * 0.45, (sn + c * 0.8) * sp + s.vz);
    }
    em.size = 0.9 + R / 10;
    P.orbit(EMBER_UP, 70 * rs, em, R * 0.25, R * 1.05, [2.6, 4.2], [R * 0.08, R * 0.25], [H * 0.18, H * 0.32], 0, H * 0.3);
    em.size = 1;
    P.orbit(DEBRIS_IN, 8 * rs, em, R * 1.6, R * 2.3, [1.2, 2.0], [-R * 1.1, -R * 0.8], [0.6, 2.2], 0.2, 1.0);
    P.orbit(DEBRIS_GLOW, 6 * rs, em, R * 1.6, R * 2.3, [1.2, 2.0], [-R * 1.1, -R * 0.8], [0.6, 2.2], 0.2, 1.0);
    em.size = R / 3;
    em.at(s.x, gy + 0.1, s.z);
    P.ring(TONGUE, 22 * rs, em, R * 0.55, 0.15, 2.4, 1.2, R * 0.35);
    em.size = R / 3.2;
    P.ring(DUST, 7 * rs, em.at(s.x, gy + 0.3, s.z), R * 1.05, 0.6, 0.05, 1.3, R * 0.25);
    em.size = R / 3.5;
    P.disc(TOP_SMOKE, 3.5 * rs, em.at(s.x + 0.22 * R * Math.cos(this.spinA * 0.6), gy + hh * 0.95 + lift, s.z - 0.22 * R * Math.sin(this.spinA * 0.6)), R * 0.9, 0.6);
    em.size = 1;
  }

}

export function registerInfernoTornado(sys: VfxSystem): void {
  sys.register('infernoTornado', () => new InfernoTornadoVisual());
}

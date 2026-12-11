// 프리즘 광선 prismRay (casting model v2: channel × direction). FxEntity 'prismRay': x,z = player, y = chest (+1.3);
// dx,dz = current beam direction (turn-rate capped); length = reach; radius = HALF-width (hit capsule); phase 1 active /
// 2 ending (power fades over 0.15 s); data[3..4] refraction point, data[5] = 1 while refracting (two sub-beams at the
// beam yaw ±30°, 8 m), data[6] twin offset (Lv5 = two entities, each drawn on its own). life = Infinity while held.
// Layers: MESH soft sheath cylinder at the hit radius (additive, streaming light streaks, rim-faded) · RIBBONS thin
// white-gold core, a faint ground line under the beam (reach), refraction sub-beams · PARTICLES origin flare at the
// hands, impact sparks + glow where the beam ends, motes drifting along the beam · GROUND warm glow under the end ·
// LIGHT one pale-gold light along the beam. A sustained effect: dimmer than the one-shot spells; everything ramps with
// `power` (no pop on start / release) and the beam shoots out to its reach over 0.12 s.
// sanctumPrisms 성광의 프리즘 (spellId): each 'prismRay' starts AT THE PRISM (x,z), 3 (Lv3: 5) thinner beams fanned
// over ±0.3–0.35 rad. Five beams are on screen continuously, so each is cut down: thinner core, a fainter sheath and
// ground line, no hand flare (the prism node glows instead), half the motes / sparks, and only the centre beam keeps a
// light. 'sanctumPrism' (new): the prism node 2.5 m ahead at chest height — a small faceted gold-white crystal
// (bipyramid, alpha body + faint additive rim) turning slowly, a soft glow, one pale-gold light, a warm spot on the
// ground, and the STALK: a short white-gold beam from the player's hands into the crystal.
import * as THREE from 'three';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut } from './common';

const SHEATH: SurfacePreset = {
  // soft volumetric falloff: low-power fresnel with a full rim alpha fade → only the middle of the cross-section glows,
  // the edges melt into the ground (the ground and enemies stay visible through it)
  ramp: RAMP.light, rampLo: 0.45, rampHi: 0.68, rampGain: 1.3, intensity: 0.34,
  noiseA: [2, 6, 0.1, -2.6], chanA: 'streaks', noiseB: [1, 3, -0.2, -1.2], chanB: 'perlin', mix: 0.35, distort: 0.25,
  erode: [-0.1, 0.7, 0.03, 0.0], fresnel: [0.55, 0.0, 1.0, 0], maskV: [0.0, 0.03, 0.9, 1.0],
};

const FLARE: PSpec = { life: [0.05, 0.07], size: [1.1, 1.3], sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.8, ramp1: 0.72, intensity: [0.8, 0.9], fadeIn: 0.2, fadeOut: 0.6, priority: 0 };
const STAR: PSpec = { life: [0.06, 0.08], size: [0.8, 1.0], sprite: SPR.star_4pt, ramp: RAMP.light, ramp0: 0.88, ramp1: 0.8, intensity: [1.0, 1.2], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const END_GLOW: PSpec = { life: [0.05, 0.07], size: [1.0, 1.2], sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.78, ramp1: 0.7, intensity: [0.7, 0.8], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const SPARK: PSpec = {
  life: [0.2, 0.4], size: [0.05, 0.09], speed: [2, 5], drag: 2.5, gravity: 5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03,
  ramp: RAMP.light, ramp0: [0.88, 0.98], ramp1: 0.65, intensity: [2.5, 4], fadeOut: 0.5, ground: true, priority: 2,
};
const MOTE: PSpec = {
  life: [0.5, 0.9], size: [0.07, 0.13], speed: [0.1, 0.4], sprite: SPRG.sparkle, spin: [1, 3], ramp: RAMP.light, ramp0: 0.92, ramp1: 0.75,
  intensity: [1.6, 2.4], turb: 0.12, fadeIn: 0.2, fadeOut: 0.5, priority: 3,
};

const UP = new THREE.Vector3(0, 1, 0), DIR = new THREE.Vector3(), EUL = new THREE.Euler();
const GN = 8, LN = 8;
const FRINGE_WARM: [number, number, number] = [0.9, 0.28, 0.05], FRINGE_COOL: [number, number, number] = [0.12, 0.38, 1.1];

export class PrismRayVisual extends EntityVisual {
  private sheath!: MeshFx; private core!: Ribbon; private ground!: Ribbon; private sub0!: Ribbon; private sub1!: Ribbon; private fringe: Ribbon[] = [];
  private endGlow!: Decal; private lamp!: VLight;
  private lv = 0; private refr = 0; private rx = 0; private rz = 0; private fade = 1;
  /** sanctumPrisms beam (starts at the prism, thinner, dimmer); `centre` = the middle beam (keeps the light) */
  private sanct = false; private centre = true;

  protected onInit(s: FxState): void {
    this.endDuration = 0.18;
    this.sanct = s.spellId === 'sanctumPrisms';
    this.centre = !this.sanct || !(s.dataLen > 6 && Math.abs(s.data[6]) > 0.01);
    this.lv = this.sanct ? 0.5 : clamp01((s.level - 1) / 4); this.refr = 0; this.fade = 1;
    this.sheath = this.mesh(Geo.beam(24, 12), SHEATH, 'add');
    this.sheath.seed = this.rng.next() * 10;
    const c = this.core = this.ribbon(0);
    c.tex = RibbonTex.Plain; c.noise = 0.25; c.scroll = 3; c.uvScale = 0.4; c.seed = this.rng.next(); c.taper0 = 0.7; c.taper1 = 0.85;
    c.halo = [0.9, 0.62, 0.2]; c.core = [2.4, 2.2, 1.6]; c.coreWidth = 0.38;
    if (this.sanct) { c.halo = [0.7, 0.48, 0.15]; c.core = [1.7, 1.55, 1.15]; }
    const g = this.ground = this.ribbon(2);
    g.facing = Facing.Ground; g.tex = RibbonTex.Plain; g.noise = 0.4; g.scroll = 1.5; g.uvScale = 0.3; g.seed = this.rng.next();
    g.halo = [0.3, 0.2, 0.05]; g.coreWidth = 0; g.tipSoft = 0.1;
    this.sub0 = this.subBeam(); this.sub1 = this.subBeam();
    // prismatic fringe on the refraction sub-beams only: a warm and a cool thread splitting off each side
    this.fringe.length = 0;
    for (let i = 0; i < 4; i++) {
      const f = this.ribbon(2);
      f.tex = RibbonTex.Plain; f.noise = 0.35; f.scroll = 3; f.uvScale = 0.5; f.seed = this.rng.next(); f.coreWidth = 0;
      f.halo = (i & 1) === 0 ? FRINGE_WARM : FRINGE_COOL; f.taper0 = 0.4; f.taper1 = 1; f.alpha = 0;
      this.fringe.push(f);
    }
    this.endGlow = this.decal(DecalType.Glow); this.endGlow.color = [0.55, 0.4, 0.12];
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.82, 0.45, 0, 6, 0.08, 1);
    this.pose(s, 0);
  }
  private subBeam(): Ribbon {
    const r = this.ribbon(1);
    r.tex = RibbonTex.Plain; r.noise = 0.3; r.scroll = 3; r.uvScale = 0.4; r.seed = this.rng.next();
    r.halo = [0.8, 0.55, 0.16]; r.core = [1.5, 1.35, 0.9]; r.coreWidth = 0.3; r.taper0 = 1; r.taper1 = 0.15; r.alpha = 0;
    return r;
  }

  protected onUpdate(s: FxState, dt: number): void {
    const want = s.dataLen > 5 && s.data[5] > 0.5 ? 1 : 0;
    if (want) { this.rx = s.data[3]; this.rz = s.data[4]; }
    // refraction flag is re-evaluated every 0.1 s tick: smooth it so the sub-beams do not flicker
    this.refr += (want - this.refr) * Math.min(1, dt * (want ? 18 : 6));
    this.pose(s, dt);
  }

  private pose(s: FxState, dt: number): void {
    const sys = this.sys, lv = this.lv;
    const pw = clamp01(s.power) * this.fade;
    const ext = easeOut(this.age / 0.12);                                   // shoots out to its reach
    const L = Math.max(0.5, s.length * ext), r = s.radius, sanct = this.sanct, sk = sanct ? 0.5 : 1;
    const o0 = sanct ? 0.25 : 0.4;
    const x0 = s.x + s.dx * o0, z0 = s.z + s.dz * o0, y = s.y;
    const x1 = s.x + s.dx * L, z1 = s.z + s.dz * L;
    // sheath = hit capsule (half-width radius); a slow breathing keeps it alive
    const breathe = 1 + 0.05 * Math.sin(this.age * 9 + s.seed * 6);
    const m = this.sheath.mesh;
    DIR.set(s.dx, 0, s.dz).normalize();
    m.quaternion.setFromUnitVectors(UP, DIR);
    m.position.set(x0, y, z0);
    const sr = sanct ? 0.8 : 1;
    m.scale.set(r * sr * breathe * (0.7 + 0.3 * pw), Math.max(0.1, L - o0), r * sr * breathe * (0.7 + 0.3 * pw));
    this.sheath.alpha = pw * (sanct ? 0.6 : 1);
    this.sheath.u.uNoiseA.value.y = Math.max(1, (L - 0.4) / 2.2);         // streak density per metre, not per beam
    this.sheath.u.uNoiseB.value.y = Math.max(1, (L - 0.4) / 4);
    // core ribbon (camera-facing): thin, white-gold
    const c = this.core;
    // (no tipSoft on these: a zero-width end vertex is culled by the ribbon shader and takes its whole segment with it)
    for (let i = 0; i < LN; i++) { const t = i / (LN - 1); c.setPoint(i, x0 + (x1 - x0) * t, y, z0 + (z1 - z0) * t); }
    c.n = LN;
    c.width = (sanct ? 0.1 : 0.17 + 0.06 * lv) * (0.6 + 0.4 * pw); c.alpha = pw * (sanct ? 0.85 : 1); c.commit();
    // ground line under the beam: shows the reach on the ground
    const g = this.ground;
    for (let i = 0; i < GN; i++) {
      const t = i / (GN - 1), x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      g.setPoint(i, x, sys.ground(x, z) + 0.03, z);
    }
    g.n = GN; g.width = r * (sanct ? 0.8 : 1.1); g.alpha = (sanct ? 0.3 : 0.55) * pw; g.commit();
    // refraction fan
    const ra = this.refr * pw;
    for (let k = 0; k < 2; k++) {
      const sb = k === 0 ? this.sub0 : this.sub1;
      if (ra < 0.02) {
        if (sb.alpha !== 0) { sb.alpha = 0; sb.commit(); for (let q = 0; q < 2; q++) { const f = this.fringe[k * 2 + q]; f.alpha = 0; f.commit(); } }
        continue;
      }
      const base = Math.atan2(s.dx, s.dz), a = base + (k === 0 ? -1 : 1) * Math.PI / 6;
      const sx = Math.sin(a), sz = Math.cos(a), l = 8 * (0.5 + 0.5 * this.refr);
      for (let i = 0; i < LN; i++) { const t = i / (LN - 1); sb.setPoint(i, this.rx + sx * l * t, y, this.rz + sz * l * t); }
      sb.n = LN; sb.width = r * 0.55; sb.alpha = ra * 0.8; sb.commit();
      for (let q = 0; q < 2; q++) {
        const f = this.fringe[k * 2 + q], side = (q === 0 ? 1 : -1) * (k === 0 ? 1 : -1);
        for (let i = 0; i < LN; i++) {
          const t = i / (LN - 1), off = side * (0.06 + 0.32 * t);     // the spectrum spreads with distance
          f.setPoint(i, this.rx + sx * l * t + sz * off, y, this.rz + sz * l * t - sx * off);
        }
        f.n = LN; f.width = 0.07 + 0.05 * lv; f.alpha = ra * 0.7; f.commit();
      }
    }
    const gy1 = sys.ground(x1, z1);
    const eg = this.endGlow; eg.x = x1; eg.z = z1; eg.size(sanct ? 0.9 : 1.1 + 0.3 * lv); eg.alpha = (sanct ? 0.45 : 0.6) * pw; eg.commit();
    this.lamp.set(s.x + s.dx * L * 0.45, y + 0.3, s.z + s.dz * L * 0.45); this.lamp.distance = L * 0.6 + 3;
    this.lamp.intensity = this.centre ? (sanct ? 12 : 14 + 8 * lv) * pw : 0;
    if (dt <= 0 || pw < 0.04) return;
    const P = sys.particles, em = this.em;
    em.vx = em.vy = em.vz = 0; em.intensity = pw;
    // origin flare at the hands (sanctum: the prism node glows instead)
    if (!sanct) {
      em.at(s.x + s.dx * 0.45, y, s.z + s.dz * 0.45); em.size = 0.8 + 0.25 * lv;
      P.point(FLARE, 1, em); P.point(STAR, 1, em);
    }
    // impact at the end of the beam
    em.at(x1, y, z1); em.groundY = gy1; em.size = sanct ? 0.6 : 0.8 + 0.3 * lv;
    P.point(END_GLOW, 1, em); em.size = 1;
    em.vx = -s.dx * 1.5; em.vz = -s.dz * 1.5; em.vy = 1.2;
    P.sphere(SPARK, (16 + 10 * lv) * dt * sk, em, 0.15);
    em.vx = em.vy = em.vz = 0;
    // refraction point flare
    if (ra > 0.2) { em.at(this.rx, y, this.rz); em.size = 0.7; P.point(END_GLOW, 1, em); em.size = 1; }
    // motes along the beam
    em.at(x0, y, z0); em.groundY = sys.ground(x0, z0) - 2;
    P.line(MOTE, (6 + 4 * lv) * L * dt * sk, em, x1, y, z1);
    em.intensity = 1;
  }

  protected override onEndUpdate(s: FxState, dt: number, t: number): void {
    this.fade = 1 - t;
    this.pose(s, dt);
  }
}

const CRYSTAL: SurfacePreset = {     // faceted gold-white body (alpha: stays a crystal on bright ground)
  ramp: RAMP.light, rampLo: 0.3, rampHi: 0.95, rampGain: 1.5, intensity: 1.0, alpha: 0.95, dark: 0.7,
  noiseA: [2, 2, 0.2, 0.4], chanA: 'caustics', noiseB: [3, 3, -0.1, 0.3], chanB: 'perlin', mix: 0.4,
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [1.2, 0.9, 0, 0], side: 'front',
};
const CRYSTAL_RIM: SurfacePreset = {
  ramp: RAMP.light, rampLo: 0.7, rampHi: 0.95, rampGain: 1.6, intensity: 0.7,
  noiseA: [2, 2, 0.3, 0.6], chanA: 'caustics', mix: 0, erode: [-0.3, 0.1, 0.01, 0], fresnel: [2.2, 0.4, 0, 0.6], side: 'front',
};
const NODE_GLOW: PSpec = { life: [0.05, 0.07], size: [0.7, 0.8], sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.78, ramp1: 0.72, intensity: [0.5, 0.6], fadeIn: 0.2, fadeOut: 0.6, priority: 0 };
const NODE_GLINT: PSpec = { life: [0.25, 0.4], size: [0.35, 0.5], sizeEnd: 0.3, sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.92, ramp1: 0.8, intensity: [1.2, 1.6], fadeIn: 0.2, fadeOut: 0.6, priority: 3 };
const STALK_N = 6;

/** sanctumPrisms node: the floating crystal at the prism point + the stalk of light from the player's hands into it. */
export class SanctumPrismVisual extends EntityVisual {
  private body!: MeshFx; private rim!: MeshFx; private stalk!: Ribbon; private spot!: Decal; private lamp!: VLight;
  private fade = 1; private spin = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2; this.fade = 1; this.spin = this.rng.next() * 6;
    this.body = this.mesh(Geo.shard(0.5, 4, 0.5), CRYSTAL, 'alpha');
    this.rim = this.mesh(Geo.shard(0.5, 4, 0.5), CRYSTAL_RIM, 'add', 2);
    this.body.seed = this.rng.next() * 10; this.rim.seed = this.body.seed;
    const st = this.stalk = this.ribbon(1);
    st.tex = RibbonTex.Plain; st.noise = 0.3; st.scroll = 4; st.uvScale = 0.5; st.seed = this.rng.next(); st.taper0 = 0.8; st.taper1 = 1;
    st.halo = [0.9, 0.62, 0.2]; st.core = [2.0, 1.85, 1.35]; st.coreWidth = 0.4;
    this.spot = this.decal(DecalType.Glow); this.spot.color = [0.5, 0.36, 0.1]; this.spot.fadeIn = 0.1;
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.85, 0.5, 0, 5, 0.08, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, pw = clamp01(s.power) * this.fade, gy = sys.ground(s.x, s.z);
    const grow = easeOut(this.age / 0.15);
    this.spin += dt * 1.6;
    const bob = 0.06 * Math.sin(this.age * 3.1), y = s.y + 0.15 + bob, sc = Math.max(0.001, s.radius * 1.6 * grow);
    const bm = this.body.mesh, rm = this.rim.mesh;
    bm.position.set(s.x, y, s.z); bm.quaternion.setFromEuler(EUL.set(-Math.PI / 2 + 0.12 * Math.sin(this.age * 1.7), this.spin, 0, 'YXZ'));
    rm.position.copy(bm.position); rm.quaternion.copy(bm.quaternion);
    this.body.mesh.scale.set(sc * 0.75, sc * 0.75, sc * 1.25);
    this.rim.mesh.scale.set(sc * 0.8, sc * 0.8, sc * 1.31);
    this.body.alpha = pw; this.rim.alpha = 0.8 * pw;
    // the stalk: player's hands → the crystal (the first beam burns along it)
    const f = sys.focus, sx = f.x + s.dx * 0.45, sz = f.z + s.dz * 0.45, st = this.stalk;
    for (let i = 0; i < STALK_N; i++) { const t = i / (STALK_N - 1); st.setPoint(i, sx + (s.x - sx) * t, s.y, sz + (s.z - sz) * t); }
    st.n = STALK_N; st.width = 0.13 * (0.6 + 0.4 * pw); st.alpha = 0.9 * pw; st.commit();
    const sp = this.spot; sp.x = s.x; sp.z = s.z; sp.size(1.1); sp.alpha = 0.45 * pw; sp.commit();
    this.lamp.set(s.x, y + 0.2, s.z); this.lamp.intensity = 10 * pw;
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em;
    em.vx = em.vy = em.vz = 0; em.groundY = gy; em.at(s.x, y, s.z); em.intensity = pw;
    P.point(NODE_GLOW, 1, em);
    em.at(sx, s.y, sz); em.size = 0.6; P.point(NODE_GLOW, 1, em); em.size = 1;
    em.at(s.x, y, s.z); P.sphere(NODE_GLINT, 2.5 * dt, em, s.radius * 0.6);
    em.intensity = 1;
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

export function registerPrismRay(sys: VfxSystem): void {
  sys.register('prismRay', () => new PrismRayVisual());
  sys.register('sanctumPrism', () => new SanctumPrismVisual());
}

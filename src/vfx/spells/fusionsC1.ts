// M5c Tier B fusions, part 1 (FX_CONTRACT §9.2.6): frozenTide 결빙 해류 (water + ice), waterspout 물기둥 회오리
// (water + wind), mudGolem 진흙 골렘 (water + earth, ALLY), rainbowLens 무지개 렌즈 (water + light), tidalLock 조석 고정
// (water + gravity), rimeSkimmer 서리독 활강체 (ice + poison).
// Rules carried over from the Tier A polish: every signature element has an ALPHA-blended saturated core so it reads on
// the bright map (grove-3); additive glow only on top. Sustained looks stay dimmer than bursts, point lights low.
//
// frozenWave: a curved water wall (arc strip mesh, alpha water body + additive foam crest) at the front distance, spray
//   along the crest. iceSheet: an alpha glossy ice fan (exact hit sector) revealed behind the wave, a sparse additive gloss
//   layer, glints. tideCollision: ice chips + small ring; sheetCrack: cracks + shards along the sector.
// waterspout: a tall spinning water column (vortex mesh, alpha water + additive foam; a venom-green twin cross-fades in
//   when data[1] = toxic), wet base, splash ring, droplets flung off the top; collapses on phase 2. spoutSlam: big splash,
//   wet decal, ring; spoutBounce: smaller.
// mudGolem / mudling (ALLY): a bulky mud body built from lumpy spheres (legs, torso, head, arms) with a friendly
//   warm-blue fresnel outline and glowing blue eyes, a walking bob, arms raised before each slam with a mud fan telegraph,
//   a taunt ripple, and a small HP bar (shared allyBar). mudPrint / mudPit: wet mud decals (pit bubbles). golemSlam: mud
//   splash cone; golemRise / golemCollapse: mud bursts.
// rainbowLens: a floating water lens (alpha water disc + additive rim) and a fan of distinctly coloured rays (alpha
//   saturated band + additive core per ray), secondary rays off puddles. dazzle: a white-gold star glint.
// tidalLock: a wet field with three alpha water rings travelling inward (flow) or outward (ebb), streaks following the
//   current, an edge ring. tidalCrest: crashing ring of splash; tidalCollision: small splash; tidalLock: a frozen-water
//   ring snapping shut.
// rimeSkimmer: a flat ice glider (alpha ice + venom-green rim) with frost-white + venom-green ground trail ribbons.
//   rimeTrail [G]: a frost streak with a green venom smear. crystallize: an ice crown growing on the target.
//   skimPass: chips + green splash; crystalBurst: shards, green cloud, ring.

import * as THREE from 'three';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, lerp, smooth, TAU } from './common';

const em = new Emitter();
type C3 = [number, number, number];

export function shockC(sys: VfxSystem, x: number, z: number, r: number, c: C3, life = 0.4, w = 0.06): void {
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = c; sh.p2 = 0.12; sh.p3 = w; sh.spawn = sys.time; sh.life = life; sh.commit();
}
export function wetC(sys: VfxSystem, x: number, z: number, r: number, tint: C3, glint: C3, life = 3, p0 = 1.5): void {
  const d = sys.decals.alloc(DecalType.Wet); d.x = x; d.z = z; d.size(r); d.rot = sys.rng.next() * TAU; d.color = tint; d.color2 = glint; d.seed = sys.rng.next() * 10;
  d.p0 = p0; d.spawn = sys.time; d.fadeIn = 0.05; d.life = life; d.fadeOut = life * 0.5; d.commit();
}

export function place(m: MeshFx, x: number, y: number, z: number, ry: number, sx: number, sy: number, sz: number): void {
  m.mesh.position.set(x, y, z); m.mesh.rotation.set(0, ry, 0, 'XYZ'); m.mesh.scale.set(sx, sy, sz);
}

// ---------------------------------------------------------------------------------------- shared: arc strip geometry
// A vertical strip over an arc of half angle `ha` around +Z (u = along, v = up), radius 1, height 1. Ends taper unless it is
// a full circle. Cached per rounded half angle.
const ARCS = new Map<number, THREE.BufferGeometry>();
export function arcStripGeo(ha: number, taper = true): THREE.BufferGeometry {
  const key = Math.round(ha * 50) / 50 + (taper ? 0 : 100);
  let g = ARCS.get(key);
  if (g) return g;
  const h = Math.round(ha * 50) / 50, SU = 40, SV = 8, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= SV; j++) for (let i = 0; i <= SU; i++) {
    const u = i / SU, v = j / SV, a = (u * 2 - 1) * h, end = !taper || h > 3.1 ? 0 : Math.pow(Math.abs(u * 2 - 1), 5), top = 1 - end * 0.85;
    pos.push(Math.sin(a), v * top, Math.cos(a)); nor.push(Math.sin(a), 0, Math.cos(a)); uv.push(u * h * 2, v);
  }
  for (let j = 0; j < SV; j++) for (let i = 0; i < SU; i++) { const a = j * (SU + 1) + i, b = a + 1, c = a + SU + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
  ARCS.set(key, g);
  return g;
}

// ---------------------------------------------------------------------------------------- shared: ally HP bar + outline
// Two camera-facing 2-point ribbons above the ally: a dark alpha back and a friendly mint fill (left-anchored).
const BAR_BACK_H: C3 = [0.02, 0.03, 0.04], BAR_BACK_C: C3 = [0.05, 0.06, 0.08];
const BAR_FILL_H: C3 = [0.1, 0.8, 0.45], BAR_FILL_C: C3 = [0.35, 1.2, 0.6];
export function allyBarInit(back: Ribbon, fill: Ribbon): void {
  back.tex = RibbonTex.Plain; back.halo = BAR_BACK_H; back.core = BAR_BACK_C; back.coreWidth = 0.6; back.taper0 = 1; back.taper1 = 1;
  fill.tex = RibbonTex.Plain; fill.halo = BAR_FILL_H; fill.core = BAR_FILL_C; fill.coreWidth = 0.5; fill.taper0 = 1; fill.taper1 = 1;
}
export function allyBarPose(back: Ribbon, fill: Ribbon, x: number, y: number, z: number, w: number, frac: number, alpha: number): void {
  const f = clamp01(frac);
  back.setPoint(0, x - w * 0.5 - 0.04, y, z); back.setPoint(1, x + w * 0.5 + 0.04, y, z); back.n = 2; back.width = 0.1; back.alpha = 0.85 * alpha; back.commit();
  if (f <= 0.01 || alpha <= 0) { fill.n = 0; fill.alpha = 0; fill.commit(); return; }
  fill.setPoint(0, x - w * 0.5, y, z); fill.setPoint(1, x - w * 0.5 + w * f, y, z); fill.n = 2; fill.width = 0.07; fill.alpha = alpha; fill.commit();
}
/** Friendly outline: a rim-only fresnel shell in the player's warm blue. */
export const ALLY_RIM: SurfacePreset = {
  ramp: RAMP.water, rampLo: 0.75, rampHi: 0.98, rampGain: 1.3, intensity: 1.3, noiseA: [2, 2, 0, 0.5], chanA: 'perlin', mix: 0,
  erode: [0.05, 0.4, 0.02, 0], fresnel: [2.4, 0.9, 0, 1], side: 'front',
};

// =================================================================================================== frozenTide
const WAVE: SurfacePreset = {
  ramp: RAMP.water, rampLo: 0.3, rampHi: 0.8, rampGain: 1.2, intensity: 1.0, alpha: 0.85, dark: 0.7,
  noiseA: [3, 1.2, 0, -1.8], chanA: 'streaks', noiseB: [4, 2, 0.4, -1], chanB: 'perlin', mix: 0.5, erode: [0.08, 0.3, 0.03, 0.4],
  maskV: [0.0, 0.08, 0.8, 1.0], heatV: [0.5, 1.4], side: 'double',
};
const WAVE_FOAM: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.7, rampHi: 0.98, rampGain: 1.3, intensity: 1.1, noiseA: [6, 2, 0, -2.5], chanA: 'worley', mix: 0,
  erode: [0.35, 0.25, 0.02, 0], maskV: [0.55, 0.8, 0.92, 1.0], side: 'double',
};
const ICE_SHEET: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.3, rampHi: 0.8, rampGain: 1.3, intensity: 1.0, alpha: 0.7, dark: 0.55,
  noiseA: [4, 4, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'caustics', mix: 0.6, erode: [-0.3, 0.2, 0.02, 0], maskV: [0.0, 0.08, 0.85, 1.0], side: 'double',
};
const ICE_GLOSS: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.85, rampHi: 1.0, rampGain: 1.3, intensity: 0.8, noiseA: [1.5, 4, 0.08, 0.02], chanA: 'streaks', mix: 0,
  erode: [0.55, 0.2, 0.02, 0], maskV: [0.05, 0.2, 0.8, 1.0], side: 'double',
};
const SPRAY: PSpec = {
  blend: 'alpha', life: [0.35, 0.6], size: [0.35, 0.6], sizeEnd: 1.1, speed: [0.5, 1.5], gravity: 5, drag: 1, sprite: SPRG.splash, spin: [1, 3],
  ramp: RAMP.water, ramp0: [0.55, 0.8], ramp1: 0.6, rampTex: 0.4, intensity: 1.1, alpha: [0.6, 0.8], fadeOut: 0.5, priority: 2,
};
const DROP: PSpec = { life: [0.4, 0.7], size: [0.06, 0.1], speed: [1, 3], gravity: 9, sprite: SPR.water_droplet, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.water, ramp0: [0.8, 0.95], ramp1: 0.7, intensity: [1.2, 1.5], ground: true, priority: 3 };
const ICE_CHIP: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.08, 0.16], speed: [2, 5], gravity: 11, sprite: SPRG.ice, spin: [4, 10], ramp: RAMP.ice, ramp0: [0.6, 0.85], ramp1: 0.6, rampTex: 0.5, intensity: 1.1, alpha: [0.9, 1], ground: true, priority: 2 };
const GLINT: PSpec = { life: [0.3, 0.5], size: [0.18, 0.28], sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.9, intensity: [1.4, 1.8], fadeIn: 0.2, fadeOut: 0.5, priority: 3 };

class FrozenWaveVisual extends EntityVisual {
  private body!: MeshFx; private foam!: MeshFx;
  protected onInit(s: FxState): void {
    this.endDuration = 0.25;
    const g = arcStripGeo(Math.max(0.15, s.length) * 1.02);
    this.body = this.mesh(g, WAVE, 'alpha', 1); this.foam = this.mesh(g, WAVE_FOAM, 'add', 2);
    this.body.seed = this.rng.next() * 10; this.foam.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), base = Math.atan2(s.dz, s.dx), ry = Math.PI / 2 - base, R = Math.max(0.5, s.radius);
    const f = this.ending ? 1 - this.endT : 1, H = (1.5 - 0.5 * clamp01(this.age / 0.8)) * easeOut(this.age / 0.12) * (0.4 + 0.6 * f);
    this.body.mesh.position.set(s.x, gy, s.z); this.body.mesh.rotation.set(0, ry, 0, 'XYZ'); this.body.mesh.scale.set(R, H, R);
    this.foam.mesh.position.set(s.x, gy, s.z); this.foam.mesh.rotation.set(0, ry, 0, 'XYZ'); this.foam.mesh.scale.set(R * 1.01, H * 1.02, R * 1.01);
    this.body.alpha = f; this.foam.alpha = f;
    if (dt <= 0 || this.ending) return;
    const ha = Math.max(0.15, s.length);
    em.reset(); em.groundY = gy;
    for (let i = 0; i < 3; i++) {
      const a = base + this.rng.range(-ha, ha) * 0.95, x = s.x + Math.cos(a) * R, z = s.z + Math.sin(a) * R;
      em.at(x, gy + H * 0.9, z); sys.particles.spawn(SPRAY, em, x, gy + H * 0.9, z, Math.cos(a) * 3, 1.5, Math.sin(a) * 3);
    }
    em.at(s.x + Math.cos(base) * R, gy + H, s.z + Math.sin(base) * R); sys.particles.point(DROP, 30 * dt, em);
  }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
class IceSheetVisual extends EntityVisual {
  private sheet!: MeshFx; private gloss!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const ha = Math.round(Math.max(0.15, s.length) * 100) / 100;
    this.sheet = this.mesh(Geo.fan(ha, 0.06, 24, 6), ICE_SHEET, 'alpha', 2); this.gloss = this.mesh(Geo.fan(ha, 0.06, 24, 6), ICE_GLOSS, 'add', 2);
    this.sheet.seed = this.rng.next() * 10; this.gloss.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), base = Math.atan2(s.dz, s.dx), ry = Math.PI / 2 - base, reach = Math.max(1, s.radius);
    const R = reach * smooth(0, 1, this.age / 0.8) + 0.01;          // frozen right behind the 0.8 s wave
    place(this.sheet, s.x, gy + 0.04, s.z, ry, R, 1, R); place(this.gloss, s.x, gy + 0.05, s.z, ry, R, 1, R);
    this.sheet.alpha = 0.8 * this.fade; this.gloss.alpha = 0.9 * this.fade;
    if (dt <= 0 || this.ending) return;
    const ha = Math.max(0.15, s.length), a = base + this.rng.range(-ha, ha), d = R * Math.sqrt(this.rng.next()), x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
    em.reset(); em.groundY = gy; em.at(x, gy + 0.1, z); sys.particles.point(GLINT, 10 * dt, em);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function tideCollision(sys: VfxSystem, x: number, y: number, z: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.5), z);
  sys.particles.sphere(ICE_CHIP, 12, em, 0.3, 0.5); sys.particles.sphere(SPRAY, 4, em, 0.3, 0.4);
  shockC(sys, x, z, 1.4, [0.6, 0.85, 1.3], 0.3, 0.05);
}
function sheetCrack(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number): void {
  const gy = sys.ground(x, z), base = Math.atan2(dz, dx);
  for (let i = 0; i < 4; i++) {
    const a = base + (i / 3 - 0.5) * 0.9, d = r * (0.35 + 0.15 * i), cx = x + Math.cos(a) * d, cz = z + Math.sin(a) * d;
    const cr = sys.decals.alloc(DecalType.Cracks); cr.x = cx; cr.z = cz; cr.size(r * 0.35); cr.cell = RAMP.ice; cr.color = [0.6, 0.85, 1.3]; cr.seed = sys.rng.next(); cr.p0 = 1;
    cr.spawn = sys.time; cr.fadeIn = 0.05; cr.life = 1.6; cr.fadeOut = 0.8; cr.commit();
    em.reset(); em.groundY = gy; em.at(cx, gy + 0.2, cz); sys.particles.sphere(ICE_CHIP, 8, em, 0.4, 0.7);
  }
  sys.feedback.shake(0.1);
}

// =================================================================================================== waterspout
const SPOUT: SurfacePreset = {
  ramp: RAMP.water, rampLo: 0.25, rampHi: 0.75, rampGain: 1.3, intensity: 1.0, alpha: 0.88, dark: 0.7,
  noiseA: [3, 1.4, -1.6, -1.2], chanA: 'swirl', noiseB: [2, 1, -0.8, -0.6], chanB: 'perlin', mix: 0.5, twist: 0.8, distort: 0.4,
  erode: [0.02, 0.3, 0.04, 0.3], fresnel: [1.3, 0.3, 0, 0.2], maskV: [0.0, 0.05, 0.8, 1.0],
};
const SPOUT_FOAM: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.75, rampHi: 1.0, rampGain: 1.3, intensity: 0.9, noiseA: [5, 2, -2.2, -1.6], chanA: 'streaks', mix: 0, twist: 0.9,
  erode: [0.45, 0.2, 0.02, 0], maskV: [0.0, 0.05, 0.7, 1.0],
};
const SPOUT_TOX: SurfacePreset = { ...SPOUT, ramp: RAMP.venomTide, rampLo: 0.35, rampHi: 0.8 };
const SPOUT_MIST: PSpec = {
  blend: 'alpha', life: [0.7, 1.1], size: [0.9, 1.4], sizeEnd: 2.4, speed: [0.5, 1.5], drag: 1, gravity: -0.3, sprite: SPRG.smoke, spin: [0.5, 1.2],
  ramp: RAMP.water, ramp0: [0.65, 0.8], ramp1: 0.7, rampTex: 0.5, intensity: 1, alpha: [0.3, 0.4], fadeIn: 0.1, fadeOut: 0.6, priority: 3,
};
const BIG_SPLASH: PSpec = { ...SPRAY, size: [0.7, 1.2], sizeEnd: 2, life: [0.5, 0.8], speed: [3, 7], gravity: 9 };
const TOX_SPLASH: PSpec = { ...BIG_SPLASH, ramp: RAMP.venomTide, ramp0: [0.5, 0.75] };
const WET_TINT: C3 = [0.03, 0.05, 0.08], WET_GLINT: C3 = [0.35, 0.55, 0.8];
class WaterspoutVisual extends EntityVisual {
  private col!: MeshFx; private foam!: MeshFx; private tox!: MeshFx; private wet!: Decal; private ring!: Decal; private lamp!: VLight; private fade = 1; private toxK = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.toxK = 0;
    this.col = this.mesh(Geo.vortex(0.4, 1, 1.3, 0.05, 40, 28), SPOUT, 'alpha', 1);
    this.tox = this.mesh(Geo.vortex(0.4, 1, 1.3, 0.05, 40, 28), SPOUT_TOX, 'alpha', 1);
    this.foam = this.mesh(Geo.vortex(0.42, 1, 1.3, 0.05, 40, 28), SPOUT_FOAM, 'add', 2);
    this.col.seed = this.rng.next() * 10; this.foam.seed = this.rng.next() * 10; this.tox.seed = this.col.seed;
    this.wet = this.decal(DecalType.Wet); this.wet.color = WET_TINT; this.wet.color2 = WET_GLINT; this.wet.seed = this.rng.next() * 10; this.wet.fadeIn = 0.3;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [0.4, 0.75, 1.2]; this.ring.fadeIn = 0.2;
    this.lamp = this.light(s.x, s.y + 2, s.z, 0.4, 0.7, 1, 0, 8, 0.2, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(1.5, s.radius), H = 7;
    const collapse = s.phase >= 2 ? 0.45 : 1, rise = easeOut(this.age / 0.45) * collapse * this.fade;
    const tox = s.dataLen > 1 && s.data[1] > 0.5 ? 1 : 0; this.toxK += (tox - this.toxK) * Math.min(1, dt * 4);
    const top = R * 0.75, spin = this.age * 3.2;
    const hh = H * rise + 0.01; place(this.col, s.x, gy, s.z, -spin, top, hh, top); place(this.tox, s.x, gy, s.z, -spin, top, hh, top); place(this.foam, s.x, gy, s.z, -spin * 1.3, top, hh, top);
    this.col.alpha = (1 - this.toxK) * this.fade; this.tox.alpha = this.toxK * this.fade; this.foam.alpha = 0.8 * this.fade;
    const w = this.wet; w.x = s.x; w.z = s.z; w.size(R * 1.15); w.p0 = 1.6; w.alpha = this.fade; w.commit();
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(R); g.color[1] = lerp(0.75, 0.9, this.toxK); g.color[2] = lerp(1.2, 0.35, this.toxK); g.alpha = 0.45 * this.fade; g.commit();
    this.lamp.set(s.x, gy + 2, s.z); this.lamp.intensity = 5 * rise;
    if (dt <= 0 || this.ending) return;
    const P = sys.particles, splash = this.toxK > 0.5 ? TOX_SPLASH : SPRAY;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.2, s.z);
    P.orbit(splash, 18 * dt, em, R * 0.4, R * 0.8, [3, 5], [0.5, 1.5], [1.5, 3], 0, 0.3);
    P.orbit(SPOUT_MIST, 5 * dt, em, R * 0.5, R * 0.9, [2, 3], [0.2, 0.6], [0.5, 1.5], 0, 1.5);
    em.at(s.x, gy + H * rise * 0.95, s.z); P.ring(DROP, Math.round(40 * dt + this.rng.next()), em, top * 0.9, 1.5, 0.6, 1, 0.3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0, 1, t); this.pose(s, dt); }
}
function spoutSlam(sys: VfxSystem, x: number, z: number, r: number, big: boolean): void {
  const gy = sys.ground(x, z), k = big ? 1 : 0.6, P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.4, z);
  P.ring(BIG_SPLASH, Math.round(28 * k), em, r * 0.4, 1, 0.8, 0, 0.3); P.sphere(DROP, Math.round(40 * k), em, r * 0.3, 0.8); P.ring(SPOUT_MIST, Math.round(10 * k), em, r * 0.6, 0.6, 0.2, 0, 0.3);
  shockC(sys, x, z, r * 1.2, [0.4, 0.75, 1.3], 0.45, 0.08); wetC(sys, x, z, r * 1.1, WET_TINT, WET_GLINT, 4);
  sys.lights.pulse(x, gy + 1.5, z, 0.4, 0.7, 1, 12 * k, r * 2.5, 0.01, 0.05, 0.3, 1);
  sys.feedback.shake(0.12 + 0.12 * k);
}

// =================================================================================================== mudGolem (ally)
const MUD: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.2, rampHi: 0.5, rampGain: 1.1, intensity: 1.0, alpha: 1, dark: 1, tint: [0.95, 0.66, 0.42],
  noiseA: [3, 3, 0.05, -0.1], chanA: 'worley', noiseB: [6, 6, 0, -0.2], chanB: 'perlin', mix: 0.5, erode: [-0.5, 0.1, 0.01, 0],
  fresnel: [2.2, 0.7, 0, 0], displace: [0.07, 2.5, 0.4], side: 'front',
};
const MUD_STONE: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.42, rampHi: 0.68, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [0.92, 0.92, 0.9],
  noiseA: [4, 4, 0, 0], chanA: 'cracks', mix: 0, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, 0.3, 0, 0], side: 'front',
};
const MUD_FAN: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.15, rampHi: 0.35, intensity: 1.0, alpha: 0.5, dark: 0.8, noiseA: [3, 2, 0, -1.5], chanA: 'perlin', mix: 0,
  erode: [0.1, 0.4, 0.02, 0], maskV: [0.1, 0.3, 0.85, 1.0], side: 'double',
};
const EYE: PSpec = { life: [0.05, 0.06], size: [0.22, 0.22], sprite: SPR.glow_tight, ramp: RAMP.water, ramp0: 0.93, ramp1: 0.9, intensity: [1.8, 1.8], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const MUD_BLOB: PSpec = {
  blend: 'alpha', life: [0.45, 0.8], size: [0.22, 0.42], sizeEnd: 0.5, speed: [2.5, 5.5], gravity: 13, drag: 0.4, sprite: SPRG.splash, spin: [2, 5],
  ramp: RAMP.earth, ramp0: [0.18, 0.3], ramp1: 0.15, rampTex: 0.5, intensity: 1, alpha: [0.9, 1], ground: true, priority: 2,
};
const MUD_DRIP: PSpec = { ...MUD_BLOB, size: [0.08, 0.15], speed: [0, 0.4], gravity: 8, life: [0.3, 0.5], priority: 3 };
const TAUNT: PSpec = { life: [0.9, 1.0], size: [1, 1], sizeEnd: 12, sprite: SPR.shockwave_thin, orient: Orient.Ground, ramp: RAMP.water, ramp0: 0.85, ramp1: 0.7, intensity: 0.6, fadeIn: 0.05, fadeOut: 0.8, priority: 3 };
const BUBBLE: PSpec = { blend: 'alpha', life: [0.5, 0.9], size: [0.12, 0.25], sizeEnd: 0.35, speed: [0, 0.2], gravity: -0.3, sprite: SPR.bubble, ramp: RAMP.earth, ramp0: [0.35, 0.5], ramp1: 0.3, rampTex: 0.6, intensity: 1, alpha: [0.8, 0.9], fadeOut: 0.3, priority: 3 };
const MUD_TINT: C3 = [0.09, 0.06, 0.035], MUD_GLINT: C3 = [0.32, 0.24, 0.16];
// parts: [lx, ly, lz, sx, sy, sz] in units of R — legs ×2, torso (hunched chest), belly, head (low, forward), upper arms ×2,
// fists ×2, embedded stones ×3
const PARTS = [
  -0.32, 0.28, 0, 0.26, 0.34, 0.28,   0.32, 0.28, 0, 0.26, 0.34, 0.28,
  0, 1.0, 0, 0.74, 0.6, 0.56,         0, 0.62, 0.03, 0.52, 0.38, 0.46,      0, 1.5, 0.24, 0.27, 0.25, 0.26,
  -0.8, 1.02, 0.06, 0.24, 0.44, 0.26, 0.8, 1.02, 0.06, 0.24, 0.44, 0.26,
  -0.94, 0.46, 0.16, 0.31, 0.3, 0.31, 0.94, 0.46, 0.16, 0.31, 0.3, 0.31,
  0.34, 1.18, 0.44, 0.13, 0.11, 0.1,  -0.26, 0.82, 0.42, 0.11, 0.1, 0.09,  -0.5, 1.28, 0.3, 0.1, 0.09, 0.09,
];
const NP = 12, NP_MINI = 9, HEAD = 4;
class MudGolemVisual extends EntityVisual {
  private parts: MeshFx[] = []; private rims: MeshFx[] = []; private fan!: MeshFx; private back!: Ribbon; private fill!: Ribbon;
  private fade = 1; private lastFlash = 0; private sinceSlam = 0; private tauntT = 0; private small = false;
  constructor(private readonly mini = false) { super(); }
  protected onInit(s: FxState): void {
    this.endDuration = 0.35; this.fade = 1; this.lastFlash = 0; this.sinceSlam = 0; this.tauntT = 0.3; this.small = this.mini;
    this.parts.length = this.rims.length = 0;
    const np = this.mini ? NP_MINI : NP;
    for (let i = 0; i < np; i++) {
      const m = this.mesh(i >= 9 ? Geo.sphere(8, 6) : Geo.sphere(16, 12), i >= 9 ? MUD_STONE : MUD, 'alpha', 1); m.seed = this.rng.next() * 10; this.parts.push(m);
      if (i === 2) { const r = this.mesh(Geo.sphere(16, 12), ALLY_RIM, 'add', 2); r.seed = m.seed; this.rims.push(r); }
    }
    this.fan = this.mesh(Geo.fan(Math.PI / 4, 0.15, 16, 4), MUD_FAN, 'alpha', 2);
    this.back = this.ribbon(1, 'alpha'); this.fill = this.ribbon(1, 'alpha'); allyBarInit(this.back, this.fill);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(0.5, s.radius) * 1.45, rise = easeOut(this.age / 0.5) * this.fade;
    const yaw = Math.atan2(s.dx || 0, s.dz || 1), c = Math.cos(yaw), sn = Math.sin(yaw);
    const flash = s.dataLen > 2 ? clamp01(s.data[2]) : 0;
    if (flash > this.lastFlash + 0.3) this.sinceSlam = 0;
    this.lastFlash = flash; this.sinceSlam += dt;
    const wind = smooth(0.95, 1.45, this.sinceSlam);                 // arms rise in the last half second before the next slam
    const strike = flash;                                             // arms down and forward during the slam flash
    const walk = Math.sin(this.age * 7), bob = Math.abs(walk) * 0.04 * R;
    for (let i = 0; i < this.parts.length; i++) {
      const o = i * 6; let lx = PARTS[o] * R, ly = PARTS[o + 1] * R, lz = PARTS[o + 2] * R;
      const sx = PARTS[o + 3] * R, sy = PARTS[o + 4] * R, sz = PARTS[o + 5] * R;
      let rx = 0;
      if (i < 2) { lz += (i === 0 ? walk : -walk) * 0.12 * R; }
      else { ly += bob; }
      if (i === 5 || i === 6) { ly += wind * 0.45 * R - strike * 0.1 * R; lz += strike * 0.25 * R; rx = -wind * 2.2 + strike * 1.0; }
      if (i === 7 || i === 8) { ly += wind * 1.25 * R - strike * 0.25 * R; lz += wind * 0.05 * R + strike * 0.7 * R; lx *= 1 - 0.25 * wind; }
      const wx = s.x + lx * c + lz * sn, wz = s.z - lx * sn + lz * c, wy = gy + ly * rise - (1 - rise) * R * 0.6;
      const m = this.parts[i].mesh; m.position.set(wx, wy, wz); m.rotation.set(rx, yaw, 0, 'YXZ'); m.scale.set(sx * rise + 0.001, sy * rise + 0.001, sz * rise + 0.001);
      this.parts[i].alpha = this.fade;
      if (i === 2) { const r = this.rims[0].mesh; r.position.copy(m.position); r.rotation.copy(m.rotation); r.scale.set(sx * 1.06 * rise + 0.001, sy * 1.06 * rise + 0.001, sz * 1.06 * rise + 0.001); this.rims[0].alpha = (0.7 + 0.3 * flash) * this.fade; }
    }
    // slam telegraph: a mud fan toward the facing during the wind-up
    const f = this.fan.mesh; f.position.set(s.x, gy + 0.05, s.z); f.rotation.set(0, yaw, 0, 'XYZ'); const fr = 4 * (this.small ? 0.6 : 1); f.scale.set(fr, 1, fr);
    this.fan.alpha = Math.max(wind * 0.8, strike) * this.fade;
    const hp = s.dataLen > 0 ? s.data[0] : 1, head = gy + (PARTS[HEAD * 6 + 1] + 0.75) * R * rise;
    allyBarPose(this.back, this.fill, s.x, head, s.z, this.small ? 0.7 : 1.1, hp, rise * (this.ending ? 0 : 1));
    if (dt <= 0 || this.ending) return;
    // eyes: two warm-blue points on the head front
    em.reset(); em.groundY = gy;
    for (let k = -1; k <= 1; k += 2) {
      const lx = k * 0.11 * R, ly = (PARTS[HEAD * 6 + 1] + 0.04) * R + bob, lz = (PARTS[HEAD * 6 + 2] + 0.24) * R;
      em.at(s.x + lx * c + lz * sn, gy + ly * rise, s.z - lx * sn + lz * c); em.size = this.small ? 0.7 : 1; sys.particles.point(EYE, 1, em);
    }
    em.size = 1; em.at(s.x, gy + R * 0.9, s.z); sys.particles.sphere(MUD_DRIP, 9 * dt, em, R * 0.6, 0);
    this.tauntT -= dt;
    if (this.tauntT <= 0 && !this.small) { this.tauntT = 2; em.at(s.x, gy + 0.06, s.z); sys.particles.point(TAUNT, 1, em); }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class MudDecalVisual extends EntityVisual {
  private d!: Decal; private fade = 1; private bubT = 0;
  constructor(private readonly pit: boolean) { super(); }
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    this.d = this.decal(DecalType.Wet); this.d.color = MUD_TINT; this.d.color2 = MUD_GLINT; this.d.seed = this.rng.next() * 10; this.d.rot = this.rng.next() * TAU; this.d.fadeIn = 0.15;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const d = this.d; d.x = s.x; d.z = s.z; d.size(Math.max(0.4, s.radius) * (this.pit ? 1.05 : 0.8)); d.p0 = this.pit ? 2.4 : 2; d.alpha = this.fade; d.commit();
    if (!this.pit || dt <= 0 || this.ending) return;
    this.bubT -= dt;
    if (this.bubT > 0) return;
    this.bubT = 0.08;
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.05, s.z); this.sys.particles.disc(BUBBLE, 1, em, s.radius * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function mudBurst(sys: VfxSystem, x: number, z: number, r: number, k: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  sys.particles.sphere(MUD_BLOB, Math.round(26 * k), em, r * 0.3, 0.7); sys.particles.ring(MUD_BLOB, Math.round(14 * k), em, r * 0.5, 1, 0.4, 0, 0.3);
  wetC(sys, x, z, r, MUD_TINT, MUD_GLINT, 3, 2.2); shockC(sys, x, z, r * 1.1, [0.6, 0.45, 0.3], 0.35, 0.06);
  sys.feedback.shake(0.08 * k);
}
function golemSlam(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number): void {
  const gy = sys.ground(x, z), l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  em.reset(); em.groundY = gy; em.at(x + ux * 1.2, gy + 0.3, z + uz * 1.2);
  sys.particles.cone(MUD_BLOB, 30, em, ux, 0.35, uz, 0.75, 0.3); sys.particles.cone(SPRAY, 10, em, ux, 0.3, uz, 0.7, 0.3);
  const cx = x + ux * r * 0.55, cz = z + uz * r * 0.55;
  wetC(sys, cx, cz, r * 0.55, MUD_TINT, MUD_GLINT, 2.5, 2.2); shockC(sys, cx, cz, r * 0.7, [0.55, 0.42, 0.3], 0.35, 0.07);
  sys.feedback.shake(0.1);
}

// =================================================================================================== rainbowLens
const LENS: SurfacePreset = {
  ramp: RAMP.water, rampLo: 0.55, rampHi: 0.9, rampGain: 1.2, intensity: 1.0, alpha: 0.55, dark: 0.35,
  noiseA: [2, 2, 0.6, 0.3], chanA: 'caustics', mix: 0, erode: [-0.3, 0.2, 0.02, 0], fresnel: [1.5, 0.6, 0, 0.5], side: 'double',
};
const LENS_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.light, rampLo: 0.8, intensity: 1.4, fresnel: [2.0, 1.0, 0, 1] };
// seven distinct hues (halo = saturated band for the alpha ribbon, core = light centre)
const RB: ReadonlyArray<readonly [C3, C3]> = [
  [[0.75, 0.05, 0.05], [1.4, 0.55, 0.45]], [[0.8, 0.35, 0.02], [1.4, 0.9, 0.4]], [[0.75, 0.65, 0.02], [1.4, 1.35, 0.55]],
  [[0.1, 0.6, 0.12], [0.6, 1.4, 0.6]], [[0.02, 0.45, 0.75], [0.5, 1.1, 1.5]], [[0.12, 0.12, 0.75], [0.6, 0.6, 1.5]], [[0.45, 0.08, 0.7], [1.1, 0.6, 1.5]],
];
const MAXRAY = 9, MAXSEC = 4;
const DAZZLE_STAR: PSpec = { life: [0.25, 0.35], size: [0.9, 1.2], sizeEnd: 0.4, sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.8, 2.2], fadeIn: 0.02, priority: 1 };
const PRISM_SPARK: PSpec = { life: [0.3, 0.5], size: [0.06, 0.1], speed: [0.5, 1.5], gravity: -0.5, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.7, intensity: [1.5, 2], fadeOut: 0.5, priority: 3 };
class RainbowLensVisual extends EntityVisual {
  private lensM!: MeshFx; private rim!: MeshFx; private bands: Ribbon[] = []; private cores: Ribbon[] = []; private sec: Ribbon[] = []; private lamp!: VLight; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2; this.fade = 1; this.bands.length = this.cores.length = this.sec.length = 0;
    this.lensM = this.mesh(Geo.sphere(20, 14), LENS, 'alpha', 1); this.rim = this.mesh(Geo.sphere(20, 14), LENS_RIM, 'add', 2);
    for (let i = 0; i < MAXRAY; i++) {
      const b = this.ribbon(1, 'alpha'); b.tex = RibbonTex.Plain; b.coreWidth = 0.45; b.taper0 = 0.6; b.taper1 = 0.9; this.bands.push(b);
      const c = this.ribbon(2); c.tex = RibbonTex.Plain; c.coreWidth = 0.3; c.taper0 = 0.6; c.taper1 = 0.9; this.cores.push(c);
    }
    for (let i = 0; i < MAXSEC; i++) { const r = this.ribbon(2, 'alpha'); r.tex = RibbonTex.Plain; r.coreWidth = 0.4; r.taper0 = 1; r.taper1 = 0.5; this.sec.push(r); }
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.95, 0.85, 0, 7, 0.1, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), ly = gy + 1.2, pw = this.fade * easeOut(this.age / 0.15) * (s.phase >= 2 ? 0.5 : 1);
    const base = Math.atan2(s.dz, s.dx), yaw = Math.atan2(s.dx, s.dz), L = Math.max(2, s.length), spread = Math.max(0.05, s.radius);
    const n = Math.min(MAXRAY, s.dataLen > 0 ? Math.round(s.data[0]) : 5);
    this.lensM.mesh.position.set(s.x, ly, s.z); this.lensM.mesh.rotation.set(0, yaw, 0, 'XYZ'); this.lensM.mesh.scale.set(0.75, 0.75, 0.2);
    this.rim.mesh.position.set(s.x, ly, s.z); this.rim.mesh.rotation.set(0, yaw, 0, 'XYZ'); this.rim.mesh.scale.set(0.8, 0.8, 0.24);
    this.lensM.alpha = pw; this.rim.alpha = pw;
    for (let k = 0; k < MAXRAY; k++) {
      const b = this.bands[k], c = this.cores[k];
      if (k >= n) { b.n = c.n = 0; b.alpha = c.alpha = 0; b.commit(); c.commit(); continue; }
      const a = base + (n === 1 ? 0 : (k / (n - 1) - 0.5) * 2 * spread), col = RB[n === 1 ? 3 : Math.round((k / (n - 1)) * 6)];
      const ex = s.x + Math.cos(a) * L, ez = s.z + Math.sin(a) * L, ey = sys.ground(ex, ez) + 0.55;
      const sx = s.x + Math.cos(a) * 0.3, sz = s.z + Math.sin(a) * 0.3;
      b.halo = col[0] as C3; b.core = col[1] as C3; c.halo = col[0] as C3; c.core = col[1] as C3;
      b.setPoint(0, sx, ly, sz); b.setPoint(1, ex, ey, ez); b.n = 2; b.width = 0.16; b.alpha = 0.85 * pw; b.commit();
      c.setPoint(0, sx, ly, sz); c.setPoint(1, ex, ey, ez); c.n = 2; c.width = 0.06; c.alpha = 0.8 * pw; c.commit();
    }
    const ns = Math.min(MAXSEC, s.dataLen > 2 ? Math.round(s.data[2]) : 0);
    for (let k = 0; k < MAXSEC; k++) {
      const r = this.sec[k];
      if (k >= ns || s.dataLen < 7 + 4 * k) { r.n = 0; r.alpha = 0; r.commit(); continue; }
      const x0 = s.data[3 + 4 * k], z0 = s.data[4 + 4 * k], x1 = s.data[5 + 4 * k], z1 = s.data[6 + 4 * k], col = RB[(k * 2 + 1) % 7];
      r.halo = col[0] as C3; r.core = col[1] as C3;
      r.setPoint(0, x0, sys.ground(x0, z0) + 0.3, z0); r.setPoint(1, x1, sys.ground(x1, z1) + 0.5, z1); r.n = 2; r.width = 0.1; r.alpha = 0.75 * pw; r.commit();
    }
    this.lamp.set(s.x, ly, s.z); this.lamp.intensity = 4 * pw;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, ly, s.z); sys.particles.sphere(PRISM_SPARK, 14 * dt, em, 0.5, 0);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function dazzle(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 1.2), z);
  sys.particles.point(DAZZLE_STAR, 1, em); sys.particles.sphere(PRISM_SPARK, 6, em, 0.3, 0.3);
}

// =================================================================================================== tidalLock
const TIDE_RING: SurfacePreset = {
  ramp: RAMP.water, rampLo: 0.35, rampHi: 0.85, rampGain: 1.3, intensity: 1.0, alpha: 0.85, dark: 0.6,
  noiseA: [10, 1, 0.5, 0], chanA: 'streaks', noiseB: [6, 1, -0.3, 0], chanB: 'perlin', mix: 0.4, erode: [0.08, 0.3, 0.03, 0.5],
  maskV: [0.0, 0.35, 0.65, 1.0], side: 'double',
};
const TIDE_FOAM: SurfacePreset = { ...WAVE_FOAM, maskV: [0.3, 0.5, 0.6, 0.85], noiseA: [12, 1, 0.8, 0] };
const CURRENT: PSpec = { life: [0.5, 0.8], size: [0.3, 0.5], sprite: SPR.wind_streak_2, orient: Orient.Stretch, stretch: 0.08, ramp: RAMP.water, ramp0: [0.7, 0.9], ramp1: 0.6, intensity: [1.1, 1.4], fadeIn: 0.15, fadeOut: 0.5, priority: 3 };
const NRING = 3;
class TidalLockVisual extends EntityVisual {
  private rings: MeshFx[] = []; private foams: MeshFx[] = []; private wet!: Decal; private edge!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.rings.length = this.foams.length = 0;
    for (let i = 0; i < NRING; i++) {
      const m = this.mesh(Geo.ring(0.86, 64, 3), TIDE_RING, 'alpha', 2); m.seed = this.rng.next() * 10; this.rings.push(m);
      const f = this.mesh(Geo.ring(0.86, 64, 3), TIDE_FOAM, 'add', 2); f.seed = m.seed; this.foams.push(f);
    }
    this.wet = this.decal(DecalType.Wet); this.wet.color = WET_TINT; this.wet.color2 = WET_GLINT; this.wet.seed = this.rng.next() * 10; this.wet.fadeIn = 0.3;
    this.edge = this.decal(DecalType.GlowRing); this.edge.p2 = 0.04; this.edge.color = [0.35, 0.6, 1.1]; this.edge.fadeIn = 0.3;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(2, s.radius), ebb = s.phase >= 1, prog = s.dataLen > 0 ? clamp01(s.data[0]) : 0;
    const pw = this.fade * easeOut(this.age / 0.4);
    for (let k = 0; k < NRING; k++) {
      // each ring sweeps the field once per phase: inward during the flow, outward during the ebb
      const u = (prog + k / NRING) % 1, rr = R * (ebb ? 0.15 + 0.9 * u : 1.05 - 0.9 * u), a = Math.sin(Math.PI * u);
      const ry = this.age * (ebb ? -0.2 : 0.2); place(this.rings[k], s.x, gy + 0.06, s.z, ry, rr, 1, rr); place(this.foams[k], s.x, gy + 0.065, s.z, ry, rr, 1, rr);
      this.rings[k].alpha = a * pw; this.foams[k].alpha = a * 0.8 * pw;
    }
    const w = this.wet; w.x = s.x; w.z = s.z; w.size(R); w.p0 = 1.3; w.alpha = 0.8 * pw; w.commit();
    const e = this.edge; e.x = s.x; e.z = s.z; e.size(R); e.alpha = 0.4 * pw; e.commit();
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.15, s.z);
    sys.particles.orbit(CURRENT, 26 * dt, em, R * 0.2, R, [0.4, 0.7], ebb ? [3, 5] : [-5, -3], [0, 0], 0.05, 0.2);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function tidalCrest(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  sys.particles.ring(BIG_SPLASH, 26, em, r, 0.4, 1, 0.3, 0.3); sys.particles.ring(DROP, 30, em, r, 0.6, 1.5, 0, 0.3);
  shockC(sys, x, z, r * 1.15, [0.4, 0.75, 1.3], 0.4, 0.07);
}
function tidalLockBurst(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  sys.particles.ring(BIG_SPLASH, 36, em, r, -0.6, 1, 0, 0.3);
  shockC(sys, x, z, r, [0.45, 0.7, 1.4], 0.6, 0.1); shockC(sys, x, z, r * 0.6, [0.6, 0.85, 1.4], 0.45, 0.06);
  sys.lights.pulse(x, gy + 1.5, z, 0.4, 0.7, 1, 14, r * 2, 0.01, 0.05, 0.35, 1); sys.feedback.shake(0.18);
}

// =================================================================================================== rimeSkimmer
const GLIDER: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.35, rampHi: 0.85, rampGain: 1.3, intensity: 1.0, alpha: 0.95, dark: 1, noiseA: [2, 3, 0, 0.3], chanA: 'cracks', mix: 0,
  erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.5, 0.4, 0, 0], side: 'front',
};
const GLIDER_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.poison, rampLo: 0.7, intensity: 1.4 };
const FROST_H: C3 = [0.35, 0.55, 0.75], FROST_C: C3 = [0.85, 0.95, 1.1], VEN_H: C3 = [0.12, 0.45, 0.04], VEN_C: C3 = [0.5, 1.0, 0.25];
const VEN_DROP: PSpec = { ...MUD_DRIP, ramp: RAMP.poison, ramp0: [0.5, 0.7], ramp1: 0.45, size: [0.08, 0.14], speed: [0.5, 1.5] };
const VEN_CLOUD: PSpec = {
  blend: 'alpha', life: [0.8, 1.2], size: [0.8, 1.2], sizeEnd: 2.4, speed: [1.5, 3], drag: 1.6, gravity: -0.3, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.poison, ramp0: [0.42, 0.58], ramp1: 0.35, rampTex: 0.5, intensity: 1, alpha: [0.5, 0.6], fadeIn: 0.08, fadeOut: 0.6, priority: 2,
};
class RimeSkimmerVisual extends EntityVisual {
  private body!: MeshFx; private rim!: MeshFx; private frost!: Ribbon; private venom!: Ribbon;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05;
    this.body = this.mesh(Geo.shard(0.45, 4, 0.55), GLIDER, 'alpha', 1); this.rim = this.mesh(Geo.shard(0.45, 4, 0.55), GLIDER_RIM, 'add', 2);
    const f = this.frost = this.ribbon(2, 'alpha'); f.facing = Facing.Ground; f.tex = RibbonTex.Plain; f.halo = FROST_H; f.core = FROST_C; f.coreWidth = 0.5; f.taper0 = 1; f.taper1 = 0;
    const v = this.venom = this.ribbon(2, 'alpha'); v.facing = Facing.Ground; v.tex = RibbonTex.Plain; v.halo = VEN_H; v.core = VEN_C; v.coreWidth = 0.4; v.taper0 = 1; v.taper1 = 0;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), mini = s.dataLen > 1 && s.data[1] > 0.5, k = mini ? 0.65 : 1, yaw = Math.atan2(s.dx, s.dz);
    const live = this.ending ? 0 : 1, y = gy + 0.35 + 0.05 * Math.sin(this.age * 14);
    const roll = Math.sin(this.age * 9) * 0.25;
    this.body.mesh.position.set(s.x, y, s.z); this.body.mesh.rotation.set(0, yaw, roll, 'YXZ'); this.body.mesh.scale.set(1.5 * k, 0.45 * k, 1.6 * k);
    this.rim.mesh.position.set(s.x, y, s.z); this.rim.mesh.rotation.set(0, yaw, roll, 'YXZ'); this.rim.mesh.scale.set(1.55 * k, 0.5 * k, 1.65 * k);
    this.body.alpha = live; this.rim.alpha = 0.85 * live;
    if (!this.ending) {
      this.frost.trailPush(s.x, gy + 0.05, s.z, 0.25, 24); this.frost.width = 0.45 * k; this.frost.alpha = 0.85; this.frost.commit();
      this.venom.trailPush(s.x, gy + 0.06, s.z, 0.25, 24); this.venom.width = 0.16 * k; this.venom.alpha = 0.9; this.venom.commit();
    }
    if (dt <= 0 || !live) return;
    em.reset(); em.groundY = gy; em.at(s.x, y, s.z); sys.particles.point(VEN_DROP, 20 * dt, em); sys.particles.point(ICE_CHIP, 10 * dt, em);
  }
  protected override onEnd(): void { this.frost.fadeAway(this.sys.time, 0.4); this.venom.fadeAway(this.sys.time, 0.4); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
class RimeTrailVisual extends EntityVisual {
  private frost!: Decal; private venom!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.frost = this.decal(DecalType.Frost); this.frost.seed = this.rng.next(); this.frost.fadeIn = 0.1;
    this.venom = this.decal(DecalType.Wet); this.venom.color = [0.04, 0.09, 0.01]; this.venom.color2 = [0.35, 0.6, 0.08]; this.venom.seed = this.rng.next() * 10; this.venom.fadeIn = 0.1;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const L = Math.max(0.5, s.length), cx = s.x + s.dx * L * 0.5, cz = s.z + s.dz * L * 0.5, rot = Math.atan2(-s.dx, s.dz), r = Math.max(0.3, s.radius);
    const f = this.frost; f.x = cx; f.z = cz; f.hx = r * 1.1; f.hz = L * 0.5 + r; f.rot = rot; f.p0 = 1; f.alpha = 0.9 * this.fade; f.commit();
    const v = this.venom; v.x = cx; v.z = cz; v.hx = r * 0.45; v.hz = L * 0.5 + r * 0.6; v.rot = rot; v.p0 = 2; v.alpha = this.fade; v.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
const CROWN = 5;
class CrystallizeVisual extends EntityVisual {
  private shards: MeshFx[] = []; private base!: Decal; private gy = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05; this.shards.length = 0; this.gy = this.sys.ground(s.x, s.z);
    for (let i = 0; i < CROWN; i++) { const m = this.mesh(Geo.shard(0.3, 5, 0.15), GLIDER, 'alpha', 1); m.seed = this.rng.next() * 10; this.shards.push(m); }
    this.base = this.decal(DecalType.Frost); this.base.seed = this.rng.next(); this.base.fadeIn = 0.1;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const gy = this.sys.ground(s.x, s.z), g = easeOut(this.age / 1.0), live = this.ending ? 0 : 1;
    for (let i = 0; i < CROWN; i++) {
      const a = (i / CROWN) * TAU + 0.4, m = this.shards[i].mesh, tilt = 0.45;
      m.position.set(s.x + Math.cos(a) * 0.35, gy + 0.1, s.z + Math.sin(a) * 0.35);
      m.rotation.set(-Math.PI / 2 + tilt, Math.atan2(Math.cos(a), Math.sin(a)), 0, 'YXZ');
      const L = (0.9 + 0.4 * ((i * 7) % 3) / 2) * g; m.scale.set(1.2, 1.2, L + 0.001); this.shards[i].alpha = live;
    }
    const b = this.base; b.x = s.x; b.z = s.z; b.size(0.9 + 0.5 * g); b.p0 = g; b.alpha = 0.9 * live; b.commit();
  }
}
function skimPass(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.5), z);
  sys.particles.sphere(ICE_CHIP, 10, em, 0.25, 0.5); sys.particles.sphere(VEN_DROP, 10, em, 0.25, 0.6);
}
function crystalBurst(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.6, z);
  sys.particles.sphere(ICE_CHIP, 30, em, 0.4, 0.5); sys.particles.sphere(VEN_CLOUD, 8, em, r * 0.3, 0.4); sys.particles.point(GLINT, 3, em);
  shockC(sys, x, z, r, [0.45, 0.9, 0.6], 0.4, 0.07);
  const fr = sys.decals.alloc(DecalType.Frost); fr.x = x; fr.z = z; fr.size(r * 0.9); fr.seed = sys.rng.next(); fr.p0 = 1; fr.spawn = sys.time; fr.fadeIn = 0.05; fr.life = 2.5; fr.fadeOut = 1.2; fr.commit();
  sys.lights.pulse(x, gy + 1, z, 0.5, 0.9, 0.7, 10, r * 2.5, 0.01, 0.04, 0.25, 1);
}

export function registerFusionsC1(sys: VfxSystem): void {
  sys.register('frozenWave', () => new FrozenWaveVisual());
  sys.register('iceSheet', () => new IceSheetVisual());
  sys.on('burst', 'tideCollision', (s, ev) => { if (ev.t === 'burst') tideCollision(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'sheetCrack', (s, ev) => { if (ev.t === 'burst') sheetCrack(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius); });
  sys.register('waterspout', () => new WaterspoutVisual());
  sys.on('burst', 'spoutSlam', (s, ev) => { if (ev.t === 'burst') spoutSlam(s, ev.x, ev.z, ev.radius, true); });
  sys.on('burst', 'spoutBounce', (s, ev) => { if (ev.t === 'burst') spoutSlam(s, ev.x, ev.z, ev.radius, false); });
  sys.register('mudGolem', () => new MudGolemVisual(false));
  sys.register('mudling', () => new MudGolemVisual(true));
  sys.register('mudPrint', () => new MudDecalVisual(false));
  sys.register('mudPit', () => new MudDecalVisual(true));
  sys.on('burst', 'golemRise', (s, ev) => { if (ev.t === 'burst') mudBurst(s, ev.x, ev.z, Math.max(1.5, ev.radius), 1); });
  sys.on('burst', 'golemCollapse', (s, ev) => { if (ev.t === 'burst') mudBurst(s, ev.x, ev.z, ev.radius, 1.6); });
  sys.on('burst', 'golemSlam', (s, ev) => { if (ev.t === 'burst') golemSlam(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius); });
  sys.register('rainbowLens', () => new RainbowLensVisual());
  sys.on('burst', 'dazzle', (s, ev) => { if (ev.t === 'burst') dazzle(s, ev.x, ev.y, ev.z); });
  sys.register('tidalLock', () => new TidalLockVisual());
  sys.on('burst', 'tidalCrest', (s, ev) => { if (ev.t === 'burst') tidalCrest(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'tidalCollision', (s, ev) => { if (ev.t === 'burst') tideCollision(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'tidalLock', (s, ev) => { if (ev.t === 'burst') tidalLockBurst(s, ev.x, ev.z, ev.radius); });
  sys.register('rimeSkimmer', () => new RimeSkimmerVisual());
  sys.register('rimeTrail', () => new RimeTrailVisual());
  sys.register('crystallize', () => new CrystallizeVisual());
  sys.on('burst', 'skimPass', (s, ev) => { if (ev.t === 'burst') skimPass(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'crystalBurst', (s, ev) => { if (ev.t === 'burst') crystalBurst(s, ev.x, ev.z, ev.radius); });
}

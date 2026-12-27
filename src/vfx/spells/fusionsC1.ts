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
// mudGolem / mudling (ALLY): a jointed clay figure with stone shoulder plates and a friendly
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

import { lensRayPosition } from '../../data/spellTraits';
import { sculpt, place as placeFlow, strands, polar } from '../core/sculpt';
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
    const g = sculpt(arcStripGeo(Math.max(0.15, s.length) * 1.02), 'floe');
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
    this.sheet = this.mesh(sculpt(Geo.fan(ha, 0.06, 42, 12), 'iceShelf'), ICE_SHEET, 'alpha', 2); this.gloss = this.mesh(sculpt(Geo.fan(ha, 0.06, 42, 12), 'iceShelf'), ICE_GLOSS, 'add', 2);
    this.sheet.seed = this.rng.next() * 10; this.gloss.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), base = Math.atan2(s.dz, s.dx), ry = Math.PI / 2 - base, reach = Math.max(1, s.radius);
    const R = reach * smooth(0, 1, this.age / 0.8) + 0.01;          // frozen right behind the 0.8 s wave
    place(this.sheet, s.x, gy + 0.04, s.z, ry, R, 1, R); place(this.gloss, s.x, gy + 0.05, s.z, ry, R, 1, R);
    this.sheet.alpha = 0.51 * this.fade; this.gloss.alpha = 0.68 * this.fade;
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
const OCEAN = strands(6, 48, 1.2, [0.18,0.62,0.85], [1.35,2.3,2.5], (i,u,w,p) => {
  const swell = Math.sin(10*u+i)*0.065, r = 0.39+0.65*u*u+swell+0.026*w;
  polar(p, i*TAU/6+u*8.2, r, u*(0.88+0.025*i)+0.028*w);
});

class WaterspoutVisual extends EntityVisual {
  private ocean!: MeshFx;
  private col!: MeshFx; private foam!: MeshFx; private tox!: MeshFx; private wet!: Decal; private ring!: Decal; private lamp!: VLight; private fade = 1; private toxK = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.toxK = 0;
    this.col = this.mesh(sculpt(Geo.vortex(0.4, 1, 1.3, 0.05, 40, 28), 'current'), SPOUT, 'alpha', 1);
    this.tox = this.mesh(sculpt(Geo.vortex(0.4, 1, 1.3, 0.05, 40, 28), 'current'), SPOUT_TOX, 'alpha', 1);
    this.foam = this.mesh(sculpt(Geo.vortex(0.42, 1, 1.3, 0.05, 40, 28), 'current'), SPOUT_FOAM, 'add', 2);
    this.col.seed = this.rng.next() * 10; this.foam.seed = this.rng.next() * 10; this.tox.seed = this.col.seed;
    this.wet = this.decal(DecalType.Wet); this.wet.color = WET_TINT; this.wet.color2 = WET_GLINT; this.wet.seed = this.rng.next() * 10; this.wet.fadeIn = 0.3;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [0.4, 0.75, 1.2]; this.ring.fadeIn = 0.2;
    this.lamp = this.light(s.x, s.y + 2, s.z, 0.4, 0.7, 1, 0, 8, 0.2, 1);
    this.ocean = this.threadMesh(OCEAN, 2);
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
    placeFlow(this.ocean, s.x, gy+0.07, s.z, top, hh, -spin, this.fade*(0.83-0.36*this.toxK));
    const w = this.wet; w.x = s.x; w.z = s.z; w.size(R * 1.15); w.p0 = 1.6; w.alpha = this.fade; w.commit();
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(R); g.color[1] = lerp(0.75, 0.9, this.toxK); g.color[2] = lerp(1.2, 0.35, this.toxK); g.alpha = 0.45 * this.fade; g.commit();
    this.lamp.set(s.x, gy + 2, s.z); this.lamp.intensity = 5 * rise;
    if (dt <= 0 || this.ending) return;
    const P = sys.particles, splash = this.toxK > 0.5 ? TOX_SPLASH : SPRAY;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.2, s.z);
    P.orbit(splash, 18 * dt, em, R * 0.4, R * 0.8, [3, 5], [0.5, 1.5], [2.6, 4.8], 0, 0.3);
    P.orbit(SPOUT_MIST, 5 * dt, em, R * 0.5, R * 0.9, [2, 3], [0.2, 0.6], [0.5, 1.5], 0, 1.5);
    em.at(s.x, gy + H * rise * 0.95, s.z); P.ring(DROP, Math.round(40 * dt + this.rng.next()), em, top * 0.9, 0.85, collapse < 1 ? -1.1 : 0.28, 0.42, 0.3);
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
  ramp: RAMP.neutral, rampLo: 0.39, rampHi: 0.69, rampGain: 0.84, intensity: 1.14, solid: 0.33, tint: [1.16, 0.69, 0.4],
  noiseA: [3, 3, 0.01, -0.05], chanA: 'worley', noiseB: [9, 8, 0, -0.05], chanB: 'perlin', mix: 0.47, erode: [-0.24, 0.1, 0.01, 0],
  fresnel: [2.2, 0.32, 0, 0], side: 'front',
};
const MUD_STONE: SurfacePreset = {
  ...MUD, rampLo: 0.46, rampHi: 0.74, solid: 0.15, tint: [0.98, 0.8, 0.62],
  noiseA: [1.6, 1.6, 0, 0], chanA: 'cracks', mix: 0.4,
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
// 다리, 가슴, 복부, 머리, 팔, 주먹, 어깨와 등의 암판. 한 부위에 딸린 작은 돌은 한 번에 그린다.
const PARTS = [
  -0.34,0.35,0, 0.29,0.42,0.31,      0.34,0.35,0, 0.29,0.42,0.31,
  0,1.12,0, 0.82,0.56,0.52,          0,0.71,0, 0.51,0.44,0.42,
  0,1.56,0.32, 0.32,0.32,0.31,
  -0.74,1.32,0, 0.29,0.48,0.31,     0.74,1.32,0, 0.29,0.48,0.31,
  -0.99,0.51,0.32, 0.36,0.38,0.4,   0.99,0.51,0.32, 0.36,0.38,0.4,
  -0.75,1.39,0, 0.44,0.34,0.42,     0.75,1.39,0, 0.44,0.34,0.42,
  0,1.33,-0.37, 0.54,0.35,0.26,
];
const NP = PARTS.length / 6, NP_MINI = 9, HEAD = 4;
const golemShapes: THREE.BufferGeometry[] = [];
const DOWN = new THREE.Vector3(0, -1, 0), ARM = new THREE.Vector3();
function golemPart(i: number): THREE.BufferGeometry {
  if (golemShapes[i]) return golemShapes[i];
  const positions: number[] = [], uv: number[] = [];
  function lump(x: number, y: number, z: number, w: number, h: number, d: number, tilt = 0, detail = 0): void {
    const stone = new THREE.IcosahedronGeometry(1, detail), v = stone.getAttribute('position'), tex = stone.getAttribute('uv');
    const c = Math.cos(tilt), sn = Math.sin(tilt);
    for (let k = 0; k < v.count; k++) {
      const a = v.getX(k), b = v.getY(k), f = v.getZ(k);
      const grain = 1 + 0.105 * Math.sin(5*a + 4*b + i) * Math.cos(6*f - 3*b);
      const dx = a * w * grain * (i === 2 ? 1 + b*0.36 : 1), dy = b * h * grain;
      positions.push(x + c*dx - sn*dy, y + sn*dx + c*dy, z + f*d*grain);
      uv.push(tex.getX(k), tex.getY(k));
    }
    stone.dispose();
  }
  lump(0,0,0, 1,1,1, 0,1);
  if (i < 2) {
    lump(0,-0.59,0.23, 1.08,0.45,1.22, 0,1);
    lump(0,0.16,0.72, 0.81,0.62,0.58);
  } else if (i === HEAD) {
    for (const side of [-1,1]) lump(side*0.47,0.32,0.75, 0.63,0.25,0.54, side*0.28);
    lump(0,-0.5,0.57, 0.84,0.51,0.68);
  } else if (i === 7 || i === 8) {
    for (let j = -1; j <= 1; j++) lump(j*0.48,-0.24,0.68, 0.37,0.68,0.44, j*0.12);
    lump(i === 7 ? 0.68 : -0.68,0.16,0.35, 0.5,0.54,0.44);
  } else if (i === 11) {
    // 후면에서도 드러나는 등판과 층진 퇴적암.
    for (let k = -1; k <= 1; k++) lump(0.13*k, k*0.51, -0.68, 1-0.14*Math.abs(k), 0.37, 0.71, -0.12*k, 1);
  } else if (i >= 9) {
    const side = i === 9 ? -1 : 1;
    lump(side*0.46,-0.17,-0.32, 0.8,0.62,0.98, -side*0.28);
    lump(-side*0.21,0.64,-0.24, 0.7,0.62,0.88, -side*0.32);
    lump(-side*0.33,0.15,0.52, 0.75,0.65,0.7, -side*0.21);
    lump(side*0.94,0.44,-0.35, 0.47,0.93,0.63, -side*0.61,1);
    lump(side*0.65,0.23,0.47, 0.53,0.51,0.56, -side*0.33);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return golemShapes[i] = g;
}
// 쪼개진 흉갑 틈의 물줄기가 강타를 준비하면서 밝아진다.
const SEAMS = strands(12, 20, 0.73, [0.08,0.67,0.86], [0.37,2.1,1.85], (i,u,w,p) => {
  const a = i*TAU/6+0.38+0.14*Math.sin(11*u+i), r = 0.12+0.82*u;
  p.set(0.82*r*Math.cos(a)-w*0.037*Math.sin(a), 0.56*r*Math.sin(a)+w*0.037*Math.cos(a), 0.55*Math.sqrt(1-r*r));
  if (i >= 6) {
    const side = i%2 ? 1 : -1, t = 0.1+Math.floor((i-6)/2)*0.22;
    p.set(side*(0.31+0.87*u+0.06*Math.sin(16*u)), t+0.22*Math.sin(3.2*u)+w*0.049, -0.98+0.83*u+0.039*w);
  }
});

class MudGolemVisual extends EntityVisual {
  private seams!: MeshFx;
  private parts: MeshFx[] = []; private rims: MeshFx[] = []; private fan!: MeshFx; private back!: Ribbon; private fill!: Ribbon;
  private fade = 1; private tauntT = 0; private small = false;
  constructor(private readonly mini = false) { super(); }
  protected onInit(s: FxState): void {
    this.endDuration = 0.35; this.fade = 1; this.tauntT = 0.3; this.small = this.mini;
    this.parts.length = this.rims.length = 0;
    const np = this.mini ? NP_MINI : NP;
    for (let i = 0; i < np; i++) {
      const m = this.mesh(golemPart(i), i >= 9 || i === HEAD ? MUD_STONE : MUD, 'alpha', 1);
      m.seed = this.rng.next() * 10; this.parts.push(m);
      if (i === 2) {
        const r = this.mesh(golemPart(2), ALLY_RIM, 'add', 2);
        r.seed = m.seed; this.rims.push(r);
      }
    }
    this.fan = this.mesh(Geo.fan(Math.PI / 4, 0.15, 16, 4), MUD_FAN, 'alpha', 2);
    this.seams = this.threadMesh(SEAMS, 2);
    this.back = this.ribbon(1, 'alpha'); this.fill = this.ribbon(1, 'alpha'); allyBarInit(this.back, this.fill);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(0.5, s.radius) * 1.77, rise = easeOut(this.age / 0.5) * this.fade;
    const yaw = Math.atan2(s.dx, s.dz), c = Math.cos(yaw), sn = Math.sin(yaw);
    const flash = s.dataLen > 2 ? clamp01(s.data[2]) : 0;
    const prep = s.data[3] || 0, down = smooth(0.69, 1, prep);
    const wind = smooth(0, 0.64, prep) * (1 - down);
    const strike = flash, reach = Math.max(strike, down);
    const walk = Math.sin(this.age * 6) * clamp01(Math.hypot(s.vx, s.vz) / 3);
    const bob = (Math.abs(walk)*0.06 + Math.sin(this.age*2.3)*0.018 - 0.12*reach) * R;
    placeFlow(this.seams, s.x, gy+(1.12*R+bob)*rise-(1-rise)*R*0.6, s.z, R, R*rise, yaw, rise*(0.64+wind+strike));
    // 먼저 주먹의 위치를 정한 다음 어깨에서 손목 방향으로 팔을 맞춘다.
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const o = i * 6; let lx = PARTS[o] * R, ly = PARTS[o + 1] * R, lz = PARTS[o + 2] * R;
      const sx = PARTS[o + 3] * R, sy = PARTS[o + 4] * R, sz = PARTS[o + 5] * R;
      if (i < 2) {
        const step = i === 0 ? walk : -walk;
        lz += step * 0.16 * R; ly += Math.max(0, step) * R * 0.09;
      } else ly += bob;
      if (i === 7 || i === 8) {
        ly += (wind * 1.46 - reach * 0.07) * R;
        lz += (0.48 * Math.sin(Math.PI * wind) + 0.24 * wind + reach * 0.74) * R;
        lx *= 1 - 0.22 * wind;
      }
      const wx = s.x + lx * c + lz * sn, wz = s.z - lx * sn + lz * c, wy = gy + ly * rise - (1 - rise) * R * 0.6;
      const m = this.parts[i].mesh;
      m.position.set(wx, wy, wz); m.rotation.set(0, yaw, 0, 'YXZ');
      m.scale.set(sx * rise + 0.001, sy * rise + 0.001, sz * rise + 0.001);
      if (i === 5 || i === 6) {
        ARM.copy(this.parts[i + 2].mesh.position).sub(m.position);
        m.position.addScaledVector(ARM, 0.5); m.scale.y = ARM.length() * 0.66 + 0.001;
        if (ARM.lengthSq() > 0) m.quaternion.setFromUnitVectors(DOWN, ARM.normalize());
      }
      this.parts[i].alpha = this.fade;
      if (i === 2) {
        const rim = this.rims[0];
        rim.mesh.position.copy(m.position); rim.mesh.rotation.copy(m.rotation);
        rim.mesh.scale.copy(m.scale).multiplyScalar(1.04);
        rim.alpha = (0.43 + 0.57 * flash) * this.fade;
      }
    }
    // slam telegraph: a mud fan toward the facing during the wind-up
    const f = this.fan.mesh; f.position.set(s.x, gy + 0.05, s.z); f.rotation.set(0, yaw, 0, 'XYZ'); const fr = 4 * (this.small ? 0.6 : 1); f.scale.set(fr, 1, fr);
    this.fan.alpha = Math.max(wind * 0.8, reach) * this.fade;
    const hp = s.dataLen > 0 ? s.data[0] : 1, head = gy + (PARTS[HEAD * 6 + 1] + 0.75) * R * rise;
    allyBarPose(this.back, this.fill, s.x, head, s.z, this.small ? 0.7 : 1.1, hp, rise * (this.ending ? 0 : 1));
    if (dt <= 0 || this.ending) return;
    // eyes: two warm-blue points on the head front
    em.reset(); em.groundY = gy;
    for (let k = -1; k <= 1; k += 2) {
      const lx = k * 0.13 * R, ly = (PARTS[HEAD * 6 + 1] + 0.04) * R + bob, lz = (PARTS[HEAD * 6 + 2] + 0.33) * R;
      em.at(s.x + lx * c + lz * sn, gy + ly * rise, s.z - lx * sn + lz * c); em.size = this.small ? 1.2 : 2.1; sys.particles.point(EYE, 1, em);
    }
    em.size = this.small ? 1.1 : 2.15;
    for (let hand = 7; hand <= 8; hand++) {
      const pos = this.parts[hand].mesh.position;
      em.at(pos.x, pos.y, pos.z);
      sys.particles.sphere(DROP, (5 + 27 * strike) * dt, em, R * 0.15, 0.3);
      sys.particles.sphere(MUD_DRIP, 6 * dt, em, R * 0.1);
    }
    em.at(s.x, gy + 0.12, s.z);
    if (strike > 0.2) sys.particles.ring(DROP, 75 * strike * dt, em, R * 0.68, 1, 1.3);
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
const MAXRAY = 25, MAXSEC = 4; // 기본 9 + 비 2 + 분열과 공허의 홀 최대 14
const DAZZLE_STAR: PSpec = { life: [0.25, 0.35], size: [0.9, 1.2], sizeEnd: 0.4, sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.8, 2.2], fadeIn: 0.02, priority: 1 };
const PRISM_SPARK: PSpec = { life: [0.3, 0.5], size: [0.06, 0.1], speed: [0.5, 1.5], gravity: -0.5, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.7, intensity: [1.5, 2], fadeOut: 0.5, priority: 3 };
const CAUSTICS = strands(5, 32, 0.9, [0.33,0.74,1.35], [2.1,1.4,0.65], (i,u,w,p) => {
  const a = i*TAU/5+u*2.8, r = 0.64+0.63*u+0.039*w;
  p.set(r*Math.cos(a), r*Math.sin(a), 0.54*Math.cos(u*Math.PI)+w*0.04);
});

class RainbowLensVisual extends EntityVisual {
  private caustics!: MeshFx;
  private lensM!: MeshFx; private rim!: MeshFx; private bands: Ribbon[] = []; private cores: Ribbon[] = []; private sec: Ribbon[] = []; private lamp!: VLight; private fade = 1;
  private ripples: Ribbon[] = []; private inlet!: Ribbon;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2; this.fade = 1; this.bands.length = this.cores.length = this.sec.length = 0;
    this.lensM = this.mesh(Geo.sphere(20, 14), LENS, 'alpha', 1); this.rim = this.mesh(Geo.sphere(20, 14), LENS_RIM, 'add', 2);
    this.caustics = this.threadMesh(CAUSTICS, 2);
    this.ripples.length = 0;
    this.inlet = this.ribbon(1);
    this.inlet.halo = [0.08, 0.58, 1.15]; this.inlet.core = [0.94, 1.75, 1.95];
    for (let i = 0; i < 2; i++) {
      const r = this.ribbon(2);
      r.n = 35; r.halo = [0.07, 0.4, 0.69]; r.core = [0.31, 0.77, 0.86]; r.coreWidth = 0.24;
      r.tex = RibbonTex.Wind; r.scroll = 2; r.noise = 0.23;
      this.ripples.push(r);
    }
    for (let i = 0; i < Math.min(MAXRAY, s.data[0] || 5); i++) {
      const b = this.ribbon(1, 'alpha'); b.coreWidth = 0.035; b.noise = 0.1; b.scroll = 2.2; this.bands.push(b);
      const c = this.ribbon(2); c.coreWidth = 0.26; c.taper0 = 0.55; this.cores.push(c);
    }
    for (let i = 0; i < MAXSEC; i++) { const r = this.ribbon(2, 'alpha'); r.tex = RibbonTex.Plain; r.coreWidth = 0.4; r.taper0 = 1; r.taper1 = 0.5; this.sec.push(r); }
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.95, 0.85, 0, 7, 0.1, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), ly = gy + 1.2, pw = this.fade * easeOut(this.age / 0.15) * (s.phase >= 2 ? 0.5 : 1);
    const base = Math.atan2(s.dz, s.dx), yaw = Math.atan2(s.dx, s.dz), L = Math.max(2, s.length), spread = Math.max(0.05, s.radius);
    const n = this.bands.length, swell = 1 + 0.085 * Math.sin(this.age * TAU * 2);
    place(this.lensM, s.x, ly, s.z, yaw, 1.06 * swell, 1.12 / swell, 0.59);
    place(this.rim, s.x, ly, s.z, yaw, 1.12 * swell, 1.18 / swell, 0.62);
    this.lensM.alpha = pw * 0.67; this.rim.alpha = pw * 0.78;
    placeFlow(this.caustics, s.x, ly, s.z, swell, 1.09/swell, yaw, pw);
    const feed = this.inlet;
    feed.n = 12; feed.width = 0.39; feed.alpha = pw;
    for (let j = 0; j < feed.n; j++) {
      const u = j / (feed.n-1), a = 4*u - this.age*6, wave = 0.23 * Math.sin(Math.PI*u);
      feed.setPoint(j, lerp(sys.focus.x,s.x,u) + s.dz*wave*Math.cos(a), ly + wave*Math.sin(a),
        lerp(sys.focus.z,s.z,u) - s.dx*wave*Math.cos(a));
    }
    feed.commit();
    // 굴절된 물결의 마루가 스펙트럼을 타고 시전 방향으로 흘러간다.
    const front = (this.age * 0.86) % 1;
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i], u = (front + i*0.5) % 1, d = L*u;
      for (let j = 0; j < r.n; j++) {
        const v = j / (r.n-1), a = base + (v*2 - 1)*spread;
        r.setPoint(j, s.x + d*Math.cos(a), ly - u*0.65 + 0.5*Math.sin(u*Math.PI) + 0.12*Math.sin(v*11 - this.age*5), s.z + d*Math.sin(a));
        r.pw[j] = 0.05 + Math.sin(Math.PI*v);
      }
      r.width = 0.28; r.alpha = pw*0.56*Math.sin(u*Math.PI); r.commit();
    }
    for (let k = 0; k < n; k++) {
      const b = this.bands[k], c = this.cores[k];
      const t = lensRayPosition(k, s.data[19] || n), a = base - (2*t - 1)*spread;
      const idx = Math.min(5, Math.floor(t*6)), mix = t*6 - idx;
      for (let j = 0; j < 3; j++) {
        b.halo[j] = c.halo[j] = lerp(RB[idx][0][j], RB[idx+1][0][j], mix);
        b.core[j] = c.core[j] = lerp(RB[idx][1][j], RB[idx+1][1][j], mix);
      }
      const ex = s.x + Math.cos(a) * L, ez = s.z + Math.sin(a) * L, ey = sys.ground(ex, ez) + 0.55;
      const sx = s.x + Math.cos(a) * 0.3, sz = s.z + Math.sin(a) * 0.3;
      b.n = c.n = 23;
      for (let j = 0; j < b.n; j++) {
        const u = j / (b.n-1), swell = Math.sin(Math.PI*u);
        const refract = Math.sin(u*8 - this.age*5 + k*0.53) * swell, wave = 0.12 * refract;
        const x = sx + (ex - sx)*u - Math.sin(a)*wave, z = sz + (ez - sz)*u + Math.cos(a)*wave;
        const y = ly + (ey - ly)*u + 0.46*swell + wave;
        b.setPoint(j,x,y,z); c.setPoint(j,x,y+0.11*Math.sin(u*13-this.age*7+k),z);
        b.pw[j] = (0.18 + 0.73*u + 0.47*swell) * (1 + 0.13*refract) * (1 - 0.64*smooth(0.77, 1, u));
        c.pw[j] = (0.85 + 2.3*Math.max(0, 1 - Math.abs(u - front)*10)) * (1 - 0.78*smooth(0.89, 1, u));
      }
      b.width = 2*L*spread / Math.max(1,n - 1); c.width = 0.21;
      b.alpha = 0.53 * pw; c.alpha = 0.72 * pw; b.commit(); c.commit();
      if (dt > 0 && !this.ending) {
        em.reset().at(ex, ey, ez); em.size = 1.8;
        sys.particles.sphere(PRISM_SPARK, 8*dt, em, 0.31);
      }
    }
    const ns = Math.min(MAXSEC, s.dataLen > 2 ? Math.round(s.data[2]) : 0);
    for (let k = 0; k < MAXSEC; k++) {
      const r = this.sec[k];
      if (k >= ns || s.dataLen < 7 + 4 * k) { r.n = 0; r.alpha = 0; r.commit(); continue; }
      const x0 = s.data[3 + 4 * k], z0 = s.data[4 + 4 * k], x1 = s.data[5 + 4 * k], z1 = s.data[6 + 4 * k], col = RB[(k * 2 + 1) % 7];
      r.halo = col[0] as C3; r.core = col[1] as C3;
      r.setPoint(0, x0, sys.ground(x0, z0) + 0.3, z0); r.setPoint(1, x1, sys.ground(x1, z1) + 0.5, z1); r.n = 2; r.width = 0.21; r.alpha = 0.75 * pw; r.commit();
    }
    this.lamp.set(s.x, ly, s.z); this.lamp.intensity = 9 * pw;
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
const UNDERTOW = strands(9, 30, -0.75, [0.1,0.34,0.57], [0.67,1.7,2.2], (i,u,w,p) => {
  const crest = Math.sin(Math.PI*u);
  polar(p, i*TAU/9+1.6*u+0.04*w, 0.16+0.85*u, crest*(0.39+0.24*Math.cos(8*u+i))+0.12*w);
});

class TidalLockVisual extends EntityVisual {
  private undertow!: MeshFx;
  private rings: MeshFx[] = []; private foams: MeshFx[] = []; private wet!: Decal; private edge!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.rings.length = this.foams.length = 0;
    for (let i = 0; i < NRING; i++) {
      const m = this.mesh(sculpt(Geo.ring(0.86, 64, 6), 'eddy'), TIDE_RING, 'alpha', 2); m.seed = this.rng.next() * 10; this.rings.push(m);
      const f = this.mesh(sculpt(Geo.ring(0.86, 64, 6), 'eddy'), TIDE_FOAM, 'add', 2); f.seed = m.seed; this.foams.push(f);
    }
    this.wet = this.decal(DecalType.Wet); this.wet.color = WET_TINT; this.wet.color2 = WET_GLINT; this.wet.seed = this.rng.next() * 10; this.wet.fadeIn = 0.3;
    this.edge = this.decal(DecalType.GlowRing); this.edge.p2 = 0.04; this.edge.color = [0.35, 0.6, 1.1]; this.edge.fadeIn = 0.3;
    this.undertow = this.threadMesh(UNDERTOW, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(2, s.radius), ebb = s.phase >= 1, prog = s.dataLen > 0 ? clamp01(s.data[0]) : 0;
    const pw = this.fade * easeOut(this.age / 0.4);
    placeFlow(this.undertow, s.x, gy+0.14, s.z, R, 1.27, this.age*0.36, pw*(0.45+0.55*Math.sin(Math.PI*prog)));
    this.undertow.u.uFilament.value.w = ebb ? 0.75 : -0.75;
    for (let k = 0; k < NRING; k++) {
      // each ring sweeps the field once per phase: inward during the flow, outward during the ebb
      const u = (prog + k / NRING) % 1, rr = R * (ebb ? 0.15 + 0.9 * u : 1.05 - 0.9 * u), a = Math.sin(Math.PI * u);
      const ry = this.age * (ebb ? -0.2 : 0.2); place(this.rings[k], s.x, gy + 0.06, s.z, ry, rr, 1, rr); place(this.foams[k], s.x, gy + 0.065, s.z, ry, rr, 1, rr);
      this.rings[k].alpha = a * pw * 0.64; this.foams[k].alpha = a * 0.72 * pw;
      if (dt > 0 && !this.ending) {
        em.reset().at(s.x, gy + 0.21, s.z); em.groundY = gy; em.size = 1.75;
        sys.particles.ring(DROP, 38 * a * dt * pw, em, rr, ebb ? 1.5 : -1.5, 1.1, 0.25, 0.12);
      }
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
    this.body = this.mesh(sculpt(Geo.shard(0.45, 8, 0.55), 'fluke'), GLIDER, 'alpha', 1); this.rim = this.mesh(sculpt(Geo.shard(0.45, 8, 0.55), 'fluke'), GLIDER_RIM, 'add', 2);
    const f = this.frost = this.ribbon(2, 'alpha'); f.facing = Facing.Ground; f.tex = RibbonTex.Plain; f.halo = FROST_H; f.core = FROST_C; f.coreWidth = 0.5; f.taper0 = 1; f.taper1 = 0;
    const v = this.venom = this.ribbon(2, 'alpha'); v.facing = Facing.Ground; v.tex = RibbonTex.Plain; v.halo = VEN_H; v.core = VEN_C; v.coreWidth = 0.4; v.taper0 = 1; v.taper1 = 0;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), mini = s.dataLen > 1 && s.data[1] > 0.5, k = mini ? 0.65 : 1, yaw = Math.atan2(s.dx, s.dz);
    const live = this.ending ? 0 : 1, y = gy + 0.65 + 0.14 * Math.sin(this.age * 14);
    const roll = Math.sin(this.age * 9) * 0.25;
    this.body.mesh.position.set(s.x, y, s.z); this.body.mesh.rotation.set(0, yaw, roll, 'YXZ'); this.body.mesh.scale.set(1.8 * k, 0.56 * k, 1.9 * k);
    this.rim.mesh.position.set(s.x, y, s.z); this.rim.mesh.rotation.set(0, yaw, roll, 'YXZ'); this.rim.mesh.scale.set(1.86 * k, 0.62 * k, 1.97 * k);
    this.body.alpha = live; this.rim.alpha = 0.85 * live;
    if (!this.ending) {
      this.frost.trailPush(s.x+0.65*k*s.dz, gy+0.09, s.z-0.65*k*s.dx, 0.25, 24); this.frost.width = 0.45 * k; this.frost.alpha = 0.85; this.frost.commit();
      this.venom.trailPush(s.x-0.65*k*s.dz, gy+0.12, s.z+0.65*k*s.dx, 0.25, 24); this.venom.width = 0.16 * k; this.venom.alpha = 0.9; this.venom.commit();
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
    const f = this.frost; f.x = cx; f.z = cz; f.hx = r * 1.1; f.hz = L * 0.5 + r; f.rot = rot; f.p0 = 1; f.alpha = 0.62 * this.fade; f.commit();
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

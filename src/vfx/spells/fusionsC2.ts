// M5c Tier B fusions, part 2 (FX_CONTRACT §9.2.6): cometOrbit 얼음 혜성 (ice + gravity), toxicCurrent 독전류
// (lightning + poison), telluricSurge 지전류 (lightning + earth), toxicRadiance 독광 맥동 (poison + light), plagueThralls
// 역병 노예 (poison + dark, ALLY), toxicCondensate 맹독 응축핵 (poison + gravity).
// Same rules as part 1: alpha-blended saturated cores for the bright map, additive glow on top, sustained looks dim.
//
// iceComet: an ice head (alpha ice sphere + additive rim) with a long ice→violet tail ribbon, and its ELLIPSE drawn on the
//   ground around the player (Kepler orbit, the player at the focus: perihelion 2 m, aphelion tracked from data[1], axis
//   data[2]); a white flash as it whips through perihelion. cometTail: frost spot + motes. cometPulse: violet gravity ring
//   pulling inward.
// toxicCurrent (chain only): green-tinged bolts along the jump path with an alpha venom-green ribbon under them (bright
//   map), green sparks at each jumped enemy. toxicSeed: green splash; toxicNova: green ring + radial bolts.
// telluricHead: ground lightning crawling forward — short low bolts forking ahead on the ground, an electric ground ribbon,
//   dust. telluricCrack [G]: a dark scorched crack line (alpha) with additive blue-white cracks and stray sparks.
//   telluricFork / Relay / Spire: bolt bursts, rock spike, dust.
// toxicRadiance: a slow halo at the player tinted with the NEXT pulse; radianceLight = gold nova (alpha gold ring + rays),
//   radiancePoison = green nova (alpha green ring + cloud ring), radianceMeltdown both, big; radianceMini small.
// plagueThrall (ALLY): a hunched dark-violet body (spheres) with green plague glow (eyes, aura motes), a friendly blue
//   outline + a mint ground ring and an HP bar; crumbles on expiry. hexMark: violet rune over the target. thrallRise: dark
//   eruption; thrallBurst: green/violet explosion.
// condenser: a dark-green core (alpha) with a violet gravity rim, green clouds streaming inward from the draw radius,
//   denser with stored stacks; a lens. condensateCore: a green bolus (alpha) with a trail, sized by stacks.
//   condensateWell: a green pool with bubbles and inward motes. condenseExtract: inward ring + flash. condensateBurst:
//   big green cloud blast.

import { sculpt, place as placeFlow, strands, polar } from '../core/sculpt';
import * as THREE from 'three';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';
import { ALLY_RIM, allyBarInit, allyBarPose, place, shockC, wetC } from './fusionsC1';

const em = new Emitter();
type C3 = [number, number, number];

// =================================================================================================== cometOrbit
const COMET: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.5, rampHi: 0.95, rampGain: 1.3, intensity: 1.05, alpha: 1, dark: 1, noiseA: [3, 3, 0.6, -0.4], chanA: 'cracks', mix: 0,
  erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.5, 0.5, 0, 0], side: 'front',
};
const COMET_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.ice, rampLo: 0.75, intensity: 1.2 };
// bright core: centre-weighted glow over the faceted chunk (rim fades out)
const COMET_CORE: SurfacePreset = { ramp: RAMP.ice, rampLo: 0.9, rampHi: 1.0, rampGain: 1.6, intensity: 2.2, mix: 0, fresnel: [1.2, 0, 1, 0], side: 'front' };
const TAIL_H: C3 = [0.12, 0.32, 0.75], TAIL_C: C3 = [0.85, 0.95, 1.2];
const TAILG_H: C3 = [0.2, 0.45, 0.9], TAILG_C: C3 = [1.2, 1.35, 1.6];
const ORB_H: C3 = [0.3, 0.1, 0.6], ORB_C: C3 = [0.72, 0.5, 1.25];
let CHUNK: THREE.BufferGeometry | null = null;
/** faceted ice chunk: a jittered, stretched icosahedron with flat normals (cached) */
function chunkGeo(): THREE.BufferGeometry {
  if (CHUNK) return CHUNK;
  const g = new THREE.IcosahedronGeometry(1, 1), pos = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), h = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453, j = 0.78 + 0.32 * (h - Math.floor(h));
    pos.setXYZ(i, x * j * 0.85, y * j * 0.85, z * j * (z > 0 ? 1.25 : 1.0));
  }
  g.computeVertexNormals(); g.computeBoundingSphere();
  return (CHUNK = g);
}
const SNOW: PSpec = { life: [0.6, 1.0], size: [0.08, 0.14], speed: [0.2, 0.8], gravity: 1, sprite: SPRG.snow, spin: [1, 3], ramp: RAMP.ice, ramp0: [0.8, 0.95], ramp1: 0.7, intensity: [1.2, 1.5], turb: 0.4, fadeOut: 0.5, priority: 3 };
const ICE_DUST: PSpec = {
  blend: 'alpha', life: [0.5, 0.8], size: [0.5, 0.8], sizeEnd: 1.4, speed: [0.2, 0.6], drag: 1, sprite: SPRG.smoke, spin: [0.5, 1], ramp: RAMP.ice, ramp0: [0.6, 0.8], ramp1: 0.6,
  rampTex: 0.5, intensity: 1, alpha: [0.35, 0.5], fadeOut: 0.6, priority: 2,
};
const FLASH: PSpec = { life: [0.16, 0.2], size: [2.2, 2.6], sizeEnd: 1, sprite: SPR.flare_cross, rot: [0, 6.28], ramp: RAMP.ice, ramp0: 0.97, ramp1: 0.9, intensity: [1.6, 1.8], fadeIn: 0.02, priority: 1 };
const PULL_MOTE: PSpec = { life: [0.4, 0.6], size: [0.1, 0.16], sprite: SPR.glow_tight, ramp: RAMP.gravity, ramp0: [0.75, 0.9], ramp1: 0.7, intensity: [1.4, 1.8], fadeIn: 0.2, fadeOut: 0.4, priority: 2 };
const ORB_N = 49;
const IONTAIL = strands(4, 28, 1.8, [0.25,0.6,1.1], [1.3,2.6,3.1], (i,u,w,p) => {
  const a = i*TAU/4+u*4, r = 0.77+0.43*u+0.13*w;
  p.set(r*Math.cos(a), r*Math.sin(a)*0.74, -u*(4.4+i*0.37));
});

class IceCometVisual extends EntityVisual {
  private ionTail!: MeshFx;
  private head!: MeshFx; private rim!: MeshFx; private core!: MeshFx; private tail!: Ribbon; private tailG!: Ribbon; private orbit!: Ribbon; private lamp!: VLight; private ra = 10; private lastPh = 0; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.ra = 10; this.lastPh = 0; this.fade = 1;
    this.head = this.mesh(chunkGeo(), COMET, 'alpha', 1); this.rim = this.mesh(chunkGeo(), COMET_RIM, 'add', 2); this.core = this.mesh(Geo.sphere(14, 10), COMET_CORE, 'add', 2);
    const t = this.tail = this.ribbon(1, 'alpha'); t.tex = RibbonTex.Wind; t.noise = 0.6; t.scroll = 2; t.uvScale = 0.3; t.seed = this.rng.next();
    t.halo = TAIL_H; t.core = TAIL_C; t.coreWidth = 0.45; t.taper0 = 1; t.taper1 = 0;
    const tg = this.tailG = this.ribbon(1, 'add'); tg.tex = RibbonTex.Wind; tg.noise = 0.5; tg.scroll = 3; tg.uvScale = 0.3; tg.seed = this.rng.next();
    tg.halo = TAILG_H; tg.core = TAILG_C; tg.coreWidth = 0.35; tg.taper0 = 1; tg.taper1 = 0;
    const o = this.orbit = this.ribbon(3, 'alpha'); o.facing = Facing.Ground; o.tex = RibbonTex.Plain; o.halo = ORB_H; o.core = ORB_C; o.coreWidth = 0.4; o.taper0 = 1; o.taper1 = 1;
    this.lamp = this.light(s.x, s.y, s.z, 0.6, 0.8, 1, 4, 6, 0.1, 2);
    this.ionTail = this.threadMesh(IONTAIL, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), y = gy + 1.5, R = Math.max(0.6, s.radius) * 0.75, live = this.ending ? 0 : 1, pw = this.fade * easeOut(this.age / 0.3);
    const ph = s.dataLen > 0 ? s.data[0] : 0, dist = s.dataLen > 1 ? s.data[1] : 5, axis = s.dataLen > 2 ? s.data[2] : 0;
    if (dist > this.ra) this.ra = dist;
    const hy = Math.atan2(s.vx || 0.001, s.vz || 0);
    this.head.mesh.position.set(s.x, y, s.z); this.head.mesh.scale.setScalar(R); this.head.mesh.rotation.set(Math.sin(this.age * 2) * 0.3, hy, this.age * 2.5, 'YXZ');
    this.rim.mesh.position.set(s.x, y, s.z); this.rim.mesh.scale.setScalar(R * 1.04); this.rim.mesh.rotation.copy(this.head.mesh.rotation);
    this.core.mesh.position.set(s.x, y, s.z); this.core.mesh.scale.setScalar(R * 0.95);
    this.head.alpha = live * pw; this.rim.alpha = 0.7 * live * pw; this.core.alpha = live * pw * (0.85 + 0.15 * Math.sin(this.age * 11));
    placeFlow(this.ionTail, s.x, y, s.z, R, R, hy, live*pw);
    if (!this.ending) {
      this.tail.trailPush(s.x, y, s.z, 0.3, 40); this.tail.width = R * 1.3; this.tail.alpha = 0.85 * pw; this.tail.commit();
      this.tailG.trailPush(s.x, y, s.z, 0.3, 30); this.tailG.width = R * 0.7; this.tailG.alpha = 0.9 * pw; this.tailG.commit();
    }
    // the ellipse: focus = player, rp = 2, ra tracked; pick the perihelion direction (axis or axis + π) that fits the comet
    const px = sys.focus.x, pz = sys.focus.z, rp = 2, ra = Math.max(rp + 1, this.ra), a = (rp + ra) / 2, e = (ra - rp) / (ra + rp), p = a * (1 - e * e);
    const th = Math.atan2(s.z - pz, s.x - px), r1 = p / (1 + e * Math.cos(th - axis)), r2 = p / (1 + e * Math.cos(th - axis - Math.PI));
    const w = Math.abs(r1 - dist) <= Math.abs(r2 - dist) ? axis : axis + Math.PI, o = this.orbit;
    for (let i = 0; i < ORB_N; i++) {
      const t = (i / (ORB_N - 1)) * TAU, r = p / (1 + e * Math.cos(t - w)), x = px + Math.cos(t) * r, z = pz + Math.sin(t) * r;
      o.setPoint(i, x, sys.ground(x, z) + 0.06, z); o.pw[i] = 0.6 + 0.4 * Math.cos(t - w);
    }
    o.n = ORB_N; o.width = 0.14; o.alpha = 1 * this.fade * (this.ending ? 0 : 1); o.commit();
    this.lamp.set(s.x, y, s.z); this.lamp.intensity = 4 * live;
    if (dt <= 0 || !live) { this.lastPh = ph; return; }
    em.reset(); em.groundY = gy; em.at(s.x, y, s.z);
    sys.particles.sphere(SNOW, 30 * dt, em, R * 0.8, 0); sys.particles.point(ICE_DUST, 12 * dt, em);
    if (this.lastPh > 0.9 && ph < 0.1) { em.size = 1; sys.particles.point(FLASH, 1, em); }      // whips through perihelion
    this.lastPh = ph;
  }
  protected override onEnd(): void { this.tail.fadeAway(this.sys.time, 0.4); this.tailG.fadeAway(this.sys.time, 0.3); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class CometTailVisual extends EntityVisual {
  private d!: Decal; private fade = 1;
  protected onInit(s: FxState): void { this.endDuration = 0.68; this.fade = 1; this.d = this.decal(DecalType.Frost); this.d.seed = this.rng.next(); this.d.rot = this.rng.next() * TAU; this.d.fadeIn = 0.1; this.pose(s, 0); }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const d = this.d; d.x = s.x; d.z = s.z; d.size(Math.max(0.5, s.radius) * 0.9); d.p0 = 1; d.alpha = 0.75 * this.fade; d.commit();
    if (dt <= 0 || this.ending) return;
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.4, s.z); this.sys.particles.disc(SNOW, 3 * dt, em, s.radius * 0.6);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t * t * (3 - 2 * t); this.pose(s, dt); }
}
function cometPulse(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 1), z);
  sys.particles.orbit(PULL_MOTE, 30, em, r * 0.8, r, [1, 2], [-8, -6], [-0.5, 0.5], 0, 1.5);
  shockC(sys, x, z, r, [0.55, 0.35, 1.2], 0.45, 0.08); shockC(sys, x, z, r * 0.6, [0.7, 0.85, 1.3], 0.35, 0.05);
  sys.lights.pulse(x, gy + 1.5, z, 0.6, 0.5, 1, 10, r * 2, 0.01, 0.05, 0.3, 1);
}

// 독낭은 적을 따라다니며 충전되고, 잇는 실선은 실제 중독 범위 안에서만 보인다.
const SAC: SurfacePreset = { ramp: RAMP.poison, rampLo: 0.32, rampHi: 0.94, noiseA: [3, 3, 0.1, -0.5],
  chanA: 'worley', fresnel: [1.5, 1.4, 0, 0.18], intensity: 1.6, displace: [0.09, 2, 1.1], side: 'front' };
class ToxicNodeVisual extends EntityVisual {
  private sac!: MeshFx;
  private wire!: Ribbon;
  protected onInit(s: FxState): void {
    this.endDuration = 0.12;
    this.sac = this.mesh(sculpt(Geo.sphere(18, 12), 'molten'), SAC, 'alpha', 2);
    this.sac.seed = s.seed * 9;
    const w = this.wire = this.ribbon(2);
    w.tex = RibbonTex.Electric; w.halo = TOX_H; w.core = TOX_C;
    w.coreWidth = 0.34; w.scroll = 4; w.noise = 0.7; w.seed = s.seed;
    this.onUpdate(s);
  }
  protected onUpdate(s: FxState): void {
    const q = s.data[0], r = (0.18 + 0.29 * q) * (1 + 0.12 * Math.sin(s.age * (7 + 5 * q)));
    this.sac.mesh.position.set(s.x, s.y, s.z);
    this.sac.mesh.scale.set(r, r * 1.25, r);
    this.sac.alpha = 0.92;
    const w = this.wire;
    w.n = s.data[1] ? 18 : 0; w.width = 0.095 + 0.115 * q; w.alpha = 0.86;
    for (let j = 0; j < w.n; j++) {
      const u = j / (w.n - 1);
      w.setPoint(j, s.x + (s.data[2] - s.x) * u, s.y + (s.data[3] - s.y) * u +
        Math.sin(u * Math.PI) * (0.25 + 0.18 * Math.sin(22 * u + s.age * 21)), s.z + (s.data[4] - s.z) * u);
      w.pw[j] = 0.76 + (1.1+q)*Math.pow(Math.max(0, Math.cos(TAU*(u-s.age*2.2))), 6);
    }
    w.commit();
  }
  protected override onEnd(): void { this.releaseLayers(0.1); }
}
const TOX_BOLT: Partial<BoltStyle> = { width: 0.07, halo: [0.35, 1.2, 0.25], core: [1.3, 1.8, 1.0], outer: [0.05, 0.25, 0.02], outerWidth: 0.4, roughness: 0.25, forks: 2, forkLen: 0.5, segments: 6, arch: 0.15, rejitter: 0.05 };
const TOX_H: C3 = [0.1, 0.42, 0.04], TOX_C: C3 = [0.55, 1.05, 0.35];
const TOX_SPARK: PSpec = { life: [0.25, 0.4], size: [0.06, 0.1], speed: [2, 5], drag: 2, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.poison, ramp0: [0.85, 1], ramp1: 0.7, intensity: [2, 2.6], fadeOut: 0.6, priority: 2 };
const VEN_CLOUD: PSpec = {
  blend: 'alpha', life: [0.7, 1.1], size: [0.7, 1.1], sizeEnd: 2.2, speed: [1.5, 3], drag: 1.6, gravity: -0.3, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.poison, ramp0: [0.42, 0.58], ramp1: 0.35, rampTex: 0.5, intensity: 1, alpha: [0.5, 0.62], fadeIn: 0.08, fadeOut: 0.6, priority: 2,
};
function toxicChain(sys: VfxSystem, p: number[], power: number): void {
  const n = Math.floor(p.length / 3);
  if (n < 2) return;
  const r = sys.ribbons.alloc(2, 'alpha');
  if (r.slot >= 0) {
    r.play(sys.time, 0.5, 0.02, 0.35); r.tex = RibbonTex.Electric; r.noise = 1; r.scroll = 8; r.uvScale = 0.5; r.seed = sys.rng.next();
    r.halo = TOX_H; r.core = TOX_C; r.coreWidth = 0.35; r.taper0 = 1; r.taper1 = 1; r.width = 0.14 + 0.06 * power;
    for (let i = 0; i < Math.min(n, 24); i++) r.setPoint(i, p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);
    r.n = Math.min(n, 24); r.commit(); r.pool.autoFree(r);
  }
  if (power < 0.8) return; // 감염 때는 녹색 실만, 방전할 때는 전광까지.
  for (let i = 0; i + 1 < n; i++) {
    const o = i * 3;
    sys.boltFromPool().strike(p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], sys.time, 0.35, sys.rng.next() * 100, TOX_BOLT, 2);
    em.reset(); em.groundY = sys.ground(p[o + 3], p[o + 5]); em.at(p[o + 3], p[o + 4], p[o + 5]); sys.particles.sphere(TOX_SPARK, 6, em, 0.2, 0.2);
  }
}
function toxicSeed(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.8), z);
  sys.particles.sphere(VEN_CLOUD, 4, em, 0.3, 0.3); sys.particles.sphere(TOX_SPARK, 10, em, 0.2, 0.3);
}
function toxicNova(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.8, z);
  sys.particles.ring(VEN_CLOUD, 12, em, r * 0.5, 1, 0.2, 0, 0.3);
  for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + sys.rng.sym(0.3), ex = x + Math.cos(a) * r, ez = z + Math.sin(a) * r; sys.boltFromPool().strike(x, Math.max(y, gy + 1), z, ex, sys.ground(ex, ez) + 0.3, ez, sys.time, 0.18, sys.rng.next() * 100, TOX_BOLT, 1); }
  shockC(sys, x, z, r, [0.45, 1.2, 0.3], 0.4, 0.07);
  sys.lights.pulse(x, gy + 1, z, 0.5, 1, 0.3, 10, r * 2.5, 0.01, 0.04, 0.25, 1);
}

// =================================================================================================== telluricSurge
const GROUND_BOLT: Partial<BoltStyle> = { width: 0.06, halo: [0.45, 0.6, 1.6], core: [1.5, 1.6, 2.2], outer: [0.1, 0.12, 0.35], outerWidth: 0.3, roughness: 0.35, forks: 2, forkLen: 0.5, segments: 6, arch: 0.05, rejitter: 0.04 };
const EL_H: C3 = [0.05, 0.08, 0.3], EL_C: C3 = [0.7, 0.85, 1.6];
const DUST: PSpec = {
  blend: 'alpha', life: [0.5, 0.9], size: [0.5, 0.8], sizeEnd: 1.4, speed: [0.5, 1.5], drag: 1.2, gravity: -0.3, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.earth, ramp0: [0.35, 0.5], ramp1: 0.3, rampTex: 0.5, intensity: 0.95, alpha: [0.4, 0.55], fadeIn: 0.05, fadeOut: 0.6, priority: 2,
};
const PEBBLE: PSpec = { blend: 'alpha', life: [0.28, 0.49], size: [0.08, 0.16], speed: [2, 4], gravity: 16, sprite: SPRG.rock, spin: [4, 10], ramp: RAMP.earth, ramp0: 0.3, ramp1: 0.2, rampTex: 0.6, intensity: 0.9, fadeOut: 0.6, ground: true, priority: 2 };
const EL_SPARK: PSpec = { ...TOX_SPARK, ramp: RAMP.lightning };
class TelluricHeadVisual extends EntityVisual {
  private trail!: Ribbon; private lamp!: VLight; private t = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05; this.t = 0;
    const r = this.trail = this.ribbon(1, 'alpha'); r.facing = Facing.Ground; r.tex = RibbonTex.Electric; r.noise = 1; r.scroll = 7; r.uvScale = 0.5; r.seed = this.rng.next();
    r.halo = EL_H; r.core = EL_C; r.coreWidth = 0.3; r.taper0 = 1; r.taper1 = 0; r.width = 0.43;
    this.lamp = this.light(s.x, s.y + 0.5, s.z, 0.6, 0.7, 1, 5, 5, 0.05, 2, 0.4);
  }
  protected onUpdate(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z);
    this.trail.trailPush(s.x, gy + 0.05, s.z, 0.15, 28); this.trail.alpha = 0.9; this.trail.commit();
    this.lamp.set(s.x, gy + 0.5, s.z);
    this.t -= dt;
    if (this.t <= 0) {
      this.t = 0.06;
      const base = Math.atan2(s.dz, s.dx);
      for (let k = 0; k < 2; k++) {        // crawling forks ahead on the ground
        const a = base + this.rng.sym(0.9), d = this.rng.range(0.8, 2.0), ex = s.x + Math.cos(a) * d, ez = s.z + Math.sin(a) * d;
        sys.boltFromPool().strike(s.x, gy + 0.1, s.z, ex, sys.ground(ex, ez) + 0.05, ez, sys.time, 0.1, this.rng.next() * 100, GROUND_BOLT, 2);
      }
    }
    if (dt <= 0) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.15, s.z); sys.particles.point(DUST, 14 * dt, em); sys.particles.point(PEBBLE, 16 * dt, em); sys.particles.point(EL_SPARK, 20 * dt, em);
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.3); }
}
const GROUNDARC = strands(4, 26, 1.4, [0.24,0.28,0.89], [1.85,1.82,2.8], (i,u,w,p) => {
  const side = i%2 ? -1 : 1, zig = Math.sin(48*u+i)*Math.cos(21*u+i);
  p.set(side*(0.14+0.12*i+0.19*zig)+w*0.067, 0.18+Math.abs(zig)*0.58+w*0.11, u-0.5);
});

class TelluricCrackVisual extends EntityVisual {
  private groundArc!: MeshFx;
  private burn!: Decal; private cr!: Decal; private fade = 1; private t = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.t = this.rng.next() * 0.3;
    this.burn = this.decal(DecalType.Scorch); this.burn.color = [0.03, 0.03, 0.05]; this.burn.color2 = [0.3, 0.4, 0.9]; this.burn.seed = this.rng.next(); this.burn.fadeIn = 0.05;
    this.cr = this.decal(DecalType.Cracks); this.cr.cell = RAMP.lightning; this.cr.color = [0.6, 0.75, 1.6]; this.cr.seed = this.rng.next(); this.cr.fadeIn = 0.05;
    this.groundArc = this.threadMesh(GROUNDARC, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const L = Math.max(0.5, s.length), cx = s.x + s.dx * L * 0.5, cz = s.z + s.dz * L * 0.5, rot = Math.atan2(-s.dx, s.dz), r = Math.max(0.3, s.radius);
    const b = this.burn; b.x = cx; b.z = cz; b.hx = r * 0.9; b.hz = L * 0.5 + r; b.rot = rot; b.p0 = 0.8; b.alpha = 0.85 * this.fade; b.commit();
    const c = this.cr; c.x = cx; c.z = cz; c.hx = r * 1.4; c.hz = L * 0.5 + r * 1.2; c.rot = rot; c.p0 = 1; c.alpha = (0.6 + 0.3 * Math.sin(this.age * 20)) * this.fade; c.commit();
    placeFlow(this.groundArc, cx, this.sys.ground(cx,cz)+0.11, cz, r, 0.76, -rot, this.fade, L);
    if (dt <= 0 || this.ending) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.35 + this.rng.next() * 0.3;
    const sys = this.sys, u0 = this.rng.next() * L, u1 = Math.min(L, u0 + 1), x0 = s.x + s.dx * u0, z0 = s.z + s.dz * u0, x1 = s.x + s.dx * u1, z1 = s.z + s.dz * u1;
    sys.boltFromPool().strike(x0, sys.ground(x0, z0) + 0.05, z0, x1, sys.ground(x1, z1) + 0.05, z1, sys.time, 0.1, this.rng.next() * 100, GROUND_BOLT, 3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function telluricBurst(sys: VfxSystem, x: number, z: number, r: number, kind: 0 | 1 | 2): void {
  const gy = sys.ground(x, z), P = sys.particles, n = kind === 1 ? 8 : kind === 2 ? 5 : 3;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  P.sphere(PEBBLE, kind === 0 ? 8 : 20, em, 0.3, 0.7); P.sphere(DUST, kind === 0 ? 3 : 8, em, 0.3, 0.3); P.sphere(EL_SPARK, 12, em, 0.3, 0.4);
  for (let i = 0; i < n; i++) { const a = (i / n) * TAU + sys.rng.sym(0.4), d = r * sys.rng.range(0.6, 1), ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d; sys.boltFromPool().strike(x, gy + (kind === 2 ? 1.6 : 0.2), z, ex, sys.ground(ex, ez) + 0.05, ez, sys.time, 0.14, sys.rng.next() * 100, GROUND_BOLT, 1); }
  if (kind === 2) { em.at(x, gy, z); P.cone(PEBBLE, 20, em, 0, 1, 0, 0.3, 0.3); sys.boltFromPool().strike(x, gy + 3, z, x, gy, z, sys.time, 0.2, sys.rng.next() * 100, GROUND_BOLT, 1); }
  if (kind > 0) { shockC(sys, x, z, r, [0.45, 0.6, 1.5], 0.35, 0.06); sys.lights.pulse(x, gy + 1, z, 0.6, 0.7, 1, 10, r * 2.5, 0.01, 0.04, 0.2, 1); }
  const cr = sys.decals.alloc(DecalType.Cracks); cr.x = x; cr.z = z; cr.size(r * 0.8); cr.cell = RAMP.lightning; cr.color = [0.6, 0.75, 1.6]; cr.seed = sys.rng.next(); cr.p0 = 1;
  cr.spawn = sys.time; cr.fadeIn = 0.03; cr.life = 1.2; cr.fadeOut = 0.6; cr.commit();
}

// =================================================================================================== toxicRadiance
const NOVA_GOLD: PSpec = { blend: 'alpha', life: [0.45, 0.5], size: [1, 1], sizeEnd: 2, sprite: SPR.shockwave_thick, orient: Orient.Ground, ramp: RAMP.light, ramp0: 0.5, ramp1: 0.45, intensity: 1.2, alpha: [0.95, 0.95], fadeIn: 0.03, fadeOut: 0.6, priority: 1 };
const NOVA_GREEN: PSpec = { ...NOVA_GOLD, ramp: RAMP.poison, ramp0: 0.55, ramp1: 0.45 };
const GOLD_RAY: PSpec = { life: [0.3, 0.45], size: [0.5, 0.8], speed: [12, 16], drag: 2, sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.06, ramp: RAMP.light, ramp0: [0.85, 0.95], ramp1: 0.7, intensity: [1.6, 2], fadeOut: 0.5, priority: 2 };
const GOLD_GLOW: PSpec = { life: [0.25, 0.3], size: [3, 3.5], sizeEnd: 1.5, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.9, ramp1: 0.8, intensity: [1.2, 1.4], fadeIn: 0.02, priority: 1 };
class ToxicRadianceVisual extends EntityVisual {
  private halo!: Decal; private fade = 1;
  protected onInit(s: FxState): void { this.endDuration = 0.4; this.fade = 1; this.halo = this.decal(DecalType.GlowRing); this.halo.p2 = 0.06; this.halo.fadeIn = 0.3; this.pose(s); }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const last = s.dataLen > 2 ? s.data[2] : 1, next = last === 0 ? 1 : 0, fl = s.dataLen > 1 ? clamp01(s.data[1]) : 0, h = this.halo;
    if (next === 0) { h.color[0] = 1.3; h.color[1] = 1.0; h.color[2] = 0.35; } else { h.color[0] = 0.4; h.color[1] = 1.2; h.color[2] = 0.25; }
    h.x = s.x; h.z = s.z; h.size(1.4 + 0.3 * Math.sin(this.age * 4)); h.alpha = (0.35 + 0.4 * (1 - fl)) * this.fade; h.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
const NG_H: C3 = [0.78, 0.42, 0.02], NG_C: C3 = [1.5, 1.25, 0.55];
const NP_H: C3 = [0.15, 0.55, 0.04], NP_C: C3 = [0.75, 1.45, 0.3];
const NOVA_N = 33;
function novaSetup(r: Ribbon, seed: number): void { r.facing = Facing.Ground; r.tex = RibbonTex.Wind; r.noise = 0.5; r.scroll = 3; r.uvScale = 0.4; r.seed = seed; r.taper0 = r.taper1 = 1; }
/** an expanding ring band on the ground (alpha band + additive core), 0.6 s */
const PETALS = strands(12, 18, 1.6, [0.13,0.53,0.07], [1.2,2,0.23], (i,u,w,p) => {
  polar(p, i*TAU/12+0.19*Math.sin(u*TAU)+0.044*w, 0.55+0.46*u, Math.sin(u*Math.PI)*0.82+w*0.12);
});
const RAYS = strands(24, 8, 2, [1.2,0.59,0.13], [2.6,2.1,0.98], (i,u,w,p) => {
  polar(p, i*TAU/24+0.025*w, (i%2 ? 0.61 : 0.4)*(1-u)+u*1.04, u*u*0.29+0.17*w);
});

class NovaRing extends OneShotVisual {
  private rays!: MeshFx;
  green = false;
  private band!: Ribbon; private core!: Ribbon;
  protected onStart(): void {
    this.duration = 0.6;
    const b = this.band = this.ribbon(1, 'alpha'), c = this.core = this.ribbon(2, 'add');
    novaSetup(b, this.rng.next()); novaSetup(c, this.rng.next());
    b.halo = this.green ? NP_H : NG_H; b.core = this.green ? NP_C : NG_C; b.coreWidth = 0.5;
    c.halo = this.green ? NP_H : NG_H; c.core = this.green ? NP_C : NG_C; c.coreWidth = 0.3;
    this.rays = this.threadMesh(this.green ? PETALS : RAYS, 2);
    this.onTick(0, 0);
  }
  protected override onTick(_dt: number, t: number): void {
    const sys = this.sys, rr = Math.max(0.3, this.radius * easeOut(Math.min(1, t / 0.75))), fadeA = 1 - smooth(0.55, 1, t);
    for (let i = 0; i < NOVA_N; i++) {
      const a = (i / (NOVA_N - 1)) * TAU, x = this.x + Math.cos(a) * rr, z = this.z + Math.sin(a) * rr, g = sys.ground(x, z) + 0.07;
      this.band.setPoint(i, x, g, z); this.core.setPoint(i, x, g + 0.01, z); this.band.pw[i] = this.core.pw[i] = 0.92+0.27*Math.sin(a*12-9*t);
    }
    this.band.n = this.core.n = NOVA_N;
    this.band.width = 0.9 * (1 - 0.4 * t) * this.power; this.band.alpha = 0.95 * fadeA; this.band.commit();
    this.core.width = 0.4 * (1 - 0.4 * t) * this.power; this.core.alpha = fadeA; this.core.commit();
    placeFlow(this.rays, this.x, sys.ground(this.x,this.z)+0.16, this.z, rr, 1-t*0.66, t*0.18, fadeA*this.power);
  }
}
function novaRing(sys: VfxSystem, x: number, z: number, r: number, green: boolean, w: number): void {
  const v = sys.oneShot<NovaRing>('novaRing'); if (!v) return;
  v.x = x; v.z = z; v.radius = r; v.green = green; v.power = w; v.seed = sys.rng.next() * 100; v.start();
}
function radianceNova(sys: VfxSystem, x: number, z: number, r: number, kind: 0 | 1 | 2 | 3): void {
  const gy = sys.ground(x, z), P = sys.particles, big = kind === 2, k = kind === 3 ? 0.4 : big ? 1.4 : 1;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.1, z); em.size = r * 1.0;
  if (kind !== 1) { P.point(NOVA_GOLD, 1, em); novaRing(sys, x, z, r, false, kind === 3 ? 0.6 : 1); }
  if (kind !== 0) {
    em.size = 1.45; em.y = gy + 0.34;
    P.disc(BUBBLE, Math.round(22 * k), em, r * 0.81);
    P.ring(VEN_CLOUD, Math.round(8 * k), em, r * 0.68, 0.3, 0.3);
  }
  em.size = 1; em.at(x, gy + 1, z);
  if (kind !== 1) { P.point(GOLD_GLOW, 1, em); P.ring(GOLD_RAY, Math.round(24 * k), em, 0.5, 1, 0, 0, 0.2); shockC(sys, x, z, r, [1.4, 1.1, 0.4], 0.45, 0.08); }
  if (kind !== 0) { em.y = gy + 0.6; P.ring(VEN_CLOUD, Math.round(18 * k), em, r * 0.35, 1, 0.1, 0, 0.3); shockC(sys, x, z, r * 0.95, [0.45, 1.25, 0.3], 0.5, 0.08); }
  if (kind !== 3) sys.lights.pulse(x, gy + 1.5, z, kind === 1 ? 0.5 : 1, 1, kind === 1 ? 0.3 : 0.6, big ? 22 : 12, r * 2, 0.01, 0.05, 0.3, 1);
  if (big) sys.feedback.shake(0.2);
}

// =================================================================================================== plagueThralls (ally)
const THRALL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.12, rampHi: 0.42, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [0.95, 1.05, 0.9],
  noiseA: [4, 4, 0, -0.2], chanA: 'worley', noiseB: [3, 6, 0, -0.4], chanB: 'streaks', mix: 0.4, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.4, -0.3, 0, 0], side: 'front',
};
const THRALL_GLOW: SurfacePreset = { ramp: RAMP.poison, rampLo: 0.65, rampHi: 0.9, rampGain: 1.3, intensity: 1.1, noiseA: [4, 3, 0, -1], chanA: 'worley', mix: 0, erode: [0.45, 0.2, 0.02, 0], side: 'front' };
const T_EYE: PSpec = { life: [0.05, 0.06], size: [0.16, 0.16], sprite: SPR.glow_tight, ramp: RAMP.poison, ramp0: 0.92, ramp1: 0.9, intensity: [2, 2], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const PLAGUE_MOTE: PSpec = { life: [0.6, 1.0], size: [0.06, 0.1], speed: [0.2, 0.5], gravity: -0.6, sprite: SPR.dust_mote, ramp: RAMP.poison, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.4, 1.8], turb: 0.4, fadeOut: 0.5, priority: 3 };
const DARK_SMOKE: PSpec = { ...VEN_CLOUD, ramp: RAMP.dark, ramp0: [0.15, 0.3], ramp1: 0.08, alpha: [0.55, 0.7] };
const RUNE: PSpec = { life: [0.7, 0.9], size: [0.55, 0.65], sizeEnd: 0.8, speed: [0, 0], gravity: -0.4, sprite: SPRG.rune, ramp: RAMP.dark, ramp0: 0.9, ramp1: 0.75, intensity: [1.8, 2], fadeIn: 0.1, fadeOut: 0.5, priority: 1 };
const RUNE_DARK: PSpec = { ...RUNE, blend: 'alpha', ramp0: 0.35, ramp1: 0.25, size: [0.7, 0.8], sizeEnd: 1.0, intensity: [1, 1], alpha: [0.85, 0.85], priority: 2 };
// [lx, ly, lz, sx, sy, sz] × R: legs, hunched torso, head (forward), arms (long)
const TP = [-0.28, 0.35, 0, 0.2, 0.38, 0.22, 0.28, 0.35, 0, 0.2, 0.38, 0.22, 0, 1.0, 0.12, 0.5, 0.55, 0.42, 0, 1.55, 0.42, 0.26, 0.26, 0.26, -0.55, 0.8, 0.25, 0.16, 0.55, 0.18, 0.55, 0.8, 0.25, 0.16, 0.55, 0.18];
const NT = 6;
class PlagueThrallVisual extends EntityVisual {
  private parts: MeshFx[] = []; private glow!: MeshFx; private rim!: MeshFx; private ring!: Decal; private back!: Ribbon; private fill!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.parts.length = 0;
    for (let i = 0; i < NT; i++) { const m = this.mesh(sculpt(Geo.sphere(18, 12), i === 2 ? 'spectral' : 'basalt'), THRALL, 'alpha', 1); m.seed = this.rng.next() * 10; this.parts.push(m); }
    this.glow = this.mesh(sculpt(Geo.sphere(18, 12), 'spectral'), THRALL_GLOW, 'add', 2); this.rim = this.mesh(sculpt(Geo.sphere(18, 12), 'spectral'), ALLY_RIM, 'add', 2);
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.1; this.ring.color = [0.3, 0.8, 1.2]; this.ring.fadeIn = 0.2;
    this.back = this.ribbon(1, 'alpha'); this.fill = this.ribbon(1, 'alpha'); allyBarInit(this.back, this.fill);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(0.4, s.radius) * 1.6, rise = easeOut(this.age / 0.5) * this.fade;
    const yaw = Math.atan2(s.dx, s.dz), c = Math.cos(yaw), sn = Math.sin(yaw), walk = Math.sin(this.age*9)*clamp01(Math.hypot(s.vx,s.vz)/2);
    for (let i = 0; i < NT; i++) {
      const o = i * 6; let lz = TP[o + 2] * R, ly = TP[o + 1] * R; const lx = TP[o] * R;
      if (i < 2) lz += (i === 0 ? walk : -walk) * 0.12 * R; else if (i >= 4) { lz += (i === 4 ? -walk : walk) * 0.15 * R; ly += Math.abs(walk) * 0.05 * R; }
      const m = this.parts[i].mesh; m.position.set(s.x + lx * c + lz * sn, gy + ly * rise - (1 - rise) * R, s.z - lx * sn + lz * c);
      m.rotation.set(i === 2 ? 0.46+walk*0.11 : i >= 4 ? -0.78+(i === 4 ? walk : -walk)*0.43 : 0, yaw, i >= 4 ? (i === 4 ? -0.24 : 0.24) : -0.09*walk, 'YXZ'); m.scale.set(TP[o + 3] * R + 0.001, TP[o + 4] * R + 0.001, TP[o + 5] * R + 0.001); this.parts[i].alpha = this.fade;
    }
    const torso = this.parts[2].mesh;
    this.glow.mesh.position.copy(torso.position); this.glow.mesh.rotation.copy(torso.rotation); this.glow.mesh.scale.copy(torso.scale).multiplyScalar(1.02); this.glow.alpha = 0.8 * this.fade;
    const life = clamp01((s.life - s.age) / Math.max(0.1, s.life));
    this.glow.mesh.position.y += 0.25 * R;
    this.glow.mesh.position.x -= sn * 0.28 * R; this.glow.mesh.position.z -= c * 0.28 * R;
    this.glow.mesh.scale.multiplyScalar(1.15 + 0.22 * Math.sin(s.age * (5 + (1 - life) * 6)));
    this.glow.intensity = 1.1 + 1.7 * (1 - life);
    this.rim.mesh.position.copy(torso.position); this.rim.mesh.rotation.copy(torso.rotation); this.rim.mesh.scale.copy(torso.scale).multiplyScalar(1.1); this.rim.alpha = 0.8 * this.fade;
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(R * 0.75); r.alpha = 0.5 * this.fade; r.commit();
    const hp = s.dataLen > 1 ? s.data[1] : 1;
    allyBarPose(this.back, this.fill, s.x, gy + 2.0 * R * rise, s.z, 0.8, hp, rise * (this.ending ? 0 : 1));
    if (dt <= 0 || this.ending) return;
    const head = this.parts[3].mesh;
    em.reset(); em.groundY = gy;
    for (let k = -1; k <= 1; k += 2) { const lx = k * 0.09 * R, lz = (TP[20] + 0.22) * R; em.at(s.x + lx * c + lz * sn, head.position.y + 0.02, s.z - lx * sn + lz * c); sys.particles.point(T_EYE, 1, em); }
    em.at(s.x, gy + R * 0.9, s.z); sys.particles.sphere(PLAGUE_MOTE, 8 * dt, em, R * 0.5, 0.3);
  }
  protected override onEnd(s: FxState): void {
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.6, s.z);
    this.sys.particles.sphere(DARK_SMOKE, 6, em, 0.4, 0.5); this.sys.particles.sphere(PLAGUE_MOTE, 14, em, 0.4, 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function hexMark(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 1) + 1.1, z);
  sys.particles.point(RUNE_DARK, 1, em); sys.particles.point(RUNE, 1, em);
}
function thrallRise(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  sys.particles.cone(DARK_SMOKE, 8, em, 0, 1, 0, 0.4, r * 0.5); sys.particles.sphere(PLAGUE_MOTE, 16, em, r * 0.5, 0.8); sys.particles.point(RUNE_DARK, 1, em);
  const sh = sys.decals.alloc(DecalType.Shadow); sh.x = x; sh.z = z; sh.size(r * 1.2); sh.color = [0.05, 0.02, 0.06]; sh.spawn = sys.time; sh.fadeIn = 0.05; sh.life = 1.2; sh.fadeOut = 0.8; sh.commit();
}
function thrallBurst(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.7, z);
  sys.particles.sphere(VEN_CLOUD, 12, em, r * 0.3, 0.4); sys.particles.sphere(DARK_SMOKE, 8, em, r * 0.3, 0.4); sys.particles.sphere(PLAGUE_MOTE, 20, em, r * 0.3, 0.5);
  shockC(sys, x, z, r, [0.45, 1.1, 0.35], 0.4, 0.07); shockC(sys, x, z, r * 0.7, [0.6, 0.3, 1.1], 0.3, 0.05);
  sys.lights.pulse(x, gy + 1, z, 0.5, 1, 0.4, 10, r * 2.5, 0.01, 0.04, 0.25, 1);
}

// =================================================================================================== toxicCondensate
const COND_CORE: SurfacePreset = {
  ramp: RAMP.poison, rampLo: 0.22, rampHi: 0.55, rampGain: 1.2, intensity: 1.0, alpha: 1, dark: 1, noiseA: [3, 3, 1, -1], chanA: 'swirl', noiseB: [5, 4, -0.5, 0.8], chanB: 'worley', mix: 0.5,
  erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.5, 0.3, 0, 0], side: 'front',
};
const COND_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.poison, rampLo: 0.65, intensity: 1.5 };
const IN_CLOUD: PSpec = { ...VEN_CLOUD, life: [0.9, 1.3], size: [1.2, 1.8], sizeEnd: 0.5, drag: 0, gravity: 0, speed: [0, 0], alpha: [0.55, 0.7], fadeIn: 0.25, fadeOut: 0.3, priority: 1 };
const GV_MOTE: PSpec = { ...PULL_MOTE };
const BUBBLE: PSpec = { blend: 'alpha', life: [0.5, 0.9], size: [0.14, 0.26], sizeEnd: 0.35, speed: [0, 0.2], gravity: -0.3, sprite: SPR.bubble, ramp: RAMP.poison, ramp0: [0.5, 0.65], ramp1: 0.4, rampTex: 0.6, intensity: 1, alpha: [0.8, 0.9], fadeOut: 0.3, priority: 3 };
const BOLUS_H: C3 = [0.06, 0.3, 0.04], BOLUS_C: C3 = [0.45, 0.95, 0.3];
const SIPHON = strands(6, 32, 1.2, [0.19,0.45,0.08], [1.1,2.1,0.45], (i,u,w,p) => {
  polar(p, i*TAU/6+u*4.8, 1.57-0.76*u+0.092*w, (i%2 ? -1 : 1)*(1-u)*0.95+w*0.12);
});

class CondenserVisual extends EntityVisual {
  private siphon!: MeshFx;
  private core!: MeshFx; private rim!: MeshFx; private lensFx!: DistortFx; private ring!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1;
    this.core = this.mesh(sculpt(Geo.sphere(24, 16), 'molten'), COND_CORE, 'alpha', 1); this.rim = this.mesh(sculpt(Geo.sphere(24, 16), 'molten'), COND_RIM, 'add', 2);
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.04; this.ring.color = [0.45, 1.0, 0.3]; this.ring.fadeIn = 0.3;
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.6, 2);
    this.siphon = this.threadMesh(SIPHON, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), st = s.dataLen > 0 ? s.data[0] : 0, k = Math.min(1, st / 6), pw = this.fade * easeOut(this.age / 0.4);
    const R = (0.85 + 0.6 * k) * (1 + 0.05 * Math.sin(this.age * 6)), y = gy + 1.6;
    this.core.mesh.position.set(s.x, y, s.z); this.core.mesh.scale.setScalar(R * pw + 0.001); this.core.mesh.rotation.set(0, this.age * 2, 0);
    this.rim.mesh.position.set(s.x, y, s.z); this.rim.mesh.scale.setScalar(R * 1.25 * pw + 0.001); this.core.alpha = pw; this.rim.alpha = pw;
    placeFlow(this.siphon, s.x, y, s.z, R*(1.28-0.32*k), R, this.age*(1.2+k), pw*(0.68+0.5*k));
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(Math.max(1, s.radius)); g.alpha = 0.3 * pw; g.commit();
    this.lensFx.at(s.x, y, s.z); this.lensFx.u.uSize.value.set(R * 3, R * 3); this.lensFx.u.uStrength.value = 0.03 * pw;
    if (dt <= 0 || this.ending) return;
    const L = Math.max(3, s.length) * 0.7;
    em.reset(); em.groundY = gy; em.at(s.x, y - 0.6, s.z);
    sys.particles.orbit(IN_CLOUD, (16 + 20 * k) * dt, em, L * 0.6, L, [0.8, 1.4], [-L * 0.9, -L * 0.7], [0.3, 0.6], 0.2, 1.2);
    em.at(s.x, y, s.z); sys.particles.orbit(GV_MOTE, 14 * dt, em, R * 2, R * 3.5, [3, 5], [-5, -3], [-0.3, 0.3], -0.3, 0.3);
    const targets = sys.enemies;
    if (targets && dt > 0) {
      let drawn = 0;
      for (let i = 0; i < targets.count && drawn < 8; i++) {
        const dx = s.x - targets.x[i], dz = s.z - targets.z[i], d = Math.hypot(dx, dz);
        if (targets.poison[i] <= 0 || d < R || d > L) continue;
        em.at(targets.x[i], targets.y[i] + 1, targets.z[i]);
        em.vx = dx * 1.7; em.vz = dz * 1.7; em.vy = (y - em.y) * 1.7;
        sys.particles.point(BUBBLE, 8 * dt, em); drawn++;
      }
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class CondensateCoreVisual extends EntityVisual {
  private core!: MeshFx; private rim!: MeshFx; private trail!: Ribbon;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05;
    this.core = this.mesh(sculpt(Geo.sphere(18, 12), 'molten'), COND_CORE, 'alpha', 1); this.rim = this.mesh(sculpt(Geo.sphere(18, 12), 'molten'), COND_RIM, 'add', 2);
    const t = this.trail = this.ribbon(1, 'alpha'); t.tex = RibbonTex.Flame; t.noise = 0.8; t.scroll = 4; t.uvScale = 0.5; t.seed = this.rng.next(); t.halo = BOLUS_H; t.core = BOLUS_C; t.coreWidth = 0.4; t.taper0 = 1; t.taper1 = 0;
  }
  protected onUpdate(s: FxState, dt: number): void {
    const st = s.dataLen > 0 ? s.data[0] : 1, R = 0.35 + 0.08 * Math.min(8, st), live = this.ending ? 0 : 1;
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(R); this.rim.mesh.position.set(s.x, s.y, s.z); this.rim.mesh.scale.setScalar(R * 1.25);
    this.core.alpha = live; this.rim.alpha = live;
    if (!this.ending) { this.trail.trailPush(s.x, s.y, s.z, 0.2, 14); this.trail.width = R * 0.8; this.trail.alpha = 0.85; this.trail.commit(); }
    if (dt <= 0 || !live) return;
    em.reset(); em.groundY = this.sys.ground(s.x, s.z); em.at(s.x, s.y, s.z); this.sys.particles.point(VEN_CLOUD, 10 * dt, em);
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.3); }
}
class CondensateWellVisual extends EntityVisual {
  private pool!: Decal; private fade = 1; private t = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.pool = this.decal(DecalType.Wet); this.pool.color = [0.04, 0.09, 0.01]; this.pool.color2 = [0.35, 0.65, 0.1]; this.pool.seed = this.rng.next() * 10; this.pool.fadeIn = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const p = this.pool; p.x = s.x; p.z = s.z; p.size(Math.max(1, s.radius)); p.p0 = 2.4; p.alpha = this.fade; p.commit();
    if (dt <= 0 || this.ending) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.07;
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.05, s.z);
    this.sys.particles.disc(BUBBLE, 1, em, s.radius * 0.8); em.y = gy + 0.3; this.sys.particles.orbit(GV_MOTE, 1, em, s.radius * 0.6, s.radius, [2, 3], [-4, -2], [0, 0.2], 0, 0.3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function condenseExtract(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 1.4, z);
  sys.particles.orbit(IN_CLOUD, 20, em, r * 0.6, r, [1, 1.5], [-r * 1.2, -r], [0, 0.3], -0.5, 0.5);
  shockC(sys, x, z, r, [0.45, 1.1, 0.3], 0.4, 0.06); sys.lights.pulse(x, gy + 1.4, z, 0.5, 1, 0.3, 8, r * 2, 0.01, 0.05, 0.25, 1);
}
function condensateBurst(sys: VfxSystem, x: number, y: number, z: number, r: number, power: number): void {
  const gy = sys.ground(x, z), k = 0.6 + 0.6 * clamp01(power); em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.8), z);
  sys.particles.sphere(VEN_CLOUD, Math.round(20 * k), em, r * 0.3, 0.3); sys.particles.ring(VEN_CLOUD, Math.round(12 * k), em, r * 0.5, 1, 0.1, 0, 0.3); sys.particles.sphere(TOX_SPARK, 20, em, 0.4, 0.4);
  shockC(sys, x, z, r, [0.45, 1.2, 0.3], 0.5, 0.1); shockC(sys, x, z, r * 0.6, [0.6, 0.4, 1.2], 0.35, 0.06);
  wetC(sys, x, z, r * 0.7, [0.04, 0.09, 0.01], [0.35, 0.65, 0.1], 3, 2);
  sys.lights.pulse(x, gy + 1, z, 0.5, 1, 0.3, 14 * k, r * 2.5, 0.01, 0.05, 0.3, 1); sys.feedback.shake(0.12 * k);
}

export function registerFusionsC2(sys: VfxSystem): void {
  sys.register('iceComet', () => new IceCometVisual());
  sys.register('cometTail', () => new CometTailVisual());
  sys.on('burst', 'cometPulse', (s, ev) => { if (ev.t === 'burst') cometPulse(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.register('toxicNode', () => new ToxicNodeVisual());
  sys.on('burst', 'toxicDischarge', (s, ev) => {
    if (ev.t !== 'burst') return;
    em.reset().at(ev.x, ev.y, ev.z); em.size = 1.6;
    s.particles.sphere(TOX_SPARK, 12, em, 0.25, 0.55);
    shockC(s, ev.x, ev.z, ev.radius, TOX_C, 0.28, 0.05);
  });
  sys.on('chain', 'toxicCurrent', (s, ev) => { if (ev.t === 'chain') toxicChain(s, ev.points, ev.power); });
  sys.on('burst', 'toxicSeed', (s, ev) => { if (ev.t === 'burst') toxicSeed(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'toxicNova', (s, ev) => { if (ev.t === 'burst') toxicNova(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.register('telluricHead', () => new TelluricHeadVisual());
  sys.register('telluricCrack', () => new TelluricCrackVisual());
  sys.on('burst', 'telluricFork', (s, ev) => { if (ev.t === 'burst') telluricBurst(s, ev.x, ev.z, Math.max(1.2, ev.radius * 1.5), 0); });
  sys.on('burst', 'telluricRelay', (s, ev) => { if (ev.t === 'burst') telluricBurst(s, ev.x, ev.z, ev.radius, 1); });
  sys.on('burst', 'telluricSpire', (s, ev) => { if (ev.t === 'burst') telluricBurst(s, ev.x, ev.z, ev.radius, 2); });
  sys.register('toxicRadiance', () => new ToxicRadianceVisual());
  sys.registerOneShot('novaRing', () => new NovaRing());
  sys.on('burst', 'radianceLight', (s, ev) => { if (ev.t === 'burst') radianceNova(s, ev.x, ev.z, ev.radius, 0); });
  sys.on('burst', 'radiancePoison', (s, ev) => { if (ev.t === 'burst') radianceNova(s, ev.x, ev.z, ev.radius, 1); });
  sys.on('burst', 'radianceMeltdown', (s, ev) => { if (ev.t === 'burst') radianceNova(s, ev.x, ev.z, ev.radius, 2); });
  sys.on('burst', 'radianceMini', (s, ev) => { if (ev.t === 'burst') radianceNova(s, ev.x, ev.z, ev.radius, 3); });
  sys.register('plagueThrall', () => new PlagueThrallVisual());
  sys.on('burst', 'hexMark', (s, ev) => { if (ev.t === 'burst') hexMark(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'thrallRise', (s, ev) => { if (ev.t === 'burst') thrallRise(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'thrallBurst', (s, ev) => { if (ev.t === 'burst') thrallBurst(s, ev.x, ev.z, ev.radius); });
  sys.register('condenser', () => new CondenserVisual());
  sys.register('condensateCore', () => new CondensateCoreVisual());
  sys.register('condensateWell', () => new CondensateWellVisual());
  sys.on('burst', 'condenseExtract', (s, ev) => { if (ev.t === 'burst') condenseExtract(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'condensateBurst', (s, ev) => { if (ev.t === 'burst') condensateBurst(s, ev.x, ev.y, ev.z, ev.radius, ev.power); });
}

// M5c Tier B fusions, part 3 (FX_CONTRACT §9.2.6): duneWake 모래 물결 (wind + earth), mirage 신기루 (wind + light, ALLY
// decoys), wailingGale 통곡의 바람 (wind + dark), vacuumCorridor 진공 회랑 (wind + gravity), sanctuaryMonolith 성역의 석비
// (earth + light), graveGrasp 무덤의 손아귀 (earth + dark).
// Same rules as parts 1–2: alpha-blended saturated cores for the bright map, additive glow on top, sustained looks dim.
//
// dune [G]: a sand mound (alpha dome with wind-ripple streaks) rising out of the ground, sand trickling off; darker mud
//   dunes; crackling sparks when it absorbed a bolt. duneGust: a 40° sand blast (alpha sand + wind streaks). duneWake
//   anchor: a sand swirl at the player's feet that flares on each volley. sandstorm (F3): a sand ring around the player.
// mirageDecoy (ALLY): a translucent golden robed copy (cone robe, head, hood, arms; alpha gold + additive rim) that wavers
//   (sway / scale jitter / shimmer), a heat-haze lens, an HP bar, flaring white-gold when hit. mirageGust: golden wind
//   sector; mirageFlash: white-gold blast; mirageSwap: gold sparkle swirl.
// wailingGale: a dark-violet wind cone (alpha fan + additive streak fan) with wraith streaks (stretched violet wisps) and
//   pale spectral faces flying out on each wail; the F3 back wail flips the cone. wail: cone burst; panicCollision: puff.
// vacuumCorridor: during the pull a pale corridor band (alpha) with air streaks sucked in from both sides toward the line;
//   the boom is a white ring front (torus, perpendicular to the line) with a lens and kicked dust travelling along it.
//   vacuumWake [G]: a ground wind streak. sonicBoom: ring, screen shock, flash.
// sanctuaryMonolith: a carved grey stone monolith (alpha) with glowing gold runes (additive layer), a soft gold dome (rim
//   only) and a gold ground ring + sigil, motes rising at the edge; topples along dx,dz. monolithBeam: gold beam from the
//   top. monolithSlam / monolithTopple: dust + gold shock.
// graveHand: a stone hand (palm + curled claws, alpha grey stone + violet crack glow) bursting out, gripping (claws
//   curl), dragging under (sinks); a dark grave stain under it. graveGrasp anchor: a faint dark stain at the cursor.
//   handRise: dirt burst; dragUnder: dirt implode + dark puff; graveExecute: violet flash + soul wisp.

import * as THREE from 'three';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';
import { ALLY_RIM, allyBarInit, allyBarPose, place, shockC } from './fusionsC1';

const em = new Emitter();
type C3 = [number, number, number];
const EUL = new THREE.Euler();
let BOX: THREE.BufferGeometry | null = null;
function boxGeo(): THREE.BufferGeometry { if (!BOX) { BOX = new THREE.BoxGeometry(1, 1, 1); BOX.computeBoundingSphere(); } return BOX; }

// =================================================================================================== duneWake
const SAND: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.5, rampHi: 0.8, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [1.12, 0.96, 0.7],
  noiseA: [8, 1.2, 0.3, 0], chanA: 'streaks', noiseB: [3, 3, 0, 0], chanB: 'perlin', mix: 0.35, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.2, -0.5, 0, 0], side: 'front',
};
const MUD_DUNE: SurfacePreset = { ...SAND, rampLo: 0.18, rampHi: 0.4, tint: [0.95, 0.85, 0.75] };
const SAND_DUST: PSpec = {
  blend: 'alpha', life: [0.6, 1.0], size: [0.6, 1.0], sizeEnd: 1.8, speed: [0.5, 1.5], drag: 1.2, gravity: -0.2, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.earth, ramp0: [0.55, 0.7], ramp1: 0.5, rampTex: 0.5, intensity: 1, alpha: [0.45, 0.6], fadeIn: 0.05, fadeOut: 0.6, priority: 2,
};
const SAND_GRAIN: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.05, 0.09], speed: [0.5, 1.5], gravity: 6, sprite: SPR.dust_mote, ramp: RAMP.earth, ramp0: [0.6, 0.75], ramp1: 0.55, rampTex: 0.4, intensity: 1, alpha: [0.9, 1], ground: true, priority: 3 };
const WIND_STREAK: PSpec = { life: [0.3, 0.5], size: [0.5, 0.8], sprite: SPR.wind_streak_2, orient: Orient.Stretch, stretch: 0.07, ramp: RAMP.wind, ramp0: [0.75, 0.9], ramp1: 0.6, intensity: [1.2, 1.5], fadeIn: 0.1, fadeOut: 0.5, priority: 2 };
const SAND_BLAST: PSpec = { ...SAND_DUST, speed: [6, 10], drag: 2, life: [0.5, 0.8], size: [0.7, 1.1], sizeEnd: 2.2 };
const SPARK: PSpec = { life: [0.2, 0.35], size: [0.05, 0.09], speed: [1.5, 4], drag: 2, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: [0.85, 1], ramp1: 0.7, intensity: [2, 2.6], fadeOut: 0.6, priority: 2 };
class DuneVisual extends EntityVisual {
  private body!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const mud = s.dataLen > 1 && s.data[1] > 0.5;
    this.body = this.mesh(Geo.dome(18, 6), mud ? MUD_DUNE : SAND, 'alpha', 1); this.body.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(0.6, s.radius), rise = easeOut(this.age / 0.4) * (0.35 + 0.65 * this.fade);
    const yaw = Math.atan2(s.dx || 0.3, s.dz || 1);
    place(this.body, s.x, gy - 0.05, s.z, yaw, R * 1.05, R * 0.95 * rise + 0.01, R * 0.85); this.body.alpha = this.fade;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + R * 0.4 * rise, s.z); sys.particles.disc(SAND_GRAIN, 6 * dt, em, R * 0.6);
    if (s.dataLen > 2 && s.data[2] > 0.5 && this.rng.next() < dt * 8) sys.particles.sphere(SPARK, 4, em, R * 0.5, 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class DuneWakeVisual extends EntityVisual {
  private ring!: Decal;
  protected onInit(s: FxState): void { this.endDuration = 0.3; this.ring = this.decal(DecalType.Scorch); this.ring.color = [0.32, 0.24, 0.12]; this.ring.color2 = [0.6, 0.45, 0.25]; this.ring.seed = this.rng.next(); this.ring.fadeIn = 0.3; this.pose(s, 0); }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const fl = s.dataLen > 0 ? clamp01(s.data[0]) : 0, f = this.ending ? 1 - this.endT : 1, r = this.ring;
    r.x = s.x; r.z = s.z; r.size(1.2 + 0.8 * fl); r.rot = this.age * 2; r.p0 = 0.5; r.alpha = (0.3 + 0.4 * fl) * f; r.commit();
    if (dt <= 0 || this.ending) return;
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.2, s.z);
    this.sys.particles.orbit(SAND_GRAIN, (10 + 40 * fl) * dt, em, 0.6, 1.4, [3, 5], [0.5, 1.5], [1, 2], 0, 0.3);
  }
}
class SandstormVisual extends EntityVisual {
  private fade = 1;
  protected onInit(): void { this.endDuration = 0.5; this.fade = 1; }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    if (dt <= 0) return;
    const gy = this.sys.ground(s.x, s.z), R = Math.max(2, s.radius); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
    this.sys.particles.orbit(SAND_DUST, 30 * dt * this.fade, em, R * 0.5, R, [2, 3], [-0.2, 0.2], [0.2, 0.6], 0, 1.5);
    this.sys.particles.orbit(WIND_STREAK, 20 * dt * this.fade, em, R * 0.4, R, [3, 4], [0, 0], [0, 0.2], 0.3, 1.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function duneGust(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number): void {
  const gy = sys.ground(x, z), l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  em.reset(); em.groundY = gy; em.at(x + ux * 0.6, gy + 0.6, z + uz * 0.6);
  sys.particles.cone(SAND_BLAST, Math.round(8 + r * 1.5), em, ux, 0.08, uz, 0.35, 0.4); sys.particles.cone(WIND_STREAK, 10, em, ux, 0.05, uz, 0.35, 0.4);
  em.vx = ux * r * 1.5; em.vz = uz * r * 1.5; sys.particles.cone(SAND_GRAIN, 14, em, ux, 0.3, uz, 0.35, 0.3); em.vx = em.vz = 0;
}

// =================================================================================================== mirage (ally decoys)
const GOLD_GHOST: SurfacePreset = {
  ramp: RAMP.light, rampLo: 0.4, rampHi: 0.75, rampGain: 1.2, intensity: 1.05, alpha: 0.65, dark: 0.45, tint: [1.15, 0.92, 0.55],
  noiseA: [3, 6, 0, -1.2], chanA: 'streaks', noiseB: [2, 3, 0.4, -0.5], chanB: 'perlin', mix: 0.5, erode: [0.05, 0.3, 0.02, 0.4], fresnel: [1.4, 0.4, 0, 0.3], side: 'front',
};
const GOLD_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.light, rampLo: 0.78, intensity: 1.4, tint: [1.15, 0.95, 0.6] };
const GOLD_MOTE: PSpec = { life: [0.6, 1.0], size: [0.06, 0.1], speed: [0.2, 0.5], gravity: -0.8, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.4, 1.8], turb: 0.4, fadeOut: 0.5, priority: 3 };
const GOLD_FLASH: PSpec = { life: [0.18, 0.22], size: [2.4, 2.8], sizeEnd: 1, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.4, 1.6], fadeIn: 0.02, priority: 1 };
const GOLD_WIND: PSpec = { ...WIND_STREAK, ramp: RAMP.light, ramp0: [0.75, 0.9] };
const GOLD_DUST: PSpec = { ...SAND_DUST, ramp: RAMP.light, ramp0: [0.55, 0.68], ramp1: 0.5, alpha: [0.35, 0.5] };
// [geo, lx, ly, lz, sx, sy, sz] — robe (cone), torso (sphere), head, hood (cone), arms (sphere)
const MP = [0, 0, 0, 0, 0.42, 1.25, 0.42, 1, 0, 1.15, 0, 0.24, 0.32, 0.2, 1, 0, 1.55, 0.02, 0.15, 0.16, 0.15, 0, 0, 1.5, -0.03, 0.2, 0.42, 0.2, 1, -0.28, 1.05, 0.04, 0.08, 0.32, 0.08, 1, 0.28, 1.05, 0.04, 0.08, 0.32, 0.08];
const NM = 6;
class MirageDecoyVisual extends EntityVisual {
  private parts: MeshFx[] = []; private rims: MeshFx[] = []; private hazeFx!: DistortFx; private back!: Ribbon; private fill!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.parts.length = this.rims.length = 0;
    for (let i = 0; i < NM; i++) {
      const g = MP[i * 7] === 0 ? Geo.cone(16, 4) : Geo.sphere(14, 10);
      const m = this.mesh(g, GOLD_GHOST, 'alpha', 1); m.seed = this.rng.next() * 10; this.parts.push(m);
      const r = this.mesh(g, GOLD_RIM, 'add', 2); r.seed = m.seed; this.rims.push(r);
    }
    this.hazeFx = this.haze(s.x, s.y + 1, s.z, 0.9, 1.3, 0.012, 3);
    this.back = this.ribbon(1, 'alpha'); this.fill = this.ribbon(1, 'alpha'); allyBarInit(this.back, this.fill);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), fl = s.dataLen > 1 ? clamp01(s.data[1]) : 0, rise = easeOut(this.age / 0.35) * this.fade;
    const yaw = Math.atan2(s.dx || 0, s.dz || 1), c = Math.cos(yaw), sn = Math.sin(yaw), t = this.age;
    const waver = Math.sin(t * 7) * 0.05, jit = 1 + 0.04 * Math.sin(t * 13.7);
    for (let i = 0; i < NM; i++) {
      const o = i * 7, lx = (MP[o + 1] + waver * MP[o + 2]) * 1.2, ly = MP[o + 2] * 1.2, lz = MP[o + 3] * 1.2;
      const m = this.parts[i].mesh, r = this.rims[i].mesh;
      m.position.set(s.x + lx * c + lz * sn, gy + ly * rise, s.z - lx * sn + lz * c); m.rotation.set(0, yaw, waver * 0.5, 'YXZ');
      m.scale.set(MP[o + 4] * jit * 1.2, MP[o + 5] * rise / jit * 1.2 + 0.001, MP[o + 6] * jit * 1.2);
      r.position.copy(m.position); r.rotation.copy(m.rotation); r.scale.copy(m.scale).multiplyScalar(1.06);
      this.parts[i].alpha = (0.75 + 0.25 * fl) * this.fade * (0.85 + 0.15 * Math.sin(t * 5 + i)); this.rims[i].alpha = (0.6 + 0.4 * fl) * this.fade;
    }
    this.hazeFx.at(s.x, gy + 1, s.z); this.hazeFx.u.uSize.value.set(0.9, 1.3); this.hazeFx.u.uStrength.value = 0.012 * this.fade;
    allyBarPose(this.back, this.fill, s.x, gy + 2.4 * rise, s.z, 0.8, s.dataLen > 0 ? s.data[0] : 1, rise * (this.ending ? 0 : 1));
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.9, s.z); sys.particles.sphere(GOLD_MOTE, (6 + 30 * fl) * dt, em, 0.45, 0.4);
  }
  protected override onEnd(s: FxState): void { const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 1, s.z); this.sys.particles.point(GOLD_FLASH, 1, em); this.sys.particles.sphere(GOLD_MOTE, 20, em, 0.5, 0.4); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function mirageGust(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number): void {
  const gy = sys.ground(x, z), l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  em.reset(); em.groundY = gy; em.at(x + ux * 0.5, gy + 0.9, z + uz * 0.5); em.vx = ux * r; em.vz = uz * r;
  sys.particles.cone(GOLD_WIND, 16, em, ux, 0.05, uz, 0.5, 0.3); sys.particles.cone(GOLD_DUST, 8, em, ux, 0.05, uz, 0.5, 0.3); sys.particles.cone(GOLD_MOTE, 14, em, ux, 0.1, uz, 0.5, 0.3);
  em.vx = em.vz = 0;
}
function mirageFlash(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 1, z); em.size = r * 0.6;
  sys.particles.point(GOLD_FLASH, 1, em); em.size = 1; sys.particles.sphere(GOLD_MOTE, 30, em, 0.5, 0.3);
  shockC(sys, x, z, r, [1.4, 1.15, 0.5], 0.4, 0.08); sys.lights.pulse(x, gy + 1.2, z, 1, 0.9, 0.6, 14, r * 2, 0.01, 0.04, 0.25, 1);
}
function mirageSwap(sys: VfxSystem, x: number, z: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  sys.particles.orbit(GOLD_MOTE, 24, em, 0.3, 0.8, [5, 8], [0, 0.3], [1.5, 3], 0, 0.5); sys.particles.orbit(GOLD_WIND, 10, em, 0.3, 0.8, [5, 8], [0, 0], [0.5, 1.5], 0, 1.5);
}

// =================================================================================================== wailingGale
const GALE_FAN: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.15, rampHi: 0.5, rampGain: 1.2, intensity: 1.0, alpha: 0.6, dark: 0.7, noiseA: [3, 1.5, 0, -3], chanA: 'swirl', noiseB: [6, 2, 0.3, -2], chanB: 'streaks', mix: 0.5,
  erode: [0.15, 0.35, 0.03, 0.5], maskV: [0.05, 0.2, 0.65, 1.0], side: 'double',
};
const GALE_STREAKS: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.7, rampHi: 0.95, rampGain: 1.4, intensity: 1.1, noiseA: [10, 1.2, 0, -4], chanA: 'streaks', mix: 0, erode: [0.45, 0.25, 0.02, 0], maskV: [0.1, 0.3, 0.7, 1.0], side: 'double' };
const WRAITH: PSpec = { blend: 'alpha', life: [0.5, 0.8], size: [0.8, 1.2], sizeEnd: 1.6, sprite: SPR.smoke_wisp, orient: Orient.Stretch, stretch: 0.12, ramp: RAMP.dark, ramp0: [0.25, 0.4], ramp1: 0.1, rampTex: 0.5, intensity: 1, alpha: [0.7, 0.85], fadeIn: 0.05, fadeOut: 0.5, priority: 2 };
const WRAITH_GLOW: PSpec = { ...WRAITH, blend: undefined, ramp0: [0.8, 0.92], ramp1: 0.6, intensity: [1.3, 1.6], alpha: undefined, size: [0.6, 0.9], priority: 3 };
const VIOLET_PUFF: PSpec = { ...SAND_DUST, ramp: RAMP.dark, ramp0: [0.25, 0.4], ramp1: 0.1, alpha: [0.5, 0.65] };
class WailingGaleVisual extends EntityVisual {
  private fan!: MeshFx; private streaks!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1;
    const ha = Math.round(Math.max(0.2, s.length) * 100) / 100;
    this.fan = this.mesh(Geo.fan(ha, 0.08, 20, 6), GALE_FAN, 'alpha', 1); this.streaks = this.mesh(Geo.fan(ha, 0.08, 20, 6), GALE_STREAKS, 'add', 2);
    this.fan.seed = this.rng.next() * 10; this.streaks.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), back = s.phase >= 3, dx = back ? -s.dx : s.dx, dz = back ? -s.dz : s.dz, base = Math.atan2(dz, dx), ry = Math.PI / 2 - base;
    const fl = s.dataLen > 0 ? clamp01(s.data[0]) : 0, R = Math.max(2, s.radius) * (0.4 + 0.6 * easeOut(this.age / 0.25 + (back ? 1 : 0))), pw = (0.35 + 0.65 * fl) * this.fade;
    place(this.fan, s.x, gy + 0.6, s.z, ry, R, 1, R); place(this.streaks, s.x, gy + 0.62, s.z, ry, R, 1, R);
    this.fan.alpha = pw; this.streaks.alpha = pw;
    if (dt <= 0 || this.ending) return;
    const ha = Math.max(0.2, s.length), n = Math.round((10 + 50 * fl) * dt + this.rng.next());
    em.reset(); em.groundY = gy;
    for (let i = 0; i < n; i++) {
      const a = base + this.rng.range(-ha, ha), d = this.rng.range(0.5, 2), x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d, sp = this.rng.range(8, 13);
      em.at(x, gy + this.rng.range(0.5, 1.6), z);
      sys.particles.spawn(i % 3 === 0 ? WRAITH_GLOW : WRAITH, em, x, em.y, z, Math.cos(a) * sp, 0.3, Math.sin(a) * sp);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function wail(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number, power: number): void {
  const gy = sys.ground(x, z), l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l, ha = Math.max(0.2, power * Math.PI);
  em.reset(); em.groundY = gy; em.at(x + ux * 0.6, gy + 1, z + uz * 0.6); em.vx = ux * r * 0.6; em.vz = uz * r * 0.6;
  sys.particles.cone(VIOLET_PUFF, 14, em, ux, 0.05, uz, ha, 0.5); em.vx = em.vz = 0;
  shockC(sys, x, z, 2, [0.6, 0.3, 1.1], 0.3, 0.06);
}
function panicCollision(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.6), z); sys.particles.sphere(VIOLET_PUFF, 4, em, 0.3, 0.4);
}

// =================================================================================================== vacuumCorridor
const LOWP_H: C3 = [0.12, 0.08, 0.35], LOWP_C: C3 = [0.55, 0.55, 0.95];
const BOOM_RING: SurfacePreset = { ramp: RAMP.wind, rampLo: 0.75, rampHi: 1.0, rampGain: 1.4, intensity: 1.3, noiseA: [8, 1, 3, 0], chanA: 'streaks', mix: 0, erode: [0.2, 0.3, 0.02, 0], side: 'double' };
const BOOM_DARK: SurfacePreset = { ramp: RAMP.gravity, rampLo: 0.25, rampHi: 0.55, intensity: 1, alpha: 0.6, dark: 0.6, noiseA: [8, 1, 3, 0], chanA: 'streaks', mix: 0, erode: [0.1, 0.3, 0.02, 0], side: 'double' };
const AIR_IN: PSpec = { life: [0.35, 0.5], size: [0.5, 0.8], sprite: SPR.wind_streak_2, orient: Orient.Stretch, stretch: 0.08, ramp: RAMP.wind, ramp0: [0.7, 0.88], ramp1: 0.6, intensity: [1.3, 1.6], fadeIn: 0.15, fadeOut: 0.4, priority: 2 };
const AIR_IN_A: PSpec = { ...AIR_IN, blend: 'alpha', ramp: RAMP.gravity, ramp0: [0.35, 0.5], ramp1: 0.3, intensity: [1, 1], alpha: [0.7, 0.85], size: [0.6, 0.9], priority: 3 };
const KICK: PSpec = { ...SAND_DUST, ramp: RAMP.neutral, ramp0: [0.55, 0.7], speed: [2, 4] };
function ringPose(m: MeshFx, x: number, y: number, z: number, k: number): void { m.mesh.quaternion.setFromEuler(EUL); m.mesh.rotateX(Math.PI / 2); m.mesh.position.set(x, y, z); m.mesh.scale.set(k, k, k); }
class VacuumCorridorVisual extends EntityVisual {
  private band!: Ribbon; private ring!: MeshFx; private dark!: MeshFx; private lensFx!: DistortFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.25; this.fade = 1;
    const b = this.band = this.ribbon(1, 'alpha'); b.facing = Facing.Ground; b.tex = RibbonTex.Wind; b.noise = 0.8; b.scroll = -3; b.uvScale = 0.2; b.seed = this.rng.next(); b.halo = LOWP_H; b.core = LOWP_C; b.coreWidth = 0.4; b.taper0 = 0.4; b.taper1 = 0.8;
    this.ring = this.mesh(Geo.torus(0.12, 40, 8), BOOM_RING, 'add', 1); this.dark = this.mesh(Geo.torus(0.16, 40, 8), BOOM_DARK, 'alpha', 1);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, L = Math.max(4, s.length), ux = s.dx, uz = s.dz, pull = s.phase === 0, pw = this.fade;
    const b = this.band, NB = 8;
    for (let i = 0; i < NB; i++) { const t = i / (NB - 1), x = s.x + ux * L * t, z = s.z + uz * L * t; b.setPoint(i, x, sys.ground(x, z) + 0.05, z); b.pw[i] = 1; }
    b.n = NB; b.width = pull ? 0.7 + 0.5 * easeOut(this.age / 1.2) : 0.9; b.alpha = (pull ? 0.6 : 0.35) * pw; b.commit();
    const d = s.dataLen > 0 ? s.data[0] : 0, fx = s.x + ux * d, fz = s.z + uz * d, gy = sys.ground(fx, fz), on = pull ? 0 : pw;
    EUL.set(0, Math.atan2(ux, uz), 0, 'YXZ');
    ringPose(this.ring, fx, gy + 1, fz, 1.6); ringPose(this.dark, fx, gy + 1, fz, 1.6);
    this.ring.alpha = on; this.dark.alpha = on * 0.8;
    this.lensFx.at(fx, gy + 1, fz); this.lensFx.u.uSize.value.set(2, 2); this.lensFx.u.uStrength.value = 0.05 * on;
    if (dt <= 0 || this.ending) return;
    em.reset();
    if (pull) {
      // air sucked in from both sides toward the line
      const n = Math.round(110 * dt + this.rng.next());
      for (let i = 0; i < n; i++) {
        const t = this.rng.next() * L, side = this.rng.next() < 0.5 ? -1 : 1, off = this.rng.range(2.5, 4.5), px = -uz * side, pz = ux * side;
        const x = s.x + ux * t + px * off, z = s.z + uz * t + pz * off, g = sys.ground(x, z), sp = this.rng.range(7, 10);
        em.groundY = g; em.at(x, g + this.rng.range(0.3, 1.5), z);
        sys.particles.spawn(i & 1 ? AIR_IN_A : AIR_IN, em, x, em.y, z, -px * sp, 0, -pz * sp);
      }
    } else if (d < L) {
      em.groundY = gy; em.at(fx, gy + 0.2, fz); sys.particles.ring(KICK, Math.round(30 * dt + 1), em, 1, 1, 0.3, 0, 0.3);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class VacuumWakeVisual extends EntityVisual {
  private r!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    const r = this.r = this.ribbon(3, 'alpha'); r.facing = Facing.Ground; r.tex = RibbonTex.Wind; r.noise = 0.9; r.scroll = 2; r.uvScale = 0.25; r.seed = this.rng.next(); r.halo = LOWP_H; r.core = LOWP_C; r.coreWidth = 0.3; r.taper0 = 0.5; r.taper1 = 0.5;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const sys = this.sys, L = Math.max(2, s.length), r = this.r;
    for (let i = 0; i < 6; i++) { const t = i / 5, x = s.x + s.dx * L * t, z = s.z + s.dz * L * t; r.setPoint(i, x, sys.ground(x, z) + 0.04, z); r.pw[i] = 1; }
    r.n = 6; r.width = Math.max(0.4, s.radius) * 0.8; r.alpha = 0.45 * this.fade; r.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
function sonicBoom(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 1, z);
  sys.particles.ring(KICK, 18, em, r * 0.5, 1, 0.3, 0, 0.3); sys.particles.ring(AIR_IN, 16, em, 0.4, 1, 0, 0, 0.2);
  shockC(sys, x, z, r * 1.6, [0.75, 0.8, 1.3], 0.35, 0.08); sys.screen.shock(x, gy + 1, z, r * 2, 0.35, 0.35, 0.2); sys.feedback.shake(0.15);
}

// =================================================================================================== sanctuaryMonolith
const STONE: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.3, rampHi: 0.6, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [0.92, 0.9, 0.86],
  noiseA: [3, 3, 0, 0], chanA: 'cracks', noiseB: [6, 6, 0, 0], chanB: 'worley', mix: 0.4, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, -0.25, 0, 0], side: 'front',
};
const RUNES: SurfacePreset = { ramp: RAMP.light, rampLo: 0.75, rampHi: 0.98, rampGain: 1.4, intensity: 1.5, noiseA: [2, 4, 0, 0.15], chanA: 'cracks', mix: 0, erode: [0.42, 0.08, 0.02, 0], side: 'front' };
const GOLD_DOME: SurfacePreset = { ramp: RAMP.light, rampLo: 0.6, rampHi: 0.9, rampGain: 1.2, intensity: 0.7, noiseA: [6, 3, 0.2, 0.1], chanA: 'caustics', mix: 0, erode: [0.04, 0.5, 0.02, 0], fresnel: [2.2, 0.6, 0, 1], side: 'front' };
const BEAM_H: C3 = [0.8, 0.55, 0.12], BEAM_C: C3 = [1.4, 1.25, 0.8];
const DIRT: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.1, 0.2], speed: [2, 5], gravity: 12, sprite: SPRG.rock, spin: [4, 10], ramp: RAMP.earth, ramp0: 0.3, ramp1: 0.2, rampTex: 0.6, intensity: 0.9, fadeOut: 0.6, ground: true, priority: 2 };
function slabPose(m: MeshFx, x: number, y: number, z: number, sx: number, sy: number, sz: number): void { m.mesh.quaternion.setFromEuler(EUL); m.mesh.position.set(x, y, z); m.mesh.scale.set(sx, sy, sz); }
class MonolithVisual extends EntityVisual {
  private stone!: MeshFx; private runes!: MeshFx; private dome!: MeshFx; private ring!: Decal; private sigil!: Decal; private fade = 1; private topple = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1; this.topple = 0;
    this.stone = this.mesh(boxGeo(), STONE, 'alpha', 1); this.runes = this.mesh(boxGeo(), RUNES, 'add', 2); this.dome = this.mesh(Geo.dome(32, 10), GOLD_DOME, 'add', 3);
    this.stone.seed = this.runes.seed = this.rng.next() * 10;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [1.3, 1.0, 0.4]; this.ring.fadeIn = 0.3;
    this.sigil = this.decal(DecalType.Sigil); this.sigil.cell = 0; this.sigil.color = [1.2, 0.95, 0.4]; this.sigil.fadeIn = 0.4; this.sigil.p0 = 1;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), H = Math.max(2, s.length || 4), R = Math.max(2, s.radius), rise = easeOut(this.age / 0.4);
    if (s.phase >= 2) this.topple = Math.min(1, this.topple + dt / 0.4);
    const th = easeOut(this.topple) * (Math.PI / 2 - 0.15), yaw = Math.atan2(s.dx || 0, s.dz || 1);
    EUL.set(th, yaw, 0, 'YXZ');
    const hx = Math.sin(th) * H * 0.5, hy = Math.cos(th) * H * 0.5 * rise, l = Math.hypot(s.dx, s.dz) || 1, fx = (s.dx || 0) / l, fz = (s.dz || 1) / l;
    const py = gy + hy - (1 - rise) * H * 0.5;
    slabPose(this.stone, s.x + fx * hx, py, s.z + fz * hx, 1.1, H * rise + 0.001, 0.75); slabPose(this.runes, s.x + fx * hx, py, s.z + fz * hx, 1.13, H * rise + 0.001, 0.78);
    const live = this.fade * (1 - this.topple * 0.6);
    this.stone.alpha = this.fade; this.runes.alpha = (0.75 + 0.25 * Math.sin(this.age * 3)) * live;
    place(this.dome, s.x, gy, s.z, 0, R, R * 0.55 * rise + 0.01, R); this.dome.alpha = 0.9 * live;
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(R); g.alpha = 0.6 * live; g.commit();
    const sg = this.sigil; sg.x = s.x; sg.z = s.z; sg.size(R * 0.55); sg.rot = this.age * 0.2; sg.alpha = 0.5 * live; sg.commit();
    if (dt <= 0 || this.ending || this.topple > 0) return;
    // motes rising along the sanctuary edge (where hostile bolts fizzle)
    const a = this.rng.next() * TAU, ex = s.x + Math.cos(a) * R, ez = s.z + Math.sin(a) * R;
    em.reset(); em.groundY = gy; em.at(ex, sys.ground(ex, ez) + 0.2, ez); sys.particles.point(GOLD_MOTE, 30 * dt, em);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0.4, 1, t); this.pose(s, dt); }
}
function monolithBeam(sys: VfxSystem, p: number[]): void {
  if (p.length < 6) return;
  for (let k = 0; k < 2; k++) {
    const r = sys.ribbons.alloc(2, k === 0 ? 'alpha' : 'add');
    if (r.slot < 0) continue;
    r.play(sys.time, 0.25, 0.02, 0.18); r.tex = RibbonTex.Plain; r.halo = BEAM_H; r.core = BEAM_C; r.coreWidth = 0.4; r.taper0 = 1; r.taper1 = 0.6; r.width = k === 0 ? 0.14 : 0.06;
    r.setPoint(0, p[0], p[1], p[2]); r.setPoint(1, p[3], p[4], p[5]); r.n = 2; r.commit(); r.pool.autoFree(r);
  }
  em.reset(); em.groundY = sys.ground(p[3], p[5]); em.at(p[3], p[4], p[5]); sys.particles.sphere(GOLD_MOTE, 6, em, 0.2, 0.3);
}
function monolithSlam(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number, topple: boolean): void {
  const gy = sys.ground(x, z), P = sys.particles;
  if (topple) {
    const l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
    for (let i = 1; i <= 4; i++) { const d = i * 1.1, cx = x + ux * d, cz = z + uz * d; em.reset(); em.groundY = gy; em.at(cx, gy + 0.3, cz); P.sphere(SAND_DUST, 4, em, 0.4, 0.3); P.sphere(DIRT, 6, em, 0.3, 0.7); }
    shockC(sys, x + ux * 2.5, z + uz * 2.5, r * 0.5, [1.3, 1.0, 0.45], 0.5, 0.1);
  } else {
    em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z); P.ring(SAND_DUST, 16, em, 1, 1, 0.2, 0, 0.3); P.sphere(DIRT, 20, em, 0.5, 0.7);
    shockC(sys, x, z, r, [1.3, 1.0, 0.45], 0.45, 0.08);
  }
  sys.lights.pulse(x, gy + 2, z, 1, 0.85, 0.5, 12, r * 2, 0.01, 0.05, 0.3, 1); sys.feedback.shake(0.2);
}

// =================================================================================================== graveGrasp
const GRAVE_STONE: SurfacePreset = { ...STONE, rampLo: 0.3, rampHi: 0.55, tint: [0.85, 0.8, 0.92], fresnel: [1.4, -0.35, 0, 0] };
const GRAVE_GLOW: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.7, rampHi: 0.95, rampGain: 1.4, intensity: 1.5, noiseA: [2, 4, 0, 0.3], chanA: 'cracks', mix: 0, erode: [0.42, 0.1, 0.02, 0], side: 'front' };
const SOUL: PSpec = { life: [0.6, 0.9], size: [0.5, 0.7], sizeEnd: 0.9, speed: [1.5, 2.5], gravity: -1, sprite: SPR.smoke_wisp, ramp: RAMP.dark, ramp0: [0.8, 0.92], ramp1: 0.6, intensity: [1.4, 1.8], fadeIn: 0.1, fadeOut: 0.5, priority: 2 };
const GRAVE_PUFF: PSpec = { ...SAND_DUST, ramp: RAMP.earth, ramp0: [0.2, 0.32], ramp1: 0.15, alpha: [0.55, 0.7] };
const VFLASH: PSpec = { life: [0.16, 0.2], size: [1.8, 2.2], sizeEnd: 0.8, sprite: SPR.glow_soft, ramp: RAMP.dark, ramp0: 0.92, ramp1: 0.85, intensity: [1.5, 1.7], fadeIn: 0.02, priority: 1 };
// palm + three claws + thumb: [lx, ly, lz, sx, sy, sz, curl-pivot] in metres for a 1.2 m hand
const HP = [0, 0.55, 0, 0.55, 0.7, 0.28, -0.2, 1.05, 0, 0.13, 0.55, 0.14, 0, 1.12, 0, 0.13, 0.6, 0.14, 0.2, 1.05, 0, 0.13, 0.55, 0.14, 0.34, 0.65, 0.05, 0.12, 0.4, 0.13];
const NH = 5;
class GraveHandVisual extends EntityVisual {
  private parts: MeshFx[] = []; private glow!: MeshFx; private stain!: Decal; private crack!: Decal; private gy = 0; private yaw = 0; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.25; this.fade = 1; this.parts.length = 0; this.gy = this.sys.ground(s.x, s.z); this.yaw = this.rng.next() * TAU;
    for (let i = 0; i < NH; i++) { const m = this.mesh(boxGeo(), GRAVE_STONE, 'alpha', 1); m.seed = this.rng.next() * 10; this.parts.push(m); }
    this.glow = this.mesh(boxGeo(), GRAVE_GLOW, 'add', 2); this.glow.seed = this.parts[0].seed;
    this.stain = this.decal(DecalType.Shadow); this.stain.color = [0.06, 0.03, 0.07]; this.stain.fadeIn = 0.1;
    this.crack = this.decal(DecalType.Cracks); this.crack.cell = RAMP.dark; this.crack.color = [0.6, 0.3, 1.1]; this.crack.seed = this.rng.next(); this.crack.fadeIn = 0.1;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const R = Math.max(0.6, s.radius) / 1.2 * 1.6, ph = s.phase;
    // rise 0→1 during phase 0, hold, sink during phase 2 (dragging) / end
    const up = ph === 0 ? easeOut(this.age / 0.4) : 1, sink = ph >= 2 ? 1 : 0, grip = ph >= 1 ? 1 : 0.15;
    const yOff = (up - 1) * 1.4 * R - sink * 0.7 * R - (1 - this.fade) * 1.2 * R, c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    for (let i = 0; i < NH; i++) {
      const o = i * 6, lx = HP[o] * R, lz = HP[o + 2] * R, curl = i === 0 ? 0 : (i === 4 ? -0.9 : 0.85) * grip;
      let ly = HP[o + 1] * R;
      if (i > 0) ly -= Math.sin(curl) * 0.15 * R;
      EUL.set(i === 0 ? 0 : curl, this.yaw, i === 4 ? 0.5 : (i - 2) * 0.12, 'YXZ');
      const m = this.parts[i].mesh; m.quaternion.setFromEuler(EUL); m.position.set(s.x + lx * c + lz * sn, this.gy + ly + yOff, s.z - lx * sn + lz * c);
      m.scale.set(HP[o + 3] * R, HP[o + 4] * R, HP[o + 5] * R); this.parts[i].alpha = this.fade;
    }
    const p0 = this.parts[0].mesh; this.glow.mesh.position.copy(p0.position); this.glow.mesh.quaternion.copy(p0.quaternion); this.glow.mesh.scale.copy(p0.scale).multiplyScalar(1.03); this.glow.alpha = 0.8 * this.fade;
    const st = this.stain; st.x = s.x; st.z = s.z; st.size(1.1 * R); st.alpha = 0.7 * this.fade; st.commit();
    const cr = this.crack; cr.x = s.x; cr.z = s.z; cr.size(1.3 * R); cr.p0 = 1; cr.alpha = 0.6 * this.fade; cr.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class GraveGraspVisual extends EntityVisual {
  private d!: Decal;
  protected onInit(s: FxState): void { this.endDuration = 0.4; this.d = this.decal(DecalType.Shadow); this.d.color = [0.07, 0.03, 0.08]; this.d.fadeIn = 0.3; this.pose(s); }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void { const d = this.d; d.x = s.x; d.z = s.z; d.size(2.2); d.alpha = 0.35 * (this.ending ? 1 - this.endT : 1); d.commit(); }
}
function handRise(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  sys.particles.sphere(DIRT, 18, em, r * 0.4, 0.8); sys.particles.ring(GRAVE_PUFF, 8, em, r * 0.5, 1, 0.3, 0, 0.3);
  shockC(sys, x, z, r * 1.1, [0.55, 0.3, 0.9], 0.3, 0.05);
}
function dragUnder(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  sys.particles.ring(GRAVE_PUFF, 10, em, r * 0.9, -0.8, 0.3, 0, 0.3); sys.particles.sphere(DIRT, 10, em, r * 0.3, 0.5);
  const cr = sys.decals.alloc(DecalType.Cracks); cr.x = x; cr.z = z; cr.size(r * 1.2); cr.cell = RAMP.dark; cr.color = [0.6, 0.3, 1.1]; cr.seed = sys.rng.next(); cr.p0 = 1; cr.spawn = sys.time; cr.fadeIn = 0.03; cr.life = 1.5; cr.fadeOut = 0.8; cr.commit();
}
function graveExecute(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.8), z);
  sys.particles.point(VFLASH, 1, em); sys.particles.point(SOUL, 3, em); sys.particles.sphere(GRAVE_PUFF, 5, em, 0.3, 0.4);
}

export function registerFusionsC3(sys: VfxSystem): void {
  sys.register('duneWake', () => new DuneWakeVisual());
  sys.register('dune', () => new DuneVisual());
  sys.register('sandstorm', () => new SandstormVisual());
  sys.on('burst', 'duneGust', (s, ev) => { if (ev.t === 'burst') duneGust(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius); });
  sys.register('mirageDecoy', () => new MirageDecoyVisual());
  sys.on('burst', 'mirageGust', (s, ev) => { if (ev.t === 'burst') mirageGust(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius); });
  sys.on('burst', 'mirageFlash', (s, ev) => { if (ev.t === 'burst') mirageFlash(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'mirageSwap', (s, ev) => { if (ev.t === 'burst') mirageSwap(s, ev.x, ev.z); });
  sys.register('wailingGale', () => new WailingGaleVisual());
  sys.on('burst', 'wail', (s, ev) => { if (ev.t === 'burst') wail(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius, ev.power); });
  sys.on('burst', 'panicCollision', (s, ev) => { if (ev.t === 'burst') panicCollision(s, ev.x, ev.y, ev.z); });
  sys.register('vacuumCorridor', () => new VacuumCorridorVisual());
  sys.register('vacuumWake', () => new VacuumWakeVisual());
  sys.on('burst', 'sonicBoom', (s, ev) => { if (ev.t === 'burst') sonicBoom(s, ev.x, ev.z, ev.radius); });
  sys.register('sanctuaryMonolith', () => new MonolithVisual());
  sys.on('chain', 'monolithBeam', (s, ev) => { if (ev.t === 'chain') monolithBeam(s, ev.points); });
  sys.on('burst', 'monolithSlam', (s, ev) => { if (ev.t === 'burst') monolithSlam(s, ev.x, ev.z, 0, 0, ev.radius, false); });
  sys.on('burst', 'monolithTopple', (s, ev) => { if (ev.t === 'burst') monolithSlam(s, ev.x, ev.z, ev.dx ?? 1, ev.dz ?? 0, ev.radius, true); });
  sys.register('graveGrasp', () => new GraveGraspVisual());
  sys.register('graveHand', () => new GraveHandVisual());
  sys.on('burst', 'handRise', (s, ev) => { if (ev.t === 'burst') handRise(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'dragUnder', (s, ev) => { if (ev.t === 'burst') dragUnder(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'graveExecute', (s, ev) => { if (ev.t === 'burst') graveExecute(s, ev.x, ev.y, ev.z); });
}

// M5c Tier B fusions, part 3 (FX_CONTRACT §9.2.6): duneWake 모래 물결 (wind + earth), mirage 신기루 (wind + light, ALLY
// decoys), wailingGale 통곡의 바람 (wind + dark), vacuumCorridor 진공 회랑 (wind + gravity), sanctuaryMonolith 성역의 석비
// (earth + light), graveGrasp 무덤의 손아귀 (earth + dark).
// Same rules as parts 1–2: alpha-blended saturated cores for the bright map, additive glow on top, sustained looks dim.
//
// dune [G]: a crescent ridge with a long windward slope and a steep slip face; darker mud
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

import { sculpt, place as placeFlow, strands, polar } from '../core/sculpt';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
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
function boxGeo(): THREE.BufferGeometry { if (!BOX) { BOX = new RoundedBoxGeometry(1, 1, 1, 2, 0.07); BOX.computeBoundingSphere(); } return BOX; }

// =================================================================================================== duneWake
// 휘어진 능선에서 모래가 바람을 등진 쪽으로 흘러내린다. 바람이 불어오는 면에만 잔물결을 만든다.
const duneShapes: THREE.BufferGeometry[] = [];
function duneRidge(variant: number): THREE.BufferGeometry {
  if (duneShapes[variant]) return duneShapes[variant];
  const p: number[] = [], uv: number[] = [], idx: number[] = [];
  const nx = 26, nz = 22, band = 16;
  for (let i = 0; i <= nx; i++) {
    const x = 2 * i / nx - 1, w = Math.sqrt(Math.max(0, 1 - x*x));
    const crest = -0.05 + 0.32*x*x + 0.085 * Math.sin(4*x + variant*2);
    const peak = Math.pow(1 - x*x, 1.34) * (1 + 0.12*Math.sin(5*x + variant));
    for (let j = 0; j <= nz; j++) {
      const u = j < band ? j/band - 1 : (j-band)/(nz-band);
      const z = crest + (u < 0 ? 1.07 : 0.7) * u * (0.66 + 0.34*w);
      const wave = Math.sin(36*u + 2*x + Math.sin(x*6)) * 0.006 * Math.sin(-u*Math.PI);
      const y = peak * (u < 0 ? Math.pow(1 + u, 1.36) + wave : Math.pow(1-u, 1.23));
      p.push(x, y - 0.045, z);
      uv.push(i / nx, j / nz);
      if (i < nx && j < nz) {
        const a = i*(nz+1) + j, b = a + nz + 1;
        idx.push(a,a+1,b,b,a+1,b+1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx); g.computeVertexNormals();
  return duneShapes[variant] = g;
}
const SAND: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.51, rampHi: 0.83, rampGain: 0.96, tint: [1.3, 0.86, 0.4], solid: 0.065,
  noiseA: [4, 5, 0, -0.04], chanA: 'perlin', noiseB: [29, 29, 0.02, 0], chanB: 'perlin', mix: 0.29,
  distort: 0.08, erode: [-0.3, 0.1, 0.01, 0], heatV: [0.56, 1.14], side: 'front',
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
const SPINDRIFT = strands(5, 26, 1.5, [0.53,0.25,0.08], [1.7,1.22,0.51], (i,u,w,p) => {
  const x = (i-2)*0.39+0.11*Math.sin(4*u+i);
  p.set(x+0.049*w, 0.83-0.28*x*x+Math.sin(u*Math.PI)*0.48-u*u*0.74+0.074*w, 0.15*x*x-u*(0.87+0.12*i));
});

class DuneVisual extends EntityVisual {
  private spindrift!: MeshFx;
  private body!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const mud = s.dataLen > 1 && s.data[1] > 0.5;
    this.body = this.mesh(duneRidge(s.id % 3), mud ? MUD_DUNE : SAND, 'alpha', 1);
    this.body.seed = this.rng.next() * 10;
    this.spindrift = this.threadMesh(SPINDRIFT, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), R = Math.max(0.6, s.radius), rise = easeOut(this.age / 0.4) * (0.35 + 0.65 * this.fade);
    const yaw = Math.atan2(s.dx, s.dz) + 0.11 * Math.sin(s.id * 4.1);
    const kick = s.data[3], gather = s.phase === 2;
    const height = R * (0.51 + 0.09*Math.sin(s.id * 2.7) + kick * 0.57) * rise;
    place(this.body, s.x, gy + (gather ? 0.5 : 0), s.z, yaw, R * 1.57, height + 0.01, R * 1.2);
    this.body.alpha = this.fade * (gather ? 0.5 : 1);
    placeFlow(this.spindrift, s.x, gy+(gather ? 0.5 : 0), s.z, R, height+0.01, yaw, this.fade*rise*(0.47+kick));
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy;
    const side = this.rng.sym(0.68), across = side * R * 1.57, along = (-0.05 + 0.32*side*side) * R;
    const sn = Math.sin(yaw), c = Math.cos(yaw);
    em.at(s.x + c*across + sn*along, gy + height*(1 - side*side), s.z - sn*across + c*along);
    em.vx = sn * 1.65; em.vz = c * 1.65; em.vy = 0.42;
    sys.particles.point(SAND_GRAIN, 13 * dt, em);
    if (!s.data[1]) {
      em.size = 0.93;
      sys.particles.point(SAND_DUST, 4.2 * dt, em);
    }
    if (gather || kick > 0.15) {
      em.vy = gather ? 2.5 : 1.2; em.size = 1.3;
      sys.particles.disc(SAND_DUST, (gather ? 14 : 8 * kick) * dt, em, R * 0.46);
    }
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
  private spirals: Ribbon[] = [];
  protected onInit(): void {
    this.endDuration = 0.5; this.fade = 1; this.spirals.length = 0;
    for (let i = 0; i < 3; i++) {
      const r = this.ribbon(1, 'alpha');
      r.tex = RibbonTex.Wind; r.noise = 0.76; r.scroll = 3; r.uvScale = 0.45;
      r.halo = [0.48, 0.24, 0.07]; r.core = [1.03, 0.71, 0.33]; r.coreWidth = 0.37;
      r.width = 0.43; r.seed = this.rng.next(); this.spirals.push(r);
    }
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    if (dt <= 0) return;
    const gy = this.sys.ground(s.x, s.z), R = Math.max(2, s.radius); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
    this.sys.particles.orbit(SAND_DUST, 30 * dt * this.fade, em, R * 0.5, R, [2, 3], [-0.2, 0.2], [0.2, 0.6], 0, 1.5);
    const rise = Math.min(1, this.age * 4);
    for (let k = 0; k < this.spirals.length; k++) {
      const strand = this.spirals[k];
      for (let i = 0; i <= 18; i++) {
        const u = i / 18, a = this.age * 3.4 + (k / 3 - u * 0.68) * Math.PI * 2;
        const r = R * (0.96 - u * 0.57) * rise;
        strand.setPoint(i, s.x + Math.cos(a) * r, gy + 0.23 + u * 2.15 * rise, s.z + Math.sin(a) * r);
        strand.pw[i] = Math.sin(u * Math.PI);
      }
      strand.n = 19; strand.alpha = 0.84 * this.fade * rise; strand.commit();
    }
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
  ramp: RAMP.light, rampLo: 0.35, rampHi: 0.72, rampGain: 1.2, intensity: 1.1, alpha: 0.82, dark: 0.55, tint: [1.2, 0.85, 0.42],
  noiseA: [3, 6, 0, -1.2], chanA: 'streaks', noiseB: [2, 3, 0.4, -0.5], chanB: 'perlin', mix: 0.5, erode: [0.05, 0.3, 0.02, 0.4], fresnel: [1.4, 0.4, 0, 0.3], side: 'front',
};
const GOLD_RIM: SurfacePreset = { ...ALLY_RIM, ramp: RAMP.light, rampLo: 0.8, intensity: 1.7, tint: [1.15, 0.95, 0.6] };
const WHITE_FLASH: PSpec = { life: [0.2, 0.26], size: [2.6, 3.0], sizeEnd: 1.2, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 1, ramp1: 0.92, intensity: [2.2, 2.6], fadeIn: 0.02, priority: 1 };
const GOLD_SHARD: PSpec = { life: [0.35, 0.6], size: [0.08, 0.14], speed: [3, 6], drag: 2, sprite: SPR.star_4pt, ramp: RAMP.light, ramp0: [0.85, 1], ramp1: 0.7, intensity: [1.8, 2.4], fadeOut: 0.6, priority: 2 };
const GOLD_MOTE: PSpec = { life: [0.6, 1.0], size: [0.06, 0.1], speed: [0.2, 0.5], gravity: -0.8, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.4, 1.8], turb: 0.4, fadeOut: 0.5, priority: 3 };
const GOLD_FLASH: PSpec = { life: [0.18, 0.22], size: [2.4, 2.8], sizeEnd: 1, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.4, 1.6], fadeIn: 0.02, priority: 1 };
const GOLD_WIND: PSpec = { ...WIND_STREAK, ramp: RAMP.light, ramp0: [0.75, 0.9] };
const GOLD_DUST: PSpec = { ...SAND_DUST, ramp: RAMP.light, ramp0: [0.55, 0.68], ramp1: 0.5, alpha: [0.35, 0.5] };
// [geo (0 cone, 1 sphere, 2 box), lx, ly, lz, sx, sy, sz] — robe, torso, head, hood, arms, staff, staff orb (player-sized)
const MP = [0, 0, 0, 0, 0.46, 1.3, 0.46, 1, 0, 1.18, 0, 0.26, 0.34, 0.22, 1, 0, 1.58, 0.02, 0.16, 0.17, 0.16, 0, 0, 1.52, -0.03, 0.22, 0.5, 0.22,
  1, -0.3, 1.08, 0.04, 0.09, 0.32, 0.09, 1, 0.34, 1.12, 0.12, 0.09, 0.3, 0.09, 2, 0.46, 1.0, 0.16, 0.05, 2.0, 0.05, 1, 0.46, 2.05, 0.16, 0.13, 0.13, 0.13];
const NM = 8, MS = 1.25;
const REFRACTION = strands(4, 32, 0.69, [0.75,0.47,0.13], [1.83,1.52,0.64], (i,u,w,p) => {
  const r = 0.58-0.23*u+0.1*Math.sin(11*u+i);
  polar(p, i*TAU/4+u*3.2, r+0.06*w, u+0.03*w);
});

class MirageDecoyVisual extends EntityVisual {
  private refraction!: MeshFx;
  private parts: MeshFx[] = []; private rims: MeshFx[] = []; private hazeFx!: DistortFx; private back!: Ribbon; private fill!: Ribbon; private fade = 1; private prevFl = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.parts.length = this.rims.length = 0; this.prevFl = 0;
    for (let i = 0; i < NM; i++) {
      const g = MP[i * 7] === 0 ? sculpt(Geo.cone(36, 12), i === 0 ? 'robe' : 'hat') : MP[i * 7] === 2 ? boxGeo() : Geo.sphere(14, 10);
      const m = this.mesh(g, GOLD_GHOST, 'alpha', 1); m.seed = this.rng.next() * 10; this.parts.push(m);
      const r = this.mesh(g, GOLD_RIM, 'add', 2); r.seed = m.seed; this.rims.push(r);
    }
    this.hazeFx = this.haze(s.x, s.y + 1, s.z, 1.1, 1.6, 0.02, 3);
    this.back = this.ribbon(1, 'alpha'); this.fill = this.ribbon(1, 'alpha'); allyBarInit(this.back, this.fill);
    this.refraction = this.threadMesh(REFRACTION, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), fl = s.dataLen > 1 ? clamp01(s.data[1]) : 0, rise = easeOut(this.age / 0.35) * this.fade;
    const yaw = Math.atan2(s.dx, s.dz), c = Math.cos(yaw), sn = Math.sin(yaw), t = this.age;
    const waver = Math.sin(t * 7) * 0.06 + Math.sin(t * 17.3) * 0.02, jit = 1 + 0.05 * Math.sin(t * 13.7);
    placeFlow(this.refraction, s.x, gy, s.z, MS*jit, MS*2.1*rise, yaw+t, rise*(0.72+fl));
    for (let i = 0; i < NM; i++) {
      const o = i * 7, lx = (MP[o + 1] + waver * MP[o + 2]) * MS, ly = MP[o + 2] * MS, lz = MP[o + 3] * MS;
      const m = this.parts[i].mesh, r = this.rims[i].mesh;
      m.position.set(s.x + lx * c + lz * sn, gy + ly * rise, s.z - lx * sn + lz * c); m.rotation.set(0, yaw, waver * 0.5, 'YXZ');
      m.scale.set(MP[o + 4] * jit * MS, MP[o + 5] * rise / jit * MS + 0.001, MP[o + 6] * jit * MS);
      r.position.copy(m.position); r.position.x += c*waver*2; r.position.z -= sn*waver*2; r.rotation.copy(m.rotation); r.scale.copy(m.scale).multiplyScalar(1.06);
      this.parts[i].alpha = (0.85 + 0.15 * fl) * this.fade * (0.88 + 0.12 * Math.sin(t * 5 + i)); this.rims[i].alpha = (0.7 + 0.3 * fl) * this.fade;
    }
    this.hazeFx.at(s.x, gy + 1.1, s.z); this.hazeFx.u.uSize.value.set(1.1, 1.6); this.hazeFx.u.uStrength.value = 0.02 * this.fade;
    allyBarPose(this.back, this.fill, s.x, gy + 2.85 * rise, s.z, 0.8, s.dataLen > 0 ? s.data[0] : 1, rise * (this.ending ? 0 : 1));
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 1.1, s.z); sys.particles.sphere(GOLD_MOTE, (8 + 30 * fl) * dt, em, 0.5, 0.4);
    if (fl > this.prevFl + 0.25) decoyFlash(sys, s.x, s.z, 0.8);
    this.prevFl = fl;
  }
  protected override onEnd(s: FxState): void { decoyFlash(this.sys, s.x, s.z, 1.3); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function decoyFlash(sys: VfxSystem, x: number, z: number, k: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 1.1, z); em.size = k;
  sys.particles.point(WHITE_FLASH, 1, em); sys.particles.point(GOLD_FLASH, 1, em); em.size = 1;
  sys.particles.sphere(GOLD_SHARD, Math.round(14 * k), em, 0.4, 0.5); sys.particles.sphere(GOLD_MOTE, Math.round(16 * k), em, 0.5, 0.4);
  shockC(sys, x, z, 1.4 * k, [1.4, 1.2, 0.6], 0.3, 0.07); sys.lights.pulse(x, gy + 1.2, z, 1, 0.9, 0.6, 10 * k, 4 * k, 0.01, 0.03, 0.2, 1);
}
function mirageGust(sys: VfxSystem, x: number, z: number, dx: number, dz: number, r: number): void {
  const gy = sys.ground(x, z), l = Math.hypot(dx, dz) || 1, ux = dx / l, uz = dz / l;
  em.reset(); em.groundY = gy; em.at(x + ux * 0.5, gy + 0.9, z + uz * 0.5); em.vx = ux * r; em.vz = uz * r;
  em.size = 1.5; em.life = 1.25;
  for (const side of [-1, 1]) {
    em.at(x - uz * side * 0.45, gy + 0.55, z + ux * side * 0.45);
    sys.particles.cone(GOLD_WIND, 6, em, ux, 0.12, uz, 0.18, 0.24);
  }
  em.size = em.life = 1;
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
const ECHOES = strands(7, 24, 1.67, [0.32,0.21,0.68], [0.76,1.42,1.75], (i,u,w,p) => {
  const dx = (i-3)/3, h = Math.sin(13*u+i);
  p.set(u*(0.89*dx+0.09*h+0.035*w), 0.52+0.3*h+0.11*w, u*(1-0.19*dx*dx));
});

class WailingGaleVisual extends EntityVisual {
  private echoes!: MeshFx;
  private fan!: MeshFx; private streaks!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.52; this.fade = 1;
    const ha = Math.round(Math.max(0.2, s.length) * 100) / 100;
    this.fan = this.mesh(sculpt(Geo.fan(ha, 0.08, 40, 16), 'wail'), GALE_FAN, 'alpha', 1); this.streaks = this.mesh(sculpt(Geo.fan(ha, 0.08, 40, 16), 'wail'), GALE_STREAKS, 'add', 2);
    this.fan.seed = this.rng.next() * 10; this.streaks.seed = this.rng.next() * 10;
    this.echoes = this.threadMesh(ECHOES, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), back = s.phase >= 3, dx = back ? -s.dx : s.dx, dz = back ? -s.dz : s.dz, base = Math.atan2(dz, dx), ry = Math.PI / 2 - base;
    const fl = s.dataLen > 0 ? clamp01(s.data[0]) : 0, R = Math.max(2, s.radius) * (0.4 + 0.6 * easeOut(this.age / 0.25 + (back ? 1 : 0))), pw = (0.35 + 0.65 * fl) * this.fade;
    place(this.fan, s.x, gy + 0.6, s.z, ry, R, 1, R); place(this.streaks, s.x, gy + 0.62, s.z, ry, R, 1, R);
    this.fan.alpha = pw; this.streaks.alpha = pw;
    placeFlow(this.echoes, s.x, gy+0.26, s.z, R*Math.sin(Math.min(1.57,Math.max(0.2,s.length))), 1.58, ry, pw, R);
    if (dt <= 0 || this.ending) return;
    const ha = Math.max(0.2, s.length), n = Math.round((10 + 50 * fl) * dt + this.rng.next());
    em.reset(); em.groundY = gy; em.life = 1.4; em.size = 1.15;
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
const EDGE_H: C3 = [0.3, 0.08, 0.62], EDGE_C: C3 = [0.78, 0.5, 1.3];
const FLOOR_H: C3 = [0.22, 0.12, 0.45], FLOOR_C: C3 = [0.5, 0.42, 0.85];
const FRONT_H: C3 = [0.35, 0.15, 0.75], FRONT_C: C3 = [1.4, 1.35, 1.6];
const BOOM_RING: SurfacePreset = { ramp: RAMP.wind, rampLo: 0.75, rampHi: 1.0, rampGain: 1.4, intensity: 1.5, noiseA: [8, 1, 3, 0], chanA: 'streaks', mix: 0, erode: [0.1, 0.3, 0.02, 0], side: 'double' };
const BOOM_DARK: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.3, rampHi: 0.6, intensity: 1, alpha: 0.85, dark: 0.6, noiseA: [8, 1, 3, 0], chanA: 'streaks', mix: 0, erode: [0.05, 0.3, 0.02, 0], side: 'double' };
const AIR_IN: PSpec = { life: [0.3, 0.42], size: [0.8, 1.2], sprite: SPR.wind_streak_2, orient: Orient.Stretch, stretch: 0.1, ramp: RAMP.wind, ramp0: [0.75, 0.9], ramp1: 0.6, intensity: [1.4, 1.8], fadeIn: 0.12, fadeOut: 0.4, priority: 2 };
const AIR_IN_A: PSpec = { ...AIR_IN, blend: 'alpha', ramp: RAMP.wind, ramp0: [0.32, 0.48], ramp1: 0.4, intensity: [1, 1], alpha: [0.85, 1], size: [0.9, 1.3], priority: 3 };
const KICK: PSpec = { ...SAND_DUST, ramp: RAMP.neutral, ramp0: [0.55, 0.7], speed: [2, 4] };
function ringPose(m: MeshFx, x: number, y: number, z: number, k: number): void { m.mesh.quaternion.setFromEuler(EUL); m.mesh.rotateX(Math.PI / 2); m.mesh.position.set(x, y, z); m.mesh.scale.set(k, k, k); }
function groundLine(r: Ribbon, sys: VfxSystem, ax: number, az: number, bx: number, bz: number, n: number, h: number): void {
  for (let i = 0; i < n; i++) { const t = i / (n - 1), x = ax + (bx - ax) * t, z = az + (bz - az) * t; r.setPoint(i, x, sys.ground(x, z) + h, z); r.pw[i] = 1; }
  r.n = n;
}
const CW = 1.3;     // half-width of the drawn tunnel (enemies are pulled onto the axis)
const HELIX = strands(4, 40, -1.1, [0.21,0.27,0.58], [0.8,1.65,1.92], (i,u,w,p) => {
  const a = i*TAU/4 + u*8.5, r = 0.94-0.55*Math.sin(u*Math.PI)+w*0.065;
  p.set(r*Math.cos(a), 0.88+0.76*r*Math.sin(a)+0.09*w, u);
});

class VacuumCorridorVisual extends EntityVisual {
  private helix!: MeshFx;
  private floor!: Ribbon; private edgeL!: Ribbon; private edgeR!: Ribbon; private front!: Ribbon; private frontA!: Ribbon; private trail!: Ribbon;
  private ring!: MeshFx; private dark!: MeshFx; private lensFx!: DistortFx; private fade = 1;
  private edge(r: Ribbon): void { r.facing = Facing.Ground; r.tex = RibbonTex.Wind; r.noise = 0.5; r.scroll = -2; r.uvScale = 0.3; r.seed = this.rng.next(); r.halo = EDGE_H; r.core = EDGE_C; r.coreWidth = 0.35; r.taper0 = 0.3; r.taper1 = 0.6; }
  protected onInit(s: FxState): void {
    this.endDuration = 0.25; this.fade = 1;
    const f = this.floor = this.ribbon(1, 'alpha'); f.facing = Facing.Ground; f.tex = RibbonTex.Wind; f.noise = 0.9; f.scroll = -4; f.uvScale = 0.2; f.seed = this.rng.next(); f.halo = FLOOR_H; f.core = FLOOR_C; f.coreWidth = 0.6; f.taper0 = 0.3; f.taper1 = 0.7;
    this.edgeL = this.ribbon(1, 'alpha'); this.edgeR = this.ribbon(1, 'alpha'); this.edge(this.edgeL); this.edge(this.edgeR);
    const fa = this.frontA = this.ribbon(1, 'alpha'); fa.facing = Facing.Ground; fa.tex = RibbonTex.Plain; fa.halo = FRONT_H; fa.core = EDGE_C; fa.coreWidth = 0.5; fa.taper0 = 0.5; fa.taper1 = 0.5;
    const fr = this.front = this.ribbon(1, 'add'); fr.facing = Facing.Ground; fr.tex = RibbonTex.Plain; fr.halo = FRONT_H; fr.core = FRONT_C; fr.coreWidth = 0.4; fr.taper0 = 0.6; fr.taper1 = 0.6;
    const tr = this.trail = this.ribbon(1, 'add'); tr.facing = Facing.Ground; tr.tex = RibbonTex.Wind; tr.noise = 0.7; tr.scroll = 6; tr.uvScale = 0.25; tr.seed = this.rng.next(); tr.halo = LOWP_H; tr.core = FRONT_C; tr.coreWidth = 0.3; tr.taper0 = 1; tr.taper1 = 0.1;
    this.ring = this.mesh(Geo.torus(0.14, 40, 8), BOOM_RING, 'add', 1); this.dark = this.mesh(Geo.torus(0.2, 40, 8), BOOM_DARK, 'alpha', 1);
    this.helix = this.threadMesh(HELIX, 2);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, L = Math.max(4, s.length), ux = s.dx, uz = s.dz, px = -uz, pz = ux, pull = s.phase === 0, pw = this.fade;
    const grow = easeOut(this.age / 0.35), Lg = L * grow, ex = s.x + ux * Lg, ez = s.z + uz * Lg;
    const f = this.floor; groundLine(f, sys, s.x, s.z, ex, ez, 10, 0.04); f.width = CW * 2; f.alpha = (pull ? 0.45 : 0.3) * pw; f.commit();
    const squeeze = pull ? 1 - 0.25 * easeOut(this.age / 1.2) : 1;
    const ew = CW * squeeze;
    placeFlow(this.helix, s.x, sys.ground(s.x,s.z)+0.11, s.z, ew, 1.15, Math.atan2(ux,uz), pw*grow, Lg);
    this.helix.u.uFilament.value.w = pull ? -1.1 : 2.3;
    groundLine(this.edgeL, sys, s.x + px * ew, s.z + pz * ew, ex + px * ew, ez + pz * ew, 10, 0.06);
    groundLine(this.edgeR, sys, s.x - px * ew, s.z - pz * ew, ex - px * ew, ez - pz * ew, 10, 0.06);
    this.edgeL.width = this.edgeR.width = pull ? 0.19 : 0.48; this.edgeL.alpha = this.edgeR.alpha = (pull ? 0.58 : 0.93) * pw; this.edgeL.commit(); this.edgeR.commit();
    // boom: shock front across the corridor + a bright trail behind it + an upright ring
    const d = s.dataLen > 0 ? s.data[0] : 0, fx = s.x + ux * d, fz = s.z + uz * d, gy = sys.ground(fx, fz), on = pull ? 0 : pw * (d < L + 0.5 ? 1 : 0.3);
    const fw = CW + 0.8;
    groundLine(this.front, sys, fx + px * fw, fz + pz * fw, fx - px * fw, fz - pz * fw, 4, 0.08); this.front.width = 0.7; this.front.alpha = on; this.front.commit();
    groundLine(this.frontA, sys, fx + px * fw, fz + pz * fw, fx - px * fw, fz - pz * fw, 4, 0.07); this.frontA.width = 1.2; this.frontA.alpha = on * 0.9; this.frontA.commit();
    const tb = Math.max(0, d - 5);
    groundLine(this.trail, sys, s.x + ux * tb, s.z + uz * tb, fx, fz, 6, 0.09); this.trail.width = CW * 1.6; this.trail.alpha = on * 0.8; this.trail.commit();
    EUL.set(0, Math.atan2(ux, uz), 0, 'YXZ');
    ringPose(this.ring, fx, gy + 1.1, fz, 2.1); ringPose(this.dark, fx, gy + 1.1, fz, 2.1);
    this.ring.alpha = on; this.dark.alpha = on * 0.9;
    this.lensFx.at(fx, gy + 1.1, fz); this.lensFx.u.uSize.value.set(2.6, 2.6); this.lensFx.u.uStrength.value = 0.06 * on;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.size = pull ? 1.62 : 1;
    if (pull) {
      // air streaming in from both sides, perpendicular to the axis
      const n = Math.round(170 * dt + this.rng.next());
      for (let i = 0; i < n; i++) {
        const t = this.rng.next() * Lg, side = this.rng.next() < 0.5 ? -1 : 1, off = this.rng.range(2.4, 4.6), qx = px * side, qz = pz * side;
        const x = s.x + ux * t + qx * off, z = s.z + uz * t + qz * off, g = sys.ground(x, z), sp = this.rng.range(7, 9);
        em.groundY = g; em.at(x, g + this.rng.range(0.15, 0.9), z);
        sys.particles.spawn(i & 1 ? AIR_IN_A : AIR_IN, em, x, em.y, z, -qx * sp, 0, -qz * sp);
      }
    } else if (d < L) {
      em.groundY = gy; em.at(fx, gy + 0.2, fz); sys.particles.ring(KICK, Math.round(40 * dt + 1), em, 1.2, 1, 0.3, 0, 0.3);
      const n = Math.round(60 * dt + 1);
      for (let i = 0; i < n; i++) { const side = this.rng.next() < 0.5 ? -1 : 1, sp = this.rng.range(6, 9); em.at(fx, gy + this.rng.range(0.2, 1.2), fz); sys.particles.spawn(AIR_IN, em, fx, em.y, fz, px * side * sp + ux * 6, 0, pz * side * sp + uz * 6); }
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
  ramp: RAMP.neutral, rampLo: 0.45, rampHi: 0.72, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [0.88, 0.86, 0.84],
  noiseA: [3, 3, 0, 0], chanA: 'cracks', noiseB: [6, 6, 0, 0], chanB: 'worley', mix: 0.4, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, -0.25, 0, 0], side: 'front',
};
const GOLD_DOME: SurfacePreset = { ramp: RAMP.light, rampLo: 0.7, rampHi: 0.95, rampGain: 1.2, intensity: 1.0, noiseA: [6, 3, 0.2, 0.1], chanA: 'caustics', mix: 0, erode: [0.02, 0.5, 0.02, 0], fresnel: [2.0, 0.8, 0, 1], side: 'front' };
const GOLD_DOME_A: SurfacePreset = { ramp: RAMP.light, rampLo: 0.45, rampHi: 0.7, rampGain: 1.1, intensity: 1.0, alpha: 0.7, dark: 0.3, tint: [1.15, 0.9, 0.45], noiseA: [3, 2, 0.15, 0.08], chanA: 'perlin', mix: 0, fresnel: [1.4, 0.3, 0, 0.8], side: 'front' };
const BEAM_H: C3 = [0.8, 0.55, 0.12], BEAM_C: C3 = [1.4, 1.25, 0.8];
const DIRT: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.1, 0.2], speed: [2, 5], gravity: 12, sprite: SPRG.rock, spin: [4, 10], ramp: RAMP.earth, ramp0: 0.3, ramp1: 0.2, rampTex: 0.6, intensity: 0.9, fadeOut: 0.6, ground: true, priority: 2 };
// carved rune glyphs: thin bars on all four faces of the unit box (cached), drawn additive gold over the stone
// glyph segments [u0, v0, u1, v1] in a glyph cell u ∈ [-0.5, 0.5], v ∈ [-0.5, 0.5]
const GLYPHS = [
  [[-0.06, -0.5, 0.06, 0.5], [-0.4, 0.3, 0.4, 0.42], [-0.4, -0.42, 0, -0.3]],
  [[-0.4, -0.5, -0.28, 0.5], [-0.28, -0.06, 0.4, 0.06], [0.28, 0.06, 0.4, 0.5]],
  [[-0.4, 0.38, 0.4, 0.5], [-0.06, -0.5, 0.06, 0.38], [-0.4, -0.5, 0.4, -0.38]],
];
let RUNE_G: THREE.BufferGeometry | null = null;
function runeGeo(): THREE.BufferGeometry {
  if (RUNE_G) return RUNE_G;
  const P: number[] = [], N: number[] = [], U: number[] = [];
  for (let f = 0; f < 4; f++) {
    // face frame: normal n, tangent t (u), up = +y; faces ±Z (width 1) and ±X (width 1 in box units)
    const nx = f === 2 ? 1 : f === 3 ? -1 : 0, nz = f === 0 ? 1 : f === 1 ? -1 : 0, tx = nz !== 0 ? nz : 0, tz = nx !== 0 ? -nx : 0;
    for (let g = 0; g < 4; g++) {
      const segs = GLYPHS[(g + f) % 3], cy = -0.3 + g * 0.2, cw = 0.5, ch = 0.13;
      for (const sg of segs) {
        const u0 = sg[0] * cw, u1 = sg[2] * cw, v0 = cy + sg[1] * ch, v1 = cy + sg[3] * ch, o = 0.507;
        const q = [[u0, v0], [u1, v0], [u1, v1], [u0, v0], [u1, v1], [u0, v1]];
        for (const [u, v] of q) { P.push(nx * o + tx * u, v, nz * o + tz * u); N.push(nx, 0, nz); U.push(u + 0.5, v + 0.5); }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.computeBoundingSphere();
  return (RUNE_G = g);
}
const RUNE_GLOW: SurfacePreset = { ramp: RAMP.light, rampLo: 0.62, rampHi: 0.85, rampGain: 1.4, intensity: 1.7, tint: [1.2, 0.85, 0.4], mix: 0, side: 'double' };
const RUNE_CUT: SurfacePreset = { ramp: RAMP.light, rampLo: 0.45, rampHi: 0.6, rampGain: 1.1, intensity: 1, alpha: 1, dark: 0.5, tint: [1.2, 0.75, 0.25], mix: 0, side: 'double' };
function slabPose(m: MeshFx, x: number, y: number, z: number, sx: number, sy: number, sz: number): void { m.mesh.quaternion.setFromEuler(EUL); m.mesh.position.set(x, y, z); m.mesh.scale.set(sx, sy, sz); }
// 8개의 첨두 아치가 석비와 함께 솟고 무너진다.
const VAULT = strands(8, 32, 0.42, [0.74,0.39,0.09], [1.98,1.56,0.61], (i,u,w,p) => {
  const d = 1-Math.abs(u*2-1), h = Math.sin(d*1.14);
  const a = (i+0.5-0.5*Math.sign(0.5-u)*(1-d*d))*TAU/8;
  polar(p, a+w*0.016, Math.sqrt(1-h*h)+w*0.009, h+0.015*w);
});

class MonolithVisual extends EntityVisual {
  private vault!: MeshFx;
  private stone!: MeshFx; private runes!: MeshFx; private runesA!: MeshFx; private dome!: MeshFx; private domeA!: MeshFx; private ring!: Decal; private sigil!: Decal; private fade = 1; private topple = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1; this.topple = 0;
    this.stone = this.mesh(boxGeo(), STONE, 'alpha', 1); this.runesA = this.mesh(runeGeo(), RUNE_CUT, 'alpha', 1); this.runes = this.mesh(runeGeo(), RUNE_GLOW, 'add', 2);
    this.domeA = this.mesh(Geo.dome(32, 10), GOLD_DOME_A, 'alpha', 2); this.dome = this.mesh(Geo.dome(32, 10), GOLD_DOME, 'add', 3);
    this.stone.seed = this.runes.seed = this.runesA.seed = this.rng.next() * 10;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [1.3, 1.0, 0.4]; this.ring.fadeIn = 0.3;
    this.sigil = this.decal(DecalType.Sigil); this.sigil.cell = 0; this.sigil.color = [1.2, 0.95, 0.4]; this.sigil.fadeIn = 0.4; this.sigil.p0 = 1;
    this.vault = this.threadMesh(VAULT, 1);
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
    slabPose(this.stone, s.x + fx * hx, py, s.z + fz * hx, 1.1, H * rise + 0.001, 0.75); slabPose(this.runesA, s.x + fx * hx, py, s.z + fz * hx, 1.1, H * rise + 0.001, 0.75); slabPose(this.runes, s.x + fx * hx, py, s.z + fz * hx, 1.1, H * rise + 0.001, 0.75);
    const live = this.fade * (1 - this.topple * 0.6);
    this.stone.alpha = this.fade; this.runesA.alpha = this.fade; this.runes.alpha = (s.data[0] ? 1.22 + 0.16 * Math.sin(this.age * 5) : 0.24) * live;
    place(this.domeA, s.x, gy, s.z, 0, R, R * 0.6 * rise + 0.01, R); this.domeA.alpha = 0.5 * live;
    place(this.dome, s.x, gy, s.z, 0, R * 1.01, R * 0.6 * rise + 0.01, R * 1.01); this.dome.alpha = 0.55 * live;
    placeFlow(this.vault, s.x, gy, s.z, R, R*0.61*rise+0.01, this.age*0.09, live*rise);
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(R); g.alpha = 0.6 * live; g.commit();
    const sg = this.sigil; sg.x = s.x; sg.z = s.z; sg.size(R * 0.55); sg.rot = this.age * 0.2; sg.alpha = (s.data[0] ? 0.66 : 0.27) * live; sg.commit();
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
const GRAVE_STONE: SurfacePreset = { ...STONE, rampLo: 0.35, rampHi: 0.62, tint: [0.78, 0.68, 0.98], noiseA: [1.5, 2, 0, 0], fresnel: [1.8, 0.6, 0, 0] };
const GRAVE_GLOW: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.75, rampHi: 0.98, rampGain: 1.5, intensity: 1.8, noiseA: [2.5, 2.5, 0, 0.3], chanA: 'cracks', mix: 0, erode: [0.22, 0.1, 0.02, 0], side: 'front' };
const SOUL: PSpec = { life: [0.6, 0.9], size: [0.5, 0.7], sizeEnd: 0.9, speed: [1.5, 2.5], gravity: -1, sprite: SPR.smoke_wisp, ramp: RAMP.dark, ramp0: [0.8, 0.92], ramp1: 0.6, intensity: [1.4, 1.8], fadeIn: 0.1, fadeOut: 0.5, priority: 2 };
const GRAVE_PUFF: PSpec = { ...SAND_DUST, ramp: RAMP.earth, ramp0: [0.2, 0.32], ramp1: 0.15, alpha: [0.55, 0.7] };
const VFLASH: PSpec = { life: [0.16, 0.2], size: [1.8, 2.2], sizeEnd: 0.8, sprite: SPR.glow_soft, ramp: RAMP.dark, ramp0: 0.92, ramp1: 0.85, intensity: [1.5, 1.7], fadeIn: 0.02, priority: 1 };
// A stone hand: forearm (ellipsoid, half under the ground), palm (box), four fingers and a thumb (ellipsoids pivoting at
// their knuckles). Local frame: +Y up, +Z toward the gripped enemy (fingers curl over it), unit = hand height R.
// fingers: [knuckle x, knuckle y, length, splay (rad, about Z)]
const FG = [-0.24, 0.62, 0.44, 0.1, -0.08, 0.66, 0.5, 0.03, 0.08, 0.66, 0.48, -0.03, 0.23, 0.62, 0.4, -0.1];
const GRAVE_DUST: PSpec = { ...SAND_DUST, ramp: RAMP.earth, ramp0: [0.3, 0.42], ramp1: 0.2, alpha: [0.6, 0.75], speed: [0.8, 1.6] };
const V3 = new THREE.Vector3(), Q4 = new THREE.Quaternion();
class GraveHandVisual extends EntityVisual {
  private arm!: MeshFx; private palm!: MeshFx; private glow!: MeshFx; private fingers: MeshFx[] = []; private thumb!: MeshFx;
  private stain!: Decal; private crack!: Decal; private gy = 0; private yaw = 0; private fade = 1; private sinkT = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1; this.sinkT = 0; this.fingers.length = 0; this.gy = this.sys.ground(s.x, s.z);
    // face the hand toward the player so the fingers are seen closing
    const f = this.sys.focus; this.yaw = Math.atan2(f.x - s.x, f.z - s.z) + Math.PI + this.rng.sym(0.5);
    const sd = this.rng.next() * 10, sph = sculpt(Geo.sphere(18, 12), 'basalt'), digit = sculpt(Geo.sphere(16, 16), 'finger');
    this.arm = this.mesh(sph, GRAVE_STONE, 'alpha', 1); this.palm = this.mesh(boxGeo(), GRAVE_STONE, 'alpha', 1);
    for (let i = 0; i < 4; i++) { const m = this.mesh(digit, GRAVE_STONE, 'alpha', 1); m.seed = sd + i; this.fingers.push(m); }
    this.thumb = this.mesh(digit, GRAVE_STONE, 'alpha', 1);
    this.glow = this.mesh(boxGeo(), GRAVE_GLOW, 'add', 2);
    this.arm.seed = this.palm.seed = this.thumb.seed = this.glow.seed = sd;
    this.stain = this.decal(DecalType.Shadow); this.stain.color = [0.06, 0.03, 0.07]; this.stain.fadeIn = 0.1;
    this.crack = this.decal(DecalType.Cracks); this.crack.cell = RAMP.dark; this.crack.color = [0.75, 0.35, 1.4]; this.crack.seed = this.rng.next(); this.crack.fadeIn = 0.08;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  /** place mesh m: local centre (lx, ly, lz) rotated by the hand yaw, extra local rotation from EUL, scale */
  private put(m: MeshFx, s: FxState, lx: number, ly: number, lz: number, sx: number, sy: number, sz: number, yOff: number): void {
    const c = Math.cos(this.yaw), sn = Math.sin(this.yaw);
    m.mesh.quaternion.setFromEuler(EUL); m.mesh.position.set(s.x + lx * c + lz * sn, this.gy + ly + yOff, s.z - lx * sn + lz * c); m.mesh.scale.set(sx, sy, sz);
    m.alpha = this.fade;
  }
  private pose(s: FxState, dt: number): void {
    const R = (1.55 + 0.62 * s.seed) * Math.max(0.6, s.radius) / 1.2, ph = s.phase;
    if (ph >= 2) this.sinkT = Math.min(1, this.sinkT + dt / 0.3);
    const up = ph === 0 ? easeOut(this.age / 0.4) : 1;
    // fingers open while rising, snap shut on the hold, stay clenched while dragging
    const grip = ph === 0 ? -0.25 * up : Math.min(1, 0.3 + (this.age - 0.4) / 0.18);
    const yOff = 0.24 * s.seed * up + (up - 1) * 1.2 * R - easeOut(this.sinkT) * 0.9 * R - (1 - this.fade) * 0.5 * R;
    const back = -0.32 * R;            // palm sits behind the enemy, fingers reach over it
    EUL.set(0.12, this.yaw, 0, 'YXZ');
    this.put(this.arm, s, 0, 0.05 * R, back - 0.05 * R, 0.2 * R, 0.45 * R, 0.17 * R, yOff);
    EUL.set(0.15, this.yaw, 0, 'YXZ');
    this.put(this.palm, s, 0, 0.42 * R, back, 0.56 * R, 0.4 * R, 0.17 * R, yOff);
    this.put(this.glow, s, 0, 0.42 * R, back + 0.01 * R, 0.58 * R, 0.42 * R, 0.19 * R, yOff); this.glow.alpha = 0.9 * this.fade;
    for (let i = 0; i < 4; i++) {
      const o = i * 4, kx = FG[o] * R, ky = FG[o + 1] * R, len = FG[o + 2] * R;
      const bend = grip < 0 ? grip : smooth(0.09*(3-i), 1, grip);
      const curl = 0.11+(1.12+0.065*i)*bend, splay = FG[o + 3]*(1-0.68*Math.max(0,bend));
      EUL.set(curl, this.yaw, splay, 'YXZ'); Q4.setFromEuler(EUL);
      // centre = knuckle + rotated (0, len/2, 0) — computed in the hand frame by rotating with the local part only
      V3.set(0, len * 0.5, 0).applyEuler(EUL.set(curl, 0, splay, 'YXZ'));
      EUL.set(curl, this.yaw, splay, 'YXZ');
      this.put(this.fingers[i], s, kx + V3.x, ky + V3.y, back + 0.04 * R + V3.z, 0.085 * R, len * 0.55, 0.09 * R, yOff);
    }
    { const len = 0.34 * R, curl = 0.3 + 0.9 * grip, splay = -0.9 + 0.5 * Math.max(0, grip);
      V3.set(0, len * 0.5, 0).applyEuler(EUL.set(curl, 0, splay, 'YXZ'));
      EUL.set(curl, this.yaw, splay, 'YXZ');
      this.put(this.thumb, s, 0.3 * R + V3.x, 0.3 * R + V3.y, back + 0.05 * R + V3.z, 0.09 * R, len * 0.55, 0.095 * R, yOff); }
    const st = this.stain; st.x = s.x; st.z = s.z; st.size(0.75 * R); st.alpha = 0.75 * this.fade; st.commit();
    const cr = this.crack; cr.x = s.x; cr.z = s.z; cr.size(1.0 * R); cr.p0 = 1; cr.alpha = 0.95 * this.fade; cr.commit();
    if (dt <= 0 || this.ending) return;
    if (ph >= 2 || (ph === 0 && this.age < 0.4)) {
      em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 0.15, s.z); this.sys.particles.ring(GRAVE_DUST, (ph >= 2 ? 50 : 30) * dt, em, 0.45 * R, ph >= 2 ? -0.6 : 0.8, 0.4, 0, 0.3);
      if (ph >= 2) this.sys.particles.sphere(DIRT, 25 * dt, em, 0.3 * R, 0.6);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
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

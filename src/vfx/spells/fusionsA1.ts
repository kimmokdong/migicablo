// Tier S fusions batch M5a, part 1: whiteout 백색 폭풍 (ice + wind), plagueFlood 역병의 홍수 (water + poison),
// magmaEruption 용암 분출 (fire + earth), crystalGlacier 수정 빙하 (ice + earth). docs/FX_CONTRACT.md §9.2.4.
// All sustained: dim layers for the whole life, brief peaks only on eruptions / squall / shatter. Point lights low.
//
// whiteoutFront  a moving blizzard band (2·radius wide, `length` deep): white-blue snow streaks blowing along the travel
//                direction, thin drifting snow haze (alpha, low — enemies stay faintly visible), ice glints, a frost
//                band on the ground with a bright wind-white leading edge line. data[2] = 1: the F3 back front (half size).
// snowdrift      a thin patchy grey-blue frost dusting (low opacity, fades in ~2.5 s), the width of the band, 2 m deep.
// whiteoutSquall (burst, F3 end) a ring of snow thrown out + a cold shock ring; whiteoutPin: ice crystals around a pinned enemy.
// plagueFlood    the bubbling source: a deeper toxic patch, a green ring, bubbles and spurts.
// floodCell      one cell of toxic water: a soft green-teal Wet patch (the patches overlap into one body — no rings),
//                slow flow streaks along the current, a few bubbles. Decals + pooled particles only (≤ 20 cells).
// floodRise      (burst) a green swell ring + splash.
// magmaVent      phase 0: cracks glowing open + ring (telegraph); phase 1: a lava fountain (blobs, rocks, smoke column).
// lavaBomb       a glowing magma blob on its arc with a smoke / flame trail.
// lavaPool       a pool that COOLS over its life: bright orange glow → dark crust with glowing cracks.
// basaltMound    a dark faceted basalt mound (real geometry, 3 wedges) with seams cooling from orange; sinks at the end.
// lavaRiver      a flowing magma ribbon on the ground (capsule) over a scorch strip.
// bursts magmaEruption / lavaImpact / pyroclasm / moundSmash.
// glacierWall    (anchor) nothing but a faint frost line along the wall (the segments carry the look).
// glacierSegment a tall faceted ice slab (alpha ice, 2 m wide, `length` tall) on a stone base; rises in 0.25 s with ice
//                chips; data[0] spike flash brightens its rim. Real geometry (it blocks).
// glacierEncase (burst) frost + ice glints at an encased enemy; chain glacierSpike: an ice spike thrust out of the segment.
// glacierShatter (burst, shared with glacierLances): for crystalGlacier each segment flings its ice outward on its end.
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import * as THREE from 'three';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';
import type { GlacierShatter } from './glacier';

const em = new Emitter();
const EUL = new THREE.Euler();

// =================================================================================================== whiteout
const SNOW_STREAK: PSpec = {
  blend: 'alpha', life: [0.3, 0.5], size: [0.3, 0.5], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.09,
  ramp: RAMP.ice, ramp0: [0.9, 0.98], ramp1: 0.85, intensity: [1.2, 1.4], alpha: [0.6, 0.85], additive: 0.45, fadeIn: 0.15, fadeOut: 0.5, priority: 1,
};
const SNOW_HAZE: PSpec = {
  blend: 'alpha', life: [0.7, 1.0], size: [2.0, 3.0], sizeEnd: 1.4, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.ice, ramp0: [0.76, 0.9], ramp1: 0.8, rampTex: 0.35, intensity: 1.0, alpha: [0.18, 0.26], fadeIn: 0.25, fadeOut: 0.5, priority: 1,
};
// rolling ground-hugging snow at the leading edge (the readable front line)
const SNOW_ROLL: PSpec = {
  blend: 'alpha', life: [0.5, 0.8], size: [1.0, 1.5], sizeEnd: 1.6, sprite: SPRG.smoke, spin: [1, 2],
  ramp: RAMP.ice, ramp0: [0.92, 0.98], ramp1: 0.88, rampTex: 0.3, intensity: 1.1, alpha: [0.3, 0.42], fadeIn: 0.1, fadeOut: 0.5, priority: 1,
};
// darker blue shading inside the wall (reads on pale stone where white haze vanishes)
const SNOW_SHADE: PSpec = {
  blend: 'alpha', life: [0.7, 1.0], size: [2.2, 3.2], sizeEnd: 1.3, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.ice, ramp0: [0.42, 0.56], ramp1: 0.5, rampTex: 0.4, intensity: 0.85, alpha: [0.2, 0.28], fadeIn: 0.25, fadeOut: 0.5, priority: 1,
};
const SNOW_FLAKE: PSpec = { life: [0.5, 0.9], size: [0.08, 0.14], sprite: SPRG.snow, spin: [2, 5], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.85, intensity: [1.3, 1.7], turb: 0.4, fadeIn: 0.1, fadeOut: 0.5, priority: 2 };
const GLINT: PSpec = { life: [0.15, 0.25], size: [0.15, 0.25], sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.ice, ramp0: 0.97, ramp1: 0.85, intensity: [1.6, 2.2], fadeOut: 0.5, priority: 3 };
const SQUALL: PSpec = { ...SNOW_HAZE, life: [0.6, 1.0], size: [1.2, 1.8], sizeEnd: 2.5, speed: [6, 10], drag: 2.5, alpha: [0.25, 0.35], priority: 1 };
const SQUALL_SHARD: PSpec = {
  life: [0.4, 0.7], size: [0.18, 0.32], speed: [7, 12], drag: 2, gravity: 6, sprite: SPRG.ice, spin: [5, 12], ramp: RAMP.ice, ramp0: [0.82, 0.95], ramp1: 0.7,
  intensity: [1.8, 2.5], fadeOut: 0.5, ground: true, priority: 1,
};

const ICE_FIN: SurfacePreset = { ramp: RAMP.stormfrost, rampLo: 0.28, rampHi: 0.94,
  fresnel: [1.4, 1.2, 0, 0.1], noiseA: [2, 3, 0, 0.2], chanA: 'cracks', intensity: 1.32 };
// 빙편 사이로 횡단하는 바람의 결. 전선을 따라 기류마다 다른 높이로 감긴다.
const DRIFT = strands(9,44,1.15,[0.15,0.56,0.94],[0.85,1.4,1.61],(i,u,w,p)=>{
  const a = i*2.4 + u*10;
  p.set((u-0.5)*1.96,0.51+0.4*Math.sin(a)+0.055*w,0.3*Math.cos(a)+0.035*w);
});

class WhiteoutFrontVisual extends EntityVisual {
  private drift!: MeshFx;
  private fins: MeshFx[] = [];
  private frost!: Decal; private glow!: Decal; private edge!: Ribbon; private curtain!: Ribbon; private roll!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    this.fins.length = 0;
    for (let i = 0; i < 13; i++) this.fins.push(this.mesh(sculpt(Geo.shard(0.19, 6, 0.34), 'fluke'), ICE_FIN, 'alpha', 2));
    this.frost = this.decal(DecalType.Frost); this.frost.color = [0.3, 0.45, 0.62]; this.frost.color2 = [0.35, 0.6, 1.0]; this.frost.seed = this.rng.next(); this.frost.p0 = 0.9; this.frost.fadeIn = 0.3;
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.12, 0.18, 0.25]; this.glow.fadeIn = 0.3;
    const e = this.edge = this.ribbon(1);
    e.facing = Facing.Ground; e.tex = RibbonTex.Wind; e.noise = 0.9; e.scroll = 5; e.uvScale = 1.2; e.seed = this.rng.next();
    e.halo = [0.35, 0.5, 0.65]; e.core = [0.7, 0.85, 1.0]; e.coreWidth = 0.2; e.width = 0.35;
    // the snow wall itself: a tall camera-facing alpha curtain (wind texture, blue-shaded edges) through the band,
    // ~3.4 m tall, plus a lower brighter rolling curtain on the leading edge
    const c = this.curtain = this.ribbon(1, 'alpha');
    c.tex = RibbonTex.Wind; c.noise = 1; c.scroll = 2.5; c.uvScale = 0.35; c.seed = this.rng.next();
    c.halo = [0.3, 0.4, 0.55]; c.core = [0.6, 0.7, 0.84]; c.coreWidth = 0.35; c.width = 1.7; c.uvScale = 0.7;
    const r = this.roll = this.ribbon(1, 'alpha');
    r.tex = RibbonTex.Wind; r.noise = 1; r.scroll = 4; r.uvScale = 0.6; r.seed = this.rng.next();
    r.halo = [0.4, 0.5, 0.66]; r.core = [0.74, 0.82, 0.93]; r.coreWidth = 0.3; r.width = 0.8; r.uvScale = 0.9;
    this.drift = this.threadMesh(DRIFT, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, D = Math.max(1, s.length), dx = s.dx, dz = s.dz, px = dz, pz = -dx;
    const pw = clamp01(s.power) * this.fade, gy = sys.ground(s.x, s.z), rot = Math.atan2(-dx, dz);
    // 띠의 앞면에서 안쪽으로 말려 들어가는 칼날. 중심선과 양쪽 밀기 범위는 유지한다.
    for (let i = 0; i < this.fins.length; i++) {
      const u = (i - 6) / 6.5, a = this.age * 5 + i * 1.84;
      const off = 0.34 * D * Math.cos(a), x = s.x + px * u * R + dx * off, z = s.z + pz * u * R + dz * off;
      const fin = this.fins[i], m = fin.mesh;
      m.position.set(x, sys.ground(x, z) + 1.57 + 0.85 * Math.sin(a), z);
      m.rotation.set(-0.78 + 0.45 * Math.cos(a), -rot, a, 'YXZ');
      m.scale.set(1.56, 1.08, 2.1 + 0.61 * Math.cos(a)); fin.alpha = 0.88 * pw;
    }
    const f = this.frost; f.x = s.x; f.z = s.z; f.hx = R; f.hz = D * 0.9; f.rot = rot; f.alpha = 0.5 * pw; f.commit();
    const g = this.glow; g.x = s.x; g.z = s.z; g.hx = R * 1.05; g.hz = D * 1.2; g.rot = rot; g.alpha = 0.35 * pw; g.commit();
    place(this.drift, s.x,gy+0.17,s.z,R,2.64,-rot,pw*0.73,D);
    if (!this.ending) {
      const e = this.edge, fz = D * 0.5;
      for (let i = 0; i < 12; i++) {
        const u = (i / 11) * 2 - 1, x = s.x + px * u * R + dx * fz, z = s.z + pz * u * R + dz * fz;
        e.setPoint(i, x, sys.ground(x, z) + 0.04, z); e.pw[i] = 1 - 0.7 * u * u;
      }
      e.n = 12; e.alpha = 0.45 * pw; e.commit();
      const c = this.curtain;
      for (let i = 0; i < 12; i++) {
        const u = (i / 11) * 2 - 1, x = s.x + px * u * R + dx * D * 0.1, z = s.z + pz * u * R + dz * D * 0.1;
        c.setPoint(i, x, sys.ground(x, z) + 1.62 + 0.42 * Math.sin(u * 7 + s.age * 4), z);
        c.pw[i] = Math.min(1, (1 - Math.abs(u)) * 6) * (1.18 + 0.23 * Math.cos(11 * u - s.age * 7));
      }
      c.n = 12; c.alpha = 0.61 * pw; c.commit();
      const r = this.roll;
      for (let i = 0; i < 12; i++) {
        const u = (i / 11) * 2 - 1, x = s.x + px * u * R + dx * D * 0.45, z = s.z + pz * u * R + dz * D * 0.45;
        r.setPoint(i, x, sys.ground(x, z) + 0.7 + 0.25 * Math.sin(u * 11 + this.age * 4), z);
        r.pw[i] = Math.min(1, (1 - Math.abs(u)) * 5) * (0.55 + 0.45 * Math.sin(u * 9 - this.age * 3));
      }
      r.n = 12; r.alpha = 0.5 * pw; r.commit();
    }
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    const P = sys.particles, k = R * dt * pw;
    em.reset(); em.groundY = gy;
    // streaks blowing along the travel direction, across the whole band at random depth
    for (let b = 0; b < 3; b++) {
      const oz = (b - 1) * D * 0.35, y = gy + 0.3 + b * 0.6;
      em.vx = dx * 11; em.vy = 0; em.vz = dz * 11;
      em.at(s.x - px * R + dx * oz, y, s.z - pz * R + dz * oz);
      P.line(SNOW_STREAK, 9 * k, em, s.x + px * R + dx * oz, y, s.z + pz * R + dz * oz);
    }
    em.vx = dx * 6; em.vy = 0.2; em.vz = dz * 6;
    for (let b = 0; b < 3; b++) {
      const oz = (b - 1) * D * 0.3;
      const hy = gy + 0.8 + b * 0.9;
      em.at(s.x - px * R + dx * oz, hy, s.z - pz * R + dz * oz); P.line(b === 1 ? SNOW_SHADE : SNOW_HAZE, 3 * k, em, s.x + px * R + dx * oz, hy, s.z + pz * R + dz * oz);
    }
    em.vx = dx * 5.5; em.vy = 0.3; em.vz = dz * 5.5;
    const fz = D * 0.45;
    em.at(s.x - px * R + dx * fz, gy + 0.35, s.z - pz * R + dz * fz); P.line(SNOW_ROLL, 4 * k, em, s.x + px * R + dx * fz, gy + 0.35, s.z + pz * R + dz * fz);
    em.vx = dx * 8; em.vz = dz * 8;
    em.at(s.x - px * R - dx * D * 0.3, gy + 1.2, s.z - pz * R - dz * D * 0.3); P.line(SNOW_FLAKE, 6 * k, em, s.x + px * R + dx * D * 0.3, gy + 1.2, s.z + pz * R + dz * D * 0.3);
    em.vx = em.vz = 0; em.vy = 0;
    em.at(s.x - px * R + dx * D * 0.4, gy + 0.5, s.z - pz * R + dz * D * 0.4); P.line(GLINT, 1.5 * k, em, s.x + px * R + dx * D * 0.4, gy + 0.5, s.z + pz * R + dz * D * 0.4);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

// a drift = a thin cool grey-blue frost dusting (Frost decal, partial reveal → patchy, soft-edged), low opacity so the
// ground pattern shows through; it fades out over ~2.5 s. Consecutive drifts (every 2 m) form the trail.
class SnowdriftVisual extends EntityVisual {
  private frost!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1;
    const f = this.frost = this.decal(DecalType.Frost); f.color = [0.2, 0.26, 0.34]; f.color2 = [0.28, 0.4, 0.62]; f.seed = this.rng.next(); f.fadeIn = 0.2;
    f.rot = Math.atan2(-s.dx, s.dz);
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const pw = clamp01(s.power) * this.fade * (1 - smooth(0.6, 2.6, this.age));
    const f = this.frost; f.x = s.x; f.z = s.z; f.hx = Math.max(0.5, s.radius) * 0.95; f.hz = Math.max(0.6, s.length) * 0.75;
    f.p0 = 0.7 * easeOut(this.age / 0.3); f.alpha = 0.55 * pw; f.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}

function squall(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.8, z);
  P.ring(SQUALL, 16, em, 0.8, 1, 0.1, 0.3); P.ring(SQUALL_SHARD, 22, em, 0.5, 1, 0.3, 0.2); P.sphere(SNOW_FLAKE, 20, em, r * 0.4, 0.3);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [0.45, 0.7, 1.2]; sh.p2 = 0.1; sh.p3 = 0.06; sh.spawn = sys.time; sh.life = 0.45; sh.commit();
  const fr = sys.decals.alloc(DecalType.Frost); fr.x = x; fr.z = z; fr.size(r * 0.8); fr.color = [0.3, 0.45, 0.62]; fr.color2 = [0.35, 0.6, 1.0]; fr.p0 = 0.9; fr.seed = sys.rng.next();
  fr.spawn = sys.time; fr.fadeIn = 0.1; fr.life = 2.5; fr.fadeOut = 1.2; fr.commit();
  sys.lights.pulse(x, gy + 1.5, z, 0.6, 0.8, 1, 18, r * 1.5, 0.02, 0.05, 0.3, 1);
  sys.feedback.shake(0.1);
}
function pin(sys: VfxSystem, x: number, y: number, z: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.6), z); em.size = 0.6;
  sys.particles.sphere(SQUALL_SHARD, 6, em, 0.3, 0.4); sys.particles.sphere(GLINT, 3, em, 0.4, 0.3); em.size = 1;
  const fr = sys.decals.alloc(DecalType.Frost); fr.x = x; fr.z = z; fr.size(1.1); fr.color = [0.3, 0.45, 0.62]; fr.color2 = [0.35, 0.6, 1.0]; fr.p0 = 0.9; fr.seed = sys.rng.next();
  fr.spawn = sys.time; fr.fadeIn = 0.05; fr.life = 1.5; fr.fadeOut = 0.8; fr.commit();
}

// =================================================================================================== plagueFlood
const TOXIC_TINT: [number, number, number] = [0.025, 0.06, 0.035], TOXIC_GLINT: [number, number, number] = [0.14, 0.34, 0.08];
const FLOW: PSpec = {
  blend: 'alpha', life: [1.0, 1.5], size: [0.35, 0.55], sprite: SPR.streak, orient: Orient.Ground, stretch: 0.25,
  ramp: RAMP.venomTide, ramp0: [0.55, 0.65], ramp1: 0.5, intensity: 1, alpha: [0.25, 0.4], additive: 0.2, fadeIn: 0.3, fadeOut: 0.5, priority: 2,
};
const F_BUBBLE: PSpec = { life: [0.5, 0.9], size: [0.08, 0.15], speed: [0.1, 0.3], gravity: -0.4, sprite: SPR.bubble, ramp: RAMP.poison, ramp0: 0.85, ramp1: 0.7, intensity: [1, 1.4], fadeIn: 0.15, fadeOut: 0.5, priority: 3 };
const F_MIST: PSpec = {
  blend: 'alpha', life: [1.2, 1.8], size: [1.0, 1.5], sizeEnd: 1.5, speed: [0.05, 0.2], sprite: SPRG.smoke, spin: [0.1, 0.3],
  ramp: RAMP.poison, ramp0: 0.55, ramp1: 0.45, rampTex: 0.5, intensity: 1, alpha: [0.08, 0.13], fadeIn: 0.3, fadeOut: 0.5, priority: 3,
};
const SPURT: PSpec = {
  life: [0.4, 0.7], size: [0.1, 0.18], speed: [2, 4], gravity: 9, sprite: SPR.water_droplet, orient: Orient.Stretch, stretch: 0.02,
  ramp: RAMP.venomTide, ramp0: [0.7, 0.85], ramp1: 0.6, intensity: [1.2, 1.6], fadeOut: 0.5, ground: true, priority: 2,
};
const SWELL: PSpec = { life: [0.4, 0.5], size: [1, 1], sizeEnd: 3, sprite: SPR.shockwave_thick, orient: Orient.Ground, ramp: RAMP.venomTide, ramp0: 0.75, ramp1: 0.6, intensity: 0.8, fadeIn: 0.02, fadeOut: 0.3, priority: 1 };

const TOXIC_WATER: SurfacePreset = { ramp: RAMP.venomTide, rampLo: 0.21, rampHi: 0.62, intensity: 0.76, dark: 1, tint: [0.67,1,0.79],
  noiseA: [4, 2, 0.11, -0.8], chanA: 'caustics', noiseB: [4, 3, 0, 0.15], chanB: 'perlin',
  mix: 0.3, distort: 0.13, maskV: [0, 0.15, 0.78, 1], erode: [0.25, 0.2, 0.07, 0.08],
  displace: [0.043, 3.2, 0.38], side: 'double' };
const FOUL_JET: SurfacePreset = { ...TOXIC_WATER, chanA: 'streaks', noiseA: [9, 2, 0.1, -1.8],
  twist: 0.45, rampHi: 0.82, maskV: [0, 0.07, 0.58, 1] };
class FloodCellVisual extends EntityVisual {
  private water!: MeshFx;
  private swell = 0; private risen = false;
  private wet!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    this.water = this.mesh(sculpt(Geo.dome(24, 7), 'shroud'), TOXIC_WATER, 'alpha', 2);
    this.water.seed = s.seed * 7; this.swell = 0; this.risen = false;
    const d = this.wet = this.decal(DecalType.Wet); d.seed = this.rng.next() * 10; d.rot = this.rng.next() * TAU; d.color = TOXIC_TINT; d.color2 = TOXIC_GLINT; d.fadeIn = 0.35;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power) * this.fade, R = s.radius;
    const mud = s.phase === 3, grown = easeOut(s.age / 0.31);
    if (s.data[1] && !this.risen) { this.swell = 1; this.risen = true; }
    this.swell = Math.max(0, this.swell - dt * 1.9);
    const d = this.wet; d.x = s.x; d.z = s.z; d.size(R * 1.14 * grown);
    d.p0 = mud ? 0.15 : 1.45; d.alpha = pw * (mud ? 0.53 : 0.86); d.commit();
    const wave = this.water, a = Math.atan2(s.x - s.data[2], s.z - s.data[3]);
    wave.mesh.position.set(s.x, s.y, s.z); wave.mesh.rotation.y = a + s.age * 0.27;
    wave.mesh.scale.set(R * grown, 0.18 + (1 - grown) * 0.8 + this.swell * 1.18, R * grown);
    wave.alpha = mud ? 0 : pw * (0.52 + 0.17 * this.swell);
    if (dt <= 0 || pw < 0.1 || this.ending) return;
    const P = this.sys.particles, gy = this.sys.ground(s.x, s.z);
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.04, s.z);
    if (mud) { em.y += 0.2; P.disc(F_MIST, 1.35 * dt, em, R * 0.78); return; }
    em.vx = Math.sin(a) * 1.5; em.vz = Math.cos(a) * 1.5;
    if (this.swell > 0) { em.vy = 3; P.disc(SPURT, 24 * dt * this.swell, em, R); em.vy = 0; }
    P.disc(FLOW, 1.4 * R * dt, em, R * 0.9);
    em.vx = em.vz = 0;
    P.disc(F_BUBBLE, 1.2 * R * dt, em, R * 0.8);
    em.y = gy + 0.3; P.disc(F_MIST, 0.3 * R * dt, em, R * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class FloodSourceVisual extends EntityVisual {
  private wet!: Decal; private ring!: Decal; private fade = 1;
  private jet!: MeshFx;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.jet = this.mesh(sculpt(Geo.vortex(0.24, 0.95, 2.4, -0.08, 36, 20), 'geyser'), FOUL_JET, 'alpha', 1);
    const d = this.wet = this.decal(DecalType.Wet); d.seed = this.rng.next() * 10; d.color = [0.015, 0.04, 0.02]; d.color2 = [0.2, 0.45, 0.1]; d.fadeIn = 0.3;
    const r = this.ring = this.decal(DecalType.GlowRing); r.p2 = 0.08; r.color = [0.18, 0.4, 0.08]; r.fadeIn = 0.3;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power) * this.fade, R = s.radius, gy = this.sys.ground(s.x, s.z);
    const lift = 1 - smooth(0.25, 1.5, s.age);
    this.jet.mesh.position.set(s.x, gy, s.z);
    this.jet.mesh.scale.set(R, 0.65 + 3.7 * lift, R);
    this.jet.mesh.rotation.y = s.age * 1.4; this.jet.alpha = pw * (0.38 + 0.62 * lift);
    const d = this.wet; d.x = s.x; d.z = s.z; d.size(R * 1.1); d.p0 = 2.2; d.alpha = pw; d.commit();
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(R * 0.55 * (1 + 0.06 * Math.sin(this.age * 5))); r.alpha = 0.5 * pw; r.commit();
    if (dt <= 0 || pw < 0.1 || this.ending) return;
    const P = this.sys.particles;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.05, s.z);
    P.disc(F_BUBBLE, 10 * dt, em, R * 0.5);
    em.vy = 1; P.disc(SPURT, 6 * dt, em, R * 0.3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function floodRise(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.06, z); em.size = r * 0.8;
  P.point(SWELL, 1, em); em.size = 1;
  em.vy = 2; P.disc(SPURT, 24, em, r * 0.8);
}

// =================================================================================================== magmaEruption
const BASALT: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.1, rampHi: 0.38, rampGain: 1.0, intensity: 1.0, dark: 0.85, alpha: 1, tint: [0.85, 0.85, 1.0],
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'worley', mix: 0.45, erode: [-0.3, 0.1, 0.01, 0], fresnel: [2, -0.4, 0, 0], side: 'front',
};
const MAGMA_SEAM: SurfacePreset = {
  ramp: RAMP.magma, rampLo: 0.7, rampHi: 0.98, rampGain: 2.0, intensity: 1.4,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', mix: 0, erode: [0.3, 0.2, 0.02, 0], fresnel: [2.0, 0.3, 0, 0.3], side: 'front',
};
const BLOB: SurfacePreset = {
  ramp: RAMP.magma, rampLo: 0.22, rampHi: 0.72, rampGain: 1.4, intensity: 1.15,
  noiseA: [3, 2, 0.5, -1.5], chanA: 'worley', noiseB: [2, 2, -0.3, -1], chanB: 'perlin', mix: 0.6, distort: 0.4, erode: [-0.2, 0.2, 0.02, 0], fresnel: [1.5, -0.3, 0, 0], side: 'front',
};
const LAVA: PSpec = {
  life: [0.6, 1.0], size: [0.24, 0.42], sizeEnd: 0.6, speed: [5, 9], gravity: 14, drag: 0.3, sprite: SPRG.flame, ramp: RAMP.magma, ramp0: [0.75, 0.92], ramp1: 0.4,
  intensity: [1.5, 2.1], fadeOut: 0.4, ground: true, priority: 1,
};
const ROCKS: PSpec = { blend: 'alpha', life: [0.6, 1.1], size: [0.16, 0.34], speed: [4, 9], gravity: 15, drag: 0.4, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.2, ramp1: 0.12, rampTex: 0.6, intensity: 0.9, fadeOut: 0.8, ground: true, priority: 1 };
const M_SMOKE: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [0.8, 1.2], sizeEnd: 2.6, speed: [1.5, 3], drag: 1.2, gravity: -0.8, sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.dark, ramp0: 0.18, ramp1: 0.08, rampTex: 0.5, intensity: 1, alpha: [0.22, 0.32], fadeIn: 0.1, fadeOut: 0.6, priority: 2,
};
const EMBER: PSpec = { life: [0.6, 1.2], size: [0.05, 0.1], speed: [0.5, 1.5], gravity: -1.2, sprite: SPR.ember, ramp: RAMP.magma, ramp0: [0.8, 0.95], ramp1: 0.5, intensity: [2, 3], turb: 0.4, fadeOut: 0.5, priority: 3 };
const B_FLAME: PSpec = {
  life: [0.2, 0.32], size: [0.3, 0.45], sizeEnd: 0.3, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.magma, ramp0: [0.55, 0.72], ramp1: 0.3,
  intensity: [1.3, 1.7], fadeIn: 0.05, fadeOut: 0.6, priority: 1,
};
// the eruption beat: a tall lava jet + a hot flash
const FOUNT: PSpec = {
  life: [0.7, 1.1], size: [0.35, 0.6], sizeEnd: 0.5, speed: [9, 14], gravity: 16, drag: 0.2, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.magma, ramp0: [0.6, 0.85], ramp1: 0.3,
  intensity: [1.6, 2.2], fadeOut: 0.4, ground: true, priority: 0,
};
const ERUPT_FLASH: PSpec = { life: [0.18, 0.24], size: [3.5, 4], sizeEnd: 2, sprite: SPR.glow_soft, ramp: RAMP.magma, ramp0: 0.8, ramp1: 0.5, intensity: [1.2, 1.4], fadeIn: 0.01, priority: 0 };
const B_TRAIL: PSpec = {
  blend: 'alpha', life: [0.4, 0.7], size: [0.35, 0.55], sizeEnd: 2, sprite: SPRG.smoke, spin: [0.5, 1.5], ramp: RAMP.dark, ramp0: 0.2, ramp1: 0.1, rampTex: 0.5,
  intensity: 1, alpha: [0.25, 0.35], fadeIn: 0.05, fadeOut: 0.6, priority: 2,
};

const SPATTER = strands(12, 24, 1.42, [2.48,0.85,0.07],[1.58,0.063,0.015],(i,u,w,p)=>{
  const h = 0.64+0.29*Math.cos(3.8*i);
  polar(p,2.39996*i+0.085*w,0.12+u*(0.79-0.21*h)+0.026*w,h*4*u*(1-u)+0.039*w);
});

class MagmaVentVisual extends EntityVisual {
  private spatter!: MeshFx;
  private cracks!: Decal; private ring!: Decal; private scorch!: Decal; private glow!: Decal; private lamp!: VLight; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const R = Math.max(1, s.radius);
    this.cracks = this.decal(DecalType.Cracks); this.cracks.size(R * 1.2); this.cracks.cell = RAMP.magma; this.cracks.color = [1.3, 0.55, 0.2]; this.cracks.seed = this.rng.next();
    this.ring = this.decal(DecalType.GlowRing); this.ring.size(R); this.ring.p2 = 0.06; this.ring.color = [1.3, 0.45, 0.1];
    this.scorch = this.decal(DecalType.Scorch); this.scorch.size(R * 1.3); this.scorch.rot = this.rng.next() * TAU; this.scorch.color = [0.03, 0.015, 0.01]; this.scorch.color2 = [1.3, 0.25, 0.03]; this.scorch.seed = this.rng.next(); this.scorch.fadeIn = 0.3;
    this.glow = this.decal(DecalType.Glow); this.glow.size(R * 1.4); this.glow.color = [0.5, 0.12, 0.02];
    this.spatter = this.threadMesh(SPATTER, 1);
    this.lamp = this.light(s.x, s.y + 1, s.z, 1, 0.4, 0.1, 0, R * 3, 0.1, 2, 0.4);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power + 0.5) * this.fade, R = Math.max(1, s.radius), gy = this.sys.ground(s.x, s.z), on = s.phase >= 1 ? 1 : 0;
    const k = on ? 1 : clamp01(this.age / 0.5);
    this.cracks.x = this.ring.x = this.scorch.x = this.glow.x = s.x; this.cracks.z = this.ring.z = this.scorch.z = this.glow.z = s.z;
    this.cracks.p0 = 0.2 + 0.8 * k; this.cracks.alpha = (0.4 + 0.5 * k) * pw; this.cracks.commit();
    this.ring.alpha = (on ? 0.25 : 0.5 + 0.4 * k) * pw; this.ring.commit();
    this.scorch.p0 = 0.5 + 0.5 * on; this.scorch.alpha = 0.6 * pw; this.scorch.commit();
    this.glow.alpha = (0.2 + 0.5 * on) * pw; this.glow.commit();
    place(this.spatter, s.x,gy+0.13,s.z,R,R*(0.37+0.94*on),s.seed,pw*k*(0.19+0.84*on));
    this.lamp.set(s.x, gy + 1.2, s.z); this.lamp.intensity = (3 + 9 * on) * pw;
    if (dt <= 0 || this.ending) return;
    const P = this.sys.particles;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
    if (on) {
      em.vy = 3; P.sphere(LAVA, 34 * dt, em, 0.3, 0.92); P.sphere(ROCKS, 7 * dt, em, 0.3, 0.9);
      em.vy = 1; em.at(s.x, gy + 1.0, s.z); P.sphere(M_SMOKE, 8 * dt, em, 0.5, 0.9);
      em.at(s.x, gy + 0.2, s.z); P.disc(EMBER, 12 * dt, em, R * 0.6);
    } else { P.disc(EMBER, 6 * dt, em, R * 0.8); }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

class LavaBombVisual extends EntityVisual {
  private body!: MeshFx; private trail!: Ribbon;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05;
    this.body = this.mesh(sculpt(Geo.sphere(20, 14), 'molten'), BLOB, 'add'); this.body.seed = this.rng.next() * 10;
    const t = this.trail = this.ribbon(2);
    t.tex = RibbonTex.Flame; t.noise = 0.7; t.scroll = 3; t.uvScale = 0.6; t.seed = this.rng.next();
    t.halo = [1.0, 0.14, 0.02]; t.core = [1.6, 0.42, 0.06]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0; t.width = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const m = this.body.mesh; m.position.set(s.x, s.y, s.z); m.scale.setScalar(0.5); m.rotation.set(this.age * 4, this.age * 3, 0);
    this.body.alpha = this.ending ? 0 : 1;
    // short trail that follows the ballistic path (dense points, ~1.2 m) + flame / smoke particles left along the arc
    if (!this.ending) { const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.12, 10); t.alpha = 0.85; t.commit(); }
    if (dt <= 0 || this.ending) return;
    em.reset(); em.at(s.x, s.y, s.z); em.groundY = this.sys.ground(s.x, s.z);
    this.sys.particles.point(B_FLAME, 40 * dt, em); this.sys.particles.point(B_TRAIL, 22 * dt, em);
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.15); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}

class LavaPoolVisual extends EntityVisual {
  private crust!: Decal; private glow!: Decal; private cracks!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.8; this.fade = 1;
    const R = s.radius, seed = this.rng.next();
    this.crust = this.decal(DecalType.Scorch); this.crust.size(R * 1.1); this.crust.rot = this.rng.next() * TAU; this.crust.color = [0.025, 0.012, 0.008]; this.crust.color2 = [1.4, 0.35, 0.05]; this.crust.seed = seed;
    this.glow = this.decal(DecalType.Glow); this.glow.size(R * 1.1); this.glow.color = [0.75, 0.2, 0.03];
    this.cracks = this.decal(DecalType.Cracks); this.cracks.size(R * 0.95); this.cracks.cell = RAMP.magma; this.cracks.color = [1.4, 0.6, 0.2]; this.cracks.seed = seed + 0.4; this.cracks.p0 = 1;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power + 0.5) * this.fade, life = s.life > 0 && isFinite(s.life) ? s.life : 3;
    const cool = smooth(0.1, 0.85, s.age / life);              // 0 molten → 1 crusted
    this.crust.x = this.glow.x = this.cracks.x = s.x; this.crust.z = this.glow.z = this.cracks.z = s.z;
    this.glow.alpha = (0.6 * (1 - cool) + 0.06) * pw; this.glow.commit();
    this.crust.p0 = 1 - 0.7 * cool; this.crust.alpha = (0.3 + 0.6 * cool) * pw; this.crust.commit();
    this.cracks.p0 = 1 - 0.95 * cool; this.cracks.alpha = (0.68 - 0.58 * cool) * pw; this.cracks.commit();
    if (dt <= 0 || this.ending || cool > 0.7) return;
    em.reset(); em.groundY = this.sys.ground(s.x, s.z); em.at(s.x, em.groundY + 0.05, s.z);
    this.sys.particles.disc(EMBER, 6 * (1 - cool) * dt, em, s.radius * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

class BasaltMoundVisual extends EntityVisual {
  private rocks: MeshFx[] = []; private seams: MeshFx[] = []; private shape: number[] = []; private gy = 0; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.gy = this.sys.ground(s.x, s.z);
    this.rocks.length = this.seams.length = this.shape.length = 0;
    for (let i = 0; i < 3; i++) {
      const r = this.mesh(Geo.crag((i+s.id)%4), BASALT, 'alpha'), sm = this.mesh(Geo.crag((i+s.id)%4), MAGMA_SEAM, 'add', 2);
      r.seed = sm.seed = this.rng.next() * 10; this.rocks.push(r); this.seams.push(sm);
      const a = (i / 3) * TAU + this.rng.sym(0.5), d = i === 0 ? 0 : 0.55;
      this.shape.push(Math.cos(a) * d, Math.sin(a) * d, (i === 0 ? 1.6 : 0.95 + this.rng.next() * 0.35), (i === 0 ? 1.0 : 0.7), this.rng.next() * TAU, i === 0 ? 0.05 : 0.3);
    }
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const up = easeOut(this.age / 0.25), sink = 0.2 + 0.8 * this.fade, R = Math.max(0.6, s.radius);
    const hot = 1 - smooth(0, 2.5, this.age);
    for (let i = 0; i < 3; i++) {
      const o = i * 6, x = s.x + this.shape[o] * R, z = s.z + this.shape[o + 1] * R, h = this.shape[o + 2] * up * sink, w = this.shape[o + 3] * R, yaw = this.shape[o + 4], lean = this.shape[o + 5];
      const rm = this.rocks[i].mesh, sm = this.seams[i].mesh;
      rm.position.set(x, this.gy - 0.1, z); rm.rotation.set(Math.cos(yaw) * lean, yaw, -Math.sin(yaw) * lean); rm.scale.set(w, Math.max(0.001, h), w);
      sm.position.copy(rm.position); sm.rotation.copy(rm.rotation); sm.scale.set(w * 1.03, Math.max(0.001, h * 1.03), w * 1.03);
      this.rocks[i].alpha = 1 - smooth(0.5, 1, 1 - this.fade); this.seams[i].alpha = (0.15 + 0.85 * hot) * this.fade;
    }
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}

const RIVER_N = 8;
class LavaRiverVisual extends EntityVisual {
  private flow!: Ribbon; private crust!: Ribbon; private fade = 1; private ph = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    const c = this.crust = this.ribbon(2, 'alpha');
    c.facing = Facing.Ground; c.tex = RibbonTex.Flame; c.noise = 0.9; c.scroll = 0; c.uvScale = 0.6; c.seed = this.rng.next();
    c.halo = [0.025, 0.012, 0.008]; c.core = [0.07, 0.025, 0.012]; c.coreWidth = 0.55;
    const f = this.flow = this.ribbon(1);
    f.facing = Facing.Ground; f.tex = RibbonTex.Flame; f.noise = 1; f.scroll = 1.0; f.uvScale = 0.9; f.seed = this.rng.next();
    f.halo = [0.5, 0.07, 0.01]; f.core = [1.15, 0.32, 0.04]; f.coreWidth = 0.4;
    this.ph = this.rng.next() * TAU;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    // the lava creeps out from the vent (0.5 s), meanders a little (±0.2 m, inside the hit width), dark crust banks
    const pw = clamp01(s.power + 0.3) * this.fade, L = Math.max(0.5, s.length) * easeOut(this.age / 0.5), sys = this.sys;
    for (let k = 0; k < 2; k++) {
      const r = k === 0 ? this.crust : this.flow;
      for (let i = 0; i < RIVER_N; i++) {
        const t = i / (RIVER_N - 1), w = Math.sin(t * Math.PI) * 0.2 * Math.sin(t * 7 + this.ph);
        const x = s.x + s.dx * L * t + s.dz * w, z = s.z + s.dz * L * t - s.dx * w;
        r.setPoint(i, x, sys.ground(x, z) + 0.03 + 0.01 * k, z); r.pw[i] = 0.75 + 0.25 * Math.sin(t * 5 + this.ph * 2);
      }
      r.n = RIVER_N; r.width = s.radius * (k === 0 ? 2.3 : 0.95); r.alpha = (k === 0 ? 0.9 : 0.75) * pw; r.commit();
    }
    if (dt <= 0 || this.ending) return;
    const gy = sys.ground(s.x, s.z);
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.05, s.z);
    sys.particles.line(EMBER, 2 * L * dt * pw, em, s.x + s.dx * L, gy + 0.05, s.z + s.dz * L);
    em.y = gy + 0.3; sys.particles.line(M_SMOKE, 0.25 * L * dt * pw, em, s.x + s.dx * L, gy + 0.3, s.z + s.dz * L);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

function magmaBurst(sys: VfxSystem, x: number, z: number, r: number, big: number, light: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  if (big > 0) { P.cone(FOUNT, 45 * big, em, 0, 1, 0, 0.35, 0.5); P.point(ERUPT_FLASH, 1, em); }
  em.vy = 2;
  P.sphere(LAVA, 14 + 16 * big, em, 0.3, 0.8); P.sphere(ROCKS, 8 + 14 * big, em, 0.3, 0.7);
  em.vy = 0; P.sphere(M_SMOKE, 3 + 4 * big, em, r * 0.4, 0.5);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r * 1.2); sh.color = [1.3, 0.45, 0.1]; sh.p2 = 0.15; sh.p3 = 0.08; sh.spawn = sys.time; sh.life = 0.35; sh.commit();
  const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(r); sc.rot = sys.rng.next() * TAU; sc.color = [0.03, 0.015, 0.01]; sc.color2 = [1.3, 0.3, 0.04];
  sc.p0 = 1; sc.seed = sys.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.05; sc.life = 2.5; sc.fadeOut = 1.2; sc.commit();
  if (light > 0) sys.lights.pulse(x, gy + 1, z, 1, 0.4, 0.1, light, r * 3, 0.01, 0.05, 0.3, 2);
  if (big > 0.5) sys.feedback.shake(0.14);
}
function moundSmash(sys: VfxSystem, x: number, z: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + 0.6, z); em.vy = 1.5;
  sys.particles.sphere(ROCKS, 18, em, 0.5, 0.6); em.vy = 0; sys.particles.sphere(M_SMOKE, 3, em, 0.5, 0.3);
}

// =================================================================================================== crystalGlacier
const ICE_SLAB: SurfacePreset = {
  ramp: RAMP.ice, solid: 0.72, heatV: [0.42,1.36], rampLo: 0.26, rampHi: 0.85, rampGain: 1.2, intensity: 0.9, alpha: 0.85, dark: 0.8,
  noiseA: [2, 3, 0, 0.05], chanA: 'cracks', noiseB: [3, 2, 0, 0], chanB: 'worley', mix: 0.45, erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.6, 0.6, 0, 0], side: 'front',
};
const ICE_RIM: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.75, rampHi: 0.97, rampGain: 1.5, intensity: 0.8,
  noiseA: [2, 3, 0, 0.05], chanA: 'cracks', mix: 0, erode: [-0.2, 0.2, 0.02, 0], fresnel: [2.6, 0.4, 0, 1], side: 'front',
};
const STONE: SurfacePreset = {
  ramp: RAMP.neutral, solid: 0.16, rampLo: 0.36, rampHi: 0.8, rampGain: 1.0, intensity: 0.9, dark: 0.85, alpha: 1, tint: [0.75, 0.8, 0.95],
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'worley', mix: 0.45, erode: [-0.3, 0.1, 0.01, 0], fresnel: [2, -0.4, 0, 0], side: 'front',
};
const CHIP: PSpec = {
  life: [0.4, 0.7], size: [0.14, 0.26], speed: [3, 6], gravity: 12, drag: 0.6, sprite: SPRG.ice, spin: [4, 10], ramp: RAMP.ice, ramp0: [0.82, 0.95], ramp1: 0.7,
  intensity: [1.6, 2.2], fadeOut: 0.5, ground: true, priority: 2,
};
const ICE_MIST: PSpec = {
  blend: 'alpha', life: [0.6, 1.0], size: [0.8, 1.2], sizeEnd: 1.8, speed: [0.3, 0.8], drag: 1.5, sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.ice, ramp0: 0.88, ramp1: 0.75, rampTex: 0.4, intensity: 1, alpha: [0.18, 0.26], fadeIn: 0.1, fadeOut: 0.5, ground: true, priority: 2,
};
const SHATTER_CHUNK: PSpec = {
  life: [0.45, 0.8], size: [0.22, 0.45], speed: [2, 5], gravity: 11, drag: 0.5, sprite: SPRG.ice, spin: [5, 12], ramp: RAMP.ice, ramp0: [0.85, 0.97], ramp1: 0.7,
  rampTex: 0.5, intensity: [1.8, 2.6], fadeOut: 0.6, ground: true, priority: 1,
};
const SPIKE: PSpec = {
  life: [0.25, 0.35], size: [0.35, 0.55], sprite: SPRG.ice, spin: [0, 0.5], ramp: RAMP.ice, ramp0: [0.85, 0.95], ramp1: 0.75, intensity: [2, 2.6], fadeOut: 0.5, priority: 1,
};

// a faceted crystal slab: a flat hexagonal prism (x −0.5..0.5 wide, y ±0.2 thick) rising along +Z from 0 to ~0.75, with
// a jagged crown up to an off-centre apex at z 1. Flat-shaded (non-indexed), uv.y = height. Built once.
let SLAB: THREE.BufferGeometry | null = null;
function slabGeo(): THREE.BufferGeometry {
  if (SLAB) return SLAB;
  const sec = [[-0.5,0],[-0.38,0.16],[-0.24,0.22],[0.17,0.19],[0.34,0.16],[0.51,0.04],[0.39,-0.13],[0.26,-0.23],[-0.31,-0.18],[-0.42,-0.1]];
  const top = [0.56,0.69,0.81,0.73,0.75,0.46,0.67,0.71,0.88,0.74];
  const apex = [-0.065, 0.05, 1], pos: number[] = [], uv: number[] = [], n = sec.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, a = sec[i], b = sec[j], u0 = i / n, u1 = (i + 1) / n;
    pos.push(a[0], a[1], 0, b[0], b[1], 0, b[0], b[1], top[j], a[0], a[1], 0, b[0], b[1], top[j], a[0], a[1], top[i]);
    uv.push(u0, 0, u1, 0, u1, top[j], u0, 0, u1, top[j], u0, top[i]);
    pos.push(a[0], a[1], top[i], b[0], b[1], top[j], apex[0], apex[1], apex[2]);
    uv.push(u0, top[i], u1, top[j], (u0 + u1) / 2, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return (SLAB = g);
}

class GlacierSegmentVisual extends EntityVisual {
  private slab!: MeshFx; private rim!: MeshFx; private base!: MeshFx; private frost!: Decal; private gy = 0; private fade = 1; private yaw = 0; private lean = 0; private hk = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.gy = this.sys.ground(s.x, s.z);
    this.yaw = Math.atan2(s.dx, s.dz) + this.rng.sym(0.08); this.lean = this.rng.sym(0.06); this.hk = 0.85 + this.rng.next() * 0.3;
    this.slab = this.mesh(slabGeo(), ICE_SLAB, 'alpha'); this.rim = this.mesh(slabGeo(), ICE_RIM, 'add', 2);
    this.base = this.mesh(slabGeo(), STONE, 'alpha');
    this.slab.seed = this.rim.seed = this.rng.next() * 10; this.base.seed = this.rng.next() * 10;
    this.frost = this.decal(DecalType.Frost); this.frost.color = [0.3, 0.45, 0.62]; this.frost.color2 = [0.35, 0.6, 1.0]; this.frost.p0 = 0.9; this.frost.seed = this.rng.next(); this.frost.fadeIn = 0.15;
    const P = this.sys.particles; em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 0.3, s.z); em.vy = 2;
    P.sphere(CHIP, 10, em, 0.5, 0.6); em.vy = 0; P.sphere(ICE_MIST, 4, em, 0.6, 0.3);
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const up = easeOut(this.age / 0.25), sink = 0.15 + 0.85 * this.fade, H = Math.max(1, s.length) * 1.15 * this.hk, W = Math.max(0.5, s.radius);
    const flash = s.dataLen > 0 ? s.data[0] : 0;
    const q = EUL.set(-Math.PI / 2 + this.lean, this.yaw, 0, 'YXZ');
    const sm = this.slab.mesh, rm = this.rim.mesh, bm = this.base.mesh;
    sm.quaternion.setFromEuler(q); sm.position.set(s.x, this.gy - 0.1 + (up * sink - 1) * H, s.z); sm.scale.set(W * 2.1, W * 2.5, H);
    rm.quaternion.copy(sm.quaternion); rm.position.copy(sm.position); rm.scale.set(W * 2.12, W * 2.55, H * 1.01);
    this.slab.alpha = (0.79 + 0.16 * flash) * this.fade; this.rim.alpha = (0.35 + 1.2 * flash) * this.fade;
    // stone base: a wider, squat slab of the same profile (the earth half)
    bm.quaternion.setFromEuler(EUL.set(-Math.PI / 2, this.yaw, 0, 'YXZ')); bm.position.set(s.x, this.gy - 0.15, s.z); bm.scale.set(W * 2.3, W * 3.4, 0.95 * up * sink + 0.001);
    this.base.alpha = this.fade;
    const f = this.frost; f.x = s.x; f.z = s.z; f.size(W * 1.4); f.alpha = 0.7 * this.fade; f.commit();
  }
  // the wall shatters AWAY from the player: each segment throws its ice out along its normal (straight walls give a
  // band-wide cone, arc walls a radial fan) + a frost fan on the ground out to ~6 m.
  protected override onEnd(s: FxState): void {
    const sys = this.sys, P = sys.particles, dx = s.dx, dz = s.dz;
    em.reset(); em.groundY = this.gy;
    for (let k = 0; k < 3; k++) {
      em.at(s.x, this.gy + 0.6 + k * 0.9, s.z); em.vx = dx * 7; em.vy = 1.5; em.vz = dz * 7;
      P.sphere(SHATTER_CHUNK, 5, em, 0.5, 0.2);
    }
    em.at(s.x, this.gy + 1, s.z); em.vx = dx * 3; em.vy = 0; em.vz = dz * 3; P.sphere(ICE_MIST, 3, em, 0.6, 0.2);
    const fr = sys.decals.alloc(DecalType.Frost), rot = Math.atan2(-dx, dz);
    fr.x = s.x + dx * 3; fr.z = s.z + dz * 3; fr.hx = 1.4; fr.hz = 3.2; fr.rot = rot; fr.color = [0.3, 0.45, 0.62]; fr.color2 = [0.35, 0.6, 1.0];
    fr.p0 = 0.9; fr.seed = sys.rng.next(); fr.spawn = sys.time; fr.fadeIn = 0.08; fr.life = 2.2; fr.fadeOut = 1.0; fr.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class GlacierWallVisual extends EntityVisual {
  private line!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1;
    this.line = this.decal(DecalType.Frost); this.line.color = [0.25, 0.4, 0.55]; this.line.color2 = [0.3, 0.55, 0.95]; this.line.p0 = 0.8; this.line.seed = this.rng.next(); this.line.fadeIn = 0.2;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const l = this.line; l.x = s.x; l.z = s.z; l.hx = Math.max(1, s.radius) * 1.05; l.hz = 1.4; l.rot = Math.atan2(-s.dz, -s.dx); l.alpha = 0.5 * clamp01(s.power + 0.5) * this.fade; l.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
function encase(sys: VfxSystem, x: number, y: number, z: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.6), z);
  sys.particles.sphere(CHIP, 8, em, 0.4, 0.4); sys.particles.sphere(GLINT, 4, em, 0.5, 0.4); sys.particles.sphere(ICE_MIST, 2, em, 0.3, 0.2);
  const fr = sys.decals.alloc(DecalType.Frost); fr.x = x; fr.z = z; fr.size(1.2); fr.color = [0.3, 0.45, 0.62]; fr.color2 = [0.35, 0.6, 1.0]; fr.p0 = 0.95; fr.seed = sys.rng.next();
  fr.spawn = sys.time; fr.fadeIn = 0.05; fr.life = 2.5; fr.fadeOut = 1.0; fr.commit();
}
function spike(sys: VfxSystem, p: number[]): void {
  const n = Math.min(12, Math.floor(p.length / 6)), P = sys.particles;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], az = p[o + 2], bx = p[o + 3], bz = p[o + 5];
    for (let k = 1; k <= 3; k++) {
      const t = k / 3, x = ax + (bx - ax) * t, z = az + (bz - az) * t, gy = sys.ground(x, z);
      em.reset(); em.groundY = gy; em.at(x, gy + 0.3 + 0.2 * k, z); em.size = 0.7 + 0.25 * k; P.point(SPIKE, 1, em);
    }
    const gy = sys.ground(bx, bz); em.size = 1; em.at(bx, gy + 0.4, bz); P.sphere(CHIP, 5, em, 0.2, 0.6);
    const fr = sys.decals.alloc(DecalType.Frost); fr.x = bx; fr.z = bz; fr.size(0.9); fr.color = [0.3, 0.45, 0.62]; fr.color2 = [0.35, 0.6, 1.0]; fr.p0 = 0.9; fr.seed = sys.rng.next();
    fr.spawn = sys.time; fr.fadeIn = 0.05; fr.life = 1.4; fr.fadeOut = 0.8; fr.commit();
  }
}

export function registerFusionsA1(sys: VfxSystem): void {
  sys.register('whiteoutFront', () => new WhiteoutFrontVisual());
  sys.register('snowdrift', () => new SnowdriftVisual());
  sys.on('burst', 'whiteoutSquall', (s, ev) => { if (ev.t === 'burst') squall(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'whiteoutPin', (s, ev) => { if (ev.t === 'burst') pin(s, ev.x, ev.y, ev.z); });
  sys.register('plagueFlood', () => new FloodSourceVisual());
  sys.register('floodCell', () => new FloodCellVisual());
  sys.on('burst', 'floodRise', (s, ev) => { if (ev.t === 'burst') floodRise(s, ev.x, ev.z, ev.radius); });
  sys.register('magmaVent', () => new MagmaVentVisual());
  sys.register('lavaBomb', () => new LavaBombVisual());
  sys.register('lavaPool', () => new LavaPoolVisual());
  sys.register('basaltMound', () => new BasaltMoundVisual());
  sys.register('lavaRiver', () => new LavaRiverVisual());
  sys.on('burst', 'magmaEruption', (s, ev) => { if (ev.t === 'burst') magmaBurst(s, ev.x, ev.z, ev.radius, 1, 28); });
  sys.on('burst', 'lavaImpact', (s, ev) => { if (ev.t === 'burst') magmaBurst(s, ev.x, ev.z, ev.radius, 0, 0); });
  sys.on('burst', 'pyroclasm', (s, ev) => { if (ev.t === 'burst') magmaBurst(s, ev.x, ev.z, ev.radius, 1.5, 32); });
  sys.on('burst', 'moundSmash', (s, ev) => { if (ev.t === 'burst') moundSmash(s, ev.x, ev.z); });
  sys.register('glacierWall', () => new GlacierWallVisual());
  sys.register('glacierSegment', () => new GlacierSegmentVisual());
  sys.on('burst', 'glacierEncase', (s, ev) => { if (ev.t === 'burst') encase(s, ev.x, ev.y, ev.z); });
  // glacierShatter is shared with glacierLances (glacier.ts one-shot). crystalGlacier's (ice + earth, r6) is drawn by
  // the segments' own end (directional, see GlacierSegmentVisual.onEnd): here only a cold flash + pulse at the centre.
  sys.on('burst', 'glacierShatter', (s, ev) => {
    if (ev.t !== 'burst') return;
    if (ev.elements.includes('earth')) {
      s.lights.pulse(ev.x, ev.y + 0.5, ev.z, 0.45, 0.7, 1, 22, 9, 0.01, 0.05, 0.35, 1); s.feedback.shake(0.12); return;
    }
    const v = s.oneShot<GlacierShatter>('glacierShatter'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next(); v.start();
  });
  sys.on('chain', 'glacierSpike', (s, ev) => { if (ev.t === 'chain') spike(s, ev.points); });
}

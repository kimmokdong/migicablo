// 대지 송곳 stoneSpires (earth). Manual-casting version: ground-targeted, delayed, heavy.
//   'spireTelegraph'  player-coloured ground warning at the aim point (radius = outer radius, data[0] = delay s). Ochre —
//                     never the hostile red. A glow ring marks the edge, cracks creep inward as the delay runs out.
//   'stoneSpire'      one spire: phase 0 pending → 1 erupting (edge = thrust) → 3 aftershock (edge = second thrust).
//                     radius = eruption radius. Basalt wedges thrust up, dust + rock chips, crack decal, short warm light.
//   'stonePillar'     obstacle left by the last spire (radius 0.8, data[0] = contacts 0..3 → more glowing seams).
//   burst 'pillarBlast'  pillar detonation: rock burst + dust ring.
// 지각 변동은 시뮬레이션이 기록한 방향과 끝점까지 갈라진다. 네 번째에는 대각선이 뒤따른다.
// 단층 한 마디의 암반 세 조각은 하나의 공유 형상으로 그린다.
// Layers: MESH faceted wedges (alpha, earth ramp, cracks) + additive seam shell · PARTICLES dust (alpha), chips, embers
// · GROUND crack decals / glow ring / shock ring · LIGHT.
import * as THREE from 'three';
import { Facing, type Ribbon } from '../core/ribbons';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import type { PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

const OCHRE: [number, number, number] = [1.0, 0.55, 0.16];
const ROCK: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.46, rampHi: 0.89, rampGain: 1.1, intensity: 1.23, dark: 1, alpha: 1,
  tint: [1.18, 0.93, 0.7], solid: 0.22, heatV: [0.71, 1.31],
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'worley', mix: 0.45, distort: 0,
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [2.2, 0.35, 0, 0], side: 'front',
};
const TECT_ROCK: SurfacePreset = {
  ...ROCK, ramp: RAMP.neutral, rampLo: 0.47, rampHi: 0.85, rampGain: 0.93, intensity: 1.08, solid: 0.13,
  dark: 0.9, tint: [1.05, 0.8, 0.57], heatV: [0.62, 1.22], fresnel: [1.7, 0.28, 0, 0],
};
const SEAM: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.7, rampHi: 0.98, rampGain: 2.2, intensity: 1.6,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', mix: 0, erode: [0.45, 0.2, 0.02, 0], fresnel: [2.0, 0.3, 0, 0.5], side: 'front',
};
const FAULT_SEAM: SurfacePreset = {
  ...SEAM, ramp: RAMP.light, rampLo: 0.52, rampHi: 0.86, tint: [1, 0.64, 0.22],
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [1, 0, 0, 0], side: 'double',
};
const DUST: PSpec = { blend: 'alpha', life: [0.7, 1.3], size: [0.7, 1.2], sizeEnd: 2.6, speed: [0.6, 2.4], drag: 2.2, gravity: -0.3, sprite: SPRG.smoke, spin: [0.2, 0.8], ramp: RAMP.earth, ramp0: 0.42, ramp1: 0.3, rampTex: 0.5, intensity: 0.8, alpha: [0.22, 0.38], fadeIn: 0.08, fadeOut: 0.5, ground: true, priority: 2 };
const CHIP: PSpec = { blend: 'alpha', life: [0.6, 1.1], size: [0.14, 0.34], speed: [3, 8], gravity: 16, drag: 0.4, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.45, ramp1: 0.3, rampTex: 0.6, intensity: 0.9, alpha: 1, fadeOut: 0.8, ground: true, priority: 1 };
const EMBER: PSpec = { life: [0.35, 0.7], size: [0.07, 0.14], speed: [2, 6], gravity: 6, drag: 1, sprite: SPR.star_4pt, ramp: RAMP.earth, ramp0: 0.95, ramp1: 0.6, intensity: [2, 3.2], fadeOut: 0.5, ground: true, priority: 2 };
const RING_DUST: PSpec = { ...DUST, life: [0.5, 0.9], size: [0.5, 0.8], sizeEnd: 1.8, speed: [3, 5], alpha: [0.16, 0.26] };

interface Fault {
  dx: number; dz: number; reach: number; lag: number; scar: Decal; light: Ribbon;
}
const FAULT_DUST: PSpec = { ...DUST, life: [0.6, 1.0], size: [0.6, 1.0], sizeEnd: 2.2, speed: [0.8, 2.2], alpha: [0.2, 0.32], priority: 1 };

/** Ground warning at the aim point. */
class SpireTelegraph extends EntityVisual {
  private ring!: Decal; private cracks!: Decal;
  private tect = false; private faults: Fault[] = []; private ring2: Decal | null = null;
  private r0 = 0; private speed = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2;
    this.tect = s.spellId === 'tectonicShift';
    this.ring = this.decal(DecalType.GlowRing); this.ring.color = [OCHRE[0] * 1.4, OCHRE[1] * 1.4, OCHRE[2] * 1.4]; this.ring.p2 = 0.045; this.ring.fadeIn = 0.06;
    this.cracks = this.decal(DecalType.Cracks); this.cracks.cell = RAMP.earth; this.cracks.color = [1.6, 1.1, 0.5]; this.cracks.seed = this.rng.next();
    this.faults.length = 0; this.ring2 = null;
    if (this.tect) {
      this.r0 = s.data[1];
      this.speed = s.data[3] / Math.max(0.001, s.data[4]);
      this.endDuration = s.data[22] + 0.48;
      for (let i = 0; i < s.data[2]; i++) {
        const reach = s.data[6 + i], yaw = s.data[14 + i];
        if (reach <= 0) continue;
        const scar = this.decal(DecalType.Cracks);
        scar.cell = RAMP.earth; scar.color = [1.9, 1.05, 0.31]; scar.seed = this.rng.next(); scar.rot = -yaw;
        const light = this.ribbon(1);
        light.n = 19; light.facing = Facing.Ground; light.taper0 = 0.25; light.taper1 = 1;
        light.halo = [1.75, 0.61, 0.055]; light.core = [2.2, 1.46, 0.37]; light.coreWidth = 0.19;
        this.faults.push({ dx: Math.sin(yaw), dz: Math.cos(yaw), reach, lag: i < 4 ? 0 : s.data[5], scar, light });
      }
      const r2 = this.ring2 = this.decal(DecalType.GlowRing);
      r2.color = OCHRE; r2.p2 = 0.03; r2.fadeIn = 0.1;
    }
    this.place(s);
  }
  private place(s: FxState): void {
    const delay = s.dataLen > 0 && s.data[0] > 0 ? s.data[0] : 0.45, k = clamp01(s.age / delay);
    const rr = this.tect ? this.r0 : s.radius;
    this.ring.x = s.x; this.ring.z = s.z; this.ring.size(rr); this.ring.alpha = 0.55 + 0.45 * k; this.ring.commit();
    this.cracks.x = s.x; this.cracks.z = s.z; this.cracks.size(rr); this.cracks.p0 = 0.15 + 0.85 * k; this.cracks.alpha = 0.35 + 0.65 * k; this.cracks.commit();
    if (!this.tect) return;
    for (const arm of this.faults) this.placeArm(s, arm, arm.reach * (0.24 + 0.76 * k), 0.18 + k * 0.28, true);
    const r2 = this.ring2;
    if (r2) { r2.x = s.x; r2.z = s.z; r2.size(this.r0 + 1.1 * 0.6 + 0.9); r2.alpha = 0.25 + 0.4 * k; r2.commit(); }
  }
  private placeArm(s: FxState, arm: Fault, length: number, power: number, warning: boolean): void {
    const { dx, dz, scar, light } = arm;
    scar.x = s.x + dx * length * 0.5; scar.z = s.z + dz * length * 0.5;
    scar.hx = warning ? 0.65 : 1.18; scar.hz = length * 0.5;
    scar.p0 = warning ? 0.7 : 1; scar.alpha = power; scar.commit();
    for (let j = 0; j < light.n; j++) {
      const u = j / (light.n - 1), d = length * u;
      const w = 0.18 * Math.sin(j * 21.7 + scar.seed * 8) * Math.sin(Math.PI * u);
      const x = s.x + dx*d + dz*w, z = s.z + dz*d - dx*w;
      light.setPoint(j, x, this.sys.ground(x,z) + 0.09, z);
      light.pw[j] = 0.82 + 0.22 * Math.sin(j * 3.6);
    }
    light.width = warning ? 0.21 : 0.88; light.alpha = power; light.commit();
  }
  protected onUpdate(s: FxState): void { this.place(s); }
  protected override onEnd(): void {
    const now = this.sys.time;
    this.ring.fadeAway(now, 0.2); this.cracks.fadeAway(now, 0.2);
    this.ring2?.fadeAway(now, 0.2);
  }
  protected override onEndUpdate(s: FxState, dt: number): void {
    const elapsed = this.endAge, echo = elapsed - s.data[22];
    for (const arm of this.faults) {
      const { dx, dz, lag, reach } = arm;
      const d = Math.min(reach, this.r0 * 0.6 + Math.max(0, elapsed - lag - 0.08) * this.speed);
      const glow = 0.19 + 0.83 * (1 - smooth(0.2, 0.56, elapsed - lag)) + 1.05 * smooth(-0.11, 0.04, echo);
      this.placeArm(s, arm, d, glow * (1 - smooth(0.1, 0.47, echo)), false);
      if (dt <= 0 || d >= reach || elapsed < lag + 0.08) continue;
      const x = s.x + dx*d, z = s.z + dz*d, gy = this.sys.ground(x,z);
      const em = this.em.reset().at(x, gy + 0.15, z);
      em.groundY = gy; em.vx = dx*2; em.vy = 1; em.vz = dz*2;
      this.sys.particles.point(FAULT_DUST, 27 * dt, em);
    }
  }
}

// 갈라진 현무암의 비스듬한 윗면과 절리. +Z가 단층의 진행 방향이다.
interface Slab { rock: THREE.BufferGeometry; seam: THREE.BufferGeometry; }
const slabs: Slab[] = [];
function faultSlab(variant: number): Slab {
  if (slabs[variant]) return slabs[variant];
  type Point = [number, number, number];
  const rock: number[] = [], seam: number[] = [];
  const along = (a: Point, b: Point, t: number): Point =>
    [a[0] + (b[0]-a[0])*t, a[1] + (b[1]-a[1])*t, a[2] + (b[2]-a[2])*t];
  const make = (positions: number[]) => {
    const g = new THREE.BufferGeometry(), uv: number[] = [];
    for (let i = 0; i < positions.length; i += 9) uv.push(0,positions[i+1], 1,positions[i+4], 0.5,positions[i+7]);
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  };
  function plate(x: number, z: number, w: number, depth: number, h: number, tilt: number): void {
    const base: Point[] = [], top: Point[] = [];
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI/3 + variant * 0.22, u = Math.cos(a), v = Math.sin(a);
      base.push([x + u*w, 0, z + v*depth]);
      top.push([x + u*w*0.69 + tilt, h*(0.86 + 0.18*v - 0.12*u), z + depth*(0.52*v + 0.51)]);
    }
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const a = top[i], b = top[j], c = base[j];
      rock.push(...base[i], ...a, ...c, ...c, ...a, ...b);
      if (i > 0 && i < 5) rock.push(...top[0], ...b, ...a);
      if (h < 1) continue;
      // 윗면의 뜨거운 가장자리와 옆면을 타고 내리는 가느다란 균열.
      const u = along(a, c, 0.045), v = along(b, c, 0.045);
      seam.push(...a, ...b, ...u, ...u, ...b, ...v);
      if ((variant + i) % 2 === 0) {
        const bend = along(a, c, 0.41);
        seam.push(...along(a, b, 0.21), ...along(a, b, 0.34), ...bend,
          ...bend, ...along(bend, base[i], 0.1), ...along(base[i], c, 0.75));
      }
    }
  }
  const sign = variant % 2 ? 1 : -1;
  plate(0,0,0.67,0.93,1,0.14*sign);
  plate(-0.68,0.03,0.36,0.63,0.51+0.11*sign,-0.24);
  plate(0.65,-0.12,0.42,0.71,0.55-0.12*sign,0.22);
  return slabs[variant] = { rock: make(rock), seam: make(seam) };
}

interface Wedge { rock: MeshFx; seam: MeshFx; ox: number; oz: number; h: number; w: number; lean: number; yaw: number; delay: number; }

/** One spire: a cluster of basalt wedges thrust out of the ground. */
class StoneSpire extends EntityVisual {
  private wedges: Wedge[] = []; private phase = 0; private t0 = -1; private gy = 0; private scar: Decal | null = null;
  private tect = false; private small = false;
  protected onInit(s: FxState): void {
    this.endDuration = 0.45; this.wedges.length = 0; this.phase = 0; this.t0 = -1; this.scar = null;
    this.tect = s.spellId === 'tectonicShift'; this.small = this.tect && s.data[1] !== 0;
    this.gy = this.sys.ground(s.x, s.z);
    if (s.phase >= 1) { this.erupt(s, s.phase === 3); this.phase = s.phase; }
  }
  private erupt(s: FxState, again: boolean): void {
    const sys = this.sys, r = s.radius, rng = this.rng;
    this.t0 = this.age;
    if (!this.wedges.length) {
      const star = this.tect && s.data[5] > 0;
      const n = this.small ? 1 : this.tect ? 7 : r > 2 ? 6 : 5;
      for (let i = 0; i < n; i++) {
        const centre = i === 0, a = rng.next() * TAU;
        const d = centre ? 0 : r * (0.3 + rng.next() * 0.45);
        const slab = this.tect ? faultSlab((s.id + i) % 4) : null;
        const geo = slab?.rock ?? Geo.crag((s.id + i) % 4);
        const rock = this.mesh(geo, slab ? TECT_ROCK : ROCK, 'alpha');
        const seam = this.mesh(slab?.seam ?? geo, slab ? FAULT_SEAM : SEAM, 'add', 2);
        if (this.tect) {
          const line = s.data[4] > 0, end = s.data[3] > 0;
          const yaw = this.small ? Math.atan2(s.dx, s.dz) : a;
          const height = this.small ? (end ? 3.18 : line ? 1.88 + rng.next()*0.64 : 1.74) : centre ? 4.38 : 1.95 + rng.next();
          const width = this.small ? (end ? 0.98 : 0.77) * r : centre ? r*0.42 : r*0.22;
          this.wedges.push({ rock, seam, ox: Math.sin(yaw)*d, oz: Math.cos(yaw)*d,
            h: height * (star ? 1.15 : 1), w: width, lean: centre && !this.small ? 0 : 0.13 + rng.next()*0.12,
            yaw, delay: centre ? 0 : rng.next()*0.045 });
        } else {
          this.wedges.push({ rock, seam, ox: Math.cos(a)*d, oz: Math.sin(a)*d,
            h: (centre ? 2.6 : 1.2 + rng.next()*1.1) * (0.75 + r*0.22) * 0.82,
            w: (centre ? 0.55 : 0.3 + rng.next()*0.2) * (0.7 + r*0.2),
            lean: centre ? 0.05 : 0.2 + rng.next()*0.35, yaw: a, delay: centre ? 0 : rng.next()*0.07 });
        }
      }
    }
    const em = this.em; em.at(s.x, this.gy + 0.1, s.z); em.groundY = this.gy; em.vx = em.vz = 0; em.vy = 2.5;
    const pk = this.small ? (again ? 0.19 : 0.37) : 1, rubble = s.dataLen > 3 && s.data[3] > 0.5 && !again;
    sys.particles.sphere(DUST, (7 + r * 3) * pk, em, r * 0.5, 0.3);
    sys.particles.sphere(CHIP, (8 + r * 4) * pk + (rubble ? 14 : 0), em, r * 0.35, 0.6);
    sys.particles.sphere(EMBER, (6 + r * 3) * pk, em, r * 0.3, 0.7);
    if (!this.small) {
      if (this.tect) {
        // 단층 양쪽으로 갈라져 날아가는 암편.
        for (const side of [-1,1]) sys.particles.cone(CHIP, 11*pk, em, side*s.dz,0.57,-side*s.dx,0.55,r*0.45);
      } else sys.particles.ring(CHIP, 14*pk, em, 0.57*r,1.03,0.86,0.15,0.22);
    }
    if (rubble) sys.particles.sphere(DUST, 6, em, r * 0.6, 0.5);
    em.vy = 0; sys.particles.ring(RING_DUST, (10 + r * 4) * pk, em, r * 0.7);
    if (!this.small) sys.lights.pulse(s.x, this.gy + 0.8, s.z, OCHRE[0], OCHRE[1], OCHRE[2], (again ? 26 : 42) * (this.tect ? 1.3 : 1), 5 + r * 1.5, 0.02, 0.06, 0.35, 2);
    if (!this.small) { const sh = sys.decals.alloc(DecalType.Shock); sh.x = s.x; sh.z = s.z; sh.size(r * 1.5); sh.color = [0.9, 0.6, 0.25]; sh.p2 = 0.25; sh.p3 = 0.1; sh.spawn = sys.time; sh.life = 0.4; sh.commit(); }
    if (!this.scar && !this.small) {
      const c = sys.decals.alloc(DecalType.Cracks); c.x = s.x; c.z = s.z; c.size(r * 1.25); c.cell = RAMP.earth; c.color = [1.3, 0.85, 0.35]; c.p0 = 1; c.seed = rng.next();
      c.spawn = sys.time; c.fadeIn = 0.05; c.life = 3.2; c.fadeOut = 1.6; c.commit(); this.scar = c;
    }
    if (!this.small) sys.feedback.shake((0.12 + r * 0.05) * (this.tect ? 1.3 : 1));
  }
  private pose(endT: number): void {
    if (this.t0 < 0) return;
    const t = this.age - this.t0, s = this.s;
    // 다음 여진 직전에 지면으로 내려앉아 두 번째 융기가 또렷하게 보인다.
    const early = !this.tect ? 0 : this.small ? smooth(0.31, 0.5, t) : smooth(0.43, 0.75, t);
    const gone = Math.max(smooth(0, 1, endT), early);
    for (const w of this.wedges) {
      const up = easeOut((t - w.delay) / 0.09), sink = 1 - gone * (this.tect ? 0.95 : 0.85);
      const h = w.h * up * sink * (this.phase === 3 ? 0.85 : 1), x = s.x + w.ox, z = s.z + w.oz;
      const rm = w.rock.mesh, sm = w.seam.mesh;
      rm.position.set(x, this.gy - 0.15, z);
      if (this.tect) rm.rotation.set(w.lean * up, w.yaw, 0, 'YXZ');
      else rm.rotation.set(Math.cos(w.yaw) * w.lean, w.yaw, -Math.sin(w.yaw) * w.lean);
      rm.scale.set(w.w, Math.max(0.001, h), w.w);
      sm.position.copy(rm.position); sm.rotation.copy(rm.rotation); sm.scale.copy(rm.scale);
      sm.scale.multiplyScalar(this.tect ? 1.012 : 1.03);
      // 발밑에서 솟는 암반은 플레이어를 가리지 않도록 경계까지 서서히 투명하게 한다.
      const focus = this.sys.focus;
      const visibility = this.tect ? 0.26 + 0.74 * smooth(0.85, 3.15, Math.hypot(x - focus.x, z - focus.z)) : 1;
      w.seam.alpha = visibility * (1 - endT) * (this.tect ? (1.1 + 0.5 * Math.sin(w.yaw + t*18)) * (1 - smooth(0.17, 0.62, t)) : 1.22 - smooth(0.05, 0.5, t));
      w.rock.alpha = visibility * (1 - smooth(0.6, 1, gone));
    }
  }
  protected onUpdate(s: FxState): void {
    if (s.phase !== this.phase) { if (s.phase === 1) this.erupt(s, false); else if (s.phase === 3) this.erupt(s, true); this.phase = s.phase; }
    this.pose(0);
  }
  protected override onEnd(s: FxState): void {
    if (this.t0 < 0) return;                                  // never erupted (cancelled): nothing to crumble
    const em = this.em; em.at(s.x, this.gy + 0.4, s.z); em.groundY = this.gy; em.vx = em.vz = em.vy = 0;
    this.sys.particles.sphere(DUST, 4, em, s.radius * 0.4, 0.3);
  }
  protected override onEndUpdate(_s: FxState, _dt: number, t: number): void { this.pose(t); }
}

/** Pillar obstacle left by the last spire of a line. */
class StonePillar extends EntityVisual {
  private rock!: MeshFx; private seam!: MeshFx; private gy = 0; private yaw = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.gy = this.sys.ground(s.x, s.z); this.yaw = this.rng.next() * TAU;
    const geo = Geo.crag(s.id % 4);
    this.rock = this.mesh(geo, ROCK, 'alpha'); this.seam = this.mesh(geo, SEAM, 'add', 2);
    const em = this.em; em.at(s.x, this.gy + 0.2, s.z); em.groundY = this.gy;
    this.sys.particles.sphere(DUST, 5, em, 0.5, 0.3); this.sys.particles.sphere(CHIP, 6, em, 0.4, 0.6);
    this.pose(s, 0);
  }
  private pose(s: FxState, endT: number): void {
    const up = easeOut(this.age / 0.14), h = 3.4 * up * (1 - smooth(0, 1, endT) * 0.9), w = s.radius * 1.15;
    for (const m of [this.rock, this.seam]) { m.mesh.position.set(s.x, this.gy - 0.2, s.z); m.mesh.rotation.set(0, this.yaw, 0); m.mesh.scale.set(w, Math.max(0.001, h), w); }
    this.seam.mesh.scale.multiplyScalar(1.03);
    const hits = s.dataLen > 0 ? s.data[0] : 0;
    this.seam.alpha = (0.25 + 0.25 * hits + 0.15 * Math.sin(this.age * 5)) * (1 - endT); this.rock.alpha = 1 - smooth(0.6, 1, endT);
  }
  protected onUpdate(s: FxState): void { this.pose(s, 0); }
  protected override onEnd(s: FxState): void {
    const em = this.em; em.at(s.x, this.gy + 1.2, s.z); em.groundY = this.gy;
    this.sys.particles.sphere(DUST, 6, em, 0.6, 0.4); this.sys.particles.sphere(CHIP, 8, em, 0.5, 0.5);
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.pose(s, t); }
}

/** Pillar detonation. */
class PillarBlast extends OneShotVisual {
  protected onStart(): void {
    this.duration = 0.6;
    const sys = this.sys, em = this.em, r = this.radius, gy = em.groundY;
    em.at(this.x, gy + 0.5, this.z); em.vy = 3;
    sys.particles.sphere(CHIP, 16 + r * 4, em, 0.5, 0.9); sys.particles.sphere(EMBER, 12, em, 0.4, 0.9); sys.particles.sphere(DUST, 8, em, r * 0.4, 0.4);
    em.vy = 0; sys.particles.ring(RING_DUST, 14, em, r * 0.6);
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = this.x; sh.z = this.z; sh.size(r * 1.3); sh.color = [1.4, 0.8, 0.3]; sh.p2 = 0.2; sh.p3 = 0.12; sh.spawn = sys.time; sh.life = 0.45; sh.commit();
    sys.lights.pulse(this.x, gy + 1, this.z, OCHRE[0], OCHRE[1], OCHRE[2], 70, 6 + r * 2, 0.02, 0.06, 0.4, 1);
    sys.feedback.shake(0.25);
  }
}

export function registerStoneSpires(sys: VfxSystem): void {
  sys.register('spireTelegraph', () => new SpireTelegraph());
  sys.register('stoneSpire', () => new StoneSpire());
  sys.register('stonePillar', () => new StonePillar());
  sys.registerOneShot('pillarBlast', () => new PillarBlast());
  sys.on('burst', 'pillarBlast', (s, ev) => {
    const v = s.oneShot<PillarBlast>('pillarBlast'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next(); v.start();
  });
}

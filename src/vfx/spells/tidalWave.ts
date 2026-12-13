// 해일 tidalWave (casting model v2). FxEntity 'tidalWave': x,z = CENTRE of the moving wall front, dx,dz = travel
// direction, radius = wall HALF-width, length = wall depth, data[0] = distance travelled, data[1] = reach, data[2] = 1 for
// the Lv5 second wave; power = sim envelope (fades during the last 0.2 s, when the wall has stopped at its reach).
// The visual matches the hit volume: the wall spans 2·radius across and `length` deep, centred on x,z.
// Read from the top-down camera: a broad band of churning white water (2·radius wide) rolling along the aim, the darker
// blue body behind it thinning into a trailing sheet. The crest breaks unevenly above a curved, tapering base.
// Layers: MESH roller body (alpha: deep blue-cyan, carried enemies show through the back two thirds) + white-water
// foam cap over the leading third (alpha-blended, nearly opaque, noise flowing forward — no additive bloom) ·
// RIBBONS foam line racing on the ground at the front foot, thinning sheet of water behind, wet trail that outlives
// the wave (dries over ~1.6 s) · PARTICLES spray thrown forward off the crest, forward streaks, churn at the foot,
// mist, launch splash, crash burst at the end · GROUND cyan underglow · LIGHT one cool light over the roller.
// Lv1 → Lv5: wider (2.5 → 3.5 half-width), 0.95 → 1.1 m high ("tall" 1.5 m at Lv5), denser spray; Lv5 second wave.
// greatTsunami 대해일 (spellId): the same roller grown up — 4.5 m half-width, 1.45 m high (2.0 m "tall" at Lv3), heavier
// spray and churn. data[2] = 2 is the BACKWASH running back toward the caster: a LOW (0.45 m), lacy sheet of foam with
// a translucent body, no spray thrown ahead, foam bubbling over its whole top and a long wet sheet behind — water
// being pulled back, not another breaking wall.
import { sculpt } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo, waveEnd } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth } from './common';

const BODY: SurfacePreset = {         // deep blue-cyan water, lighter toward the crest, softly churning
  surf: true, ramp: RAMP.water, rampLo: 0.13, rampHi: 0.73, rampGain: 1.4, intensity: 0.96, alpha: 1, dark: 1, heatV: [0.29, 1.33],
  noiseA: [5, 2.2, 0.03, -0.9], chanA: 'perlin', noiseB: [3, 1.5, -0.05, -0.5], chanB: 'worley', mix: 0.5, distort: 0.6,
  erode: [-0.02, 0.16, 0.04, 0.05], maskV: [0.0, 0.38, 0.9, 1.0], displace: [0.082, 2.5, 1.3],
};
const FOAM: SurfacePreset = {         // white water from the crest forward (alpha blend: white without bloom), lacy at its back
  surf: true, ramp: RAMP.water, rampLo: 0.86, rampHi: 1.0, rampGain: 3, intensity: 0.9, alpha: 1, dark: 1, heatV: [0.5, 1.6],
  noiseA: [10, 2.2, 0.04, -1.8], chanA: 'worley', noiseB: [6, 1.4, -0.04, -1.1], chanB: 'perlin', mix: 0.7, distort: 1.0,
  erode: [0.2, 0.3, 0.05, 0.0], maskV: [0.30, 0.52, 0.71, 0.94], displace: [0.078, 2.5, 1.3],
};

const DROP: PSpec = {
  life: [0.5, 0.85], size: [0.092, 0.168], speed: [0.5, 2.5], gravity: 11, drag: 0.3, sprite: SPR.water_droplet,
  orient: Orient.Stretch, stretch: 0.018, ramp: RAMP.water, ramp0: [0.84, 0.95], ramp1: 0.7, intensity: [1.4, 2.1], fadeOut: 0.6, ground: true, priority: 2,
};
const MIST: PSpec = {
  blend: 'alpha', life: [0.6, 1.0], size: [0.9, 1.6], sizeEnd: 2.1, speed: [0.2, 0.8], drag: 2.2, gravity: -0.4, sprite: SPRG.smoke, spin: [0.2, 0.7],
  ramp: RAMP.water, ramp0: 0.86, ramp1: 0.68, rampTex: 0.4, intensity: 1.0, alpha: [0.16, 0.26], additive: 0.35, fadeIn: 0.1, fadeOut: 0.45, priority: 2,
};
const FOAM_POP: PSpec = {            // churning white water at the foot of the face
  blend: 'alpha', life: [0.3, 0.5], size: [0.5, 0.9], sizeEnd: 1.6, speed: [0.3, 1.2], drag: 2, sprite: SPRG.smoke, spin: [0.5, 1.5],
  ramp: RAMP.water, ramp0: 0.95, ramp1: 0.85, rampTex: 0.3, intensity: 1.1, alpha: [0.35, 0.55], additive: 0.4, fadeIn: 0.08, fadeOut: 0.4, priority: 2,
};
const CHURN: PSpec = {               // white water tumbling over the crest: softens the roller's silhouette
  blend: 'alpha', life: [0.3, 0.5], size: [0.43, 0.77], sizeEnd: 1.0, speed: [0.3, 1.0], drag: 1.5, gravity: 2, sprite: SPRG.smoke, spin: [0.6, 2.2],
  ramp: RAMP.water, ramp0: [0.93, 1.0], ramp1: 0.82, rampTex: 0.35, intensity: 0.85, alpha: [0.44, 0.69], additive: 0.1, fadeIn: 0.06, fadeOut: 0.45, priority: 1,
};
const SPLASH_DROP: PSpec = { ...DROP, life: [0.6, 1.0], size: [0.1, 0.18], speed: [3, 7], priority: 1 };
const CRASH_MIST: PSpec = { ...MIST, life: [0.8, 1.3], size: [1.2, 2.0], speed: [1, 3], alpha: [0.2, 0.3], priority: 1 };
const CRASH_RING: PSpec = {
  life: [0.4, 0.5], size: [1, 1], sizeEnd: 3, sprite: SPR.shockwave_thick, orient: Orient.Ground,
  ramp: RAMP.water, ramp0: 0.88, ramp1: 0.7, intensity: 1.1, fadeIn: 0.02, fadeOut: 0.3, priority: 1,
};

// backwash: a low, lacy sheet of foam (the foam covers the whole top; the body is thin and translucent)
const BW_BODY: SurfacePreset = {
  ...BODY, rampLo: 0.25, rampHi: 0.8, alpha: 0.7, erode: [0.12, 0.3, 0.05, 0.05], noiseA: [6, 3, 0.05, -1.4], noiseB: [4, 2, -0.05, -0.8],
};
const BW_FOAM: SurfacePreset = {
  ...FOAM, rampLo: 0.84, intensity: 0.85, noiseA: [14, 3, 0.05, -1.6], noiseB: [8, 2, -0.05, -1.0], erode: [0.3, 0.28, 0.05, 0.0],
  maskV: [0.05, 0.3, 0.95, 1.0],
};

const STREAK: PSpec = {            // water streaks racing ahead along the travel direction
  life: [0.25, 0.4], size: [0.1, 0.18], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.water, ramp0: [0.86, 0.95], ramp1: 0.75, intensity: [1.3, 1.9], fadeIn: 0.1, fadeOut: 0.5, priority: 2,
};

const FOAM_N = 16, WET_N = 10, SHEET_N = 8;


export class TidalWaveVisual extends EntityVisual {
  private body!: MeshFx; private foam!: MeshFx;
  private line!: Ribbon; private sheet!: Ribbon; private glow!: Decal; private lamp!: VLight;
  private wet: Ribbon | null = null; private sheen: Ribbon | null = null;
  private H = 1.6; private lv = 0; private crash = -1; private ox = 0; private oz = 0;
  /** 0 tidalWave · 1 greatTsunami wall · 2 greatTsunami backwash */
  private mode = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.5;
    const great = s.spellId === 'greatTsunami';
    this.mode = great ? (s.dataLen > 2 && s.data[2] > 1.5 ? 2 : 1) : 0;
    this.lv = great ? 1 : clamp01((s.level - 1) / 4);
    this.H = this.mode === 2 ? 0.86 : this.mode === 1 ? 3.65 : 0.92 + 0.1 * (s.level - 1);
    this.crash = -1;
    const bw = this.mode === 2;
    const d0 = s.dataLen > 0 ? s.data[0] : 1;
    this.ox = s.x - s.dx * d0; this.oz = s.z - s.dz * d0;
    const breaker = great && !bw ? sculpt(Geo.wave(72, 36), 'tsunami') : Geo.wave(56, 32);
    this.body = this.mesh(breaker, bw ? BW_BODY : BODY, 'alpha');
    this.foam = this.mesh(breaker, bw ? BW_FOAM : FOAM, 'alpha', 1);
    this.body.seed = this.rng.next() * 10; this.foam.seed = this.rng.next() * 10;
    this.foam.mesh.renderOrder = 22;                                       // white water over the body
    // 물결 양 끝의 폭은 아래의 waveEnd 곡선에 맞춘다.
    const L = this.line = this.ribbon(1);
    L.facing = Facing.Ground; L.tex = RibbonTex.Wind; L.noise = 0.95; L.scroll = 4; L.uvScale = 1.4; L.seed = this.rng.next();
    L.halo = [0.3, 0.6, 0.75]; L.core = [0.5, 0.75, 0.85]; L.coreWidth = 0.15; L.width = 0.38;
    const sh = this.sheet = this.ribbon(2, 'alpha');
    sh.facing = Facing.Ground; sh.tex = RibbonTex.Flame; sh.noise = 0.3; sh.scroll = -1.5; sh.uvScale = 0.5; sh.seed = this.rng.next();
    sh.halo = [0.02, 0.09, 0.14]; sh.core = [0.03, 0.13, 0.2]; sh.coreWidth = 0.5; sh.taper0 = 1; sh.taper1 = 0.45;
    if (bw) { sh.halo = [0.008, 0.035, 0.06]; sh.core = [0.012, 0.05, 0.085]; sh.taper1 = 0.7; }   // backwash: a darker wet band behind the foam
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.06, 0.32, 0.5]; this.glow.fadeIn = 0.1;
    this.lamp = this.light(s.x, s.y + this.H, s.z, 0.35, 0.75, 1.0, 16 + 10 * this.lv, s.radius * 2 + 4, 0.1, 2);
    // wet sheen: NOT tracked by the layer owner, so it outlives the wave and dries out on its own (onEnd → fadeAway)
    const sys = this.sys;
    const w = this.wet = sys.ribbons.alloc(2, 'alpha');
    w.spawn = sys.time; w.facing = Facing.Ground; w.tex = RibbonTex.Flame; w.noise = 0.3; w.scroll = 0; w.uvScale = 0.35; w.seed = this.rng.next();
    w.halo = [0.02, 0.05, 0.065]; w.alpha = 0.45; w.coreWidth = 0; w.fadeIn = 0.15;
    const g = this.sheen = sys.ribbons.alloc(3, 'add');
    g.spawn = sys.time; g.facing = Facing.Ground; g.tex = RibbonTex.Flame; g.noise = 0.9; g.scroll = 0.25; g.uvScale = 0.6; g.seed = this.rng.next();
    g.halo = [0.035, 0.12, 0.16]; g.alpha = 1; g.coreWidth = 0; g.fadeIn = 0.15;
    // launch splash at the wall's start (the backwash starts in the crash of its wall: no splash of its own)
    if (!bw) {
      const P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z);
      em.groundY = gy; em.vx = s.dx * 4; em.vz = s.dz * 4; em.vy = 2;
      P.line(SPLASH_DROP, (14 + 10 * this.lv) * (this.mode ? 1.4 : 1), em.at(s.x - s.dz * s.radius, gy + 0.3, s.z + s.dx * s.radius), s.x + s.dz * s.radius, gy + 0.3, s.z - s.dx * s.radius);
      em.vx = em.vy = em.vz = 0;
    }
    this.pose(s, 0, 1);
  }

  protected onUpdate(s: FxState, dt: number): void {
    const moving = s.dataLen > 1 ? s.data[0] < s.data[1] - 0.05 : true;
    if (!moving && this.crash < 0) { this.crash = 0; this.crashBurst(s); }
    if (this.crash >= 0) this.crash += dt;
    this.pose(s, dt, 1);
  }

  /** Place every layer. `live` 1 → 0 during the end phase (collapse). */
  private pose(s: FxState, dt: number, live: number): void {
    const sys = this.sys, R = s.radius, Ld = Math.max(0.8, s.length), lv = this.lv;
    const dx = s.dx, dz = s.dz, px = dz, pz = -dx;
    const gy = sys.ground(s.x, s.z);
    const rise = easeOut(this.age / 0.18);
    const col = this.crash >= 0 ? smooth(0, 0.2, this.crash) : 0;          // 0 travelling → 1 slumped at the end
    const sink = (1 - 0.5 * col) * (0.3 + 0.7 * rise) * (0.1 + 0.9 * live);
    const crest = this.mode === 1 ? 0.68 + 0.32 * smooth(0, 0.9, s.age) : 1;
    const h = this.H * sink * crest, depth = Ld * (1 + 0.5 * col + 0.5 * (1 - live));
    const pw = clamp01(s.power + (this.crash >= 0 ? 0.6 : 0)) * live;
    const yaw = Math.atan2(dx, dz);
    this.body.mesh.position.set(s.x, gy, s.z); this.body.mesh.rotation.set(0, yaw, 0);
    this.foam.mesh.position.set(s.x, gy, s.z); this.foam.mesh.rotation.set(0, yaw, 0);
    this.body.mesh.scale.set(2 * R, h, depth);
    this.foam.mesh.scale.set(2 * R * 1.004, h * 1.02, depth * 1.01);
    const bw = this.mode === 2;
    this.body.alpha = (bw ? 0.56 : 0.77) * pw; this.foam.alpha = pw * (1 - 0.3 * col);
    this.body.erode = (bw ? 0.12 : -0.02) + 0.6 * (1 - live) + 0.15 * col; this.foam.erode = (bw ? 0.3 : 0.2) + 0.6 * (1 - live) + 0.1 * col;
    const fz = 0.5 * depth, cz0 = 0.3 * depth;                             // front foot, crest (Geo.wave profile)
    if (!this.ending) {
      // foam line racing on the ground just ahead of the front foot (follows the crescent bow)
      const L = this.line;
      for (let i = 0; i < FOAM_N; i++) {
        const u = (i / (FOAM_N - 1)) * 2 - 1, bow = -0.28 * u * u * depth, ax = u * R, hk = waveEnd(u);
        const lz = fz * (0.15 + 0.85 * hk) + bow + 0.4;     // just ahead of the front foot
        const x = s.x + px * ax + dx * lz, z = s.z + pz * ax + dz * lz;
        L.setPoint(i, x, sys.ground(x, z) + 0.04, z); L.pw[i] = 0.3 + 0.7 * hk;
      }
      L.n = FOAM_N; L.alpha = (bw ? 1 : 0.8) * pw; L.width = (bw ? 0.6 : 0.4) + 0.3 * col; L.commit();
      // thinning sheet of water dragged behind the wall
      const sh = this.sheet, back = -0.5 * depth, tail = Math.min((bw ? 6 : 3.5) + lv, Math.max(0.5, (s.dataLen > 0 ? s.data[0] : 1) - depth));
      for (let i = 0; i < SHEET_N; i++) {
        const t = i / (SHEET_N - 1), d = back + 0.2 - tail * t;
        const x = s.x + dx * d, z = s.z + dz * d;
        sh.setPoint(i, x, sys.ground(x, z) + 0.03, z);
      }
      sh.n = SHEET_N; sh.width = R * 0.9; sh.alpha = (bw ? 0.95 : 0.6) * pw; sh.commit();
    }
    // wet trail: from the start to the back of the sheet
    const back = (s.dataLen > 0 ? s.data[0] : 1) - depth * 0.45;
    if (back > 0.3) {
      for (let k = 0; k < 2; k++) {
        const r = k === 0 ? this.wet : this.sheen; if (!r) continue;
        for (let i = 0; i < WET_N; i++) {
          const t = i / (WET_N - 1), d = 0.2 + (back - 0.2) * t;
          const x = this.ox + dx * d, z = this.oz + dz * d;
          r.setPoint(i, x, sys.ground(x, z) + 0.03, z);
        }
        r.n = WET_N; r.width = R * (k === 0 ? 0.92 : 0.8); r.taper0 = 0.55; r.taper1 = 1; r.commit();
      }
    }
    const g = this.glow; g.x = s.x + dx * 0.2 * depth; g.z = s.z + dz * 0.2 * depth; g.hx = R * 1.05; g.hz = depth * 1.4; g.rot = Math.atan2(-dx, dz);
    g.alpha = (bw ? 0.25 : 0.5) * pw; g.commit();
    this.lamp.set(s.x + dx * 0.4 * depth, gy + h * 0.9, s.z + dz * 0.4 * depth); this.lamp.intensity = (16 + 10 * lv) * pw;
    // ---- particles (rates per second)
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    const P = sys.particles, em = this.em, sp = 11 + 2 * lv;
    const moveK = this.crash >= 0 ? 0.25 : 1;
    em.groundY = gy;
    const rr = R * 0.88, ch = h * 0.95;
    if (bw) { this.backwashFx(s, dt, h, depth, moveK); return; }
    const big = this.mode === 1 ? 0.75 : 1;                 // the great wall is wider: per-metre rates a little lower
    // spray thrown FORWARD off the crest
    em.vx = dx * sp * 1.05; em.vy = 2.2 + lv; em.vz = dz * sp * 1.05;
    em.at(s.x - px * rr + dx * cz0, gy + ch, s.z - pz * rr + dz * cz0);
    P.line(DROP, (40 + 30 * lv) * R * dt * moveK * big, em, s.x + px * rr + dx * cz0, gy + ch, s.z + pz * rr + dz * cz0);
    // streaks racing ahead along the travel direction (crest and foot)
    em.vx = dx * sp * 1.25; em.vy = 0; em.vz = dz * sp * 1.25;
    P.line(STREAK, (16 + 10 * lv) * R * dt * moveK, em, s.x + px * rr + dx * cz0, gy + ch, s.z + pz * rr + dz * cz0);
    em.at(s.x - px * rr + dx * fz, gy + 0.15, s.z - pz * rr + dz * fz);
    P.line(STREAK, (10 + 6 * lv) * R * dt * moveK, em, s.x + px * rr + dx * fz, gy + 0.15, s.z + pz * rr + dz * fz);
    // mist over the crest, churn at the foot of the curtain
    em.vx = dx * sp * 0.7; em.vy = 0.5; em.vz = dz * sp * 0.7;
    em.at(s.x - px * rr + dx * cz0, gy + ch, s.z - pz * rr + dz * cz0);
    P.line(MIST, (5 + 4 * lv) * R * dt * moveK, em, s.x + px * rr + dx * cz0, gy + ch, s.z + pz * rr + dz * cz0);
    em.vx = dx * sp * 0.85; em.vy = 0; em.vz = dz * sp * 0.85;
    em.at(s.x - px * rr + dx * fz, gy + 0.2, s.z - pz * rr + dz * fz);
    P.line(FOAM_POP, 8 * R * dt * moveK, em, s.x + px * rr + dx * fz, gy + 0.2, s.z + pz * rr + dz * fz);
    // 뒤쪽으로 부서지는 두 번째 포말은 진행 방향과 반대로 흩어진다.
    const wake = -depth*0.27;
    em.vx = dx*sp*0.32; em.vz = dz*sp*0.32; em.vy = 0.44;
    em.at(s.x-px*rr+dx*wake, gy+0.12, s.z-pz*rr+dz*wake);
    P.line(FOAM_POP, 6*R*dt*moveK, em, s.x+px*rr+dx*wake, gy+0.12, s.z+pz*rr+dz*wake);
    // white water tumbling over the crest (moves with the wall), heavier at the two ends where the roller breaks up
    const cr = (0.31 + 0.1 * lv) * depth;
    em.vx = dx * sp * 0.95; em.vy = 0.6; em.vz = dz * sp * 0.95;
    em.at(s.x - px * rr + dx * cr, gy + h * 0.93, s.z - pz * rr + dz * cr);
    P.line(CHURN, (20 + 6 * lv) * R * dt * moveK * big, em, s.x + px * rr + dx * cr, gy + h * 0.93, s.z + pz * rr + dz * cr);
    for (let k = -1; k <= 1; k += 2) {
      const ex = R * 0.92 * k, ez = cr - 0.35 * depth;
      em.at(s.x + px * ex + dx * ez, gy + h * 0.45, s.z + pz * ex + dz * ez);
      P.point(CHURN, 7 * dt * moveK, em);
    }
    em.vx = em.vy = em.vz = 0;
  }

  /** Backwash particles: foam fizzing over the whole low sheet, water sliding along the ground (no spray thrown ahead). */
  private backwashFx(s: FxState, dt: number, h: number, depth: number, moveK: number): void {
    const sys = this.sys, P = sys.particles, em = this.em, R = s.radius, dx = s.dx, dz = s.dz, px = dz, pz = -dx;
    const gy = sys.ground(s.x, s.z), rr = R * 0.85, sp = 13;
    // foam fizz over the top, carried along at the sheet's speed
    for (let k = 0; k < 2; k++) {
      const oz = (k === 0 ? 0.25 : -0.15) * depth;
      em.vx = dx * sp * 0.9; em.vy = 0.2; em.vz = dz * sp * 0.9;
      em.at(s.x - px * rr + dx * oz, gy + h * 0.8, s.z - pz * rr + dz * oz);
      P.line(FOAM_POP, 7 * R * dt * moveK, em, s.x + px * rr + dx * oz, gy + h * 0.8, s.z + pz * rr + dz * oz);
    }
    // the leading foam line: a dense band of white (alpha) foam right at the front edge — reads on bright ground
    const fz = 0.5 * depth;
    em.vx = dx * sp; em.vy = 0.3; em.vz = dz * sp;
    em.at(s.x - px * rr + dx * fz, gy + 0.15, s.z - pz * rr + dz * fz);
    P.line(FOAM_POP, 16 * R * dt * moveK, em, s.x + px * rr + dx * fz, gy + 0.15, s.z + pz * rr + dz * fz);
    // water sliding over the ground at the front edge and dragging behind
    em.vx = dx * sp * 1.1; em.vy = 0; em.vz = dz * sp * 1.1;
    em.at(s.x - px * rr + dx * fz, gy + 0.1, s.z - pz * rr + dz * fz);
    P.line(STREAK, 12 * R * dt * moveK, em, s.x + px * rr + dx * fz, gy + 0.1, s.z + pz * rr + dz * fz);
    em.vx = dx * sp * 0.5; em.vz = dz * sp * 0.5;
    em.at(s.x - px * rr - dx * fz, gy + 0.1, s.z - pz * rr - dz * fz);
    P.line(STREAK, 8 * R * dt * moveK, em, s.x + px * rr - dx * fz, gy + 0.1, s.z + pz * rr - dz * fz);
    em.vx = em.vy = em.vz = 0;
  }

  /** The wall reaches its end: it slams down and throws a sheet of spray forward. */
  private crashBurst(s: FxState): void {
    if (this.mode === 2) return;                                // the backwash just runs out
    const sys = this.sys, P = sys.particles, em = this.em, R = s.radius, dx = s.dx, dz = s.dz, px = dz, pz = -dx;
    const gy = sys.ground(s.x, s.z), fz = 0.5 * s.length;
    em.groundY = gy; em.vx = dx * 6; em.vy = 3.5; em.vz = dz * 6;
    em.at(s.x - px * R + dx * fz, gy + 0.6, s.z - pz * R + dz * fz);
    P.line(SPLASH_DROP, 20 + 14 * R, em, s.x + px * R + dx * fz, gy + 0.6, s.z + pz * R + dz * fz);
    em.vx = dx * 3; em.vy = 1; em.vz = dz * 3;
    P.line(CRASH_MIST, 4 + 2 * R, em, s.x + px * R + dx * fz, gy + 0.6, s.z + pz * R + dz * fz);
    em.vx = em.vy = em.vz = 0;
    for (let k = -1; k <= 1; k++) { em.at(s.x + px * R * 0.6 * k + dx * fz, gy + 0.06, s.z + pz * R * 0.6 * k + dz * fz); em.size = R * 0.6; P.point(CRASH_RING, 1, em); }
    em.size = 1;
    sys.lights.pulse(s.x, gy + 1.2, s.z, 0.35, 0.75, 1, 20 + 10 * this.lv, R * 2 + 3, 0.02, 0.05, 0.35, 2);
  }

  protected override onEnd(s: FxState): void {
    const now = this.sys.time;
    this.wet?.fadeAway(now, 1.8); this.sheen?.fadeAway(now, 1.0);
    this.wet = this.sheen = null;
    if (this.crash < 0) { this.crash = 0; this.crashBurst(s); }
    this.line.fadeAway(now, 0.3); this.sheet.fadeAway(now, 0.45);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void {
    this.crash += dt;
    this.pose(s, dt, 1 - easeOut(t));
  }
  override release(): void {
    // abnormal release (scene reset) — the untracked wet ribbons are cleared with the pool; drop the handles
    this.wet = this.sheen = null;
    super.release();
  }
}

export function registerTidalWave(sys: VfxSystem): void {
  sys.register('tidalWave', () => new TidalWaveVisual());
  sys.on('burst', 'tsunamiBreak', (s, ev) => {
    if (ev.t !== 'burst') return;
    const dx = ev.dx ?? 0, dz = ev.dz ?? 1, r = ev.radius;
    const spray = new Emitter().at(ev.x - dz*r, ev.y + 1, ev.z + dx*r);
    spray.vy = 6; spray.vx = -dx * 4; spray.vz = -dz * 4; spray.groundY = ev.y;
    s.particles.line(SPLASH_DROP, 65, spray, ev.x + dz*r, ev.y + 1, ev.z - dx*r);
    s.particles.line(CRASH_MIST, 23, spray, ev.x + dz*r, ev.y, ev.z - dx*r);
  });
}

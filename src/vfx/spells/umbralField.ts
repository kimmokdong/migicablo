// 저주의 장 umbralField (casting model v2: channel × point). FxEntity 'umbralField': x,z = field centre (follows the
// cursor at ≤ 9–10 m/s), radius = hit radius, phase 1 active / 2 ending, data[1] = 1 for the Lv5 second field centred
// on the player; power envelope (0.25 s in, 0.15 s out). life = Infinity while held.
// Look: a pool of darkness on the ground that stays readable on dark ground because of its violet rim light.
// Layers: GROUND soft dark pool (alpha) + violet glow ring exactly at the radius + slowly turning sigil ·
// MESH dark swirl disc (alpha, spiral noise drawn inward) + thin violet tendrils (additive) turning the other way ·
// PARTICLES dark wisps rising, violet motes spiralling inward · LIGHT a dim violet light ·
// DRAIN thin wisps of life drawn out of each enemy the field hits (dark hit events inside a live field) and arcing
// into the player. A sustained effect: kept dim, the ground and the player stay readable through it.
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import { RibbonTex } from '../core/ribbons';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import type { SimEvent } from '../../sim/api';
import { hit as defaultHit } from './generic';
import { clamp01, smooth } from './common';

const SWIRL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.02, rampHi: 0.32, rampGain: 1.4, intensity: 0.9, dark: 0.92, alpha: 0.75,
  noiseA: [5, 1.0, 0, 0.3], chanA: 'perlin', noiseB: [3, 0.8, 0.03, 0.16], chanB: 'swirl', mix: 0.45, twist: 0.45, distort: 0.35,
  erode: [0.3, 0.3, 0.06, 0.25], maskV: [0.02, 0.3, 0.86, 1.0],
};
const TENDRIL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.62, rampHi: 0.86, rampGain: 1.8, intensity: 0.85,
  noiseA: [6, 0.9, 0, 0.45], chanA: 'ridged', noiseB: [3, 0.8, -0.05, 0.25], chanB: 'perlin', mix: 0.5, twist: 0.7, distort: 0.3,
  erode: [0.4, 0.16, 0.04, 0.2], maskV: [0.25, 0.6, 0.93, 1.0],
};

const WISP: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [0.6, 1.1], sizeEnd: 1.6, speed: [0.4, 0.9], drag: 0.6, sprite: SPR.smoke_wisp, spin: [0.3, 1],
  ramp: RAMP.dark, ramp0: 0.12, ramp1: 0.04, rampTex: 0.5, intensity: 1, alpha: [0.35, 0.55], turb: 0.2, fadeIn: 0.2, fadeOut: 0.5, priority: 2,
};
const MOTE_IN: PSpec = {
  life: [1.0, 1.4], size: [0.06, 0.1], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.dark, ramp0: [0.78, 0.88], ramp1: 0.65, intensity: [1.8, 2.8], fadeIn: 0.15, fadeOut: 0.7, priority: 2,
};
// drain: a short stream of streaks along one ballistic arc enemy → player (same p0 / v0, staggered by `delay`)
const DRAIN_T = 0.55, DRAIN_G = 9;
const DRAIN: PSpec = {
  life: [DRAIN_T, DRAIN_T], size: [0.12, 0.18], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.22, gravity: DRAIN_G,
  ramp: RAMP.dark, ramp0: [0.8, 0.86], ramp1: 0.93, intensity: [2.4, 3.2], fadeIn: 0.12, fadeOut: 0.75, delay: [0, 0.16], priority: 2,
};
const DRAIN_SMOKE: PSpec = {
  blend: 'alpha', life: [DRAIN_T, DRAIN_T], size: [0.5, 0.7], sizeEnd: 0.4, sprite: SPR.smoke_wisp, spin: [2, 4], gravity: DRAIN_G,
  ramp: RAMP.dark, ramp0: 0.2, ramp1: 0.5, rampTex: 0.4, intensity: 1, alpha: 0.6, fadeIn: 0.2, fadeOut: 0.6, delay: [0, 0.05], priority: 3,
};
const SINK: PSpec = {           // the player end of the drain: a small violet pulse at the chest
  life: [0.18, 0.24], size: [0.5, 0.6], sizeEnd: 0.4, sprite: SPR.glow_soft, ramp: RAMP.dark, ramp0: 0.84, ramp1: 0.75, intensity: 0.7,
  fadeIn: 0.3, delay: [DRAIN_T * 0.85, DRAIN_T * 0.95], priority: 3,
};

const DRAIN_HALO: [number, number, number] = [0.42, 0.1, 0.9], DRAIN_CORE: [number, number, number] = [0.75, 0.3, 1.1];
const TETHER_N = 12;

/** live fields, for the drain hook */
const LIVE: UmbralFieldVisual[] = [];

export class UmbralFieldVisual extends EntityVisual {
  private pool!: Decal; private rim!: Decal; private sigil!: Decal;
  private swirl!: MeshFx; private tendril!: MeshFx; private lamp!: VLight;
  private second = false; private fade = 1; private rotA = 0; private rotB = 0;
  cx = 0; cz = 0; R = 1; act = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.35;
    this.second = s.dataLen > 1 && s.data[1] > 0.5;
    this.fade = 1; this.rotA = this.rng.next() * 6; this.rotB = this.rng.next() * 6;
    this.pool = this.decal(DecalType.Shadow); this.pool.color = [0.012, 0.0, 0.025];
    this.rim = this.decal(DecalType.GlowRing); this.rim.p2 = 0.05; this.rim.color = [0.62, 0.2, 1.25];
    this.sigil = this.decal(DecalType.Sigil); this.sigil.cell = 2; this.sigil.color = [0.55, 0.16, 1.0]; this.sigil.color2 = [0.09, 0.02, 0.16];
    this.sigil.spin = -0.22; this.sigil.p3 = 2; this.sigil.p0 = 0; this.sigil.seed = this.rng.next();
    this.swirl = this.mesh(Geo.disc(48, 8), SWIRL, 'alpha');
    this.tendril = this.mesh(Geo.disc(48, 8), TENDRIL, 'add', 2);
    this.swirl.seed = this.rng.next() * 10; this.tendril.seed = this.rng.next() * 10;
    this.lamp = this.light(s.x, s.y + 1, s.z, 0.55, 0.2, 1, 0, s.radius * 2, 0.2, 2);
    LIVE.push(this);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }

  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, gy = sys.ground(s.x, s.z);
    const pw = clamp01(s.power) * this.fade, k2 = this.second ? 0.7 : 1;
    this.cx = s.x; this.cz = s.z; this.R = R; this.act = pw;
    const p = this.pool, r = this.rim, g = this.sigil;
    p.x = r.x = g.x = s.x; p.z = r.z = g.z = s.z;
    p.size(R * 1.15); p.alpha = 0.95 * pw * k2; p.commit();
    r.size(R); r.alpha = (0.7 + 0.15 * Math.sin(this.age * 2.3)) * pw; r.commit();
    g.size(R * 0.94); g.p0 = Math.min(1, this.age / 0.45); g.alpha = 0.45 * pw * k2; g.commit();
    this.rotA += dt * 0.35; this.rotB -= dt * 0.6;
    this.swirl.mesh.position.set(s.x, gy + 0.06, s.z); this.swirl.mesh.scale.set(R * 0.98, 1, R * 0.98); this.swirl.mesh.rotation.set(0, this.rotA, 0);
    this.tendril.mesh.position.set(s.x, gy + 0.09, s.z); this.tendril.mesh.scale.set(R, 1, R); this.tendril.mesh.rotation.set(0, this.rotB, 0);
    this.swirl.alpha = 0.75 * pw * k2; this.tendril.alpha = pw;
    this.lamp.set(s.x, gy + 1.2, s.z); this.lamp.intensity = 9 * pw * k2;
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.at(s.x, gy + 0.1, s.z);
    P.disc(WISP, (3 + R * 1.6) * dt * pw * k2, em, R * 0.85);
    em.at(s.x, gy + 0.15, s.z);
    P.orbit(MOTE_IN, (6 + R * 3) * dt * pw, em, R * 0.85, R * 1.0, [1.0, 1.8], [-R * 0.75, -R * 0.6], [0.05, 0.3], 0, 0.5);
  }

  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - smooth(0, 1, t); this.pose(s, dt); }
  override release(): void {
    const i = LIVE.indexOf(this); if (i >= 0) { LIVE[i] = LIVE[LIVE.length - 1]; LIVE.pop(); }
    super.release();
  }
}

const em = new Emitter();
/** Dark hits inside a live field draw a wisp of life from the enemy to the player. */
function darkHit(sys: VfxSystem, ev: Extract<SimEvent, { t: 'hit' }>): void {
  defaultHit(sys, ev);
  if (LIVE.length === 0) return;
  const f = sys.focus;
  const fdx = ev.x - f.x, fdz = ev.z - f.z;
  if (fdx * fdx + fdz * fdz < 2.2) return;                   // touching the player: nothing to draw
  for (let i = 0; i < LIVE.length; i++) {
    const v = LIVE[i]; if (v.ending || v.act < 0.3) continue;
    const dx = ev.x - v.cx, dz = ev.z - v.cz;
    if (dx * dx + dz * dz > (v.R + 0.6) * (v.R + 0.6)) continue;
    if (sys.rng.next() > 0.55) return;                          // a few wisps, not one per tick per enemy
    const P = sys.particles, T = DRAIN_T * (0.85 + sys.rng.next() * 0.3);
    const x0 = ev.x, y0 = ev.y + 0.2, z0 = ev.z, x1 = f.x, y1 = f.y + 1.1, z1 = f.z;
    // a thin tether of life that flows from the enemy into the player (ribbon, auto-freed when its life ends)
    const r = sys.ribbons.alloc(2, 'add');
    if (r.slot >= 0) {
      r.play(sys.time, 0.5, 0.06, 0.32);
      r.tex = RibbonTex.Plain; r.noise = 0.85; r.scroll = 5; r.uvScale = 0.9; r.seed = sys.rng.next();
      r.halo = DRAIN_HALO; r.core = DRAIN_CORE; r.coreWidth = 0.3; r.width = 0.09; r.taper0 = 1; r.taper1 = 0.3;
      const len = Math.hypot(x1 - x0, z1 - z0) || 1, sx = -(z1 - z0) / len, sz = (x1 - x0) / len, side = sys.rng.sym(0.25 * len), up = 0.6 + 0.08 * len;
      for (let i = 0; i < TETHER_N; i++) {               // point 0 = player end (the texture flows toward point 0)
        const t = 1 - i / (TETHER_N - 1), b = Math.sin(Math.PI * t);
        r.setPoint(i, x0 + (x1 - x0) * t + sx * side * b, y0 + (y1 - y0) * t + up * b, z0 + (z1 - z0) * t + sz * side * b);
      }
      r.n = TETHER_N; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.life = T / DRAIN_T;
    const vx = (x1 - x0) / T, vz = (z1 - z0) / T, vy = (y1 - y0) / T + 0.5 * DRAIN_G * T;
    em.at(x0, y0, z0);
    for (let k = 0; k < 3; k++) P.spawn(DRAIN, em, x0, y0, z0, vx, vy, vz);
    P.spawn(DRAIN_SMOKE, em, x0, y0, z0, vx, vy, vz);
    em.life = 1; em.at(x1, y1, z1); P.point(SINK, 1, em);
    return;
  }
}

export function registerUmbralField(sys: VfxSystem): void {
  sys.register('umbralField', () => new UmbralFieldVisual());
  sys.on('hit', 'dark', darkHit);
}

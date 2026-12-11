// Seal objective (`sealField`, FX_CONTRACT §4.5): one entity per seal POI, radius 9, power = channel progress 0..1 (25 s),
// phase 0 idle · 1 channelling · 2 paused · 3 completed. Four states that must be told apart at a glance in a fight:
//   idle      — a calm gold boundary ring (alpha band + thin core) breathing slowly, a slim slow-pulsing beacon column
//               on the device: "something to activate here".
//   channel   — the ring dims to a track and a bright amber PROGRESS ARC sweeps clockwise from north in proportion to
//               power, with a hot spark at its head; motes flow from the lit arc into the device; the device column grows
//               (height + brightness follow progress). Readable without the HUD.
//   paused    — the arc stays where it stopped but goes cold steel-blue and pulses slowly; flow and head spark stop; the
//               column dims to the same cold colour: "interrupted, come back".
//   done      — `sealComplete` burst (gold shock rings, ring shards flung outward, rising light, flash); afterwards the
//               ring is gone and only a small steady pale-teal glow + short soft column remain at the device: spent,
//               never mistaken for idle (gold) or paused (blue arc).
import { EntityVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, TAU } from './common';

type C3 = [number, number, number];
const em = new Emitter();
const RN = 48;                       // ring points (closed loop: last = first)
const A0 = -Math.PI / 2;             // arc starts at "north" (−z) and runs clockwise seen from above

// colour targets per state (lerped, so state changes never pop)
const IDLE_H: C3 = [0.95, 0.62, 0.12], IDLE_C: C3 = [1.35, 1.1, 0.55];
const TRACK_H: C3 = [0.32, 0.22, 0.1], TRACK_C: C3 = [0.55, 0.45, 0.3];
const ARC_H: C3 = [1.1, 0.45, 0.0], ARC_C: C3 = [1.7, 1.35, 0.6];
const COLD_H: C3 = [0.22, 0.32, 0.48], COLD_C: C3 = [0.62, 0.72, 0.88];
const DONE_C: C3 = [0.6, 1.1, 1.0];

const FLOW: PSpec = { life: [0.8, 1.0], size: [0.35, 0.55], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.06, ramp: RAMP.light, ramp0: [0.82, 0.95], ramp1: 0.7, intensity: [1.5, 1.9], fadeIn: 0.15, fadeOut: 0.3, priority: 2 };
const HEAD: PSpec = { life: [0.25, 0.4], size: [0.08, 0.14], speed: [1, 3], gravity: -1, drag: 1.5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.light, ramp0: [0.88, 1], ramp1: 0.75, intensity: [2, 2.6], fadeOut: 0.6, priority: 2 };
const HEAD_GLOW: PSpec = { life: [0.08, 0.1], size: [1.3, 1.5], sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.92, ramp1: 0.9, intensity: [1.6, 1.6], fadeIn: 0.02, fadeOut: 0.5, priority: 1 };
const RISE: PSpec = { life: [0.9, 1.4], size: [0.08, 0.14], speed: [1.5, 3], gravity: -2, sprite: SPR.glow_tight, ramp: RAMP.light, ramp0: [0.85, 0.98], ramp1: 0.7, intensity: [1.6, 2], fadeOut: 0.5, priority: 2 };
const SHARD: PSpec = { life: [0.6, 1.0], size: [0.18, 0.3], speed: [5, 9], gravity: 9, drag: 0.6, sprite: SPRG.crescent, spin: [4, 9], ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.6, 2.1], fadeOut: 0.5, ground: true, priority: 1 };
const FLASH: PSpec = { life: [0.3, 0.35], size: [7, 8], sizeEnd: 3, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 1, ramp1: 0.9, intensity: [2.2, 2.4], fadeIn: 0.03, priority: 0 };
const DONE_MOTE: PSpec = { life: [1.4, 2.0], size: [0.06, 0.1], speed: [0.2, 0.5], gravity: -0.6, sprite: SPR.glow_tight, ramp: RAMP.ice, ramp0: [0.75, 0.9], ramp1: 0.6, intensity: [1.2, 1.5], turb: 0.3, fadeIn: 0.3, fadeOut: 0.5, priority: 3 };

function lerp3(o: C3, t: C3, k: number): void { o[0] += (t[0] - o[0]) * k; o[1] += (t[1] - o[1]) * k; o[2] += (t[2] - o[2]) * k; }
function ringSetup(r: Ribbon, seed: number): void { r.facing = Facing.Ground; r.tex = RibbonTex.Wind; r.noise = 0.35; r.scroll = 1.2; r.uvScale = 0.25; r.seed = seed; r.taper0 = r.taper1 = 1; }

class SealFieldVisual extends EntityVisual {
  private track!: Ribbon; private trackC!: Ribbon; private arc!: Ribbon; private arcC!: Ribbon; private col!: Ribbon; private colA!: Ribbon;
  private base!: Decal; private lamp!: VLight;
  // live colours (own arrays: ribbons keep references)
  private tH: C3 = [0, 0, 0]; private tC: C3 = [0, 0, 0]; private aH: C3 = [0, 0, 0]; private aC: C3 = [0, 0, 0]; private cH: C3 = [0, 0, 0]; private cC: C3 = [0, 0, 0];
  private doneT = -1; private shown = 0; private colH = 0; private gy = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.doneT = s.phase === 3 ? 99 : -1; this.shown = clamp01(s.power); this.colH = 0;
    this.gy = this.sys.ground(s.x, s.z);
    this.tH[0] = IDLE_H[0]; this.tH[1] = IDLE_H[1]; this.tH[2] = IDLE_H[2]; this.tC[0] = IDLE_C[0]; this.tC[1] = IDLE_C[1]; this.tC[2] = IDLE_C[2];
    this.aH[0] = ARC_H[0]; this.aH[1] = ARC_H[1]; this.aH[2] = ARC_H[2]; this.aC[0] = ARC_C[0]; this.aC[1] = ARC_C[1]; this.aC[2] = ARC_C[2];
    this.cH[0] = IDLE_H[0]; this.cH[1] = IDLE_H[1]; this.cH[2] = IDLE_H[2]; this.cC[0] = IDLE_C[0]; this.cC[1] = IDLE_C[1]; this.cC[2] = IDLE_C[2];
    const tr = this.track = this.ribbon(0, 'alpha'); ringSetup(tr, this.rng.next()); tr.halo = this.tH; tr.core = this.tC; tr.coreWidth = 0.35;
    const tc = this.trackC = this.ribbon(1, 'add'); ringSetup(tc, this.rng.next()); tc.halo = this.tH; tc.core = this.tC; tc.coreWidth = 0.25;
    const ar = this.arc = this.ribbon(0, 'alpha'); ringSetup(ar, this.rng.next()); ar.halo = this.aH; ar.core = this.aC; ar.coreWidth = 0.45; ar.scroll = 3;
    const ac = this.arcC = this.ribbon(0, 'add'); ringSetup(ac, this.rng.next()); ac.halo = this.aH; ac.core = this.aC; ac.coreWidth = 0.3; ac.scroll = 3;
    // device column: camera-facing vertical ribbons (alpha body for bright ground + additive core)
    const ca = this.colA = this.ribbon(1, 'alpha'); ca.tex = RibbonTex.Wind; ca.noise = 0.4; ca.scroll = -1.5; ca.uvScale = 0.3; ca.seed = this.rng.next(); ca.halo = this.cH; ca.core = this.cC; ca.coreWidth = 0.5; ca.taper0 = 1; ca.taper1 = 0.15;
    const cl = this.col = this.ribbon(0, 'add'); cl.tex = RibbonTex.Wind; cl.noise = 0.5; cl.scroll = -2.5; cl.uvScale = 0.3; cl.seed = this.rng.next(); cl.halo = this.cH; cl.core = this.cC; cl.coreWidth = 0.35; cl.taper0 = 1; cl.taper1 = 0.1;
    this.base = this.decal(DecalType.Glow); this.base.fadeIn = 0.3;
    this.lamp = this.light(s.x, this.gy + 2, s.z, 1, 0.75, 0.35, 0, 10, 0.3, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }

  private loop(r: Ribbon, s: FxState, R: number, a0: number, span: number, n: number, h: number): void {
    for (let i = 0; i < n; i++) {
      const a = a0 + (i / (n - 1)) * span, x = s.x + Math.cos(a) * R, z = s.z + Math.sin(a) * R;
      r.setPoint(i, x, this.sys.ground(x, z) + h, z); r.pw[i] = 1;
    }
    r.n = n;
  }

  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = Math.max(2, s.radius), t = this.age, ph = s.phase, gy = this.gy;
    const k = dt > 0 ? Math.min(1, dt * 6) : 1;
    if (ph === 3 && this.doneT < 0) this.doneT = 0;          // completion seen on the entity (burst may arrive separately)
    if (this.doneT >= 0) this.doneT += dt;
    const done = this.doneT >= 0, gone = done ? clamp01(this.doneT / 0.5) : 0;
    // progress shown: eases toward power (smooth sweep even with coarse sim steps)
    const p = clamp01(s.power); this.shown += (p - this.shown) * (dt > 0 ? Math.min(1, dt * 8) : 1);
    const prog = this.shown;

    // ---- ring track + arc ------------------------------------------------------------------------------------------
    const idle = ph === 0 && !done, running = ph === 1 && !done, paused = ph === 2 && !done;
    lerp3(this.tH, idle ? IDLE_H : TRACK_H, k); lerp3(this.tC, idle ? IDLE_C : TRACK_C, k);
    lerp3(this.aH, paused ? COLD_H : ARC_H, k); lerp3(this.aC, paused ? COLD_C : ARC_C, k);
    const breathe = 0.82 + 0.18 * Math.sin(t * 1.3);
    this.loop(this.track, s, R, A0, TAU, RN, 0.05); this.loop(this.trackC, s, R, A0, TAU, RN, 0.06);
    this.track.width = idle ? 0.55 : 0.45; this.track.alpha = (idle ? 0.75 * breathe : 0.55) * (1 - gone); this.track.commit();
    this.trackC.width = idle ? 0.22 : 0.16; this.trackC.alpha = (idle ? 0.8 * breathe : 0.35) * (1 - gone); this.trackC.commit();
    const showArc = !idle && prog > 0.004;
    const span = Math.max(0.02, prog) * TAU, an = Math.max(2, Math.min(RN, Math.ceil(prog * (RN - 1)) + 1));
    this.loop(this.arc, s, R, A0, span, an, 0.08); this.loop(this.arcC, s, R, A0, span, an, 0.09);
    const coldPulse = 0.55 + 0.3 * Math.sin(t * 2.4);
    const arcA = showArc ? (paused ? coldPulse : 1) * (1 - gone) : 0;
    this.arc.width = 1.25; this.arc.alpha = 0.95 * arcA; this.arc.commit();
    this.arcC.width = 0.5; this.arcC.alpha = (paused ? 0.55 : 1) * arcA; this.arcC.commit();

    // ---- device column ---------------------------------------------------------------------------------------------
    // idle: slim slow beacon · running: grows with progress · paused: cold, dim, frozen height · done: short soft teal glow
    let colH: number, colW: number, colA: number;
    if (done) { lerp3(this.cH, DONE_C, k); lerp3(this.cC, DONE_C, k); colH = 5; colW = 0.6; colA = 0.75 * clamp01(this.doneT / 0.8); }   // the permanent "done" marker: a calm teal column readable from far
    else if (paused) { lerp3(this.cH, COLD_H, k); lerp3(this.cC, COLD_C, k); colH = 1.5 + 11 * prog; colW = 0.55 + 0.6 * prog; colA = 0.4 + 0.15 * Math.sin(t * 2.4); }
    else if (running) { lerp3(this.cH, ARC_H, k); lerp3(this.cC, ARC_C, k); colH = 1.5 + 11 * prog; colW = 0.6 + 0.9 * prog; colA = 0.65 + 0.35 * prog; }
    else { lerp3(this.cH, IDLE_H, k); lerp3(this.cC, IDLE_C, k); colH = 6; colW = 0.45; colA = 0.25 + 0.3 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.6), 2); }
    this.colH += (colH - this.colH) * (dt > 0 ? Math.min(1, dt * 4) : 1);
    const y0 = gy + 4.6;                                   // above the device top (SealDevice is ~5 m tall)
    this.col.setPoint(0, s.x, y0, s.z); this.col.setPoint(1, s.x, y0 + this.colH, s.z); this.col.pw[0] = this.col.pw[1] = 1; this.col.n = 2;
    this.col.width = colW; this.col.alpha = colA; this.col.commit();
    this.colA.setPoint(0, s.x, y0, s.z); this.colA.setPoint(1, s.x, y0 + this.colH * 0.85, s.z); this.colA.pw[0] = this.colA.pw[1] = 1; this.colA.n = 2;
    this.colA.width = colW * 1.8; this.colA.alpha = colA * (done ? 0.3 : 0.55); this.colA.commit();
    const b = this.base; b.x = s.x; b.z = s.z;
    if (done) { b.size(3.2); b.color = DONE_C; b.alpha = 0.7 * clamp01(this.doneT / 0.8); }
    else { b.size(2 + 2.5 * prog); b.color = paused ? COLD_C : idle ? IDLE_H : ARC_C; b.alpha = idle ? 0.25 : paused ? 0.25 : 0.35 + 0.4 * prog; }
    b.commit();
    this.lamp.set(s.x, gy + 2 + 3 * prog, s.z);
    if (done) { this.lamp.color(0.6, 1, 0.95); this.lamp.intensity = 3; }
    else if (paused) { this.lamp.color(0.5, 0.65, 0.9); this.lamp.intensity = 2; }
    else { this.lamp.color(1, 0.75, 0.35); this.lamp.intensity = idle ? 2 : 4 + 10 * prog; }

    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy;
    if (running && prog > 0.004) {
      // energy flowing from the lit arc into the device
      const n = Math.round((14 + 30 * prog) * dt + this.rng.next());
      for (let i = 0; i < n; i++) {
        const a = A0 + this.rng.next() * span, cx = Math.cos(a), cz = Math.sin(a), x = s.x + cx * R, z = s.z + cz * R, sp = R / 0.95;
        em.at(x, sys.ground(x, z) + 0.4, z); sys.particles.spawn(FLOW, em, x, em.y, z, -cx * sp, 0.6, -cz * sp);
      }
      // hot head of the arc
      const ha = A0 + span, hx = s.x + Math.cos(ha) * R, hz = s.z + Math.sin(ha) * R;
      em.at(hx, sys.ground(hx, hz) + 0.3, hz); sys.particles.point(HEAD_GLOW, 1, em); sys.particles.sphere(HEAD, 20 * dt, em, 0.2, 0.3);
      em.at(s.x, y0 + this.colH * 0.5, s.z); sys.particles.sphere(RISE, (4 + 10 * prog) * dt, em, 0.4, 0);
    }
    if (done) { em.at(s.x, gy + 1, s.z); sys.particles.sphere(DONE_MOTE, 3 * dt, em, 1.2, 0); }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.track.alpha = this.arc.alpha = 0; this.pose(s, dt); this.col.alpha *= 1 - t; this.colA.alpha *= 1 - t; this.col.commit(); this.colA.commit(); }
}

/** Seal completed: gold shock rings, the ring breaking into shards flung outward, a rising light, a flash. */
function sealComplete(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), R = Math.max(2, r);
  em.reset(); em.groundY = gy; em.at(x, gy + 2.5, z);
  sys.particles.point(FLASH, 1, em);
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU + sys.rng.sym(0.08), sx = x + Math.cos(a) * R, sz = z + Math.sin(a) * R;
    em.at(sx, sys.ground(sx, sz) + 0.3, sz); const sp = sys.rng.range(4, 8);
    sys.particles.spawn(SHARD, em, sx, em.y, sz, Math.cos(a) * sp, sys.rng.range(3, 6), Math.sin(a) * sp);
  }
  em.at(x, gy + 0.5, z); sys.particles.sphere(RISE, 60, em, 1.2, 0.2);
  for (let i = 0; i < 3; i++) {
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(R * (0.6 + i * 0.45)); sh.color = i === 1 ? [1.4, 1.3, 1.1] : [1.5, 1.05, 0.35];
    sh.p2 = 0.12; sh.p3 = 0.07; sh.spawn = sys.time + i * 0.08; sh.life = 0.6; sh.commit();
  }
  const g = sys.decals.alloc(DecalType.Glow); g.x = x; g.z = z; g.size(R); g.color = [1.3, 1.0, 0.45]; g.alpha = 0.6; g.spawn = sys.time; g.life = 0.8; g.fadeOut = 0.6; g.commit();
  sys.lights.pulse(x, gy + 3, z, 1, 0.85, 0.45, 60, R * 3, 0.02, 0.1, 0.7, 0);
  sys.screen.shock(x, gy + 1, z, R * 1.6, 0.06, 0.7, 0.15); sys.feedback.shake(0.35);
}

export function registerSeal(sys: VfxSystem): void {
  sys.register('sealField', () => new SealFieldVisual());
  sys.on('burst', 'sealComplete', (s, ev) => { if (ev.t === 'burst') sealComplete(s, ev.x, ev.y, ev.z, ev.radius); });
}

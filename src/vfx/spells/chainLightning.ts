// 연쇄 번개 chainLightning. SimEvent { t:'chain', kind:'chainLightning', points:[x,y,z,...], power = level/5 }.
// points[0] = source (caster hand), then each struck target. Hops are revealed with a 25 ms stagger so the eye reads
// the propagation. Layers: RIBBONS forked bolts (white core + violet halo + wide outer glow), re-jittering ~0.25 s ·
// PARTICLES impact flare + sparks per node · GROUND glow + crawling afterglow arcs (short ground bolts) + scorch-ish
// glow ring · LIGHT pulse per node · SCREEN tiny flash.
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { RAMP, SPR } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { VfxSystem } from '../system';
import { clamp01 } from './common';

const FLARE: PSpec = { life: [0.1, 0.15], size: [1.24, 1.63], sizeEnd: 1.3, sprite: SPR.lightning_flare, ramp: RAMP.lightning, ramp0: 0.85, ramp1: 0.6, intensity: [2.2, 3], fadeIn: 0.01, fadeOut: 0.3, priority: 0 };
const FLARE_GLOW: PSpec = { life: [0.15, 0.22], size: [1.33, 1.84], sizeEnd: 1.3, sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.55, ramp1: 0.35, intensity: [0.63, 0.84], fadeIn: 0.01, priority: 1 };
const SPARK: PSpec = { life: [0.2, 0.45], size: [0.05, 0.1], speed: [5, 11], drag: 3, gravity: 6, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: 1, ramp1: 0.7, intensity: [5, 8], fadeOut: 0.5, ground: true, priority: 1 };
const MOTE: PSpec = { life: [0.4, 0.8], size: [0.12, 0.2], speed: [0.3, 1.2], sprite: SPR.star_4pt, ramp: RAMP.lightning, ramp0: 0.95, ramp1: 0.7, intensity: [3, 5], turb: 0.3, turbFreq: 3, fadeOut: 0.3, priority: 3 };

const MAIN: Partial<BoltStyle> = { width: 0.162, halo: [0.17, 0.48, 1.92], core: [2.8, 3.8, 5.4], outer: [0.036, 0.048, 0.32], outerWidth: 0.72, roughness: 0.13, forks: 2, forkLen: 0.32, rejitter: 0.055, segments: 5, arch: 0.77 };
const BIG: Partial<BoltStyle> = { ...MAIN, width: 0.195, outerWidth: 0.86, forks: 3, forkLen: 0.4 };
// miss (casting model v2: nothing on the aim line → one bolt player → max range at power 0.5): thinner, dimmer, no
// node flare; the last 15 % is a frayed thread that fizzles out in a few falling sparks and crawling ground arcs.
const MISS: Partial<BoltStyle> = { width: 0.16, halo: [0.38, 0.22, 2.1], core: [2.2, 2.1, 3.4], outer: [0.06, 0.03, 0.4], outerWidth: 0.9, roughness: 0.15, forks: 1, forkLen: 0.25, rejitter: 0.05, segments: 5, arch: 0.25 };
const FRAY: Partial<BoltStyle> = { width: 0.07, halo: [0.3, 0.18, 1.5], core: [1.3, 1.2, 2.2], outer: [0, 0, 0], outerWidth: 0, roughness: 0.3, forks: 2, forkLen: 0.6, rejitter: 0.035, segments: 4, arch: 0 };
const FIZZ: PSpec = { life: [0.25, 0.5], size: [0.04, 0.08], speed: [1.5, 4], drag: 2, gravity: 9, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: [0.9, 1], ramp1: 0.6, intensity: [3, 5], fadeOut: 0.5, ground: true, priority: 2 };
const FIZZ_GLOW: PSpec = { life: [0.18, 0.25], size: [0.7, 0.9], sizeEnd: 0.5, sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.6, ramp1: 0.4, intensity: 0.8, fadeIn: 0.05, priority: 2 };
const GROUND: Partial<BoltStyle> = { width: 0.08, halo: [0.35, 0.2, 1.6], core: [1.6, 1.5, 2.6], outer: [0, 0, 0], outerWidth: 0, roughness: 0.22, forks: 1, forkLen: 0.4, rejitter: 0.07, segments: 4, arch: 0 };

// arcLash (chainLightning evolution, M2) fires ~2×/s for a whole fight, so it is a SHARP bolt, not a glow: a thin
// bright core with more forks, a narrow halo and a faint outer; fork chains and world `conduct` chains are thinner
// still. The delayed re-strike and the stormDeluge strikes are thin vertical bolts from ~6 m with a small ground flash
// (several land per second). Ribbon widths are HALF-widths. stormDeluge arcs crawl low between wet enemies.
const LASH: Partial<BoltStyle> = { ...MAIN, arch: 0.29, width: 0.17, halo: [0.5, 0.3, 2.4], core: [3.4, 3.2, 5.0], outer: [0.035, 0.018, 0.2], outerWidth: 0.5, forks: 3, forkLen: 0.4, roughness: 0.14, rejitter: 0.045 };
const LASH_FORK: Partial<BoltStyle> = { ...MAIN, arch: 0.18, width: 0.105, halo: [0.35, 0.2, 1.6], core: [2.2, 2.1, 3.4], outer: [0, 0, 0], outerWidth: 0, forks: 1, forkLen: 0.3 };
const SKY: Partial<BoltStyle> = { width: 0.09, halo: [0.45, 0.3, 2.2], core: [3.0, 2.9, 4.5], outer: [0.03, 0.02, 0.18], outerWidth: 0.35, roughness: 0.08, forks: 2, forkLen: 0.2, rejitter: 0.04, segments: 5, arch: 0 };
const ARC: Partial<BoltStyle> = { width: 0.07, halo: [0.35, 0.22, 1.8], core: [1.9, 1.8, 3.0], outer: [0, 0, 0], outerWidth: 0, roughness: 0.18, forks: 1, forkLen: 0.3, rejitter: 0.045, segments: 5, arch: 0.4 };
const SKY_FLARE: PSpec = { life: [0.08, 0.12], size: [0.9, 1.1], sizeEnd: 0.8, sprite: SPR.lightning_flare, ramp: RAMP.lightning, ramp0: 0.85, ramp1: 0.6, intensity: [1.4, 1.8], fadeIn: 0.01, fadeOut: 0.3, priority: 0 };
export const enum ChainStyle { Normal = 0, Lash = 1, LashFork = 2, Sky = 3, Arc = 4 }

const MAXN = 16;

export class ChainLightningVisual extends OneShotVisual {
  readonly pts = new Float32Array(MAXN * 3);
  n = 0;
  /** casting model v2 miss bolt (no target on the aim line) */
  miss = false;
  style: ChainStyle = ChainStyle.Normal;
  private fired = 0;
  private arcsT = 0;

  protected onStart(): void {
    const lash = this.style === ChainStyle.Lash;
    this.duration = this.miss ? 0.55 : this.style === ChainStyle.Sky ? 0.3 : this.style === ChainStyle.Arc || this.style === ChainStyle.LashFork ? 0.25 : 0.2 + this.n * 0.025 + (lash ? 0.22 : 0.24);
    this.fired = 0; this.arcsT = 0;
  }
  protected override onTick(dt: number): void {
    const sys = this.sys, P = sys.particles, em = this.em, lvl = clamp01(this.power);
    if (this.miss) { this.tickMiss(); return; }
    if (this.style === ChainStyle.Sky) { this.tickSky(); return; }
    if (this.style === ChainStyle.Arc) { this.tickArc(); return; }
    const st = this.style === ChainStyle.Lash ? LASH : this.style === ChainStyle.LashFork ? LASH_FORK : lvl >= 0.79 ? BIG : MAIN;
    const nodeK = this.style === ChainStyle.LashFork ? 0.4 : this.style === ChainStyle.Lash ? 0.7 : 1;
    const thin = this.style !== ChainStyle.Normal;
    // staggered hops
    while (this.fired < this.n - 1 && this.age >= this.fired * 0.025) {
      const i = this.fired, a = i * 3, b = a + 3, p = this.pts;
      const bolt = this.bolt();
      bolt.strike(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], sys.time, thin ? 0.18 : 0.26, this.seed * 13 + i * 1.7, st, this.style === ChainStyle.LashFork ? 2 : 0);
      // a lash puts at most 3 node flares / ground flashes / lights on screen (it fires twice a second for a whole fight)
      if (thin && i >= 3) { em.at(p[b], p[b + 1], p[b + 2]); em.groundY = sys.ground(p[b], p[b + 2]); em.vx = em.vy = em.vz = 0; P.sphere(SPARK, 4, em, 0.1, 0.35); this.fired++; continue; }
      // node impact at b
      const x = p[b], y = p[b + 1], z = p[b + 2], gy = sys.ground(x, z);
      // Manual casting fires this twice a second (it was tuned for one cast every ~1.5 s): node flashes are halved so a
      // held button does not white out the middle of the screen. The bolts themselves keep their full brightness.
      em.at(x, y, z); em.groundY = gy; em.vx = em.vy = em.vz = 0; em.intensity = 0.37 * nodeK; em.size = 0.8;
      P.point(FLARE, 1, em); P.point(FLARE_GLOW, 1, em); em.intensity = 1; em.size = 1;
      P.sphere(SPARK, (10 + 8 * lvl) * nodeK, em, 0.1, 0.35);
      P.sphere(MOTE, (4 + 4 * lvl) * nodeK, em, 0.4, 0.5);
      if (thin) {
        // 뇌격 사슬은 감긴 전하가 짧은 시간 안에 타격점으로 수축한다.
        P.orbit(SPARK, 8, em, 0.48,0.87, [11,18], [-3.7,-1.1], [-1.5,1.3]);
      } else {
        const span = Math.hypot(x-p[a],z-p[a+2]) || 1;
        P.cone(SPARK, 6, em, (x-p[a])/span,0.5,(z-p[a+2])/span,0.6,0.09);
      }
      const g = sys.decals.alloc(DecalType.Glow); g.x = x; g.z = z; g.size(thin ? 1.2 : 1.45); g.color = [0.058 * nodeK, 0.085 * nodeK, 0.32 * nodeK]; g.spawn = sys.time; g.life = thin ? 0.27 : 0.34; g.fadeOut = 0.26; g.commit();
      const rg = sys.decals.alloc(DecalType.Shock); rg.x = x; rg.z = z; rg.size(thin ? 1.0 : 1.4); rg.color = [0.16 * nodeK, 0.24 * nodeK, 0.87 * nodeK]; rg.p2 = 0.1; rg.p3 = 0.06; rg.spawn = sys.time; rg.life = 0.24; rg.fadeOut = 0.13; rg.commit();
      sys.lights.pulse(x, y + 0.5, z, 0.45, 0.35, 1, (10 + 7 * lvl) * nodeK, 6, 0.01, 0.05, thin ? 0.15 : 0.22, i === 0 ? 1 : 2);
      this.fired++;
    }
    // afterglow: short ground arcs crawling around nodes (cosmetic)
    this.arcsT -= dt;
    if (!thin && this.arcsT <= 0 && this.age > 0.08 && this.age < this.duration - 0.2 && sys.budget.allow(3)) {
      this.arcsT = 0.09;
      for (let k = 1; k < this.n; k++) {
        if (this.rng.next() > 0.55) continue;
        const p = this.pts, x = p[k * 3], z = p[k * 3 + 2];
        const a0 = this.rng.next() * 6.283, r0 = 0.3 + this.rng.next() * 0.5, r1 = 1.2 + this.rng.next() * 1.4, a1 = a0 + this.rng.sym(0.8);
        const x0 = x + Math.cos(a0) * r0, z0 = z + Math.sin(a0) * r0, x1 = x + Math.cos(a1) * r1, z1 = z + Math.sin(a1) * r1;
        const b = this.bolt();
        b.strike(x0, sys.ground(x0, z0) + 0.08, z0, x1, sys.ground(x1, z1) + 0.08, z1, sys.time, 0.14, this.rng.next() * 100, GROUND, 3);
      }
    }
    if (!thin && this.age < dt * 1.5 && lvl >= 0.79) sys.feedback.flash(0.6, 0.55, 1, 0.02);
  }

  /** vertical bolt from the sky onto points[1] (arcLash re-strike, stormDeluge bolts) + ground flash */
  private tickSky(): void {
    if (this.fired > 0) return;
    this.fired = 1;
    const sys = this.sys, P = sys.particles, em = this.em, p = this.pts;
    const x = p[3], y = p[4], z = p[5], gy = sys.ground(x, z);
    // from ~6 m straight above (a little offset so the bolt has some angle), not from wherever the sim put the cloud
    const top = Math.min(p[1], gy + 6.5), ox = x + (p[0] - x) * 0.15, oz = z + (p[2] - z) * 0.15;
    this.bolt().strike(ox, top, oz, x, gy + 0.05, z, sys.time, 0.16, this.seed * 13, SKY, 1);
    em.at(x, Math.max(y, gy + 0.5), z); em.groundY = gy; em.vx = em.vy = em.vz = 0; em.intensity = 0.6;
    P.point(SKY_FLARE, 1, em); em.intensity = 1;
    em.at(x, gy + 0.1, z); P.sphere(SPARK, 8, em, 0.1, 0.6);
    const g = sys.decals.alloc(DecalType.Glow); g.x = x; g.z = z; g.size(1.3); g.color = [0.12, 0.08, 0.5]; g.spawn = sys.time; g.life = 0.3; g.fadeOut = 0.4; g.commit();
    const rg = sys.decals.alloc(DecalType.Shock); rg.x = x; rg.z = z; rg.size(0.9); rg.color = [0.2, 0.14, 0.75]; rg.p2 = 0.1; rg.p3 = 0.06; rg.spawn = sys.time; rg.life = 0.25; rg.commit();
    const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(0.6); sc.rot = this.rng.next() * 6.28; sc.color = [0.02, 0.02, 0.03]; sc.color2 = [0.3, 0.2, 1.2]; sc.p0 = 1; sc.seed = this.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.03; sc.life = 1.6; sc.fadeOut = 0.8; sc.commit();
    sys.lights.pulse(x, gy + 2, z, 0.5, 0.45, 1, 14, 6, 0.01, 0.03, 0.15, 2);
    // one short ground arc from the strike point
    for (let i = 0; i < 1; i++) {
      const a0 = this.rng.next() * 6.283, r1 = 0.6 + this.rng.next() * 0.6, x1 = x + Math.cos(a0) * r1, z1 = z + Math.sin(a0) * r1;
      this.bolt().strike(x, gy + 0.06, z, x1, sys.ground(x1, z1) + 0.06, z1, sys.time, 0.14, this.rng.next() * 100, GROUND, 3);
    }
  }
  /** low arc between wet enemies (stormDeluge) */
  private tickArc(): void {
    const sys = this.sys, P = sys.particles, em = this.em, p = this.pts;
    while (this.fired < this.n - 1 && this.age >= this.fired * 0.03) {
      const a = this.fired * 3, b = a + 3;
      this.bolt().strike(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], sys.time, 0.16, this.seed * 11 + this.fired, ARC, 2);
      em.at(p[b], p[b + 1], p[b + 2]); em.groundY = sys.ground(p[b], p[b + 2]); em.vx = em.vy = em.vz = 0;
      P.sphere(SPARK, 5, em, 0.1, 0.3);
      this.fired++;
    }
  }

  private tickMiss(): void {
    const sys = this.sys, P = sys.particles, em = this.em, p = this.pts;
    if (this.fired === 0) {
      this.fired = 1;
      const ax = p[0], ay = p[1], az = p[2], bx = p[3], by = p[4], bz = p[5];
      const k = 0.84, mx = ax + (bx - ax) * k, my = ay + (by - ay) * k, mz = az + (bz - az) * k;
      this.bolt().strike(ax, ay, az, mx, my, mz, sys.time, 0.3, this.seed * 13, MISS, 1);   // as long as a normal hop (0.26) + a bit
      this.bolt().strike(mx, my, mz, bx, by - 0.15, bz, sys.time, 0.26, this.seed * 7 + 3, FRAY, 2);
      const gy = sys.ground(bx, bz);
      em.at(bx, by, bz); em.groundY = gy; em.vx = (bx - ax) * 0.08; em.vy = 0; em.vz = (bz - az) * 0.08;
      P.sphere(FIZZ, 10, em, 0.25, 0.2);
      em.vx = em.vz = 0; P.point(FIZZ_GLOW, 1, em);
      sys.lights.pulse(bx, by, bz, 0.45, 0.35, 1, 7, 4, 0.01, 0.04, 0.18, 3);
    }
    // the spent charge crawls over the ground for a moment
    if (this.fired === 1 && this.age > 0.12 && sys.budget.allow(3)) {
      this.fired = 2;
      const bx = p[3], bz = p[5];
      for (let i = 0; i < 2; i++) {
        const a0 = this.rng.next() * 6.283, x0 = bx + Math.cos(a0) * 0.2, z0 = bz + Math.sin(a0) * 0.2;
        const a1 = a0 + this.rng.sym(0.7), r1 = 0.9 + this.rng.next() * 0.8, x1 = bx + Math.cos(a1) * r1, z1 = bz + Math.sin(a1) * r1;
        this.bolt().strike(x0, sys.ground(x0, z0) + 0.06, z0, x1, sys.ground(x1, z1) + 0.06, z1, sys.time, 0.13, this.rng.next() * 100, GROUND, 3);
      }
    }
  }
}

class SkyStrikeVisual extends EntityVisual {
  private scar!: Decal;
  protected onInit(s: FxState): void {
    const d = this.scar = this.decal(DecalType.Cracks);
    d.x = s.x; d.z = s.z; d.size(s.radius); d.seed = this.rng.next(); d.cell = RAMP.lightning;
    d.color = [0.55, 0.38, 1.4]; this.onUpdate(s);
  }
  protected onUpdate(s: FxState): void {
    this.scar.p0 = 0.4 + 0.6 * clamp01(this.age / 0.075);
    this.scar.alpha = s.power; this.scar.commit();
  }
}

export function registerChainLightning(sys: VfxSystem): void {
  sys.register('skyBolt', () => new SkyStrikeVisual());
  sys.on('burst', 'skyBolt', (s, ev) => {
    const ring = s.decals.alloc(DecalType.Shock);
    ring.x = ev.x; ring.z = ev.z; ring.size(ev.radius); ring.color = [0.32, 0.16, 0.85];
    ring.p2 = 0.22; ring.p3 = 0.085; ring.spawn = s.time; ring.life = 0.22; ring.commit();
  });
  sys.registerOneShot('chainLightning', () => new ChainLightningVisual());
  sys.on('chain', '*', (s, ev) => {
    const v = s.oneShot<ChainLightningVisual>('chainLightning'); if (!v) return;
    const n = Math.min(MAXN, Math.floor(ev.points.length / 3));
    for (let i = 0; i < n * 3; i++) v.pts[i] = ev.points[i];
    const lash = ev.kind === 'arcLash', p = ev.points, near = (a: number) => Math.abs(ev.power - a) < 1e-3;
    v.miss = (ev.kind === 'chainLightning' || lash) && n === 2 && near(0.5);
    v.style = ChainStyle.Normal;
    if (ev.kind === 'stormBolt' || ev.kind === 'skyBolt') v.style = ChainStyle.Sky;
    else if (ev.kind === 'conduct') v.style = ChainStyle.LashFork;   // world conduct jumps: thin side bolts, not full hops
    else if (ev.kind === 'stormArc' || ev.kind === 'puddleArc') v.style = ChainStyle.Arc;
    else if (lash && !v.miss) {
      const vertical = n === 2 && p[1] - p[4] > 3 && Math.hypot(p[0] - p[3], p[2] - p[5]) < 1.5;
      v.style = vertical ? ChainStyle.Sky : n === 2 && near(0.7) ? ChainStyle.LashFork : ChainStyle.Lash;
    }
    if (n >= 2 && (v.style === ChainStyle.Lash || ev.kind === 'stormBolt')) {
      const rain = ev.kind === 'stormBolt';
      const mark = s.decals.alloc(rain ? DecalType.GlowRing : DecalType.Sigil);
      mark.x = p[3]; mark.z = p[5]; mark.size(rain ? 1.28 : 0.95); mark.cell = 1; mark.p0 = 1; mark.p2 = 0.08;
      mark.color = rain ? [0.18, 0.82, 1.55] : [0.86, 0.44, 1.82];
      mark.spawn = s.time; mark.life = rain ? 0.31 : 0.43; mark.fadeIn = 0.03; mark.fadeOut = 0.12; mark.commit();
    }
    v.n = n; v.x = ev.points[0]; v.y = ev.points[1]; v.z = ev.points[2]; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

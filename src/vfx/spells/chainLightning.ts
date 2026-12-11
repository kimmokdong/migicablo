// 연쇄 번개 chainLightning. SimEvent { t:'chain', kind:'chainLightning', points:[x,y,z,...], power = level/5 }.
// points[0] = source (caster hand), then each struck target. Hops are revealed with a 25 ms stagger so the eye reads
// the propagation. Layers: RIBBONS forked bolts (white core + violet halo + wide outer glow), re-jittering ~0.25 s ·
// PARTICLES impact flare + sparks per node · GROUND glow + crawling afterglow arcs (short ground bolts) + scorch-ish
// glow ring · LIGHT pulse per node · SCREEN tiny flash.
import { OneShotVisual } from '../core/visual';
import { RAMP, SPR } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { VfxSystem } from '../system';
import { clamp01 } from './common';

const FLARE: PSpec = { life: [0.1, 0.15], size: [1.6, 2.0], sizeEnd: 1.3, sprite: SPR.lightning_flare, ramp: RAMP.lightning, ramp0: 0.85, ramp1: 0.6, intensity: [2.2, 3], fadeIn: 0.01, fadeOut: 0.3, priority: 0 };
const FLARE_GLOW: PSpec = { life: [0.15, 0.22], size: [1.6, 2.2], sizeEnd: 1.3, sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.55, ramp1: 0.35, intensity: [0.9, 1.2], fadeIn: 0.01, priority: 1 };
const SPARK: PSpec = { life: [0.2, 0.45], size: [0.05, 0.1], speed: [5, 11], drag: 3, gravity: 6, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: 1, ramp1: 0.7, intensity: [5, 8], fadeOut: 0.5, ground: true, priority: 1 };
const MOTE: PSpec = { life: [0.4, 0.8], size: [0.12, 0.2], speed: [0.3, 1.2], sprite: SPR.star_4pt, ramp: RAMP.lightning, ramp0: 0.95, ramp1: 0.7, intensity: [3, 5], turb: 0.3, turbFreq: 3, fadeOut: 0.3, priority: 3 };

const MAIN: Partial<BoltStyle> = { width: 0.3, halo: [0.55, 0.32, 3.2], core: [3.2, 3.0, 5.0], outer: [0.12, 0.05, 0.7], outerWidth: 1.5, roughness: 0.13, forks: 2, forkLen: 0.32, rejitter: 0.055, segments: 5, arch: 0.6 };
const BIG: Partial<BoltStyle> = { ...MAIN, width: 0.38, outerWidth: 2.0, forks: 3, forkLen: 0.4 };
// miss (casting model v2: nothing on the aim line → one bolt player → max range at power 0.5): thinner, dimmer, no
// node flare; the last 15 % is a frayed thread that fizzles out in a few falling sparks and crawling ground arcs.
const MISS: Partial<BoltStyle> = { width: 0.16, halo: [0.38, 0.22, 2.1], core: [2.2, 2.1, 3.4], outer: [0.06, 0.03, 0.4], outerWidth: 0.9, roughness: 0.15, forks: 1, forkLen: 0.25, rejitter: 0.05, segments: 5, arch: 0.25 };
const FRAY: Partial<BoltStyle> = { width: 0.07, halo: [0.3, 0.18, 1.5], core: [1.3, 1.2, 2.2], outer: [0, 0, 0], outerWidth: 0, roughness: 0.3, forks: 2, forkLen: 0.6, rejitter: 0.035, segments: 4, arch: 0 };
const FIZZ: PSpec = { life: [0.25, 0.5], size: [0.04, 0.08], speed: [1.5, 4], drag: 2, gravity: 9, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: [0.9, 1], ramp1: 0.6, intensity: [3, 5], fadeOut: 0.5, ground: true, priority: 2 };
const FIZZ_GLOW: PSpec = { life: [0.18, 0.25], size: [0.7, 0.9], sizeEnd: 0.5, sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.6, ramp1: 0.4, intensity: 0.8, fadeIn: 0.05, priority: 2 };
const GROUND: Partial<BoltStyle> = { width: 0.08, halo: [0.35, 0.2, 1.6], core: [1.6, 1.5, 2.6], outer: [0, 0, 0], outerWidth: 0, roughness: 0.22, forks: 1, forkLen: 0.4, rejitter: 0.07, segments: 4, arch: 0 };

const MAXN = 16;

export class ChainLightningVisual extends OneShotVisual {
  readonly pts = new Float32Array(MAXN * 3);
  n = 0;
  /** casting model v2 miss bolt (no target on the aim line) */
  miss = false;
  private fired = 0;
  private arcsT = 0;

  protected onStart(): void {
    this.duration = this.miss ? 0.55 : 0.28 + this.n * 0.025 + 0.45;
    this.fired = 0; this.arcsT = 0;
  }
  protected override onTick(dt: number): void {
    const sys = this.sys, P = sys.particles, em = this.em, lvl = clamp01(this.power);
    if (this.miss) { this.tickMiss(); return; }
    // staggered hops
    while (this.fired < this.n - 1 && this.age >= this.fired * 0.025) {
      const i = this.fired, a = i * 3, b = a + 3, p = this.pts;
      const bolt = this.bolt();
      bolt.strike(p[a], p[a + 1], p[a + 2], p[b], p[b + 1], p[b + 2], sys.time, 0.26, this.seed * 13 + i * 1.7, lvl >= 0.79 ? BIG : MAIN, 1);
      // node impact at b
      const x = p[b], y = p[b + 1], z = p[b + 2], gy = sys.ground(x, z);
      // Manual casting fires this twice a second (it was tuned for one cast every ~1.5 s): node flashes are halved so a
      // held button does not white out the middle of the screen. The bolts themselves keep their full brightness.
      em.at(x, y, z); em.groundY = gy; em.vx = em.vy = em.vz = 0; em.intensity = 0.5; em.size = 0.8;
      P.point(FLARE, 1, em); P.point(FLARE_GLOW, 1, em); em.intensity = 1; em.size = 1;
      P.sphere(SPARK, 10 + 8 * lvl, em, 0.1, 0.35);
      P.sphere(MOTE, 4 + 4 * lvl, em, 0.4, 0.5);
      const g = sys.decals.alloc(DecalType.Glow); g.x = x; g.z = z; g.size(1.8); g.color = [0.12, 0.08, 0.55]; g.spawn = sys.time; g.life = 0.5; g.fadeOut = 0.4; g.commit();
      const rg = sys.decals.alloc(DecalType.Shock); rg.x = x; rg.z = z; rg.size(1.4); rg.color = [0.3, 0.2, 1.3]; rg.p2 = 0.1; rg.p3 = 0.06; rg.spawn = sys.time; rg.life = 0.3; rg.commit();
      sys.lights.pulse(x, y + 0.5, z, 0.45, 0.35, 1, 16 + 12 * lvl, 6, 0.01, 0.05, 0.22, i === 0 ? 1 : 2);
      this.fired++;
    }
    // afterglow: short ground arcs crawling around nodes (cosmetic)
    this.arcsT -= dt;
    if (this.arcsT <= 0 && this.age > 0.08 && this.age < this.duration - 0.2 && sys.budget.allow(3)) {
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
    if (this.age < dt * 1.5 && lvl >= 0.79) sys.feedback.flash(0.6, 0.55, 1, 0.02);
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

export function registerChainLightning(sys: VfxSystem): void {
  sys.registerOneShot('chainLightning', () => new ChainLightningVisual());
  sys.on('chain', '*', (s, ev) => {
    const v = s.oneShot<ChainLightningVisual>('chainLightning'); if (!v) return;
    const n = Math.min(MAXN, Math.floor(ev.points.length / 3));
    for (let i = 0; i < n * 3; i++) v.pts[i] = ev.points[i];
    v.miss = ev.kind === 'chainLightning' && n === 2 && Math.abs(ev.power - 0.5) < 1e-4;
    v.n = n; v.x = ev.points[0]; v.y = ev.points[1]; v.z = ev.points[2]; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

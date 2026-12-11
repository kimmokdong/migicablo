// Dynamic puddle (FxEntity 'puddle', sim beh 'envPuddle' — tidal wave wake etc.): x,z, radius = puddle radius (the env
// object's wet / conductive area), life = puddle life, power = 0.3 s fade-in / last-second fade-out, phase = linked
// object state (0 water, 1 electrified, 2 frozen, 3 toxic, 4 mud). Many can be alive at once: ONE alpha decal each
// (DecalType.Wet — darkened ground with a ragged edge, a thin rim and a slow drifting glint). Very low brightness.
import { EntityVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import type { BoltStyle } from '../core/lightning';
import { DecalType, type Decal } from '../core/decals';
import type { SimEvent } from '../../sim/api';
import type { VfxSystem } from '../system';
import { clamp01 } from './common';

// per phase: wet tint (premultiplied darkening colour) and glint / rim colour
const TINT: ReadonlyArray<readonly [number, number, number]> = [[0.025, 0.045, 0.06], [0.03, 0.025, 0.07], [0.3, 0.42, 0.52], [0.025, 0.05, 0.01], [0.05, 0.035, 0.02]];
const GLINT: ReadonlyArray<readonly [number, number, number]> = [[0.1, 0.17, 0.22], [0.3, 0.22, 0.85], [0.25, 0.35, 0.45], [0.12, 0.26, 0.03], [0.05, 0.04, 0.03]];

export class PuddleVisual extends EntityVisual {
  private d!: Decal; private ph = -1; private a = -1; private r = -1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.ph = -1; this.a = -1; this.r = -1;
    this.d = this.decal(DecalType.Wet); this.d.seed = this.rng.next() * 10; this.d.rot = this.rng.next() * 6.283;
    this.pose(s, 1);
  }
  protected onUpdate(s: FxState): void { this.pose(s, 1); }
  private pose(s: FxState, k: number): void {
    const ph = Math.max(0, Math.min(4, Math.round(s.phase)));
    // electrified puddles flicker their glint
    const fl = ph === 1 ? 0.6 + 0.4 * Math.sin(this.age * 37 + s.seed * 9) : 1;
    const a = clamp01(s.power) * k * fl;
    if (ph === this.ph && Math.abs(a - this.a) < 0.02 && Math.abs(s.radius - this.r) < 0.02 && this.d.x === s.x && this.d.z === s.z) return;
    this.ph = ph; this.a = a; this.r = s.radius;
    const d = this.d, t = TINT[ph], g = GLINT[ph];
    d.x = s.x; d.z = s.z; d.size(s.radius * 1.12);   // the patch edge (e ≈ 0.9) lands on the gameplay radius
    d.color[0] = t[0]; d.color[1] = t[1]; d.color[2] = t[2]; d.color2[0] = g[0]; d.color2[1] = g[1]; d.color2[2] = g[2];
    d.p0 = ph === 2 ? 0.8 : 1; d.alpha = a; d.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.pose(s, 1 - t); }
}

// Puddle world states (FxEntity beh 'envState', kind = the state; x,z,radius = the puddle). The puddle visual already
// re-tints by its linked state (phase), so freeze / toxic / mud need nothing extra; electrified puddles crackle with
// short ground arcs, steam rises as soft white vapour. (Without these the generic fallback drew plain white rings.)
const CRACKLE: Partial<BoltStyle> = { width: 0.05, halo: [0.3, 0.2, 1.3], core: [1.3, 1.25, 2.0], outer: [0, 0, 0], outerWidth: 0, roughness: 0.25, forks: 1, forkLen: 0.4, rejitter: 0.04, segments: 4, arch: 0 };
const CR_SPARK: PSpec = { life: [0.15, 0.3], size: [0.03, 0.06], speed: [1, 2.5], gravity: 6, drag: 2, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.lightning, ramp0: [0.9, 1], ramp1: 0.6, intensity: [2, 3], fadeOut: 0.5, ground: true, priority: 3 };
const STEAM: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [0.6, 1.0], sizeEnd: 2.2, speed: [0.4, 1.0], gravity: -0.8, drag: 1.2, sprite: SPRG.smoke, spin: [0.1, 0.4],
  ramp: RAMP.neutral, ramp0: 0.8, ramp1: 0.65, rampTex: 0.4, intensity: 0.9, alpha: [0.14, 0.22], fadeIn: 0.2, fadeOut: 0.5, priority: 3,
};
export class PuddleStateVisual extends EntityVisual {
  private t = 0; private mode = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.1; this.t = 0;
    this.mode = s.kind === 'puddleElectrify' ? 1 : s.kind === 'puddleSteam' ? 2 : 0;
  }
  protected onUpdate(s: FxState, dt: number): void {
    if (this.mode === 0 || dt <= 0) return;
    const sys = this.sys, P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z), R = Math.max(0.6, s.radius);
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    if (this.mode === 2) { em.at(s.x, gy + 0.1, s.z); P.disc(STEAM, 4 * R * dt, em, R * 0.8); return; }
    this.t -= dt;
    if (this.t > 0 || !sys.budget.allow(3)) return;
    this.t = 0.16 + this.rng.next() * 0.18;
    const a0 = this.rng.next() * 6.283, r0 = this.rng.next() * R * 0.6, a1 = a0 + this.rng.sym(1.4), r1 = R * (0.4 + 0.5 * this.rng.next());
    const x0 = s.x + Math.cos(a0) * r0, z0 = s.z + Math.sin(a0) * r0, x1 = s.x + Math.cos(a1) * r1, z1 = s.z + Math.sin(a1) * r1;
    this.bolt().strike(x0, gy + 0.05, z0, x1, sys.ground(x1, z1) + 0.05, z1, sys.time, 0.12, this.rng.next() * 100, CRACKLE, 3);
    em.at(x1, gy + 0.05, z1); P.sphere(CR_SPARK, 3, em, 0.05, 0.5);
  }
}

/** World reaction `conductiveSurge` (lightning across a wet / conductive sheet, radius r): a few ground arcs racing out
 *  from the centre + a dim violet ring. (The generic fallback drew a near-white shock ring of the full radius.) */
const SURGE: Partial<BoltStyle> = { ...CRACKLE, width: 0.06, halo: [0.35, 0.22, 1.6], core: [1.6, 1.5, 2.4], forks: 2 };
function conductiveSurge(sys: VfxSystem, ev: Extract<SimEvent, { t: 'reaction' }>): void {
  const R = Math.max(1, ev.radius), gy = sys.ground(ev.x, ev.z), rng = sys.rng;
  const n = 3 + Math.min(3, Math.floor(R / 2));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + rng.next() * 0.8, r1 = R * (0.55 + 0.35 * rng.next());
    const x1 = ev.x + Math.cos(a) * r1, z1 = ev.z + Math.sin(a) * r1;
    sys.boltFromPool().strike(ev.x, gy + 0.06, ev.z, x1, sys.ground(x1, z1) + 0.06, z1, sys.time, 0.18, rng.next() * 100, SURGE, 2);
  }
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = ev.x; sh.z = ev.z; sh.size(R * 0.9); sh.color = [0.16, 0.1, 0.6]; sh.p2 = 0.2; sh.p3 = 0.05; sh.spawn = sys.time; sh.life = 0.35; sh.commit();
  sys.lights.pulse(ev.x, gy + 1, ev.z, 0.5, 0.4, 1, 10, R * 1.5, 0.01, 0.03, 0.2, 3);
}

export function registerPuddle(sys: VfxSystem): void {
  sys.on('reaction', 'conductiveSurge', conductiveSurge);
  sys.register('puddle', () => new PuddleVisual());
  for (const k of ['puddleElectrify', 'puddleFreeze', 'puddleToxic', 'puddleMud', 'puddleSteam']) sys.register(k, () => new PuddleStateVisual());
}

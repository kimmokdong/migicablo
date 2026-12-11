// Dynamic puddle (FxEntity 'puddle', sim beh 'envPuddle' — tidal wave wake etc.): x,z, radius = puddle radius (the env
// object's wet / conductive area), life = puddle life, power = 0.3 s fade-in / last-second fade-out, phase = linked
// object state (0 water, 1 electrified, 2 frozen, 3 toxic, 4 mud). Many can be alive at once: ONE alpha decal each
// (DecalType.Wet — darkened ground with a ragged edge, a thin rim and a slow drifting glint). Very low brightness.
import { EntityVisual, type FxState } from '../core/visual';
import { DecalType, type Decal } from '../core/decals';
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

export function registerPuddle(sys: VfxSystem): void {
  sys.register('puddle', () => new PuddleVisual());
}

// Evolve / fuse / legendary moment in the world (`spellChange` evolve | fuse | legendary), on the player.
// The two big power jumps of a run, timed with the audio cues prog.evolve / prog.fusion / prog.legendary
// (charge → impact at IMPACT[mode] s):
//   · evolve    (~1.3 s + short afterglow): element motes spiral in, then sigil expands, a rising column, an outward ring
//               (additive + a darker alpha ring so it reads on bright ground), light on the character.
//   · fuse      (~1.8 s + 2.5 s aura): two element-coloured streams spiral in from opposite sides, collide, a two-colour
//               detonation (two rings + an alpha ring + distortion), a tall two-layer column, budgeted shake, then an
//               aura of both colours round the character and a glow at the staff hand for a few seconds.
//   · legendary the fuse sequence ×1.35, a third white-gold ring, star rays, longer aura.
// Columns fade by ~1.6 s so enemies are not hidden for long. Purely visual; no allocations per frame.
import { ELEMENTS, type ElementId } from '../../data/elements';
import { SPELLS } from '../../data/spells';
import type { SimEvent } from '../../sim/api';
import { OneShotVisual } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth } from './common';

const enum Mode { Evolve = 0, Fuse = 1, Legendary = 2 }
const IMPACT = [0.45, 0.75, 0.9];          // s: charge → impact (matches the audio cues)
const DURATION = [2.4, 4.2, 5.2];
const AURA_END = [1.9, 3.9, 4.9];

type Rgb = [number, number, number];
const rgbOf = (hex: number, k: number): Rgb => [((hex >> 16) & 255) / 255 * k, ((hex >> 8) & 255) / 255 * k, (hex & 255) / 255 * k];

interface ElLook {
  ramp: number; col: Rgb; sig: Rgb; sig2: Rgb;
  column: SurfacePreset; core: SurfacePreset;
  mote: PSpec; streak: PSpec; head: PSpec; ring: PSpec; ringDark: PSpec; spark: PSpec; aura: PSpec; hand: PSpec; charge: PSpec[];
}
const LOOK = {} as Record<ElementId, ElLook>;
for (const id of Object.keys(ELEMENTS) as ElementId[]) {
  const ramp = RAMP[id], E = ELEMENTS[id];
  const column: SurfacePreset = {
    ramp, rampLo: 0.4, rampHi: 0.8, rampGain: 1.4, intensity: 2.2,
    noiseA: [4, 0.6, 0.1, -2.2], chanA: 'streaks', noiseB: [2, 1, 0, -0.8], chanB: 'perlin', mix: 0.5, distort: 0.2,
    erode: [0.2, 0.25, 0.04, 0.2], fresnel: [1.5, 0, 0.5, 0], maskV: [0, 0.03, 0.08, 0.55],
  };
  LOOK[id] = {
    ramp, col: rgbOf(E.secondary, 1), sig: rgbOf(E.secondary, 2.2), sig2: rgbOf(E.core, 0.9),
    column, core: { ...column, rampLo: 0.62, rampHi: 0.88, intensity: 2.4, noiseA: [2, 0.5, 0, -3], erode: [0.12, 0.3, 0.02, 0], maskV: [0, 0.03, 0.05, 0.4] },
    mote: { life: [0.4, 0.55], size: [0.26, 0.4], sprite: SPRG.sparkle, ramp, ramp0: 0.9, ramp1: 0.75, intensity: [3.5, 5], fadeIn: 0.05, priority: 1 },
    streak: { life: [0.28, 0.4], size: [0.8, 1.1], sizeEnd: 0.3, sprite: SPR.glow_soft, ramp, ramp0: 0.8, ramp1: 0.6, intensity: [2.6, 3.4], priority: 1 },
    head: { life: [0.06, 0.08], size: [2, 2.3], sprite: SPR.star_4pt, ramp, ramp0: 0.9, ramp1: 0.8, intensity: 4, priority: 1 },
    ring: { life: [0.55, 0.65], size: [1.2, 1.3], sizeEnd: 8, sprite: SPR.shockwave_thin, orient: Orient.Ground, ramp, ramp0: 0.8, ramp1: 0.65, intensity: 2.8, fadeIn: 0.02, priority: 1 },
    ringDark: { blend: 'alpha', life: [0.55, 0.65], size: [1.2, 1.3], sizeEnd: 7.5, sprite: SPR.shockwave_thick, orient: Orient.Ground, ramp, ramp0: 0.3, ramp1: 0.25, intensity: 1, alpha: 0.55, fadeIn: 0.02, priority: 1 },
    spark: { life: [0.5, 0.9], size: [0.1, 0.18], speed: [6, 13], drag: 2, gravity: 4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp, ramp0: 1, ramp1: 0.75, intensity: [4, 7], priority: 2 },
    aura: { life: [0.8, 1.2], size: [0.22, 0.36], sprite: SPRG.sparkle, ramp, ramp0: 0.85, ramp1: 0.7, intensity: [3, 4.5], fadeIn: 0.1, fadeOut: 0.5, priority: 3 },
    charge: IMPACT.map((T) => ({ life: [T, T], size: [7, 7], sizeEnd: 0.05, sizePow: 0.7, sprite: SPR.shockwave_thick, orient: Orient.Ground, ramp, ramp0: 0.8, ramp1: 0.95, intensity: 2.4, fadeIn: 0.25, fadeOut: 0.05, priority: 1 } as PSpec)),
    hand: { life: [0.18, 0.24], size: [0.9, 1.1], sprite: SPR.glow_soft, ramp, ramp0: 0.85, ramp1: 0.7, intensity: 2.6, fadeIn: 0.05, priority: 2 },
  };
}
const STAR: PSpec = { life: [0.4, 0.5], size: [5, 5.5], sizeEnd: 1.4, sprite: SPR.star_6pt, ramp: RAMP.light, ramp0: 0.9, ramp1: 0.75, intensity: 2.2, fadeIn: 0.02, priority: 1 };
const GOLD_RING: PSpec = { life: [0.8, 0.9], size: [1.5, 1.6], sizeEnd: 14, sprite: SPR.shockwave_thick, orient: Orient.Ground, ramp: RAMP.light, ramp0: 1, ramp1: 0.8, intensity: 2.6, fadeIn: 0.02, priority: 1 };

class AscendVisual extends OneShotVisual {
  mode: Mode = Mode.Evolve;
  a: ElementId = 'fire'; b: ElementId = 'fire';
  private colA!: MeshFx; private colB!: MeshFx; private sigA!: Decal; private sigB!: Decal | null;
  private hl: VLight | null = null; private hit = false; private aimRate = 0; private gl!: Decal;

  protected onStart(): void {
    const m = this.mode, A = LOOK[this.a], B = LOOK[this.b];
    this.duration = DURATION[m]; this.hit = false;
    const gy = this.em.groundY;
    this.sigA = this.decal(DecalType.Sigil); this.sigA.x = this.x; this.sigA.z = this.z; this.sigA.size(1.6); this.sigA.cell = 1;
    this.sigA.color = A.sig; this.sigA.color2 = A.sig2; this.sigA.spin = 0.9; this.sigA.p0 = 0; this.sigA.p3 = 6; this.sigA.commit();
    this.sigB = null;
    if (m !== Mode.Evolve) {
      const s = this.sigB = this.decal(DecalType.Sigil); s.x = this.x; s.z = this.z; s.size(1.1); s.cell = 2;
      s.color = B.sig; s.color2 = B.sig2; s.spin = -1.3; s.p0 = 0; s.p3 = 6; s.commit();
    }
    this.gl = this.decal(DecalType.Glow); this.gl.x = this.x; this.gl.z = this.z; this.gl.size(1.2); this.gl.color = A.col; this.gl.alpha = 0; this.gl.commit();
    this.em.at(this.x, gy + 0.08, this.z); this.sys.particles.point(A.charge[m], 1, this.em);
    if (m !== Mode.Evolve) { this.em.size = 0.8; this.sys.particles.point(B.charge[m], 1, this.em); this.em.size = 1; }
    this.colA = this.mesh(Geo.beam(32, 8), A.column); this.colA.mesh.position.set(this.x, gy, this.z); this.colA.mesh.scale.set(0.01, 0.01, 0.01); this.colA.alpha = 0;
    this.colB = this.mesh(Geo.beam(24, 6), B.core); this.colB.mesh.position.set(this.x, gy, this.z); this.colB.mesh.scale.set(0.01, 0.01, 0.01); this.colB.alpha = 0;
    const c = A.col;
    this.hl = this.sys.lights.hold(this.x, gy + 1.6, this.z, c[0], c[1], c[2], 18, 8, 0.35, 0);
    this.aimRate = 0;
  }

  protected override onTick(dt: number): void {
    const m = this.mode, A = LOOK[this.a], B = LOOK[this.b], P = this.sys.particles, em = this.em;
    const f = this.sys.focus, gy = this.sys.ground(f.x, f.z);
    // follow the player (the decals and columns stay where the change happened; the aura follows)
    const a = this.age, T = IMPACT[m], big = m === Mode.Legendary ? 1.35 : 1;
    em.groundY = gy;

    if (a < T) {
      // ---- charge ----
      const k = a / T;
      if (m === Mode.Evolve) {
        em.at(f.x, gy + 0.2, f.z);
        P.orbit(A.mote, 90 * dt, em, 2.2, 3.4, [3, 5], [-6, -4.5], [1.2, 2.6]);
      } else {
        // two streams spiralling in from opposite sides
        const r = (m === Mode.Legendary ? 6.5 : 5.5) * Math.pow(1 - k, 1.15) + 0.2, th = k * 5.2, y = gy + 0.5 + 1.1 * k;
        for (let s = 0; s < 2; s++) {
          const L = s === 0 ? A : B, ang = th + s * Math.PI;
          em.at(f.x + Math.cos(ang) * r, y, f.z + Math.sin(ang) * r);
          P.point(L.head, 1, em); em.size = 1 + k * 0.5; P.sphere(L.streak, 3, em, 0.15); em.size = 1;
        }
      }
      this.sigA.p0 = clamp01(k * 1.3); this.sigA.size(1.6 + k * 0.8); this.sigA.x = f.x; this.sigA.z = f.z; this.sigA.commit();
      if (this.sigB) { this.sigB.p0 = clamp01(k * 1.3); this.sigB.x = f.x; this.sigB.z = f.z; this.sigB.commit(); }
      if (this.hl) { this.hl.set(f.x, gy + 1.6, f.z); this.hl.intensity = 18 + 40 * k; }
      this.gl.x = f.x; this.gl.z = f.z; this.gl.size(1.2 + 1.2 * k); this.gl.alpha = 0.5 * k; this.gl.commit();
      return;
    }

    if (!this.hit) { this.hit = true; this.impact(f.x, gy, f.z); }
    const t = a - T, grow = easeOut(clamp01(t / 0.22)), out = 1 - smooth(0.55, m === Mode.Evolve ? 0.9 : 1.05, t);
    const H = (m === Mode.Evolve ? 14 : 22) * big;
    this.colA.mesh.scale.set((m === Mode.Evolve ? 1.2 : 1.7) * big * (0.6 + 0.4 * grow), H * grow, (m === Mode.Evolve ? 1.2 : 1.7) * big * (0.6 + 0.4 * grow));
    this.colA.alpha = out; this.colA.erode = 0.2 + smooth(0.4, 1.05, t) * 0.75;
    this.colB.mesh.scale.set(0.38 * big, (H + 3) * grow, 0.5 * big); this.colB.alpha = out * (m === Mode.Evolve ? 0.8 : 1);
    const sOut = 1 - smooth(0.6, 1.1, t);
    this.sigA.size((2.4 + (m === Mode.Evolve ? 3.0 : 4.2) * big * easeOut(clamp01(t / 0.5)))); this.sigA.p0 = 1; this.sigA.alpha = sOut; this.sigA.commit();
    if (this.sigB) { this.sigB.size(1.6 + 2.6 * big * easeOut(clamp01(t / 0.6))); this.sigB.p0 = 1; this.sigB.alpha = sOut; this.sigB.commit(); }

    // ---- aura on the character + the staff hand ----
    if (a < AURA_END[m]) {
      const fade = 1 - smooth(AURA_END[m] - 0.8, AURA_END[m], a);
      const rate = (m === Mode.Evolve ? 30 : 40) * fade;
      em.at(f.x, gy + 0.2, f.z);
      P.orbit(A.aura, rate * dt, em, 0.6, 0.9, [2, 3.5], [0, 0.1], [0.8, 1.8], 0, 0.4);
      if (m !== Mode.Evolve) P.orbit(B.aura, rate * dt, em, 0.5, 0.8, [-3.5, -2], [0, 0.1], [0.8, 1.8], 0, 0.4);
      this.aimRate += 14 * dt * fade;
      if (this.aimRate >= 1) {
        this.aimRate -= 1;
        em.at(f.x + 0.35, gy + 1.45, f.z + 0.1); P.point(m !== Mode.Evolve && (a * 7 | 0) % 2 ? B.hand : A.hand, 1, em);
      }
      this.gl.x = f.x; this.gl.z = f.z; this.gl.size(m === Mode.Evolve ? 1.8 : 2.3); this.gl.alpha = (0.45 + 0.5 * (1 - smooth(0, 0.6, t))) * fade; this.gl.commit();
      if (this.hl) { this.hl.set(f.x, gy + 1.7, f.z); this.hl.intensity = (m === Mode.Evolve ? 14 : 22) * fade + 30 * (1 - smooth(0, 0.5, t)); }
    } else { this.gl.alpha = 0; this.gl.commit(); if (this.hl) { this.hl.release(0.3); this.hl = null; } }
  }

  private impact(x: number, gy: number, z: number): void {
    const m = this.mode, A = LOOK[this.a], B = LOOK[this.b], P = this.sys.particles, em = this.em, sys = this.sys;
    const big = m === Mode.Legendary ? 1.35 : 1;
    em.at(x, gy + 0.06, z);
    em.size = m === Mode.Evolve ? 1 : 1.35 * big; P.point(A.ring, 1, em); P.point(A.ringDark, 1, em);
    if (m !== Mode.Evolve) { em.size = 0.95 * big; P.point(B.ring, 1, em); }
    if (m === Mode.Legendary) { em.size = 1; P.point(GOLD_RING, 1, em); }
    em.size = 1;
    em.at(x, gy + 1.2, z);
    P.sphere(A.spark, m === Mode.Evolve ? 26 : 30, em, 0.3, 0.8);
    if (m !== Mode.Evolve) P.sphere(B.spark, 30, em, 0.3, 0.8);
    if (m === Mode.Legendary) { em.at(x, gy + 2.2, z); P.point(STAR, 1, em); }
    if (sys.budget.allow(1)) sys.screen.shock(x, gy + 0.3, z, (m === Mode.Evolve ? 7 : 10) * big, m === Mode.Evolve ? 0.035 : 0.05, 0.55);
    const c = A.col, d = B.col;
    sys.lights.pulse(x, gy + 2.5, z, c[0], c[1], c[2], m === Mode.Evolve ? 70 : 110, 12 * big, 0.02, 0.15, 0.8, 0);
    if (m !== Mode.Evolve) {
      sys.lights.pulse(x, gy + 1.0, z, d[0], d[1], d[2], 80, 10 * big, 0.02, 0.15, 0.8, 0);
      sys.feedback.shake(m === Mode.Legendary ? 0.3 : 0.22);   // on top of the scene's own 0.5 kick for any spell change
    }
  }

  override releaseLayers(fade = 0): void { if (this.hl) { this.hl.release(0.2); this.hl = null; } super.releaseLayers(fade); }
}

export function registerAscend(sys: VfxSystem): void {
  sys.registerOneShot('ascend', () => new AscendVisual());
  sys.on('spellChange', '*', (s, ev) => {
    const e = ev as Extract<SimEvent, { t: 'spellChange' }>;
    const mode = e.change === 'evolve' ? Mode.Evolve : e.change === 'fuse' ? Mode.Fuse : e.change === 'legendary' ? Mode.Legendary : -1;
    if (mode < 0) return;
    const els = SPELLS[e.spellId]?.elements; if (!els || els.length === 0) return;
    const v = s.oneShot<AscendVisual>('ascend'); if (!v) return;
    v.mode = mode as Mode; v.a = els[0]; v.b = els[1] ?? els[0];
    v.x = s.focus.x; v.y = s.focus.y; v.z = s.focus.z; v.seed = s.rng.next(); v.start();
  });
}


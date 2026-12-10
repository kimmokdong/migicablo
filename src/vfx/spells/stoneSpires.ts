// 대지 송곳 stoneSpires (earth). Manual-casting version: ground-targeted, delayed, heavy.
//   'spireTelegraph'  player-coloured ground warning at the aim point (radius = outer radius, data[0] = delay s). Ochre —
//                     never the hostile red. A glow ring marks the edge, cracks creep inward as the delay runs out.
//   'stoneSpire'      one spire: phase 0 pending → 1 erupting (edge = thrust) → 3 aftershock (edge = second thrust).
//                     radius = eruption radius. Basalt wedges thrust up, dust + rock chips, crack decal, short warm light.
//   'stonePillar'     obstacle left by the last spire (radius 0.8, data[0] = contacts 0..3 → more glowing seams).
//   burst 'pillarBlast'  pillar detonation: rock burst + dust ring.
// Layers: MESH faceted wedges (alpha, earth ramp, cracks) + additive seam shell · PARTICLES dust (alpha), chips, embers
// · GROUND crack decals / glow ring / shock ring · LIGHT.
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
  ramp: RAMP.earth, rampLo: 0.18, rampHi: 0.62, rampGain: 1.0, intensity: 0.85, dark: 0.85, alpha: 1,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', noiseB: [2, 2, 0, 0], chanB: 'worley', mix: 0.45, distort: 0,
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [2.2, 0.35, 0, 0], side: 'front',
};
const SEAM: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.7, rampHi: 0.98, rampGain: 2.2, intensity: 1.6,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', mix: 0, erode: [0.45, 0.2, 0.02, 0], fresnel: [2.0, 0.3, 0, 0.5], side: 'front',
};
const DUST: PSpec = { blend: 'alpha', life: [0.7, 1.3], size: [0.7, 1.2], sizeEnd: 2.6, speed: [0.6, 2.4], drag: 2.2, gravity: -0.3, sprite: SPRG.smoke, spin: [0.2, 0.8], ramp: RAMP.earth, ramp0: 0.42, ramp1: 0.3, rampTex: 0.5, intensity: 0.8, alpha: [0.22, 0.38], fadeIn: 0.08, fadeOut: 0.5, ground: true, priority: 2 };
const CHIP: PSpec = { blend: 'alpha', life: [0.6, 1.1], size: [0.14, 0.34], speed: [3, 8], gravity: 16, drag: 0.4, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.45, ramp1: 0.3, rampTex: 0.6, intensity: 0.9, alpha: 1, fadeOut: 0.8, ground: true, priority: 1 };
const EMBER: PSpec = { life: [0.35, 0.7], size: [0.07, 0.14], speed: [2, 6], gravity: 6, drag: 1, sprite: SPR.star_4pt, ramp: RAMP.earth, ramp0: 0.95, ramp1: 0.6, intensity: [2, 3.2], fadeOut: 0.5, ground: true, priority: 2 };
const RING_DUST: PSpec = { ...DUST, life: [0.5, 0.9], size: [0.5, 0.8], sizeEnd: 1.8, speed: [3, 5], alpha: [0.16, 0.26] };

/** Ground warning at the aim point. */
class SpireTelegraph extends EntityVisual {
  private ring!: Decal; private cracks!: Decal;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2;
    this.ring = this.decal(DecalType.GlowRing); this.ring.color = [OCHRE[0] * 1.4, OCHRE[1] * 1.4, OCHRE[2] * 1.4]; this.ring.p2 = 0.045; this.ring.fadeIn = 0.06;
    this.cracks = this.decal(DecalType.Cracks); this.cracks.cell = RAMP.earth; this.cracks.color = [1.6, 1.1, 0.5]; this.cracks.seed = this.rng.next();
    this.place(s);
  }
  private place(s: FxState): void {
    const delay = s.dataLen > 0 && s.data[0] > 0 ? s.data[0] : 0.45, k = clamp01(s.age / delay);
    this.ring.x = s.x; this.ring.z = s.z; this.ring.size(s.radius); this.ring.alpha = 0.55 + 0.45 * k; this.ring.commit();
    this.cracks.x = s.x; this.cracks.z = s.z; this.cracks.size(s.radius); this.cracks.p0 = 0.15 + 0.85 * k; this.cracks.alpha = 0.35 + 0.65 * k; this.cracks.commit();
  }
  protected onUpdate(s: FxState): void { this.place(s); }
  protected override onEnd(): void { this.ring.fadeAway(this.sys.time, 0.2); this.cracks.fadeAway(this.sys.time, 0.2); }
}

interface Wedge { rock: MeshFx; seam: MeshFx; ox: number; oz: number; h: number; w: number; lean: number; yaw: number; delay: number; }

/** One spire: a cluster of basalt wedges thrust out of the ground. */
class StoneSpire extends EntityVisual {
  private wedges: Wedge[] = []; private phase = 0; private t0 = -1; private gy = 0; private scar: Decal | null = null;
  protected onInit(s: FxState): void {
    this.endDuration = 0.45; this.wedges.length = 0; this.phase = 0; this.t0 = -1; this.scar = null;
    this.gy = this.sys.ground(s.x, s.z);
    if (s.phase >= 1) this.erupt(s, false);
  }
  private erupt(s: FxState, again: boolean): void {
    const sys = this.sys, r = s.radius, rng = this.rng;
    this.t0 = this.age;
    if (!this.wedges.length) {
      const n = r > 2 ? 7 : 5;
      for (let i = 0; i < n; i++) {
        const centre = i === 0, a = rng.next() * TAU, d = centre ? 0 : r * (0.3 + rng.next() * 0.45);
        const rock = this.mesh(Geo.cone(6, 5), ROCK, 'alpha'), seam = this.mesh(Geo.cone(6, 5), SEAM, 'add', 2);
        this.wedges.push({ rock, seam, ox: Math.cos(a) * d, oz: Math.sin(a) * d, h: (centre ? 2.6 : 1.2 + rng.next() * 1.1) * (0.75 + r * 0.22), w: (centre ? 0.55 : 0.3 + rng.next() * 0.2) * (0.7 + r * 0.2), lean: centre ? 0.05 : 0.2 + rng.next() * 0.35, yaw: a, delay: centre ? 0 : rng.next() * 0.07 });
      }
    }
    const em = this.em; em.at(s.x, this.gy + 0.1, s.z); em.groundY = this.gy; em.vx = em.vz = 0; em.vy = 2.5;
    sys.particles.sphere(DUST, 7 + r * 3, em, r * 0.5, 0.3);
    sys.particles.sphere(CHIP, 8 + r * 4, em, r * 0.35, 0.6);
    sys.particles.sphere(EMBER, 6 + r * 3, em, r * 0.3, 0.7);
    em.vy = 0; sys.particles.ring(RING_DUST, 10 + r * 4, em, r * 0.7);
    sys.lights.pulse(s.x, this.gy + 0.8, s.z, OCHRE[0], OCHRE[1], OCHRE[2], again ? 26 : 42, 5 + r * 1.5, 0.02, 0.06, 0.35, 2);
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = s.x; sh.z = s.z; sh.size(r * 1.5); sh.color = [0.9, 0.6, 0.25]; sh.p2 = 0.25; sh.p3 = 0.1; sh.spawn = sys.time; sh.life = 0.4; sh.commit();
    if (!this.scar) {
      const c = sys.decals.alloc(DecalType.Cracks); c.x = s.x; c.z = s.z; c.size(r * 1.25); c.cell = RAMP.earth; c.color = [1.3, 0.85, 0.35]; c.p0 = 1; c.seed = rng.next();
      c.spawn = sys.time; c.fadeIn = 0.05; c.life = 3.2; c.fadeOut = 1.6; c.commit(); this.scar = c;
    }
    sys.feedback.shake(0.12 + r * 0.05);
  }
  private pose(endT: number): void {
    if (this.t0 < 0) return;
    const t = this.age - this.t0, s = this.s;
    for (const w of this.wedges) {
      const up = easeOut((t - w.delay) / 0.09), sink = 1 - smooth(0, 1, endT) * 0.85;
      const h = w.h * up * sink, x = s.x + w.ox, z = s.z + w.oz;
      for (const m of [w.rock, w.seam]) { m.mesh.position.set(x, this.gy - 0.15, z); m.mesh.rotation.set(Math.cos(w.yaw) * w.lean, w.yaw, -Math.sin(w.yaw) * w.lean); m.mesh.scale.set(w.w, Math.max(0.001, h), w.w); }
      w.seam.mesh.scale.multiplyScalar(1.03);
      w.seam.alpha = (1 - smooth(0.05, 0.5, t)) * (1 - endT); w.rock.alpha = 1 - smooth(0.6, 1, endT);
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
    this.rock = this.mesh(Geo.cone(7, 6), ROCK, 'alpha'); this.seam = this.mesh(Geo.cone(7, 6), SEAM, 'add', 2);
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

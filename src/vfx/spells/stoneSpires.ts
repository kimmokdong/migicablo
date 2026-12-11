// 대지 송곳 stoneSpires (earth). Manual-casting version: ground-targeted, delayed, heavy.
//   'spireTelegraph'  player-coloured ground warning at the aim point (radius = outer radius, data[0] = delay s). Ochre —
//                     never the hostile red. A glow ring marks the edge, cracks creep inward as the delay runs out.
//   'stoneSpire'      one spire: phase 0 pending → 1 erupting (edge = thrust) → 3 aftershock (edge = second thrust).
//                     radius = eruption radius. Basalt wedges thrust up, dust + rock chips, crack decal, short warm light.
//   'stonePillar'     obstacle left by the last spire (radius 0.8, data[0] = contacts 0..3 → more glowing seams).
//   burst 'pillarBlast'  pillar detonation: rock burst + dust ring.
// tectonicShift 지각 변동 (spellId): the same basalt language grown up. Telegraph = a ring at the centre spire's radius
// (+ the Lv2 ring of 8) and crack lines along the fault (Lv3: the X), creeping in over the delay. At the eruption the
// fault TEARS OPEN from the centre outward at the spires' pace (0.05 s / 1.3 m): one long glowing crack decal per line
// that outlives the spires, with dust kicked up along the running front. The centre spire is taller and broader; the
// many small fault / ring spires are cheap (3 wedges, no seam shell, no light, no own crack scar) so up to ~29 of them
// stay inside the mesh budget. data[3] = 1 (a line's end spire, leaves rubble): an extra spray of rock chips + dust.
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
// tectonicShift: warm sandstone (#C9A26B / #8A6A3E) with amber in the cracks, so the pattern reads from above and the
// enemies among the spires stay visible
const TECT_ROCK: SurfacePreset = {
  ...ROCK, rampLo: 0.3, rampHi: 0.66, rampGain: 1.2, intensity: 1.0, dark: 0.85, tint: [0.62, 0.8, 1.3], heatV: [0.6, 1.4],
  erode: [-0.3, 0.1, 0.05, 0.3], fresnel: [1.6, -0.5, 0, 0],
};
const SEAM: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.7, rampHi: 0.98, rampGain: 2.2, intensity: 1.6,
  noiseA: [1.5, 1.2, 0, 0], chanA: 'cracks', mix: 0, erode: [0.45, 0.2, 0.02, 0], fresnel: [2.0, 0.3, 0, 0.5], side: 'front',
};
const DUST: PSpec = { blend: 'alpha', life: [0.7, 1.3], size: [0.7, 1.2], sizeEnd: 2.6, speed: [0.6, 2.4], drag: 2.2, gravity: -0.3, sprite: SPRG.smoke, spin: [0.2, 0.8], ramp: RAMP.earth, ramp0: 0.42, ramp1: 0.3, rampTex: 0.5, intensity: 0.8, alpha: [0.22, 0.38], fadeIn: 0.08, fadeOut: 0.5, ground: true, priority: 2 };
const CHIP: PSpec = { blend: 'alpha', life: [0.6, 1.1], size: [0.14, 0.34], speed: [3, 8], gravity: 16, drag: 0.4, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.45, ramp1: 0.3, rampTex: 0.6, intensity: 0.9, alpha: 1, fadeOut: 0.8, ground: true, priority: 1 };
const EMBER: PSpec = { life: [0.35, 0.7], size: [0.07, 0.14], speed: [2, 6], gravity: 6, drag: 1, sprite: SPR.star_4pt, ramp: RAMP.earth, ramp0: 0.95, ramp1: 0.6, intensity: [2, 3.2], fadeOut: 0.5, ground: true, priority: 2 };
const RING_DUST: PSpec = { ...DUST, life: [0.5, 0.9], size: [0.5, 0.8], sizeEnd: 1.8, speed: [3, 5], alpha: [0.16, 0.26] };

const FAULT_STEP = 1.3, FAULT_T = 0.05;          // tectonicShift line spacing (m) and eruption step (s)
const FAULT_DUST: PSpec = { ...DUST, life: [0.6, 1.0], size: [0.6, 1.0], sizeEnd: 2.2, speed: [0.8, 2.2], alpha: [0.2, 0.32], priority: 1 };

/** Ground warning at the aim point. */
class SpireTelegraph extends EntityVisual {
  private ring!: Decal; private cracks!: Decal;
  private tect = false; private lines: Decal[] = []; private ring2: Decal | null = null;
  private fault: (Decal | null)[] = [null, null]; private ext = 0; private r0 = 0; private gen: number[] = [0, 0];
  protected onInit(s: FxState): void {
    this.endDuration = 0.2;
    this.tect = s.spellId === 'tectonicShift';
    this.ring = this.decal(DecalType.GlowRing); this.ring.color = [OCHRE[0] * 1.4, OCHRE[1] * 1.4, OCHRE[2] * 1.4]; this.ring.p2 = 0.045; this.ring.fadeIn = 0.06;
    this.cracks = this.decal(DecalType.Cracks); this.cracks.cell = RAMP.earth; this.cracks.color = [1.6, 1.1, 0.5]; this.cracks.seed = this.rng.next();
    this.lines.length = 0; this.ring2 = null; this.fault[0] = this.fault[1] = null;
    if (this.tect) {
      this.endDuration = 0.4;
      const cr = s.dataLen > 1 && s.data[1] > 0 ? s.data[1] : 3;
      this.r0 = cr; this.ext = cr * 0.6 + Math.floor(s.radius / FAULT_STEP) * FAULT_STEP + 0.6;
      const n = s.level >= 3 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const d = this.decal(DecalType.Cracks); d.cell = RAMP.earth; d.color = [1.5, 1.0, 0.45]; d.seed = this.rng.next(); d.fadeIn = 0.06;
        this.lines.push(d);
      }
      if (s.level >= 2) { const r2 = this.ring2 = this.decal(DecalType.GlowRing); r2.color = [OCHRE[0], OCHRE[1], OCHRE[2]]; r2.p2 = 0.03; r2.fadeIn = 0.1; }
    }
    this.place(s);
  }
  private place(s: FxState): void {
    const delay = s.dataLen > 0 && s.data[0] > 0 ? s.data[0] : 0.45, k = clamp01(s.age / delay);
    const rr = this.tect ? this.r0 : s.radius;
    this.ring.x = s.x; this.ring.z = s.z; this.ring.size(rr); this.ring.alpha = 0.55 + 0.45 * k; this.ring.commit();
    this.cracks.x = s.x; this.cracks.z = s.z; this.cracks.size(rr); this.cracks.p0 = 0.15 + 0.85 * k; this.cracks.alpha = 0.35 + 0.65 * k; this.cracks.commit();
    if (!this.tect) return;
    for (let i = 0; i < this.lines.length; i++) {
      const d = this.lines[i], dx = i === 0 ? s.dx : -s.dz, dz = i === 0 ? s.dz : s.dx;
      d.x = s.x; d.z = s.z; d.hx = 0.75; d.hz = this.ext * (0.35 + 0.65 * k); d.rot = Math.atan2(-dx, dz);
      d.p0 = 0.1 + 0.6 * k; d.alpha = 0.3 + 0.5 * k; d.commit();
    }
    const r2 = this.ring2;
    if (r2) { r2.x = s.x; r2.z = s.z; r2.size(this.r0 + 1.1 * 0.6 + 0.9); r2.alpha = 0.25 + 0.4 * k; r2.commit(); }
  }
  protected onUpdate(s: FxState): void { this.place(s); }
  protected override onEnd(s: FxState): void {
    const now = this.sys.time;
    this.ring.fadeAway(now, 0.2); this.cracks.fadeAway(now, 0.2);
    for (const d of this.lines) d.fadeAway(now, 0.15);
    this.ring2?.fadeAway(now, 0.2);
    if (!this.tect) return;
    // the fault tears open: one long crack per line (NOT owned: it outlives the telegraph and fades on its own)
    for (let i = 0; i < this.lines.length; i++) {
      const dx = i === 0 ? s.dx : -s.dz, dz = i === 0 ? s.dz : s.dx;
      const c = this.sys.decals.alloc(DecalType.Cracks);
      c.x = s.x; c.z = s.z; c.hx = 1.1; c.hz = this.r0; c.rot = Math.atan2(-dx, dz); c.cell = RAMP.earth; c.color = [1.0, 0.6, 0.22];
      c.p0 = 1; c.seed = this.rng.next(); c.spawn = now; c.fadeIn = 0.04; c.life = 4.2; c.fadeOut = 2.2; c.commit();
      this.fault[i] = c; this.gen[i] = c.gen;
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void {
    if (!this.tect) return;
    const T = this.endDuration, el = t * T;                                   // seconds since the eruption
    const front = Math.min(this.ext, this.r0 * 0.6 + (Math.max(0, el - 0.08) / FAULT_T) * FAULT_STEP);
    const P = this.sys.particles, em = this.em;
    for (let i = 0; i < 2; i++) {
      const c = this.fault[i]; if (!c) continue;
      if (c.gen !== this.gen[i]) { this.fault[i] = null; continue; }
      c.hz = Math.max(this.r0, front + 0.3); c.commit();
      if (dt <= 0 || front >= this.ext) continue;
      const dx = i === 0 ? s.dx : -s.dz, dz = i === 0 ? s.dz : s.dx;
      for (let k = -1; k <= 1; k += 2) {                                    // dust kicked up at the running front
        const x = s.x + dx * front * k, z = s.z + dz * front * k, gy = this.sys.ground(x, z);
        em.at(x, gy + 0.15, z); em.groundY = gy; em.vx = dx * k * 2; em.vy = 1; em.vz = dz * k * 2;
        P.point(FAULT_DUST, 30 * dt, em);
      }
      em.vx = em.vy = em.vz = 0;
    }
    if (t >= 1) this.fault[0] = this.fault[1] = null;
  }
}

interface Wedge { rock: MeshFx; seam: MeshFx; ox: number; oz: number; h: number; w: number; lean: number; yaw: number; delay: number; }

/** One spire: a cluster of basalt wedges thrust out of the ground. */
class StoneSpire extends EntityVisual {
  private wedges: Wedge[] = []; private phase = 0; private t0 = -1; private gy = 0; private scar: Decal | null = null;
  private tect = false; private small = false;
  protected onInit(s: FxState): void {
    this.endDuration = 0.45; this.wedges.length = 0; this.phase = 0; this.t0 = -1; this.scar = null;
    this.tect = s.spellId === 'tectonicShift'; this.small = this.tect && s.radius < 2;
    this.gy = this.sys.ground(s.x, s.z);
    if (s.phase >= 1) this.erupt(s, false);
  }
  private erupt(s: FxState, again: boolean): void {
    const sys = this.sys, r = s.radius, rng = this.rng;
    this.t0 = this.age;
    if (!this.wedges.length) {
      const n = this.small ? 3 : r > 2 ? (this.tect ? 8 : 7) : 5;
      const big = this.tect && !this.small ? 1.3 : 1;             // tectonicShift centre: taller, broader
      for (let i = 0; i < n; i++) {
        const centre = i === 0, a = rng.next() * TAU, d = centre ? 0 : r * (0.3 + rng.next() * 0.45);
        const rock = this.mesh(Geo.cone(6, 5), this.tect ? TECT_ROCK : ROCK, 'alpha'), seam = this.small ? this.sys.meshes.nullFx : this.mesh(Geo.cone(6, 5), SEAM, 'add', 2);
        const sh = this.small ? 0.55 : 1, sw = this.small ? 0.75 : 1;   // small line / ring spires: short and slim
        this.wedges.push({ rock, seam, ox: Math.cos(a) * d * sw, oz: Math.sin(a) * d * sw, h: (centre ? 2.6 * big : 1.2 + rng.next() * 1.1) * (0.75 + r * 0.22) * sh, w: (centre ? 0.55 * big : 0.3 + rng.next() * 0.2) * (0.7 + r * 0.2) * sw, lean: centre ? 0.05 : 0.2 + rng.next() * 0.35, yaw: a, delay: centre ? 0 : rng.next() * 0.07 });
      }
    }
    const em = this.em; em.at(s.x, this.gy + 0.1, s.z); em.groundY = this.gy; em.vx = em.vz = 0; em.vy = 2.5;
    const pk = this.small ? 0.6 : 1, rubble = s.dataLen > 3 && s.data[3] > 0.5 && !again;
    sys.particles.sphere(DUST, (7 + r * 3) * pk, em, r * 0.5, 0.3);
    sys.particles.sphere(CHIP, (8 + r * 4) * pk + (rubble ? 14 : 0), em, r * 0.35, 0.6);
    sys.particles.sphere(EMBER, (6 + r * 3) * pk, em, r * 0.3, 0.7);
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
    // tectonicShift: the spires sink back soon after they erupt (small ones first), so overlapping casts never pile up;
    // an aftershock re-erupt resets t0 and they thrust up again
    const early = !this.tect ? 0 : this.small ? smooth(0.4, 0.7, t) : smooth(0.7, 1.1, t);
    const gone = Math.max(smooth(0, 1, endT), early);
    for (const w of this.wedges) {
      const up = easeOut((t - w.delay) / 0.09), sink = 1 - gone * (this.tect ? 0.95 : 0.85);
      const h = w.h * up * sink, x = s.x + w.ox, z = s.z + w.oz;
      const rm = w.rock.mesh, sm = w.seam.mesh;                    // (no per-frame array: up to ~29 spires × 3–8 wedges)
      rm.position.set(x, this.gy - 0.15, z); rm.rotation.set(Math.cos(w.yaw) * w.lean, w.yaw, -Math.sin(w.yaw) * w.lean); rm.scale.set(w.w, Math.max(0.001, h), w.w);
      sm.position.copy(rm.position); sm.rotation.copy(rm.rotation); sm.scale.copy(rm.scale);
      w.seam.mesh.scale.multiplyScalar(1.03);
      w.seam.alpha = (1 - smooth(0.05, 0.5, t)) * (1 - endT); w.rock.alpha = 1 - smooth(0.6, 1, gone);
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

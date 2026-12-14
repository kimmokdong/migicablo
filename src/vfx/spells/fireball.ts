// 화염구 fireball. FxEntity 'fireball' = travelling orb (x,y,z moving, dx/dz heading, radius = explosion radius, level).
// SimEvent burst kind 'fireball' = explosion (radius = gameplay radius; power = level/5 by convention, ≥ 0.99 → Lv5 extras).
// Orb: MESH flame shell(s) + white-hot core · PARTICLES embers, flame licks, smoke trail · RIBBON flame trail · LIGHT.
// Explosion: core flash → expanding eroding fire shell(s) · shock ring decal + distortion ring · stretched sparks with
// gravity · lingering dark smoke · scorch decal · light pulse · shake/flash. Lv5: triple shell + burning ground patch.
import { place, sculpt, strands } from '../core/sculpt';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth } from './common';

// Colour depth first: fire ramp 0.1 maroon · 0.4 red · 0.6–0.7 saturated orange · 0.8 yellow-orange · 0.95 white.
// Bodies are alpha-blended (they occlude, keep darks); additive only for the hot core, flash and sparks.
const ORB_SHELL: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.2, rampHi: 0.78, rampGain: 2.0, intensity: 2.2, dark: 0.85,
  noiseA: [3, 1.5, 0.15, -1.6], chanA: 'perlin', noiseB: [3, 2, 0.3, -0.9], chanB: 'swirl', mix: 0.6, distort: 0.5,
  erode: [0.3, 0.18, 0.06, 0.08], fresnel: [1.6, 0, 0.35, 0.0], displace: [0.25, 2, 1.2],
};
const ORB_CORE: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.72, rampHi: 0.9, rampGain: 2, intensity: 2.4,
  noiseA: [3, 2, 0.4, -2], chanA: 'perlin', mix: 0.2, erode: [0.05, 0.3, 0.02, 0], fresnel: [1.5, 0, 0.7, 0],
};
const BLAST: SurfacePreset = {     // alpha fire body: maroon edges → orange, ragged by displacement + erosion
  ramp: RAMP.fire, rampLo: 0.08, rampHi: 0.78, rampGain: 1.8, intensity: 2.4, dark: 0.9, heatV: [1.2, 0.8],
  noiseA: [3, 2, 0.1, -0.9], chanA: 'perlin', noiseB: [2, 2, -0.1, -0.5], chanB: 'worley', mix: 0.75, distort: 0.7,
  erode: [0.28, 0.15, 0.08, 0.06], fresnel: [1.2, 0.0, 0.85, 0.0], displace: [0.5, 2, 0.8],
};
const BLAST_HOT: SurfacePreset = { // additive inner heat, only in the first ~0.3 s
  ramp: RAMP.fire, rampLo: 0.5, rampHi: 0.8, rampGain: 2, intensity: 1.8,
  noiseA: [3, 2, 0.2, -1.2], chanA: 'perlin', noiseB: [2, 2, 0, -0.6], chanB: 'swirl', mix: 0.6, distort: 0.5,
  erode: [0.3, 0.2, 0.05, 0.05], fresnel: [1.6, 0, 0.6, 0], displace: [0.3, 2, 1.0],
};
const BLAST_SMOKE: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.08, rampHi: 0.3, rampGain: 1, intensity: 0.9, dark: 0.85,
  noiseA: [3, 2, 0.05, -0.3], chanA: 'perlin', noiseB: [2, 2, 0.1, -0.2], chanB: 'swirl', mix: 0.7, distort: 0.5,
  erode: [0.3, 0.25, 0.05, 0], fresnel: [1.5, 0, 0.4, 0], displace: [0.4, 2, 0.3],
};
// hellfire orb (fireball entity with tier 1 / spellId 'hellfire'): a heavier, darker orb — dark-crimson alpha shell
// with molten cracks (additive, 'cracks' channel) and a thick smoke-and-ember trail
const HF_SHELL: SurfacePreset = {
  ramp: RAMP.hellfire, rampLo: 0.12, rampHi: 0.55, rampGain: 1.6, intensity: 1.5, dark: 0.95,
  noiseA: [3, 1.5, 0.1, -1.2], chanA: 'perlin', noiseB: [3, 2, 0.2, -0.7], chanB: 'worley', mix: 0.6, distort: 0.4,
  erode: [0.18, 0.16, 0.05, 0.05], fresnel: [1.4, 0, 0.3, 0.0], displace: [0.18, 2, 0.9],
};
const HF_CRACK: SurfacePreset = {
  ramp: RAMP.hellfire, rampLo: 0.62, rampHi: 0.92, rampGain: 2.4, intensity: 2.2,
  noiseA: [2, 1.5, 0.05, -0.6], chanA: 'cracks', noiseB: [3, 2, 0.1, -0.8], chanB: 'perlin', mix: 0.35, distort: 0.25,
  erode: [0.42, 0.12, 0.03, 0.1], fresnel: [1.5, 0, 0.5, 0], displace: [0.18, 2, 0.9],
};
const HF_SMOKE: PSpec = { blend: 'alpha', life: [0.6, 1.0], size: [0.5, 0.8], sizeEnd: 1.9, sprite: SPRG.smoke, gravity: -1.0, drag: 1.2, spin: [0.2, 0.6], ramp: RAMP.dark, ramp0: 0.22, ramp1: 0.08, rampTex: 0.5, intensity: 1, alpha: [0.28, 0.4], fadeIn: 0.08, fadeOut: 0.4, priority: 2 };
const HF_EMBER: PSpec = { life: [0.6, 1.1], size: [0.07, 0.13], sizeEnd: 0.4, speed: [0.5, 2.5], gravity: -0.6, drag: 1.2, sprite: SPR.ember, ramp: RAMP.hellfire, ramp0: [0.7, 0.88], ramp1: 0.45, intensity: [2.5, 4], turb: 0.35, turbFreq: 1.5, fadeOut: 0.5, priority: 2 };
const FLASH: SurfacePreset = { ramp: RAMP.fire, rampLo: 0.82, rampHi: 0.9, intensity: 2.5, mix: 0, erode: [0, 0.2, 0.01, 0], fresnel: [1.3, 0, 0.8, 0], side: 'front' };

const TRAIL_EMBER: PSpec = { life: [0.35, 0.7], size: [0.08, 0.14], sizeEnd: 0.4, speed: [0.5, 2], gravity: 2, drag: 1.5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.fire, ramp0: [0.78, 0.9], ramp1: 0.5, intensity: [3, 5], turb: 0.12, turbFreq: 2, priority: 2 };
const TRAIL_LICK: PSpec = { blend: 'alpha', life: [0.2, 0.36], size: [0.6, 1.0], sizeEnd: 0.3, sprite: SPRG.flame, orient: Orient.Billboard, rot: [-0.4, 0.4], ramp: RAMP.fire, ramp0: [0.66, 0.76], ramp1: 0.3, rampTex: 0.8, intensity: [1.8, 2.4], alpha: [0.7, 0.9], additive: 0.5, fadeIn: 0.05, fadeOut: 0.3, priority: 1 };
const TRAIL_SMOKE: PSpec = { blend: 'alpha', life: [0.6, 1.0], size: [0.4, 0.7], sizeEnd: 2.4, sprite: SPRG.smoke, gravity: -1.2, drag: 1, ramp: RAMP.dark, ramp0: 0.28, ramp1: 0.12, intensity: 1, alpha: [0.3, 0.5], fadeIn: 0.1, fadeOut: 0.4, priority: 3 };

const SPARK: PSpec = { life: [0.5, 1.1], size: [0.07, 0.13], sizeEnd: 0.5, speed: [7, 16], gravity: 14, drag: 1.4, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.045, ramp: RAMP.fire, ramp0: [0.8, 0.92], ramp1: 0.5, intensity: [3.5, 6], fadeOut: 0.6, ground: true, priority: 1 };
const BURST_FLAME: PSpec = { blend: 'alpha', life: [0.35, 0.6], size: [1.1, 1.9], sizeEnd: 1.4, speed: [3, 6], drag: 3, gravity: -2, sprite: SPRG.flame, rot: [-0.8, 0.8], ramp: RAMP.fire, ramp0: [0.66, 0.78], ramp1: 0.2, rampTex: 0.85, intensity: [1.8, 2.4], alpha: [0.75, 0.95], additive: 0.45, fadeIn: 0.05, fadeOut: 0.35, priority: 1 };
const PUFF: PSpec = { blend: 'alpha', life: [2.0, 3.0], size: [1.4, 2.3], sizeEnd: [1.8, 2.5], speed: [1.5, 3.5], drag: 2.2, gravity: -1.0, sprite: SPRG.smoke, spin: [0.2, 0.7], ramp: RAMP.dark, ramp0: [0.3, 0.38], ramp1: 0.14, rampTex: 0.6, intensity: 1, alpha: [0.6, 0.8], fadeIn: 0.15, fadeOut: 0.5, delay: [0.1, 0.3], priority: 2 };
const PUFF_LIT: PSpec = { ...PUFF, life: [0.5, 0.8], ramp: RAMP.fire, ramp0: [0.4, 0.5], ramp1: 0.1, alpha: [0.5, 0.7], additive: 0.3, delay: [0.05, 0.12], priority: 3 };
const PATCH_FLAME: PSpec = { life: [0.4, 0.8], size: [0.6, 1.1], sizeEnd: 0.4, sprite: SPRG.flame, orient: Orient.Upright, speed: [1, 2], ramp: RAMP.fire, ramp0: [0.66, 0.76], ramp1: 0.3, rampTex: 0.8, intensity: [1.6, 2.2], fadeIn: 0.15, fadeOut: 0.5, priority: 2 };

// 불꽃은 앞쪽에서 갈라져 화염구를 감싸고 좁아지며 뒤쪽으로 길게 빠진다.
const FLAME_TIPS = strands(4, 22, 2.45, [2.9,1.33,0.22], [1.71,0.09,0.008], (i,u,w,p) => {
  const a = i*Math.PI/2+u*3.7, r = Math.sin(Math.PI*u)*(1.43+0.22*Math.sin(10*u+i))+0.38*w;
  p.set(r*Math.cos(a), r*Math.sin(a), 0.75-u*(4.6+i*0.62));
});

export class FireballVisual extends EntityVisual {
  private tips?: MeshFx;
  private shells: MeshFx[] = [];
  private core!: MeshFx;
  private trail!: Ribbon;
  private lamp!: VLight;
  private size = 0.45;
  private lv = 0;
  private heavy = false;

  protected onInit(s: FxState): void {
    this.endDuration = 0.35;
    this.lv = clamp01((s.level - 1) / 4);
    this.heavy = s.tier >= 1 || s.spellId === 'hellfire';
    // combat v3: the fireball is a rapid spell now (~2.2 casts/s) — a compact orb (one shell; two at Lv5), so a held
    // stream does not drown the costly spells; hellfire keeps its heavier orb
    this.size = this.heavy ? 0.82 + this.lv * 0.1 : s.kind === 'fireballGreat' ? 0.72 : 0.42 + this.lv * 0.1;
    this.shells.length = 0;
    this.tips = this.heavy ? undefined : this.threadMesh(FLAME_TIPS);
    if (this.heavy) {
      // dark crimson body + molten cracks on the same sphere, plus a faint outer flame skin
      const b = this.mesh(sculpt(Geo.sphere(32, 20), 'molten'), HF_SHELL, 'alpha'); b.seed = this.rng.next() * 9; this.shells.push(b);
      const o = this.mesh(Geo.comet(), ORB_SHELL, 'alpha', 2); o.seed = this.rng.next() * 9; o.intensity = 1.3; o.erode = 0.42; o.u.uRamp.value.x = RAMP.hellfire; this.shells.push(o);
      this.core = this.mesh(sculpt(Geo.sphere(32, 20), 'molten'), HF_CRACK); this.core.seed = this.rng.next() * 9;
    } else {
      const n = this.lv >= 0.99 ? 2 : 1;
      for (let i = 0; i < n; i++) { const m = this.mesh(Geo.comet(), ORB_SHELL, 'alpha'); m.seed = i * 3.7 + this.rng.next(); this.shells.push(m); }
      this.core = this.mesh(Geo.sphere(24, 16), ORB_CORE);
    }
    this.trail = this.ribbon(0);
    this.trail.tex = RibbonTex.Flame; this.trail.noise = 0.9; this.trail.scroll = 2.5; this.trail.uvScale = 0.6; this.trail.seed = this.rng.next();
    if (this.heavy) { this.trail.halo = [1.2, 0.1, 0.02]; this.trail.core = [2.2, 0.55, 0.08]; this.trail.coreWidth = 0.22; }
    else { this.trail.halo = [2.0, 0.22, 0.03]; this.trail.core = [3.0, 1.0, 0.18]; this.trail.coreWidth = 0.3; }
    this.trail.taper0 = 1; this.trail.taper1 = 0.045; this.trail.width = this.size * 0.99;
    this.lamp = this.light(s.x, s.y, s.z, 1, this.heavy ? 0.32 : 0.5, 0.1, this.heavy ? 22 : 30 + 20 * this.lv, this.heavy ? 6 : 7, 0.05, 2, 0.4);   // heavy (hellfire): dimmer, so enemies it passes keep their colour
  }
  protected onUpdate(s: FxState, dt: number): void {
    const t = this.sys.time, sz = this.size * (s.thickness ?? 1) * smooth(0, 0.08, this.age);
    if (this.tips) {
      place(this.tips, s.x, s.y, s.z, sz, sz, Math.atan2(s.dx,s.dz), 1.1);
      this.tips.mesh.rotation.z = t*5;
    }
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i], k = 1 + i * 0.28;
      m.mesh.position.set(s.x, s.y, s.z);
      // teardrop: stretched backwards along the heading
      m.mesh.scale.set(sz * k, sz * k, sz * k * 1.15);
      m.mesh.rotation.set(0, Math.atan2(s.dx, s.dz), t * (3 + i));
      m.mesh.position.x -= s.dx * sz * 0.25 * k; m.mesh.position.z -= s.dz * sz * 0.25 * k;
    }
    if (this.heavy) {
      // [0] dark body (round, slow roll), [1] outer flame skin trailing behind, core = molten cracks on the body
      const b = this.shells[0]; b.mesh.position.set(s.x, s.y, s.z); b.mesh.scale.setScalar(sz); b.mesh.rotation.set(t * 1.3, Math.atan2(s.dx, s.dz), 0);
      const o = this.shells[1]; o.mesh.scale.set(sz * 1.18, sz * 1.18, sz * 1.34);
      this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(sz * 1.01); this.core.mesh.rotation.copy(b.mesh.rotation);
    } else { this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(sz * 0.55); }
    this.trail.trailPush(s.x, s.y, s.z, 0.26, 17); this.trail.commit();
    this.lamp.set(s.x, s.y, s.z);
    const P = this.sys.particles, em = this.em;
    em.at(s.x, s.y, s.z); em.vx = s.vx * 0.15; em.vy = 0; em.vz = s.vz * 0.15; em.groundY = this.sys.ground(s.x, s.z);
    em.size = 0.8 + this.lv * 0.3;
    P.sphere(TRAIL_EMBER, (26 + 20 * this.lv) * dt, em, sz * 0.8, 0.3);
    // 매끈한 중심을 감싸다가 고속으로 뒤에 떨어지는 불티.
    if (!this.heavy) {
      em.vx = -s.dx*1.5; em.vz = -s.dz*1.5;
      P.ring(TRAIL_EMBER, 32*dt, em, sz*0.96, 0.58, 0.41, 1.25, 0.16);
    }
    em.vx = s.vx * 0.5; em.vz = s.vz * 0.5;
    P.sphere(TRAIL_LICK, (36 + 20 * this.lv) * dt, em, sz * 0.3);
    em.vx = s.vx * 0.05; em.vz = s.vz * 0.05;
    P.point(TRAIL_SMOKE, 14 * dt, em);
    if (this.heavy) {
      em.vx = s.vx * 0.1; em.vz = s.vz * 0.1; em.size = 1;
      P.sphere(HF_SMOKE, 14 * dt, em, sz * 0.6);
      P.sphere(HF_EMBER, 30 * dt, em, sz * 0.7, 0.2);
    }
    em.size = 1;
  }
  protected override onEnd(_s: FxState): void {
    for (const m of this.shells) m.release();
    this.core.release();
    this.tips?.release();
    this.shells.length = 0;
    this.trail.fadeAway(this.sys.time, 0.3);
    this.lamp.release(0.1);
  }
}

export class FireballExplosion extends OneShotVisual {
  private shells: MeshFx[] = [];
  private smoke!: MeshFx;
  private flash!: MeshFx;
  private lamp!: VLight;
  private patch: Decal | null = null;
  private big = false;
  /** hellfire blast / eruption: darker hellfire ramp, more smoke, no Lv5 ground patch (the burning ground is its own entity) */
  heavy = false;
  /** hellfireCombust: burning enemies pop often, close to other enemies — a small short light only */
  dim = false;
  /** combat v3: the rapid fireball (≈2.2 casts/s, r1.5–1.7) and the rapid hellfire impact (≈1.7/s, r2–2.2) are CRISP
   *  and modest — one body shell, no smoke dome, a short light, almost no shake — so they never drown the costly spells.
   *  The Great Orb (every 8th cast, r3.5) keeps the full explosion. */
  rapid = false;
  /** the Great Orb (burst kind fireballGreat): full multi-shell blast + burning ground patch */
  great = false;

  protected onStart(): void {
    const R = this.radius, sys = this.sys, P = sys.particles, em = this.em, gy = em.groundY;
    this.big = this.great && !this.heavy;
    const lvl = clamp01(this.power);
    this.duration = this.big ? 3.2 : this.rapid ? 0.9 : 1.6;
    const y = Math.max(this.y, gy + 0.4);
    // meshes
    this.flash = this.mesh(Geo.sphere(16, 12), FLASH);
    this.flash.mesh.position.set(this.x, y, this.z);
    this.shells.length = 0;
    const n = 1 + (this.big ? 3 : this.rapid ? 1 : lvl >= 0.6 ? 2 : 1);   // shell 0 = additive heat, then 1–3 alpha fire bodies
    const nn = this.heavy ? (this.rapid ? 2 : 3) : n;
    for (let i = 0; i < nn; i++) { const m = this.mesh(i === 0 ? Geo.sphere(32, 20) : Geo.blast(), i === 0 ? BLAST_HOT : BLAST, i === 0 ? 'add' : 'alpha', i <= 1 ? 1 : 2); m.seed = this.rng.next() * 9; m.mesh.position.set(this.x, y, this.z); m.mesh.rotation.set(this.rng.next() * 6, this.rng.next() * 6, 0); if (this.heavy && i > 0) m.u.uRamp.value.x = RAMP.hellfire; this.shells.push(m); }
    this.smoke = this.mesh(Geo.blast(), BLAST_SMOKE, 'alpha', 2); this.smoke.seed = this.rng.next() * 9; this.smoke.mesh.position.set(this.x, y, this.z);
    if (this.rapid) this.smoke.alpha = 0;   // rapid: no smoke dome (particles only)
    // ground
    const shock = this.decal(DecalType.Shock); shock.x = this.x; shock.z = this.z; shock.size(R * 1.25); shock.color = [2.2, 0.45, 0.08]; shock.p2 = 0.15; shock.p3 = 0.07; shock.life = this.rapid ? 0.3 : 0.45; if (this.rapid) shock.alpha = 0.7; shock.commit();
    const scorch = this.decal(DecalType.Scorch); scorch.x = this.x; scorch.z = this.z; scorch.size(R * 0.85); scorch.rot = this.rng.next() * 6;
    scorch.color = [0.02, 0.012, 0.01]; scorch.color2 = [1.4, 0.18, 0.02]; scorch.p0 = 1; scorch.seed = this.rng.next(); scorch.fadeIn = 0.1; scorch.life = this.big ? 9 : this.rapid ? 2.5 : 6; scorch.fadeOut = this.rapid ? 1.2 : 2.5; scorch.commit();
    const glow = this.decal(DecalType.Glow); glow.x = this.x; glow.z = this.z; glow.size(R * 1.6); glow.color = [1.2, 0.2, 0.03]; glow.life = 0.7; glow.fadeOut = 0.6; glow.commit();
    if (this.big) {
      const p = this.decal(DecalType.Cracks); p.x = this.x; p.z = this.z; p.size(R * 0.8); p.cell = RAMP.fire; p.color = [1.4, 0.9, 0.7]; p.p0 = 1; p.seed = this.rng.next(); p.fadeIn = 0.3; p.life = 3.2; p.fadeOut = 1.2; p.commit();
      this.patch = p;
    } else this.patch = null;
    if (!this.rapid || this.heavy) sys.screen.shock(this.x, gy, this.z, R * 1.6, this.rapid ? 0.025 : 0.05, 0.45, 0.12);
    const li = this.dim ? 18 : this.rapid ? (this.heavy ? 28 : 24) : this.heavy ? 45 : 60 + 50 * lvl;
    this.lamp = sys.lights.pulse(this.x, y + 1.5, this.z, 1, 0.35, 0.08, li, this.dim ? R * 2 : this.rapid ? R * 2.5 : this.heavy ? R * 3 : R * 4, 0.02, 0.06, this.dim ? 0.25 : this.rapid ? 0.15 : this.heavy ? 0.4 : 0.44, this.rapid ? 2 : 1);
    // particles
    em.at(this.x, y, this.z); em.vx = em.vy = em.vz = 0;
    em.size = R / 2.5;
    const rk = this.rapid ? 0.35 : 1;
    P.sphere(SPARK, (40 + 80 * lvl) * rk, em, 0.3, 0.45);
    P.sphere(BURST_FLAME, (18 + 12 * lvl) * (this.rapid ? 0.5 : 1), em, R * 0.3, 0.3);
    P.sphere(PUFF, this.rapid ? (this.heavy ? 3 : 2) : this.heavy ? 6 : 8 + 8 * lvl, em, R * 0.4, 0.5);   // hellfire: lighter so the burning ground stays visible
    if (!this.rapid) P.sphere(PUFF_LIT, 4 + 4 * lvl, em, R * 0.3, 0.3);
    if (!this.rapid && !this.heavy) P.ring(HF_EMBER, 10 + 8 * lvl, em, R * 0.58, 0.24, 0.75, 0.12, R * 0.24);
    if (this.heavy) P.sphere(HF_EMBER, this.rapid ? 12 : 30, em, R * 0.35, 0.8);
    em.size = 1;
    if (this.rapid) sys.feedback.shake(this.heavy ? 0.05 : 0.025);
    else { sys.feedback.shake(0.1 + 0.1 * lvl + (this.heavy ? 0.06 : 0) + (this.big ? 0.1 : 0)); sys.feedback.flash(1, 0.55, 0.25, 0.05 + 0.04 * lvl); }
  }
  protected override onTick(dt: number, t: number): void {
    const R = this.radius, a = this.age;
    // meshes are fully eroded after ~1.1 s: hand the draw calls back early (particles/decals keep the tail alive)
    if (a > 1.15 && this.flash.active) { this.flash.release(); for (const m of this.shells) m.release(); this.smoke.release(); }
    if (!this.flash.active) { this.patchTick(dt); return; }
    // flash: 0 → 0.6R in 60 ms, gone by 180 ms
    const f = smooth(0, 0.06, a) * (1 - smooth(0.06, 0.18, a));
    this.flash.mesh.scale.setScalar(R * (0.12 + 0.25 * easeOut(a / 0.08)) + 0.01);
    this.flash.alpha = f;
    for (let i = 0; i < this.shells.length; i++) {
      const m = this.shells[i];
      if (i === 0) {   // additive heat: fast, gone by ~0.35 s
        const g = easeOut(a / 0.15);
        m.mesh.scale.set(R * (0.15 + 0.4 * g), R * (0.15 + 0.32 * g), R * (0.15 + 0.4 * g));
        m.erode = 0.25 + smooth(0.03, 0.3, a) * 0.75;
        continue;
      }
      const d = (i - 1) * 0.05, g = easeOut((a - d) / (0.3 + i * 0.07)), k = 1 - (i - 1) * 0.14;
      // squashed dome hugging the ground, rising a little as it burns out
      m.mesh.scale.set(R * (0.3 + 0.72 * g) * k, R * (0.25 + 0.55 * g) * k, R * (0.3 + 0.72 * g) * k);
      m.mesh.position.y = this.em.groundY + R * 0.18 + a * 0.6;
      m.erode = 0.22 + smooth(0.1 + d, 0.75 + d, a) * 0.8;
      m.u.uRamp.value.z = 0.8 - smooth(0.35, 1.0, a) * 0.35;     // cools from orange to deep red as it erodes
      m.intensity = 2.1 - smooth(0.3, 1.0, a) * 0.6;
      m.alpha = a < d ? 0 : 1;
    }
    const sg = easeOut(a / 0.6);
    this.smoke.mesh.scale.setScalar(R * (0.35 + 0.65 * sg));
    this.smoke.mesh.position.y += dt * 0.6;
    this.smoke.erode = 0.25 + smooth(0.25, 1.5, a) * 0.75;
    this.smoke.alpha = this.rapid ? 0 : smooth(0.06, 0.25, a);
    this.patchTick(dt);
  }
  private patchTick(dt: number): void {
    if (this.big && this.patch && this.age < 2.6) {
      this.em.at(this.x, this.em.groundY + 0.1, this.z);
      this.sys.particles.disc(PATCH_FLAME, 22 * dt, this.em, this.radius * 0.7);
    }
  }
}

// 불씨 웅덩이는 중심에 남는 숯불, 불고리는 바깥 테두리에만 닿는 화염이다.
class FireGroundVisual extends EntityVisual {
  private ground!: Decal;
  protected onInit(s: FxState): void {
    const ring = s.kind === 'fireRing';
    const d = this.ground = this.decal(ring ? DecalType.FireRing : DecalType.Scorch);
    d.x = s.x; d.z = s.z; d.size(s.radius); d.seed = this.rng.next(); d.cell = RAMP.fire;
    d.color = ring ? [1.35, 0.74, 0.34] : [0.08, 0.025, 0.01];
    d.color2 = [1.75, 0.38, 0.04]; d.p2 = s.length / Math.max(0.01, 2 * s.radius); d.p3 = 1.35;
    this.onUpdate(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void {
    const d = this.ground, ring = s.kind === 'fireRing';
    d.p0 = s.power; d.alpha = s.power * (ring ? 0.92 : 0.46); d.commit();
    if (!dt || s.power <= 0) return;
    const em = this.em, gy = this.sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.09, s.z); em.groundY = gy;
    if (ring) this.sys.particles.ring(HF_EMBER, 22 * dt * s.power, em, s.radius - s.length * 0.5, 0.06, 0.65, 0.18, s.length * 0.4);
    else this.sys.particles.disc(TRAIL_EMBER, 5 * dt * s.power, em, s.radius * 0.86);
  }
}

export function registerFireball(sys: VfxSystem): void {
  sys.register('fireball', () => new FireballVisual());
  sys.register('fireballGreat', () => new FireballVisual());
  sys.register('emberPool', () => new FireGroundVisual());
  sys.register('fireRing', () => new FireGroundVisual());
  sys.registerOneShot('fireballExplosion', () => new FireballExplosion());
  // sim v1 burst kinds (docs/FX_CONTRACT.md §7): fireballExplosion / fireballGreat / kindling, plus the legacy 'fireball'
  for (const kind of ['fireball', 'fireballExplosion', 'fireballGreat', 'kindling', 'hellfireImpact', 'hellfireCombust', 'hellfireErupt']) {
    const heavy = kind === 'hellfireImpact' || kind === 'hellfireErupt';
    sys.on('burst', kind, (s, ev) => {
      const v = s.oneShot<FireballExplosion>('fireballExplosion'); if (!v) return;
      v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next(); v.heavy = heavy; v.dim = kind === 'hellfireCombust';
      v.great = kind === 'fireballGreat' || (ev.power >= 0.99 && ev.radius >= 3);
      v.rapid = !v.great && (kind === 'fireball' || kind === 'fireballExplosion' || kind === 'hellfireImpact');
      v.start();
    });
  }

}

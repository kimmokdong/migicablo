// Tier A fusions batch M5b, part 1 (docs/FX_CONTRACT.md §9.2.5): plasmaOrb 플라스마 구체 (fire + lightning),
// steamGeyser 증기 간헐천 (water + fire), meteorFall 유성 낙하 (fire + gravity; the meteor / pit reuse thermalShock /
// hellfire visuals, scaled up), solarFocus 태양 초점 (light + fire), blackFlame 흑염 (dark + fire), blazingBile 맹화
// 독액 (poison + fire), abyssGate 심연의 문 (water + dark), crystalConductor 결정 전도체 (ice + lightning).
//
// plasmaOrb       an orange plasma core inside a violet-blue lightning shell; with each bounce (data[1] charge) the
//                 core shrinks toward white-violet, the shell and crackle grow; crackling micro-arcs; a hot trail.
//                 plasmaBounce: sparks + a small ring tinted by charge; plasmaOverload: flash, radial arcs, shock ring;
//                 chain plasmaArc: arc bolts; plasmaPool (F3): violet-orange ground glow with ground crackles.
// steamGeyser     geyserRune: a visible rune sigil (teal water rune with an orange ember edge), a steam wisp when armed.
//                 steamEruption: a tall white steam jet + droplets + hot ring; steamColumn: a standing steam column (r2,
//                 the bolt-blocking volume) — or an ice pillar when frozen; scaldSplash burst: hot splash.
// meteorFall      meteorLens: a violet gravity ring (r7) with debris streaming inward and a light lens, an orange impact
//                 circle (length) filling with the progress. meteorImpact: big flash, rock + fire, shock, scorch.
// solarFocus      mirrors 6 m up (small gold panes) with thin beams converging on the focus; the focus heats from gold
//                 to white (ramp), a scorch grows under it. solarOverheat: flash + shock r5.
// blackFlame      blackFireball: black core with a violet-white rim, black smoke + violet sparks trail. Impact: black
//                 flames with a violet edge; soulfireBurst: violet-white ring; chain blackFlameLeap: a black-fire ribbon.
// blazingBile     bileBreath: a cone spray of green bile drops + mist (two cones at F2); bileSpot: an oily green-yellow
//                 Wet patch; bileFire: low fire on the patch; bileIgnition: pooled green-orange blasts.
// abyssGate       A: a dark-water whirlpool (shadow core, teal rim, spiral inflow) + a faint dashed link toward B;
//                 B: a smaller outflow whirlpool. chain abyssTeleport: dark streak A → arrival; abyssArrive: dark splash;
//                 abyssGeyser: a dark water column at B.
// crystalConductor crystalShard: one tiny ice-blue streak sprite per frame (rapid fire: no mesh, no ribbon);
//                 conductorPylon: a crystal pylon (faceted ice + electric rim); conductorWeb: re-struck electric fences
//                 along its links; pylonPulse: ring + sparks; pylonShatter: chips + arcs.
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

const em = new Emitter();
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
function shock(sys: VfxSystem, x: number, z: number, r: number, c: [number, number, number], life = 0.4, w = 0.06): void {
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = c; sh.p2 = 0.12; sh.p3 = w; sh.spawn = sys.time; sh.life = life; sh.commit();
}
function scorch(sys: VfxSystem, x: number, z: number, r: number, hot: [number, number, number], life = 3): void {
  const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(r); sc.rot = sys.rng.next() * TAU; sc.color = [0.03, 0.015, 0.01]; sc.color2 = hot;
  sc.p0 = 1; sc.seed = sys.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.05; sc.life = life; sc.fadeOut = life * 0.5; sc.commit();
}

// =================================================================================================== plasmaOrb
const PL_CORE: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.55, rampHi: 0.8, rampGain: 1.3, intensity: 1.1,
  noiseA: [3, 3, 1.2, -0.8], chanA: 'perlin', noiseB: [5, 4, -0.6, 1], chanB: 'worley', mix: 0.5, erode: [-0.3, 0.2, 0.02, 0], side: 'front',
};
const PL_SHELL: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.6, rampHi: 0.95, rampGain: 1.5, intensity: 1.7,
  noiseA: [3, 2, 1.5, 0.8], chanA: 'swirl', mix: 0, erode: [0.05, 0.35, 0.02, 0], fresnel: [1.8, 0.8, 0, 1], side: 'front',
};
const PL_ARC: Partial<BoltStyle> = { width: 0.04, halo: [0.6, 0.35, 1.6], core: [1.6, 1.4, 2.2], outer: [0, 0, 0], outerWidth: 0, roughness: 0.3, forks: 0, segments: 3, arch: 0, rejitter: 0.04 };
const PL_BIG_ARC: Partial<BoltStyle> = { width: 0.08, halo: [0.9, 0.4, 1.8], core: [2.2, 1.6, 2.6], outer: [0.25, 0.1, 0.5], outerWidth: 0.6, roughness: 0.22, forks: 1, forkLen: 0.3, segments: 4, arch: 0.3 };
const PL_SPARK: PSpec = {
  life: [0.25, 0.45], size: [0.06, 0.12], speed: [5, 10], drag: 2, gravity: 5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.fire, ramp0: [0.8, 1], ramp1: 0.6, intensity: [2.2, 3], fadeOut: 0.6, ground: true, priority: 2,
};
const PL_VSPARK: PSpec = { ...PL_SPARK, ramp: RAMP.lightning, ramp0: [0.8, 1] };
const PL_FLASH: PSpec = { life: [0.12, 0.16], size: [2.8, 3.2], sizeEnd: 1.4, sprite: SPR.star_6pt, ramp: RAMP.lightning, ramp0: 0.9, ramp1: 0.8, intensity: [1.6, 1.9], fadeIn: 0.01, priority: 0 };
const PL_FIRE: PSpec = {
  life: [0.35, 0.6], size: [0.6, 1.0], sizeEnd: 1.6, speed: [2, 5], drag: 2, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.fire, ramp0: [0.65, 0.85], ramp1: 0.3,
  intensity: [1.4, 1.8], fadeOut: 0.5, priority: 1,
};
const PL_TRAIL: PSpec = { life: [0.15, 0.25], size: [0.25, 0.4], sizeEnd: 0.2, sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.8, ramp1: 0.6, intensity: [1.2, 1.5], fadeOut: 0.6, priority: 2 };
const PL_VTRAIL: PSpec = { ...PL_TRAIL, ramp: RAMP.lightning };

// alpha-blended (reads on bright ground): a saturated orange core that turns violet-white with charge
const PL_HOT: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.42, rampHi: 0.7, rampGain: 1.3, intensity: 1.15, alpha: 1, dark: 1,
  noiseA: [3, 3, 1.2, -0.8], chanA: 'perlin', noiseB: [5, 4, -0.6, 1], chanB: 'worley', mix: 0.5, erode: [-0.3, 0.2, 0.02, 0], fresnel: [1.5, 0.4, 0, 0], side: 'front',
};
const PL_TR_HALO: [number, number, number] = [0.32, 0.1, 0.62], PL_TR_CORE: [number, number, number] = [1.2, 0.55, 0.2];
class PlasmaOrbVisual extends EntityVisual {
  private core!: MeshFx; private hot!: MeshFx; private shell!: MeshFx; private trail!: Ribbon; private lamp!: VLight; private arcT = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.08; this.arcT = 0;
    this.hot = this.mesh(Geo.sphere(20, 14), PL_HOT, 'alpha');
    this.core = this.mesh(Geo.sphere(20, 14), PL_CORE, 'add'); this.shell = this.mesh(Geo.sphere(20, 14), PL_SHELL, 'add');
    this.core.seed = this.rng.next() * 10; this.shell.seed = this.rng.next() * 10; this.hot.seed = this.rng.next() * 10;
    // ricochet trail: many points so the last bounces stay visible as sharp corners
    const t = this.trail = this.ribbon(1, 'alpha'); t.tex = RibbonTex.Plain; t.seed = this.rng.next();
    t.halo = PL_TR_HALO; t.core = PL_TR_CORE; t.coreWidth = 0.35; t.taper0 = 1; t.taper1 = 0; t.width = 0.2;
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.5, 0.3, 6, 5, 0.05, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const ch = s.dataLen > 1 ? clamp01(s.data[1]) : 0, R = Math.max(0.3, s.radius) * 1.5, live = this.ending ? 0 : 1;
    this.hot.mesh.position.set(s.x, s.y, s.z); this.hot.mesh.scale.setScalar(R * (0.62 - 0.12 * ch)); this.hot.mesh.rotation.set(this.age * 5, this.age * 3, 0);
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(R * (0.7 - 0.1 * ch)); this.core.mesh.rotation.set(-this.age * 3, this.age * 5, 0);
    this.shell.mesh.position.set(s.x, s.y, s.z); this.shell.mesh.scale.setScalar(R * (0.95 + 0.25 * ch)); this.shell.mesh.rotation.set(-this.age * 4, this.age * 6, 0);
    this.hot.alpha = live; this.core.alpha = (0.35 + 0.4 * ch) * live; this.shell.alpha = (0.55 + 0.45 * ch) * live;
    if (!this.ending) { const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.25, 26); t.width = 0.22 + 0.16 * ch; t.alpha = 0.85; t.commit(); }
    this.lamp.set(s.x, s.y, s.z); this.lamp.g = lerp(0.5, 0.45, ch); this.lamp.b = lerp(0.25, 1, ch); this.lamp.intensity = (5 + 6 * ch) * live;
    if (dt <= 0 || !live) return;
    const sys = this.sys, P = sys.particles;
    em.reset(); em.at(s.x, s.y, s.z); em.groundY = sys.ground(s.x, s.z);
    em.size = R * 1.6; P.point(ch > 0.5 ? PL_VTRAIL : PL_TRAIL, 40 * dt, em); em.size = 1;
    this.arcT -= dt;
    if (this.arcT <= 0) {                // crackle: micro arcs off the surface, more as it charges
      this.arcT = lerp(0.12, 0.04, ch);
      const a = this.rng.next() * TAU, b = this.rng.range(-1, 1), r1 = R * 0.8, r2 = R * (1.5 + ch);
      const cx = Math.cos(a) * Math.sqrt(1 - b * b), cz = Math.sin(a) * Math.sqrt(1 - b * b);
      sys.boltFromPool().strike(s.x + cx * r1, s.y + b * r1, s.z + cz * r1, s.x + cx * r2, s.y + b * r2, s.z + cz * r2, sys.time, 0.08, this.rng.next() * 100, PL_ARC, 3);
    }
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.3); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
class PlasmaPoolVisual extends EntityVisual {
  private glow!: Decal; private ring!: Decal; private fade = 1; private arcT = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.arcT = 0;
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.55, 0.22, 0.6]; this.glow.fadeIn = 0.2;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [1.1, 0.45, 0.2]; this.ring.fadeIn = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.5, s.radius), pw = clamp01(s.power + 0.3) * this.fade;
    const g = this.glow; g.x = s.x; g.z = s.z; g.size(R * 1.1); g.alpha = 0.45 * pw; g.commit();
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(R); r.alpha = (0.4 + 0.1 * Math.sin(this.age * 12)) * pw; r.commit();
    if (dt <= 0 || this.ending) return;
    this.arcT -= dt;
    if (this.arcT <= 0) {
      this.arcT = this.rng.range(0.08, 0.16);
      const sys = this.sys, a = this.rng.next() * TAU, b = a + this.rng.range(1, 2.5), r1 = R * this.rng.range(0.2, 0.9), r2 = R * this.rng.range(0.3, 0.95);
      const x1 = s.x + Math.cos(a) * r1, z1 = s.z + Math.sin(a) * r1, x2 = s.x + Math.cos(b) * r2, z2 = s.z + Math.sin(b) * r2;
      sys.boltFromPool().strike(x1, sys.ground(x1, z1) + 0.1, z1, x2, sys.ground(x2, z2) + 0.1, z2, sys.time, 0.1, this.rng.next() * 100, PL_ARC, 3);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function plasmaBounce(sys: VfxSystem, x: number, y: number, z: number, ch: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.5), z);
  sys.particles.sphere(PL_SPARK, 8, em, 0.2, 0.2); sys.particles.sphere(PL_VSPARK, Math.round(4 + 10 * ch), em, 0.2, 0.2);
  shock(sys, x, z, 1.2 + ch, [lerp(1.3, 0.7, ch), lerp(0.55, 0.4, ch), lerp(0.2, 1.4, ch)], 0.25);
}
function plasmaOverload(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles, cy = Math.max(y, gy + 0.8);
  em.reset(); em.groundY = gy; em.at(x, cy, z);
  P.point(PL_FLASH, 1, em); P.sphere(PL_FIRE, 14, em, 0.4, 0.2); P.sphere(PL_VSPARK, 30, em, 0.4, 0.2);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + sys.rng.sym(0.3), d = r * sys.rng.range(0.6, 1), ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d;
    sys.boltFromPool().strike(x, cy, z, ex, sys.ground(ex, ez) + 0.1, ez, sys.time, 0.2, sys.rng.next() * 100, PL_BIG_ARC, 1);
  }
  shock(sys, x, z, r, [0.9, 0.45, 1.4], 0.45, 0.08); shock(sys, x, z, r * 0.7, [1.4, 0.6, 0.2], 0.3, 0.06);
  scorch(sys, x, z, r * 0.7, [1.0, 0.35, 0.6], 2.5);
  sys.lights.pulse(x, cy, z, 0.9, 0.55, 1, 40, r * 3, 0.01, 0.05, 0.3, 1);
  sys.feedback.shake(0.15);
}
function plasmaArc(sys: VfxSystem, p: number[]): void {
  const n = Math.min(8, Math.floor(p.length / 6));
  for (let i = 0; i < n; i++) { const o = i * 6; sys.boltFromPool().strike(p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], sys.time, 0.14, sys.rng.next() * 100, PL_BIG_ARC, 2); }
}

// =================================================================================================== steamGeyser
const STEAM: PSpec = {
  blend: 'alpha', life: [0.9, 1.4], size: [0.8, 1.2], sizeEnd: 2.4, speed: [0.5, 1.2], gravity: -2.5, drag: 0.8, sprite: SPRG.smoke, spin: [0.3, 0.8],
  ramp: RAMP.neutral, ramp0: [0.88, 0.97], ramp1: 0.8, rampTex: 0.35, intensity: 1.0, alpha: [0.28, 0.38], fadeIn: 0.1, fadeOut: 0.6, priority: 1,
};
const JET: PSpec = { ...STEAM, life: [0.7, 1.1], size: [0.9, 1.4], sizeEnd: 2.8, speed: [8, 13], gravity: 0, drag: 1.4, alpha: [0.4, 0.55], priority: 0 };
const DROP: PSpec = {
  life: [0.5, 0.9], size: [0.07, 0.13], speed: [4, 8], gravity: 12, sprite: SPR.water_droplet, orient: Orient.Stretch, stretch: 0.02, ramp: RAMP.water, ramp0: [0.75, 0.9], ramp1: 0.6,
  intensity: [1.3, 1.7], fadeOut: 0.4, ground: true, priority: 2,
};
const WISP: PSpec = { ...STEAM, life: [0.7, 1.0], size: [0.3, 0.5], sizeEnd: 0.9, speed: [0.1, 0.3], gravity: -1.2, alpha: [0.12, 0.18], priority: 3 };
const EMBERS: PSpec = { life: [0.5, 0.9], size: [0.04, 0.08], speed: [0.3, 0.8], gravity: -1, sprite: SPR.ember, ramp: RAMP.fire, ramp0: [0.75, 0.9], ramp1: 0.5, intensity: [1.6, 2.2], turb: 0.3, fadeOut: 0.5, priority: 3 };
const ICE_PILLAR: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.4, rampHi: 0.85, rampGain: 1.2, intensity: 0.95, alpha: 0.85, dark: 0.8,
  noiseA: [2, 3, 0, 0.05], chanA: 'cracks', noiseB: [3, 2, 0, 0], chanB: 'worley', mix: 0.45, erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.6, 0.5, 0, 0], side: 'front',
};

class GeyserRuneVisual extends EntityVisual {
  private rune!: Decal; private rim!: Decal; private under!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1;
    // a dark wet underlay so the (additive) rune also reads on pale stone
    this.under = this.decal(DecalType.Shadow); this.under.color = [0.02, 0.06, 0.08];
    const r = this.rune = this.decal(DecalType.Sigil); r.cell = 2; r.color = [0.35, 0.8, 1.1]; r.color2 = [0.06, 0.16, 0.22]; r.spin = 0.4; r.p3 = 3; r.seed = this.rng.next();
    const m = this.rim = this.decal(DecalType.GlowRing); m.p2 = 0.05; m.color = [1.1, 0.45, 0.12];
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.6, s.radius), arm = s.phase >= 1 ? 1 : clamp01(this.age / 0.5), spent = s.phase >= 2 ? 0.3 : 1, pw = this.fade * spent;
    const r = this.rune; r.x = s.x; r.z = s.z; r.size(R * 1.1); r.p0 = arm; r.alpha = (0.6 + 0.1 * Math.sin(this.age * 3)) * pw; r.commit();
    const m = this.rim; m.x = s.x; m.z = s.z; m.size(R * 1.12); m.alpha = 0.3 * arm * pw; m.commit();
    const u = this.under; u.x = s.x; u.z = s.z; u.size(R * 1.15); u.alpha = 0.4 * arm * pw; u.commit();
    if (dt <= 0 || this.ending || s.phase < 1) return;
    const gy = this.sys.ground(s.x, s.z);
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.1, s.z);
    this.sys.particles.disc(WISP, 1.5 * dt, em, R * 0.5); this.sys.particles.disc(EMBERS, 1.5 * dt, em, R * 0.6);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class SteamColumnVisual extends EntityVisual {
  private wet!: Decal; private ice!: MeshFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.wet = this.decal(DecalType.Wet); this.wet.color = [0.04, 0.06, 0.08]; this.wet.color2 = [0.2, 0.3, 0.35]; this.wet.seed = this.rng.next() * 10;
    this.ice = this.mesh(Geo.cone(7, 3), ICE_PILLAR, 'alpha', 2); this.ice.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.5, s.radius), frozen = s.dataLen > 0 && s.data[0] > 0.5, gy = this.sys.ground(s.x, s.z), pw = this.fade;
    const w = this.wet; w.x = s.x; w.z = s.z; w.size(R * 1.1); w.p0 = 1.5; w.alpha = pw; w.commit();
    const m = this.ice.mesh; m.position.set(s.x, gy - 0.1, s.z); m.scale.set(R, frozen ? 3.2 * easeOut(this.age / 0.2) + 0.001 : 0.001, R); this.ice.alpha = frozen ? pw : 0;
    if (dt <= 0 || this.ending || frozen) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
    this.sys.particles.disc(STEAM, 16 * dt, em, R * 0.7);
    em.y = gy + 2; this.sys.particles.disc(STEAM, 6 * dt, em, R * 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function steamEruption(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  P.cone(JET, 22, em, 0, 1, 0, 0.22, 0.5); P.cone(DROP, 24, em, 0, 1, 0, 0.5, 0.4); P.ring(STEAM, 10, em, 0.6, 1, 0.1, 0.2);
  shock(sys, x, z, r, [1.0, 0.5, 0.2], 0.35, 0.05); shock(sys, x, z, r * 0.8, [0.5, 0.8, 1.0], 0.45, 0.05);
  sys.lights.pulse(x, gy + 1.5, z, 1, 0.75, 0.55, 14, r * 2.5, 0.01, 0.05, 0.3, 2);
}
function scaldSplash(sys: VfxSystem, x: number, y: number, z: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.5), z);
  sys.particles.sphere(DROP, 18, em, 0.3, 0.5); sys.particles.sphere(STEAM, 6, em, 0.5, 0.3); sys.particles.sphere(EMBERS, 8, em, 0.4, 0.3);
  shock(sys, x, z, 2, [1.1, 0.55, 0.2], 0.3, 0.05);
}

// =================================================================================================== meteorFall
const IN_DEBRIS: PSpec = {
  blend: 'alpha', life: [0.7, 1.0], size: [0.1, 0.2], sprite: SPRG.rock, spin: [3, 8], ramp: RAMP.earth, ramp0: 0.25, ramp1: 0.15, rampTex: 0.6, intensity: 0.9, fadeIn: 0.2, fadeOut: 0.4, priority: 2,
};
const IN_STREAK: PSpec = { life: [0.5, 0.7], size: [0.1, 0.16], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.06, ramp: RAMP.gravity, ramp0: 0.75, ramp1: 0.6, intensity: [1.4, 2], fadeIn: 0.2, fadeOut: 0.5, priority: 2 };
const MF_FLASH: PSpec = { life: [0.16, 0.22], size: [5, 6], sizeEnd: 2.5, sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.7, intensity: [1.5, 1.8], fadeIn: 0.01, priority: 0 };
const MF_FIRE: PSpec = {
  life: [0.5, 0.9], size: [1.0, 1.6], sizeEnd: 2.4, speed: [4, 9], drag: 2.2, gravity: -1, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.fire, ramp0: [0.6, 0.85], ramp1: 0.25,
  intensity: [1.5, 2], fadeOut: 0.5, priority: 0,
};
const MF_ROCK: PSpec = { blend: 'alpha', life: [0.7, 1.2], size: [0.2, 0.42], speed: [7, 14], gravity: 16, drag: 0.4, sprite: SPRG.rock, spin: [4, 12], ramp: RAMP.earth, ramp0: 0.22, ramp1: 0.12, rampTex: 0.6, intensity: 0.9, fadeOut: 0.8, ground: true, priority: 1 };
const MF_SMOKE: PSpec = {
  blend: 'alpha', life: [1.2, 1.8], size: [1.4, 2.2], sizeEnd: 3.6, speed: [2, 4], drag: 1.2, gravity: -0.8, sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.dark, ramp0: 0.15, ramp1: 0.06, rampTex: 0.5, intensity: 1, alpha: [0.3, 0.42], fadeIn: 0.1, fadeOut: 0.6, priority: 1,
};

class MeteorLensVisual extends EntityVisual {
  private ring!: Decal; private impact!: Decal; private fill!: Decal; private lensFx!: DistortFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.2; this.fade = 1;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.03; this.ring.color = [0.7, 0.3, 1.1];
    this.impact = this.decal(DecalType.GlowRing); this.impact.p2 = 0.05; this.impact.color = [1.3, 0.45, 0.1];
    this.fill = this.decal(DecalType.Glow); this.fill.color = [0.6, 0.18, 0.03];
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.6, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(1, s.radius), L = Math.max(1, s.length), p = clamp01(s.power), pw = this.fade, gy = this.sys.ground(s.x, s.z);
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(R * (1 - 0.05 * Math.sin(this.age * 8))); r.alpha = 0.5 * pw; r.commit();
    const i = this.impact; i.x = s.x; i.z = s.z; i.size(L); i.alpha = (0.4 + 0.5 * p) * pw; i.commit();
    const f = this.fill; f.x = s.x; f.z = s.z; f.size(L * (0.3 + 0.7 * p)); f.alpha = 0.5 * p * pw; f.commit();
    this.lensFx.at(s.x, gy + 0.5, s.z); this.lensFx.u.uSize.value.set(R * 0.9, R * 0.9); this.lensFx.u.uStrength.value = 0.025 * (0.4 + p) * pw;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
    this.sys.particles.orbit(IN_STREAK, 30 * dt, em, R * 0.6, R, [1, 1.6], [-9, -6], [0, 0.2], 0.1, 0.8);
    this.sys.particles.orbit(IN_DEBRIS, 10 * dt, em, R * 0.5, R, [0.8, 1.2], [-6, -4], [0.5, 1.5], 0.1, 0.4);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function meteorImpact(sys: VfxSystem, x: number, z: number, r: number, k: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.5, z); em.size = k;
  P.point(MF_FLASH, 1, em); em.size = 1;
  P.sphere(MF_FIRE, Math.round(22 * k), em, r * 0.25, 0.3); P.sphere(MF_ROCK, Math.round(30 * k), em, 0.5, 0.6); P.sphere(MF_SMOKE, Math.round(8 * k), em, r * 0.4, 0.4);
  shock(sys, x, z, r * 1.3, [1.4, 0.5, 0.12], 0.5, 0.08); shock(sys, x, z, r * 0.9, [0.8, 0.35, 1.2], 0.35, 0.05);
  const cr = sys.decals.alloc(DecalType.Cracks); cr.x = x; cr.z = z; cr.size(r * 1.1); cr.cell = RAMP.magma; cr.color = [1.3, 0.55, 0.2]; cr.seed = sys.rng.next(); cr.p0 = 1;
  cr.spawn = sys.time; cr.fadeIn = 0.05; cr.life = 3; cr.fadeOut = 1.5; cr.commit();
  sys.lights.pulse(x, gy + 2, z, 1, 0.5, 0.15, 30 + 20 * k, r * 3, 0.01, 0.06, 0.35, 1);
  sys.screen.shock(x, gy, z, r * 1.6, 0.18 * k, 0.35, 0.2);
  sys.feedback.shake(0.15 + 0.2 * k);
}

// =================================================================================================== solarFocus
const MIRROR: SurfacePreset = { ramp: RAMP.fire, rampLo: 0.55, rampHi: 0.85, rampGain: 1.2, intensity: 1.0, alpha: 1, dark: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, 0.6, 0, 0], side: 'double' };
const SF_FLAME: PSpec = { life: [0.3, 0.5], size: [0.4, 0.7], sizeEnd: 0.3, speed: [0.5, 1.2], gravity: -3, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.fire, ramp0: [0.6, 0.85], ramp1: 0.3, intensity: [1.4, 1.8], fadeIn: 0.1, fadeOut: 0.5, priority: 1 };
const SF_BURN: PSpec = { blend: 'alpha', life: [0.05, 0.06], size: [1, 1], sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.5, ramp1: 0.5, intensity: [1.2, 1.2], alpha: [0.85, 0.85], fadeIn: 0.2, fadeOut: 0.6, priority: 2 };
const SF_FLAME_A: PSpec = { ...SF_FLAME, blend: 'alpha', ramp0: [0.45, 0.65], ramp1: 0.15, rampTex: 0.4, intensity: [1.1, 1.3], alpha: [0.7, 0.9], priority: 2 };
const SF_SHAFT_H: [number, number, number] = [0.85, 0.5, 0.08], SF_SHAFT_C: [number, number, number] = [1.0, 0.85, 0.45];
const SF_HEAT: PSpec = { life: [0.5, 0.9], size: [0.05, 0.1], speed: [0.3, 0.8], gravity: -1.5, sprite: SPR.ember, ramp: RAMP.fire, ramp0: [0.75, 0.95], ramp1: 0.6, intensity: [1.6, 2.2], turb: 0.3, fadeOut: 0.5, priority: 2 };
const SF_SMOKE: PSpec = { ...STEAM, ramp: RAMP.dark, ramp0: 0.2, ramp1: 0.1, alpha: [0.12, 0.18], priority: 3 };
const SF_SPOT: PSpec = { life: [0.05, 0.06], size: [1, 1], sprite: SPR.glow_soft, ramp: RAMP.fire, ramp0: 0.88, ramp1: 0.85, intensity: [0.8, 0.8], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const MAXM = 7;
const SF_HALO: [number, number, number] = [0.9, 0.55, 0.15], SF_CORE: [number, number, number] = [1.5, 1.2, 0.7];
class SolarFocusVisual extends EntityVisual {
  private mirrors: MeshFx[] = []; private rays: Ribbon[] = []; private shafts: Ribbon[] = []; private glow!: Decal; private ring!: Decal; private burn!: Decal; private lamp!: VLight; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.15; this.fade = 1;
    this.mirrors.length = this.rays.length = this.shafts.length = 0;
    for (let i = 0; i < MAXM; i++) {
      const m = this.mesh(Geo.disc(6, 1), MIRROR, 'alpha', 1); this.mirrors.push(m);
      // a warm alpha shaft (reads on bright ground) + a thin additive hot core
      const a = this.ribbon(1, 'alpha'); a.tex = RibbonTex.Plain; a.halo = SF_SHAFT_H; a.core = SF_SHAFT_C; a.coreWidth = 0.5; a.taper0 = 0.6; a.taper1 = 1; this.shafts.push(a);
      const r = this.ribbon(1); r.tex = RibbonTex.Plain; r.halo = SF_HALO; r.core = SF_CORE; r.coreWidth = 0.3; r.taper0 = 0.5; r.taper1 = 1; r.width = 0.05; this.rays.push(r);
    }
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.9, 0.5, 0.12];
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [1.3, 0.8, 0.3];
    this.burn = this.decal(DecalType.Scorch); this.burn.color = [0.03, 0.015, 0.01]; this.burn.color2 = [1.3, 0.45, 0.06]; this.burn.seed = this.rng.next();
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.75, 0.4, 0, 8, 0.1, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, n = Math.min(MAXM, s.dataLen > 0 ? Math.round(s.data[0]) : 0), ramp = s.dataLen > 1 ? clamp01(s.data[1]) : 0;
    const pw = this.fade * (s.phase >= 2 ? 0.4 : 1) * easeOut(this.age / 0.25), gy = sys.ground(s.x, s.z), fy = gy + 0.15;
    for (let k = 0; k < MAXM; k++) {
      const m = this.mirrors[k], r = this.rays[k], a = this.shafts[k];
      if (k >= n || s.dataLen < 4 + 2 * k) { m.alpha = 0; r.alpha = 0; r.n = 0; r.commit(); a.alpha = 0; a.n = 0; a.commit(); continue; }
      const mx = s.data[2 + 2 * k], mz = s.data[3 + 2 * k], my = sys.ground(mx, mz) + 6;
      // the pane faces the focus
      m.mesh.position.set(mx, my, mz); m.mesh.rotation.set(Math.atan2(Math.hypot(s.x - mx, s.z - mz), 6) * 0.6, Math.atan2(s.x - mx, s.z - mz), 0, 'XYZ');
      m.mesh.scale.set(0.5, 1, 0.5); m.alpha = pw;
      r.setPoint(0, mx, my, mz); r.setPoint(1, s.x, fy, s.z); r.n = 2; r.width = 0.05 + 0.06 * ramp; r.alpha = (0.6 + 0.4 * ramp) * pw; r.commit();
      a.setPoint(0, mx, my, mz); a.setPoint(1, s.x, fy, s.z); a.n = 2; a.width = 0.26 + 0.18 * ramp; a.alpha = (0.5 + 0.3 * ramp) * pw; a.commit();
    }
    const R = Math.max(0.5, s.radius), L = Math.max(R, s.length);
    const g = this.glow; g.x = s.x; g.z = s.z; g.size(L); g.color[0] = 0.8 + 0.4 * ramp; g.color[1] = 0.45 + 0.4 * ramp; g.color[2] = 0.1 + 0.4 * ramp; g.alpha = (0.25 + 0.35 * ramp) * pw; g.commit();
    const c = this.ring; c.x = s.x; c.z = s.z; c.size(R); c.alpha = (0.35 + 0.35 * ramp) * pw; c.commit();
    const b = this.burn; b.x = s.x; b.z = s.z; b.size(R * (0.6 + 0.7 * ramp)); b.p0 = 0.6 + 0.4 * ramp; b.alpha = 0.95 * pw; b.commit();
    this.lamp.set(s.x, gy + 1, s.z); this.lamp.intensity = (5 + 10 * ramp) * pw;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.3, s.z); em.size = 1.8 + 2.4 * ramp; em.intensity = 0.7 + 0.9 * ramp;
    sys.particles.point(SF_SPOT, 1, em); em.size = 1.6 + 2.2 * ramp; em.intensity = 1; sys.particles.point(SF_BURN, 1, em); em.size = 1; em.y = gy + 0.1;
    sys.particles.disc(SF_FLAME_A, (10 + 36 * ramp) * dt, em, R * (0.25 + 0.35 * ramp));
    sys.particles.disc(SF_HEAT, (6 + 20 * ramp) * dt, em, R * 0.8); sys.particles.disc(SF_FLAME, (8 + 40 * ramp) * dt, em, R * (0.35 + 0.45 * ramp));
    if (ramp > 0.5) sys.particles.disc(SF_SMOKE, 3 * dt, em, R * 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function solarOverheat(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.6, z);
  P.point(MF_FLASH, 1, em); P.sphere(MF_FIRE, 14, em, 0.6, 0.4); P.ring(SF_HEAT, 30, em, 1, 1, 0.3, 0.2);
  shock(sys, x, z, r, [1.5, 1.0, 0.4], 0.45, 0.07); scorch(sys, x, z, r * 0.6, [1.3, 0.6, 0.1], 3);
  sys.lights.pulse(x, gy + 1.5, z, 1, 0.8, 0.45, 35, r * 2.5, 0.01, 0.05, 0.3, 1);
  sys.feedback.flash(1, 0.85, 0.5, 0.05);
}

// =================================================================================================== blackFlame
// black-violet body with flickering gaps through which the ember heart shows
const BF_CORE: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.02, rampHi: 0.2, intensity: 0.6, dark: 1, alpha: 1, noiseA: [3, 3, 1, -1.5], chanA: 'perlin', mix: 0, erode: [0.3, 0.25, 0.05, 1.5], side: 'front' };
const BF_RIM: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.72, rampHi: 0.98, rampGain: 1.4, intensity: 1.5, noiseA: [3, 2, 0, -2], chanA: 'perlin', mix: 0, erode: [0.02, 0.25, 0.02, 0], fresnel: [1.6, 0.8, 0, 1], side: 'front' };
const BF_SMOKE: PSpec = {
  blend: 'alpha', life: [0.35, 0.55], size: [0.4, 0.6], sizeEnd: 1.4, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.dark, ramp0: [0.1, 0.22], ramp1: 0.03, rampTex: 0.5,
  intensity: 0.7, alpha: [0.65, 0.85], fadeIn: 0.05, fadeOut: 0.5, priority: 1,
};
const BF_SPARK: PSpec = { life: [0.25, 0.4], size: [0.05, 0.1], speed: [1, 3], drag: 2, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.dark, ramp0: [0.85, 1], ramp1: 0.7, intensity: [2.2, 3], fadeOut: 0.6, priority: 2 };
const BF_FLAME: PSpec = {
  blend: 'alpha', life: [0.45, 0.7], size: [0.6, 1.0], sizeEnd: 1.6, speed: [1.5, 3.5], drag: 2, gravity: -2.5, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.dark, ramp0: [0.1, 0.22], ramp1: 0.03,
  rampTex: 0.5, intensity: 0.7, alpha: [0.7, 0.9], fadeIn: 0.05, fadeOut: 0.5, priority: 1,
};
const BF_EDGE: PSpec = {
  life: [0.35, 0.6], size: [0.5, 0.8], sizeEnd: 1.2, speed: [1.5, 3.5], drag: 2, gravity: -2.5, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.dark, ramp0: [0.8, 0.95], ramp1: 0.55,
  intensity: [1.4, 1.8], fadeOut: 0.5, priority: 1,
};
const BF_RING: PSpec = { life: [0.25, 0.3], size: [1, 1], sizeEnd: 3, sprite: SPR.shockwave_thin, orient: Orient.Ground, ramp: RAMP.dark, ramp0: 0.95, ramp1: 0.8, intensity: 1.6, fadeIn: 0.02, fadeOut: 0.4, priority: 1 };

const BF_HEART: PSpec = { life: [0.05, 0.06], size: [1, 1], sprite: SPR.glow_soft, ramp: RAMP.dark, ramp0: 0.92, ramp1: 0.9, intensity: [1.2, 1.2], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const BF_TR_H: [number, number, number] = [0.03, 0.0, 0.05], BF_TR_C: [number, number, number] = [0.08, 0.02, 0.12];
const BF_VI_H: [number, number, number] = [0.5, 0.2, 0.9], BF_VI_C: [number, number, number] = [1.3, 1.0, 1.7];
class BlackFireballVisual extends EntityVisual {
  private core!: MeshFx; private rim!: MeshFx; private trail!: Ribbon; private edge!: Ribbon; private lamp!: VLight;
  protected onInit(s: FxState): void {
    this.endDuration = 0.05;
    this.core = this.mesh(Geo.sphere(16, 12), BF_CORE, 'alpha'); this.rim = this.mesh(Geo.sphere(16, 12), BF_RIM, 'add');
    this.rim.seed = this.rng.next() * 10;
    const t = this.trail = this.ribbon(1, 'alpha'); t.tex = RibbonTex.Flame; t.noise = 0.9; t.scroll = 4; t.uvScale = 0.6; t.seed = this.rng.next();
    t.halo = BF_TR_H; t.core = BF_TR_C; t.coreWidth = 0.5; t.taper0 = 1; t.taper1 = 0; t.width = 0.45;
    const e = this.edge = this.ribbon(2); e.tex = RibbonTex.Flame; e.noise = 0.9; e.scroll = 4; e.uvScale = 0.6; e.seed = this.rng.next();
    e.halo = BF_VI_H; e.core = BF_VI_C; e.coreWidth = 0.25; e.taper0 = 1; e.taper1 = 0; e.width = 0.14;
    this.lamp = this.light(s.x, s.y, s.z, 0.7, 0.4, 1, 5, 4, 0.05, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.25, s.radius) * 2.1, live = this.ending ? 0 : 1;
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(R * 0.85);
    this.rim.mesh.position.set(s.x, s.y, s.z); this.rim.mesh.scale.setScalar(R * 1.05); this.rim.mesh.rotation.set(this.age * 6, this.age * 4, 0);
    this.core.alpha = live; this.rim.alpha = live; this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = 5 * live;
    if (!this.ending) {
      this.trail.trailPush(s.x, s.y, s.z, 0.2, 12); this.trail.alpha = 0.9; this.trail.commit();
      this.edge.trailPush(s.x, s.y, s.z, 0.2, 12); this.edge.alpha = 0.8; this.edge.commit();
    }
    if (dt <= 0 || !live) return;
    em.reset(); em.at(s.x, s.y, s.z); em.groundY = this.sys.ground(s.x, s.z);
    em.size = R * 0.9; this.sys.particles.point(BF_HEART, 1, em); em.size = 1;   // violet-white ember heart
    this.sys.particles.sphere(BF_SMOKE, 70 * dt, em, R * 0.5, 0.3); this.sys.particles.sphere(BF_EDGE, 30 * dt, em, R * 0.5, 0.3); this.sys.particles.sphere(BF_SPARK, 30 * dt, em, R * 0.7, 0.2);
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.25); this.edge.fadeAway(this.sys.time, 0.2); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
const BF_BIG: PSpec = { ...BF_FLAME, size: [1.0, 1.5], sizeEnd: 2.2, speed: [2, 4.5], life: [0.6, 0.9] };
function blackImpact(sys: VfxSystem, x: number, y: number, z: number, r: number, soul: boolean): void {
  const gy = sys.ground(x, z), P = sys.particles, k = soul ? 1.6 : 1;
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.6), z);
  P.sphere(BF_BIG, Math.round(14 * k), em, r * 0.3, 0.5); P.sphere(BF_EDGE, Math.round(16 * k), em, r * 0.35, 0.5); P.sphere(BF_SPARK, Math.round(22 * k), em, 0.3, 0.3);
  em.size = 1.6 * k; P.point(BF_HEART, 1, em); em.size = 1;
  em.at(x, gy + 0.08, z); em.size = r * (soul ? 1.2 : 0.9); P.point(BF_RING, 1, em); em.size = 1;
  shock(sys, x, z, r * (soul ? 1.2 : 1.1), soul ? [1.0, 0.8, 1.6] : [0.7, 0.35, 1.3], soul ? 0.45 : 0.3, soul ? 0.08 : 0.05);
  const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(r * (soul ? 1 : 0.9)); sc.rot = sys.rng.next() * TAU; sc.color = [0.02, 0.0, 0.03]; sc.color2 = [0.6, 0.25, 1.0];
  sc.p0 = 1; sc.seed = sys.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.05; sc.life = 3; sc.fadeOut = 1.5; sc.commit();
  if (soul) { sys.lights.pulse(x, gy + 1, z, 0.7, 0.5, 1, 22, r * 2.5, 0.01, 0.04, 0.3, 1); sys.feedback.shake(0.08); }
}
// the leap: a thick arc of black fire (alpha) with a violet-white core hopping from the dead host to the new one,
// black flames dropped along it, and a violet flare on the new host
const LEAP_N = 6;
function blackLeap(sys: VfxSystem, p: number[], power: number): void {
  const n = Math.min(8, Math.floor(p.length / 6)), now = sys.time;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const h = 1.2 + 0.15 * Math.hypot(bx - ax, bz - az);
    for (let k = 0; k < 2; k++) {
      const r = sys.ribbons.alloc(1, k === 0 ? 'alpha' : 'add');
      if (r.slot < 0) continue;
      r.play(now, 0.55, 0.04, 0.35);
      r.tex = RibbonTex.Flame; r.noise = 1; r.scroll = 7; r.uvScale = 0.6; r.seed = sys.rng.next();
      if (k === 0) { r.halo = BF_TR_H; r.core = BF_TR_C; r.coreWidth = 0.5; r.width = 0.32 + 0.12 * power; }
      else { r.halo = BF_VI_H; r.core = BF_VI_C; r.coreWidth = 0.3; r.width = 0.12 + 0.06 * power; }
      r.taper0 = 0.5; r.taper1 = 1;
      for (let j = 0; j < LEAP_N; j++) { const t = j / (LEAP_N - 1); r.setPoint(j, ax + (bx - ax) * t, ay + (by - ay) * t + Math.sin(t * Math.PI) * h, az + (bz - az) * t); }
      r.n = LEAP_N; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.groundY = sys.ground(bx, bz);
    for (let j = 1; j < LEAP_N - 1; j++) { const t = j / (LEAP_N - 1); em.at(ax + (bx - ax) * t, ay + (by - ay) * t + Math.sin(t * Math.PI) * h, az + (bz - az) * t); sys.particles.point(BF_FLAME, 2, em); }
    em.at(bx, by, bz); sys.particles.sphere(BF_BIG, 6, em, 0.3, 0.5); sys.particles.sphere(BF_EDGE, 6, em, 0.3, 0.5);
    em.size = 1.3; sys.particles.point(BF_HEART, 1, em); em.size = 1;
  }
}

// =================================================================================================== blazingBile
const BILE: PSpec = {
  life: [0.4, 0.6], size: [0.3, 0.5], sizeEnd: 0.6, gravity: 6, drag: 0.5, sprite: SPRG.poison, spin: [2, 5], ramp: RAMP.poison, ramp0: [0.72, 0.88], ramp1: 0.55,
  intensity: [1.2, 1.5], fadeOut: 0.4, ground: true, priority: 1,
};
const BILE_MIST: PSpec = {
  blend: 'alpha', life: [0.45, 0.7], size: [0.8, 1.2], sizeEnd: 2.6, drag: 1.5, sprite: SPRG.smoke, spin: [0.5, 1.2], ramp: RAMP.poison, ramp0: [0.55, 0.7], ramp1: 0.45,
  rampTex: 0.5, intensity: 1, alpha: [0.35, 0.45], fadeIn: 0.05, fadeOut: 0.5, priority: 2,
};
const BILE_FIRE: PSpec = {
  life: [0.4, 0.7], size: [0.35, 0.6], sizeEnd: 0.3, speed: [0.3, 0.8], gravity: -2.5, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.fire, ramp0: [0.55, 0.8], ramp1: 0.3,
  intensity: [1.3, 1.7], fadeIn: 0.1, fadeOut: 0.5, priority: 2,
};
const IGN_FIRE: PSpec = { ...MF_FIRE, size: [0.7, 1.1], sizeEnd: 1.8, speed: [3, 6], priority: 1 };
const IGN_GREEN: PSpec = { ...MF_FIRE, size: [0.6, 1.0], sizeEnd: 1.6, speed: [2, 5], ramp: RAMP.venomTide, ramp0: [0.7, 0.9], ramp1: 0.4, priority: 2 };
const BILE_TINT: [number, number, number] = [0.05, 0.07, 0.01], BILE_GLINT: [number, number, number] = [0.35, 0.45, 0.06];

// the spray sheet: an alpha fan (matches the hit cone exactly: Geo.fan with the cone's half angle, scaled to reach)
// carrying streaky liquid that scrolls outward; dark saturated bile-green so it reads on bright ground
const BILE_SHEET: SurfacePreset = {
  ramp: RAMP.poison, rampLo: 0.3, rampHi: 0.65, rampGain: 1.2, intensity: 1.0, alpha: 0.85, dark: 0.9,
  noiseA: [3, 2.5, 0, -2.2], chanA: 'caustics', noiseB: [4, 3, 0.3, -1.8], chanB: 'perlin', mix: 0.5, erode: [0.12, 0.35, 0.04, 0.6],
  maskV: [0.0, 0.12, 0.7, 1.0], side: 'double',
};
const BILE_GROUND: SurfacePreset = { ...BILE_SHEET, rampLo: 0.2, rampHi: 0.55, alpha: 0.6, noiseA: [4, 3, 0, -1.2], chanA: 'caustics', erode: [0.2, 0.35, 0.03, 0.4], maskV: [0.05, 0.25, 0.8, 1.0] };
const BILE_BIG: PSpec = { ...BILE, size: [0.45, 0.75], sizeEnd: 0.9 };
const BILE_MIST_D: PSpec = { ...BILE_MIST, ramp0: [0.4, 0.55], ramp1: 0.3, alpha: [0.45, 0.6] };
class BileBreathVisual extends EntityVisual {
  private fade = 1; private sheets: MeshFx[] = []; private grounds: MeshFx[] = [];
  protected onInit(s: FxState): void {
    this.endDuration = 0.15; this.fade = 1; this.sheets.length = this.grounds.length = 0;
    const ha = Math.round(Math.max(0.1, s.length) * 100) / 100;
    for (let c = 0; c < 2; c++) {
      const m = this.mesh(Geo.fan(ha, 0.06, 24, 8), BILE_SHEET, 'alpha', 1); m.seed = this.rng.next() * 10; this.sheets.push(m);
      const g = this.mesh(Geo.fan(ha, 0.1, 24, 6), BILE_GROUND, 'alpha', 2); g.seed = this.rng.next() * 10; this.grounds.push(g);
    }
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = Math.max(2, s.radius), ha = Math.max(0.1, s.length), base = Math.atan2(s.dz, s.dx), off = s.dataLen > 0 ? s.data[0] : 0;
    const gy = sys.ground(s.x, s.z), cones = off !== 0 ? 2 : 1, on = s.phase >= 2 ? 0 : this.fade, grow = easeOut(this.age / 0.2);
    for (let c = 0; c < 2; c++) {
      const m = this.sheets[c], g = this.grounds[c];
      if (c >= cones) { m.alpha = 0; g.alpha = 0; continue; }
      const a0 = base + (c === 0 ? off : -off) * (cones > 1 ? 1 : 0), ry = Math.PI / 2 - a0;   // fan +Z -> world angle a0
      m.mesh.position.set(s.x, gy + 1.0, s.z); m.mesh.rotation.set(0, ry, 0, 'XYZ'); m.mesh.scale.set(R * grow, 1, R * grow);
      g.mesh.position.set(s.x, gy + 0.05, s.z); g.mesh.rotation.set(0, ry, 0, 'XYZ'); g.mesh.scale.set(R * grow, 1, R * grow);
      m.alpha = 0.9 * on; g.alpha = 0.7 * on;
    }
    if (dt <= 0 || this.ending || s.phase >= 2) return;
    for (let c = 0; c < cones; c++) {
      const a0 = base + (c === 0 ? off : -off) * (cones > 1 ? 1 : 0);
      const n = Math.round(130 * dt * this.fade / cones * 1.4);
      for (let i = 0; i < n; i++) {
        const a = a0 + this.rng.range(-ha, ha) * 0.9, sp = R * this.rng.range(1.2, 1.9), vx = Math.cos(a) * sp, vz = Math.sin(a) * sp;
        em.reset(); em.groundY = gy;
        const x = s.x + Math.cos(a) * 0.6, z = s.z + Math.sin(a) * 0.6;
        em.at(x, gy + 1.1, z);
        sys.particles.spawn(i % 3 === 0 ? BILE_MIST_D : BILE_BIG, em, x, gy + 1.1, z, vx, 1.2, vz);
      }
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class BileSpotVisual extends EntityVisual {
  private d!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.d = this.decal(DecalType.Wet); this.d.color = BILE_TINT; this.d.color2 = BILE_GLINT; this.d.seed = this.rng.next() * 10; this.d.rot = this.rng.next() * TAU; this.d.fadeIn = 0.2;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void { const d = this.d; d.x = s.x; d.z = s.z; d.size(Math.max(0.5, s.radius) * 1.2); d.p0 = 1.8; d.alpha = this.fade; d.commit(); }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class BileFireVisual extends EntityVisual {
  private sc!: Decal; private glow!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.sc = this.decal(DecalType.Scorch); this.sc.color = [0.03, 0.03, 0.005]; this.sc.color2 = [1.2, 0.5, 0.05]; this.sc.seed = this.rng.next(); this.sc.rot = this.rng.next() * TAU;
    this.glow = this.decal(DecalType.Glow); this.glow.color = [0.6, 0.35, 0.05];
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.5, s.radius), pw = this.fade;
    this.sc.x = this.glow.x = s.x; this.sc.z = this.glow.z = s.z; this.sc.size(R * 1.1); this.sc.p0 = 0.8; this.sc.alpha = 0.8 * pw; this.sc.commit();
    this.glow.size(R * 1.3); this.glow.alpha = 0.4 * pw; this.glow.commit();
    if (dt <= 0 || this.ending) return;
    const gy = this.sys.ground(s.x, s.z); em.reset(); em.groundY = gy; em.at(s.x, gy + 0.1, s.z);
    this.sys.particles.disc(BILE_FIRE, 16 * dt, em, R * 0.8); this.sys.particles.disc(IGN_GREEN, 2 * dt, em, R * 0.6);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
let ignFrame = -1, ignCount = 0;
function bileIgnition(sys: VfxSystem, x: number, y: number, z: number, r: number, power: number): void {
  // chained ignitions arrive in the same step: the first few get the full blast, the rest a small one
  if (ignFrame !== sys.time) { ignFrame = sys.time; ignCount = 0; }
  const full = ignCount++ < 4, gy = sys.ground(x, z), P = sys.particles, k = 0.7 + 0.5 * clamp01(power);
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.6), z);
  P.sphere(IGN_FIRE, Math.round((full ? 9 : 4) * k), em, 0.3, 0.3); P.sphere(IGN_GREEN, Math.round((full ? 6 : 3) * k), em, 0.3, 0.3);
  if (full) {
    shock(sys, x, z, r, [1.1, 0.7, 0.1], 0.3, 0.06); scorch(sys, x, z, r * 0.6, [1.0, 0.6, 0.05], 2);
    sys.lights.pulse(x, gy + 1, z, 0.9, 0.7, 0.2, 14, r * 3, 0.01, 0.04, 0.25, 2);
  }
}

// =================================================================================================== abyssGate
const SWIRL: PSpec = {
  blend: 'alpha', life: [0.8, 1.2], size: [0.4, 0.7], sizeEnd: 0.2, sprite: SPRG.smoke, spin: [1, 2], ramp: RAMP.water, ramp0: [0.3, 0.45], ramp1: 0.15, rampTex: 0.5,
  intensity: 1, alpha: [0.35, 0.5], fadeIn: 0.2, fadeOut: 0.4, ground: true, priority: 2,
};
const SWIRL_FOAM: PSpec = { life: [0.6, 1.0], size: [0.08, 0.14], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05, ramp: RAMP.water, ramp0: [0.75, 0.9], ramp1: 0.6, intensity: [1.2, 1.6], fadeIn: 0.2, fadeOut: 0.5, priority: 2 };
const VOIDDROP: PSpec = { ...DROP, ramp: RAMP.void, ramp0: [0.2, 0.4], ramp1: 0.1, intensity: [0.9, 1.2], blend: 'alpha' };
const DARKJET: PSpec = { ...JET, ramp: RAMP.water, ramp0: [0.25, 0.45], ramp1: 0.15, alpha: [0.5, 0.65] };
// the whirlpool: a flat ring mesh with spiral streaks (uv twist) scrolling around — dark water underneath, teal foam arms
const WHIRL: SurfacePreset = { ramp: RAMP.water, rampLo: 0.5, rampHi: 0.85, rampGain: 1.2, intensity: 0.9, noiseA: [5, 1, 0.5, 0], chanA: 'streaks', mix: 0, twist: 1.6, erode: [0.35, 0.3, 0.02, 0], maskV: [0, 0.25, 0.85, 1], side: 'double' };
const WHIRL_DARK: SurfacePreset = { ramp: RAMP.water, rampLo: 0.05, rampHi: 0.2, intensity: 0.6, alpha: 0.85, dark: 1, noiseA: [3, 1, 0.3, 0], chanA: 'streaks', mix: 0, twist: 1.6, erode: [-0.3, 0.3, 0.02, 0], maskV: [0, 0.05, 0.7, 1], side: 'double' };
const GATES_B: GateBVisual[] = [];
class GateAVisual extends EntityVisual {
  private pit!: Decal; private rim!: Decal; private pull!: Decal; private link!: Ribbon; private lensFx!: DistortFx; private fade = 1; private wd!: MeshFx; private wf!: MeshFx;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1;
    this.wd = this.mesh(Geo.ring(0.08, 48, 6), WHIRL_DARK, 'alpha'); this.wf = this.mesh(Geo.ring(0.08, 48, 6), WHIRL, 'add'); this.wf.seed = this.rng.next() * 10;
    this.pit = this.decal(DecalType.Shadow); this.pit.color = [0.0, 0.01, 0.03];
    this.rim = this.decal(DecalType.GlowRing); this.rim.p2 = 0.06; this.rim.color = [0.15, 0.55, 0.75];
    this.pull = this.decal(DecalType.GlowRing); this.pull.p2 = 0.015; this.pull.color = [0.2, 0.3, 0.55];
    const l = this.link = this.ribbon(2); l.facing = Facing.Ground; l.tex = RibbonTex.Wind; l.noise = 1; l.scroll = 3; l.uvScale = 1.5; l.seed = this.rng.next();
    l.halo = [0.08, 0.2, 0.35]; l.core = [0.25, 0.5, 0.7]; l.coreWidth = 0.3; l.width = 0.18;
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 1.2, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = Math.max(1, s.radius), L = Math.max(R, s.length), pw = this.fade * easeOut(this.age / 0.4), gy = sys.ground(s.x, s.z);
    const p = this.pit; p.x = s.x; p.z = s.z; p.size(R * 0.9); p.alpha = 0.9 * pw; p.commit();
    const r = this.rim; r.x = s.x; r.z = s.z; r.size(R); r.alpha = 0.5 * pw; r.commit();
    this.wd.mesh.position.set(s.x, gy + 0.04, s.z); this.wd.mesh.scale.set(R, 1, R); this.wd.mesh.rotation.set(0, -this.age * 1.2, 0); this.wd.alpha = pw;
    this.wf.mesh.position.set(s.x, gy + 0.06, s.z); this.wf.mesh.scale.set(R, 1, R); this.wf.mesh.rotation.set(0, -this.age * 1.2, 0); this.wf.alpha = 0.8 * pw;
    const q = this.pull; q.x = s.x; q.z = s.z; q.size(L); q.alpha = 0.25 * pw; q.commit();
    this.lensFx.at(s.x, gy + 0.3, s.z); this.lensFx.u.uSize.value.set(R * 1.4, R * 1.4); this.lensFx.u.uStrength.value = 0.02 * pw;
    // faint dashed link toward the nearest gate B
    let b: GateBVisual | null = null, bd = 1e9;
    for (const g of GATES_B) { const d = (g.cx - s.x) ** 2 + (g.cz - s.z) ** 2; if (d < bd) { bd = d; b = g; } }
    const l = this.link;
    if (b && !this.ending) {
      const dx = b.cx - s.x, dz = b.cz - s.z, d = Math.sqrt(bd) || 1;
      for (let i = 0; i < 8; i++) { const t = i / 7, x = s.x + dx * t, z = s.z + dz * t; l.setPoint(i, x, sys.ground(x, z) + 0.05 + Math.sin(t * Math.PI) * 0.0, z); l.pw[i] = Math.sin(t * Math.PI); }
      l.n = 8; l.alpha = (d > R * 2 ? 0.35 : 0) * pw;
    } else { l.n = 0; }
    l.commit();
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.08, s.z);
    sys.particles.orbit(SWIRL, 14 * dt, em, R * 0.4, R * 1.05, [2, 3], [-2, -1], [0, 0], 0.05, 0.15);
    sys.particles.orbit(SWIRL_FOAM, 24 * dt, em, R * 0.5, L, [1.5, 2.5], [-3, -2], [0, 0], 0.05, 0.2);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class GateBVisual extends EntityVisual {
  private pit!: Decal; private rim!: Decal; private fade = 1; private wf!: MeshFx; cx = 0; cz = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.cx = s.x; this.cz = s.z;
    this.wf = this.mesh(Geo.ring(0.08, 48, 6), WHIRL, 'add'); this.wf.seed = this.rng.next() * 10;
    this.pit = this.decal(DecalType.Shadow); this.pit.color = [0.0, 0.01, 0.03];
    this.rim = this.decal(DecalType.GlowRing); this.rim.p2 = 0.08; this.rim.color = [0.25, 0.4, 0.8];
    if (!GATES_B.includes(this)) GATES_B.push(this);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.8, s.radius), pw = this.fade * easeOut(this.age / 0.4), gy = this.sys.ground(s.x, s.z);
    this.cx = s.x; this.cz = s.z;
    const p = this.pit; p.x = s.x; p.z = s.z; p.size(R * 0.8); p.alpha = 0.75 * pw; p.commit();
    const r = this.rim; r.x = s.x; r.z = s.z; r.size(R * (1 + 0.05 * Math.sin(this.age * 6))); r.alpha = 0.45 * pw; r.commit();
    this.wf.mesh.position.set(s.x, gy + 0.06, s.z); this.wf.mesh.scale.set(-R, 1, R); this.wf.mesh.rotation.set(0, this.age * 1.5, 0); this.wf.alpha = 0.6 * pw;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.08, s.z);
    this.sys.particles.orbit(SWIRL, 8 * dt, em, R * 0.2, R * 0.6, [-2.5, -1.5], [1, 2], [0, 0], 0.05, 0.15);   // outflow (opposite spin)
  }
  protected override onEnd(): void { const i = GATES_B.indexOf(this); if (i >= 0) GATES_B.splice(i, 1); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
const ABYSS_HALO: [number, number, number] = [0.08, 0.25, 0.45], ABYSS_CORE: [number, number, number] = [0.3, 0.6, 0.85];
function abyssTeleport(sys: VfxSystem, p: number[]): void {
  const n = Math.min(10, Math.floor(p.length / 6)), now = sys.time;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const r = sys.ribbons.alloc(3, 'add');
    if (r.slot >= 0) {
      r.play(now, 0.4, 0.03, 0.3); r.tex = RibbonTex.Wind; r.noise = 1; r.scroll = 8; r.uvScale = 1; r.seed = sys.rng.next();
      r.halo = ABYSS_HALO; r.core = ABYSS_CORE; r.coreWidth = 0.3; r.width = 0.12; r.taper0 = 1; r.taper1 = 1;
      r.setPoint(0, ax, ay, az); r.setPoint(1, (ax + bx) * 0.5, Math.max(ay, by) + 2, (az + bz) * 0.5); r.setPoint(2, bx, by, bz); r.n = 3; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.groundY = sys.ground(ax, az); em.at(ax, em.groundY + 0.3, az); sys.particles.sphere(VOIDDROP, 6, em, 0.3, 0.6);
  }
}
function abyssArrive(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  sys.particles.cone(DROP, 14, em, 0, 1, 0, 0.6, 0.3); sys.particles.cone(VOIDDROP, 10, em, 0, 1, 0, 0.6, 0.3);
  shock(sys, x, z, r, [0.2, 0.5, 0.8], 0.35, 0.06);
}
function abyssGeyser(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + 0.2, z);
  sys.particles.cone(DARKJET, 26, em, 0, 1, 0, 0.25, 0.8); sys.particles.cone(DROP, 30, em, 0, 1, 0, 0.5, 0.8); sys.particles.cone(VOIDDROP, 18, em, 0, 1, 0, 0.6, 0.8);
  shock(sys, x, z, r, [0.2, 0.5, 0.9], 0.5, 0.08);
  sys.lights.pulse(x, gy + 2, z, 0.3, 0.55, 1, 16, r * 2, 0.01, 0.05, 0.3, 2);
  sys.feedback.shake(0.12);
}

// =================================================================================================== crystalConductor
const CC_SHOT: PSpec = { life: [0.05, 0.06], size: [0.3, 0.36], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.045, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.9, intensity: [1.8, 2], priority: 1 };
const CC_CHIP: PSpec = {
  life: [0.35, 0.6], size: [0.12, 0.22], speed: [3, 7], gravity: 10, drag: 0.6, sprite: SPRG.ice, spin: [5, 12], ramp: RAMP.ice, ramp0: [0.82, 0.95], ramp1: 0.7,
  intensity: [1.6, 2.2], fadeOut: 0.5, ground: true, priority: 2,
};
const CC_SPARK: PSpec = { ...PL_VSPARK, priority: 2 };
const PYLON: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.22, rampHi: 0.8, rampGain: 1.3, intensity: 1.0, alpha: 0.95, dark: 1,
  noiseA: [2, 3, 0, 0.1], chanA: 'cracks', noiseB: [3, 2, 0, 0], chanB: 'worley', mix: 0.45, erode: [-0.3, 0.1, 0.02, 0], fresnel: [1.6, 0.5, 0, 0], side: 'front',
};
const PYLON_RIM: SurfacePreset = { ramp: RAMP.lightning, rampLo: 0.7, rampHi: 0.98, rampGain: 1.4, intensity: 1.0, noiseA: [2, 6, 0, 2], chanA: 'streaks', mix: 0, erode: [0.05, 0.4, 0.02, 0], fresnel: [2.5, 0.5, 0, 1], side: 'front' };
const FENCE: Partial<BoltStyle> = { width: 0.05, halo: [0.4, 0.6, 1.6], core: [1.4, 1.6, 2.2], outer: [0.1, 0.15, 0.4], outerWidth: 0.35, roughness: 0.12, forks: 0, segments: 4, arch: 0.15, rejitter: 0.05 };
const SHARD_EUL_X = -Math.PI / 2;

class CrystalShardVisual extends EntityVisual {
  protected onInit(): void { this.endDuration = 0.02; }
  protected onUpdate(s: FxState): void {
    // rapid fire: one short stretched ice streak per frame, no mesh / ribbon
    em.reset(); em.at(s.x, s.y, s.z); em.vx = s.vx; em.vy = s.vy; em.vz = s.vz;
    this.sys.particles.point(CC_SHOT, 1, em);
  }
}
const CC_TIP: PSpec = { life: [0.05, 0.06], size: [0.9, 0.9], sprite: SPR.glow_soft, ramp: RAMP.lightning, ramp0: 0.9, ramp1: 0.88, intensity: [1.1, 1.1], fadeIn: 0.2, fadeOut: 0.6, priority: 2 };
const PY_H = 3.0, FENCE_TOP = 2.7, FENCE_LOW = 1.3;
class PylonVisual extends EntityVisual {
  private body!: MeshFx; private rim!: MeshFx; private base!: Decal; private gy = 0; private fade = 1; private shatter = false;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1; this.shatter = false; this.gy = this.sys.ground(s.x, s.z);
    this.body = this.mesh(Geo.shard(0.5, 5, 0.12), PYLON, 'alpha'); this.rim = this.mesh(Geo.shard(0.5, 5, 0.12), PYLON_RIM, 'add', 2);
    this.body.seed = this.rim.seed = this.rng.next() * 10;
    this.base = this.decal(DecalType.Frost); this.base.seed = this.rng.next(); this.base.rot = this.rng.next() * TAU;
    em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 0.4, s.z); this.sys.particles.sphere(CC_CHIP, 12, em, 0.3, 0.6);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { if (s.dataLen > 0 && s.data[0] > 0.5) this.shatter = true; this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const up = easeOut(this.age / 0.2) * this.fade, R = Math.max(0.4, s.radius);
    // a tall, slim ice crystal: the tip carries the fence
    this.body.mesh.position.set(s.x, this.gy - 0.2, s.z); this.body.mesh.rotation.set(SHARD_EUL_X, 0, 0);
    this.rim.mesh.position.set(s.x, this.gy - 0.2, s.z); this.rim.mesh.rotation.set(SHARD_EUL_X, 0, 0);
    this.body.mesh.scale.set(R * 1.7, R * 1.7, PY_H * up + 0.001); this.rim.mesh.scale.set(R * 1.8, R * 1.8, PY_H * 1.02 * up + 0.001);
    this.body.alpha = this.fade; this.rim.alpha = (0.5 + 0.3 * Math.sin(this.age * 9)) * this.fade;
    const b = this.base; b.x = s.x; b.z = s.z; b.size(R * 2.2); b.p0 = 0.9; b.alpha = 0.8 * this.fade; b.commit();
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + FENCE_TOP, s.z); em.size = 0.8 + 0.3 * Math.sin(this.age * 13);
    this.sys.particles.point(CC_TIP, 1, em); em.size = 1;
  }
  protected override onEnd(s: FxState): void {
    em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 1, s.z);
    this.sys.particles.sphere(CC_CHIP, this.shatter ? 18 : 8, em, 0.4, 0.3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
// the fence: each link is two strands (tip + waist) drawn as an alpha navy band with a white-blue core (reads on
// bright ground) plus crackling bolts; every 2 s a bright pulse runs the whole web
const FENCE_H: [number, number, number] = [0.05, 0.12, 0.45], FENCE_C: [number, number, number] = [0.8, 1.1, 1.6];
const FENCE_PULSE: Partial<BoltStyle> = { ...FENCE, width: 0.11, outerWidth: 0.6, halo: [0.6, 0.85, 2.0], core: [2, 2, 2.4], forks: 2, forkLen: 0.6 };
const MAXL = 5;
class ConductorWebVisual extends EntityVisual {
  private t = 0; private bands: Ribbon[] = [];
  protected onInit(): void {
    this.endDuration = 0.15; this.t = 0; this.bands.length = 0;
    for (let i = 0; i < MAXL * 2; i++) {
      const r = this.ribbon(1, 'alpha'); r.tex = RibbonTex.Electric; r.noise = 0.8; r.scroll = 6; r.uvScale = 0.35; r.seed = this.rng.next();
      r.halo = FENCE_H; r.core = FENCE_C; r.coreWidth = 0.3; r.taper0 = 0.7; r.taper1 = 0.7; this.bands.push(r);
    }
  }
  protected onUpdate(s: FxState, dt: number): void { this.draw(s, dt, 1); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.draw(s, dt, 1 - t); }
  private draw(s: FxState, dt: number, f: number): void {
    const sys = this.sys, n = Math.min(MAXL, s.dataLen > 0 ? Math.round(s.data[0]) : 0);
    const pulse = Math.max(0, 1 - ((this.age % 2) / 0.35));            // 2 s pylon pulse rhythm
    for (let k = 0; k < MAXL; k++) {
      for (let h = 0; h < 2; h++) {
        const r = this.bands[k * 2 + h];
        if (k >= n || 4 + 4 * k >= s.dataLen + 1) { r.n = 0; r.alpha = 0; r.commit(); continue; }
        const x0 = s.data[1 + 4 * k], z0 = s.data[2 + 4 * k], x1 = s.data[3 + 4 * k], z1 = s.data[4 + 4 * k], y = h === 0 ? FENCE_TOP : FENCE_LOW;
        r.setPoint(0, x0, sys.ground(x0, z0) + y, z0); r.setPoint(1, x1, sys.ground(x1, z1) + y, z1); r.n = 2;
        r.width = (h === 0 ? 0.14 : 0.09) * (1 + 0.8 * pulse); r.alpha = (h === 0 ? 0.75 : 0.5) * f * (0.8 + 0.2 * Math.sin(this.age * 23 + k)); r.commit();
      }
    }
    this.t -= dt;
    if (this.t > 0 || this.ending || dt <= 0) return;
    this.t = 0.1;
    const big = pulse > 0.7;
    for (let k = 0; k < n && 4 + 4 * k < s.dataLen + 1; k++) {
      const x0 = s.data[1 + 4 * k], z0 = s.data[2 + 4 * k], x1 = s.data[3 + 4 * k], z1 = s.data[4 + 4 * k], g0 = sys.ground(x0, z0), g1 = sys.ground(x1, z1);
      sys.boltFromPool().strike(x0, g0 + FENCE_TOP, z0, x1, g1 + FENCE_TOP, z1, sys.time, 0.13, this.rng.next() * 100, big ? FENCE_PULSE : FENCE, 2);
      if (this.rng.next() < 0.5 || big) sys.boltFromPool().strike(x0, g0 + FENCE_LOW, z0, x1, g1 + FENCE_LOW, z1, sys.time, 0.12, this.rng.next() * 100, FENCE, 3);
    }
  }
}
function pylonPulse(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + FENCE_TOP, z);
  sys.particles.sphere(CC_SPARK, 16, em, 0.3, 0.1); em.size = 2; sys.particles.point(CC_TIP, 1, em); em.size = 1; em.at(x, gy + 0.3, z);
  sys.particles.ring(CC_SPARK, 14, em, 0.4, 1, 0.1, 0.2);
  shock(sys, x, z, r, [0.45, 0.7, 1.5], 0.35, 0.05);
}
function pylonShatter(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + 1.2, z);
  sys.particles.sphere(CC_CHIP, 22, em, 0.4, 0.3); sys.particles.sphere(CC_SPARK, 18, em, 0.3, 0.2);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + sys.rng.sym(0.4), d = r * sys.rng.range(0.6, 1), ex = x + Math.cos(a) * d, ez = z + Math.sin(a) * d;
    sys.boltFromPool().strike(x, gy + 1.2, z, ex, sys.ground(ex, ez) + 0.1, ez, sys.time, 0.16, sys.rng.next() * 100, FENCE, 1);
  }
  shock(sys, x, z, r, [0.45, 0.75, 1.5], 0.4, 0.06);
  sys.lights.pulse(x, gy + 1.2, z, 0.5, 0.7, 1, 18, r * 2.5, 0.01, 0.04, 0.25, 2);
}

export function registerFusionsB1(sys: VfxSystem): void {
  sys.register('plasmaOrb', () => new PlasmaOrbVisual());
  sys.register('plasmaPool', () => new PlasmaPoolVisual());
  sys.on('burst', 'plasmaBounce', (s, ev) => { if (ev.t === 'burst') plasmaBounce(s, ev.x, ev.y, ev.z, ev.power); });
  sys.on('burst', 'plasmaOverload', (s, ev) => { if (ev.t === 'burst') plasmaOverload(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.on('chain', 'plasmaArc', (s, ev) => { if (ev.t === 'chain') plasmaArc(s, ev.points); });
  sys.register('geyserRune', () => new GeyserRuneVisual());
  sys.register('steamColumn', () => new SteamColumnVisual());
  sys.register('scaldSplash', () => new NoopVisual());
  sys.on('burst', 'steamEruption', (s, ev) => { if (ev.t === 'burst') steamEruption(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'scaldSplash', (s, ev) => { if (ev.t === 'burst') scaldSplash(s, ev.x, ev.y, ev.z); });
  sys.register('meteorLens', () => new MeteorLensVisual());
  sys.on('burst', 'meteorImpact', (s, ev) => { if (ev.t === 'burst') meteorImpact(s, ev.x, ev.z, ev.radius, 1); });
  sys.on('burst', 'meteorFragment', (s, ev) => { if (ev.t === 'burst') meteorImpact(s, ev.x, ev.z, ev.radius, 0.4); });
  sys.register('solarFocus', () => new SolarFocusVisual());
  sys.on('burst', 'solarOverheat', (s, ev) => { if (ev.t === 'burst') solarOverheat(s, ev.x, ev.z, ev.radius); });
  sys.register('blackFireball', () => new BlackFireballVisual());
  sys.on('burst', 'blackFlameImpact', (s, ev) => { if (ev.t === 'burst') blackImpact(s, ev.x, ev.y, ev.z, ev.radius, false); });
  sys.on('burst', 'soulfireBurst', (s, ev) => { if (ev.t === 'burst') blackImpact(s, ev.x, ev.y, ev.z, ev.radius, true); });
  sys.on('chain', 'blackFlameLeap', (s, ev) => { if (ev.t === 'chain') blackLeap(s, ev.points, ev.power); });
  sys.register('bileBreath', () => new BileBreathVisual());
  sys.register('bileSpot', () => new BileSpotVisual());
  sys.register('bileFuse', () => new NoopVisual());
  sys.register('bileFire', () => new BileFireVisual());
  sys.on('burst', 'bileIgnition', (s, ev) => { if (ev.t === 'burst') bileIgnition(s, ev.x, ev.y, ev.z, ev.radius, ev.power); });
  sys.register('abyssGateA', () => new GateAVisual());
  sys.register('abyssGateB', () => new GateBVisual());
  sys.on('chain', 'abyssTeleport', (s, ev) => { if (ev.t === 'chain') abyssTeleport(s, ev.points); });
  sys.on('burst', 'abyssArrive', (s, ev) => { if (ev.t === 'burst') abyssArrive(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'abyssGeyser', (s, ev) => { if (ev.t === 'burst') abyssGeyser(s, ev.x, ev.z, ev.radius); });
  sys.register('crystalShard', () => new CrystalShardVisual());
  sys.register('conductorPylon', () => new PylonVisual());
  sys.register('conductorWeb', () => new ConductorWebVisual());
  sys.on('burst', 'pylonPulse', (s, ev) => { if (ev.t === 'burst') pylonPulse(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'pylonShatter', (s, ev) => { if (ev.t === 'burst') pylonShatter(s, ev.x, ev.z, ev.radius); });
}
class NoopVisual extends EntityVisual {
  protected onInit(): void { this.endDuration = 0; }
  protected onUpdate(): void { /* intentionally invisible (logic-only kind) */ }
}

// Tier S fusions batch M5a, part 2: artificialSun 인공 태양 (light + gravity), eventHorizon 사건의 지평선 (dark + gravity),
// venomHurricane 맹독 허리케인 (poison + wind), eclipse 일식 (light + dark). docs/FX_CONTRACT.md §9.2.4.
// All sustained for 6–14 s: dim layers throughout; the flare / totality / Hawking burst are the only short peaks.
//
// artificialSun  a small warm sun 4 m up (bright core sphere + soft corona shell + a modest halo sprite), faint gold orbit
//                lines on the ground at r5 / r8, a low warm lamp. data[0] flare flash swells it briefly.
// sunPlanet      a small dark sphere (gravity violet-black) with a warm lit limb and a short violet trail.
// sunCorona      a warm gold annulus (length → radius) on the ground with rising heat motes, 3 s.
// solarRay       (chain) a thin gold beam sun → target (2-point self-freeing ribbon) + a hit glint.
// solarFlare     (burst) the one peak: core flash, gold shock ring r8, radial sparks, short light.
// eventHorizon   a true-black disc (alpha mesh) r`length` with a thin pale-violet rim, inside the r`radius` dilation:
//                a faint darkening, slow inward-shrinking ripple rings, inward dust, a light lens.
// horizonErase   (burst) the enemy is torn into dark streaks spiralling into the nearest horizon + a violet pop.
// hawkingRadiation (burst) a pale white-violet shock ring out to r8 + radial sparks.
// venomHurricane the calm eye (thin mint ring at r2) only — the arms carry it.
// venomArm       a green cloud band along the 5-point spiral (alpha ribbon, width = hit width) + a mint wind-streak ribbon
//                on top; green cloud puffs and mint streaks blowing along the rotation.
// hurricaneDisperse (burst) green clouds thrown out along the arms + a mint gust ring.
// eclipse        the umbra (dark ground disc r`length`, breathing) with a thin gold diamond-ring rim, the pale gold
//                corona annulus out to r`radius`, a solid black disc hovering 2 m up with a thin gold rim (gold halo only at
//                totality). data[1] = totality flash.
// eclipseTotality (burst) the diamond-ring flash: a 4-point star on the umbra rim + a pale gold shock ring.
// eclipseFlare   (chain) a gold-white line disc → cursed enemy + a star burst on it.
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, TAU } from './common';

const em = new Emitter();
const WHITE_GOLD: [number, number, number] = [1.6, 1.25, 0.7];

// =================================================================================================== artificialSun
const SUN_CORE: SurfacePreset = {
  ramp: RAMP.light, rampLo: 0.72, rampHi: 0.97, rampGain: 1.3, intensity: 1.25,
  noiseA: [3, 3, 0.4, 0.3], chanA: 'perlin', noiseB: [6, 4, -0.3, 0.5], chanB: 'worley', mix: 0.4, erode: [-0.3, 0.2, 0.02, 0], fresnel: [1.5, -0.25, 0, 0], side: 'front',
};
const SUN_SHELL: SurfacePreset = {
  ramp: RAMP.fire, rampLo: 0.55, rampHi: 0.9, rampGain: 1.2, intensity: 0.9,
  noiseA: [2, 2, 0.6, -0.4], chanA: 'swirl', mix: 0, erode: [0.02, 0.4, 0.02, 0], fresnel: [2.2, 0.5, 0, 1], side: 'front',
};
const PLANET: SurfacePreset = { ramp: RAMP.gravity, rampLo: 0.02, rampHi: 0.12, intensity: 0.45, dark: 1, alpha: 1, noiseA: [3, 3, 0, 0], chanA: 'perlin', mix: 0, erode: [-0.5, 0.1, 0.01, 0], fresnel: [2, -0.3, 0, 0], side: 'front' };
const LIMB: SurfacePreset = { ramp: RAMP.light, rampLo: 0.7, rampHi: 0.95, rampGain: 1.3, intensity: 1.1, mix: 0, erode: [0.04, 0.45, 0.02, 0], fresnel: [2.5, 0.6, 0, 1], side: 'front' };
const HALO: PSpec = { life: [0.05, 0.06], size: [1, 1], sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 0.82, ramp1: 0.8, intensity: [0.45, 0.45], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const FLARE_FLASH: PSpec = { life: [0.16, 0.2], size: [4, 4.5], sizeEnd: 2, sprite: SPR.star_6pt, ramp: RAMP.light, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 1.8], fadeIn: 0.01, priority: 0 };
const FLARE_SPARK: PSpec = {
  life: [0.4, 0.7], size: [0.08, 0.14], speed: [10, 16], drag: 2.5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.light, ramp0: [0.85, 1], ramp1: 0.7, intensity: [2.5, 3.5], fadeOut: 0.6, priority: 1,
};
const HEAT: PSpec = { life: [0.8, 1.3], size: [0.06, 0.1], speed: [0.2, 0.5], gravity: -1.2, sprite: SPR.ember, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.6, 2.2], turb: 0.3, fadeOut: 0.5, priority: 3 };
const RAY_HIT: PSpec = { life: [0.12, 0.18], size: [0.5, 0.7], sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2], fadeIn: 0.02, priority: 1 };

// 항성 표면에서 솟아올라 다시 닿는 홍염.
const PROMINENCE = strands(10,26,0.63,[2.4,1.25,0.21],[1.73,0.18,0.03],(i,u,w,p)=>{
  const bow = Math.sin(Math.PI*u), h = 0.49+0.31*Math.cos(4.62*i);
  polar(p,i*TAU/10+u*0.72,0.88+bow*h+0.043*w,(0.75*Math.sin(8.2*i)+0.08*w)*bow);
});

class ArtificialSunVisual extends EntityVisual {
  private prominence!: MeshFx;
  private core!: MeshFx; private shell!: MeshFx; private orbits: Decal[] = []; private pool!: Decal; private lamp!: VLight; private fade = 1; private spin = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1; this.spin = 0;
    this.core = this.mesh(Geo.sphere(28, 18), SUN_CORE, 'add'); this.shell = this.mesh(sculpt(Geo.sphere(32, 20), 'molten'), SUN_SHELL, 'add');
    this.core.seed = this.rng.next() * 10; this.shell.seed = this.rng.next() * 10;
    this.orbits.length = 0;
    for (const r of [5, 8]) {
      const d = this.decal(DecalType.GlowRing); d.size(r); d.p2 = 0.012; d.color = [0.9, 0.62, 0.25]; d.fadeIn = 0.4; this.orbits.push(d);
    }
    this.pool = this.decal(DecalType.Glow); this.pool.color = [0.45, 0.32, 0.12]; this.pool.fadeIn = 0.4;
    this.prominence = this.threadMesh(PROMINENCE, 1);
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.8, 0.5, 0, 14, 0.3, 1, 0.05);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const pw = clamp01(s.power + 0.3) * this.fade, fl = s.dataLen > 0 ? clamp01(s.data[0]) : 0, rise = easeOut(this.age / 0.5);
    this.spin += dt * 0.6;
    const cr = (0.54 + 0.32 * fl) * rise * (0.3 + 0.7 * this.fade) + 0.001;
    this.core.mesh.position.set(s.x, s.y, s.z); this.core.mesh.scale.setScalar(cr); this.core.mesh.rotation.set(0, this.spin, 0);
    this.shell.mesh.position.set(s.x, s.y, s.z); this.shell.mesh.scale.setScalar(cr * 1.7); this.shell.mesh.rotation.set(0.3, -this.spin * 0.7, 0);
    this.core.alpha = 0.72*pw; this.shell.alpha = (0.45 + 0.5 * fl) * pw;
    place(this.prominence, s.x,s.y,s.z,cr*1.53,cr*1.8,this.spin*1.76,pw*(0.91+fl));
    for (const d of this.orbits) { d.x = s.x; d.z = s.z; d.alpha = 0.22 * pw; d.commit(); }
    const p = this.pool; p.x = s.x; p.z = s.z; p.size(3 + 3 * fl); p.alpha = (0.25 + 0.4 * fl) * pw; p.commit();
    this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = (7 + 28 * fl) * pw; this.lamp.distance = 14 + 6 * fl;
    if (dt <= 0 || pw < 0.05) return;
    em.reset(); em.at(s.x, s.y, s.z); em.size = cr * (5 + 6 * fl); em.intensity = 0.7 + 1.2 * fl;
    this.sys.particles.point(HALO, 1, em); em.size = 1; em.intensity = 1;
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class SunPlanetVisual extends EntityVisual {
  private body!: MeshFx; private limb!: MeshFx; private trail!: Ribbon; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1;
    this.body = this.mesh(Geo.sphere(20, 14), PLANET, 'alpha'); this.limb = this.mesh(Geo.sphere(20, 14), LIMB, 'add');
    const t = this.trail = this.ribbon(2);
    t.tex = RibbonTex.Plain; t.halo = [0.35, 0.12, 0.6]; t.core = [0.6, 0.35, 0.9]; t.coreWidth = 0.3; t.taper0 = 1; t.taper1 = 0; t.width = 0.22;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const r = Math.max(0.3, s.radius) * 0.6 * easeOut(this.age / 0.3) * (0.2 + 0.8 * this.fade) + 0.001;
    this.body.mesh.position.set(s.x, s.y, s.z); this.body.mesh.scale.setScalar(r);
    this.limb.mesh.position.set(s.x, s.y, s.z); this.limb.mesh.scale.setScalar(r * 1.06);
    this.body.alpha = this.fade; this.limb.alpha = 0.8 * this.fade;
    if (!this.ending) { const t = this.trail; t.trailPush(s.x, s.y, s.z, 0.35, 10); t.alpha = 0.6; t.commit(); }
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.3); }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class SunCoronaVisual extends EntityVisual {
  private band!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.fade = 1;
    this.band = this.decal(DecalType.GlowRing); this.band.color = [1.0, 0.65, 0.22]; this.band.fadeIn = 0.25;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(1, s.radius), w = clamp01((R - Math.max(0, s.length)) / R) * 0.5, pw = clamp01(s.power + 0.3) * this.fade;
    const b = this.band; b.x = s.x; b.z = s.z; b.size(R); b.p2 = Math.max(0.03, w); b.alpha = (0.32 + 0.06 * Math.sin(this.age * 6)) * pw; b.commit();
    if (dt <= 0 || this.ending) return;
    const gy = this.sys.ground(s.x, s.z);
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.1, s.z);
    this.sys.particles.ring(HEAT, 30 * dt * pw, em, (R + s.length) * 0.5, 0, 0, 0, (R - s.length) * 0.5);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
const RAY_HALO: [number, number, number] = [1.0, 0.6, 0.18], RAY_CORE: [number, number, number] = [1.8, 1.5, 0.9];
function solarRay(sys: VfxSystem, p: number[]): void {
  const n = Math.min(8, Math.floor(p.length / 6)), now = sys.time;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const r = sys.ribbons.alloc(2, 'add');
    if (r.slot >= 0) {
      r.play(now, 0.22, 0.03, 0.15);
      r.tex = RibbonTex.Plain; r.halo = RAY_HALO; r.core = RAY_CORE; r.coreWidth = 0.35; r.width = 0.07; r.taper0 = 0.6; r.taper1 = 1;
      r.setPoint(0, ax, ay, az); r.setPoint(1, bx, by, bz); r.n = 2; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.at(bx, by, bz); sys.particles.point(RAY_HIT, 1, em);
  }
}
function solarFlare(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles, sy = Math.max(y, gy + 3);
  em.reset(); em.groundY = gy; em.at(x, sy, z);
  P.point(FLARE_FLASH, 1, em); P.sphere(FLARE_SPARK, 28, em, 0.4, -0.2);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [1.4, 0.95, 0.4]; sh.p2 = 0.08; sh.p3 = 0.05; sh.spawn = sys.time; sh.life = 0.5; sh.commit();
  sys.lights.pulse(x, sy, z, 1, 0.82, 0.5, 30, r * 2, 0.02, 0.05, 0.35, 1);
  sys.feedback.flash(1, 0.85, 0.5, 0.06);
}

// =================================================================================================== eventHorizon
const VOID_DISC: SurfacePreset = { ramp: RAMP.void, rampLo: 0, rampHi: 0.04, intensity: 0.15, dark: 1, alpha: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'double' };
const EH_DUST: PSpec = {
  blend: 'alpha', life: [1.2, 1.8], size: [0.6, 1.0], sizeEnd: 0.3, sprite: SPRG.smoke, spin: [0.5, 1.5], ramp: RAMP.gravity, ramp0: 0.15, ramp1: 0.05, rampTex: 0.5,
  intensity: 0.9, alpha: [0.18, 0.28], fadeIn: 0.3, fadeOut: 0.6, priority: 3,
};
const EH_MOTE: PSpec = { life: [0.8, 1.2], size: [0.05, 0.09], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05, ramp: RAMP.gravity, ramp0: 0.8, ramp1: 0.6, intensity: [1.4, 2], fadeIn: 0.2, fadeOut: 0.5, priority: 3 };
const SPAGHETTI: PSpec = {
  blend: 'alpha', life: [0.35, 0.5], size: [0.18, 0.3], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.12, ramp: RAMP.void, ramp0: [0.1, 0.25], ramp1: 0.05,
  intensity: 1, alpha: [0.7, 0.9], fadeIn: 0.05, fadeOut: 0.4, priority: 1,
};
const ERASE_POP: PSpec = { life: [0.18, 0.24], size: [1.4, 1.8], sizeEnd: 0.2, sprite: SPR.glow_ring_soft, ramp: RAMP.gravity, ramp0: 0.75, ramp1: 0.6, intensity: [1.2, 1.5], fadeIn: 0.01, priority: 1 };
const HAWK_SPARK: PSpec = {
  life: [0.5, 0.8], size: [0.08, 0.14], speed: [9, 15], drag: 2, gravity: 2, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05,
  ramp: RAMP.gravity, ramp0: [0.85, 1], ramp1: 0.7, intensity: [2.5, 3.5], fadeOut: 0.6, ground: true, priority: 1,
};
const HAWK_FLASH: PSpec = { life: [0.14, 0.18], size: [3, 3.5], sizeEnd: 1.5, sprite: SPR.star_6pt, ramp: RAMP.gravity, ramp0: 0.95, ramp1: 0.85, intensity: [1.5, 1.8], fadeIn: 0.01, priority: 0 };

const HORIZONS: EventHorizonVisual[] = [];
// 빛이 수평선 안으로 말려들면서 한쪽만 위로 휘어진다.
const HORIZON = strands(5,62,-0.79,[1.3,0.84,1.94],[0.28,0.1,0.65],(i,u,w,p)=>{
  const a = i*TAU/5+4.9*u;
  polar(p,a,0.94+u*u*0.56+w*0.039,0.12+Math.max(0,Math.sin(a))*u+0.065*w);
});

class EventHorizonVisual extends EntityVisual {
  private horizon!: MeshFx;
  private disc!: MeshFx; private rim!: Decal; private dim!: Decal; private ripples: Decal[] = []; private lensFx!: DistortFx; private fade = 1;
  private folds: Ribbon[] = [];
  cx = 0; cz = 0; cy = 0; hr = 2.5;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.disc = this.mesh(Geo.disc(48, 2), VOID_DISC, 'alpha');
    this.folds.length = 0;
    for (let i = 0; i < 3; i++) {
      const line = this.ribbon(2);
      line.halo = [0.21, 0.06, 0.59]; line.core = [1.5, 0.72, 2.2];
      line.width = 0.16; line.coreWidth = 0.32; line.noise = 0.26; line.tex = RibbonTex.Wind; line.scroll = -3;
      this.folds.push(line);
    }
    this.dim = this.decal(DecalType.Shadow); this.dim.color = [0.02, 0.0, 0.04]; this.dim.fadeIn = 0.5;
    this.rim = this.decal(DecalType.GlowRing); this.rim.p2 = 0.035; this.rim.color = [0.85, 0.6, 1.3]; this.rim.fadeIn = 0.3;
    this.ripples.length = 0;
    for (let i = 0; i < 3; i++) { const d = this.decal(DecalType.GlowRing); d.p2 = 0.02; d.color = [0.38, 0.28, 0.6]; this.ripples.push(d); }
    this.horizon = this.threadMesh(HORIZON, 1);
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.3, 2);
    if (!HORIZONS.includes(this)) HORIZONS.push(this);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(1, s.radius), h = Math.max(0.5, s.length) * easeOut(this.age / 0.5) * (0.3 + 0.7 * this.fade), pw = clamp01(s.power + 0.3) * this.fade;
    const gy = this.sys.ground(s.x, s.z);
    this.cx = s.x; this.cz = s.z; this.cy = gy; this.hr = h;
    const m = this.disc.mesh; m.position.set(s.x, gy + 0.06, s.z); m.scale.set(h, 1, h); this.disc.alpha = 0.97 * pw;
    const rm = this.rim; rm.x = s.x; rm.z = s.z; rm.size(h * 1.04); rm.alpha = (0.55 + 0.1 * Math.sin(this.age * 9)) * pw; rm.commit();
    place(this.horizon, s.x,gy+0.09,s.z,h,h*1.35,-this.age*1.35,pw*0.86);
    const dm = this.dim; dm.x = s.x; dm.z = s.z; dm.size(R); dm.alpha = 0.4 * pw; dm.commit();
    for (let i = 0; i < 3; i++) {              // slow ripples shrinking from the dilation edge into the horizon
      const t = ((this.age / 3) + i / 3) % 1, rr = R - (R - h) * t;
      const d = this.ripples[i]; d.x = s.x; d.z = s.z; d.size(rr); d.alpha = 0.3 * Math.sin(t * Math.PI) * pw; d.commit();
    }
    // 광선은 소멸 경계에서 수평선 위로 휜 뒤 검은 중심으로 사라진다.
    this.lensFx.at(s.x, gy + 0.3, s.z); this.lensFx.u.uSize.value.set(h * 2.6, h * 2.6);
    this.lensFx.u.uStrength.value = (0.043 + 0.003 * Math.min(s.data[1], 5)) * pw;
    for (let j = 0; j < this.folds.length; j++) {
      const line = this.folds[j];
      line.n = 28; line.alpha = pw * 0.82;
      for (let k = 0; k < line.n; k++) {
        const u = k / (line.n - 1), a = TAU * j / 3 + this.age * 0.74 + 4.2 * u * u;
        const d = h * (1.52 - u * 0.85), bend = Math.sin(Math.PI * u);
        line.setPoint(k, s.x + Math.cos(a) * d, gy + 0.1 + bend * bend * h * 0.64, s.z + Math.sin(a) * d);
        line.pw[k] = 0.05 + bend * (0.72 + 0.23 * Math.sin(u * 15 - this.age * 8));
      }
      line.commit();
    }
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + 0.2, s.z);
    this.sys.particles.orbit(EH_DUST, 5 * dt, em, h + 1, R, [0.4, 0.7], [-2.5, -1.5], [0, 0.1], 0, 0.4);
    this.sys.particles.orbit(EH_MOTE, 14 * dt, em, h + 0.5, R * 0.8, [0.8, 1.4], [-4, -2.5], [0, 0], 0.1, 0.8);
  }
  protected override onEnd(): void { const i = HORIZONS.indexOf(this); if (i >= 0) HORIZONS.splice(i, 1); }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function horizonErase(sys: VfxSystem, x: number, y: number, z: number): void {
  let best: EventHorizonVisual | null = null, bd = 1e9;
  for (const h of HORIZONS) { const d = (h.cx - x) ** 2 + (h.cz - z) ** 2; if (d < bd) { bd = d; best = h; } }
  const gy = sys.ground(x, z), cx = best ? best.cx : x, cz = best ? best.cz : z, P = sys.particles;
  const ey = Math.max(y, gy + 0.6);
  em.reset(); em.groundY = gy;
  // the body stretched into the disc: dark streaks pulled from the enemy toward the centre over ~0.4 s
  for (let i = 0; i < 18; i++) {
    const px = x + sys.rng.sym(0.45), py = ey + sys.rng.sym(0.5), pz = z + sys.rng.sym(0.45), k = 1 / sys.rng.range(0.3, 0.45);
    em.at(px, py, pz); P.spawn(SPAGHETTI, em, px, py, pz, (cx - px) * k, (gy + 0.1 - py) * k, (cz - pz) * k);
  }
  em.at(x, ey, z); P.point(ERASE_POP, 1, em);
}
function hawking(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.6, z);
  P.point(HAWK_FLASH, 1, em); P.ring(HAWK_SPARK, 32, em, 0.6, 1, 0.15, 0.1);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [0.9, 0.75, 1.4]; sh.p2 = 0.06; sh.p3 = 0.05; sh.spawn = sys.time; sh.life = 0.5; sh.commit();
  sys.lights.pulse(x, gy + 1, z, 0.75, 0.6, 1, 28, r * 1.8, 0.02, 0.05, 0.35, 1);
  sys.feedback.shake(0.12);
}

// =================================================================================================== venomHurricane
const ARM_N = 9;   // the 5 sim points + midpoints (smooth curve)
const V_CLOUD: PSpec = {
  blend: 'alpha', life: [0.5, 0.75], size: [1.6, 2.4], sizeEnd: 1.3, sprite: SPRG.smoke, spin: [0.4, 1], ramp: RAMP.poison, ramp0: [0.38, 0.55], ramp1: 0.3, rampTex: 0.5,
  intensity: 1, alpha: [0.38, 0.5], fadeIn: 0.15, fadeOut: 0.5, priority: 1,
};
const V_LIME: PSpec = { ...V_CLOUD, size: [1.0, 1.5], ramp0: [0.7, 0.82], ramp1: 0.6, intensity: 1.1, alpha: [0.25, 0.35], priority: 2 };
const V_STREAK: PSpec = {
  blend: 'alpha', life: [0.3, 0.45], size: [0.25, 0.4], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.08, ramp: RAMP.venomTide, ramp0: [0.8, 0.92], ramp1: 0.75,
  intensity: [1.2, 1.4], alpha: [0.55, 0.8], additive: 0.4, fadeIn: 0.15, fadeOut: 0.5, priority: 2,
};
const V_DROP: PSpec = { ...V_STREAK, life: [0.28, 0.52], size: [0.11, 0.17], gravity: 11, stretch: 0.045, ramp: RAMP.poison, ground: true };
const V_PUFF: PSpec = { ...V_CLOUD, life: [1.0, 1.6], size: [1.5, 2.2], sizeEnd: 2.2, speed: [3, 6], drag: 1.6, alpha: [0.3, 0.42], priority: 1 };

class VenomHurricaneVisual extends EntityVisual {
  private eye!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.eye = this.decal(DecalType.GlowRing); this.eye.p2 = 0.05; this.eye.color = [0.25, 0.6, 0.3]; this.eye.fadeIn = 0.3;
    this.pose(s);
  }
  protected onUpdate(s: FxState): void { this.pose(s); }
  private pose(s: FxState): void {
    const e = this.eye; e.x = s.x; e.z = s.z; e.size(2); e.alpha = 0.3 * clamp01(s.power + 0.3) * this.fade; e.commit();
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class VenomArmVisual extends EntityVisual {
  private band!: Ribbon; private wall!: Ribbon; private wind!: Ribbon; private fade = 1;
  private px = new Float32Array(ARM_N); private pz = new Float32Array(ARM_N); private lastA = NaN; private omega = 1.6;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.lastA = NaN; this.omega = 1.6;
    const b = this.band = this.ribbon(1, 'alpha');
    b.facing = Facing.Ground; b.tex = RibbonTex.Flame; b.noise = 0.7; b.scroll = 0.6; b.uvScale = 0.25; b.seed = this.rng.next();
    b.halo = [0.36, 0.62, 0.1]; b.core = [0.08, 0.2, 0.04]; b.coreWidth = 0.7;
    // a raised camera-facing cloud wall along the arm (volume, readable from the iso camera on both grounds)
    const c = this.wall = this.ribbon(1, 'alpha');
    c.tex = RibbonTex.Flame; c.noise = 1; c.scroll = 0.8; c.uvScale = 0.3; c.seed = this.rng.next();
    c.halo = [0.3, 0.55, 0.1]; c.core = [0.12, 0.3, 0.06]; c.coreWidth = 0.6;
    const w = this.wind = this.ribbon(1);
    w.facing = Facing.Ground; w.tex = RibbonTex.Wind; w.noise = 1; w.scroll = -3; w.uvScale = 0.5; w.seed = this.rng.next();
    w.halo = [0.12, 0.38, 0.2]; w.core = [0.45, 0.9, 0.6]; w.coreWidth = 0.25;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, pw = clamp01(s.power + 0.3) * this.fade, grow = easeOut(this.age / 0.4), W = Math.max(0.4, s.radius);
    if (s.dataLen < 11) return;
    const X = this.px, Z = this.pz;
    for (let i = 0; i < 5; i++) { X[i * 2] = s.data[1 + i * 2]; Z[i * 2] = s.data[2 + i * 2]; }
    for (let i = 1; i < ARM_N; i += 2) { X[i] = (X[i - 1] + X[i + 1]) * 0.5; Z[i] = (Z[i - 1] + Z[i + 1]) * 0.5; }
    const n = Math.max(2, Math.round(ARM_N * grow));
    for (let k = 0; k < 3; k++) {
      const r = k === 0 ? this.band : k === 1 ? this.wall : this.wind;
      for (let i = 0; i < n; i++) {
        const phase = i*1.33 - this.age*5.6, lift = Math.sin(phase)*0.46;
        const y = sys.ground(X[i], Z[i]) + (k === 0 ? 0.05 : k === 1 ? 0.76+lift : 1.16-lift);
        r.setPoint(i, X[i]+(k ? 0.31*Math.cos(phase) : 0), y, Z[i]);
        const u = i / (ARM_N - 1); r.pw[i] = Math.min(1, u * 6) * Math.min(1, (1 - u) * 5 + 0.15);
      }
      r.n = n; r.width = W * (k === 0 ? 1.0 : k === 1 ? 0.61 : 0.22); r.alpha = (k === 0 ? 0.78 : k === 1 ? 0.54 : 0.84) * pw; r.commit();
    }
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    // clouds and streaks blowing along the rotation (tangent around the player = the centre)
    const cx = sys.focus.x, cz = sys.focus.z, P = sys.particles;
    // angular speed of the arm (from its outer point), so clouds ride WITH the arm instead of trailing off it
    const a = Math.atan2(Z[ARM_N - 1] - cz, X[ARM_N - 1] - cx);
    if (this.lastA === this.lastA) { let d = a - this.lastA; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; this.omega += (d / dt - this.omega) * Math.min(1, dt * 4); }
    this.lastA = a;
    const om = this.omega;
    em.reset();
    for (let i = 1; i < ARM_N; i++) {
      const x = X[i], z = Z[i], rx = x - cx, rz = z - cz, rl = Math.hypot(rx, rz) || 1, tx = -rz / rl, tz = rx / rl, gy = sys.ground(x, z), v = om * rl;
      em.groundY = gy; em.at(x, gy + 0.7, z); em.vx = tx * v * 0.95; em.vy = 0.1; em.vz = tz * v * 0.95;
      P.disc(V_CLOUD, 4 * W * dt, em, W * 0.7);
      if (i & 1) { em.y = gy + 1.1; P.disc(V_LIME, 2 * W * dt, em, W * 0.6);
        em.vx = -tx * 4; em.vz = -tz * 4; em.vy = 1.6;
        P.disc(V_DROP, 4 * dt, em, W * 0.32);
      }
      else { em.vx = tx * v * 1.3; em.vz = tz * v * 1.3; em.y = gy + 0.5; P.disc(V_STREAK, 4 * W * dt, em, W * 0.8); }
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function disperse(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.6, z);
  P.ring(V_PUFF, 24, em, r * 0.5, 1, 0.05, 0.3, r * 0.3);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [0.3, 0.8, 0.45]; sh.p2 = 0.15; sh.p3 = 0.05; sh.spawn = sys.time; sh.life = 0.6; sh.commit();
}

// =================================================================================================== eclipse
const ECL_DISC: SurfacePreset = { ramp: RAMP.void, rampLo: 0, rampHi: 0.05, intensity: 0.2, dark: 1, alpha: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'double' };
const ECL_RIM: SurfacePreset = { ramp: RAMP.light, rampLo: 0.72, rampHi: 0.9, rampGain: 1.2, intensity: 0.7, mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'double' };
const ECL_HALO: PSpec = { life: [0.05, 0.06], size: [1, 1], sprite: SPR.glow_ring_soft, ramp: RAMP.light, ramp0: 0.8, ramp1: 0.78, intensity: [0.7, 0.7], fadeIn: 0.2, fadeOut: 0.6, priority: 1 };
const DIAMOND: PSpec = { life: [0.22, 0.3], size: [2.2, 2.6], sizeEnd: 1.2, sprite: SPR.star_4pt, rot: [0.6, 0.9], ramp: RAMP.light, ramp0: 0.97, ramp1: 0.85, intensity: [2, 2.4], fadeIn: 0.01, priority: 0 };
const CORONA_MOTE: PSpec = { life: [0.8, 1.2], size: [0.05, 0.09], speed: [0.1, 0.3], gravity: -0.6, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.4, 2], fadeOut: 0.5, priority: 3 };
const UMBRA_WISP: PSpec = {
  blend: 'alpha', life: [1.0, 1.4], size: [0.8, 1.2], sizeEnd: 1.4, speed: [0.1, 0.3], gravity: -0.3, sprite: SPRG.smoke, spin: [0.3, 0.8], ramp: RAMP.dark, ramp0: 0.1, ramp1: 0.03,
  rampTex: 0.5, intensity: 0.7, alpha: [0.18, 0.28], fadeIn: 0.3, fadeOut: 0.5, priority: 3,
};
const FLARE_HIT: PSpec = { life: [0.2, 0.28], size: [0.9, 1.2], sizeEnd: 0.4, sprite: SPR.star_6pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.95, ramp1: 0.8, intensity: [1.8, 2.2], fadeIn: 0.01, priority: 1 };

// 일식 가장자리에서 드러나는 불규칙한 금빛 광선.
const BAILEYS = strands(34,10,0.52,[2.1,1.48,0.65],[0.66,0.24,0.86],(i,u,w,p)=>{
  const length = 0.14+0.48*Math.pow(0.5+0.5*Math.cos(i*9.2),3);
  polar(p,i*TAU/34+w*(0.049-0.04*u)+u*0.13,0.98+u*length,0.02+0.17*u*u);
});

class EclipseVisual extends EntityVisual {
  private baileys!: MeshFx;
  private crescent!: Ribbon; private umbra!: Decal; private edge!: Decal; private corona!: Decal; private disc!: MeshFx; private rim!: MeshFx; private lamp!: VLight; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1;
    this.umbra = this.decal(DecalType.Shadow); this.umbra.color = [0.02, 0.0, 0.04]; this.umbra.fadeIn = 0.4;
    this.corona = this.decal(DecalType.GlowRing); this.corona.color = [0.75, 0.6, 0.3]; this.corona.fadeIn = 0.4;
    this.edge = this.decal(DecalType.GlowRing); this.edge.p2 = 0.03; this.edge.color = [1.2, 0.95, 0.5]; this.edge.fadeIn = 0.3;
    const c = this.crescent = this.ribbon(1);
    c.tex = RibbonTex.Plain; c.facing = Facing.Ground; c.halo = [1.58, 0.8, 0.17]; c.core = [2.1, 1.48, 0.68]; c.coreWidth = 0.42;
    this.disc = this.mesh(Geo.disc(40, 2), ECL_DISC, 'alpha'); this.rim = this.mesh(Geo.ring(0.92, 48, 1), ECL_RIM, 'add');
    this.baileys = this.threadMesh(BAILEYS, 1);
    this.lamp = this.light(s.x, s.y, s.z, 1, 0.85, 0.55, 0, 10, 0.2, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(1, s.radius), u = Math.max(0.3, s.length), pw = clamp01(s.power + 0.3) * this.fade * easeOut(this.age / 0.4);
    const br = s.dataLen > 0 ? clamp01(s.data[0]) : 0, fl = s.dataLen > 1 ? clamp01(s.data[1]) : 0, gy = this.sys.ground(s.x, s.z);
    const um = this.umbra; um.x = s.x; um.z = s.z; um.size(u * 1.1); um.alpha = (0.88 + 0.1 * br) * pw; um.commit();
    const ed = this.edge; ed.x = s.x; ed.z = s.z; ed.size(u * 1.02); ed.alpha = (0.25 + 0.12 * br + 0.9 * fl) * pw; ed.commit();
    // corona: a pale gold band from the umbra edge out to R
    const co = this.corona; co.x = s.x; co.z = s.z; co.size(R); co.p2 = Math.max(0.04, (R - u) / R * 0.5); co.alpha = (0.1 + 0.05 * (1 - br) + 0.35 * fl) * pw; co.commit();
    // 빛을 가리는 원판과 초승달. 개기 순간에는 가느다란 금환만 남긴다.
    const dr = (0.75 + 0.25 * u) * pw + 0.001;
    const gap = (1 - fl) * (0.45 - br * 0.28), c = this.crescent;
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (0.5 + i / 16), w = Math.max(0, -Math.cos(a));
      const r = dr * (1 - gap * 0.42 * w);
      c.setPoint(i, s.x + Math.cos(a) * r, s.y + 0.06, s.z + Math.sin(a) * r);
      c.pw[i] = w;
    }
    c.n = 17; c.width = gap * dr * 0.66; c.alpha = (1 - fl) * pw; c.commit();
    this.disc.mesh.position.set(s.x + gap * dr, s.y + 0.03, s.z); this.disc.mesh.scale.set(dr, 1, dr); this.disc.alpha = pw;
    this.rim.mesh.position.set(s.x, s.y + 0.01, s.z); this.rim.mesh.scale.set(dr * 1.04, 1, dr * 1.04); this.rim.alpha = (0.65 + 0.22 * br + 1.2 * fl) * pw;
    place(this.baileys, s.x,s.y+0.018,s.z,dr,dr,-this.age*0.18,pw*(0.54+fl*0.86));
    this.lamp.set(s.x, s.y, s.z); this.lamp.intensity = (3 + 22 * fl) * pw;
    if (dt <= 0 || pw < 0.05 || this.ending) return;
    const P = this.sys.particles;
    em.reset(); em.groundY = gy;
    if (fl > 0.03) { em.at(s.x, s.y + 0.02, s.z); em.size = dr * 2.6; em.intensity = 1.3 * fl; P.point(ECL_HALO, 1, em); em.size = 1; em.intensity = 1; }
    em.at(s.x, gy + 0.1, s.z);
    P.ring(CORONA_MOTE, 10 * dt, em, (R + u) * 0.5, 0, 0, 0, (R - u) * 0.5);
    P.disc(UMBRA_WISP, 1.2 * u * dt, em, u * 0.8);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function totality(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 1.5), z);
  P.point(DIAMOND, 1, em);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [1.2, 0.95, 0.5]; sh.p2 = 0.3; sh.p3 = 0.04; sh.spawn = sys.time; sh.life = 0.45; sh.commit();
}
const FL_HALO: [number, number, number] = [1.0, 0.7, 0.25];
function eclipseFlare(sys: VfxSystem, p: number[]): void {
  const n = Math.min(12, Math.floor(p.length / 6)), now = sys.time;
  for (let i = 0; i < n; i++) {
    const o = i * 6, ax = p[o], ay = p[o + 1], az = p[o + 2], bx = p[o + 3], by = p[o + 4], bz = p[o + 5];
    const r = sys.ribbons.alloc(2, 'add');
    if (r.slot >= 0) {
      r.play(now, 0.25, 0.02, 0.18);
      r.tex = RibbonTex.Plain; r.halo = FL_HALO; r.core = WHITE_GOLD; r.coreWidth = 0.35; r.width = 0.06; r.taper0 = 0.5; r.taper1 = 1;
      r.setPoint(0, ax, ay, az); r.setPoint(1, bx, by, bz); r.n = 2; r.commit(); r.pool.autoFree(r);
    }
    em.reset(); em.at(bx, by, bz); sys.particles.point(FLARE_HIT, 1, em);
  }
}

export function registerFusionsA2(sys: VfxSystem): void {
  sys.register('artificialSun', () => new ArtificialSunVisual());
  sys.register('sunPlanet', () => new SunPlanetVisual());
  sys.register('sunCorona', () => new SunCoronaVisual());
  sys.on('chain', 'solarRay', (s, ev) => { if (ev.t === 'chain') solarRay(s, ev.points); });
  sys.on('burst', 'solarFlare', (s, ev) => { if (ev.t === 'burst') solarFlare(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.register('eventHorizon', () => new EventHorizonVisual());
  sys.on('burst', 'horizonErase', (s, ev) => { if (ev.t === 'burst') horizonErase(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'hawkingRadiation', (s, ev) => { if (ev.t === 'burst') hawking(s, ev.x, ev.z, ev.radius); });
  sys.register('venomHurricane', () => new VenomHurricaneVisual());
  sys.register('venomArm', () => new VenomArmVisual());
  sys.on('burst', 'hurricaneDisperse', (s, ev) => { if (ev.t === 'burst') disperse(s, ev.x, ev.z, ev.radius); });
  sys.register('eclipse', () => new EclipseVisual());
  sys.on('burst', 'eclipseTotality', (s, ev) => { if (ev.t === 'burst') totality(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.on('chain', 'eclipseFlare', (s, ev) => { if (ev.t === 'chain') eclipseFlare(s, ev.points); });
}

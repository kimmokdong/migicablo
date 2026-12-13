// 지옥불 hellfire (fireball evolution, CASTING MODEL v2 M2). The orb is the `fireball` entity (tier 1 → the heavy orb in
// fireball.ts); `hellfireImpact` / `hellfireErupt` / `hellfireCombust` use the fireball explosion (heavy for the first two).
// This file: `hellfirePit` = BURNING GROUND (x,z, radius 3–3.5, life 3–3.5 s, power env 0.2/0.5, data[0] = 1 on the step
// it erupts) and the Lv2 `hellfireTrail` path bursts.
// Pit layers (up to three alive at once → restrained): GROUND charred scorch with glowing embers (alpha) + molten cracks
// (additive, hellfire ramp) + dim glow + a fire ring that runs around the rim so the edge reads as "do not stand here" ·
// PARTICLES low licking flames spread over the disc (alpha-blended, mostly below knee height), rising embers, thin smoke ·
// SCREEN heat shimmer · LIGHT one dim flickering light. Eruption flag → a short flare (the burst itself is the explosion).
import { place, strands, polar } from '../core/sculpt';
import type { MeshFx } from '../core/meshfx';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01 } from './common';

const LICK: PSpec = {
  blend: 'alpha', life: [0.35, 0.65], size: [0.45, 0.85], sizeEnd: 0.25, speed: [0.3, 0.9], gravity: -2.2, drag: 1.5,
  sprite: SPRG.flame, orient: Orient.Upright, rot: [-0.25, 0.25], ramp: RAMP.hellfire, ramp0: [0.62, 0.78], ramp1: 0.3, rampTex: 0.85,
  intensity: [1.3, 1.7], alpha: [0.6, 0.85], additive: 0.25, fadeIn: 0.12, fadeOut: 0.45, priority: 2,
};
const EMBER: PSpec = {
  life: [0.8, 1.5], size: [0.05, 0.1], speed: [0.5, 1.5], gravity: -1.6, drag: 0.8, sprite: SPR.ember, ramp: RAMP.hellfire,
  ramp0: [0.75, 0.9], ramp1: 0.45, intensity: [2, 3.2], turb: 0.4, turbFreq: 1.2, fadeIn: 0.1, fadeOut: 0.5, priority: 3,
};
const SMOKE: PSpec = {
  blend: 'alpha', life: [1.0, 1.6], size: [0.7, 1.1], sizeEnd: 2.4, speed: [0.2, 0.5], gravity: -1.1, drag: 1, sprite: SPRG.smoke, spin: [0.2, 0.5],
  ramp: RAMP.dark, ramp0: 0.2, ramp1: 0.1, rampTex: 0.5, intensity: 1, alpha: [0.1, 0.16], fadeIn: 0.2, fadeOut: 0.5, priority: 3,
};
const FLARE_FLAME: PSpec = { ...LICK, life: [0.4, 0.7], size: [0.9, 1.5], speed: [1.5, 3.5], alpha: [0.75, 0.95], priority: 1 };

// 균열을 따라 번갈아 솟고 안으로 휘는 지옥불.
const CALDERA = strands(13,20,1.65,[2.1,0.15,0.018],[1.24,0.034,0.012],(i,u,w,p)=>{
  const a = i*6.283185/13+0.39*u+0.089*w*(1-u), h = 0.52+0.41*Math.sin(5*i);
  polar(p,a,0.72+0.15*Math.sin(4*u+i)+0.065*w*(1-u),h*u);
});

export class HellfirePitVisual extends EntityVisual {
  private caldera!: MeshFx;
  private scorch!: Decal; private cracks!: Decal; private glow!: Decal; private ring!: Decal; private lamp!: VLight; private heat!: DistortFx;
  private erupted = false;

  protected onInit(s: FxState): void {
    this.endDuration = 0.6; this.erupted = false;
    const R = s.radius, seed = this.rng.next();
    this.caldera = this.threadMesh(CALDERA, 2);
    const sc = this.scorch = this.decal(DecalType.Scorch); sc.x = s.x; sc.z = s.z; sc.size(R * 1.12); sc.rot = this.rng.next() * 6.28;
    sc.color = [0.05, 0.02, 0.012]; sc.color2 = [1.3, 0.16, 0.02]; sc.seed = seed; sc.fadeIn = 0.15;
    const cr = this.cracks = this.decal(DecalType.Cracks); cr.x = s.x; cr.z = s.z; cr.size(R); cr.cell = RAMP.hellfire; cr.color = [0.9, 0.55, 0.4];
    cr.seed = seed + 0.3; cr.fadeIn = 0.25;
    const g = this.glow = this.decal(DecalType.Glow); g.x = s.x; g.z = s.z; g.size(R * 1.3); g.color = [0.35, 0.05, 0.01]; g.fadeIn = 0.2;
    const r = this.ring = this.decal(DecalType.FireRing); r.x = s.x; r.z = s.z; r.size(R * 1.04); r.cell = RAMP.hellfire; r.color = [0.8, 0.5, 0.4];
    r.p2 = 0.11; r.p3 = 1; r.seed = seed + 0.7; r.fadeIn = 0.2;
    // low and short: the ground fire carries the look; enemies standing in the pit keep their facets and colour
    this.lamp = this.light(s.x, s.y + 0.35, s.z, 1, 0.3, 0.06, 3.5, R * 1.4, 0.15, 3, 0.35);
    this.heat = this.haze(s.x, s.y, s.z, R * 1.8, 1.6, 0, 3);
    this.pose(s, 0, 1);
  }
  protected onUpdate(s: FxState, dt: number): void {
    if (!this.erupted && s.dataLen > 0 && s.data[0] > 0.5) { this.erupted = true; this.flare(s); }
    this.pose(s, dt, 1);
  }
  private pose(s: FxState, dt: number, k: number): void {
    const sys = this.sys, R = s.radius, pw = clamp01(s.power) * k;
    const flick = 0.85 + 0.15 * Math.sin(this.age * 11 + s.seed * 7) * Math.sin(this.age * 4.3);
    this.scorch.p0 = 0.6 + 0.4 * pw; this.scorch.alpha = 0.55 * pw; this.scorch.commit();
    this.cracks.p0 = 0.35 + 0.65 * Math.min(1, this.age / 0.4); this.cracks.alpha = (this.erupted ? 0.95 : 0.68) * pw * flick; this.cracks.commit();
    this.glow.alpha = 0.6 * pw * flick; this.glow.commit();
    this.ring.alpha = 0.7 * pw; this.ring.commit();
    place(this.caldera, s.x,this.sys.ground(s.x,s.z)+0.09,s.z,R,R*(this.erupted ? 1.51 : 0.95)*flick,-this.age*0.33,pw*flick);
    this.lamp.intensity = 3.5 * pw * flick;
    this.heat.u.uStrength.value = 0.01 * pw;
    if (dt <= 0 || pw < 0.05) return;
    const P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z), area = R * R;
    em.at(s.x, gy + 0.05, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0; em.intensity = pw;
    P.disc(LICK, 4.5 * area * dt, em, R * 0.95);
    P.disc(EMBER, 1.6 * area * dt, em, R * 0.9);
    P.disc(SMOKE, 0.25 * area * dt, em, R * 0.7);
    em.intensity = 1;
  }
  private flare(s: FxState): void {
    const sys = this.sys, P = sys.particles, em = this.em, gy = sys.ground(s.x, s.z);
    em.at(s.x, gy + 0.1, s.z); em.groundY = gy; em.vx = em.vy = em.vz = 0;
    P.disc(FLARE_FLAME, 26, em, s.radius * 0.9);
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.pose(s, 0, 1 - t); }
}

/** Lv2: a short fire burst under the flying orb (radius 1.6, power 0.5). Light: decals + a few particles. */
const T_FLAME: PSpec = { ...LICK, life: [0.3, 0.55], size: [0.6, 1.0], speed: [1, 2.5], alpha: [0.7, 0.9], priority: 2 };
const T_SPARK: PSpec = {
  life: [0.3, 0.6], size: [0.05, 0.1], speed: [3, 7], gravity: 10, drag: 1.5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.hellfire, ramp0: [0.8, 0.92], ramp1: 0.5, intensity: [3, 4.5], fadeOut: 0.6, ground: true, priority: 2,
};
export class HellfireTrailBurst extends OneShotVisual {
  protected onStart(): void {
    const sys = this.sys, P = sys.particles, em = this.em, R = this.radius, gy = em.groundY;
    this.duration = 0.1;
    const sc = sys.decals.alloc(DecalType.Scorch); sc.x = this.x; sc.z = this.z; sc.size(R * 0.9); sc.rot = this.rng.next() * 6.28;
    sc.color = [0.03, 0.012, 0.008]; sc.color2 = [1.2, 0.15, 0.02]; sc.p0 = 1; sc.seed = this.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.06; sc.life = 2.5; sc.fadeOut = 1.2; sc.commit();
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = this.x; sh.z = this.z; sh.size(R * 1.2); sh.color = [1.4, 0.25, 0.04]; sh.p2 = 0.2; sh.p3 = 0.08; sh.spawn = sys.time; sh.life = 0.3; sh.commit();
    em.at(this.x, gy + 0.15, this.z); em.vx = em.vy = em.vz = 0;
    P.disc(T_FLAME, 9, em, R * 0.6);
    P.sphere(T_SPARK, 12, em, 0.2, 0.6);
    sys.lights.pulse(this.x, gy + 1, this.z, 1, 0.35, 0.08, 18, R * 3, 0.01, 0.05, 0.3, 2);
  }
  protected override onTick(): void { /* fire-and-forget */ }
}

export function registerHellfire(sys: VfxSystem): void {
  sys.register('hellfirePit', () => new HellfirePitVisual());
  sys.register('meteorPit', () => new HellfirePitVisual());   // thermalShock Lv2 burning ground (same look, low light)
  sys.registerOneShot('hellfireTrail', () => new HellfireTrailBurst());
  sys.on('burst', 'hellfireTrail', (s, ev) => {
    const v = s.oneShot<HellfireTrailBurst>('hellfireTrail'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

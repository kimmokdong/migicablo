// 독안개 miasma (casting model v2: sustained × none — a movement trail).
//   'miasmaTrail' (anchor): x,z = player, radius 0.8, life = trail length, data[0] clouds dropped, data[1] progress
//                           to the next drop 0..1. → a subtle marker at the player's feet while the trail is laid.
//   'miasmaCloud' / 'miasmaMini': x,z (drifts with the wind / toward enemies), radius = hit radius, life 2.5–5 s,
//                           power envelope 0.3 s in / 0.6 s out, data[0] Lv5 stack-pulse timer 0→1 (2 s period).
// A trail drops a cloud every 1.2 m, so 20–30 clouds can be alive at once: clouds use NO meshes and no lights — only
// pooled particles and two decals each. Cloud layers: PARTICLES low dark-olive base billows (alpha, ground-softened),
// lighter lime upper puffs (alpha with a little additive), small rising bubbles · GROUND olive stain + a faint lime
// ring at the hit radius (brightens just before a Lv5 pulse). Gas explosions on fire are the env visual's job.
// Trail marker: lime ring at the feet, poison motes circling the ankles, a wisp of mist and bubbles.
// plagueSpores 역병 포자 (spellId): the same clouds, plus drifting SPORE motes (tiny lime glints + dark olive specks that
// float up and wander) so the gas reads as alive. Its 'miasmaMini' clouds are the burst clouds born from a spored
// enemy's death (up to 6): cheaper base billows, denser spores, a slightly brighter rim. Burst event 'sporeBurst': a
// quick small green puff, a pop and a spray of spores thrown outward (no light, no mesh).
import { EntityVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import type { PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import { Emitter } from '../core/particles';
import type { VfxSystem } from '../system';
import { clamp01, smooth } from './common';

const BASE: PSpec = {
  blend: 'alpha', life: [1.6, 2.4], size: [1.3, 2.0], sizeEnd: [1.25, 1.6], speed: [0.05, 0.2], drag: 0.8, gravity: -0.04,
  sprite: SPRG.smoke, spin: [0.1, 0.35], ramp: RAMP.poison, ramp0: [0.52, 0.58], ramp1: 0.42, rampTex: 0.55, intensity: 1,
  alpha: [0.3, 0.42], turb: 0.15, turbFreq: 0.35, fadeIn: 0.25, fadeOut: 0.55, ground: true, priority: 1,
};
const TOP: PSpec = {
  blend: 'alpha', life: [1.4, 2.0], size: [0.9, 1.5], sizeEnd: [1.3, 1.7], speed: [0.1, 0.3], drag: 0.8, gravity: -0.12,
  sprite: SPRG.smoke, spin: [0.15, 0.4], ramp: RAMP.poison, ramp0: [0.66, 0.74], ramp1: 0.55, rampTex: 0.5, intensity: 1,
  alpha: [0.16, 0.24], additive: 0.3, turb: 0.2, turbFreq: 0.4, fadeIn: 0.3, fadeOut: 0.5, ground: true, priority: 2,
};
const BUBBLE: PSpec = {
  life: [0.7, 1.2], size: [0.07, 0.15], speed: [0.2, 0.5], gravity: -0.6, drag: 0.5, sprite: SPR.bubble,
  ramp: RAMP.poison, ramp0: 0.88, ramp1: 0.72, intensity: [1.0, 1.5], turb: 0.12, fadeIn: 0.15, fadeOut: 0.6, priority: 3,
};
const SPORE: PSpec = {          // drifting spore glints (additive) — small, wandering, slowly rising
  life: [1.4, 2.2], size: [0.07, 0.12], speed: [0.1, 0.35], gravity: -0.18, drag: 0.7, sprite: SPR.dust_mote,
  ramp: RAMP.poison, ramp0: [0.86, 0.94], ramp1: 0.72, intensity: [1.3, 1.9], turb: 0.45, turbFreq: 0.6, fadeIn: 0.25, fadeOut: 0.5, priority: 2,
};
const SPORE_DARK: PSpec = {     // dark olive spore specks (alpha) — read on bright ground
  blend: 'alpha', life: [1.4, 2.2], size: [0.06, 0.1], speed: [0.1, 0.3], gravity: -0.12, drag: 0.7, sprite: SPR.circle_solid,
  ramp: RAMP.poison, ramp0: 0.3, ramp1: 0.22, intensity: 1, alpha: [0.6, 0.8], turb: 0.45, turbFreq: 0.6, fadeIn: 0.25, fadeOut: 0.5, priority: 3,
};
const SPORE_FLING: PSpec = { ...SPORE, life: [0.7, 1.1], size: [0.08, 0.13], speed: [2.5, 5], drag: 3, gravity: 0.6, intensity: [1.8, 2.4], priority: 1 };
const SPORE_FLING_DARK: PSpec = { ...SPORE_DARK, life: [0.7, 1.1], speed: [2.5, 5], drag: 3, gravity: 0.6, priority: 2 };
const POP_PUFF: PSpec = {
  blend: 'alpha', life: [0.45, 0.7], size: [0.7, 1.0], sizeEnd: 2.0, speed: [1.2, 2.6], drag: 3, sprite: SPRG.smoke, spin: [0.5, 1.4],
  ramp: RAMP.poison, ramp0: [0.6, 0.68], ramp1: 0.5, rampTex: 0.5, intensity: 1, alpha: [0.3, 0.42], additive: 0.25, fadeIn: 0.04, fadeOut: 0.5, priority: 1,
};
const POP_FLASH: PSpec = { life: [0.12, 0.16], size: [1.3, 1.6], sizeEnd: 1.4, sprite: SPR.glow_soft, ramp: RAMP.poison, ramp0: 0.82, ramp1: 0.7, intensity: [0.8, 1.0], fadeIn: 0.02, priority: 1 };
const FEET_MOTE: PSpec = {
  life: [0.6, 0.9], size: [0.1, 0.16], sprite: SPRG.poison, spin: [1, 3], ramp: RAMP.poison, ramp0: 0.78, ramp1: 0.6,
  intensity: [1.1, 1.5], fadeIn: 0.2, fadeOut: 0.6, priority: 2,
};
const FEET_MIST: PSpec = {
  blend: 'alpha', life: [0.6, 0.9], size: [0.6, 0.9], sizeEnd: 1.6, speed: [0.1, 0.3], sprite: SPRG.smoke, spin: [0.2, 0.6],
  ramp: RAMP.poison, ramp0: 0.55, ramp1: 0.4, rampTex: 0.5, intensity: 1, alpha: [0.12, 0.2], additive: 0.3, fadeIn: 0.2, fadeOut: 0.5, ground: true, priority: 3,
};

export class MiasmaCloudVisual extends EntityVisual {
  private stain!: Decal; private ring!: Decal;
  private fade = 1; private spore = false; private burst = false;
  protected onInit(s: FxState): void {
    this.endDuration = 0.8; this.fade = 1;
    this.spore = s.spellId === 'plagueSpores'; this.burst = this.spore && s.kind === 'miasmaMini';
    this.stain = this.decal(DecalType.Shadow); this.stain.color = [0.03, 0.05, 0.0]; this.stain.fadeIn = 0.3;
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.05; this.ring.color = [0.3, 0.55, 0.06]; this.ring.fadeIn = 0.3;
    // the cloud puffs out at once (then the per-second emission keeps it billowing)
    const P = this.sys.particles, em = this.em, gy = this.sys.ground(s.x, s.z), R = s.radius;
    em.groundY = gy; em.at(s.x, gy + 0.6, s.z);
    P.disc(BASE, (2 + R * 1.6) * (this.burst ? 0.7 : 1), em, R * 0.6);
    em.y = gy + 1.0; P.disc(TOP, 1 + R * 0.8, em, R * 0.5);
    if (this.spore) { em.y = gy + 0.5; P.disc(SPORE, this.burst ? 8 : 4, em, R * 0.7); }
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = s.radius, gy = sys.ground(s.x, s.z);
    const pw = clamp01(s.power) * this.fade;
    const pulse = s.dataLen > 0 && s.data[0] > 0 ? smooth(0.8, 1, s.data[0]) : 0;
    const st = this.stain, rg = this.ring;
    st.x = rg.x = s.x; st.z = rg.z = s.z;
    st.size(R * 1.05); st.alpha = 0.22 * pw; st.commit();
    rg.size(R); rg.alpha = (0.06 + (this.burst ? 0.1 : 0) + 0.35 * pulse) * pw; rg.commit();
    if (dt <= 0 || pw < 0.1 || this.ending) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = s.vx; em.vy = 0; em.vz = s.vz;
    em.at(s.x, gy + 0.6, s.z);
    const bk = this.burst ? 0.65 : 1;                         // burst clouds: up to 6 alive, keep them cheap
    P.disc(BASE, (1.6 + R * 1.4) * dt * bk, em, R * 0.72);
    em.y = gy + 1.0;
    P.disc(TOP, (0.8 + R * 0.9) * dt * bk, em, R * 0.6);
    em.y = gy + 0.2;
    P.disc(BUBBLE, (1.5 + R) * dt * bk, em, R * 0.7);
    if (this.spore) {
      const k = (this.burst ? 1.5 : 1) * R * dt;
      em.y = gy + 0.35; P.disc(SPORE, 3.2 * k, em, R * 0.8);
      em.y = gy + 0.3; P.disc(SPORE_DARK, 2.4 * k, em, R * 0.75);
    }
    em.vx = em.vz = 0;
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

export class MiasmaTrailVisual extends EntityVisual {
  private ring!: Decal; private fade = 1; private spore = false;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.spore = s.spellId === 'plagueSpores';
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.12; this.ring.color = [0.35, 0.7, 0.08]; this.ring.fadeIn = 0.2;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, gy = sys.ground(s.x, s.z), pw = clamp01(s.power) * this.fade;
    const prog = s.dataLen > 1 ? s.data[1] : 0;
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(s.radius * (0.95 + 0.1 * prog)); r.alpha = (0.35 + 0.25 * prog) * pw; r.commit();
    if (dt <= 0 || pw < 0.1 || this.ending) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.at(s.x, gy + 0.15, s.z);
    P.orbit(FEET_MOTE, 10 * dt * pw, em, s.radius * 0.7, s.radius * 0.95, [2.5, 3.5], [-0.1, 0.1], [0.2, 0.5], 0, 0.3);
    P.disc(FEET_MIST, 3 * dt * pw, em, s.radius * 0.6);
    P.disc(BUBBLE, 3 * dt * pw, em, s.radius * 0.6);
    if (this.spore) { em.y = gy + 0.4; P.disc(SPORE, 4 * dt * pw, em, s.radius * 0.8); }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}

const bem = new Emitter();
/** 'sporeBurst': a spored enemy's death pops into a new cloud — quick small puff, a pop and spores thrown outward. */
function sporeBurst(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const P = sys.particles, gy = sys.ground(x, z);
  bem.reset(); bem.groundY = gy; bem.at(x, Math.max(y, gy + 0.5), z);
  P.point(POP_FLASH, 1, bem);
  P.sphere(POP_PUFF, 4 + r, bem, 0.3, 0.3);
  P.sphere(SPORE_FLING, 10 + 3 * r, bem, 0.25, 0.45);
  P.sphere(SPORE_FLING_DARK, 6 + 2 * r, bem, 0.25, 0.4);
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r * 0.85); sh.color = [0.32, 0.55, 0.06]; sh.p2 = 0.15; sh.p3 = 0.06; sh.spawn = sys.time; sh.life = 0.3; sh.commit();
}

export function registerMiasma(sys: VfxSystem): void {
  sys.on('burst', 'sporeBurst', (s, ev) => { if (ev.t === 'burst') sporeBurst(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.register('miasmaCloud', () => new MiasmaCloudVisual());
  sys.register('miasmaMini', () => new MiasmaCloudVisual());
  sys.register('miasmaTrail', () => new MiasmaTrailVisual());
}

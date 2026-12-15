// 빙하 창 glacierLances (frostLances evolution, CASTING MODEL v2 M2). Lances (`frostLance`, thicker) and statue shards
// (`iceShard`, small mode) use FrostLanceVisual (frostLances.ts). This file:
// `glacierStatue` — x,z follow the frozen enemy, y = ground, radius = enemy radius + 0.3, data[0] = generation (0 lance,
// 1 shard). An ice shell around the enemy so it is obvious which enemies are primed to shatter: MESH faceted shell
// (low-poly sphere; alpha pale-blue ice with crack lines, slightly translucent) + additive fresnel rim · GROUND frost
// creep + a thin pale ring · PARTICLES slow cold mist at the base, rare glints. Removed on the step it shatters (the
// burst draws the break), so the end phase is a 0.12 s fade.
// Burst `glacierShatter` — x,y = statue chest, z, radius = shard range: flash, ice chunks flung outward, snow, mist puff,
// frost patch, pale shock ring, light pulse, small shake.
import { sculpt } from '../core/sculpt';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import type { PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VfxSystem } from '../system';
import { easeOut } from './common';

const SHELL: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.4, rampHi: 0.78, rampGain: 1.3, intensity: 1.15, dark: 0.6, alpha: 0.62,
  noiseA: [2, 2, 0, 0.05], chanA: 'cracks', noiseB: [2, 1, 0, 0], chanB: 'worley', mix: 0.3, distort: 0.1,
  erode: [-0.3, 0.1, 0.01, 0], fresnel: [1.6, 0.5, 0, 0.45], side: 'front',
};
const RIM: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.68, rampHi: 0.9, rampGain: 2, intensity: 0.9,
  noiseA: [3, 3, 0, -0.3], chanA: 'cracks', mix: 0, erode: [0.0, 0.3, 0.01, 0], fresnel: [2.4, 0.6, 0, 0.92], side: 'front',
};
const MIST: PSpec = {
  blend: 'alpha', life: [0.9, 1.5], size: [0.5, 0.8], sizeEnd: 1.4, speed: [0.1, 0.35], drag: 1.5, gravity: 0.15, sprite: SPRG.smoke, spin: [0.1, 0.4],
  ramp: RAMP.ice, ramp0: 0.62, ramp1: 0.5, rampTex: 0.4, intensity: 0.9, alpha: [0.1, 0.18], fadeIn: 0.3, fadeOut: 0.4, priority: 3,
};
const GLINT: PSpec = { life: [0.25, 0.4], size: [0.22, 0.34], sizeEnd: 0.1, sprite: SPR.star_4pt, spin: [0.5, 1.5], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2.4], fadeIn: 0.3, priority: 3 };

export class GlacierStatueVisual extends EntityVisual {
  private shell!: MeshFx; private rim!: MeshFx; private frost!: Decal; private ring!: Decal;
  private gen = 0;
  protected onInit(s: FxState): void {
    this.endDuration = 0.12;
    this.gen = s.dataLen > 0 ? s.data[0] : 0;
    const geo = sculpt(this.sys.engine.q.combatDetail ? Geo.sphere(9, 6) : Geo.sphere(15, 10), 'frost');
    this.shell = this.mesh(geo, SHELL, 'alpha'); this.shell.seed = this.rng.next() * 9;
    this.rim = this.mesh(geo, RIM, 'add', 2); this.rim.seed = this.shell.seed;
    const r0 = this.rng.next() * 6.28;
    this.shell.mesh.rotation.set(0.15, r0, 0.1); this.rim.mesh.rotation.copy(this.shell.mesh.rotation);
    const f = this.frost = this.decal(DecalType.Frost); f.rot = r0; f.color = [0.22, 0.38, 0.6]; f.color2 = [0.12, 0.3, 0.7]; f.seed = this.rng.next(); f.alpha = 0.8;
    const g = this.ring = this.decal(DecalType.GlowRing); g.color = [0.16, 0.36, 0.6]; g.p2 = 0.08;
    this.pose(s, 0, 1);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt, 1); }
  private pose(s: FxState, dt: number, k: number): void {
    const sys = this.sys, r = s.radius, gy = sys.ground(s.x, s.z);
    const grow = easeOut(this.age / 0.18), sc = r * (0.6 + 0.4 * grow) * (k < 1 ? 1 + 0.25 * (1 - k) : 1);
    const a = k * (this.gen > 0 ? 0.8 : 1);
    this.shell.mesh.position.set(s.x, gy + r * 0.85, s.z); this.shell.mesh.scale.set(sc * 1.02, sc * 1.25, sc * 1.02);
    this.rim.mesh.position.copy(this.shell.mesh.position); this.rim.mesh.scale.set(sc * 1.05, sc * 1.28, sc * 1.05);
    this.shell.alpha = (sys.engine.q.combatDetail ? 0.52 : 0.74) * a; this.rim.alpha = a * (0.85 + 0.15 * Math.sin(this.age * 3 + s.seed * 5));
    const f = this.frost; f.x = s.x; f.z = s.z; f.size(r * 1.7); f.p0 = Math.min(1, 0.3 + this.age * 2.5); f.alpha = 0.8 * a; f.commit();
    const g = this.ring; g.x = s.x; g.z = s.z; g.size(r * 1.25); g.alpha = 0.7 * a; g.commit();
    if (dt <= 0 || k < 1) return;
    const P = sys.particles, em = this.em;
    em.groundY = gy; em.vx = em.vy = em.vz = 0;
    em.at(s.x, gy + 0.15, s.z); P.disc(MIST, 1.6 * dt, em, r);
    em.at(s.x, gy + r * 0.9, s.z); P.sphere(GLINT, 1.2 * dt, em, r * 1.1);
  }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.pose(s, 0, 1 - t); }
}

const CHUNK: PSpec = {
  life: [0.5, 0.9], size: [0.25, 0.5], sizeEnd: 0.6, speed: [5, 11], gravity: 13, drag: 0.7, sprite: SPRG.ice, spin: [5, 12],
  ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.75, rampTex: 0.5, intensity: [2, 3], fadeOut: 0.65, ground: true, priority: 1,
};
const FLAKE: PSpec = { life: [0.6, 1.1], size: [0.16, 0.28], speed: [1.5, 4.5], gravity: 2, drag: 1.6, sprite: SPRG.snow, spin: [1, 3], ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.7, intensity: [1.5, 2.2], fadeOut: 0.5, ground: true, priority: 2 };
const FLASH: PSpec = { life: [0.1, 0.14], size: [2.0, 2.4], sizeEnd: 1.6, sprite: SPR.star_6pt, ramp: RAMP.ice, ramp0: 0.88, ramp1: 0.7, intensity: [1.8, 2.2], fadeIn: 0.01, priority: 0 };
const PUFF: PSpec = { ...MIST, life: [0.6, 1.0], size: [0.9, 1.4], sizeEnd: 2.2, speed: [1.2, 2.8], alpha: [0.22, 0.32], priority: 2 };

export class GlacierShatter extends OneShotVisual {
  protected onStart(): void {
    const sys = this.sys, P = sys.particles, em = this.em, gy = em.groundY, y = Math.max(this.y, gy + 0.6);
    this.duration = 0.1;
    em.at(this.x, y, this.z); em.vx = em.vy = em.vz = 0;
    P.point(FLASH, 1, em);
    P.sphere(CHUNK, 22, em, 0.4, 0.35);
    P.sphere(FLAKE, 14, em, 0.5, 0.3);
    P.sphere(PUFF, 5, em, 0.5, 0.2);
    const fr = sys.decals.alloc(DecalType.Frost); fr.x = this.x; fr.z = this.z; fr.size(2.2); fr.rot = this.rng.next() * 6.28;
    fr.color = [0.22, 0.38, 0.6]; fr.color2 = [0.2, 0.5, 1.1]; fr.p0 = 0.95; fr.seed = this.rng.next(); fr.spawn = sys.time; fr.fadeIn = 0.1;
    fr.life = sys.engine.q.combatDetail ? 1.2 : 3; fr.fadeOut = sys.engine.q.combatDetail ? 0.7 : 1.4; fr.commit();
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = this.x; sh.z = this.z; sh.size(Math.min(3.5, this.radius * 0.55)); sh.color = [0.45, 0.75, 1.3]; sh.p2 = 0.2; sh.p3 = 0.07; sh.spawn = sys.time; sh.life = 0.35; sh.commit();
    sys.lights.pulse(this.x, y + 0.5, this.z, 0.4, 0.7, 1, 24, 6, 0.01, 0.04, 0.3, 1);
    sys.feedback.shake(0.06);
  }
  protected override onTick(): void { /* fire-and-forget */ }
}

export function registerGlacier(sys: VfxSystem): void {
  sys.register('glacierStatue', () => new GlacierStatueVisual());
  sys.registerOneShot('glacierShatter', () => new GlacierShatter());
  let lastTime = -1, bursts = 0;
  sys.on('burst', 'glacierShatter', (s, ev) => {
    // 얼음 조각 투사체와 각 석상의 파괴는 그대로 두고 동시 폭발 장식만 제한한다.
    const detail = s.engine.q.combatDetail;
    if (detail) {
      if (lastTime !== s.time) { lastTime = s.time; bursts = 0; }
      if (bursts++ >= (detail === 'very-low' ? 3 : 6)) return;
    }
    const v = s.oneShot<GlacierShatter>('glacierShatter'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

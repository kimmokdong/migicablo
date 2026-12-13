// 전격 폭우 stormDeluge (fusion water + lightning, CASTING MODEL v2 M2, sustained × none). FxEntity 'stormDeluge':
// x,z = centre (follows the player with a short lag), y = ground, radius = rain radius 9–10 (+2 in rain), life 6–7 s;
// data[0] = bolt flash 1 → 0, data[1] = 1 once the Lv3 Torrent fired. Bolts are `chain` 'stormBolt' (sky → target) and
// 'stormArc' (wet neighbours) — drawn by chainLightning.ts (Sky / Arc styles); puddles use the shared `puddle` visual.
// The disc is LARGE and on screen for seconds, so everything here is restrained and the player / enemies stay readable:
// PARTICLES thin falling rain streaks filling the disc (alpha-blended mid cyan-blue so they read on bright and dark stone, ~2.6 drops/m²/s inside and a ~3× denser
// curtain along the rim so the edge reads, soft-clipped at the ground),
// small ground splash rings, a ring of dark low cloud puffs around the RIM only (no ceiling over the centre) ·
// GROUND rain-wet darkening with drifting glints (Wet decal) + a faint cold ring at the edge · LIGHT a sky light that
// flickers with each bolt (data[0]). Torrent (Lv3 last second): rain ×3, heavier splashes; burst 'stormTorrent' = a
// flash + splash sheet + shock ring over the disc.
import { place, strands, polar } from '../core/sculpt';
import type { MeshFx } from '../core/meshfx';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { DecalType, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import { clamp01 } from './common';

const RAIN_H = 8, RAIN_V = 24;
const RAIN: PSpec = {   // alpha-blended cool-white streaks: read on bright stone as well as at night
  blend: 'alpha', life: [RAIN_H / RAIN_V * 0.95, RAIN_H / RAIN_V * 1.05], size: [0.46, 0.6], sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.081,
  ramp: RAMP.water, ramp0: [0.55, 0.65], ramp1: 0.65, intensity: [1.03, 1.21], alpha: [0.65, 0.8], additive: 0.3, fadeIn: 0.08, fadeOut: 0.48, ground: true, priority: 1,
};
const SPLASH: PSpec = {
  life: [0.2, 0.3], size: [0.3, 0.4], sizeEnd: 2.2, sprite: SPR.ring, orient: Orient.Ground,
  ramp: RAMP.water, ramp0: 0.85, ramp1: 0.75, intensity: [0.45, 0.65], fadeIn: 0.05, fadeOut: 0.3, priority: 3,
};
const SPLASH_DROP: PSpec = {
  life: [0.2, 0.35], size: [0.03, 0.05], speed: [1, 2.2], gravity: 10, sprite: SPR.water_droplet, orient: Orient.Stretch, stretch: 0.02,
  ramp: RAMP.water, ramp0: 0.88, ramp1: 0.8, intensity: [0.6, 0.9], fadeOut: 0.5, ground: true, priority: 3,
};
const CLOUD: PSpec = {
  blend: 'alpha', life: [2.2, 3.2], size: [2.6, 3.6], sizeEnd: 4.2, speed: [0.1, 0.3], drag: 0.5, sprite: SPRG.smoke, spin: [0.05, 0.2],
  ramp: RAMP.lightning, ramp0: [0.14, 0.2], ramp1: 0.12, rampTex: 0.5, intensity: 1, alpha: [0.22, 0.32], fadeIn: 0.35, fadeOut: 0.4, priority: 2,
};

// 빗줄기의 하단이 옆으로 꺾이면서 수면에서 전기 방전으로 바뀐다.
const DOWNPOUR = strands(27, 15, 1.93, [0.045,0.13,0.28], [0.29,0.84,1.85], (i,u,w,p)=>{
  const a = 2.39996*i, r = Math.sqrt((i+0.5)/27), fork = Math.max(0,u-0.71);
  polar(p,a+0.15*(1-u)+fork*Math.sin(41*u+i)*0.4,r+w*0.011,Math.max(0.01,1-u*1.3));
  p.x += 0.15*(1-u); p.z -= 0.33*fork;
});

export class StormDelugeVisual extends EntityVisual {
  private downpour!: MeshFx;
  private wet!: Decal; private edge!: Decal; private sky!: VLight;
  private torrent = 0;

  protected onInit(s: FxState): void {
    this.endDuration = 0.8; this.torrent = 0;
    const w = this.wet = this.decal(DecalType.Wet); w.seed = this.rng.next() * 10; w.color = [0.02, 0.03, 0.05]; w.color2 = [0.05, 0.08, 0.14]; w.fadeIn = 0.6;
    const e = this.edge = this.decal(DecalType.GlowRing); e.color = [0.16, 0.22, 0.42]; e.p2 = 0.035; e.fadeIn = 0.4;
    this.sky = this.light(s.x, s.y + 9, s.z, 0.55, 0.55, 1, 0, s.radius * 2.2, 0.02, 2);
    this.downpour = this.threadMesh(DOWNPOUR, 1);
    this.pose(s, 0, 1);
  }
  protected onUpdate(s: FxState, dt: number): void {
    if (s.dataLen > 1 && s.data[1] > 0.5) this.torrent = Math.min(1, this.torrent + dt * 4);
    this.pose(s, dt, 1);
  }
  private pose(s: FxState, dt: number, k: number): void {
    const sys = this.sys, R = s.radius, gy = sys.ground(s.x, s.z);
    const pw = clamp01(Math.min(s.power, this.age / 0.5)) * k;
    const flash = s.dataLen > 0 ? clamp01(s.data[0]) : 0;
    const w = this.wet; w.x = s.x; w.z = s.z; w.size(R * 1.12); w.alpha = 0.85 * pw; w.commit();
    const e = this.edge; e.x = s.x; e.z = s.z; e.size(R); e.alpha = (0.55 + 0.35 * flash) * pw; e.commit();
    place(this.downpour, s.x,gy+0.11,s.z,R,5.2+this.torrent,-this.age*0.19,pw*(0.66+flash+0.31*this.torrent));
    this.sky.set(s.x, gy + 9, s.z); this.sky.intensity = 18 * flash * flash * pw;
    if (dt <= 0 || pw < 0.03) return;
    const P = sys.particles, em = this.em, area = Math.PI * R * R, heavy = 1 + 2 * this.torrent;
    // rain: spawned at the top, falling straight down; soft-clipped at the ground
    em.groundY = gy; em.vx = s.vx * 0.3 - 1.6; em.vy = -RAIN_V; em.vz = s.vz * 0.3;
    em.at(s.x, gy + RAIN_H, s.z);
    P.disc(RAIN, 2.6 * area * dt * pw * heavy, em, R * 0.9);
    // a denser curtain along the rim so the storm's extent reads (≈ 3× the inner density in a 1.6 m band)
    P.ring(RAIN, 2.6 * 3 * (2 * Math.PI * R * 1.6) * dt * pw * heavy, em, R * 0.95, 0, 0, 0, 0.8);
    em.vx = em.vy = em.vz = 0;
    em.at(s.x, gy + 0.04, s.z);
    P.disc(SPLASH, 0.45 * area * dt * pw * heavy, em, R * 0.97);
    P.ring(SPLASH, 1.2 * (2 * Math.PI * R) * dt * pw * heavy, em, R * 0.95, 0, 0, 0, 0.7);
    P.disc(SPLASH_DROP, 0.25 * area * dt * pw * heavy, em, R * 0.97);
    // low cloud ring at the rim only (keeps the centre clear)
    em.at(s.x, gy + 4.2, s.z);
    P.ring(CLOUD, (2.2 + 0.5 * R) * dt * pw, em, R * 0.98, 0.05, 0, 0.15, 0.6);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.pose(s, dt, 1 - t); }
}

const T_SPLASH: PSpec = { ...SPLASH, life: [0.3, 0.45], size: [0.25, 0.4], sizeEnd: 1.2, intensity: [0.7, 0.9], priority: 1 };
const T_DROP: PSpec = { ...SPLASH_DROP, life: [0.4, 0.7], size: [0.05, 0.08], speed: [2, 5], priority: 2 };
export class StormTorrent extends OneShotVisual {
  protected onStart(): void {
    const sys = this.sys, P = sys.particles, em = this.em, R = this.radius, gy = em.groundY;
    this.duration = 0.1;
    em.at(this.x, gy + 0.05, this.z); em.vx = em.vy = em.vz = 0;
    P.disc(T_SPLASH, 40 + 2 * R, em, R * 0.95);
    P.disc(T_DROP, 50 + 3 * R, em, R * 0.95);
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = this.x; sh.z = this.z; sh.size(R); sh.color = [0.1, 0.14, 0.45]; sh.p2 = 0.3; sh.p3 = 0.04; sh.spawn = sys.time; sh.life = 0.5; sh.commit();
    sys.lights.pulse(this.x, gy + 9, this.z, 0.55, 0.55, 1, 50, R * 2.4, 0.01, 0.06, 0.4, 1);
    sys.feedback.flash(0.6, 0.65, 1, 0.05);
  }
  protected override onTick(): void { /* fire-and-forget */ }
}

export function registerStormDeluge(sys: VfxSystem): void {
  sys.register('stormDeluge', () => new StormDelugeVisual());
  sys.registerOneShot('stormTorrent', () => new StormTorrent());
  sys.on('burst', 'stormTorrent', (s, ev) => {
    const v = s.oneShot<StormTorrent>('stormTorrent'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power; v.seed = s.rng.next();
    v.start();
  });
}

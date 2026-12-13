// Tier A fusions batch M5b, part 2 (docs/FX_CONTRACT.md §9.2.5): stasisHex 정지의 저주 (ice + dark), auroraVeil 오로라
// 장막 (ice + light), thunderDiscs 뇌풍 원반 (lightning + wind), flashRail 섬광 레일 (lightning + light), thunderRavens
// 뇌조 떼 (lightning + dark), fungalColony 독버섯 군락 (poison + earth), sinkhole 지반 함몰 (earth + gravity).
//
// stasisHex       a still, pale ice dome with a dark violet rim; a clock face on the ground (rune sigil + ring) whose hand
//                 TICKS (steps once a second, no smooth motion); frost cracks spread as damage is stored (age); the dome
//                 shatters into ice + violet shards on release. stasisOpen: an inward ring; stasisRelease: per-enemy
//                 burst scaled by stored damage; stasisNova: an ice-shard ring.
// auroraVeil      three camera-facing curtain ribbons along the arc (r6, ±half angle) — pale blue / mint / gold bands,
//                 additive and low (see-through), slow drifting; auroraShard: a pale glint with a short trail;
//                 auroraReflect: a star flash; auroraRipple: a mint ring.
// thunderDiscs    a spinning wind-white disc with a lightning rim (torus + ring mesh); arcs re-struck between discs of
//                 the same throw (data[0]) within data[1]; discSplit: sparks.
// flashRail       phase 0: a thin ground line along the rail + sparks gathering at the origin (charge tell);
//                 phase 1: an instant bright white-gold rail beam (fades 0.25 s); ionizedLine (F3): a faint crackling
//                 ground line; railFire: muzzle flash + sparks along the line; chain railFork / ionChain: bolts.
// thunderRavens   a small dark raven mesh (body + flapping wings) with a lightning rim and a thin electric trail;
//                 ravenDive: sparks; ravenStorm: a thunderbolt from the sky + chain bolts.
// fungalColony    fungalMushroom: real small mushrooms (stem + cap, 1–3 per entity, a few sizes) that sprout, wobble,
//                 and swell before a puff (data[1]); mycelium threads between nearby mushrooms of one colony (F2);
//                 fungalPuff: a green-violet spore cloud; fungalSprout: dirt + spores; fungalBurst: a big spore blast.
// sinkhole        telegraph: cracks spreading in a ring; open: a dark pit (shadow) with a broken rocky rim (cracks + rim
//                 chunks), dust and pebbles pouring in, a light inward lens; closing: the slam.
import { sculpt, place, strands, polar } from '../core/sculpt';
import { EntityVisual, type FxState } from '../core/visual';
import * as THREE from 'three';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { Facing, RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, type Decal } from '../core/decals';
import type { BoltStyle } from '../core/lightning';
import type { DistortFx } from '../core/screen';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

const em = new Emitter();
function shock(sys: VfxSystem, x: number, z: number, r: number, c: [number, number, number], life = 0.4, w = 0.06): void {
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = c; sh.p2 = 0.12; sh.p3 = w; sh.spawn = sys.time; sh.life = life; sh.commit();
}
const ZAP: Partial<BoltStyle> = { width: 0.06, halo: [0.5, 0.6, 1.8], core: [1.6, 1.7, 2.4], outer: [0.12, 0.15, 0.5], outerWidth: 0.4, roughness: 0.2, forks: 1, forkLen: 0.3, segments: 4, arch: 0.2, rejitter: 0.05 };
const SPARK: PSpec = {
  life: [0.25, 0.45], size: [0.05, 0.1], speed: [4, 9], drag: 2, gravity: 5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04,
  ramp: RAMP.lightning, ramp0: [0.8, 1], ramp1: 0.6, intensity: [2.2, 3], fadeOut: 0.6, ground: true, priority: 2,
};

// =================================================================================================== stasisHex
const DOME: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.45, rampHi: 0.8, rampGain: 1.0, intensity: 0.6, alpha: 0.3, dark: 0.25,
  noiseA: [4, 3, 0, 0], chanA: 'cracks', mix: 0, erode: [0.02, 0.3, 0.02, 0], fresnel: [1.6, 0.6, 0, 0.85], side: 'front',
};
const DOME_RIM: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.6, rampHi: 0.9, rampGain: 1.2, intensity: 1.0, mix: 0, erode: [0.05, 0.4, 0.02, 0], fresnel: [3, 0.5, 0, 1], side: 'front' };
const ST_SHARD: PSpec = {
  life: [0.5, 0.8], size: [0.16, 0.3], speed: [5, 10], gravity: 9, drag: 0.8, sprite: SPRG.ice, spin: [5, 12], ramp: RAMP.ice, ramp0: [0.8, 0.95], ramp1: 0.7,
  intensity: [1.6, 2.2], fadeOut: 0.5, ground: true, priority: 1,
};
const ST_VIOLET: PSpec = { ...ST_SHARD, ramp: RAMP.dark, ramp0: [0.7, 0.9], ramp1: 0.5, priority: 2 };
const ST_MOTE: PSpec = { life: [1.2, 1.6], size: [0.05, 0.08], sprite: SPR.magic_sparkle_1, ramp: RAMP.ice, ramp0: 0.85, ramp1: 0.75, intensity: [1.2, 1.5], fadeIn: 0.3, fadeOut: 0.5, priority: 3 };
const ST_FLASH: PSpec = { life: [0.12, 0.16], size: [1.2, 1.5], sizeEnd: 0.6, sprite: SPR.star_6pt, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.8, intensity: [1.6, 2], fadeIn: 0.01, priority: 1 };

// 열두 개의 시침이 반구를 감싸며 한 박자씩 걸린다.
const CLOCK = strands(12,21,-0.31,[0.52,0.17,1.04],[0.35,1.01,1.83],(i,u,w,p)=>{
  const arc = u*(i%3 ? 0.69 : 1.42);
  polar(p,i*TAU/12+w*0.022*(1+Math.sin(5*arc)),Math.cos(arc),Math.sin(arc));
});

class StasisBubbleVisual extends EntityVisual {
  private clock!: MeshFx;
  private dome!: MeshFx; private rim!: MeshFx; private face!: Decal; private ring!: Decal; private cracks!: Decal; private dim!: Decal; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1;
    this.dome = this.mesh(Geo.dome(32, 12), DOME, 'alpha'); this.rim = this.mesh(Geo.dome(32, 12), DOME_RIM, 'add');
    this.dome.seed = this.rng.next() * 10;
    this.dim = this.decal(DecalType.Shadow); this.dim.color = [0.06, 0.07, 0.1];
    this.face = this.decal(DecalType.Sigil); this.face.cell = 1; this.face.color = [0.55, 0.65, 0.95]; this.face.color2 = [0.1, 0.08, 0.2]; this.face.p0 = 1; this.face.p3 = 0; this.face.seed = this.rng.next();
    this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.025; this.ring.color = [0.6, 0.5, 1.1];
    this.cracks = this.decal(DecalType.Frost); this.cracks.color = [0.3, 0.4, 0.55]; this.cracks.color2 = [0.45, 0.4, 1.0]; this.cracks.seed = this.rng.next();
    this.clock = this.threadMesh(CLOCK, 1);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(1, s.radius), gy = this.sys.ground(s.x, s.z), open = easeOut(this.age / 0.3), pw = this.fade * (s.phase >= 2 ? 0.5 : 1);
    this.dome.mesh.position.set(s.x, gy, s.z); this.dome.mesh.scale.set(R * open, R * 0.7 * open, R * open); this.dome.alpha = pw;
    this.rim.mesh.position.set(s.x, gy, s.z); this.rim.mesh.scale.set(R * 1.01 * open, R * 0.71 * open, R * 1.01 * open); this.rim.alpha = 0.5 * pw;
    const dm = this.dim; dm.x = s.x; dm.z = s.z; dm.size(R); dm.alpha = 0.35 * pw; dm.commit();
    const f = this.face; f.x = s.x; f.z = s.z; f.size(R * 0.95); f.rot = Math.floor(this.age) * (TAU / 12); f.alpha = 0.5 * pw; f.commit();   // ticking hand
    const r = this.ring; r.x = s.x; r.z = s.z; r.size(R); r.alpha = 0.4 * pw; r.commit();
    const charge = clamp01(s.data[0]);
    const c = this.cracks; c.x = s.x; c.z = s.z; c.size(R * 0.9);
    c.p0 = 0.12 + 0.88 * charge; c.alpha = (0.21 + 0.78 * charge) * pw; c.commit();
    place(this.clock, s.x,gy+0.06,s.z,R*open,0.71*R*open,Math.floor(this.age)*TAU/12,pw*(0.64+0.32*charge));
    this.rim.intensity = 0.8 + charge * 2.1;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy; em.at(s.x, gy + R * 0.3, s.z);
    this.sys.particles.sphere(ST_MOTE, 4 * dt, em, R * 0.7, 0);   // motes hang still (no speed)
  }
  protected override onEnd(s: FxState): void {
    const gy = this.sys.ground(s.x, s.z), R = Math.max(1, s.radius);
    em.reset(); em.groundY = gy; em.at(s.x, gy + R * 0.4, s.z);
    this.sys.particles.sphere(ST_SHARD, 22, em, R * 0.7, 0.2); this.sys.particles.sphere(ST_VIOLET, 10, em, R * 0.7, 0.2);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function stasisOpen(sys: VfxSystem, x: number, z: number, r: number): void {
  shock(sys, x, z, r, [0.55, 0.65, 1.2], 0.35, 0.05);
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 1, z); sys.particles.ring(ST_MOTE, 20, em, r * 0.9, -0.3, 0.1, 0, 0.2);
}
function stasisRelease(sys: VfxSystem, x: number, y: number, z: number, power: number): void {
  const gy = sys.ground(x, z), k = 0.6 + 0.8 * clamp01(power);
  em.reset(); em.groundY = gy; em.at(x, Math.max(y, gy + 0.8), z); em.size = k;
  sys.particles.point(ST_FLASH, 1, em); em.size = 1;
  sys.particles.sphere(ST_SHARD, Math.round(8 * k), em, 0.3, 0.3); sys.particles.sphere(ST_VIOLET, Math.round(5 * k), em, 0.3, 0.3);
  shock(sys, x, z, 1 + k, [0.6, 0.55, 1.3], 0.3, 0.05);
}
function stasisNova(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.8, z);
  sys.particles.ring(ST_SHARD, 20, em, 0.4, 1, 0.1, 0.2); shock(sys, x, z, r, [0.5, 0.7, 1.3], 0.35, 0.05);
}

// =================================================================================================== auroraVeil
const AV_GLINT: PSpec = { life: [0.4, 0.7], size: [0.06, 0.1], gravity: -0.3, sprite: SPR.magic_sparkle_1, ramp: RAMP.light, ramp0: [0.75, 0.95], ramp1: 0.6, intensity: [1.3, 1.8], fadeOut: 0.5, priority: 3 };
const AV_STAR: PSpec = { life: [0.14, 0.2], size: [1.2, 1.5], sizeEnd: 0.6, sprite: SPR.star_4pt, rot: [0, 6.28], ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.6, 2], fadeIn: 0.01, priority: 1 };
const AV_TRAIL: PSpec = { life: [0.12, 0.2], size: [0.25, 0.35], sizeEnd: 0.1, sprite: SPR.glow_soft, ramp: RAMP.ice, ramp0: 0.9, ramp1: 0.8, intensity: [1.2, 1.4], fadeOut: 0.6, priority: 2 };

// the veil is a hanging curtain: a cylinder strip over the arc (u = along, v = up), cached per half angle; the bottom
// edge lifts toward the ends so the curtain tapers instead of ending in a hard edge
const CURTAINS = new Map<number, THREE.BufferGeometry>();
function curtainGeo(ha: number): THREE.BufferGeometry {
  const key = Math.round(ha * 50) / 50;
  let g = CURTAINS.get(key);
  if (g) return g;
  const SU = 80, SV = 14, pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= SV; j++) for (let i = 0; i <= SU; i++) {
    const u = i / SU, v = j / SV, a = (u * 2 - 1) * key, end = key > 3.1 ? 0 : Math.pow(Math.abs(u * 2 - 1), 6), b = end * 0.9;
    const fold = Math.sin(a*9.0 + 2.9*v) + 0.36*Math.cos(19*a - 4.2*v);
    const r = 1+(0.037+0.058*v)*fold, h = (b+v*(1-b))*(1+0.19*Math.sin(5*a)+0.12*fold);
    pos.push(Math.sin(a)*r, h, Math.cos(a)*r);
    nor.push(Math.sin(a), 0, Math.cos(a)); uv.push(u*key*2+0.13*fold, v);
  }
  for (let j = 0; j < SV; j++) for (let i = 0; i < SU; i++) {
    const a = j * (SU + 1) + i, b = a + 1, c = a + SU + 1, d = c + 1; idx.push(a, c, b, b, c, d);
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeBoundingSphere();
  CURTAINS.set(key, g);
  return g;
}
// vertical bands (streaks along v), drifting sideways, swaying; alpha so the veil tints what is behind it
const AUR_BLUE: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.3, rampHi: 0.7, rampGain: 1.2, intensity: 1.0, alpha: 0.55, dark: 0.35,
  noiseA: [3, 0.25, 0.25, 0], chanA: 'perlin', noiseB: [6, 0.4, -0.15, 0.1], chanB: 'ridged', mix: 0.5, erode: [0.1, 0.45, 0.03, 0.4],
  maskV: [0.0, 0.12, 0.82, 1.0], side: 'double',
};
const AUR_MINT: SurfacePreset = { ...AUR_BLUE, tint: [0.3, 1.45, 0.65], noiseA: [4, 0.3, -0.35, 0], alpha: 0.55, maskV: [0.0, 0.2, 0.55, 0.85] };
const AUR_GOLD: SurfacePreset = {
  ramp: RAMP.light, rampLo: 0.55, rampHi: 0.9, rampGain: 1.3, intensity: 0.9, noiseA: [5, 0.3, 0.4, 0], chanA: 'perlin', mix: 0, erode: [0.3, 0.4, 0.02, 0.5],
  maskV: [0.5, 0.75, 0.9, 1.0], side: 'double', tint: [1.2, 0.95, 0.5],
};
const AV_H = 3.0;
class AuroraVeilVisual extends EntityVisual {
  private layers: MeshFx[] = []; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.5; this.fade = 1; this.layers.length = 0;
    const g = curtainGeo(Math.min(Math.PI, Math.max(0.2, s.length)));
    this.layers.push(this.mesh(g, AUR_BLUE, 'alpha', 1), this.mesh(g, AUR_MINT, 'alpha', 1), this.mesh(g, AUR_GOLD, 'add', 2));
    for (const m of this.layers) m.seed = this.rng.next() * 10;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = Math.max(2, s.radius), ha = Math.min(Math.PI, Math.max(0.2, s.length)), base = Math.atan2(s.dz, s.dx);
    const pw = this.fade * easeOut(this.age / 0.4), gy = sys.ground(s.x, s.z), ry = Math.PI / 2 - base;
    for (let k = 0; k < 3; k++) {
      const m = this.layers[k], rr = R - 0.3 * k, h = AV_H * (1 - 0.08 * k) * (0.3 + 0.7 * pw) * (1 + 0.16 * Math.sin(s.age * 3.3 + k * 2.09));
      m.mesh.position.set(s.x, gy + 0.05, s.z); m.mesh.rotation.set(0.048 * Math.sin(s.age * 2 + k), ry, 0.054 * Math.cos(s.age * 2.2 + k), 'XYZ'); m.mesh.scale.set(rr, h, rr);
      m.alpha = pw * (k === 2 ? 0.69 : 0.85+0.14*Math.sin(this.age*3.2+k));
    }
    if (dt <= 0 || this.ending) return;
    const a = base + this.rng.range(-ha, ha), x = s.x + Math.cos(a) * R, z = s.z + Math.sin(a) * R;
    em.reset(); em.groundY = gy; em.at(x, gy + this.rng.range(0.5, 2.6), z); sys.particles.point(AV_GLINT, 16 * dt, em);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
class AuroraShardVisual extends EntityVisual {
  protected onInit(): void { this.endDuration = 0.02; }
  protected onUpdate(s: FxState, dt: number): void {
    em.reset(); em.at(s.x, s.y, s.z); this.sys.particles.point(AV_TRAIL, 60 * dt, em);
    em.size = 0.5; this.sys.particles.point(AV_STAR, 10 * dt, em); em.size = 1;
  }
}
function auroraReflect(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 1), z);
  sys.particles.point(AV_STAR, 1, em); sys.particles.sphere(AV_GLINT, 8, em, 0.4, 0.2);
}
function auroraRipple(sys: VfxSystem, x: number, z: number, r: number): void { shock(sys, x, z, r, [0.35, 0.9, 0.75], 0.6, 0.04); }

// =================================================================================================== thunderDiscs
const DISC_RIM: SurfacePreset = { ramp: RAMP.lightning, rampLo: 0.7, rampHi: 0.98, rampGain: 1.4, intensity: 1.3, noiseA: [6, 1, 3, 0], chanA: 'streaks', mix: 0, erode: [-0.3, 0.2, 0.02, 0], side: 'double' };
const DISC_FACE: SurfacePreset = { ramp: RAMP.wind, rampLo: 0.6, rampHi: 0.92, rampGain: 1.2, intensity: 0.9, noiseA: [3, 1, 4, 0], chanA: 'swirl', mix: 0, erode: [0.1, 0.4, 0.02, 0], side: 'double' };
const DISC_ARC: Partial<BoltStyle> = { ...ZAP, width: 0.05, forks: 0, arch: 0.4 };
const DISCS: ThunderDiscVisual[] = [];
const ROTOR = strands(5,16,1.82,[0.26,0.32,2.18],[0.36,1.31,1.26],(i,u,w,p)=>{
  polar(p,i*TAU/5+1.41*u,0.26+1.08*u+w*(0.18-0.14*u),w*0.17+0.28*Math.sin(u*4));
});

class ThunderDiscVisual extends EntityVisual {
  private rotor!: MeshFx;
  private rim!: MeshFx; private face!: MeshFx; private arcT = 0; px = 0; py = 0; pz = 0; group = -1; range = 8;
  protected onInit(s: FxState): void {
    this.endDuration = 0.08; this.arcT = 0;
    this.rim = this.mesh(Geo.torus(0.081, 44, 8), DISC_RIM, 'add'); this.face = this.mesh(Geo.disc(24, 2), DISC_FACE, 'add');
    this.rotor = this.threadMesh(ROTOR, 1);
    if (!DISCS.includes(this)) DISCS.push(this);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const R = Math.max(0.3, s.radius), live = this.ending ? 0 : 1, sys = this.sys;
    this.px = s.x; this.py = s.y; this.pz = s.z; this.group = s.dataLen > 0 ? s.data[0] : -1; this.range = s.dataLen > 1 ? s.data[1] : 8;
    this.rim.mesh.position.set(s.x, s.y, s.z); this.rim.mesh.scale.setScalar(R); this.rim.mesh.rotation.set(0.15, this.age * 18, 0);
    this.face.mesh.position.set(s.x, s.y, s.z); this.face.mesh.scale.set(R * 0.9, 1, R * 0.9); this.face.mesh.rotation.set(0.15, this.age * 22, 0);
    this.rim.alpha = live; this.face.alpha = 0.38 * live;
    place(this.rotor, s.x,s.y,s.z,R,R,this.age*11,live*1.1);
    if (dt <= 0 || !live) return;
    em.reset(); em.groundY = sys.ground(s.x, s.z); em.at(s.x, s.y, s.z);
    sys.particles.ring(SPARK, 20 * dt, em, R, 0.3, 0, s.phase === 1 ? -1.45 : 1.2, 0.05);
    this.arcT -= dt;
    if (this.arcT > 0) return;
    this.arcT = 0.09;
    for (const o of DISCS) {             // arc to every later disc of the same throw within range (each pair once)
      if (o === this || o.group !== this.group || DISCS.indexOf(o) < DISCS.indexOf(this)) continue;
      const d = Math.hypot(o.px - s.x, o.pz - s.z);
      if (d <= this.range) sys.boltFromPool().strike(s.x, s.y, s.z, o.px, o.py, o.pz, sys.time, 0.1, this.rng.next() * 100, DISC_ARC, 2);
    }
  }
  protected override onEnd(): void { const i = DISCS.indexOf(this); if (i >= 0) DISCS.splice(i, 1); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
function discSplit(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.8), z); sys.particles.sphere(SPARK, 16, em, 0.3, 0.2);
}

// =================================================================================================== flashRail
const RAIL_HALO: [number, number, number] = [1.0, 0.85, 0.45], RAIL_CORE: [number, number, number] = [2.2, 2.1, 1.8];
const TELE_HALO: [number, number, number] = [0.5, 0.5, 0.9], TELE_CORE: [number, number, number] = [0.9, 0.9, 1.4];
const ION_HALO: [number, number, number] = [0.25, 0.3, 0.8], ION_CORE: [number, number, number] = [0.6, 0.7, 1.3];
const GATHER: PSpec = { life: [0.2, 0.3], size: [0.05, 0.09], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: RAMP.light, ramp0: [0.85, 1], ramp1: 0.8, intensity: [2, 2.6], fadeIn: 0.3, priority: 2 };
const RAIL_FLASH: PSpec = { life: [0.1, 0.14], size: [2.2, 2.6], sizeEnd: 1, sprite: SPR.flare_cross, ramp: RAMP.light, ramp0: 0.95, ramp1: 0.85, intensity: [1.8, 2.2], fadeIn: 0.01, priority: 0 };
const ION: Partial<BoltStyle> = { ...ZAP, width: 0.035, forks: 0, outer: [0, 0, 0], outerWidth: 0, arch: 0.05, segments: 3 };
const RAIL_FORK: Partial<BoltStyle> = { ...ZAP, halo: [0.9, 0.8, 1.6], core: [2, 2, 2.4] };
class FlashRailVisual extends EntityVisual {
  private tele!: Ribbon; private beam!: Ribbon; private glow!: Ribbon; private fired = -1;
  private rails: Ribbon[] = []; private gates: Ribbon[] = [];
  protected onInit(s: FxState): void {
    this.endDuration = 0.25; this.fired = -1;
    const t = this.tele = this.ribbon(1); t.facing = Facing.Ground; t.tex = RibbonTex.Electric; t.noise = 0.6; t.scroll = 6; t.uvScale = 0.5; t.seed = this.rng.next();
    t.halo = TELE_HALO; t.core = TELE_CORE; t.coreWidth = 0.3;
    const b = this.beam = this.ribbon(0); b.tex = RibbonTex.Prism; b.uvScale = 0.55; b.scroll = 3.6; b.halo = RAIL_HALO; b.core = RAIL_CORE; b.coreWidth = 0.4;
    const g = this.glow = this.ribbon(1); g.facing = Facing.Ground; g.tex = RibbonTex.Plain; g.halo = [0.5, 0.45, 0.3]; g.core = [1.0, 0.95, 0.7]; g.coreWidth = 0.3;
    this.rails.length = this.gates.length = 0;
    for (let i = 0; i < 2; i++) {
      const r = this.ribbon(1);
      r.n = 38; r.tex = RibbonTex.Electric; r.noise = 0.48; r.scroll = 9; r.seed = this.rng.next();
      r.halo = i ? [0.05, 0.6, 1.9] : [0.7, 0.19, 1.65]; r.core = [1.2, 1.75, 2]; r.coreWidth = 0.31;
      this.rails.push(r);
    }
    for (let i = 0; i < 3; i++) {
      const r = this.ribbon(1);
      r.n = 29; r.halo = [0.15, 0.56, 1.5]; r.core = [1.6, 1.65, 2]; r.coreWidth = 0.38;
      this.gates.push(r);
    }
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, L = Math.max(1, s.length), W = Math.max(0.2, s.radius), x1 = s.x + s.dx * L, z1 = s.z + s.dz * L;
    const gy0 = sys.ground(s.x, s.z), gy1 = sys.ground(x1, z1);
    if (s.phase >= 1 && this.fired < 0) this.fired = this.age;
    const charging = this.fired < 0, ch = clamp01(s.power);
    const elapsed = charging ? 0 : this.age - this.fired, k = charging ? 0 : 1 - clamp01(elapsed / 0.46);
    const t = this.tele; t.setPoint(0, s.x, gy0 + 0.05, s.z); t.setPoint(1, x1, gy1 + 0.05, z1); t.n = 2; t.width = 0.045 + 0.105 * ch * ch;
    t.alpha = this.fired < 0 ? 0.25 + 0.5 * ch : 0; t.commit();
    const b = this.beam;
    b.n = 32; b.width = W * (0.18 + 1.36 * k * k); b.alpha = Math.min(1, k * 1.55);
    for (let j = 0; j < b.n; j++) {
      const u = j / (b.n - 1), front = Math.max(0, 1 - Math.abs(u - elapsed * 6) * 6);
      b.setPoint(j, s.x + s.dx * u * L, gy0 + (gy1 - gy0) * u + 1, s.z + s.dz * u * L);
      b.pw[j] = 0.85 + front * front * 0.97;
    }
    b.commit();
    // 앞뒤로 떨리는 두 전극이 조준선으로 좁혀지고 발사 순간 다시 벌어진다.
    for (let i = 0; i < 2; i++) {
      const rail = this.rails[i], side = i === 0 ? -1 : 1;
      for (let j = 0; j < rail.n; j++) {
        const u = j / (rail.n - 1), snap = Math.sin(j * 13.36 + side * 3.2 + Math.floor(this.age * 26) * 2.1);
        const w = W * side * ((charging ? 1.22 - 0.85 * ch : 0.45 + 0.56 * k) + 0.12 * snap + 0.29 * Math.cos(u*22 - this.age*14));
        rail.setPoint(j, s.x + s.dx * L * u + s.dz * w, gy0 + 1 + (gy1 - gy0) * u + 0.12 * snap + side*W*0.47*Math.sin(u*22-this.age*14), s.z + s.dz * L * u - s.dx * w);
      }
      rail.width = charging ? 0.11 + 0.13 * ch : 0.12 + 0.39 * k;
      rail.alpha = charging ? 0.36 + 0.45 * ch : k; rail.commit();
    }
    for (let i = 0; i < this.gates.length; i++) {
      const gate = this.gates[i], pulse = charging ? 0 : clamp01((elapsed - i * 0.035) * 4.6);
      const d = (0.08 + 0.17 * i + pulse * 0.17) * L;
      const rad = W * (charging ? 1.5 - 0.78 * ch : 0.88 + 1.18 * pulse);
      for (let j = 0; j < gate.n; j++) {
        const a = TAU * j / (gate.n - 1), w = Math.cos(a) * rad * (1 + 0.13*Math.cos(6*a));
        gate.setPoint(j, s.x + s.dx * d + s.dz * w, gy0 + 1 + (gy1 - gy0) * d / L + Math.sin(a) * rad, s.z + s.dz * d - s.dx * w);
      }
      gate.width = charging ? 0.08 : 0.22; gate.alpha = charging ? ch * 0.85 : 1 - pulse; gate.commit();
    }
    const g = this.glow; g.setPoint(0, s.x, gy0 + 0.05, s.z); g.setPoint(1, x1, gy1 + 0.05, z1);
    g.n = 2; g.width = W * 2.3; g.alpha = 0.56 * k; g.commit();
    if (dt <= 0 || this.fired >= 0) return;
    em.reset(); em.groundY = gy0;                // sparks gathering in to the muzzle
    for (let i = 0; i < 2; i++) {
      const a = this.rng.next() * TAU, d = 1.2, px = s.x + Math.cos(a) * d, py = gy0 + 1 + this.rng.sym(0.6), pz = s.z + Math.sin(a) * d;
      em.at(px, py, pz); sys.particles.spawn(GATHER, em, px, py, pz, (s.x - px) * 4, (gy0 + 1 - py) * 4, (s.z - pz) * 4);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number): void {
    if (this.fired >= 0) this.pose(s, dt);
  }
}
class IonizedLineVisual extends EntityVisual {
  private line!: Ribbon; private t = 0; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.t = 0; this.fade = 1;
    const l = this.line = this.ribbon(2); l.facing = Facing.Ground; l.tex = RibbonTex.Electric; l.noise = 1; l.scroll = 4; l.uvScale = 0.4; l.seed = this.rng.next();
    l.halo = ION_HALO; l.core = ION_CORE; l.coreWidth = 0.25;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, L = Math.max(1, s.length), x1 = s.x + s.dx * L, z1 = s.z + s.dz * L;
    const l = this.line; l.setPoint(0, s.x, sys.ground(s.x, s.z) + 0.05, s.z); l.setPoint(1, x1, sys.ground(x1, z1) + 0.05, z1); l.n = 2; l.width = Math.max(0.2, s.radius) * 0.6;
    l.alpha = 0.4 * this.fade; l.commit();
    if (dt <= 0 || this.ending) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.rng.range(0.08, 0.18);
    const a = this.rng.next() * 0.8, b = a + this.rng.range(0.08, 0.2);
    const ax = s.x + s.dx * L * a, az = s.z + s.dz * L * a, bx = s.x + s.dx * L * b, bz = s.z + s.dz * L * b;
    sys.boltFromPool().strike(ax, sys.ground(ax, az) + 0.1, az, bx, sys.ground(bx, bz) + 0.1, bz, sys.time, 0.09, this.rng.next() * 100, ION, 3);
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function railFire(sys: VfxSystem, x: number, z: number, dx: number, dz: number, L: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 1, z); P.point(RAIL_FLASH, 1, em);
  const x1 = x + (dx || 0) * L, z1 = z + (dz || 0) * L;
  em.at(x, gy + 1, z); P.line(SPARK, Math.min(40, L * 1.2), em, x1, sys.ground(x1, z1) + 1, z1);
  for (let i = 0; i < 4; i++) {
    const d = L * (0.1 + i * 0.21), px = x + dx * d, pz = z + dz * d;
    const py = sys.ground(px, pz) + 1;
    sys.boltFromPool().strike(px, py, pz, px + dx * L * 0.2, py, pz + dz * L * 0.2, sys.time, 0.29, sys.rng.next() * 100, RAIL_FORK, 1);
    em.at(px, py, pz); em.size = 0.82; P.point(RAIL_FLASH, 1, em);
  }
  sys.lights.pulse(x, gy + 1, z, 1, 0.95, 0.75, 24, 10, 0.01, 0.04, 0.25, 1);
  sys.feedback.shake(0.08);
}
function bolts(sys: VfxSystem, p: number[], style: Partial<BoltStyle>, life: number): void {
  const n = Math.min(10, Math.floor(p.length / 6));
  for (let i = 0; i < n; i++) { const o = i * 6; sys.boltFromPool().strike(p[o], p[o + 1], p[o + 2], p[o + 3], p[o + 4], p[o + 5], sys.time, life, sys.rng.next() * 100, style, 1); }
}

// =================================================================================================== thunderRavens
// 부리 방향은 +Z. 등·가슴과 겹깃의 두께를 가진 공용 형상, 좌우 날개는 어깨를 축으로 회전한다.
const ravenParts: THREE.BufferGeometry[] = [];
function ravenGeo(side: -1 | 0 | 1): THREE.BufferGeometry {
  const idx = side + 1;
  if (ravenParts[idx]) return ravenParts[idx];
  const p: number[] = [], uv: number[] = [];
  type Point = [number, number, number];
  function feather(a: Point, b: Point, half: number, depth: number): void {
    const dx = b[0] - a[0], dz = b[2] - a[2], m = half / Math.hypot(dx, dz);
    const x = a[0] + dx * 0.4, y = a[1] + (b[1] - a[1]) * 0.4, z = a[2] + dz * 0.4;
    const ring: Point[] = [[x + dz*m,y,z - dx*m], [x,y + depth,z], [x - dz*m,y,z + dx*m], [x,y - depth,z]];
    for (let i = 0; i < 4; i++) {
      const u = ring[i], v = ring[(i + 1) % 4];
      p.push(...a,...u,...v,...b,...v,...u);
    }
  }
  if (!side) {
    feather([0,0,-0.55], [0,0.04,0.52], 0.205, 0.22);
    feather([0,0.08,0.18], [0,0.12,0.58], 0.155, 0.16);
    feather([0,0.1,0.45], [0,0.035,0.76], 0.084, 0.078);
    for (let j = -2; j <= 2; j++) feather([0,0,-0.16], [j*0.11,0.06,-0.87 + Math.abs(j)*0.07], 0.095, 0.04);
  } else {
    feather([0,0,0.08], [side*0.84,0.17,0.24], 0.32, 0.12);
    for (let j = 0; j < 11; j++) {
      const t = j / 10;
      feather([side*(0.13 + t*0.46),0.04 + t*0.11,0.19],
        [side*(0.19 + 1.06*t),0.03+0.28*t*t+0.05*Math.sin(t*6),-0.44-0.17*Math.sin(t*3.14)+0.5*t*t], 0.106-0.023*t, 0.044);
      if (j < 8) feather([side*(0.1+t*0.54),0.09,0.23],
        [side*(0.21+t*1.02),0.09+0.18*t,-0.28+0.39*t*t],0.108,0.038);
    }
  }
  for (let i = 0; i < p.length; i += 3) uv.push(p[i] * 0.4 + 0.5, p[i+2] * 0.55 + 0.5);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.computeVertexNormals();
  return ravenParts[idx] = g;
}
const RAVEN_BODY: SurfacePreset = { ramp: RAMP.dark, rampLo: 0.08, rampHi: 0.3, intensity: 0.74, solid: 0.3, dark: 1, alpha: 1, mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'double' };
const RAVEN_WING: SurfacePreset = { ...RAVEN_BODY, ramp: RAMP.lightning, rampLo: 0.06, rampHi: 0.42,
  solid: 0.46, intensity: 0.88, noiseA: [4, 2, 0.2, 0.5], chanA: 'streaks', fresnel: [1.6, 0.5, 0, 0] };
const RV_HALO: [number, number, number] = [0.3, 0.3, 1.0], RV_CORE: [number, number, number] = [0.8, 0.85, 1.6];
const STORM: Partial<BoltStyle> = { width: 0.14, halo: [0.8, 0.7, 2.2], core: [2.4, 2.3, 3], outer: [0.2, 0.15, 0.6], outerWidth: 1, roughness: 0.15, forks: 2, forkLen: 0.3, segments: 5, arch: 0 };
const EUL = new THREE.Euler();
class ThunderRavenVisual extends EntityVisual {
  private body!: MeshFx; private wings: MeshFx[] = []; private edges: Ribbon[] = [];
  private trail!: Ribbon; private flap = 0;
  private tip = new THREE.Vector3();
  protected onInit(s: FxState): void {
    this.endDuration = 0.2; this.flap = this.rng.next() * TAU;
    this.body = this.mesh(ravenGeo(0), RAVEN_BODY, 'alpha');
    this.edges.length = this.wings.length = 0;
    for (const side of [-1, 1] as const) {
      this.wings.push(this.mesh(ravenGeo(side), RAVEN_WING, 'alpha'));
      const r = this.ribbon(2);
      r.halo = [0.035, 0.49, 1.45]; r.core = [0.64, 1.45, 2.05]; r.coreWidth = 0.25;
      r.n = 5; r.noise = 0.52; r.tex = RibbonTex.Electric; r.scroll = 7; r.taper0 = 0.4;
      this.edges.push(r);
    }
    const t = this.trail = this.ribbon(2); t.tex = RibbonTex.Electric; t.noise = 0.8; t.scroll = 6; t.uvScale = 0.8; t.seed = this.rng.next();
    t.halo = RV_HALO; t.core = RV_CORE; t.coreWidth = 0.25; t.taper0 = 1; t.taper1 = 0; t.width = 0.094;
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const dive = s.phase === 1, k = this.ending ? 1 - clamp01(this.endT / 0.2) : 1;
    const sc = (s.data[1] > 0.5 ? 0.96 : 1.36) * k + 0.001;
    this.flap += dt * (dive ? 16 : 10.7 + 1.3*Math.sin(this.age*3+s.seed));
    const fl = dive ? 0.56 : Math.sin(this.flap)*0.59+0.12*Math.sin(this.flap*2+0.8);
    EUL.set(dive ? 0.53 : -0.08, Math.atan2(s.dx, s.dz), dive ? 0 : 0.26, 'YXZ');
    const body = this.body.mesh;
    body.position.set(s.x, s.y, s.z); body.quaternion.setFromEuler(EUL); body.scale.setScalar(sc);
    this.body.alpha = k;
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1, wing = this.wings[i], m = wing.mesh, r = this.edges[i];
      m.position.copy(body.position); m.scale.copy(body.scale); wing.alpha = k;
      m.quaternion.copy(body.quaternion);
      m.rotateZ(fl * side); m.rotateY((dive ? 0.84 : 0.16+0.14*Math.cos(this.flap)) * side);
      for (let j = 0; j < r.n; j++) {
        const u = j / (r.n - 1), v = this.tip;
        v.set(side*(0.08 + u*1.14), 0.05 + 0.26*u, 0.23 + Math.sin(u*Math.PI)*0.14 - u*u*0.23);
        v.multiplyScalar(sc).applyQuaternion(m.quaternion).add(m.position);
        r.setPoint(j, v.x, v.y, v.z);
      }
      r.alpha = k * (dive ? 1 : 0.85); r.width = dive ? 0.18 : 0.105; r.commit();
    }
    if (!this.ending) {
      const t = this.trail;
      t.trailPush(s.x, s.y, s.z, 0.15, dive ? 13 : 8);
      t.alpha = dive ? 1 : 0.53; t.width = dive ? 0.41 : 0.16; t.commit();
    }
  }
  protected override onEnd(): void { this.trail.fadeAway(this.sys.time, 0.2); }
  protected override onEndUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
}
function ravenDive(sys: VfxSystem, x: number, y: number, z: number): void {
  em.reset(); em.groundY = sys.ground(x, z); em.at(x, Math.max(y, em.groundY + 0.6), z); sys.particles.sphere(SPARK, 8, em, 0.2, 0.3);
  sys.boltFromPool().strike(x + sys.rng.sym(0.8), y + 2.8, z + sys.rng.sym(0.8), x, y, z, sys.time, 0.14, sys.rng.next() * 100, RAIL_FORK, 2);
}
function ravenStormBurst(sys: VfxSystem, x: number, y: number, z: number, r: number): void {
  const gy = sys.ground(x, z);
  sys.boltFromPool().strike(x + sys.rng.sym(1), gy + 9, z + sys.rng.sym(1), x, gy + 0.2, z, sys.time, 0.22, sys.rng.next() * 100, STORM, 0);
  em.reset(); em.groundY = gy; em.at(x, gy + 0.5, z); sys.particles.sphere(SPARK, 22, em, 0.3, 0.6);
  em.size = 1.2; sys.particles.point(RAIL_FLASH, 1, em); em.size = 1;
  shock(sys, x, z, r * 1.5, [0.55, 0.6, 1.6], 0.3, 0.06);
  const sc = sys.decals.alloc(DecalType.Scorch); sc.x = x; sc.z = z; sc.size(r); sc.rot = sys.rng.next() * TAU; sc.color = [0.03, 0.02, 0.04]; sc.color2 = [0.5, 0.55, 1.3];
  sc.p0 = 1; sc.seed = sys.rng.next(); sc.spawn = sys.time; sc.fadeIn = 0.03; sc.life = 2; sc.fadeOut = 1; sc.commit();
  sys.lights.pulse(x, gy + 3, z, 0.6, 0.65, 1, 30, 9, 0.01, 0.03, 0.2, 1);
  sys.feedback.shake(0.1);
}

// =================================================================================================== fungalColony
// cap: saturated poison violet, darker toward the rim (negative fresnel boost = shading), green-tinged gills below
const CAP: SurfacePreset = {
  ramp: RAMP.dark, rampLo: 0.28, rampHi: 0.62, rampGain: 1.1, intensity: 1.0, alpha: 1, dark: 1, tint: [1.1, 0.95, 0.85],
  noiseA: [6, 4, 0, 0], chanA: 'worley', noiseB: [2, 2, 0, 0], chanB: 'perlin', mix: 0.4, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.2, -0.5, 0, 0], heatV: [0.5, 1.0], side: 'front',
};
const GILLS: SurfacePreset = {
  ramp: RAMP.poison, rampLo: 0.2, rampHi: 0.45, intensity: 0.9, alpha: 1, dark: 1, noiseA: [14, 1, 0, 0], chanA: 'streaks', mix: 0, erode: [-0.5, 0.1, 0.01, 0], side: 'double',
};
// pale spots (alpha: they must read on bright ground)
const SPOTS: SurfacePreset = { ramp: RAMP.neutral, rampLo: 0.85, rampHi: 0.98, intensity: 1.0, alpha: 0.95, dark: 1, tint: [1.0, 1.0, 0.85], noiseA: [3, 2, 0, 0], chanA: 'worley', mix: 0, erode: [0.66, 0.05, 0.01, 0], side: 'front' };
const MOLD_TINT: [number, number, number] = [0.12, 0.05, 0.14];
const STEM: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.6, rampHi: 0.85, rampGain: 1.0, intensity: 0.95, alpha: 1, dark: 1, tint: [1.0, 1.0, 0.92],
  noiseA: [2, 6, 0, 0], chanA: 'perlin', mix: 0, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, -0.3, 0, 0], side: 'double',
};
const SPORE: PSpec = {
  blend: 'alpha', life: [1.1, 1.7], size: [1.0, 1.5], sizeEnd: 3.2, speed: [1.5, 3], drag: 1.6, gravity: -0.4, sprite: SPRG.smoke, spin: [0.3, 0.8], ramp: RAMP.poison, ramp0: [0.42, 0.58], ramp1: 0.35,
  rampTex: 0.5, intensity: 1, alpha: [0.5, 0.65], fadeIn: 0.1, fadeOut: 0.6, priority: 1,
};
const SPORE_V: PSpec = { ...SPORE, ramp: RAMP.dark, ramp0: [0.4, 0.55], ramp1: 0.3, alpha: [0.4, 0.5], priority: 2 };
const SPORE_HAZE: PSpec = { ...SPORE, life: [1.2, 1.8], size: [0.5, 0.8], sizeEnd: 1.6, speed: [0.2, 0.5], gravity: -0.3, alpha: [0.18, 0.26], priority: 3 };
const SPORE_DOT: PSpec = { life: [1.0, 1.6], size: [0.04, 0.07], speed: [0.2, 0.6], gravity: -0.3, sprite: SPR.dust_mote, ramp: RAMP.poison, ramp0: [0.8, 0.95], ramp1: 0.6, intensity: [1.4, 1.8], turb: 0.5, fadeOut: 0.5, priority: 3 };
const DIRT: PSpec = { blend: 'alpha', life: [0.4, 0.7], size: [0.08, 0.16], speed: [2, 4], gravity: 12, sprite: SPRG.rock, spin: [4, 10], ramp: RAMP.earth, ramp0: 0.3, ramp1: 0.2, rampTex: 0.6, intensity: 0.9, fadeOut: 0.6, ground: true, priority: 2 };
const SHROOMS: FungalMushroomVisual[] = [];
const THREAD_HALO: [number, number, number] = [0.25, 0.3, 0.2], THREAD_CORE: [number, number, number] = [0.55, 0.65, 0.45];
class FungalMushroomVisual extends EntityVisual {
  private caps: MeshFx[] = []; private spots: MeshFx[] = []; private stems: MeshFx[] = []; private gills: MeshFx[] = []; private mold!: Decal; private shape: number[] = []; private thread!: Ribbon;
  private gy = 0; private fade = 1; private nm = 1; cx = 0; cz = 0; colony = -1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.4; this.fade = 1; this.gy = this.sys.ground(s.x, s.z);
    this.caps.length = this.spots.length = this.stems.length = this.gills.length = this.shape.length = 0;
    this.mold = this.decal(DecalType.Shadow); this.mold.color = MOLD_TINT; this.mold.seed = this.rng.next();
    this.nm = 1 + Math.floor(this.rng.next() * 2.99);
    for (let i = 0; i < this.nm; i++) {
      const c = this.mesh(sculpt(Geo.dome(32, 10), 'mushroom'), CAP, 'alpha'), d = this.mesh(sculpt(Geo.dome(32, 10), 'mushroom'), SPOTS, 'alpha', 2), t = this.mesh(sculpt(Geo.beam(16, 8), 'stem'), STEM, 'alpha'), gl = this.mesh(Geo.disc(14, 2), GILLS, 'alpha');
      c.seed = d.seed = this.rng.next() * 10; this.caps.push(c); this.spots.push(d); this.stems.push(t); this.gills.push(gl);
      const big = i === 0, a = this.rng.next() * TAU, off = big ? 0 : 0.35 + this.rng.next() * 0.25;
      this.shape.push(Math.cos(a) * off * 1.3, Math.sin(a) * off * 1.3, big ? 0.8 + this.rng.next() * 0.25 : 0.38 + this.rng.next() * 0.2, this.rng.next() * 0.25, this.rng.range(0, 0.25));
    }
    const th = this.thread = this.ribbon(3); th.facing = Facing.Ground; th.tex = RibbonTex.Plain; th.halo = THREAD_HALO; th.core = THREAD_CORE; th.coreWidth = 0.3; th.width = 0.04;
    if (!SHROOMS.includes(this)) SHROOMS.push(this);
    em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 0.1, s.z); this.sys.particles.sphere(DIRT, 6, em, 0.3, 0.8);
    this.pose(s);
  }
  protected onUpdate(s: FxState, dt: number): void {
    this.pose(s);
    if (dt <= 0) return;
    const cd = s.dataLen > 1 ? clamp01(s.data[1]) : 1, R = Math.max(0.4, s.radius);
    em.reset(); em.groundY = this.gy; em.at(s.x, this.gy + 0.5 * R + 0.3, s.z);           // spore haze, thicker before a puff
    this.sys.particles.disc(SPORE_HAZE, (1.5 + 6 * (1 - cd)) * dt, em, R * 0.8);
  }
  private pose(s: FxState): void {
    this.cx = s.x; this.cz = s.z; this.colony = s.dataLen > 0 ? s.data[0] : -1;
    const grow = easeOut(this.age / 0.5) * this.fade, cd = s.dataLen > 1 ? clamp01(s.data[1]) : 1, swell = 1 + 0.18 * (1 - cd) * (1 - cd), R = Math.max(0.4, s.radius);
    for (let i = 0; i < this.nm; i++) {
      const o = i * 5, x = s.x + this.shape[o] * R * 1.2, z = s.z + this.shape[o + 1] * R * 1.2, h = this.shape[o + 2] * R * 1.6 * grow, cr = (this.shape[o + 2] * 0.9 + 0.12) * R * grow * swell;
      const lean = this.shape[o + 4] * Math.sin(this.age * 1.5 + i), y0 = this.gy - 0.02;
      const st = this.stems[i].mesh; st.position.set(x, y0, z); st.scale.set(cr * 0.28 + 0.001, h + 0.001, cr * 0.28 + 0.001); st.rotation.set(lean * 0.3, i*2.4, -lean * 0.3);
      const cp = this.caps[i].mesh; cp.position.set(x + lean * h * 0.3, y0 + h, z + lean * h * 0.3); cp.scale.set(cr + 0.001, cr * 0.6 + 0.001, cr + 0.001); cp.rotation.set(lean * 0.4, this.shape[o + 3] * 6, 0);
      const sp = this.spots[i].mesh; sp.position.copy(cp.position); sp.scale.set(cr * 1.01 + 0.001, cr * 0.61 + 0.001, cr * 1.01 + 0.001); sp.rotation.copy(cp.rotation);
      const gl = this.gills[i].mesh; gl.position.set(cp.position.x, cp.position.y + 0.01, cp.position.z); gl.scale.set(cr * 0.98 + 0.001, 1, cr * 0.98 + 0.001); gl.rotation.copy(cp.rotation);
      this.caps[i].alpha = this.stems[i].alpha = this.gills[i].alpha = this.fade; this.spots[i].alpha = 0.9 * this.fade;
    }
    const mo = this.mold; mo.x = s.x; mo.z = s.z; mo.size(R * 2.2 * grow + 0.01); mo.alpha = 0.45 * this.fade; mo.commit();
    // mycelium (F2+): a thread to the nearest mushroom of the same colony within 5 m
    const th = this.thread; th.n = 0;
    if (!this.ending) {
      let best: FungalMushroomVisual | null = null, bd = 25;
      for (const m of SHROOMS) { if (m === this || m.colony !== this.colony) continue; const d = (m.cx - s.x) ** 2 + (m.cz - s.z) ** 2; if (d < bd) { bd = d; best = m; } }
      if (best) {
        const sys = this.sys;
        for (let i = 0; i < 5; i++) {
          const t = i / 4, x = s.x + (best.cx - s.x) * t + Math.sin(t * Math.PI) * 0.3 * Math.sin(this.cx * 3), z = s.z + (best.cz - s.z) * t + Math.sin(t * Math.PI) * 0.3 * Math.cos(this.cz * 3);
          th.setPoint(i, x, sys.ground(x, z) + 0.03, z); th.pw[i] = 1;
        }
        th.n = 5; th.alpha = 0.87 * grow;
      }
    }
    th.commit();
  }
  protected override onEnd(): void { const i = SHROOMS.indexOf(this); if (i >= 0) SHROOMS.splice(i, 1); }
  protected override onEndUpdate(s: FxState, _dt: number, t: number): void { this.fade = 1 - t; this.pose(s); }
}
class NoopVisual extends EntityVisual {
  protected onInit(): void { this.endDuration = 0; }
  protected onUpdate(): void { /* logic-only kind */ }
}
function fungalPuff(sys: VfxSystem, x: number, z: number, r: number, big: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.7, z);
  P.sphere(SPORE, Math.round(7 * big), em, 0.3, 0.6); P.sphere(SPORE_V, Math.round(4 * big), em, 0.3, 0.5); P.sphere(SPORE_DOT, Math.round(16 * big), em, r * 0.5, 0.3);
  if (big > 1) shock(sys, x, z, r, [0.45, 0.8, 0.25], 0.45, 0.06);
}
function fungalSprout(sys: VfxSystem, x: number, z: number): void {
  const gy = sys.ground(x, z); em.reset(); em.groundY = gy; em.at(x, gy + 0.1, z);
  sys.particles.sphere(DIRT, 8, em, 0.3, 0.8); sys.particles.sphere(SPORE_DOT, 6, em, 0.3, 0.5);
}

// =================================================================================================== sinkhole
const SK_DUST: PSpec = {
  blend: 'alpha', life: [0.9, 1.4], size: [0.8, 1.3], sizeEnd: 2.4, speed: [1, 3], drag: 1.4, gravity: -0.3, sprite: SPRG.smoke, spin: [0.2, 0.6], ramp: RAMP.earth, ramp0: [0.35, 0.5], ramp1: 0.3,
  rampTex: 0.5, intensity: 0.95, alpha: [0.42, 0.55], fadeIn: 0.1, fadeOut: 0.6, priority: 1,
};
const SK_ROCK: PSpec = { ...DIRT, size: [0.15, 0.32], speed: [3, 7], priority: 1 };
const SK_SLAM: PSpec = { ...SK_DUST, life: [0.7, 1.1], size: [1.2, 1.8], sizeEnd: 3.4, speed: [6, 10], drag: 2.4, alpha: [0.55, 0.7], priority: 1 };
const SK_FALL: PSpec = { ...DIRT, life: [0.5, 0.8], size: [0.08, 0.16], speed: [0, 0], gravity: 3, priority: 2, ground: false };
// the pit: graded dark decals (brown lip -> umber wall -> black throat) plus a strata ring mesh (radial streaks of
// dark earth) so the hole reads as a funnel with depth; broken slabs tilt into it around the rim
const PIT_WALL: SurfacePreset = {
  ramp: RAMP.neutral, tint: [1.08,0.76,0.55], rampLo: 0.17, rampHi: 0.81, solid: 0.17, heatV: [0.24,1.49], rampGain: 1.1, intensity: 1.28, alpha: 1, dark: 1,
  noiseA: [1, 6, 0, 0.15], chanA: 'streaks', noiseB: [10, 2, 0, 0], chanB: 'ridged', mix: 0.5, erode: [-0.3, 0.2, 0.02, 0],
  maskV: [0.0, 0.35, 0.92, 1.0], side: 'double',
};
const SLAB: SurfacePreset = {
  ramp: RAMP.neutral, rampLo: 0.36, rampHi: 0.76, rampGain: 1, intensity: 1.14, solid: 0.1, alpha: 1, dark: 1, tint: [1,0.74,0.6],
  noiseA: [3, 3, 0, 0], chanA: 'cracks', noiseB: [6, 6, 0, 0], chanB: 'worley', mix: 0.5, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, -0.3, 0, 0], side: 'front',
};
let BOX: THREE.BufferGeometry | null = null;
function boxGeo(): THREE.BufferGeometry { if (!BOX) { BOX = new THREE.BoxGeometry(1, 1, 1); BOX.computeBoundingSphere(); } return BOX; }
const NSLAB = 7;
const COLLAPSE = strands(7,27,0.85,[0.58,0.31,0.09],[0.76,0.13,0.45],(i,u,w,p)=>{
  polar(p,2.39996*i+2.5*u,0.84-0.71*u+0.03*w,0.38*(1-u)+0.09*Math.sin(9*u)+0.05*w);
});

class SinkholeVisual extends EntityVisual {
  private collapse!: MeshFx;
  private pit!: Decal; private mid!: Decal; private inner!: Decal; private cracks!: Decal; private rim!: Decal; private wall!: MeshFx; private slabs: MeshFx[] = []; private sl: number[] = [];
  private lensFx!: DistortFx; private fade = 1;
  protected onInit(s: FxState): void {
    this.endDuration = 0.3; this.fade = 1; this.slabs.length = this.sl.length = 0;
    this.cracks = this.decal(DecalType.Cracks); this.cracks.cell = RAMP.earth; this.cracks.color = [0.5, 0.35, 0.22]; this.cracks.seed = this.rng.next();
    this.rim = this.decal(DecalType.Scorch); this.rim.color = [0.12, 0.07, 0.04]; this.rim.color2 = [0.25, 0.15, 0.1]; this.rim.seed = this.rng.next(); this.rim.rot = this.rng.next() * TAU;
    this.pit = this.decal(DecalType.Shadow); this.pit.color = [0.05, 0.03, 0.015];
    this.mid = this.decal(DecalType.Shadow); this.mid.color = [0.015, 0.008, 0.004];
    this.inner = this.decal(DecalType.Shadow); this.inner.color = [0.0, 0.0, 0.0];
    this.wall = this.mesh(sculpt(Geo.ring(0.22, 85, 9), 'chasm'), PIT_WALL, 'alpha', 1); this.wall.seed = this.rng.next() * 10;
    this.collapse = this.threadMesh(COLLAPSE, 2);
    for (let k = 0; k < NSLAB; k++) {
      const m = this.mesh(boxGeo(), SLAB, 'alpha', 1); m.seed = this.rng.next() * 10; this.slabs.push(m);
      // angle, tilt, width, depth, thickness
      this.sl.push((k / NSLAB) * TAU + this.rng.sym(0.4), this.rng.range(0.4, 0.8), this.rng.range(0.8, 1.5), this.rng.range(0.7, 1.2), this.rng.range(0.25, 0.4));
    }
    this.lensFx = this.lens(s.x, s.y, s.z, 1, 0, 0.4, 2);
    this.pose(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void { this.pose(s, dt); }
  private pose(s: FxState, dt: number): void {
    const sys = this.sys, R = Math.max(1, s.radius), gy = sys.ground(s.x, s.z), tel = s.phase === 0 ? clamp01(this.age / 0.6) : 1;
    const open = s.phase >= 1 ? 1 : 0, closing = s.phase >= 2 ? 0.5 : 1, pw = this.fade * closing;
    const c = this.cracks; c.x = s.x; c.z = s.z; c.size(R * 1.3); c.p0 = 0.3 + 0.7 * tel; c.alpha = (0.5 + 0.3 * open) * this.fade; c.commit();
    const r = this.rim; r.x = s.x; r.z = s.z; r.size(R * 1.15); r.p0 = 0.7; r.alpha = 0.8 * open * pw; r.commit();
    const p = this.pit; p.x = s.x; p.z = s.z; p.size(R * (0.3 + 0.75 * open)); p.alpha = (0.35 * tel + 0.6 * open) * pw; p.commit();
    const m = this.mid; m.x = s.x; m.z = s.z; m.size(R * 0.75 * open + 0.01); m.alpha = 0.9 * open * pw; m.commit();
    const q = this.inner; q.x = s.x; q.z = s.z; q.size(R * 0.45 * open + 0.01); q.alpha = open * pw; q.commit();
    const w = this.wall; w.mesh.position.set(s.x, gy + 0.03, s.z); w.mesh.rotation.set(0, this.age * 0.05, 0, 'XYZ'); w.mesh.scale.set(R * 0.92 * open + 0.001, 0.01+open*R*0.42, R * 0.92 * open + 0.001); w.alpha = 0.95 * open * pw;
    place(this.collapse, s.x,gy+0.28,s.z,R,1.27,-this.age*1.86,pw*open*0.79);
    for (let k = 0; k < NSLAB; k++) {
      const o = k * 5, a = this.sl[o], sm = this.slabs[k].mesh, d = R * (0.92 + 0.1 * Math.sin(a * 7)), rise = open * this.fade;
      EUL.set(this.sl[o + 1] * rise, Math.atan2(-Math.cos(a), -Math.sin(a)) + 0.35 * Math.sin(a * 5), 0.25 * Math.sin(a * 3), 'YXZ');
      sm.quaternion.setFromEuler(EUL); sm.position.set(s.x + Math.cos(a) * d, gy + rise * (0.16 + 0.31 * Math.sin(a * 7)), s.z + Math.sin(a) * d);
      sm.scale.set(this.sl[o + 2] * rise + 0.001, this.sl[o + 4] * (1 + 0.68 * rise), this.sl[o + 3] * rise + 0.001); this.slabs[k].alpha = rise;
    }
    this.lensFx.at(s.x, gy + 0.2, s.z); this.lensFx.u.uSize.value.set(R * 1.2, R * 1.2); this.lensFx.u.uStrength.value = 0.018 * open * pw;
    if (dt <= 0 || this.ending) return;
    em.reset(); em.groundY = gy - 3;
    if (open) {
      // pebbles tumbling over the broken rim and dust curling inward
      for (let i = 0; i < 3; i++) {
        const a = this.rng.next() * TAU, x = s.x + Math.cos(a) * R * 0.95, z = s.z + Math.sin(a) * R * 0.95;
        em.at(x, gy + 0.2, z); sys.particles.spawn(SK_FALL, em, x, gy + 0.2, z, -Math.cos(a) * 1.5, -0.5, -Math.sin(a) * 1.5);
      }
      em.groundY = gy; em.at(s.x, gy + 0.3, s.z);
      sys.particles.orbit(SK_DUST, 6 * dt, em, R * 0.8, R * 1.2, [0.3, 0.6], [-1.5, -0.8], [0, 0.3], 0, 0.3);
    } else {
      em.groundY = gy; em.at(s.x, gy + 0.1, s.z); sys.particles.ring(DIRT, 14 * dt, em, R, 0, 1, 0, 0.3);
    }
  }
  protected override onEndUpdate(s: FxState, dt: number, t: number): void { this.fade = 1 - t; this.pose(s, dt); }
}
function sinkholeOpen(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  P.ring(SK_DUST, 14, em, r, 0.5, 0.4, 0, 0.3); P.ring(SK_ROCK, 20, em, r * 0.9, -0.4, 1, 0, 0.3);
  shock(sys, x, z, r * 1.2, [0.55, 0.4, 0.3], 0.4, 0.08);
  sys.feedback.shake(0.18);
}
function sinkholeEject(sys: VfxSystem, x: number, z: number, dx: number, dz: number): void {
  const gy = sys.ground(x, z);
  em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z); em.vx = (dx || 0) * 4; em.vz = (dz || 0) * 4; em.vy = 2;
  sys.particles.sphere(SK_ROCK, 10, em, 0.3, 0.6); sys.particles.sphere(SK_DUST, 3, em, 0.3, 0.3);
}
function sinkholeClose(sys: VfxSystem, x: number, z: number, r: number): void {
  const gy = sys.ground(x, z), P = sys.particles;
  em.reset(); em.groundY = gy; em.at(x, gy + 0.3, z);
  // the slam: the ground snaps shut — a wall of dust thrown out, rocks bursting up, a dark impact print
  P.ring(SK_SLAM, 30, em, r * 0.5, 1, 0.25, 0, 0.3); P.ring(SK_DUST, 18, em, r * 0.9, 0.6, 0.4, 0, 0.3); P.sphere(SK_ROCK, 40, em, r * 0.4, 0.9);
  shock(sys, x, z, r * 1.6, [0.7, 0.5, 0.35], 0.5, 0.12); shock(sys, x, z, r * 1.1, [0.5, 0.3, 0.9], 0.3, 0.06);
  const sh = sys.decals.alloc(DecalType.Shadow); sh.x = x; sh.z = z; sh.size(r * 1.1); sh.color = [0.06, 0.04, 0.02]; sh.spawn = sys.time; sh.fadeIn = 0.02; sh.life = 2.5; sh.fadeOut = 1.5; sh.commit();
  sys.lights.pulse(x, gy + 1, z, 0.9, 0.7, 0.5, 10, r * 3, 0.01, 0.05, 0.3, 1);
  const cr = sys.decals.alloc(DecalType.Cracks); cr.x = x; cr.z = z; cr.size(r * 1.2); cr.cell = RAMP.earth; cr.color = [0.5, 0.35, 0.22]; cr.seed = sys.rng.next(); cr.p0 = 1;
  cr.spawn = sys.time; cr.fadeIn = 0.05; cr.life = 2.5; cr.fadeOut = 1.2; cr.commit();
  sys.screen.shock(x, gy, z, r * 2.2, 0.55, 0.45, 0.25);
  sys.feedback.shake(0.38);
}

export function registerFusionsB2(sys: VfxSystem): void {
  sys.register('stasisBubble', () => new StasisBubbleVisual());
  sys.on('burst', 'stasisOpen', (s, ev) => { if (ev.t === 'burst') stasisOpen(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'stasisRelease', (s, ev) => { if (ev.t === 'burst') stasisRelease(s, ev.x, ev.y, ev.z, ev.power); });
  sys.on('burst', 'stasisNova', (s, ev) => { if (ev.t === 'burst') stasisNova(s, ev.x, ev.z, ev.radius); });
  sys.register('auroraVeil', () => new AuroraVeilVisual());
  sys.register('auroraShard', () => new AuroraShardVisual());
  sys.on('burst', 'auroraReflect', (s, ev) => { if (ev.t === 'burst') auroraReflect(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'auroraRipple', (s, ev) => { if (ev.t === 'burst') auroraRipple(s, ev.x, ev.z, ev.radius); });
  sys.register('thunderDisc', () => new ThunderDiscVisual());
  sys.on('burst', 'discSplit', (s, ev) => { if (ev.t === 'burst') discSplit(s, ev.x, ev.y, ev.z); });
  sys.register('flashRail', () => new FlashRailVisual());
  sys.register('ionizedLine', () => new IonizedLineVisual());
  sys.on('burst', 'railFire', (s, ev) => { if (ev.t === 'burst') railFire(s, ev.x, ev.z, ev.dx ?? 0, ev.dz ?? 0, ev.radius); });
  sys.on('chain', 'railFork', (s, ev) => { if (ev.t === 'chain') bolts(s, ev.points, RAIL_FORK, 0.18); });
  sys.on('chain', 'ionChain', (s, ev) => { if (ev.t === 'chain') bolts(s, ev.points, ZAP, 0.15); });
  sys.register('thunderRaven', () => new ThunderRavenVisual());
  sys.on('burst', 'ravenDive', (s, ev) => { if (ev.t === 'burst') ravenDive(s, ev.x, ev.y, ev.z); });
  sys.on('burst', 'ravenStorm', (s, ev) => { if (ev.t === 'burst') ravenStormBurst(s, ev.x, ev.y, ev.z, ev.radius); });
  sys.on('chain', 'ravenStorm', (s, ev) => { if (ev.t === 'chain') bolts(s, ev.points, ZAP, 0.2); });
  sys.register('fungalColony', () => new NoopVisual());
  sys.register('fungalMushroom', () => new FungalMushroomVisual());
  sys.on('burst', 'fungalPuff', (s, ev) => { if (ev.t === 'burst') fungalPuff(s, ev.x, ev.z, ev.radius, 1); });
  sys.on('burst', 'fungalSprout', (s, ev) => { if (ev.t === 'burst') fungalSprout(s, ev.x, ev.z); });
  sys.on('burst', 'fungalBurst', (s, ev) => { if (ev.t === 'burst') fungalPuff(s, ev.x, ev.z, ev.radius, 3); });
  sys.register('sinkhole', () => new SinkholeVisual());
  sys.on('burst', 'sinkholeOpen', (s, ev) => { if (ev.t === 'burst') sinkholeOpen(s, ev.x, ev.z, ev.radius); });
  sys.on('burst', 'sinkholeEject', (s, ev) => { if (ev.t === 'burst') sinkholeEject(s, ev.x, ev.z, ev.dx ?? 0, ev.dz ?? 0); });
  sys.on('burst', 'sinkholeClose', (s, ev) => { if (ev.t === 'burst') sinkholeClose(s, ev.x, ev.z, ev.radius); });
}

// Generic, high-frequency visuals: per-element hit flashes (cheap, particles only), per-element kill bursts, XP pickup
// sparkle, hostile telegraphs (circle / line / cone, reserved #ff2a5a) and the player level-up pillar.
import type { ElementId } from '../../data/elements';
import { HitFlag, PickupKind, type SimEvent } from '../../sim/api';
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { Geo } from '../core/geometry';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { RAMP, SPR, SPRG, rampOf } from '../core/textures';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { Emitter, Orient, type PSpec } from '../core/particles';
import { DecalType, HOSTILE, type Decal } from '../core/decals';
import type { VfxSystem } from '../system';
import { clamp01, easeOut, smooth, TAU } from './common';

// 시전의 시작은 지면에, 발사 방향은 공간에 남긴다. 여러 슬롯이 동시에 발동해도 한 겹만 유지한다.
type Hue = [number, number, number];
const CAST_COLOR: Record<ElementId,Hue> = {
  fire: [2.2,0.42,0.045], water: [0.08,1.05,1.64], ice: [0.44,1.31,2.25],
  lightning: [0.72,0.43,2.32], poison: [0.71,1.23,0.056], wind: [0.26,1.34,0.86],
  earth: [1.45,0.68,0.18], light: [2.32,1.5,0.41], dark: [0.79,0.16,1.65], gravity: [1.71,0.38,1.27],
};
const GILT: Hue = [1.66,1.05,0.46];
const MOTES: PSpec = { sprite: SPR.spark_core, ramp: RAMP.light, ramp0: 0.91, ramp1: 0.52, life: [0.31,0.55],
  size: [0.071,0.138], sizeEnd: 0.18, speed: [1.1,3.7], drag: 1.4, gravity: -0.6,
  intensity: [2.3,4], orient: Orient.Stretch, stretch: 0.17, priority: 2 };
function registerCasting(sys: VfxSystem): void {
  let last: Decal | undefined, generation = -1;
  sys.on('cast', '*', (s,ev) => {
    const el = ev.elements[0];
    if (!el) return;
    const reduced = !s.budget.allow(1);
    if (last?.active && last.gen === generation) {
      if (s.time-last.spawn < (reduced ? 0.47 : 0.27)) return;
      last.fadeAway(s.time,0.085);
    }
    const d = s.decals.alloc(DecalType.Cast);
    if (!d.active) return;
    last = d; generation = d.gen;
    const big = ev.tier > 0, size = big ? 2.28 : 1.65 + 0.052*ev.level;
    d.x=ev.x; d.z=ev.z; d.size(size); d.rot=Math.atan2(ev.dz,ev.dx);
    d.spawn=s.time; d.life=big ? 0.75 : 0.58; d.fadeIn=0.046; d.fadeOut=0.26; d.spin=-1.05;
    d.cell=rampOf(el); d.color=CAST_COLOR[el]; d.color2=ev.elements[1] ? CAST_COLOR[ev.elements[1]] : GILT;
    d.yOffset=0.078;
    d.alpha=big ? 0.95 : 0.82; d.commit();
    if (reduced) return;
    em.reset().at(ev.x,s.ground(ev.x,ev.z)+0.14,ev.z);
    em.ramp=d.cell;
    s.particles.ring(MOTES,big ? 16 : 9,em,size*0.72,-0.33,0.95,0.36,0.09);
    if (!s.budget.allow(2)) return;
    const yaw = Math.atan2(ev.dz,ev.dx);
    for (const side of [-1,1]) {
      const arc=s.ribbons.alloc(2);
      if (!arc.active) break;
      arc.n=17; arc.tipSoft=0.23; arc.width=big ? 0.093 : 0.067;
      arc.halo = side<0 ? d.color : d.color2;
      arc.core = d.color; arc.coreWidth=0.24; arc.tex=RibbonTex.Wind;
      arc.noise=0.58; arc.seed=0.17*d.cell; arc.scroll=-2.6; arc.alpha=0.77;
      for (let i=0;i<arc.n;i++) {
        const u=i/(arc.n-1), a=yaw+side*2.62*(1-u), r=size*(0.71-0.23*u);
        arc.setPoint(i, ev.x+r*Math.cos(a), em.y+(ev.y-em.y)*u+0.08*Math.sin(u*Math.PI), ev.z+r*Math.sin(a));
      }
      arc.play(s.time,big ? 0.39 : 0.29,0.036,0.23);
      arc.commit(); arc.pool.autoFree(arc);
    }
  });
}

// ---- hits: 1 flash sprite + a few element-shaped bits. ~6–12 particles, no meshes/decals/lights ------------------
const R = RAMP;
const hitFlash = (sprite: number, ramp: number, size: number, intensity: number): PSpec =>
  ({ life: [0.1, 0.14], size: [size * 0.7, size * 0.8], sizeEnd: 1.4, sprite, ramp, ramp0: 0.8, ramp1: 0.6, intensity: intensity * 0.6, fadeIn: 0.01, fadeOut: 0.3, priority: 1 });
const HIT_FLASH: Record<ElementId, PSpec> = {
  fire: hitFlash(SPR.star_4pt, R.fire, 1.3, 3), water: hitFlash(SPR.splash_crown_1, R.water, 1.2, 2.2), ice: hitFlash(SPR.star_4pt, R.ice, 1.3, 3),
  lightning: hitFlash(SPR.lightning_flare, R.lightning, 1.6, 3.2), poison: hitFlash(SPR.bubble, R.poison, 0.9, 2), wind: hitFlash(SPR.wind_streak_2, R.wind, 1.4, 2),
  earth: hitFlash(SPR.star_4pt, R.earth, 1.0, 2.4), light: hitFlash(SPR.star_6pt, R.light, 1.4, 3.2), dark: hitFlash(SPR.glow_ring_soft, R.dark, 1.1, 2.4),
  gravity: hitFlash(SPR.ring, R.gravity, 1.2, 2.6),
};
const bits = (o: Partial<PSpec> & Pick<PSpec, 'sprite' | 'ramp'>): PSpec => ({ life: [0.25, 0.5], size: [0.08, 0.14], speed: [3, 7], drag: 2.5, gravity: 6, orient: Orient.Stretch, stretch: 0.03, ramp0: 1, ramp1: 0.6, intensity: [3, 5], fadeOut: 0.5, ground: true, priority: 2, ...o });
const HIT_BITS: Record<ElementId, PSpec> = {
  fire: bits({ sprite: SPR.spark_core, ramp: R.fire }),
  water: bits({ sprite: SPR.water_droplet, ramp: R.water, orient: Orient.Billboard, size: [0.1, 0.18], gravity: 12, intensity: [1.6, 2.4] }),
  ice: bits({ sprite: SPRG.ice, ramp: R.ice, orient: Orient.Billboard, size: [0.14, 0.24], spin: [4, 9], gravity: 10, intensity: [2, 3] }),
  lightning: bits({ sprite: SPR.spark_core, ramp: R.lightning, speed: [5, 10], intensity: [4, 7] }),
  poison: bits({ sprite: SPRG.poison, ramp: R.poison, orient: Orient.Billboard, size: [0.12, 0.2], gravity: 9, intensity: [1.4, 2] }),
  wind: bits({ sprite: SPRG.wind, ramp: R.wind, size: [0.3, 0.5], gravity: 0, intensity: [1.2, 1.8] }),
  earth: bits({ blend: 'alpha', sprite: SPRG.rock, ramp: R.earth, orient: Orient.Billboard, size: [0.14, 0.24], spin: [3, 8], gravity: 14, ramp0: 0.45, ramp1: 0.3, intensity: 1 }),
  light: bits({ sprite: SPR.star_4pt, ramp: R.light, orient: Orient.Billboard, gravity: -1, intensity: [3, 5] }),
  dark: bits({ blend: 'alpha', sprite: SPR.smoke_wisp, ramp: R.dark, orient: Orient.Billboard, size: [0.3, 0.5], gravity: -1, ramp0: 0.15, ramp1: 0.05, intensity: 1, alpha: 0.7 }),
  gravity: bits({ sprite: SPR.spark_core, ramp: R.gravity, speed: [-6, -3], gravity: 0 }),
};
const CRIT_STAR: PSpec = { life: [0.14, 0.18], size: [1.2, 1.4], sizeEnd: 1.3, sprite: SPR.star_4pt, ramp: R.light, ramp0: 0.8, ramp1: 0.65, intensity: 1.4, fadeIn: 0.01, priority: 1 };

const em = new Emitter();
/** Default per-element hit flash (exported so element-specific hit handlers can chain to it). */
export function hit(sys: VfxSystem, ev: Extract<SimEvent, { t: 'hit' }>): void {
  const P = sys.particles;
  em.reset().at(ev.x, ev.y, ev.z); em.groundY = sys.ground(ev.x, ev.z);
  const crit = (ev.flags & HitFlag.Crit) !== 0;
  em.size = crit ? 1.37 : 1;
  P.point(HIT_FLASH[ev.element], 1, em);
  const bits = HIT_BITS[ev.element];
  if (ev.element === 'gravity' || ev.element === 'dark') {
    P.orbit(bits,crit ? 10 : 6,em,0.38,0.77,[4,8],[-2.6,-1.3],[-0.35,0.7],-0.1,0.3);
  } else {
    const dx=ev.x-sys.focus.x, dz=ev.z-sys.focus.z, len=Math.hypot(dx,dz);
    if (len>0.1) P.cone(bits,crit ? 9 : 5,em,dx/len,0.39,dz/len,1.24,0.16);
    else P.sphere(bits,crit ? 9 : 5,em,0.15,0.3);
  }
  if (crit) {
    P.point(CRIT_STAR,1,em);
    em.ramp=rampOf(ev.element); em.size=0.85;
    P.ring(MOTES,4,em,0.16,1.56,0.35,0.1);
  }
}

// ---- kills -----------------------------------------------------------------------------------------------------
const K = {
  ash: { life: [1.0, 1.8], size: [0.08, 0.14], speed: [0.5, 2], gravity: -1.6, drag: 1.2, sprite: SPR.ember, ramp: R.fire, ramp0: [0.85, 1], ramp1: 0.4, intensity: [3, 6], turb: 0.4, turbFreq: 1.2, fadeOut: 0.5, priority: 2 } as PSpec,
  ashFlake: { blend: 'alpha', life: [1.0, 1.6], size: [0.12, 0.2], speed: [0.5, 1.6], gravity: -0.6, drag: 1, sprite: SPR.dust_mote, spin: [1, 3], ramp: R.neutral, ramp0: 0.2, ramp1: 0.1, intensity: 1, turb: 0.3, priority: 3 } as PSpec,
  firePuff: { life: [0.3, 0.5], size: [0.9, 1.3], sizeEnd: 1.4, speed: [0.5, 1.5], gravity: -2, sprite: SPRG.flame, ramp: R.fire, ramp0: 0.95, ramp1: 0.3, rampTex: 0.8, intensity: [2, 3], priority: 1 } as PSpec,
  shard: { life: [0.5, 0.9], size: [0.2, 0.36], speed: [3, 7], gravity: 12, drag: 0.8, sprite: SPRG.ice, spin: [5, 12], ramp: R.ice, ramp0: 0.95, ramp1: 0.75, intensity: [2.2, 3.2], fadeOut: 0.65, ground: true, priority: 1 } as PSpec,
  flake: { life: [0.6, 1.0], size: [0.15, 0.26], speed: [1, 3], gravity: 2, drag: 1.6, sprite: SPRG.snow, spin: [1, 3], ramp: R.ice, ramp0: 1, ramp1: 0.8, intensity: [2.5, 3.5], ground: true, priority: 2 } as PSpec,
  arcFlare: { life: [0.12, 0.18], size: [2, 2.6], sizeEnd: 1.4, sprite: SPR.lightning_flare, ramp: R.lightning, ramp0: 1, ramp1: 0.8, intensity: 3.5, fadeIn: 0.01, priority: 1 } as PSpec,
  arcSpark: { life: [0.2, 0.4], size: [0.05, 0.1], speed: [6, 12], drag: 3, gravity: 5, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp: R.lightning, ramp0: 1, ramp1: 0.7, intensity: [5, 8], ground: true, priority: 2 } as PSpec,
  splashGreen: { life: [0.4, 0.7], size: [0.14, 0.26], speed: [2.5, 5], gravity: 11, drag: 0.6, sprite: SPRG.poison, ramp: R.poison, ramp0: 0.8, ramp1: 0.5, rampTex: 0.5, intensity: [1.4, 2], ground: true, priority: 1 } as PSpec,
  bubble: { life: [0.6, 1.1], size: [0.12, 0.25], speed: [0.4, 1.2], gravity: -1.2, sprite: SPR.bubble, ramp: R.poison, ramp0: 0.95, ramp1: 0.8, intensity: [1.5, 2.2], turb: 0.2, priority: 3 } as PSpec,
  wispIn: { blend: 'alpha', life: [0.6, 0.8], size: [0.6, 0.9], sizeEnd: 0.2, sprite: SPR.smoke_wisp, spin: [1, 3], ramp: R.dark, ramp0: 0.12, ramp1: 0.03, intensity: 1, alpha: 0.85, fadeIn: 0.2, priority: 1 } as PSpec,
  wispRim: { life: [0.6, 0.8], size: [0.08, 0.12], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.04, ramp: R.dark, ramp0: 0.95, ramp1: 0.75, intensity: [3, 5], fadeIn: 0.2, priority: 2 } as PSpec,
  mote: { life: [0.9, 1.5], size: [0.1, 0.18], speed: [1.2, 2.8], drag: 1.2, gravity: -1.5, sprite: SPRG.sparkle, ramp: R.light, ramp0: 1, ramp1: 0.8, intensity: [3, 5], turb: 0.15, priority: 2 } as PSpec,
  rays: { life: [0.25, 0.35], size: [1.4, 1.8], sizeEnd: 1.2, sprite: SPR.star_6pt, ramp: R.light, ramp0: 0.85, ramp1: 0.7, intensity: 1.8, fadeIn: 0.02, priority: 1 } as PSpec,
  rock: { blend: 'alpha', life: [0.7, 1.1], size: [0.2, 0.4], speed: [3, 6], gravity: 14, drag: 0.5, sprite: SPRG.rock, spin: [3, 8], ramp: R.earth, ramp0: 0.45, ramp1: 0.35, rampTex: 0.5, intensity: 1, ground: true, fadeOut: 0.75, priority: 1 } as PSpec,
  dust: { blend: 'alpha', life: [0.8, 1.3], size: [0.8, 1.3], sizeEnd: 2, speed: [0.6, 1.8], drag: 2, gravity: -0.3, sprite: SPRG.smoke, spin: [0.3, 0.8], ramp: R.earth, ramp0: 0.5, ramp1: 0.4, intensity: 0.9, alpha: [0.3, 0.45], ground: true, priority: 3 } as PSpec,
  crush: { life: [0.22, 0.28], size: [2.6, 3], sizeEnd: 0.1, sprite: SPR.glow_ring_soft, ramp: R.gravity, ramp0: 0.9, ramp1: 1, intensity: 3, fadeIn: 0.05, fadeOut: 0.9, priority: 1 } as PSpec,
  crushSpark: { life: [0.25, 0.3], size: [0.08, 0.12], sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.05, ramp: R.gravity, ramp0: 1, ramp1: 0.8, intensity: [4, 7], priority: 2 } as PSpec,
  crown: { life: [0.3, 0.4], size: [1.3, 1.6], sizeEnd: 1.5, sprite: SPRG.splash, ramp: R.water, ramp0: 0.95, ramp1: 0.75, intensity: 2.2, fadeIn: 0.02, priority: 1 } as PSpec,
  drop: { life: [0.5, 0.8], size: [0.12, 0.2], speed: [3, 6], gravity: 13, drag: 0.4, sprite: SPR.water_droplet, ramp: R.water, ramp0: 0.95, ramp1: 0.8, intensity: [1.8, 2.6], ground: true, priority: 2 } as PSpec,
  swirl: { life: [0.7, 1.0], size: [0.4, 0.7], sprite: SPRG.wind, orient: Orient.Stretch, stretch: 0.02, ramp: R.wind, ramp0: 0.95, ramp1: 0.7, intensity: [1.6, 2.4], fadeIn: 0.1, priority: 1 } as PSpec,
  leaf: { blend: 'alpha', life: [0.8, 1.2], size: [0.14, 0.22], sprite: SPR.leaf_petal, spin: [3, 6], ramp: R.wind, ramp0: 0.6, ramp1: 0.5, intensity: 1.2, priority: 3 } as PSpec,
};
const ARC = { width: 0.08, halo: [0.8, 0.6, 3] as [number, number, number], core: [4, 3.8, 6] as [number, number, number], outer: [0, 0, 0] as [number, number, number], outerWidth: 0, roughness: 0.25, forks: 1, forkLen: 0.5, rejitter: 0.05, segments: 3, arch: 0.3 };

export function kill(sys: VfxSystem, ev: Extract<SimEvent, { t: 'kill' }>): void {
  const P = sys.particles, gy = sys.ground(ev.x, ev.z), cy = gy + Math.max(0.6, ev.radius);
  em.reset().at(ev.x, cy, ev.z); em.groundY = gy;
  const s = 0.7 + Math.min(1.5, ev.radius) * 0.5 + (ev.elite ? 0.5 : 0);
  em.size = s;
  const n = ev.elite ? 1.8 : 1;
  switch (ev.element) {
    case 'fire': P.sphere(K.ash, 14 * n, em, 0.4, 0.5); P.sphere(K.ashFlake, 6 * n, em, 0.4); P.sphere(K.firePuff, 4 * n, em, 0.2); break;
    case 'ice': P.sphere(K.shard, 12 * n, em, 0.3, 0.4); P.sphere(K.flake, 8 * n, em, 0.3); {
      const d = sys.decals.alloc(DecalType.Frost); d.x = ev.x; d.z = ev.z; d.size(1.2 * s); d.color = [0.55, 0.75, 0.95]; d.color2 = [1, 1.6, 2.4]; d.p0 = 0.9; d.seed = sys.rng.next(); d.spawn = sys.time; d.fadeIn = 0.1; d.life = 2.5; d.fadeOut = 1.2; d.commit(); } break;
    case 'lightning': P.point(K.arcFlare, 1, em); P.sphere(K.arcSpark, 14 * n, em, 0.2, 0.3);
      for (let i = 0; i < 3; i++) {
        const a = sys.rng.next() * TAU, r = 1.2 + sys.rng.next() * 1.0, x1 = ev.x + Math.cos(a) * r, z1 = ev.z + Math.sin(a) * r;
        sys.boltFromPool().strike(ev.x, cy, ev.z, x1, sys.ground(x1, z1) + 0.05, z1, sys.time, 0.16, sys.rng.next() * 50, ARC, 2);
      } break;
    case 'poison': P.sphere(K.splashGreen, 14 * n, em, 0.2, 0.6); P.sphere(K.bubble, 6 * n, em, 0.4); {
      const d = sys.decals.alloc(DecalType.Puddle); d.x = ev.x; d.z = ev.z; d.size(1.1 * s); d.color = [0.5, 0.9, 0.2]; d.spawn = sys.time; d.fadeIn = 0.1; d.life = 2.2; d.fadeOut = 1.2; d.commit(); } break;
    case 'dark': P.orbit(K.wispIn, 10 * n, em, 1.0 * s, 1.4 * s, [3, 5], [-2.2 * s, -1.8 * s], [-0.3, 0.6], -0.4, 0.6);
      P.orbit(K.wispRim, 14 * n, em, 1.0 * s, 1.4 * s, [3, 5], [-2.2 * s, -1.8 * s], [-0.3, 0.6], -0.4, 0.6); break;
    case 'light': P.point(K.rays, 1, em); P.sphere(K.mote, 14 * n, em, 0.4, 0.8); break;
    case 'earth': P.sphere(K.rock, 10 * n, em, 0.3, 0.7); em.y = gy + 0.3; P.ring(K.dust, 6 * n, em, 0.4, 1, 0.1); break;
    case 'gravity': P.point(K.crush, 1, em); P.orbit(K.crushSpark, 18 * n, em, 1.0 * s, 1.3 * s, [2, 4], [-4 * s, -3.5 * s], [-0.5, 0.5], -0.4, 0.4); break;
    case 'water': P.point(K.crown, 1, em); P.sphere(K.drop, 14 * n, em, 0.2, 0.6); break;
    case 'wind': P.orbit(K.swirl, 10 * n, em, 0.5 * s, 0.9 * s, [5, 7], [0.5, 1.2], [1.5, 3], -0.3, 0.3); P.orbit(K.leaf, 6 * n, em, 0.4, 0.9, [4, 6], [0.4, 1], [1, 2.5]); break;
  }
}

// ---- 획득 효과. 작은 경험치는 짧게, 특별한 보상은 고유한 색과 움직임으로 표현한다.
const XP_SPARK: PSpec = { life: [0.3, 0.5], size: [0.25, 0.4], sizeEnd: 0.3, speed: [0.5, 1.5], drag: 2, gravity: -2, sprite: SPRG.sparkle, ramp: R.ice, ramp0: 1, ramp1: 0.85, intensity: [3, 4.5], priority: 2 };
const XP_RING: PSpec = { life: [0.25, 0.3], size: [0.6, 0.7], sizeEnd: 2.2, sprite: SPR.ring, orient: Orient.Ground, ramp: R.ice, ramp0: 0.95, ramp1: 0.8, intensity: 1.8, fadeIn: 0.02, priority: 3 };
function pickup(sys: VfxSystem, ev: Extract<SimEvent, { t: 'pickup' }>): void {
  const f = sys.focus, P = sys.particles;
  const heal = ev.kind === PickupKind.Heal, shard = ev.kind === PickupKind.Shard;
  const magnet = ev.kind === PickupKind.Magnet, big = ev.kind === PickupKind.XpBig;
  em.reset().at(f.x, f.y + 0.84, f.z); em.groundY = sys.ground(f.x, f.z);
  em.ramp = heal ? R.wind : shard ? R.gravity : magnet ? R.lightning : big ? R.light : R.ice;
  if (heal || magnet || shard) {
    em.size = 0.82;
    P.orbit(XP_SPARK, 8, em, 0.54, 0.97, [6, 10], magnet ? [-3.2, -1.8] : [-1.1, -0.65],
      heal ? [2.7, 4.5] : [0.4, 1.8], -0.53, 0.02);
    if (shard) P.point(CRIT_STAR, 1, em);
  } else {
    em.size = big ? 1.05 : 0.68;
    P.sphere(XP_SPARK, big ? 7 : 4, em, 0.35);
  }
  em.y = em.groundY + 0.11; P.point(XP_RING, 1, em);
}

// ---- hostile telegraphs ----------------------------------------------------------------------------------------
// FxEntity kinds: telegraphCircle (radius), telegraphRing (radius, data[0] = inner fraction), telegraphLine
// (radius = half width, length, dx/dz), telegraphCone (radius = range, data[0] = half-angle rad, dx/dz).
// power 0..1 = wind-up progress → fill grows; the outline is crisp from the first frame.
// 활성 보스 패턴은 BossEffects가 판정과 같은 위치에 직접 그린다.
class ArenaVisual extends EntityVisual {
  protected onInit() {}
  protected onUpdate() {}
}
class TelegraphVisual extends EntityVisual {
  private d!: Decal; private glow!: Decal;
  constructor(private type: DecalType) { super(); }
  protected onInit(s: FxState): void {
    this.endDuration = 0.18;
    this.d = this.decal(this.type); this.d.color = [HOSTILE[0] * 1.25, HOSTILE[1] * 1.25, HOSTILE[2] * 1.25]; this.d.fadeIn = 0.08;
    this.glow = this.decal(DecalType.Glow); this.glow.color = [HOSTILE[0] * 0.5, HOSTILE[1] * 0.5, HOSTILE[2] * 0.5];
    this.place(s);
  }
  private place(s: FxState): void {
    if (this.type === DecalType.TeleRing && s.data[2] > 0) {
      this.d.alpha = this.glow.alpha = 0; this.d.commit(); this.glow.commit(); return;
    }
    const d = this.d, rot = Math.atan2(-s.dx, s.dz);
    if (this.type === DecalType.TeleRect) {
      const L = Math.max(0.5, s.length);
      d.x = s.x + s.dx * L * 0.5; d.z = s.z + s.dz * L * 0.5; d.hx = s.radius; d.hz = L * 0.5; d.rot = rot;
    } else { d.x = s.x; d.z = s.z; d.hx = d.hz = s.radius; d.rot = rot; d.p2 = this.type === DecalType.TeleCone ? (s.dataLen > 0 ? s.data[0] : 0.55) : (s.dataLen > 0 ? s.data[0] : 0.6); }
    d.p0 = clamp01(s.power); d.commit();
    this.glow.x = d.x; this.glow.z = d.z; this.glow.hx = d.hx * 1.3; this.glow.hz = d.hz * 1.3; this.glow.rot = rot; this.glow.alpha = 0.04 + 0.1 * s.power; this.glow.commit();
  }
  protected onUpdate(s: FxState): void { this.place(s); }
  protected override onEnd(): void { this.d.fadeAway(this.sys.time, 0.15); this.glow.fadeAway(this.sys.time, 0.15); }
}

// ---- level-up pillar of light ----------------------------------------------------------------------------------
const PILLAR: SurfacePreset = {
  ramp: R.light, rampLo: 0.45, rampHi: 0.85, rampGain: 1.8, intensity: 2.0,
  noiseA: [4, 0.6, 0.1, -1.6], chanA: 'streaks', noiseB: [2, 1, 0, -0.6], chanB: 'perlin', mix: 0.5, distort: 0.2,
  erode: [0.25, 0.25, 0.04, 0.2], fresnel: [1.5, 0, 0.5, 0], maskV: [0, 0.05, 0.3, 1.0],
};
const PILLAR_CORE: SurfacePreset = { ...PILLAR, rampLo: 0.8, rampHi: 0.95, intensity: 2.6, noiseA: [2, 0.5, 0, -2.4], erode: [0.15, 0.3, 0.02, 0], maskV: [0, 0.05, 0.2, 0.85] };
const LV_MOTE: PSpec = { life: [1.0, 1.6], size: [0.12, 0.2], sprite: SPRG.sparkle, ramp: R.light, ramp0: 1, ramp1: 0.8, intensity: [3, 5], turb: 0.2, fadeOut: 0.6, priority: 2 };
const LV_RING: PSpec = { life: [0.5, 0.6], size: [1, 1.2], sizeEnd: 7, sprite: SPR.shockwave_thin, orient: Orient.Ground, ramp: R.light, ramp0: 1, ramp1: 0.8, intensity: 2.5, fadeIn: 0.02, priority: 1 };
class LevelUpVisual extends OneShotVisual {
  private pillar!: MeshFx; private core!: MeshFx; private sig!: Decal;
  private readonly streams: Ribbon[] = [];
  protected onStart(): void {
    this.duration = 1.8;
    const gy = this.em.groundY;
    this.pillar = this.mesh(Geo.beam(32, 8), PILLAR); this.pillar.mesh.position.set(this.x, gy, this.z);
    this.core = this.mesh(Geo.beam(24, 6), PILLAR_CORE); this.core.mesh.position.set(this.x, gy, this.z);
    this.sig = this.decal(DecalType.Sigil); this.sig.x = this.x; this.sig.z = this.z; this.sig.size(2.6); this.sig.cell = 1; this.sig.color = [3, 2.4, 1.1]; this.sig.color2 = [0.8, 0.55, 0.15]; this.sig.spin = 0.8; this.sig.p0 = 0; this.sig.p3 = 6; this.sig.commit();
    this.sys.lights.pulse(this.x, gy + 2, this.z, 1, 0.85, 0.55, 31, 8, 0.05, 0.24, 0.72, 0);
    this.streams.length = 0;
    for (let j = 0; j < 3; j++) {
      const arc = this.ribbon(2);
      if (!arc.active) break;
      arc.tex = RibbonTex.Wind; arc.width = 0.078; arc.tipSoft = 0.22;
      arc.noise = 0.45; arc.scroll = 1.8; arc.seed = j;
      arc.halo = [1.15, 0.44, 0.066]; arc.core = [2.1, 1.4, 0.53]; arc.coreWidth = 0.26;
      arc.n = 26; this.streams.push(arc);
    }
    this.em.at(this.x, gy + 0.05, this.z);
    this.sys.particles.point(LV_RING, 1, this.em);
    this.sys.feedback.flash(1, 0.9, 0.6, 0.03);
  }
  protected override onTick(dt: number, t: number): void {
    const a = this.age, up = easeOut(a / 0.25), out = 1 - smooth(1.1, 1.8, a);
    // 섬광 뒤에 밝은 중심부만 위로 밀어 올려 캐릭터가 바로 드러나게 한다.
    const rise = smooth(0.07, 0.47, a), radius = 0.7 + 0.52 * up;
    this.pillar.mesh.scale.set(radius, 16 * up, radius);
    this.pillar.alpha = out * (0.48 - 0.21 * rise);
    this.core.mesh.position.y = this.em.groundY + 3.25 * rise;
    this.core.mesh.scale.set(0.39, 16 * up, 0.39);
    this.core.alpha = (0.49 - 0.22 * rise) * (1 - smooth(0.43, 0.98, a));
    for (let j = 0; j < this.streams.length; j++) {
      const arc = this.streams[j];
      for (let i = 0; i < arc.n; i++) {
        const u = i / (arc.n - 1), theta = j * TAU / 3 + u * 5.4 - a * 3.3;
        const r = 1.92 - 1.52 * u;
        arc.setPoint(i, this.x + r * Math.cos(theta), this.em.groundY + 0.12 + up * (u * u * 6.4 + t * 3.5), this.z + r * Math.sin(theta));
      }
      arc.alpha = up * (1 - smooth(0.42, 0.82, t)); arc.commit();
    }
    this.pillar.erode = 0.25 + smooth(0.9, 1.8, a) * 0.7;
    this.sig.p0 = clamp01(a / 0.4); this.sig.alpha = out; this.sig.commit();
    if (t < 0.7) { this.em.at(this.x, this.em.groundY + 0.2, this.z); this.sys.particles.orbit(LV_MOTE, 60 * dt, this.em, 0.6, 1.6, [1.5, 3], [0.1, 0.4], [2, 5]); }
  }
}

export function registerGeneric(sys: VfxSystem): void {
  registerCasting(sys);
  let lastTime = -1, flashes = 0;
  sys.on('hit', '*', (s, ev) => {
    if (ev.t !== 'hit') return;
    const detail = s.engine.q.combatDetail;
    if (detail) {
      if (lastTime !== s.time) { lastTime = s.time; flashes = 0; }
      const limit = detail === 'very-low' ? 8 : 16;
      // 모델 자체의 피격 반짝임은 별개다. 치명타에 추가 섬광 슬롯을 남긴다.
      if (flashes >= limit + ((ev.flags & HitFlag.Crit) ? 4 : 0)) return;
      flashes++;
    }
    hit(s, ev);
  });
  sys.on('kill', '*', kill);
  sys.on('pickup', '*', pickup);
  for (const id of ['sweepBeam','ringShock','fragmentFall']) sys.register(id, () => new ArenaVisual());
  sys.register('telegraphCircle', () => new TelegraphVisual(DecalType.TeleCircle));
  sys.register('telegraphRing', () => new TelegraphVisual(DecalType.TeleRing));
  sys.register('telegraphLine', () => new TelegraphVisual(DecalType.TeleRect));
  sys.register('telegraphCone', () => new TelegraphVisual(DecalType.TeleCone));
  sys.registerOneShot('levelUp', () => new LevelUpVisual());
  sys.on('levelUp', '*', (s) => { const v = s.oneShot<LevelUpVisual>('levelUp'); if (!v) return; v.x = s.focus.x; v.y = s.focus.y; v.z = s.focus.z; v.seed = s.rng.next(); v.start(); });
}


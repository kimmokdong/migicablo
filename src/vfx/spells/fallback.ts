// Generic fallbacks so NOTHING the sim does is invisible. Used for every FxEntity kind / burst / reaction that has no
// bespoke visual yet (most enemy attacks, world zones and the spells still waiting for their own module).
// The look is deliberately plain but readable: element colour for the player, the reserved hostile colour for enemies.
//   projectile  small glowing orb + trail + sparks              (bolts, shards, vials, blades, meteors, wraiths …)
//   beam        glowing strip from (x,z) along (dx,dz)·length    (rays, beams, tethers, links)
//   zone        ground ring at the true radius + faint fill + rising motes   (clouds, fields, pools, auras …)
// Bespoke modules always win: the fallback is only consulted when no factory is registered for a kind.
import { EntityVisual, OneShotVisual, type FxState } from '../core/visual';
import { RAMP, SPR, SPRG, rampOf } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { RibbonTex, type Ribbon } from '../core/ribbons';
import { DecalType, HOSTILE, type Decal } from '../core/decals';
import type { VLight } from '../core/lights';
import type { VfxSystem } from '../system';
import type { ElementId } from '../../data/elements';
import { clamp01, elColor } from './common';

type Arch = 'projectile' | 'beam' | 'zone' | 'none';
const NONE = /^(chainEcho|contact|special|relic|stoneSpires|frostLances|galeBlades|miasma|weatherShift|supportLink)$/;
const BEAM = /(beam|ray|tether|link)$/i;
const PROJ = /(bolt|shard|vial|blade|spear|meteor|fragment|lance|wraith|debris|missile|orb)/i;
/** Read-only (spell gallery): the fallback draws nothing for this fx kind (its look comes from events / other visuals). */
export function fallbackDrawsNothing(kind: string): boolean { return NONE.test(kind); }
function archetype(s: FxState): Arch {
  if (NONE.test(s.kind)) return 'none';
  if (BEAM.test(s.kind) && s.length > 0.5) return 'beam';
  if (PROJ.test(s.kind)) return 'projectile';
  return 'zone';
}

const rgb: [number, number, number] = [1, 1, 1];
function colourOf(s: { hostile: boolean; elements: ElementId[] }, k: number, out: [number, number, number]): [number, number, number] {
  if (s.hostile) { out[0] = HOSTILE[0] * k; out[1] = HOSTILE[1] * k + 0.02 * k; out[2] = HOSTILE[2] * k; return out; }
  if (s.elements.length) return elColor(s.elements[0], 'core', k, out);
  out[0] = 0.9 * k; out[1] = 0.85 * k; out[2] = 1.0 * k; return out;
}
const HOST_TINT: readonly [number, number, number] = [1.6, 0.25, 0.45];

/** particle specs are built per (ramp, hostile) once and cached */
const specs = new Map<string, { core: PSpec; spark: PSpec; mote: PSpec; burst: PSpec; ring: PSpec; smoke: PSpec }>();
function specFor(el: ElementId | undefined, hostile: boolean): { core: PSpec; spark: PSpec; mote: PSpec; burst: PSpec; ring: PSpec; smoke: PSpec } {
  const key = hostile ? 'hostile' : el ?? 'neutral'; let sp = specs.get(key); if (sp) return sp;
  const ramp = hostile ? RAMP.neutral : el ? rampOf(el) : RAMP.neutral, tint = hostile ? HOST_TINT : undefined;
  sp = {
    core: { life: [0.07, 0.1], size: [1, 1], sizeEnd: 0.8, sprite: SPR.glow_tight, ramp, ramp0: 0.9, ramp1: 0.7, intensity: [1.8, 2.2], tint, fadeIn: 0.05, fadeOut: 0.4, priority: 1 },
    spark: { life: [0.25, 0.5], size: [0.08, 0.16], speed: [0.5, 2], drag: 1.5, sprite: SPRG.sparkle, spin: [1, 4], ramp, ramp0: 0.9, ramp1: 0.5, intensity: [1.6, 2.6], tint, fadeOut: 0.5, priority: 3 },
    mote: { life: [0.8, 1.5], size: [0.1, 0.2], speed: [0.2, 0.7], gravity: -0.8, drag: 0.6, sprite: SPR.dust_mote, ramp, ramp0: 0.85, ramp1: 0.5, intensity: [1.2, 2], tint, turb: 0.25, fadeIn: 0.15, fadeOut: 0.5, priority: 3 },
    burst: { life: [0.3, 0.6], size: [0.14, 0.3], speed: [3, 9], drag: 2.2, gravity: 3, sprite: SPRG.sparkle, spin: [2, 6], ramp, ramp0: 0.95, ramp1: 0.5, intensity: [2, 3.2], tint, fadeOut: 0.5, priority: 2 },
    ring: { life: [0.28, 0.36], size: [1, 1], sizeEnd: 2.2, sprite: SPR.shockwave_thin, orient: Orient.Ground, ramp, ramp0: 0.9, ramp1: 0.6, intensity: [1.6, 2.2], tint, fadeIn: 0.02, fadeOut: 0.3, priority: 1 },
    smoke: { blend: 'alpha', life: [0.5, 0.9], size: [0.6, 1.0], sizeEnd: 2, speed: [0.5, 2], drag: 2, gravity: -0.4, sprite: SPRG.smoke, spin: [0.2, 0.8], ramp, ramp0: 0.45, ramp1: 0.3, intensity: 0.8, tint, alpha: [0.12, 0.22], fadeIn: 0.1, fadeOut: 0.5, priority: 3 },
  };
  specs.set(key, sp); return sp;
}

class GenericEntity extends EntityVisual {
  private arch: Arch = 'none';
  private ring: Decal | null = null; private fill: Decal | null = null; private trail: Ribbon | null = null; private lamp: VLight | null = null;
  private col: [number, number, number] = [1, 1, 1]; private objective = false;
  protected onInit(s: FxState): void {
    this.arch = archetype(s); this.endDuration = 0.25;
    this.ring = this.fill = null; this.trail = null; this.lamp = null;
    if (this.arch === 'none') return;
    colourOf(s, 1, this.col);
    // objective rings are flagged hostile by the sim (danger zone while channelling) but must not read as an attack
    this.objective = s.kind === 'sealField' || s.kind === 'coreGate';
    if (this.objective) { this.col[0] = 1.0; this.col[1] = 0.72; this.col[2] = 0.28; }
    if (this.arch === 'zone') {
      this.ring = this.decal(DecalType.GlowRing); this.ring.p2 = 0.04; this.ring.fadeIn = 0.12;
      this.fill = this.decal(DecalType.Glow); this.fill.fadeIn = 0.2;
    } else {
      this.trail = this.ribbon(this.arch === 'beam' ? 1 : 2);
      const t = this.trail; t.tex = RibbonTex.Plain; t.noise = 0.3; t.scroll = 2; t.seed = this.rng.next();
      t.halo = [this.col[0] * 1.3, this.col[1] * 1.3, this.col[2] * 1.3]; t.core = [this.col[0] * 2.2 + 0.4, this.col[1] * 2.2 + 0.4, this.col[2] * 2.2 + 0.4]; t.coreWidth = 0.3;
      if (this.arch === 'projectile') { t.taper0 = 1; t.taper1 = 0; t.width = Math.max(0.25, s.radius * 0.9); this.lamp = this.light(s.x, s.y, s.z, this.col[0], this.col[1], this.col[2], s.hostile ? 5 : 8, 4, 0.05, 3); }
      else { t.taper0 = 1; t.taper1 = 0.85; t.tipSoft = 0.06; }
    }
    this.onUpdate(s, 0);
  }
  protected onUpdate(s: FxState, dt: number): void {
    if (this.arch === 'none') return;
    const hostile = s.hostile && !this.objective;
    const p = this.objective ? Math.max(0.5, clamp01(s.power)) : clamp01(s.power), sp = specFor(this.objective ? 'light' : s.elements[0], hostile), P = this.sys.particles, em = this.em;
    em.groundY = this.sys.ground(s.x, s.z);
    if (this.arch === 'zone') {
      const ring = this.ring!, fill = this.fill!;
      ring.x = fill.x = s.x; ring.z = fill.z = s.z; ring.size(s.radius); fill.size(s.radius * 1.05);
      ring.color = [this.col[0] * 1.2, this.col[1] * 1.2, this.col[2] * 1.2]; ring.alpha = (hostile ? 0.9 : 0.6) * p;
      fill.color = [this.col[0] * 0.5, this.col[1] * 0.5, this.col[2] * 0.5]; fill.alpha = (hostile ? 0.22 : 0.14) * p;
      ring.commit(); fill.commit();
      if (p > 0.05 && dt > 0) { em.at(s.x, em.groundY + 0.1, s.z); P.disc(sp.mote, Math.min(30, s.radius * s.radius * 0.9) * p * dt, em, s.radius * 0.9); }
    } else if (this.arch === 'projectile') {
      const r = Math.max(0.3, s.radius);
      this.trail!.alpha = p; this.trail!.trailPush(s.x, s.y, s.z, 0.25, 14); this.trail!.commit();
      this.lamp?.set(s.x, s.y, s.z);
      if (dt > 0 && p > 0.02) {
        em.at(s.x, s.y, s.z); em.size = r * 2.6; em.vx = s.vx; em.vy = s.vy; em.vz = s.vz; P.point(sp.core, 1, em);
        em.size = 1; em.vx = s.vx * 0.15; em.vy = 0; em.vz = s.vz * 0.15; P.sphere(sp.spark, 14 * dt, em, r * 0.4);
      }
    } else {
      const t = this.trail!, n = 8;
      for (let i = 0; i < n; i++) { const k = (i / (n - 1)) * s.length; t.pts[i * 3] = s.x + s.dx * k; t.pts[i * 3 + 1] = s.y; t.pts[i * 3 + 2] = s.z + s.dz * k; }
      t.n = n; t.width = Math.max(0.3, s.radius * 2); t.alpha = (0.35 + 0.65 * p); t.commit();
      if (dt > 0 && p > 0.3) { const k = this.rng.next() * s.length; em.at(s.x + s.dx * k, s.y, s.z + s.dz * k); P.sphere(sp.spark, 20 * dt, em, s.radius); }
    }
  }
  protected override onEnd(s: FxState): void {
    if (this.arch === 'none') return;
    const now = this.sys.time;
    this.ring?.fadeAway(now, 0.25); this.fill?.fadeAway(now, 0.25); this.trail?.fadeAway(now, 0.2); this.lamp?.release(0.1);
    if (this.arch === 'projectile') {   // spent / hit something: small pop
      const sp = specFor(s.elements[0], s.hostile), em = this.em; em.at(s.x, s.y, s.z); em.size = 1; em.vx = em.vy = em.vz = 0;
      this.sys.particles.sphere(sp.burst, 6, em, 0.1, 0.2);
    }
  }
}

/** Element-coloured burst sized to the event radius (explosions, impacts, pulses, reactions). */
class GenericBurst extends OneShotVisual {
  hostile = false; elements: ElementId[] = [];
  protected onStart(): void {
    this.duration = 0.5;
    const sys = this.sys, em = this.em, r = Math.max(0.5, this.radius), p = clamp01(this.power || 1);
    const sp = specFor(this.elements[0], this.hostile); colourOf(this, 1, rgb);
    em.at(this.x, this.y, this.z); em.size = 1; em.vx = em.vy = em.vz = 0;
    sys.particles.sphere(sp.burst, (8 + r * 5) * p, em, r * 0.25, 0.25);
    sys.particles.sphere(sp.smoke, 2 + r * 1.5, em, r * 0.35, 0.3);
    const sh = sys.decals.alloc(DecalType.Shock); sh.x = this.x; sh.z = this.z; sh.size(r); sh.color = [rgb[0] * 1.6, rgb[1] * 1.6, rgb[2] * 1.6]; sh.p2 = 0.15; sh.p3 = 0.1; sh.spawn = sys.time; sh.life = 0.4; sh.alpha = 0.5 + 0.5 * p; sh.commit();
    const gl = sys.decals.alloc(DecalType.Glow); gl.x = this.x; gl.z = this.z; gl.size(r * 1.2); gl.color = [rgb[0], rgb[1], rgb[2]]; gl.alpha = 0.5 * p; gl.spawn = sys.time; gl.life = 0.3; gl.fadeOut = 0.25; gl.commit();
    if (r >= 1.5) sys.lights.pulse(this.x, this.y + 0.5, this.z, rgb[0], rgb[1], rgb[2], 14 + r * 8, 3 + r * 1.5, 0.02, 0.05, 0.3, 2);
  }
}

export function registerFallbacks(sys: VfxSystem): void {
  sys.setFallback(() => new GenericEntity());
  sys.registerOneShot('genericBurst', () => new GenericBurst());
  const burst = (s: VfxSystem, ev: { x: number; y: number; z: number; radius: number; elements: ElementId[]; power?: number; hostile?: boolean }): void => {
    const v = s.oneShot<GenericBurst>('genericBurst'); if (!v) return;
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = ev.power ?? 1; v.hostile = !!ev.hostile; v.elements = ev.elements ?? []; v.seed = s.rng.next(); v.start();
  };
  sys.on('burst', '*', (s, ev) => burst(s, ev));
  sys.on('reaction', '*', (s, ev) => burst(s, ev));
}

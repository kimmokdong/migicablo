// Element reactions (combat v3, docs/FX_CONTRACT.md §9.6): ONE distinct burst per reaction kind — its own silhouette,
// colour and timing — scaled by the event's `count` (1 = a single pop, 8+ = a pack going off together).
//
// reaction.targets의 실제 피격 위치와 chain의 좌표 쌍을 같은 속도로 재생한다.
// 대상 정보가 없는 예전 이벤트에 한해서만 주변의 적을 거리순으로 추정한다.
//
// Emphasis for large counts is VFX-only and budgeted: a ground distortion ring (≥ 5), the budgeted shake (≥ 6) and
// a small screen flash (≥ 9). A few large, short-lived ground marks (frozen puddle, scorch, mud patch, cracks) are
// left behind with a hard cap (MARK_CAP alive, never two on top of each other).
//
//   shatter         hard flat shards flung outward + a dry crack star, ice cracks, NO fog   (ice-blue, instant)
//   toxicDetonation green-yellow bloom + lingering sickly smoke                 (lime, swelling 0.15 s)
//   conductiveSurge 파문을 따라 젖은 대상까지 전류가 뻗는다.
//   flashFreeze     여섯 갈래의 서리와 결정이 솟아오른다.
//   steamBurst      white steam clouds billowing up + hot flash                 (white, slow rise)
//   purgingFlare    gold-white light pillar, curses lifting off as dark wisps   (gold, vertical)
//   gravitySlam     indigo ground slam ring + cracks + dust                     (indigo, heavy)
//   overload        orange-violet explosion with radial sparks and arcs        (orange + violet, violent)
//   mudRoot         brown mud splash thrown up and splattering, mud patch       (brown, at the feet)
//   refraction      straight white-gold prism beams with red/blue fringes (`chain`), star glints, no fog (gold)
//   curseDischarge  dark-violet lightning burst; bolts via `chain`              (violet-black)
//   wardBreak       the elite's ward shell shatters in its two element colours  (big, crisp)
//   single-target modifiers (crystalConduct, thermalCrack, crushingSpire, windChill, blight) and spreads
//   (wildfire, corrosiveSpread, magnetize, barrierBreak) get small bespoke pops.
//   thermalCrack / crystalConduct / crushingSpire / blight / evaporate also leave a ~1.5 s mark on that one enemy
//   (cracked-armour glow, crystal shell + arcs, an impaling stone spike, a rot rune, boiling steam; at most 6 alive).
import { OneShotVisual } from '../core/visual';
import { RAMP, SPR, SPRG } from '../core/textures';
import { Orient, type PSpec } from '../core/particles';
import { MAX_LINKS, ReactionWave, reactionQuality } from './reactionWave';
import { DecalType } from '../core/decals';
import { RibbonTex } from '../core/ribbons';
import type { BoltStyle } from '../core/lightning';
import type { MeshFx, SurfacePreset } from '../core/meshfx';
import { Geo } from '../core/geometry';
import type { SimEvent } from '../../sim/api';
import type { VfxSystem } from '../system';
import { wardColours } from '../core/statusBands';
import { TAU } from './common';
import { REACT_GLOW, REACT_COLS } from '../../render/enemies';

type RGB = [number, number, number];
type ReactionEv = Extract<SimEvent, { t: 'reaction' }>;
type ChainEv = Extract<SimEvent, { t: 'chain' }>;

// ---- particle specs (module constants, no per-event allocation) ------------------------------------------------
const flash = (ramp: number, tint?: readonly [number, number, number], life = 0.16): PSpec =>
  ({ life: [life, life * 1.3], size: [1, 1], sizeEnd: 1.35, sprite: SPR.glow_soft, ramp, ramp0: 0.95, ramp1: 0.7, intensity: [1.6, 2], tint, fadeIn: 0.02, fadeOut: 0.3, priority: 0 });
const core = (ramp: number, tint?: readonly [number, number, number]): PSpec =>
  ({ life: [0.08, 0.12], size: [1, 1], sizeEnd: 0.8, sprite: SPR.flare_cross, ramp, ramp0: 1, ramp1: 0.8, intensity: [2.4, 3], tint, fadeIn: 0.01, fadeOut: 0.4, priority: 0 });
const sparks = (ramp: number, tint?: readonly [number, number, number]): PSpec =>
  ({ life: [0.3, 0.55], size: [0.1, 0.18], speed: [6, 12], drag: 3, gravity: 6, sprite: SPR.spark_core, orient: Orient.Stretch, stretch: 0.03, ramp, ramp0: 1, ramp1: 0.6, intensity: [3, 5], tint, fadeOut: 0.5, ground: true, priority: 1 });
const motes = (ramp: number, tint?: readonly [number, number, number]): PSpec =>
  ({ life: [0.6, 1.1], size: [0.22, 0.36], speed: [0.6, 1.8], gravity: -1.2, drag: 1, sprite: SPR.star_4pt, ramp, ramp0: 0.95, ramp1: 0.6, intensity: [2, 3], tint, turb: 0.3, fadeOut: 0.4, priority: 3 });

const ICE_SHARD: PSpec = { blend: 'alpha', additive: 0.55, life: [0.6, 1.0], size: [0.45, 0.8], speed: [6, 12], gravity: 14, drag: 1.2, sprite: SPRG.ice, spin: [4, 10], ramp: RAMP.ice, ramp0: [0.8, 0.95], ramp1: 0.75, intensity: [1.6, 2.2], alpha: [0.9, 1], fadeOut: 0.75, ground: true, priority: 1 };
const ICE_FLASH = flash(RAMP.ice); const ICE_CORE = core(RAMP.ice); const ICE_MOTE = motes(RAMP.ice);
const SNOW: PSpec = { life: [0.7, 1.2], size: [0.25, 0.45], speed: [0.5, 1.8], gravity: -0.6, drag: 1.2, sprite: SPRG.snow, spin: [0.5, 2], ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.7, intensity: [1.6, 2.4], turb: 0.3, fadeOut: 0.5, priority: 2 };
const FROST_RISE: PSpec = { life: [0.5, 0.8], size: [0.5, 0.85], speed: [2.5, 4.5], gravity: 2, drag: 1.5, sprite: SPRG.ice, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.7, intensity: [1.8, 2.4], fadeOut: 0.6, priority: 1 };

const TOX_BLOOM: PSpec = { life: [0.35, 0.5], size: [1, 1], sizeEnd: 1.8, sizePow: 0.5, sprite: SPR.noise_blob, spin: [0.3, 1], ramp: RAMP.poison, ramp0: 0.95, ramp1: 0.5, intensity: [1.6, 2.2], fadeIn: 0.05, fadeOut: 0.4, priority: 0 };
const TOX_SMOKE: PSpec = { blend: 'alpha', life: [0.9, 1.5], size: [0.8, 1.3], sizeEnd: 2.2, speed: [0.6, 2.2], drag: 1.6, gravity: -0.5, sprite: SPRG.smoke, spin: [0.2, 0.6], ramp: RAMP.poison, ramp0: 0.55, ramp1: 0.35, rampTex: 0.4, intensity: 1, tint: [0.7, 1.0, 0.35], alpha: [0.3, 0.45], fadeIn: 0.1, fadeOut: 0.5, priority: 2 };
const TOX_BLOB: PSpec = { blend: 'alpha', additive: 0.5, life: [0.5, 0.8], size: [0.38, 0.65], speed: [4, 8], gravity: 11, drag: 1, sprite: SPRG.poison, spin: [1, 4], ramp: RAMP.poison, ramp0: 0.9, ramp1: 0.6, intensity: [1.6, 2.2], alpha: 1, fadeOut: 0.7, ground: true, priority: 1 };
const TOX_FLASH = flash(RAMP.poison, [1.1, 1.1, 0.6]);

const SURGE_FLASH = flash(RAMP.lightning, [0.6, 0.85, 1.3]);
const SURGE_SPARK = sparks(RAMP.lightning);
const SURGE_SPRAY: PSpec = { life: [0.26, 0.49], size: [0.11, 0.21], speed: [3, 7], gravity: 14, drag: 1.4, sprite: SPR.water_droplet, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.65, intensity: [1.6, 2.3], ground: true, fadeOut: 0.66, priority: 1 };
const SURGE_ARC: Partial<BoltStyle> = {
  width: 0.17, halo: [0.06, 0.69, 2.45], core: [2.7, 4.2, 5.6], outer: [0.018, 0.052, 0.32], outerWidth: 0.74,
  roughness: 0.15, forks: 2, forkLen: 0.36, rejitter: 0.055, segments: 5, arch: 0.36, grounded: true,
};
function reducedBolt(style: Partial<BoltStyle>, width: number): Partial<BoltStyle> {
  return { ...style, width, outer: [0, 0, 0], outerWidth: 0, forks: 0, segments: Math.min(style.segments ?? 4, 4) };
}
const SURGE_THIN = reducedBolt(SURGE_ARC, reactionQuality().width);
const SURGE_LOW = reducedBolt(SURGE_ARC, reactionQuality('low').width);
const SURGE_MIN = reducedBolt(SURGE_ARC, reactionQuality('very-low').width);
function surgeStyle(sys: VfxSystem, i: number): Partial<BoltStyle> {
  const detail = sys.engine.q.combatDetail;
  if (i < reactionQuality(detail).richLinks && sys.budget.allow(1)) return SURGE_ARC;
  return detail === 'very-low' ? SURGE_MIN : detail ? SURGE_LOW : SURGE_THIN;
}

const STEAM: PSpec = { blend: 'alpha', life: [0.9, 1.5], size: [0.9, 1.4], sizeEnd: 2.4, speed: [1.2, 3], drag: 1.6, gravity: -1.4, sprite: SPRG.smoke, spin: [0.2, 0.5], ramp: RAMP.neutral, ramp0: 0.95, ramp1: 0.8, rampTex: 0.3, intensity: 1.1, alpha: [0.35, 0.5], fadeIn: 0.06, fadeOut: 0.45, priority: 1 };
const STEAM_HOT = flash(RAMP.fire, [1.2, 1.0, 0.85], 0.12);

const GOLD_FLASH = flash(RAMP.light);
const GOLD_CORE = core(RAMP.light);
const GOLD_PILLAR: PSpec = { life: [0.3, 0.45], size: [1.3, 1.6], sizeEnd: 0.7, sprite: SPR.glow_soft, ramp: RAMP.light, ramp0: 1, ramp1: 0.8, intensity: [1.6, 2.2], fadeIn: 0.05, fadeOut: 0.4, priority: 1 };
const GOLD_RISE: PSpec = { life: [0.5, 0.9], size: [0.18, 0.28], speed: [6, 11], drag: 1.2, sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.05, ramp: RAMP.light, ramp0: 1, ramp1: 0.7, intensity: [3, 4.5], fadeOut: 0.5, priority: 1 };
const DARK_WISP: PSpec = { blend: 'alpha', life: [0.8, 1.3], size: [0.5, 0.8], sizeEnd: 1.6, speed: [1, 2.4], gravity: -2, drag: 1, sprite: SPR.smoke_wisp, spin: [0.5, 1.5], ramp: RAMP.dark, ramp0: 0.3, ramp1: 0.15, intensity: 1, tint: [0.5, 0.3, 0.7], alpha: [0.55, 0.75], turb: 0.4, fadeIn: 0.1, fadeOut: 0.5, priority: 2 };

const GRAV_TINT: readonly [number, number, number] = [0.55, 0.45, 1.25];
const GRAV_FLASH = flash(RAMP.void, GRAV_TINT);
const DUST: PSpec = { blend: 'alpha', life: [0.6, 1.0], size: [0.6, 1.0], sizeEnd: 2, speed: [3, 7], drag: 3, gravity: -0.2, sprite: SPRG.smoke, spin: [0.2, 0.6], ramp: RAMP.earth, ramp0: 0.45, ramp1: 0.3, rampTex: 0.4, intensity: 0.9, alpha: [0.35, 0.5], fadeIn: 0.04, fadeOut: 0.5, priority: 2 };
const ROCK: PSpec = { blend: 'alpha', life: [0.5, 0.9], size: [0.3, 0.55], speed: [4, 8], gravity: 16, drag: 0.6, sprite: SPRG.rock, spin: [3, 8], ramp: RAMP.earth, ramp0: 0.45, ramp1: 0.35, intensity: 1, alpha: 1, fadeOut: 0.8, ground: true, priority: 2 };

const OVR_FLASH = flash(RAMP.fire, [1.1, 0.8, 1.0]);
const OVR_FIRE: PSpec = { life: [0.3, 0.5], size: [0.7, 1.1], sizeEnd: 1.6, speed: [3, 6], drag: 3, gravity: -2, sprite: SPRG.flame, spin: [1, 3], ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.45, intensity: [1.8, 2.6], fadeOut: 0.5, priority: 1 };
const OVR_SPARK = sparks(RAMP.fire);
const OVR_ARC: Partial<BoltStyle> = { width: 0.15, halo: [0.48, 0.18, 2.3], core: [2.4, 2.1, 3.2], outer: [0.09, 0.01, 0.23], outerWidth: 0.55, roughness: 0.16, forks: 1, forkLen: 0.35, rejitter: 0.05, segments: 4, arch: 0.5 };
const OVR_LOW = reducedBolt(OVR_ARC, 0.18);

const MUD: PSpec = { blend: 'alpha', life: [0.45, 0.8], size: [0.45, 0.8], speed: [4, 8], gravity: 16, drag: 0.8, sprite: SPRG.poison, spin: [1, 4], ramp: RAMP.earth, ramp0: 0.42, ramp1: 0.3, rampTex: 0.5, intensity: 0.9, tint: [0.8, 0.62, 0.45], alpha: 1, fadeOut: 0.8, ground: true, priority: 1 };
const MUD_CROWN: PSpec = { blend: 'alpha', life: [0.35, 0.5], size: [1, 1], sizeEnd: 1.5, sprite: SPRG.splash, orient: Orient.Upright, ramp: RAMP.earth, ramp0: 0.44, ramp1: 0.32, intensity: 0.9, tint: [0.7, 0.55, 0.4], alpha: [0.85, 1], fadeIn: 0.05, fadeOut: 0.5, priority: 1 };

const PRISM_FLASH = flash(RAMP.light, [1.0, 1.05, 1.2]);
const PRISM_CORE = core(RAMP.ice, [1.2, 1.15, 1.0]);
const SPECTRUM: ReadonlyArray<readonly [number, number, number]> = [[1.5, 0.35, 0.3], [1.5, 1.0, 0.2], [0.4, 1.5, 0.4], [0.3, 0.8, 1.6], [0.9, 0.4, 1.6]];
const PRISM_STREAKS: PSpec[] = SPECTRUM.map((t) => ({ life: [0.3, 0.45], size: [0.16, 0.24], speed: [10, 16], drag: 3, sprite: SPR.streak, orient: Orient.Stretch, stretch: 0.06, ramp: RAMP.neutral, ramp0: 1, ramp1: 0.8, intensity: [2.4, 3.2], tint: t, fadeOut: 0.4, priority: 1 } as PSpec));
const PRISM_BEAM: Partial<BoltStyle> = { width: 0.1, halo: [1.4, 1.0, 0.45], core: [2.8, 2.5, 1.8], outer: [0.12, 0.1, 0.18], outerWidth: 0.45, roughness: 0.005, forks: 0, forkLen: 0, rejitter: 10, segments: 3, arch: 0 };

const CURSE_FLASH = flash(RAMP.dark, [1.0, 0.7, 1.2]);
const CURSE_CORE = core(RAMP.lightning, [1.0, 0.55, 1.2]);
const CURSE_SPARK = sparks(RAMP.dark, [1.2, 0.8, 1.4]);
const CURSE_BOLT: Partial<BoltStyle> = { width: 0.12, halo: [0.6, 0.1, 1.5], core: [1.9, 1.3, 2.6], outer: [0.12, 0.0, 0.25], outerWidth: 0.7, roughness: 0.16, forks: 2, forkLen: 0.35, rejitter: 0.05, segments: 5, arch: 0.5 };

const FIRE_FLASH = flash(RAMP.fire);
const FIRE_SPARK = sparks(RAMP.fire);
const EMBER_SWIRL: PSpec = { life: [0.6, 1.0], size: [0.1, 0.18], sprite: SPR.ember, ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.5, intensity: [2.4, 3.4], fadeOut: 0.5, priority: 2 };
const WIND_STREAK: PSpec = { life: [0.3, 0.5], size: [0.5, 0.8], speed: [5, 9], drag: 2, sprite: SPRG.wind, orient: Orient.Stretch, stretch: 0.03, ramp: RAMP.wind, ramp0: 0.95, ramp1: 0.6, intensity: [1.4, 2], fadeOut: 0.5, priority: 2 };
const GREEN_DROP: PSpec = { blend: 'alpha', additive: 0.5, life: [0.4, 0.7], size: [0.14, 0.24], speed: [2, 5], gravity: 12, drag: 0.8, sprite: SPR.water_droplet, ramp: RAMP.poison, ramp0: 0.85, ramp1: 0.6, intensity: [1.5, 2], alpha: 1, fadeOut: 0.7, ground: true, priority: 2 };
const MAG_FLASH = flash(RAMP.lightning, GRAV_TINT);
const MAG_TETHER: Partial<BoltStyle> = { width: 0.1, halo: [0.38, 0.16, 1.5], core: [1.6, 1.2, 2.6], outer: [0.05, 0.02, 0.16], outerWidth: 0.48, roughness: 0.035, forks: 0, forkLen: 0, rejitter: 0.065, segments: 4, arch: 0.6 };
const MAG_LOW = reducedBolt(MAG_TETHER, 0.14);
const PRISM_LOW = reducedBolt(PRISM_BEAM, 0.15);
const CURSE_LOW = reducedBolt(CURSE_BOLT, 0.17);
const ICE_STREAK: PSpec = { life: [0.18, 0.26], size: [0.12, 0.18], sprite: SPRG.ice, orient: Orient.Stretch, stretch: 0.035, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.8, intensity: [2.2, 2.8], fadeOut: 0.5, priority: 1 };
const FLYING: Record<string, PSpec> = {};
for (const [id, spec] of Object.entries({ wildfire: OVR_FIRE, corrosiveSpread: GREEN_DROP, iceShards: ICE_STREAK })) {
  FLYING[id] = { ...spec, life: 1, speed: 0, drag: 0, gravity: 0, ground: false, fadeOut: 0.85, priority: 0 };
}

// shatter: hard, flat, fast shards (no fog) + a few that lie on the ground a beat; dry white-cyan crack star
const SHARD_HARD: PSpec = { blend: 'alpha', additive: 0.7, life: [0.45, 0.7], size: [0.5, 0.9], speed: [11, 18], gravity: 9, drag: 1.6, sprite: SPRG.ice, spin: [6, 14], ramp: RAMP.ice, ramp0: [0.85, 1], ramp1: 0.8, intensity: [1.8, 2.4], alpha: 1, fadeOut: 0.4, ground: true, priority: 1 };
const SHARD_REST: PSpec = { blend: 'alpha', additive: 0.6, life: [1.3, 1.7], size: [0.35, 0.55], speed: [3, 6], gravity: 22, drag: 0.6, sprite: SPRG.ice, spin: [2, 5], ramp: RAMP.ice, ramp0: 0.9, ramp1: 0.85, intensity: [1.6, 2], alpha: 1, fadeOut: 0.3, ground: true, priority: 2 };
const CRACK_STAR: PSpec = { life: [0.1, 0.14], size: [1, 1], sizeEnd: 1.2, sprite: SPR.flare_cross, ramp: RAMP.ice, ramp0: 1, ramp1: 0.9, intensity: [2.6, 3], fadeIn: 0.01, fadeOut: 0.5, priority: 0 };
// flashFreeze: a frost shell snapping INWARD onto each body (ice statue), dense cold fog hugging the ground
const SNAP_IN: PSpec = { life: [0.16, 0.2], size: [0.35, 0.55], sprite: SPRG.ice, orient: Orient.Stretch, stretch: 0.05, ramp: RAMP.ice, ramp0: 0.95, ramp1: 0.8, intensity: [2.2, 2.8], fadeIn: 0.03, priority: 1 };
const ICE_SHELL: PSpec = { blend: 'alpha', additive: 0.45, life: [1.4, 1.7], size: [2.6, 2.6], sizeEnd: 0.55, sizePow: 0.12, sprite: SPR.hex_prism, ramp: RAMP.ice, ramp0: 0.9, ramp1: 0.82, intensity: [1.5, 1.7], tint: [0.55, 1.0, 1.15], alpha: [0.6, 0.7], fadeIn: 0.04, fadeOut: 0.35, priority: 1 };
const COLD_FOG: PSpec = { blend: 'alpha', additive: 0.15, life: [1.5, 2.1], size: [1.5, 2.3], sizeEnd: 1.7, speed: [0.6, 1.6], drag: 1.4, gravity: 0, sprite: SPRG.smoke, spin: [0.1, 0.4], ramp: RAMP.neutral, ramp0: 0.95, ramp1: 0.88, rampTex: 0.25, intensity: 1.15, tint: [0.62, 0.92, 1.05], alpha: [0.5, 0.65], fadeIn: 0.12, fadeOut: 0.5, priority: 1 };
// refraction: warm white-gold beams with spectral fringes (chain), star glints that twinkle on for ~1.5 s
const PRISM_STAR: PSpec = { life: [0.1, 0.14], size: [1, 1], sizeEnd: 1.3, sprite: SPR.star_6pt, ramp: RAMP.light, ramp0: 1, ramp1: 0.85, intensity: [2.4, 2.8], tint: [1.2, 1.05, 0.75], fadeIn: 0.01, fadeOut: 0.4, priority: 0 };
const GLINT: PSpec = { life: [0.9, 1.5], size: [0.35, 0.6], speed: [0.2, 0.7], gravity: -0.5, drag: 1, sprite: SPR.star_4pt, spin: [1, 3], ramp: RAMP.light, ramp0: 1, ramp1: 0.85, intensity: [3, 4.2], tint: [1.2, 1.05, 0.7], fadeIn: 0.06, fadeOut: 0.5, delay: [0, 0.4], priority: 2 };
const FRINGE_R: Partial<BoltStyle> = { width: 0.05, halo: [0.9, 0.15, 0.1], core: [1.6, 0.4, 0.3], outer: [0, 0, 0], outerWidth: 0, roughness: 0.004, forks: 0, forkLen: 0, rejitter: 10, segments: 3, arch: 0 };
const FRINGE_B: Partial<BoltStyle> = { width: 0.05, halo: [0.15, 0.3, 1.1], core: [0.4, 0.7, 1.8], outer: [0, 0, 0], outerWidth: 0, roughness: 0.004, forks: 0, forkLen: 0, rejitter: 10, segments: 3, arch: 0 };
// single-target marks (~1.5 s on the one enemy, re-emitted at its current position)
const LAVA_CRACK: PSpec = { life: [0.14, 0.2], size: [1.1, 1.4], sprite: SPR.lightning_flare, spin: [0, 0.5], ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.85, intensity: [2.6, 3.2], tint: [1.3, 0.7, 0.35], fadeIn: 0.02, priority: 2 };
const DRIP_EMBER: PSpec = { life: [0.4, 0.6], size: [0.1, 0.16], speed: [0.3, 1], gravity: 4, sprite: SPR.ember, ramp: RAMP.fire, ramp0: 0.95, ramp1: 0.6, intensity: [3, 4], priority: 3 };
const CRYSTAL_MARK: PSpec = { blend: 'alpha', additive: 0.8, life: [0.22, 0.3], size: [1.8, 2.0], sprite: SPR.hex_prism, ramp: RAMP.ice, ramp0: 0.9, ramp1: 0.85, intensity: [1.6, 2], tint: [0.75, 0.9, 1.3], alpha: 0.75, fadeIn: 0.03, priority: 2 };
const ARC_TICK: PSpec = { life: [0.08, 0.12], size: [0.9, 1.2], sprite: SPR.lightning_flare, spin: [0, 6], ramp: RAMP.lightning, ramp0: 1, ramp1: 0.85, intensity: [3, 3.6], priority: 2 };
const BLIGHT_RUNE: PSpec = { blend: 'alpha', additive: 0.55, life: [0.55, 0.65], size: [1.3, 1.5], speed: [0.3, 0.6], gravity: -1, sprite: SPRG.rune, ramp: RAMP.poison, ramp0: 0.75, ramp1: 0.6, intensity: [1.8, 2.2], tint: [0.55, 1.1, 0.2], alpha: 1, fadeIn: 0.08, fadeOut: 0.4, priority: 2 };
const BLIGHT_SEAL: PSpec = { ...BLIGHT_RUNE, priority: 0, tint: [0.76, 1.18, 0.25] };
const STEAM_TICK: PSpec = { blend: 'alpha', additive: 0.35, life: [0.8, 1.1], size: [0.8, 1.1], sizeEnd: 2.2, speed: [1, 2], drag: 1, gravity: -2.2, sprite: SPRG.smoke, spin: [0.2, 0.6], ramp: RAMP.neutral, ramp0: 0.97, ramp1: 0.9, intensity: 1.3, tint: [1.1, 0.95, 0.85], alpha: [0.75, 0.9], fadeIn: 0.06, fadeOut: 0.5, priority: 2 };
const SPIKE: SurfacePreset = {
  ramp: RAMP.earth, rampLo: 0.35, rampHi: 0.62, rampGain: 1.0, intensity: 1.0, alpha: 1, dark: 1, tint: [1.0, 0.85, 0.7],
  noiseA: [3, 3, 0, 0], chanA: 'cracks', noiseB: [6, 6, 0, 0], chanB: 'worley', mix: 0.4, erode: [-0.5, 0.1, 0.01, 0], fresnel: [1.5, 0.35, 0, 0], side: 'front',
};
const ICE_FACET: SurfacePreset = {
  ramp: RAMP.ice, rampLo: 0.23, rampHi: 0.85, rampGain: 1.24, intensity: 1.22, dark: 0.84, alpha: 0.94,
  solid: 0.8, heatV: [0.55, 1.3], tint: [0.56, 0.96, 1.28],
  noiseA: [1, 2, 0, 0], chanA: 'cracks', noiseB: [1, 1, 0, 0], chanB: 'worley', mix: 0.24,
  erode: [-0.2, 0.1, 0.01, 0], fresnel: [2.1, 0.73, 0, 0], side: 'front',
};

// the ward shatter is tinted per event: the specs share these mutable tints (read when the particles spawn)
const TA: [number, number, number] = [1, 1, 1], TB: [number, number, number] = [1, 1, 1], TM: [number, number, number] = [1, 1, 1];
const WARD_SHARD_A: PSpec = { blend: 'alpha', additive: 0.8, life: [0.6, 1.0], size: [0.45, 0.8], speed: [6, 12], gravity: 10, drag: 1.4, sprite: SPRG.ice, spin: [4, 12], ramp: RAMP.neutral, ramp0: 0.95, ramp1: 0.8, intensity: [2, 2.6], tint: TA, alpha: 1, fadeOut: 0.6, ground: true, priority: 0 };
const WARD_SHARD_B: PSpec = { ...WARD_SHARD_A, tint: TB };
const WARD_FLASH: PSpec = { ...flash(RAMP.neutral), tint: TM };
const WHITE_CORE = core(RAMP.neutral);
const BOLT_CORE = core(RAMP.lightning);

// 지면 윤곽은 원소의 움직임, 섬광은 피격 위치를 나타낸다.
const enum Shape { Ripple, Frost, Pull, Rupture, Star, Gust, Miasma }
interface Look { light: RGB; shape?: Shape; edge?: RGB; life?: number }
const LOOK: Record<string, Look> = {
  conductiveSurge: { light: [0.02, 0.32, 1], shape: Shape.Ripple, edge: [0.24, 1.24, 1.85], life: 0.7 },
  flashFreeze: { light: [0.04, 0.46, 0.8], shape: Shape.Frost, edge: [0.24, 1.15, 1.7], life: 1.05 },
  shatter: { light: [0.21, 0.56, 1], shape: Shape.Rupture, edge: [0.65, 1.2, 1.6], life: 0.34 },
  toxicDetonation: { light: [0.27, 0.84, 0.03], shape: Shape.Miasma, edge: [0.9, 1, 0.06], life: 1.15 },
  steamBurst: { light: [0.12, 0.43, 0.7], shape: Shape.Ripple, edge: [1.34, 0.84, 0.43] },
  purgingFlare: { light: [1, 0.63, 0.11], shape: Shape.Star, edge: [1.4, 1.15, 0.5] },
  gravitySlam: { light: [0.26, 0.04, 0.78], shape: Shape.Pull, edge: [0.61, 0.32, 1.5], life: 0.42 },
  overload: { light: [1.23, 0.18, 0.01], shape: Shape.Rupture, edge: [1.85, 0.75, 0.06], life: 0.46 },
  crystalConduct: { light: [0.28, 0.52, 1], shape: Shape.Frost, edge: [0.45, 0.9, 1.7] },
  thermalCrack: { light: [1, 0.39, 0.11], shape: Shape.Frost, edge: [1.6, 0.6, 0.08], life: 0.38 },
  crushingSpire: { light: [0.8, 0.46, 0.16] },
  mudRoot: { light: [0.54, 0.29, 0.1], shape: Shape.Rupture, edge: [0.81, 0.49, 0.17] },
  refraction: { light: [0.42, 0.65, 1], shape: Shape.Star, edge: [1.5, 0.77, 1.1] },
  curseDischarge: { light: [0.66, 0.05, 1], shape: Shape.Star, edge: [1.32, 0.15, 1.24] },
  wildfire: { light: [1, 0.35, 0.08] },
  windChill: { light: [0.33, 0.9, 1], shape: Shape.Gust, life: 0.4 },
  corrosiveSpread: { light: [0.42, 0.85, 0.12] },
  blight: { light: [0.35, 0.6, 0.04], shape: Shape.Miasma, edge: [0.55, 0.1, 0.58], life: 1.2 },
  magnetize: { light: [0.38, 0.25, 1], shape: Shape.Pull, edge: [0.23, 0.7, 1.52] },
  evaporate: { light: [0.16, 0.47, 0.78], shape: Shape.Ripple, edge: [1.1, 0.56, 0.22], life: 0.35 },
  wardBreak: { light: [0.6, 0.74, 1], shape: Shape.Rupture, edge: [0.48, 0.7, 1.4], life: 0.38 },
  barrierBreak: { light: [1, 0.66, 0.16], shape: Shape.Star, edge: [1.52, 0.92, 0.34], life: 0.48 },
};

function waveMark(sys: VfxSystem, look: Look, x: number, z: number, radius: number): void {
  if (look.shape === undefined) return;
  const d = sys.decals.alloc(look.shape === Shape.Miasma ? DecalType.Miasma : DecalType.Reaction);
  d.x = x; d.z = z; d.size(radius); d.cell = look.shape; d.seed = sys.rng.next() * 10;
  d.color = look.light; d.color2 = look.edge ?? look.light;
  if (look.shape === Shape.Miasma || look.shape === Shape.Pull) d.alpha = 0.72;
  d.spawn = sys.time; d.life = look.life ?? 0.56; d.fadeIn = 0.025; d.fadeOut = d.life * 0.62; d.commit();
}

// ---- signature layers (all kinds): a coloured cloud that holds its colour on bright daylight ground (alpha-blended,
// partly additive) + coloured wisps that keep rising from every detonated enemy for ~1.5 s, so the reaction still reads
// a beat after it fired (the player is usually looking elsewhere). Centre: scaled by count; each crowd enemy: smaller.
interface Sig { cloud: PSpec; after: PSpec; pillar: PSpec; dark: boolean; }
const sig = (c: readonly [number, number, number], dark = false, add = 0.45): Sig => ({
  dark,
  pillar: { life: [0.45, 0.6], size: [0.9, 1.1], sizeEnd: 0.6, sprite: SPR.glow_soft, ramp: RAMP.neutral, ramp0: 1, ramp1: 0.9, intensity: [1.6, 2],
    tint: [Math.max(0.35, c[0] * (dark ? 2.6 : 1.2)), Math.max(0.35, c[1] * (dark ? 2.6 : 1.2)), Math.max(0.35, c[2] * (dark ? 2.6 : 1.2))], fadeIn: 0.05, fadeOut: 0.4, priority: 1 },
  cloud: { blend: 'alpha', additive: dark ? 0.05 : add, life: [0.55, 0.85], size: [1.5, 2.0], sizeEnd: 1.7, sizePow: 0.6, speed: [0.6, 1.6], drag: 2.5, gravity: -0.6,
    sprite: SPRG.smoke, spin: [0.3, 0.8], ramp: RAMP.neutral, ramp0: dark ? 0.35 : 0.95, ramp1: dark ? 0.25 : 0.8, rampTex: 0.35, intensity: dark ? 1 : 1.25, tint: c,
    alpha: dark ? [0.7, 0.85] : [0.6, 0.75], fadeIn: 0.04, fadeOut: 0.45, priority: 1 },
  after: { blend: 'alpha', additive: dark ? 0.15 : 0.7, life: [1.1, 1.7], size: [0.45, 0.7], sizeEnd: 1.4, speed: [0.5, 1.2], drag: 1.2, gravity: -1.4,
    sprite: SPR.smoke_wisp, spin: [0.5, 1.5], ramp: RAMP.neutral, ramp0: dark ? 0.4 : 1, ramp1: dark ? 0.3 : 0.85, rampTex: 0.3, intensity: dark ? 1 : 1.6, tint: c,
    alpha: [0.75, 0.9], turb: 0.3, fadeIn: 0.1, fadeOut: 0.5, delay: [0, 0.25], priority: 2 },
});
const SIG: Record<string, Sig> = {
  toxicDetonation: sig([0.55, 1.0, 0.08]),
  purgingFlare: sig([1.35, 1.0, 0.3]),
  gravitySlam: sig([0.2, 0.12, 0.55], true), overload: sig([1.35, 0.45, 0.08]), mudRoot: sig([0.34, 0.22, 0.1], true),
  curseDischarge: sig([0.32, 0.06, 0.55], true),
  crystalConduct: sig([0.55, 0.75, 1.4]), thermalCrack: sig([1.35, 0.55, 0.15]), crushingSpire: sig([0.4, 0.27, 0.13], true),
  wildfire: sig([1.35, 0.4, 0.05]), windChill: sig([0.75, 1.0, 1.05]), corrosiveSpread: sig([0.45, 0.95, 0.1]),
  blight: sig([0.2, 0.3, 0.05], true), magnetize: sig([0.3, 0.2, 0.9], true),
};
// reaction glow on the bodies: every enemy the reaction went through glows in the reaction's colour for ~1.4 s (the
// "beat after" read). Palette index per kind, uploaded once into the enemy shader's uReactCol.
const GLOW: Array<[string, readonly [number, number, number]]> = [
  ['shatter', [0.75, 1.15, 2.0]], ['toxicDetonation', [0.8, 1.7, 0.1]], ['conductiveSurge', [0.45, 0.7, 2.0]], ['flashFreeze', [0.05, 1.35, 1.45]],
  ['steamBurst', [1.3, 1.3, 1.3]], ['purgingFlare', [2.0, 1.5, 0.4]], ['gravitySlam', [0.7, 0.4, 1.9]], ['overload', [2.0, 0.7, 0.15]],
  ['mudRoot', [0.95, 0.48, 0.12]], ['refraction', [2.0, 1.5, 0.45]], ['curseDischarge', [1.2, 0.25, 1.9]], ['wardBreak', [1.6, 1.6, 1.6]],
  ['crystalConduct', [0.8, 1.0, 2.0]], ['thermalCrack', [2.0, 0.8, 0.25]], ['crushingSpire', [1.1, 0.6, 0.2]], ['wildfire', [2.0, 0.6, 0.1]],
  ['windChill', [1.0, 1.5, 1.6]], ['corrosiveSpread', [0.7, 1.5, 0.15]], ['blight', [0.6, 1.0, 0.2]], ['magnetize', [0.7, 0.5, 1.9]],
  ['barrierBreak', [2.0, 1.7, 0.7]], ['evaporate', [1.9, 1.1, 0.6]],
];
const GLOW_IDX: Record<string, number> = {};
GLOW.forEach(([k, c], i) => { if (i < REACT_COLS) { GLOW_IDX[k] = i; REACT_GLOW.palette[i].set(c[0], c[1], c[2]); } });
function glowEnemy(id: number, idx: number, t: number): void { const k = id & 8191; REACT_GLOW.t[k] = t; REACT_GLOW.col[k] = idx; }

/** burst scale from the number of enemies the reaction affected: 1 → 1, 4 → 2, 8 → 2.5, 14 → ~2.9 */
const scaleOf = (count: number): number => 1 + 0.5 * Math.log2(Math.max(1, count));

// ---- capped ground marks ------------------------------------------------------------------------------------------
const MARK_LIFE = 3.5;
const enum Mark { Scorch, Frost, Mud, Cracks }
const CRACK_GRAV: RGB = [0.6, 0.5, 1.3];
function groundMark(sys: VfxSystem, id: string, kind: Mark, x: number, z: number, r: number, crackRamp: number = RAMP.gravity, crackCol: RGB = CRACK_GRAV): void {
  // never stack two marks: refresh nothing if one alive overlaps; otherwise take a free (expired) slot or skip
  let slot;
  for (const m of sys.reactionMarks) {
    if (sys.time >= m.until) { slot ??= m; continue; }
    if (Math.hypot(x - m.x, z - m.z) < (r + m.radius) * 0.6) return;
  }
  if (!slot) return;
  slot.id = id; slot.x = x; slot.z = z; slot.radius = r;
  slot.until = sys.time + (kind === Mark.Cracks ? 1.6 : MARK_LIFE);
  const rot = sys.rng.next() * TAU, seed = sys.rng.next() * 10;
  if (kind === Mark.Scorch) {
    const d = sys.decals.alloc(DecalType.Scorch); d.x = x; d.z = z; d.size(r); d.rot = rot; d.seed = seed;
    d.color = [0.035, 0.022, 0.015]; d.color2 = [1.2, 0.4, 0.06]; d.p0 = 1; d.alpha = 0.85;
    d.spawn = sys.time; d.life = MARK_LIFE; d.fadeIn = 0.05; d.fadeOut = 1.2; d.commit();
  } else if (kind === Mark.Frost) {
    const d = sys.decals.alloc(DecalType.Frost); d.x = x; d.z = z; d.size(r); d.rot = rot; d.seed = seed;
    d.color = [0.5, 0.65, 0.8]; d.color2 = [0.4, 0.7, 1.0]; d.p0 = 0.78; d.alpha = 0.9;
    d.spawn = sys.time; d.life = MARK_LIFE; d.fadeIn = 0.08; d.fadeOut = 1.2; d.commit();
  } else if (kind === Mark.Mud) {
    const d = sys.decals.alloc(DecalType.Wet); d.x = x; d.z = z; d.size(r * 1.12); d.rot = rot; d.seed = seed;
    d.color = [0.07, 0.045, 0.02]; d.color2 = [0.08, 0.06, 0.04]; d.p0 = 2.0;
    d.alpha = 1; d.spawn = sys.time; d.life = MARK_LIFE; d.fadeIn = 0.06; d.fadeOut = 1.2; d.commit();
  } else {
    const d = sys.decals.alloc(DecalType.Cracks); d.x = x; d.z = z; d.size(r); d.rot = rot; d.seed = seed; d.cell = crackRamp;
    d.color = crackCol; d.p0 = 1; d.alpha = 1; d.spawn = sys.time; d.life = 1.6; d.fadeIn = 0.02; d.fadeOut = 1.0; d.commit();
  }
}

function ring(sys: VfxSystem, x: number, z: number, r: number, c: RGB, k: number, life = 0.4, th = 0.12): void {
  const sh = sys.decals.alloc(DecalType.Shock); sh.x = x; sh.z = z; sh.size(r); sh.color = [c[0] * k, c[1] * k, c[2] * k];
  sh.p2 = 0.15; sh.p3 = th; sh.spawn = sys.time; sh.life = life; sh.alpha = 1; sh.commit();
}
function glow(sys: VfxSystem, x: number, z: number, r: number, c: RGB, a: number, life = 0.35): void {
  const g = sys.decals.alloc(DecalType.Glow); g.x = x; g.z = z; g.size(r); g.color = [c[0], c[1], c[2]]; g.alpha = a;
  g.spawn = sys.time; g.life = life; g.fadeOut = 0.7; g.commit();
}

// ---- the burst ----------------------------------------------------------------------------------------------------
const MAXT = MAX_LINKS;
const targetWave = new ReactionWave();
const candI = new Int32Array(256), candD = new Float32Array(256);

export class ReactionBurst extends OneShotVisual {
  kind = ''; count = 1;
  wardA: readonly [number, number, number] = [1, 1, 1]; wardB: readonly [number, number, number] = [1, 1, 1];
  readonly tp = new Float32Array(MAXT * 4);   // x, y, z, delay
  readonly tid = new Int32Array(MAXT);
  nt = 0; private popped = 0; private S = 1; private gy = 0;
  // single-target mark (~1.5 s on the one enemy): kind index into MARK_KINDS, emission accumulator, crushingSpire spike
  private mk = -1; private macc = 0; private spike: MeshFx | null = null;
  private readonly pieces: MeshFx[] = [];

  private startPieces(): void {
    this.pieces.length = 0;
    const k = this.kind, sys = this.sys;
    const earth = k === 'mudRoot' || k === 'gravitySlam';
    if (!earth && k !== 'flashFreeze' && k !== 'crystalConduct' && k !== 'thermalCrack' && k !== 'shatter') return;
    const count = Math.min(reactionQuality(sys.engine.q.combatDetail).pieces, this.count > 1 ? 6 : 4);
    const geo = earth ? Geo.crag(1) : Geo.shard(0.27, 6, 0.3);
    for (let i = 0; i < count && sys.meshes.used < sys.meshes.budget; i++) {
      if (i > 0 && !sys.budget.allow(2)) break;
      const f = this.mesh(geo, earth ? SPIKE : ICE_FACET, 'alpha', 1);
      this.pieces.push(f);
    }
    this.movePieces();
  }

  private movePieces(): void {
    const k = this.kind, a = this.age;
    const broken = k === 'shatter' || k === 'thermalCrack', pull = k === 'gravitySlam';
    const mud = k === 'mudRoot';
    const fade = 1 - smooth01((a - 0.33) / 0.26);
    for (let i = 0; i < this.pieces.length; i++) {
      const f = this.pieces[i], m = f.mesh;
      const angle = this.seed * TAU + i * TAU / this.pieces.length;
      const w = 0.5 + 0.5 * Math.sin(3.7 * i + 2.1 * this.seed);
      f.alpha = 0.94 * fade;
      if (broken || pull) {
        // 파편은 포물선을 그리며 흩어지고 중력에 들린 돌은 중심으로 떨어진다.
        const t = smooth01(a / 0.38);
        const r = pull ? (2.5 + 1.2 * w) * (1 - t) : 0.48 + a * (5.6 + w * 3.4);
        const h = pull ? (1.5 + w) * (1 - t) : 1.24 + (2.1 + 3.2 * w) * a - 13 * a * a;
        const spin = angle + (pull ? t * 0.88 : 0);
        m.position.set(this.x + r * Math.sin(spin), this.gy + Math.max(0.06, h), this.z + r * Math.cos(spin));
        m.rotation.set(0.5 + a * 9, spin, a * (5 + w * 6));
        const size = (pull ? 0.32 : 0.96) * (0.8 + w * 0.5) * fade;
        m.scale.set(size, size, size * (pull ? 1 : 1.32));
      } else {
        const rise = smooth01((a - i * 0.012) / 0.13) * fade;
        const r = mud ? 1.2 : 0.88, h = (mud ? 1.15 : 2.2) * (0.74 + w * 0.53);
        m.position.set(this.x + r * Math.sin(angle), this.gy + (mud ? -0.09 : 0.14 * h * rise), this.z + r * Math.cos(angle));
        m.rotation.set(mud ? -0.25 : -1.08, angle, w * 0.4, 'YXZ');
        m.rotation.reorder('XYZ');
        if (mud) m.scale.set(0.63, h * rise, 0.63);
        else m.scale.set(1.05, 1.05, h * rise);
      }
    }
    if (fade === 0) {
      for (const f of this.pieces) f.release();
      this.pieces.length = 0;
    }
  }

  /** pick the nearest (count − 1) enemies inside the radius (they went off with the struck one) */
  struck = -1;
  gather(sys: VfxSystem, targets?: readonly number[]): void {
    this.nt = 0; this.struck = -1;
    if (targets?.length) {
      this.struck = targets[0];
      targetWave.targets(targets, this.x, this.z);
      this.nt = targetWave.count;
      for (let k = 0; k < this.nt; k++) {
        const j = targetWave.offsets[k], o = k * 4;
        this.tid[k] = targets[j];
        this.tp[o] = targets[j + 1]; this.tp[o + 1] = targets[j + 2]; this.tp[o + 2] = targets[j + 3];
        this.tp[o + 3] = 0.03 + targetWave.delays[k];
      }
      return;
    }
    const e = sys.enemies; const want = Math.min(MAXT, this.count - 1);
    if (e) { let bd = 1.6; for (let i = 0; i < e.count; i++) { if (e.state[i] === 2) continue; const d = Math.hypot(e.x[i] - this.x, e.z[i] - this.z); if (d < bd) { bd = d; this.struck = e.id[i]; } } }
    if (!e || want <= 0) return;
    const R = Math.max(2, this.radius) * 1.2;
    let n = 0;
    for (let i = 0; i < e.count && n < 256; i++) {
      if (e.state[i] === 2) continue;
      const dx = e.x[i] - this.x, dz = e.z[i] - this.z, d = Math.hypot(dx, dz);
      if (d < 0.3 || d > R) continue;
      candI[n] = i; candD[n] = d; n++;
    }
    for (let k = 0; k < want && k < n; k++) {
      let b = k; for (let j = k + 1; j < n; j++) if (candD[j] < candD[b]) b = j;
      const ti = candI[b], td = candD[b]; candI[b] = candI[k]; candD[b] = candD[k]; candI[k] = ti; candD[k] = td;
      this.tid[this.nt] = e.id[ti];
      const o = this.nt++ * 4;
      this.tp[o] = e.x[ti]; this.tp[o + 1] = e.y[ti] + Math.max(1.5, e.radius[ti] * 2.8); this.tp[o + 2] = e.z[ti]; this.tp[o + 3] = 0.03 + td * 0.022;
    }
  }

  protected onStart(): void {
    const sys = this.sys, em = this.em, S = (this.S = scaleOf(this.count)), R = Math.max(1, this.radius), k = this.kind;
    const x = this.x, z = this.z, gy = (this.gy = sys.ground(x, z)), y = Math.max(this.y + 0.6, gy + 1.8);   // above the crowd's heads
    this.popped = 0;
    this.duration = 0.5 + (this.nt ? this.tp[(this.nt - 1) * 4 + 3] : 0) + 0.1;
    const look = LOOK[k], P = sys.particles;
    this.mk = this.count <= 1 && MARK_KINDS.includes(k) && markSlot(sys) ? MARK_KINDS.indexOf(k) : -1;
    this.macc = 0; this.spike = null;
    em.reset(); em.groundY = gy; em.at(x, y, z);
    // the crowd's reach: the ring and the light cover the furthest detonated enemy
    let reach = Math.max(1.8, R * 0.7);
    for (let i = 0; i < this.nt; i++) reach = Math.max(reach, Math.hypot(this.tp[i * 4] - x, this.tp[i * 4 + 2] - z) + 1);
    if (k === 'conductiveSurge' && this.nt === 0) reach = 3.2;
    waveMark(sys, look, x, z, k === 'barrierBreak' || k === 'wardBreak' ? 4.6 : reach * 1.08);
    this.startPieces();
    sys.lights.pulse(x, gy + 1.2, z, look.light[0], look.light[1], look.light[2], 6 + 4 * S, reach * 1.26 + 2, 0.01, 0.04, 0.21, 2);
    const detail = sys.engine.q.combatDetail;
    switch (k) {
      case 'shatter': {
        // hard outward shards, a dry crack star, ice-white cracks on the ground — no glow dome, no fog
        em.size = Math.min(4.2, 2.6 * Math.sqrt(S)); P.point(CRACK_STAR, 1, em); em.size = 1;
        P.ring(SHARD_HARD, 20 + 6 * S, em, 0.4, 1, 0.12, 0, 0.3); P.sphere(SHARD_REST, 6 + 2 * S, em, 0.4, 0.2);
        groundMark(sys, k, Mark.Cracks, x, z, Math.min(5, R * 0.6 + S * 0.6), RAMP.ice, [0.9, 1.3, 1.8]);
        break;
      }
      case 'toxicDetonation': {
        em.size = Math.min(3.05, 2.55 * Math.sqrt(S)); P.point(TOX_BLOOM, 1, em); em.size = Math.min(3.25, 2.35 * Math.sqrt(S)); P.point(TOX_FLASH, 1, em);
        em.size = 1; P.sphere(TOX_BLOB, 10 + 4 * S, em, 0.3, 0.5); P.sphere(TOX_SMOKE, 3 + 2 * S, em, R * 0.3, 0.2);
        em.at(x, gy + 0.3, z); P.ring(GREEN_DROP, 9 + 4 * S, em, reach * 0.48, 1, 0.65);
        break;
      }
      case 'conductiveSurge': {
        em.size = Math.min(4.5, 3.4 * Math.sqrt(S)); P.point(SURGE_FLASH, 1, em); em.size = 1; P.sphere(SURGE_SPARK, 10 + 3 * S, em, 0.2, 0.3);
        // 단독 방전일 때만 물 위로 잔가지를 펼친다.
        const n = this.nt ? 0 : reactionQuality(detail).soloArcs;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + this.rng.next() * 0.66, r1 = reach * (0.62 + 0.35 * this.rng.next());
          const x1 = x + Math.cos(a) * r1, z1 = z + Math.sin(a) * r1;
          sys.boltFromPool().strike(x, gy + 0.68, z, x1, sys.ground(x1, z1) + 0.16, z1, sys.time, 0.28, this.rng.next() * 100, surgeStyle(sys, i), 0);
        }
        em.at(x, gy + 0.15, z); P.ring(SURGE_SPRAY, 14, em, 0.62, 1, 0.85);
        break;
      }
      case 'flashFreeze': {
        // a frost shell snaps inward onto the struck body (ice statue) + a dense cold fog rolls over the ground
        em.size = 1; P.ring(SNAP_IN, 16, em, 2.2, -1, 0, 0, 0.2); P.point(ICE_SHELL, 1, em);
        em.at(x, gy + 0.35, z); em.size = 0.82; P.disc(COLD_FOG, 3 + S, em, reach * 0.7, 0.6);
        groundMark(sys, k, Mark.Frost, x, z, Math.min(5, R * 0.75 + S * 0.5));
        break;
      }
      case 'steamBurst': {
        em.size = 3; P.point(STEAM_HOT, 1, em);
        if (sys.engine.q.distortion) this.haze(x, gy + 1.2, z, reach, 2.8, 0.008);
        em.at(x, gy + 0.6, z); em.vy = 1.6; em.size = 1.25; P.disc(STEAM, 5 + 3 * S, em, reach * 0.38, 0.6);
        P.ring(SURGE_SPRAY, 10 + 2 * S, em, 0.8, 1, 0.55);
        break;
      }
      case 'purgingFlare': {
        em.size = Math.min(4.5, 3.7 * Math.sqrt(S)); P.point(GOLD_FLASH, 1, em); em.size = 1.8; P.point(GOLD_CORE, 1, em);
        em.at(x, gy + 0.2, z); em.size = 1; P.disc(GOLD_RISE, 10 + 4 * S, em, 0.6); P.disc(DARK_WISP, 3 + S, em, 0.6);
        em.size = 1 + 0.15 * S; P.line(GOLD_PILLAR, 12, em, x, gy + 9, z);
        glow(sys, x, z, R * 0.8, [1.0, 0.8, 0.3], 0.9, 0.45);
        break;
      }
      case 'gravitySlam': {
        em.size = Math.min(4.5, 3.4 * Math.sqrt(S)); P.point(GRAV_FLASH, 1, em);
        em.at(x, gy + 0.2, z); em.size = 1; P.ring(DUST, 8 + 3 * S, em, 0.6, 1, 0.1); P.sphere(ROCK, 6 + 2 * S, em, 0.3, 0.6);
        if (sys.engine.q.distortion) this.lens(x, gy + 0.5, z, reach * 0.65, 0.016, 0.64, 1);
        groundMark(sys, k, Mark.Cracks, x, z, Math.min(5, R * 0.7 + S * 0.5));
        if (sys.budget.allow(1)) sys.screen.shock(x, gy + 0.1, z, reach * 1.2, 0.05, 0.45);
        break;
      }
      case 'overload': {
        em.size = Math.min(4.5, 4.1 * Math.sqrt(S)); P.point(OVR_FLASH, 1, em); em.size = 1;
        P.sphere(OVR_FIRE, 6 + 2 * S, em, 0.3, 0.3); P.sphere(OVR_SPARK, 14 + 4 * S, em, 0.2, 0.3);
        const n = reactionQuality(detail).soloArcs;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + this.rng.next(), r1 = R * (0.5 + 0.4 * this.rng.next());
          const x1 = x + Math.cos(a) * r1, z1 = z + Math.sin(a) * r1;
          sys.boltFromPool().strike(x, y, z, x1, sys.ground(x1, z1) + 0.1, z1, sys.time, 0.28, this.rng.next() * 100, detail || !sys.budget.allow(2) ? OVR_LOW : OVR_ARC, 0);
        }
        groundMark(sys, k, Mark.Scorch, x, z, Math.min(4, R * 0.5 + S * 0.4));
        break;
      }
      case 'mudRoot': {
        em.at(x, gy + 0.1, z); em.size = 2.8 + 0.5 * S; P.point(MUD_CROWN, 1, em); em.size = 1;
        P.ring(MUD, 18 + 6 * S, em, 0.4, 1, 0.9); P.ring(DUST, 3 + S, em, 0.5, 1, 0.1);
        groundMark(sys, k, Mark.Mud, x, z, Math.min(5.5, reach * 0.8 + 0.5));
        break;
      }
      case 'refraction': {
        // a warm white-gold star with spectral streaks; the straight beams come from the `chain` event; glints linger
        em.size = Math.min(4, 2.8 * Math.sqrt(S)); P.point(PRISM_STAR, 1, em); em.size = 1;
        for (let i = 0; i < PRISM_STREAKS.length; i++) P.sphere(PRISM_STREAKS[i], 2 + Math.round(S * 0.5), em, 0.2, 0.1);
        P.sphere(GLINT, 6, em, 0.8, 0.2);
        break;
      }
      case 'curseDischarge': {
        em.size = Math.min(4.5, 3.7 * Math.sqrt(S)); P.point(CURSE_FLASH, 1, em); em.size = 1.6; P.point(CURSE_CORE, 1, em); em.size = 1;
        P.sphere(CURSE_SPARK, 10 + 3 * S, em, 0.2, 0.2); P.sphere(DARK_WISP, 3 + S, em, 0.4, 0.3);
        P.orbit(DARK_WISP, 6, em, 0.8, 1.75, [3, 5], [-1, -0.4], [0.5, 1.4], 0, 0.6);
        for (let i = 0; i < 3 && !this.nt && !detail && sys.budget.allow(2); i++) {
          const a = (i / 3) * TAU + this.rng.next(), r1 = 1.5 + this.rng.next() * 1.5;
          const x1 = x + Math.cos(a) * r1, z1 = z + Math.sin(a) * r1;
          sys.boltFromPool().strike(x, y + 0.3, z, x1, sys.ground(x1, z1) + 0.1, z1, sys.time, 0.2, this.rng.next() * 100, CURSE_BOLT, 2);
        }
        break;
      }
      case 'wardBreak': case 'barrierBreak': {
        const A = this.wardA, B = this.wardB;
        for (let c = 0; c < 3; c++) { TA[c] = A[c]; TB[c] = B[c]; TM[c] = (A[c] + B[c]) * 0.5; }
        const ward = k === 'wardBreak', shards = detail === 'very-low' ? 6 : detail ? 10 : 16;
        em.size = 4; P.point(WARD_FLASH, 1, em); em.size = 2; P.point(WHITE_CORE, 1, em); em.size = 1.3;
        if (ward) {
          P.sphere(WARD_SHARD_A, shards, em, 1.4, 0.38);
          P.sphere(WARD_SHARD_B, shards, em, 1.4, 0.38);
        } else {
          P.ring(WARD_SHARD_A, shards, em, 1.18, 1, 0.14);
          P.ring(WARD_SHARD_B, shards, em, 1.18, 1, 0.32);
          em.size = 1; P.disc(GOLD_RISE, 7, em, 1.2);
        }
        glow(sys, x, z, 3.4, TM, 0.38, 0.36);
        if (sys.budget.allow(1)) sys.screen.shock(x, gy + 0.6, z, 5, 0.06, 0.45);
        sys.feedback.shake(0.22);
        break;
      }
      // ---- small bespoke pops (single-target modifiers and spreads; the `chain` links carry the spreads)
      case 'crystalConduct': {
        // the frozen enemy turns into a conductor: a crystal star + short bolts snapping out of it to the ground
        em.size = 3; P.point(ICE_FLASH, 1, em); em.size = 2.8; P.point(BOLT_CORE, 1, em); em.size = 1; P.sphere(SURGE_SPARK, 12, em, 0.2, 0.3);
        P.sphere(ICE_SHARD, 8, em, 0.3, 0.4);
        const n = Math.min(4, reactionQuality(detail).soloArcs);
        for (let i = 0; i < n; i++) {
          const a = (i / n) * TAU + this.rng.next() * 0.6, r1 = 1.6 + this.rng.next() * 0.8, x1 = x + Math.cos(a) * r1, z1 = z + Math.sin(a) * r1;
          sys.boltFromPool().strike(x, y, z, x1, sys.ground(x1, z1) + 0.1, z1, sys.time, 0.26, this.rng.next() * 100, surgeStyle(sys, i), 0);
        }
        break;
      }
      case 'thermalCrack': {
        // ice cracked by heat: an orange-white flash, ice shards bursting out, a puff of steam
        em.size = 3.2; P.point(FIRE_FLASH, 1, em); em.size = 2; P.point(ICE_CORE, 1, em); em.size = 1;
        P.sphere(ICE_SHARD, 14, em, 0.3, 0.45); P.sphere(FIRE_SPARK, 10, em, 0.2, 0.3); em.size = 1.3; P.disc(STEAM, 3, em, 0.5, 0.4); em.size = 1;
        break;
      }
      case 'crushingSpire': {
        // the pulled enemy is crushed by the earth: rocks thrown up high, a dust ring, cracks
        em.at(x, gy + 0.2, z); em.size = 1.4; P.sphere(ROCK, 18, em, 0.4, 1.6); em.size = 1.2; P.ring(DUST, 8, em, 0.5, 1, 0.1); em.size = 1;
        ring(sys, x, z, 2.6, [0.85, 0.6, 0.3], 1.8, 0.35, 0.2);
        groundMark(sys, k, Mark.Cracks, x, z, 2.2);
        break;
      }
      case 'wildfire': {
        em.size = 2.8; P.point(FIRE_FLASH, 1, em); em.size = 1;
        P.orbit(EMBER_SWIRL, 14, em, 0.4, 1.6, [4, 7], [1.5, 2.5], [1, 2.5], 0, 1.2); P.sphere(OVR_FIRE, 4, em, 0.3, 0.6);
        break;
      }
      case 'windChill': {
        em.size = 2.6; P.point(ICE_FLASH, 1, em); em.size = 1; P.sphere(WIND_STREAK, 8, em, 0.3, 0); P.sphere(SNOW, 8, em, 0.4, 0.2);
        P.orbit(SNOW, 12, em, 0.4, 1.65, [6, 9], [-1, -0.2], [0.5, 1.7], 0, 0.6);
        break;
      }
      case 'corrosiveSpread': {
        em.size = 2.6; P.point(TOX_FLASH, 1, em); em.size = 1; P.sphere(GREEN_DROP, 14, em, 0.3, 0.6);
        em.at(x, gy + 0.2, z); P.ring(SURGE_SPRAY, 10, em, 0.55, 1, 0.6);
        break;
      }
      case 'blight': {
        em.size = 2.6; P.point(TOX_FLASH, 1, em); em.size = 1; P.sphere(DARK_WISP, 4, em, 0.4, 0.3); P.sphere(TOX_SMOKE, 2, em, 0.4, 0.2);
        em.at(x, y + 0.95, z); em.size = 1.4; P.point(BLIGHT_SEAL, 1, em);
        break;
      }
      case 'evaporate': {
        // 열기 뒤로 흰 김이 가늘게 솟아오른다.
        if (sys.engine.q.distortion && this.mk >= 0) this.haze(x, gy + 1.5, z, 1.9, 2.7, 0.006);
        em.size = 2.8; P.point(STEAM_HOT, 1, em); em.size = 1; P.sphere(FIRE_SPARK, 8, em, 0.2, 0.3);
        em.at(x, gy + 0.55, z); em.vy = 2.7; em.size = 1.16; P.disc(STEAM, 6, em, 0.42, 0.35);
        P.ring(SURGE_SPRAY, 6, em, 0.56, 1, 0.4);
        break;
      }
      case 'magnetize': {
        em.size = 2.8; P.point(MAG_FLASH, 1, em); em.size = 1; P.ring(SURGE_SPARK, 10, em, 1.2, -0.6, 0.2);
        em.at(x, gy + 0.3, z); P.ring(SURGE_SPARK, 14, em, reach * 0.74, -1, 0.15);
        break;
      }
      default: {
        em.size = 2.8; P.point(WARD_FLASH, 1, em); em.size = 1; P.sphere(SURGE_SPARK, 8, em, 0.2, 0.3);
      }
    }
    const gi = GLOW_IDX[k];
    if (gi !== undefined) {
      if (this.struck >= 0) glowEnemy(this.struck, gi, sys.time);
      for (let i = 0; i < this.nt; i++) glowEnemy(this.tid[i], gi, sys.time + this.tp[i * 4 + 3]);
    }
    // signature: coloured cloud over the struck enemy + wisps that linger (count-scaled at the centre)
    const sg = SIG[k];
    if (sg) {
      em.reset(); em.groundY = gy; em.at(x, gy + 1.3, z);
      em.size = Math.min(1.22, 0.78 + 0.13 * S); P.sphere(sg.cloud, detail ? 2 : 2 + Math.round(S), em, 0.46, 0.3);
      em.size = 1; P.sphere(sg.after, 2 + Math.round(S), em, 0.6, 0.2);
      // single-target modifiers (no crowd): a short coloured column over the one enemy + more lingering wisps, so a
      // reaction that carries no burst damage still has its own clear cue
      if (this.count <= 1 && !detail && this.mk < 0) {
        em.at(x, gy + 0.3, z); em.size = 0.85; P.line(sg.pillar, 4, em, x, gy + 3.2, z);
      }
    }
    // single-target modifiers: a mark that stays ~1.5 s on that one enemy, so a glance later still finds it
    if (this.mk >= 0) {
      this.duration = Math.max(this.duration, MARK_LIFE_S + 0.1);
      if (k === 'crushingSpire') {
        const sp = this.spike = this.mesh(Geo.crag(0), SPIKE, 'alpha', 1);
        sp.mesh.position.set(x, gy - 0.1, z); sp.mesh.rotation.set((this.rng.next() - 0.5) * 0.3, 0, (this.rng.next() - 0.5) * 0.3); sp.mesh.scale.set(0.01, 0.01, 0.01);
      }
    }
    // emphasis for a pack going off (VFX only, budgeted)
    if (this.count >= 5 && k !== 'gravitySlam' && sys.budget.allow(1)) sys.screen.shock(x, gy + 0.2, z, reach * 1.3, Math.min(0.045, 0.02 + 0.002 * this.count), 0.45);
    if (this.count >= 6) sys.feedback.shake(Math.min(0.32, 0.08 + 0.016 * this.count));
    if (this.count >= 9) sys.feedback.flash(look.light[0], look.light[1], look.light[2], Math.min(0.12, 0.03 + 0.006 * this.count));
  }

  protected override onTick(dt: number): void {
    const sys = this.sys, P = sys.particles, em = this.em, k = this.kind;
    if (this.pieces.length) this.movePieces();
    if (this.mk >= 0 && this.age < MARK_LIFE_S) this.markTick(dt);
    // 대상의 발광과 실제 연결은 모두 유지하고, 추가로 튀는 입자만 가까운 순서대로 제한한다.
    const quality = reactionQuality(sys.engine.q.combatDetail);
    while (this.popped < this.nt && this.popped < quality.pops && this.age >= this.tp[this.popped * 4 + 3]) {
      const o = this.popped++ * 4, x = this.tp[o], y = this.tp[o + 1], z = this.tp[o + 2], gy = sys.ground(x, z);
      em.reset(); em.groundY = gy; em.at(x, y, z);
      switch (k) {
        case 'shatter': em.size = 1.8; P.point(CRACK_STAR, 1, em); em.size = 1; P.ring(SHARD_HARD, 8, em, 0.3, 1, 0.15, 0, 0.3); P.sphere(SHARD_REST, 2, em, 0.3, 0.2); break;
        case 'toxicDetonation': em.size = 1.42; P.point(TOX_BLOOM, 1, em); em.size = 1; P.sphere(TOX_BLOB, 4, em, 0.2, 0.5); P.sphere(TOX_SMOKE, 1, em, 0.2, 0.2); break;
        case 'conductiveSurge':
          em.size = 1.7; P.point(SURGE_FLASH, 1, em); em.size = 1; P.sphere(SURGE_SPARK, 4, em, 0.15, 0.3);
          if (this.popped <= quality.splashes && sys.budget.allow(2)) {
            em.at(x, gy + 0.1, z); P.ring(SURGE_SPRAY, 5, em, 0.25, 1, 0.65);
            waveMark(sys, LOOK.conductiveSurge, x, z, 1.16);
          }
          break;
        case 'flashFreeze': em.at(x, y - 0.4, z); em.size = 0.82; P.ring(SNAP_IN, 6, em, 1.4, -1, 0, 0, 0.2); P.point(ICE_SHELL, 1, em); em.at(x, gy + 0.35, z); em.size = 0.77; P.disc(COLD_FOG, 1, em, 0.6, 0.6); break;
        case 'steamBurst': em.at(x, gy + 1.2, z); em.size = 1.7; P.disc(STEAM, 3, em, 0.4, 0.5); break;
        case 'purgingFlare': em.size = 2.2; P.point(GOLD_FLASH, 1, em); em.at(x, gy + 0.2, z); em.size = 1; P.disc(GOLD_RISE, 5, em, 0.3); P.disc(DARK_WISP, 1, em, 0.3); em.size = 0.7; P.line(GOLD_PILLAR, 5, em, x, gy + 4.5, z); break;
        case 'gravitySlam': em.at(x, gy + 0.2, z); em.size = 0.7; P.ring(DUST, 4, em, 0.4, 1, 0.1); if (sys.engine.q.combatDetail !== 'very-low') ring(sys, x, z, 1.02, [0.27, 0.13, 0.95], 0.85, 0.24, 0.08); break;
        case 'overload': em.size = 2.5; P.point(OVR_FLASH, 1, em); em.size = 1; P.sphere(OVR_SPARK, 7, em, 0.2, 0.3); break;
        case 'mudRoot': em.at(x, gy + 0.1, z); em.size = 1.8; P.point(MUD_CROWN, 1, em); em.size = 1; P.ring(MUD, 6, em, 0.3, 1, 0.9); break;
        case 'refraction': em.size = 1.7; P.point(PRISM_STAR, 1, em); em.size = 1; P.sphere(GLINT, 3, em, 0.5, 0.2); break;
        case 'curseDischarge': em.size = 2.4; P.point(CURSE_FLASH, 1, em); em.size = 1; P.sphere(CURSE_SPARK, 5, em, 0.2, 0.2); break;
        case 'wildfire': em.size = 1.6; P.point(FIRE_FLASH, 1, em); em.size = 0.7; P.sphere(OVR_FIRE, 4, em, 0.2, 0.4); break;
        case 'corrosiveSpread': em.size = 1.5; P.point(TOX_FLASH, 1, em); em.size = 1; P.sphere(GREEN_DROP, 6, em, 0.32, 0.5); break;
        case 'magnetize': em.size = 1.45; P.point(MAG_FLASH, 1, em); em.size = 1; P.ring(SURGE_SPARK, 4, em, 0.6, -1, 0.1); break;
        default: em.size = 1.2; P.point(WARD_FLASH, 1, em);
      }
      const sg = SIG[k];
      if (sg && this.popped <= quality.clouds) {
        em.at(x, gy + 1.2, z); em.size = 0.68; P.point(sg.cloud, 1, em); P.sphere(sg.after, 1, em, 0.4, 0.2);
      }
    }
  }
  /** single-target mark: re-emitted at the struck enemy's current position for MARK_LIFE_S */
  private markTick(dt: number): void {
    const self = this;
    const sys = self.sys, e = sys.enemies, P = sys.particles, em = self.em;
    // follow the struck enemy (by id); fall back to where it was struck
    let x = self.x, z = self.z, top = 1.4;
    if (e && self.struck >= 0) for (let i = 0; i < e.count; i++) if (e.id[i] === self.struck) { x = e.x[i]; z = e.z[i]; top = Math.max(1.1, e.radius[i] * 2.4); break; }
    const gy = sys.ground(x, z), a = self.age, fade = 1 - smooth01((a - (MARK_LIFE_S - 0.4)) / 0.4);
    if (self.spike) {
      const up = Math.min(1, a / 0.1), sink = smooth01((a - (MARK_LIFE_S - 0.35)) / 0.35);
      self.spike.mesh.position.set(x, gy - 0.1 - sink * 2.2, z); self.spike.mesh.scale.set(0.5, 2.6 * up, 0.5); self.spike.alpha = 1 - sink * 0.5;
      return;
    }
    self.macc += MARK_RATE[self.mk] * dt * fade;
    while (self.macc >= 1) {
      self.macc -= 1;
      em.reset(); em.groundY = gy; em.at(x, gy + top * 0.6, z);
      switch (self.mk) {
        case 0: em.size = 1; P.point(LAVA_CRACK, 1, em); if (sys.rng.next() < 0.4) P.sphere(DRIP_EMBER, 1, em, 0.4, 0); break;   // thermalCrack: cracked-armour glow
        case 1: P.point(CRYSTAL_MARK, 1, em); if (sys.rng.next() < 0.6) { em.at(x, gy + top * (0.4 + 0.5 * sys.rng.next()), z); P.point(ARC_TICK, 1, em); } break;   // crystalConduct
        case 3: em.at(x, gy + top + 0.5, z); P.point(BLIGHT_RUNE, 1, em); break;   // blight: a rune of rot over the head
        case 4: em.at(x, gy + top * 0.8, z); P.sphere(STEAM_TICK, 1, em, 0.3, 0.5); break;   // evaporate: steam keeps boiling off
      }
    }
  }
}

const MARK_LIFE_S = 1.5;
// 젖은 무리에서 증발이 연속으로 일어나도 추적 표식의 수는 제한한다.
function markSlot(sys: VfxSystem): boolean {
  const starts = sys.reactionMarkTimes;
  for (let i = 0; i < starts.length; i++) if (sys.time - starts[i] >= MARK_LIFE_S) { starts[i] = sys.time; return true; }
  return false;
}
const MARK_KINDS = ['thermalCrack', 'crystalConduct', 'crushingSpire', 'blight', 'evaporate'];
const MARK_RATE = [16, 10, 0, 7, 12];   // emissions per second
const smooth01 = (t: number): number => { const c = t < 0 ? 0 : t > 1 ? 1 : t; return c * c * (3 - 2 * c); };

// ---- chain links in each reaction's style -------------------------------------------------------------------------
class ReactionLinks extends OneShotVisual {
  private wave = new ReactionWave();
  private next = 0;
  private kind = '';
  private points: readonly number[] = [];

  play(ev: ChainEv): void {
    this.points = ev.points;
    this.kind = ev.kind;
    this.wave.links(ev.points);
    this.next = 0;
    this.start();
  }

  protected onStart(): void {
    this.duration = this.wave.count ? this.wave.delays[this.wave.count - 1] : 0.01;
    this.onTick();
  }

  protected override onTick(): void {
    // 불씨와 파편은 입자 자체가 이동하므로 바로 발사한다.
    const flying = this.kind === 'wildfire' || this.kind === 'corrosiveSpread' || this.kind === 'iceShards';
    while (this.next < this.wave.count && (flying || this.wave.delays[this.next] <= this.age)) {
      this.link(this.next++);
    }
    if (this.next === this.wave.count) { this.points = EMPTY_POINTS; this.duration = Math.max(0.01, this.age); }
  }

  private link(i: number): void {
    const sys = this.sys, p = this.points, P = sys.particles, k = this.kind;
    const detail = sys.engine.q.combatDetail, lean = detail || i >= 6 || !sys.budget.allow(1);
    const a = this.wave.offsets[i], b = a + 3;
    const ax = p[a], ay = p[a + 1], az = p[a + 2], bx = p[b], by = p[b + 1], bz = p[b + 2];
    if (k === 'refraction') {
      // straight warm white-gold beam with a red and a blue fringe just beside it (spectral edges)
      sys.boltFromPool().strike(ax, ay + 0.4, az, bx, by, bz, sys.time, 0.32, sys.rng.next() * 100, lean ? PRISM_LOW : PRISM_BEAM, 0);
      if (!sys.engine.q.combatDetail && i < 6 && sys.budget.allow(2)) {
        sys.boltFromPool().strike(ax, ay + 0.55, az, bx, by + 0.15, bz, sys.time, 0.32, 0, FRINGE_R, 2);
        sys.boltFromPool().strike(ax, ay + 0.25, az, bx, by - 0.15, bz, sys.time, 0.32, 0, FRINGE_B, 2);
      }
    }
    else if (k === 'curseDischarge') sys.boltFromPool().strike(ax, ay + 0.3, az, bx, by, bz, sys.time, 0.27, sys.rng.next() * 100, lean ? CURSE_LOW : CURSE_BOLT, 0);
    else if (k === 'conductiveSurge') {
      const g0 = sys.ground(ax, az), g1 = sys.ground(bx, bz);
      sys.boltFromPool().strike(ax, g0 + 0.38, az, bx, Math.max(by, g1 + 0.7), bz, sys.time, 0.3, sys.rng.next() * 100, surgeStyle(sys, i), 0);
    } else if (k === 'magnetize') sys.boltFromPool().strike(bx, by, bz, ax, ay, az, sys.time, 0.36, sys.rng.next() * 100, lean ? MAG_LOW : MAG_TETHER, 0);
    else {
      // particle-borne spreads: wildfire embers, corrosive droplets, ice shards streaking along the line
      const spec = k === 'wildfire' ? OVR_FIRE : k === 'corrosiveSpread' ? GREEN_DROP : ICE_STREAK;
      const e = this.em; e.reset(); e.at(ax, ay + 0.3, az); e.groundY = sys.ground(bx, bz);
      if (k !== 'iceShards') {
        // 불씨와 산성 방울이 지나간 곳에 짧고 가는 흔적을 남긴다.
        const fire = k === 'wildfire', r = sys.ribbons.alloc(1);
        r.width = fire ? 0.24 : 0.14; r.tipSoft = 0.23; r.taper0 = 0.36;
        r.tex = fire ? RibbonTex.Flame : RibbonTex.Wind; r.scroll = 1.7; r.noise = 0.82;
        r.halo = fire ? [1.22, 0.19, 0.03] : [0.11, 0.72, 0.1];
        r.core = fire ? [1.5, 0.64, 0.12] : [0.52, 1.1, 0.02];
        r.n = 9;
        for (let j = 0; j < r.n; j++) {
          const t = j / (r.n - 1), bow = 4 * t * (1 - t);
          const bend = fire ? 0.085 * bow : 0;
          r.setPoint(j, ax + (bx - ax) * t - (bz - az) * bend,
            ay + (by - ay) * t + bow * (fire ? 0.34 : 0.7), az + (bz - az) * t + (bx - ax) * bend);
        }
        r.play(sys.time); r.fadeAway(sys.time, 0.26 + this.wave.delays[i]);
      }
      e.size = 0.65;
      if (detail !== 'very-low') P.line(spec, detail ? 2 : 4, e, bx, by, bz);
      // 주 입자의 수명과 이동 속도를 맞춰 적을 지나 날아가지 않게 한다.
      e.life = this.wave.delays[i] + 0.03;
      e.size = k === 'wildfire' ? 0.88 : 1.55;
      e.vx = (bx - ax) / e.life; e.vy = (by - ay - 0.3) / e.life; e.vz = (bz - az) / e.life;
      P.point(FLYING[k], 1, e);
    }
  }
}
const EMPTY_POINTS: readonly number[] = [];

export function registerReactions(sys: VfxSystem): void {
  sys.registerOneShot('reactionBurst', () => new ReactionBurst());
  sys.registerOneShot('reactionLinks', () => new ReactionLinks());
  const recent = sys.reactionRecent;
  let lastTime = -1, bursts = 0;
  const on = (s: VfxSystem, ev: ReactionEv): void => {
    // 같은 지점에서 연쇄 발동한 장식 폭발만 묶고 각 적의 반응 색과 보호막 파괴는 남긴다.
    const detail = s.engine.q.combatDetail;
    if (detail && ev.kind !== 'wardBreak' && ev.kind !== 'barrierBreak') {
      const last = recent.get(ev.kind);
      if (lastTime !== s.time || !recent.size) { lastTime = s.time; bursts = 0; }
      const nearby = last && s.time >= last.time && s.time - last.time < (detail === 'very-low' ? 0.12 : 0.07)
        && (ev.x - last.x) ** 2 + (ev.z - last.z) ** 2 < (detail === 'very-low' ? 16 : 6.25);
      if (nearby || bursts >= (detail === 'very-low' ? 4 : 8)) {
        const gi = GLOW_IDX[ev.kind];
        if (gi !== undefined && ev.targets) for (let i = 0; i < ev.targets.length; i += 4) glowEnemy(ev.targets[i], gi, s.time);
        return;
      }
      bursts++;
      recent.set(ev.kind, { time: s.time, x: ev.x, z: ev.z });
    }
    const v = s.oneShot<ReactionBurst>('reactionBurst'); if (!v) return;
    v.kind = ev.kind; v.count = Math.max(1, ev.count ?? 1);
    v.x = ev.x; v.y = ev.y; v.z = ev.z; v.radius = ev.radius; v.power = 1; v.seed = s.rng.next();
    if (ev.kind === 'wardBreak') { const [a, b] = wardColours(s.bands.lastWardNear(s.enemies, ev.x, ev.z)); v.wardA = a; v.wardB = b; }
    else if (ev.kind === 'barrierBreak') { v.wardA = [1.3, 1.1, 0.5]; v.wardB = [1.0, 0.95, 0.8]; }
    v.gather(s,ev.targets);
    v.start();
  };
  for (const k of Object.keys(LOOK)) sys.on('reaction', k, on);
  for (const k of ['conductiveSurge', 'refraction', 'curseDischarge', 'magnetize', 'wildfire', 'corrosiveSpread', 'iceShards']) {
    sys.on('chain', k, (s, ev) => s.oneShot<ReactionLinks>('reactionLinks')?.play(ev));
  }
}

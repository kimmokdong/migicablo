// [W3] Environment rules — docs/ELEMENTAL_INTERACTIONS.md §3 (world reactions), §4 (weather), §5 (resonances).
// EnvRt keeps a runtime copy of world.envObjects plus dynamic objects created by spells/reactions (puddles, poison
// clouds, rubble). Timed object states (electrified/frozen/toxic/mud puddles, burning brush, crystal charge, device
// charge/beam) are mirrored by world-zone FxEntities (owner −1, beh 'envState', kind = state key) so the renderer can
// show their duration; every world reaction emits an `env` event whose kind is the §6 key.
import type { SimCtx } from './ctx';
import { hasLaw, triggerLaw } from './worldLaws';
import type { ElementId } from '../data/elements';
import type { Weather } from '../world/types';
import { EnvTag } from '../world/types';
import { ENV, RESONANCE, WEATHER, WORLD_REACTIONS, BASE_DRIFT, MANA_PHASE, type RuntimeEnvKind, type WeatherRule, type WorldRule } from '../data/environment';
import { EnemyState } from './api';
import { STATUS } from '../data/reactions';
import { EF } from './enemyStore';
import type { FxRt } from './fx';
import { registerFx } from './fx';
import { queryCircle, queryCapsule } from './spatial';
import { groundY } from './worldQuery';
import { hitEnemy, type HitSpec } from './combat';
import { applyStatus } from './statuses';
import type { ExtStatusId } from '../data/reactions';

export interface EnvObjRt {
  id: number; kind: RuntimeEnvKind; x: number; z: number; r: number; r0: number; tags: number;
  dynamic: boolean; alive: boolean;
  life: number; age: number;           // dynamic objects expire (life = Infinity for static / fx-linked)
  fxId: number; fx: FxRt | null;       // linked FxEntity (dynamic puddle / poison cloud), validated by id
  stateKind: string; stateT: number; stateFx: FxRt | null; stateFxId: number; // timed world state (§6 env key)
  cd: number;                          // world-reaction cooldown (s), per object
  consumed: number;                    // > 0: object gone for that many seconds (Infinity = for the run)
  tickT: number;
  ambT: number;                        // ambient tick (puddles wet the enemies standing in them)
  depth: number;                       // depth of the instance that started the current state
  grow: number;                        // corrosive spread growth so far (m)
}

export interface EnvRt {
  count: number;
  objs: EnvObjRt[];
  nextId: number;
  weather: Weather;
  windX: number; windZ: number; windStrength: number;
  resonance: ElementId;
  shiftWarned: boolean; shiftDone: boolean;
  manaT: number; rainT: number; galeT: number; ventT: number;
  /** cooldown multiplier while a charged mana device is near the player (1 = none) */
  deviceCast: number;
}

function newObj(env: EnvRt, kind: RuntimeEnvKind, x: number, z: number, r: number, tags: number, dynamic: boolean, life: number): EnvObjRt {
  return {
    id: env.nextId++, kind, x, z, r, r0: r, tags, dynamic, alive: true, life, age: 0, fxId: -1, fx: null,
    stateKind: '', stateT: 0, stateFx: null, stateFxId: -1, cd: 0, consumed: 0, tickT: 0,
    ambT: (env.nextId % 30) / 60, depth: 1, grow: 0,
  };
}

export function createEnv(ctx: SimCtx): EnvRt {
  const w = ctx.world;
  const roll = w.environment;
  const env: EnvRt = {
    count: 0, objs: [], nextId: 1, weather: roll?.weather ?? 'clear',
    windX: Math.sin(roll?.windDir ?? 0), windZ: Math.cos(roll?.windDir ?? 0), windStrength: roll?.windStrength ?? 0,
    resonance: roll?.resonance ?? 'fire', shiftWarned: false, shiftDone: !roll?.shift,
    manaT: 0, rainT: 0, galeT: 0, ventT: 0, deviceCast: 1,
  };
  for (const o of w.envObjects ?? []) env.objs.push(newObj(env, o.kind, o.x, o.z, o.r, o.tags, false, Infinity));
  env.count = env.objs.length;
  return env;
}

// ---------------------------------------------------------------------------------------------------------------
// Modifier queries (used by combat/statuses/spells)

const NEUTRAL_WEATHER: WeatherRule = {};
function rule(ctx: SimCtx): WeatherRule {
  if (ctx.dev?.neutralTrial) return NEUTRAL_WEATHER;
  const env = ctx.env as EnvRt | undefined;
  return WEATHER[env?.weather ?? 'clear'] ?? WEATHER.clear;
}
/** Multiplicative weather rule (1 when absent). */
export function weatherMul(ctx: SimCtx, key: keyof WeatherRule): number { return rule(ctx)[key] ?? 1; }
/** Additive weather rule (0 when absent). */
export function weatherAdd(ctx: SimCtx, key: keyof WeatherRule): number { return rule(ctx)[key] ?? 0; }

/** Resonance factor for element `el`: 0 if the run's resonance is another element, 1, or 2 while boosted. */
export function resonanceFactor(ctx: SimCtx, el: ElementId): number {
  if (ctx.dev?.neutralTrial) return 0;
  const env = ctx.env as EnvRt | undefined;
  const res = env?.resonance ?? ctx.world?.environment?.resonance;
  if (res !== el) return 0;
  return ctx.progress && ctx.progress.resonanceBoostT > 0 ? 2 : 1;
}

/** Mana-storm phase element (cycles every 45 s through the elements of the equipped spells), or null. */
export function manaPhaseElement(ctx: SimCtx): ElementId | null {
  const env = ctx.env as EnvRt | undefined;
  if (!env || env.weather !== 'manaStorm') return null;
  const slots = ctx.spells.slots;
  if (!slots.length) return null;
  const k = Math.floor(ctx.time / (WEATHER.manaStorm.manaPhase ?? 45)) % slots.length;
  return slots[k].def.elements[0];
}
/** Damage multiplier for a hit containing `el` from weather phase (mana storm). */
export function phaseDamageMul(ctx: SimCtx, el: ElementId): number {
  return manaPhaseElement(ctx) === el ? MANA_PHASE.damage : 1;
}

/** Wind drift velocity (m/s) for clouds/blades/tornados; written into `out`. */
export function windDrift(ctx: SimCtx, out: { x: number; z: number }): void {
  const env = ctx.env as EnvRt | undefined;
  if (!env) { out.x = 0; out.z = 0; return; }
  const sp = env.weather === 'gale' ? (WEATHER.gale.cloudDrift ?? 2) : BASE_DRIFT * env.windStrength;
  out.x = env.windX * sp; out.z = env.windZ * sp;
}

/** World damage scales +4 % per minute of run time (docs §3.2). */
function worldDmg(ctx: SimCtx, base: number): number { return base * (1 + ENV.damagePerMinute * ctx.time / 60); }

// ---------------------------------------------------------------------------------------------------------------
// Dynamic objects

/** Register a dynamic environment object (puddle, poisonCloud, rubble). `fx` = optional linked FxEntity whose position
 *  the object follows (and which is killed when the object is consumed). Returns the object or null when at cap. */
export function addDynamicEnv(ctx: SimCtx, kind: RuntimeEnvKind, x: number, z: number, r: number, life: number, fx: FxRt | null): EnvObjRt | null {
  const env = ctx.env;
  let dyn = 0;
  for (let i = 0; i < env.objs.length; i++) if (env.objs[i].dynamic) dyn++;
  if (dyn >= ENV.maxDynamic) return null;
  const tags = kind === 'puddle' ? (EnvTag.Wet | (resonanceFactor(ctx, 'water') >= 2 ? EnvTag.Conductive : 0))
    : kind === 'poisonCloud' ? EnvTag.Corrosive : kind === 'rubble' ? EnvTag.Pullable : 0;
  const obj = newObj(env, kind, x, z, r, tags, true, fx ? Infinity : life);
  if (fx) { obj.fx = fx; obj.fxId = fx.id; }
  env.objs.push(obj);
  env.count++;
  return obj;
}

/** Spawn a dynamic puddle (tidal wave …): weather-scaled size/life, visual FxEntity 'puddle'. */
export function spawnPuddle(ctx: SimCtx, x: number, z: number, r: number, life: number): EnvObjRt | null {
  const rr = r * weatherMul(ctx, 'waterSize');
  const ll = life * weatherMul(ctx, 'puddleLife');
  const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind: 'puddle', beh: 'envPuddle', x, y: groundY(ctx, x, z), z, radius: rr, life: ll, owner: -1 });
  return addDynamicEnv(ctx, 'puddle', x, z, rr, ll, fx);
}

/** Spawn a poison cloud world object (toxic smoke, spore release) with its own ticking fx. */
export function spawnCloud(ctx: SimCtx, x: number, z: number, r: number, life: number, kind = 'toxicSmoke'): void {
  const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind, beh: 'envCloud', x, y: groundY(ctx, x, z), z, radius: r, life, owner: -1, elements: EL1.poison, hitEvery: 0.5 });
  addDynamicEnv(ctx, 'poisonCloud', x, z, r, life, fx);
}

/** Heavy Earth hit on soft ground: leaves a `pullable` rubble pile (max 6 alive). */
export function spawnRubble(ctx: SimCtx, x: number, z: number): void {
  const env = ctx.env;
  let n = 0;
  for (let k = 0; k < env.objs.length; k++) { const o = env.objs[k]; if (o.alive && o.dynamic && o.kind === 'rubble') n++; }
  if (n >= 6) return;
  addDynamicEnv(ctx, 'rubble', x, z, 0.8, 30, null);
  emitEnv(ctx, 'rubbleSpawn', x, z, 0.8);
}

// ---------------------------------------------------------------------------------------------------------------
// World reactions

const WS: HitSpec[] = [mk(), mk(), mk(), mk()];
function mk(): HitSpec { return { amount: 0, elements: ['lightning'], spellId: '', slot: -1, depth: 1 }; }
function spec(ctx: SimCtx, base: number, el: readonly ElementId[], depth: number, status?: ExtStatusId, power?: number, dur?: number): HitSpec {
  const s = WS[Math.min(3, depth)];
  s.amount = worldDmg(ctx, base); s.elements = el; s.spellId = ''; s.slot = -1; s.depth = depth;
  s.groundOnly = false; s.dot = false; s.noCrit = true; s.status = status; s.statusPower = power; s.statusDur = dur;
  s.status2 = undefined; s.status2Power = undefined; s.status2Dur = undefined;
  s.knock = 0; s.knockX = undefined; s.knockZ = undefined; s.originX = undefined; s.originZ = undefined; s.purge = false;
  s.shatter = false; s.heavy = false; s.lifesteal = 0; s.reaction = false; s.fromReaction = undefined; s.world = true;
  return s;
}
const EL1: Record<ElementId, ElementId[]> = {
  fire: ['fire'], water: ['water'], ice: ['ice'], lightning: ['lightning'], poison: ['poison'], wind: ['wind'],
  earth: ['earth'], light: ['light'], dark: ['dark'], gravity: ['gravity'],
};
const GAS_ELEMENTS: ElementId[] = ['poison', 'fire'];
const QE: Int32Array[] = [new Int32Array(2048), new Int32Array(2048), new Int32Array(2048), new Int32Array(2048)];

function inRange(o: EnvObjRt, x: number, z: number, r: number): boolean {
  const dx = o.x - x, dz = o.z - z, rr = r + o.r;
  return dx * dx + dz * dz <= rr * rr;
}
function segDist2(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const vx = x1 - x0, vz = z1 - z0; const l2 = vx * vx + vz * vz;
  let t = l2 > 0 ? ((px - x0) * vx + (pz - z0) * vz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (x0 + vx * t), dz = pz - (z0 + vz * t); return dx * dx + dz * dz;
}

/** A spell of `element` affected area (x,z,r): trigger world reactions with env objects there. `heavy` hits also
 *  shatter crystals. depth = depth of the triggering instance (outputs are depth+1, nothing at depth ≥ 2). */
export function worldReaction(ctx: SimCtx, x: number, z: number, r: number, element: ElementId, depth: number, heavy = false): void {
  const env = ctx.env;
  if (!env || depth >= 2) return;
  const objs = env.objs;
  const n = objs.length;
  for (let k = 0; k < n; k++) {
    const o = objs[k];
    if (!o.alive || o.consumed > 0) continue;
    if (!inRange(o, x, z, r)) continue;
    triggerObj(ctx, o, element, depth, x, z, heavy || element === 'earth');
  }
}
/** Line variant (beams): objects within r of the segment. */
export function worldReactionLine(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number, r: number, element: ElementId, depth: number): void {
  const env = ctx.env;
  if (!env || depth >= 2) return;
  const objs = env.objs;
  const n = objs.length;
  for (let k = 0; k < n; k++) {
    const o = objs[k];
    if (!o.alive || o.consumed > 0) continue;
    const rr = r + o.r;
    if (segDist2(o.x, o.z, x0, z0, x1, z1) > rr * rr) continue;
    triggerObj(ctx, o, element, depth, x0, z0, false);
  }
}

function emitEnv(ctx: SimCtx, kind: string, x: number, z: number, r: number): void {
  ctx.events.push({ t: 'env', kind, x, z, radius: r });
}

function startState(ctx: SimCtx, o: EnvObjRt, kind: string, dur: number, depth: number): void {
  o.stateKind = kind; o.stateT = dur; o.tickT = 0; o.depth = depth;
  if (o.stateFx && o.stateFx.alive && o.stateFx.id === o.stateFxId) ctx.fx.kill(o.stateFx);
  const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind, beh: 'envState', x: o.x, y: groundY(ctx, o.x, o.z), z: o.z, radius: o.r, life: dur, owner: -1 });
  o.stateFx = fx; o.stateFxId = fx ? fx.id : -1;
}
function endState(ctx: SimCtx, o: EnvObjRt): void {
  if (o.stateFx && o.stateFx.alive && o.stateFx.id === o.stateFxId) ctx.fx.kill(o.stateFx);
  o.stateKind = ''; o.stateT = 0; o.stateFx = null; o.stateFxId = -1;
}

function hitAll(ctx: SimCtx, x: number, z: number, r: number, s: HitSpec, depth: number): number {
  const q = QE[Math.min(3, depth)];
  const nq = queryCircle(ctx, x, z, r, q);
  for (let j = 0; j < nq; j++) hitEnemy(ctx, q[j], s);
  return nq;
}

function triggerObj(ctx: SimCtx, o: EnvObjRt, element: ElementId, depth: number, sx: number, sz: number, heavy: boolean): void {
  const table = WORLD_REACTIONS[o.kind];
  if (!table) return;
  // ice sheet × fire → melt back into a puddle
  if (o.stateKind === 'puddleFreeze' && element === 'fire') { endState(ctx, o); emitEnv(ctx, 'iceMelt', o.x, o.z, o.r); return; }
  // toxic puddle (corrosive pool) × water / fire
  if (o.stateKind === 'puddleToxic' && (element === 'water' || element === 'fire')) {
    if (o.cd > 0) return;
    o.cd = 1;
    if (element === 'water') { if (o.grow < 3) { o.grow += 1; o.r += 1; } emitEnv(ctx, 'corrosiveSpread', o.x, o.z, o.r); }
    else { o.cd = 4; spawnCloud(ctx, o.x, o.z, 3, 4); emitEnv(ctx, 'corrosiveSmoke', o.x, o.z, 3); }
    return;
  }
  const r: WorldRule | undefined = (heavy && table.heavy) || table[element];
  if (!r || o.cd > 0) return;
  if (r.chance !== undefined && ctx.rng.env.next() >= r.chance) return;
  o.cd = r.cooldown / (o.kind === 'crystal' ? weatherMul(ctx, 'crystalRecharge') : 1);
  const d1 = depth + 1;
  const gy = groundY(ctx, o.x, o.z);
  switch (r.env) {
    // ---- puddles
    case 'puddleElectrify': {
      startState(ctx, o, r.env, r.duration, d1);
      emitEnv(ctx, r.env, o.x, o.z, o.r);
      // arc to other puddles within 4 m (1 hop)
      if (depth === 0) {
        const env = ctx.env;
        for (let k = 0; k < env.objs.length; k++) {
          const p = env.objs[k];
          if (p === o || !p.alive || p.kind !== 'puddle' || p.stateKind || p.consumed > 0) continue;
          const dx = p.x - o.x, dz = p.z - o.z, rr = ENV.electrifyArcRange * (hasLaw(ctx, 'conductive') ? 2 : 1) + p.r + o.r;
          if (dx * dx + dz * dz > rr * rr) continue;
          p.cd = r.cooldown;
          startState(ctx, p, r.env, r.duration, d1);
          ctx.events.push({ t: 'chain', kind: 'puddleArc', points: [o.x, gy + 0.2, o.z, p.x, groundY(ctx, p.x, p.z) + 0.2, p.z], elements: EL1.lightning, power: 0.6 });
        }
      }
      break;
    }
    case 'puddleFreeze': case 'puddleToxic': case 'puddleMud':
      startState(ctx, o, r.env, r.duration, d1);
      emitEnv(ctx, r.env, o.x, o.z, o.r);
      break;
    case 'puddleSteam': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.steamRadius);
      ctx.fx.spawn(ctx.rng.env.next(), { kind: 'puddleSteam', beh: 'envState', x: o.x, y: gy, z: o.z, radius: ENV.steamRadius, life: r.duration, owner: -1 });
      consume(ctx, o, ENV.puddleReturn);
      break;
    }
    case 'puddleSpray': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.sprayRadius);
      const env = ctx.env;
      let dx = o.x - sx, dz = o.z - sz; let l = Math.hypot(dx, dz);
      if (env.weather === 'gale' || l < 0.01) { dx = env.windX; dz = env.windZ; l = 1; }
      dx /= l; dz /= l;
      const cx = o.x + dx * ENV.sprayRadius * 0.6, cz = o.z + dz * ENV.sprayRadius * 0.6;
      const q = QE[Math.min(3, d1)];
      const nq = queryCircle(ctx, cx, cz, ENV.sprayRadius, q);
      for (let j = 0; j < nq; j++) applyStatus(ctx, q[j], 'wet', 1, 4, d1);
      break;
    }
    case 'puddleLift': {
      // water lifts into a floating orb, then drops as a splash after `duration`
      startState(ctx, o, r.env, r.duration, d1);
      emitEnv(ctx, r.env, o.x, o.z, ENV.liftSplash);
      break;
    }
    // ---- poison clouds / spore pods
    case 'gasExplosion': {
      const rr = o.r + ENV.gasExtraRadius;
      emitEnv(ctx, r.env, o.x, o.z, rr);
      ctx.events.push({ t: 'burst', kind: 'gasExplosion', x: o.x, y: gy + 0.5, z: o.z, radius: rr, elements: GAS_ELEMENTS, power: 1 });
      const s = spec(ctx, r.damage, GAS_ELEMENTS, d1, 'burn', 4, 3);
      s.originX = o.x; s.originZ = o.z; s.knock = 4;
      hitAll(ctx, o.x, o.z, rr, s, d1);
      consume(ctx, o, o.kind === 'sporePod' ? ENV.sporeRegrow : 0);
      break;
    }
    case 'gasPush': {
      emitEnv(ctx, r.env, o.x, o.z, o.r);
      const env = ctx.env;
      if (o.kind === 'poisonCloud') {
        let dx = o.x - sx, dz = o.z - sz; let l = Math.hypot(dx, dz);
        if (env.weather === 'gale' || l < 0.01) { dx = env.windX; dz = env.windZ; l = 1; }
        o.x += dx / l * ENV.gasPush; o.z += dz / l * ENV.gasPush; o.r = Math.min(o.r0 * 2, o.r * ENV.gasGrow);
        const f = linkedFx(o);
        if (f) { f.x = o.x; f.z = o.z; f.radius = o.r; f.life += ENV.gasExtraLife; }
      } else {
        // spore pod releases a poison cloud downwind
        spawnCloud(ctx, o.x + env.windX * 2, o.z + env.windZ * 2, ENV.sporeCloudRadius, ENV.sporeCloudLife, 'sporeCloud');
        consume(ctx, o, ENV.sporeRegrow);
      }
      break;
    }
    case 'gasBurnOff':
      emitEnv(ctx, r.env, o.x, o.z, o.r);
      consume(ctx, o, 0);
      break;
    // ---- flammables
    case 'flammableIgnite': {
      startState(ctx, o, r.env, r.duration, d1);
      emitEnv(ctx, r.env, o.x, o.z, Math.max(o.r, ENV.igniteRadius));
      break;
    }
    // ---- crystals
    case 'crystalRefract': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.refractLength);
      let dx = o.x - sx, dz = o.z - sz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const s = spec(ctx, ENV.refractDamage, EL1.light, d1);
      const q = QE[Math.min(3, d1)];
      for (let b = -1; b <= 1; b += 2) {
        const a = b * ENV.refractAngle, c = Math.cos(a), sn = Math.sin(a);
        const rx = dx * c - dz * sn, rz = dx * sn + dz * c;
        const x1 = o.x + rx * ENV.refractLength, z1 = o.z + rz * ENV.refractLength;
        ctx.fx.spawn(ctx.rng.env.next(), { kind: 'crystalBeam', beh: 'envState', x: o.x, y: gy + 1.5, z: o.z, dx: rx, dz: rz, radius: ENV.refractRadius, length: ENV.refractLength, life: ENV.refractLife, owner: -1, elements: EL1.light });
        const nq = queryCapsule(ctx, o.x, o.z, x1, z1, ENV.refractRadius, q);
        for (let j = 0; j < nq; j++) hitEnemy(ctx, q[j], s);
      }
      startState(ctx, o, 'crystalRefract', r.duration, d1);        // pulses when the state ends
      break;
    }
    case 'crystalCapacitor':
      startState(ctx, o, r.env, r.duration, d1);                    // discharges when the state ends
      emitEnv(ctx, r.env, o.x, o.z, ENV.capacitorRange);
      break;
    case 'crystalShatter': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.crystalShatterRadius);
      ctx.events.push({ t: 'burst', kind: 'crystalShatter', x: o.x, y: gy + 1, z: o.z, radius: ENV.crystalShatterRadius, elements: EL1.earth, power: 1 });
      const s = spec(ctx, r.damage, EL1.earth, d1);
      s.originX = o.x; s.originZ = o.z; s.knock = 3;
      hitAll(ctx, o.x, o.z, ENV.crystalShatterRadius, s, d1);
      consume(ctx, o, ENV.crystalRespawn);
      addDynamicEnv(ctx, 'rubble', o.x, o.z, 0.8, 30, null);
      break;
    }
    // ---- rubble
    case 'rubblePull': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.rubbleShrapnelRadius);
      ctx.events.push({ t: 'burst', kind: 'rubblePull', x: o.x, y: gy + 0.5, z: o.z, radius: ENV.rubbleShrapnelRadius, elements: EL1.earth, power: 1 });
      const s = spec(ctx, r.damage, EL1.earth, d1);
      s.originX = o.x; s.originZ = o.z; s.knock = 3;
      hitAll(ctx, o.x, o.z, ENV.rubbleShrapnelRadius, s, d1);
      consume(ctx, o, o.dynamic ? 0 : Infinity);
      break;
    }
    // ---- heat vents
    case 'ventThermal': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.ventThermalRadius);
      ctx.events.push({ t: 'burst', kind: 'ventThermal', x: o.x, y: gy + 0.5, z: o.z, radius: ENV.ventThermalRadius, elements: EL1.water, power: 1 });
      hitAll(ctx, o.x, o.z, ENV.ventThermalRadius, spec(ctx, r.damage, EL1.water, d1, 'wet', 1, 4), d1);
      break;
    }
    case 'ventErupt': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.ventEruptRadius);
      ctx.events.push({ t: 'burst', kind: 'ventErupt', x: o.x, y: gy + 0.5, z: o.z, radius: ENV.ventEruptRadius, elements: EL1.fire, power: 1 });
      const s = spec(ctx, r.damage, EL1.fire, d1, 'burn', 4, 3);
      s.status2 = 'airborne'; s.status2Power = 1; s.status2Dur = 0.8;
      hitAll(ctx, o.x, o.z, ENV.ventEruptRadius, s, d1);
      break;
    }
    case 'ventGeyser': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.ventGeyserRadius);
      const q = QE[Math.min(3, d1)];
      const nq = queryCircle(ctx, o.x, o.z, ENV.ventGeyserRadius, q);
      for (let j = 0; j < nq; j++) { applyStatus(ctx, q[j], 'airborne', 1, ENV.ventGeyserLift, d1); applyStatus(ctx, q[j], 'wet', 1, 4, d1); }
      break;
    }
    // ---- mana devices
    case 'deviceOverload': {
      emitEnv(ctx, r.env, o.x, o.z, ENV.deviceRadius);
      ctx.events.push({ t: 'burst', kind: 'deviceOverload', x: o.x, y: gy + 1, z: o.z, radius: ENV.deviceRadius, elements: EL1.dark, power: 1 });
      hitAll(ctx, o.x, o.z, ENV.deviceRadius, spec(ctx, r.damage, EL1.dark, d1, 'curse', 0.15, 5), d1);
      break;
    }
    case 'deviceCharge': case 'deviceBeam':
      startState(ctx, o, r.env, r.duration, d1);
      emitEnv(ctx, r.env, o.x, o.z, r.env === 'deviceCharge' ? ENV.deviceChargeRange : ENV.deviceBeamRange);
      break;
  }
}

function linkedFx(o: EnvObjRt): FxRt | null {
  return o.fx && o.fx.alive && o.fx.id === o.fxId ? o.fx : null;
}

/** Remove an object: dynamic ones die; static ones disappear for `respawn` s (0 → 20 s natural return). */
function consume(ctx: SimCtx, o: EnvObjRt, respawn: number): void {
  endState(ctx, o);
  if (o.dynamic) {
    const f = linkedFx(o);
    if (f) ctx.fx.kill(f);
    o.alive = false;
  } else {
    o.consumed = respawn > 0 ? respawn : ENV.puddleReturn;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Per-step update (after statuses: may further reduce slowMul)

const TS: HitSpec = mk();
const BS: HitSpec = mk();

/** 사망 지점에 생긴 장판도 기존 날씨와 지형 반응을 그대로 사용한다. */
export function lawGround(ctx: SimCtx, i: number): void {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const ice = e.wetT[i] > 0 && triggerLaw(ctx, 'permafrost');
  const water = triggerLaw(ctx, 'conductive');
  if (ice || water) {
    const o = spawnPuddle(ctx, x, z, ice ? 2.4 : 1.6, 5);
    if (o && ice) {
      startState(ctx, o, 'puddleFreeze', 4, 1);
      o.cd = 4;
      emitEnv(ctx, 'puddleFreeze', x, z, o.r);
    }
  }
  if (e.burnT[i] > 0 && triggerLaw(ctx, 'wildfire')) {
    const o = addDynamicEnv(ctx, 'dryBrush', x, z, ENV.igniteRadius, 3, null);
    if (o) {
      o.cd = o.life;
      startState(ctx, o, 'flammableIgnite', o.life, 1);
      emitEnv(ctx, 'flammableIgnite', x, z, o.r);
    }
  }
  if (e.poisonN[i] > 0 && triggerLaw(ctx, 'spores')) spawnCloud(ctx, x, z, 2.5, 4);
}

export function updateEnv(ctx: SimCtx): void {
  const env = ctx.env;
  if (!env) return;
  const dt = ctx.dt;
  // ---- scheduled weather shift (telegraphed)
  const shift = ctx.world.environment?.shift;
  if (shift && !env.shiftDone && shift.weather) {
    const due = (shift.atTime !== undefined && ctx.time >= shift.atTime) ||
      (shift.atSeal !== undefined && ctx.progress.sealsActivated >= shift.atSeal);
    if (!env.shiftWarned && shift.atTime !== undefined && ctx.time >= shift.atTime - ENV.weatherShiftWarning) {
      env.shiftWarned = true;
      ctx.events.push({ t: 'announce', key: 'announce.weatherShiftWarning', params: { weather: shift.weather } });
    }
    if (due) {
      env.shiftDone = true;
      env.weather = shift.weather;
      ctx.events.push({ t: 'announce', key: 'announce.weatherShift', params: { weather: shift.weather } });
      ctx.events.push({ t: 'env', kind: 'weatherShift', x: ctx.player.x, z: ctx.player.z, radius: 0 });
    }
  }
  const w = rule(ctx);
  // ---- weather pulses
  if (triggerLaw(ctx, 'tempest')) manaStrike(ctx);
  if (triggerLaw(ctx, 'updraft')) {
    const i = nearestTo(ctx, ctx.player.x, ctx.player.z, 20);
    if (i >= 0) {
      const e = ctx.enemies, x = e.x[i], z = e.z[i];
      const q = QE[0], n = queryCircle(ctx, x, z, 3, q);
      for (let j = 0; j < n; j++) applyStatus(ctx, q[j], 'airborne', 1, 0.8, 1);
      ctx.events.push({ t: 'burst', kind: 'updraft', x, y: e.y[i], z, radius: 3, elements: EL1.wind, power: 1 });
    }
  }
  if (w.manaBolt) { env.manaT += dt; if (env.manaT >= w.manaBolt) { env.manaT -= w.manaBolt; manaStrike(ctx); } }
  if (w.rainWetInterval) { env.rainT += dt; if (env.rainT >= w.rainWetInterval) { env.rainT -= w.rainWetInterval; rainWet(ctx); } }
  if (w.galeBurnSpread) { env.galeT += dt; if (env.galeT >= w.galeBurnSpread) { env.galeT -= w.galeBurnSpread; galeSpread(ctx); } }
  const heatwave = env.weather === 'heatWave', coldSnap = env.weather === 'coldSnap';
  if (heatwave) { env.ventT += dt; if (env.ventT >= 15) { env.ventT -= 15; ventSelfErupt(ctx); } }
  // ---- objects
  const objs = env.objs;
  const e = ctx.enemies;
  const px = ctx.player.x, pz = ctx.player.z;
  env.deviceCast = 1;
  let wr = 0;
  for (let k = 0; k < objs.length; k++) {
    const o = objs[k];
    if (o.alive && o.dynamic) {
      o.age += dt;
      const f = o.fx ? linkedFx(o) : null;
      if (o.fxId >= 0 && !f) o.alive = false;           // linked visual died → object gone
      else if (f) { o.x = f.x; o.z = f.z; if (o.kind !== 'puddle' || !o.grow) o.r = f.radius; }
      if (o.age >= o.life) o.alive = false;
    }
    if (!o.alive) { endState(ctx, o); continue; }
    if (o.cd > 0) o.cd -= dt;
    if (o.consumed > 0) { o.consumed -= dt; if (o.consumed < 0) o.consumed = 0; objs[wr++] = o; continue; }
    if (o.kind === 'puddle') {
      if (coldSnap && !o.stateKind && o.age >= 4) { startState(ctx, o, 'puddleFreeze', 6, 1); emitEnv(ctx, 'puddleFreeze', o.x, o.z, o.r); }
      if (o.stateKind !== 'puddleFreeze') { o.ambT -= dt; if (o.ambT <= 0) { o.ambT += ENV.tick; puddleWet(ctx, o); } }
    }
    if (o.stateT > 0) {
      o.stateT -= dt;
      o.tickT -= dt;
      const tick = o.tickT <= 0;
      if (tick) o.tickT += ENV.tick;
      if (o.stateKind === 'deviceCharge') {
        const dx = px - o.x, dz = pz - o.z;
        if (dx * dx + dz * dz <= ENV.deviceChargeRange * ENV.deviceChargeRange) env.deviceCast = ENV.deviceChargeCd;
      }
      stateStep(ctx, o, tick, e);
      if (o.stateT <= 0) stateEnd(ctx, o);
    }
    objs[wr++] = o;
  }
  objs.length = wr;
  env.count = wr;
}

function puddleWet(ctx: SimCtx, o: EnvObjRt): void {
  const e = ctx.enemies;
  const q = QE[1];
  const nq = queryCircle(ctx, o.x, o.z, o.r, q);
  for (let j = 0; j < nq; j++) {
    const i = q[j];
    if ((e.flags[i] & EF.Floating) !== 0 && e.airT[i] <= 0) continue;
    applyStatus(ctx, i, 'wet', 1, ENV.puddleWetDuration, 1);
  }
}

function stateStep(ctx: SimCtx, o: EnvObjRt, tick: boolean, e: SimCtx['enemies']): void {
  const kind = o.stateKind;
  if (kind === 'puddleFreeze' || kind === 'puddleMud') {
    const slow = kind === 'puddleFreeze' ? 1 - ENV.iceSheetSlow : ENV.mudSlow;
    const q = QE[1];
    const nq = queryCircle(ctx, o.x, o.z, o.r, q);
    for (let j = 0; j < nq; j++) {
      const i = q[j];
      if ((e.flags[i] & EF.Floating) !== 0) continue;
      e.slowMul[i] *= slow;
      if (tick && kind === 'puddleFreeze' && (ctx.tick + i) % 2 === 0) applyStatus(ctx, i, 'chill', ENV.iceSheetChill, 3, o.depth);
    }
    return;
  }
  if (!tick) return;
  let dmg = 0; let el: ElementId = 'lightning'; let st: ExtStatusId | undefined; let pw = 1; let du = 1; let r = o.r;
  if (kind === 'puddleElectrify') { dmg = WORLD_REACTIONS.puddle!.lightning!.damage * ENV.tick; st = 'shock'; du = 3; }
  else if (kind === 'flammableIgnite') { dmg = WORLD_REACTIONS.dryBrush!.fire!.damage * ENV.tick; el = 'fire'; st = 'burn'; pw = ENV.igniteBurnDps; du = 3; r = Math.max(r, ENV.igniteRadius); }
  else if (kind === 'puddleToxic') { el = 'poison'; st = 'poison'; }
  else if (kind === 'deviceBeam') {
    o.tickT += 1 - ENV.tick;                                     // 1 beam per second
    const i = nearestTo(ctx, o.x, o.z, ENV.deviceBeamRange);
    if (i >= 0) {
      const gy = groundY(ctx, o.x, o.z);
      ctx.events.push({ t: 'chain', kind: 'deviceBeam', points: [o.x, gy + 2, o.z, e.x[i], e.y[i] + 1, e.z[i]], elements: EL1.light, power: 1 });
      const s = spec(ctx, WORLD_REACTIONS.manaConduit!.light!.damage, EL1.light, o.depth, 'purge', 1, 3);
      s.purge = true;
      hitEnemy(ctx, i, s);
    }
    return;
  } else return;
  const q = QE[1];
  const nq = queryCircle(ctx, o.x, o.z, r, q);
  if (dmg > 0) {
    const s = spec(ctx, dmg, EL1[el], o.depth, st, pw, du);
    s.groundOnly = true;
    for (let j = 0; j < nq; j++) if (e.state[q[j]] === EnemyState.Alive) hitEnemy(ctx, q[j], s);
  } else if (st) {
    for (let j = 0; j < nq; j++) applyStatus(ctx, q[j], st, pw, 5, o.depth);
  }
}

function stateEnd(ctx: SimCtx, o: EnvObjRt): void {
  const kind = o.stateKind;
  const gy = groundY(ctx, o.x, o.z);
  endState(ctx, o);
  if (kind === 'crystalRefract') {
    ctx.events.push({ t: 'burst', kind: 'crystalPulse', x: o.x, y: gy + 1, z: o.z, radius: ENV.crystalPulseRadius, elements: EL1.light, power: 1 });
    const s = spec(ctx, WORLD_REACTIONS.crystal!.light!.damage, EL1.light, o.depth, 'purge', 1, 3);
    s.purge = true;
    hitAll(ctx, o.x, o.z, ENV.crystalPulseRadius, s, o.depth);
  } else if (kind === 'crystalCapacitor') {
    const q = QE[Math.min(3, o.depth)];
    const nq = queryCircle(ctx, o.x, o.z, ENV.capacitorRange, q);
    const cap = Math.min(nq, ENV.capacitorTargets);
    const e = ctx.enemies;
    const pts: number[] = [];
    const s = spec(ctx, WORLD_REACTIONS.crystal!.lightning!.damage, EL1.lightning, o.depth, 'shock', 1, 3);
    for (let j = 0; j < cap; j++) { const i = q[j]; pts.push(o.x, gy + 2, o.z, e.x[i], e.y[i] + 1, e.z[i]); hitEnemy(ctx, i, s); }
    if (pts.length) ctx.events.push({ t: 'chain', kind: 'crystalCapacitor', points: pts, elements: EL1.lightning, power: 1 });
  } else if (kind === 'puddleLift') {
    ctx.events.push({ t: 'burst', kind: 'puddleLift', x: o.x, y: gy + 0.3, z: o.z, radius: ENV.liftSplash, elements: EL1.water, power: 1 });
    hitAll(ctx, o.x, o.z, ENV.liftSplash, spec(ctx, WORLD_REACTIONS.puddle!.gravity!.damage, EL1.water, o.depth, 'wet', 1, 4), o.depth);
  } else if (kind === 'flammableIgnite' && o.kind === 'dryBrush') {
    o.consumed = Infinity;                                      // burnt for the run (ash decal)
  }
}

function nearestTo(ctx: SimCtx, x: number, z: number, r: number): number {
  const q = QE[3];
  const nq = queryCircle(ctx, x, z, r, q);
  const e = ctx.enemies;
  let best = -1, bd = Infinity;
  for (let j = 0; j < nq; j++) { const i = q[j]; const dx = e.x[i] - x, dz = e.z[i] - z, d = dx * dx + dz * dz; if (d < bd) { bd = d; best = i; } }
  return best;
}

function rainWet(ctx: SimCtx): void {
  const q = QE[1];
  const nq = queryCircle(ctx, ctx.player.x, ctx.player.z, 30, q);
  // combat v3: rain keeps everything near the player wet (duration ≥ the interval: no dry gap)
  for (let j = 0; j < nq; j++) applyStatus(ctx, q[j], 'wet', 1, Math.max(STATUS.wet.duration, (WEATHER.rain.rainWetInterval ?? 6) + 0.5), 1);
}

/** Gale: every burning enemy spreads Burn (75 % dps) to one enemy downwind within 4 m (60° cone). */
function galeSpread(ctx: SimCtx): void {
  const e = ctx.enemies;
  const env = ctx.env;
  const q = QE[2];
  const n = e.count;
  for (let i = 0; i < n; i++) {
    if (e.state[i] !== EnemyState.Alive || e.burnT[i] <= 0) continue;
    const nq = queryCircle(ctx, e.x[i], e.z[i], 4, q);
    for (let j = 0; j < nq; j++) {
      const k = q[j];
      if (k === i || e.burnT[k] > 0) continue;
      const dx = e.x[k] - e.x[i], dz = e.z[k] - e.z[i], l = Math.hypot(dx, dz);
      if (l < 1e-3 || (dx * env.windX + dz * env.windZ) / l < 0.5) continue;
      applyStatus(ctx, k, 'burn', e.burnDps[i] * 0.75, 3, 1);
      ctx.events.push({ t: 'env', kind: 'fireSpread', x: e.x[k], z: e.z[k], radius: 1 });
      break;
    }
  }
}

function ventSelfErupt(ctx: SimCtx): void {
  const env = ctx.env;
  for (let k = 0; k < env.objs.length; k++) {
    const o = env.objs[k];
    if (o.alive && o.kind === 'heatVent' && o.consumed <= 0) triggerObj(ctx, o, 'fire', 0, o.x, o.z, false);
  }
}

function manaStrike(ctx: SimCtx): void {
  const p = ctx.player;
  const q = QE[0];
  const nq = queryCircle(ctx, p.x, p.z, ENV.manaRange, q);
  if (nq === 0) return;
  const i = q[ctx.rng.env.int(0, nq - 1)];
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  ctx.events.push({ t: 'chain', kind: 'manaStrike', points: [x, e.y[i] + 14, z, x, e.y[i] + 0.5, z], elements: EL1.lightning, power: 1 });
  ctx.events.push({ t: 'burst', kind: 'manaStrike', x, y: groundY(ctx, x, z) + 0.2, z, radius: ENV.manaRadius, elements: EL1.lightning, power: 1 });
  const s = spec(ctx, ENV.manaDamage, EL1.lightning, 1, 'shock', 1, 3);
  hitAll(ctx, x, z, ENV.manaRadius, s, 1);
  worldReaction(ctx, x, z, ENV.manaRadius, 'lightning', 1);
}

// ---------------------------------------------------------------------------------------------------------------
// World-zone fx behaviours
registerFx('envPuddle', (ctx, fx) => {
  // fade-out envelope; phase mirrors the linked object's state (0 normal, 1 electrified, 2 frozen, 3 toxic, 4 mud)
  const remain = fx.life - fx.age;
  fx.power = remain < 1 ? Math.max(0, remain) : Math.min(1, fx.age / 0.3);
  const env = ctx.env;
  fx.phase = 0;
  for (let k = 0; k < env.objs.length; k++) {
    const o = env.objs[k];
    if (o.fxId !== fx.id) continue;
    const s = o.stateKind;
    fx.phase = s === 'puddleElectrify' ? 1 : s === 'puddleFreeze' ? 2 : s === 'puddleToxic' ? 3 : s === 'puddleMud' ? 4 : 0;
    if (o.grow) fx.radius = o.r;
    break;
  }
});
registerFx('envState', (_ctx, fx) => {
  const remain = fx.life - fx.age;
  fx.power = Math.min(1, fx.age / 0.15, remain / 0.3);
});
const DRIFT = { x: 0, z: 0 };
registerFx('envCloud', (ctx, fx) => {
  // world poison cloud (spores, toxic smoke): drifts with wind, adds a poison stack every 0.5 s
  windDrift(ctx, DRIFT);
  fx.x += DRIFT.x * ctx.dt; fx.z += DRIFT.z * ctx.dt;
  fx.y = groundY(ctx, fx.x, fx.z);
  const remain = fx.life - fx.age;
  fx.power = Math.min(1, fx.age / 0.3, remain / 0.6);
  fx.tickT -= ctx.dt;
  if (fx.tickT > 0) return;
  fx.tickT += 0.5;
  const q = QE[1];
  const nq = queryCircle(ctx, fx.x, fx.z, fx.radius, q);
  for (let j = 0; j < nq; j++) applyStatus(ctx, q[j], 'poison', 1, 5, 1);
});
void BS;

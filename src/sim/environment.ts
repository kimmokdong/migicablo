// [W3] Environment rules (weather/resonance/wind modifiers) + world reactions with EnvObjects (puddle+lightning, puddle+ice,
// poison cloud+fire, crystal+lightning/light, rubble+gravity …), table-driven (src/data/environment.ts).
// EnvRt keeps a runtime copy of world.envObjects plus dynamic objects created by spells (tidal-wave puddles, miasma
// poison clouds, spore-pod clouds). Timed world states (electrified/frozen/steaming puddles, brushfire, steam vents)
// are mirrored by world-zone FxEntities (owner -1) so the renderer can show their duration; one-shot world reactions
// emit `env` events (+ `burst`/`chain` where noted in tools/sim/fx_fragments/W3.md).
import type { SimCtx } from './ctx';
import type { ElementId } from '../data/elements';
import type { Weather } from '../world/types';
import { EnvTag } from '../world/types';
import { CAPPED_WEATHER_KEYS, ENV, RESONANCE, WEATHER, WORLD_REACTIONS, BASE_DRIFT, type RuntimeEnvKind, type WeatherRule } from '../data/environment';
import { EnemyState } from './api';
import { EF } from './enemyStore';
import type { FxRt } from './fx';
import { registerFx } from './fx';
import { queryCircle, queryCapsule } from './spatial';
import { hitEnemy, type HitSpec } from './combat';
import { applyStatus } from './statuses';

export interface EnvObjRt {
  id: number; kind: RuntimeEnvKind; x: number; z: number; r: number; tags: number;
  dynamic: boolean; alive: boolean;
  life: number; age: number;           // dynamic objects expire (life = Infinity for static)
  fxId: number; fx: FxRt | null;       // linked FxEntity (dynamic puddle / poison cloud), validated by id
  stateKind: string; stateT: number; stateFx: FxRt | null; stateFxId: number; // timed world state (electrified …)
  cd: number;                          // world-reaction cooldown (s)
  charged: number;                     // crystals: 1 = charged, recharges after an arc/prism
  consumed: number;                    // rubble/dryBrush/sporePod: > 0 = consumed (sporePod regrow timer)
  tickT: number;
  ambT: number;                        // ambient tick (puddles wet the enemies standing in them)
}

export interface EnvRt {
  count: number;                       // number of live objects in objs (static + dynamic)
  objs: EnvObjRt[];
  nextId: number;
  weather: Weather;
  windX: number; windZ: number; windStrength: number;
  resonance: ElementId;
  shiftWarned: boolean; shiftDone: boolean;
  manaT: number;
  /** cached effective weather multipliers (recomputed on weather change) */
  mul: Required<WeatherRule>;
}

const RULE_KEYS: Array<keyof WeatherRule> = ['wetDuration', 'burnDuration', 'puddleSize', 'puddleLife', 'knock', 'drift', 'chill',
  'burnDps', 'range', 'airborneDuration', 'gravitySize', 'cooldown', 'lightningInterval', 'crystalRecharge'];

function computeMul(w: Weather): Required<WeatherRule> {
  const rule = WEATHER[w] ?? {};
  const out = {} as Required<WeatherRule>;
  for (const k of RULE_KEYS) {
    let v = rule[k] ?? (k === 'lightningInterval' ? 0 : 1);
    if (CAPPED_WEATHER_KEYS.includes(k)) v = Math.min(ENV.capMax, Math.max(ENV.capMin, v));
    out[k] = v;
  }
  return out;
}

function newObj(env: EnvRt, kind: RuntimeEnvKind, x: number, z: number, r: number, tags: number, dynamic: boolean, life: number): EnvObjRt {
  return {
    id: env.nextId++, kind, x, z, r, tags, dynamic, alive: true, life, age: 0, fxId: -1, fx: null,
    stateKind: '', stateT: 0, stateFx: null, stateFxId: -1, cd: 0, charged: 1, consumed: 0, tickT: 0,
    ambT: (env.nextId % 30) / 60,
  };
}

export function createEnv(ctx: SimCtx): EnvRt {
  const w = ctx.world;
  const roll = w.environment;
  const env: EnvRt = {
    count: 0, objs: [], nextId: 1, weather: roll?.weather ?? 'clear',
    windX: Math.sin(roll?.windDir ?? 0), windZ: Math.cos(roll?.windDir ?? 0), windStrength: roll?.windStrength ?? 0,
    resonance: roll?.resonance ?? 'fire', shiftWarned: false, shiftDone: !roll?.shift, manaT: 0,
    mul: computeMul(roll?.weather ?? 'clear'),
  };
  for (const o of w.envObjects ?? []) {
    const obj = newObj(env, o.kind, o.x, o.z, o.r, o.tags, false, Infinity);
    env.objs.push(obj);
  }
  env.count = env.objs.length;
  return env;
}

// ---------------------------------------------------------------------------------------------------------------
// Modifier queries (used by combat/statuses/spells)

/** Effective weather multiplier for `key` (1 when the weather has no rule; capped keys clamped to ±30 %). */
export function weatherMul(ctx: SimCtx, key: keyof WeatherRule): number {
  const env = ctx.env as EnvRt | undefined;
  if (!env || !env.mul) return key === 'lightningInterval' ? 0 : 1;
  return env.mul[key];
}

/** Resonance factor for element `el`: 0 if the run's resonance is another element, 1, or 2 while boosted. */
export function resonanceFactor(ctx: SimCtx, el: ElementId): number {
  const env = ctx.env as EnvRt | undefined;
  const res = env?.resonance ?? ctx.world?.environment?.resonance;
  if (res !== el) return 0;
  return ctx.progress && ctx.progress.resonanceBoostT > 0 ? 2 : 1;
}
/** Resonance rule amount RESONANCE[el][key] × factor (0 when not resonant). */
export function resonanceAmt(ctx: SimCtx, el: ElementId, key: string): number {
  const f = resonanceFactor(ctx, el);
  if (f === 0) return 0;
  const row = RESONANCE[el] as Readonly<Record<string, number>>;
  return (row[key] ?? 0) * f;
}

/** Wind drift velocity (m/s) for clouds/blades/tornados; written into `out`. */
export function windDrift(ctx: SimCtx, out: { x: number; z: number }): void {
  const env = ctx.env as EnvRt | undefined;
  if (!env) { out.x = 0; out.z = 0; return; }
  const sp = (env.weather === 'gale' ? env.mul.drift : BASE_DRIFT) * env.windStrength;
  out.x = env.windX * sp; out.z = env.windZ * sp;
}

// ---------------------------------------------------------------------------------------------------------------
// Dynamic objects

/** Register a dynamic environment object (puddle, poisonCloud …). `fx` = optional linked FxEntity whose position the
 *  object follows (and which is killed when the object is consumed). Returns the object or null when at cap. */
export function addDynamicEnv(ctx: SimCtx, kind: RuntimeEnvKind, x: number, z: number, r: number, life: number, fx: FxRt | null): EnvObjRt | null {
  const env = ctx.env;
  let dyn = 0;
  for (let i = 0; i < env.objs.length; i++) if (env.objs[i].dynamic) dyn++;
  if (dyn >= ENV.maxDynamic) return null;
  const tags = kind === 'puddle' ? (EnvTag.Wet | EnvTag.Conductive) : kind === 'poisonCloud' ? (EnvTag.Corrosive | EnvTag.Flammable) : 0;
  const obj = newObj(env, kind, x, z, r, tags, true, fx ? Infinity : life); // linked objects live as long as their fx
  if (fx) { obj.fx = fx; obj.fxId = fx.id; }
  env.objs.push(obj);
  env.count++;
  return obj;
}

/** Spawn a dynamic puddle (tidal wave): weather-scaled size/life, visual FxEntity 'puddle'. */
export function spawnPuddle(ctx: SimCtx, x: number, z: number, r: number, life: number): void {
  const rr = r * weatherMul(ctx, 'puddleSize');
  const ll = life * weatherMul(ctx, 'puddleLife');
  const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind: 'puddle', beh: 'envPuddle', x, z, radius: rr, life: ll, owner: -1 });
  addDynamicEnv(ctx, 'puddle', x, z, rr, ll, fx);
}

// ---------------------------------------------------------------------------------------------------------------
// World reactions

const WS: HitSpec = { amount: 0, elements: ['lightning'], spellId: '', slot: -1, depth: 1 };
function resetWS(amount: number, el: ElementId, depth: number): HitSpec {
  WS.amount = amount; WS.elements = EL1[el]; WS.spellId = ''; WS.slot = -1; WS.depth = depth;
  WS.groundOnly = false; WS.dot = false; WS.noCrit = true; WS.status = undefined; WS.statusPower = undefined; WS.statusDur = undefined;
  WS.knock = 0; WS.knockX = undefined; WS.knockZ = undefined; WS.originX = undefined; WS.originZ = undefined; WS.purge = false;
  WS.shatter = false; WS.heavy = false; WS.lifesteal = 0;
  return WS;
}
const EL1: Record<ElementId, ElementId[]> = {
  fire: ['fire'], water: ['water'], ice: ['ice'], lightning: ['lightning'], poison: ['poison'], wind: ['wind'],
  earth: ['earth'], light: ['light'], dark: ['dark'], gravity: ['gravity'],
};
const GAS_ELEMENTS: ElementId[] = ['poison', 'fire'];
const QE = new Int32Array(2048);

function inRange(o: EnvObjRt, x: number, z: number, r: number): boolean {
  const dx = o.x - x, dz = o.z - z, rr = r + o.r;
  return dx * dx + dz * dz <= rr * rr;
}
function segDist2(px: number, pz: number, x0: number, z0: number, x1: number, z1: number): number {
  const vx = x1 - x0, vz = z1 - z0; const l2 = vx * vx + vz * vz;
  let t = l2 > 0 ? ((px - x0) * vx + (pz - z0) * vz) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = px - (x0 + vx * t), dz = pz - (z0 + vz * t); return dx * dx + dz * dz;
}

/** A spell of `element` affected area (x,z,r): trigger world reactions with env objects there. */
export function worldReaction(ctx: SimCtx, x: number, z: number, r: number, element: ElementId, depth: number): void {
  const env = ctx.env;
  if (!env || depth >= 2) return;
  const objs = env.objs;
  const n = objs.length;
  for (let k = 0; k < n; k++) {
    const o = objs[k];
    if (!o.alive || o.cd > 0 || o.consumed > 0) continue;
    if (!inRange(o, x, z, r)) continue;
    triggerObj(ctx, o, element, depth, x, z);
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
    if (!o.alive || o.cd > 0 || o.consumed > 0) continue;
    const rr = r + o.r;
    if (segDist2(o.x, o.z, x0, z0, x1, z1) > rr * rr) continue;
    triggerObj(ctx, o, element, depth, x0, z0);
  }
}

function emitEnv(ctx: SimCtx, kind: string, x: number, z: number, r: number): void {
  ctx.events.push({ t: 'env', kind, x, z, radius: r });
}

function startState(ctx: SimCtx, o: EnvObjRt, kind: string, dur: number): void {
  o.stateKind = kind; o.stateT = dur; o.tickT = 0;
  if (o.stateFx && o.stateFx.alive && o.stateFx.id === o.stateFxId) ctx.fx.kill(o.stateFx);
  const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind, beh: 'envState', x: o.x, z: o.z, radius: o.r, life: dur, owner: -1 });
  o.stateFx = fx; o.stateFxId = fx ? fx.id : -1;
}

function triggerObj(ctx: SimCtx, o: EnvObjRt, element: ElementId, depth: number, sx: number, sz: number): void {
  const table = WORLD_REACTIONS[o.kind];
  const rule = table?.[element];
  if (!rule) return;
  if (o.kind === 'crystal' && o.charged < 1) return;
  o.cd = rule.cooldown;
  const env = ctx.env;
  switch (rule.kind) {
    case 'puddleElectrified': case 'puddleFrozen': case 'puddleSteam': case 'brushfire': case 'steamVent':
      startState(ctx, o, rule.kind, rule.duration);
      emitEnv(ctx, rule.kind, o.x, o.z, o.r);
      break;
    case 'gasExplosion': {
      const rr = o.r + ENV.gasExtraRadius;
      emitEnv(ctx, 'gasExplosion', o.x, o.z, rr);
      ctx.events.push({ t: 'burst', kind: 'gasExplosion', x: o.x, y: 0.5, z: o.z, radius: rr, elements: GAS_ELEMENTS, power: 1 });
      const nq = queryCircle(ctx, o.x, o.z, rr, QE);
      const s = resetWS(rule.damage, 'fire', depth + 1);
      s.elements = GAS_ELEMENTS; s.status = 'burn'; s.statusPower = 3; s.statusDur = 3; s.originX = o.x; s.originZ = o.z; s.knock = 4;
      for (let j = 0; j < nq; j++) hitEnemy(ctx, QE[j], s);
      consume(ctx, o);
      break;
    }
    case 'gasSpread': {
      emitEnv(ctx, 'gasSpread', o.x, o.z, o.r);
      if (o.kind === 'poisonCloud') {
        // push the cloud away from the source (or along the wind) and let it grow slightly
        let dx = o.x - sx, dz = o.z - sz; let l = Math.hypot(dx, dz);
        if (l < 0.01) { dx = env.windX; dz = env.windZ; l = 1; }
        const nx = dx / l * ENV.gasSpread, nz = dz / l * ENV.gasSpread;
        o.x += nx; o.z += nz; o.r += ENV.gasSpreadGrow;
        const f = linkedFx(o);
        if (f) { f.x = o.x; f.z = o.z; f.radius = o.r; }
      } else {
        // spore pod releases a poison cloud downwind
        const cx = o.x + env.windX * 2, cz = o.z + env.windZ * 2;
        const fx = ctx.fx.spawn(ctx.rng.env.next(), { kind: 'sporeCloud', beh: 'envCloud', x: cx, z: cz, radius: ENV.sporeCloudRadius, life: ENV.sporeCloudLife, owner: -1, elements: EL1.poison, hitEvery: 0.5 });
        addDynamicEnv(ctx, 'poisonCloud', cx, cz, ENV.sporeCloudRadius, ENV.sporeCloudLife, fx);
        o.consumed = ENV.sporeRegrow;
      }
      break;
    }
    case 'crystalArc': {
      emitEnv(ctx, 'crystalArc', o.x, o.z, ENV.crystalReach);
      const nq = queryCircle(ctx, o.x, o.z, ENV.crystalReach, QE);
      const cap = Math.min(nq, ENV.crystalArcTargets);
      const pts: number[] = [o.x, 2.2, o.z];
      const s = resetWS(rule.damage, 'lightning', depth + 1);
      s.status = 'shock'; s.statusPower = 1; s.statusDur = 1.25;
      const e = ctx.enemies;
      for (let j = 0; j < cap; j++) {
        const i = QE[j];
        pts.push(e.x[i], e.y[i] + 1, e.z[i]);
        hitEnemy(ctx, i, s);
        if (j < cap - 1) pts.push(o.x, 2.2, o.z);
      }
      if (cap > 0) ctx.events.push({ t: 'chain', kind: 'crystalArc', points: pts, elements: EL1.lightning, power: 1 });
      o.charged = 0;
      break;
    }
    case 'crystalPrism': {
      emitEnv(ctx, 'crystalPrism', o.x, o.z, ENV.crystalBeamLength);
      const s = resetWS(rule.damage, 'light', depth + 1);
      s.purge = true; s.status = 'purge';
      const base = ctx.rng.env.next() * Math.PI * 2;
      for (let b = 0; b < 3; b++) {
        const a = base + b * (Math.PI * 2 / 3);
        const dx = Math.sin(a), dz = Math.cos(a);
        const x1 = o.x + dx * ENV.crystalBeamLength, z1 = o.z + dz * ENV.crystalBeamLength;
        ctx.fx.spawn(ctx.rng.env.next(), { kind: 'crystalBeam', beh: 'envState', x: o.x, y: 1.5, z: o.z, dx, dz, radius: ENV.crystalBeamRadius, length: ENV.crystalBeamLength, life: ENV.crystalBeamLife, owner: -1, elements: EL1.light });
        const nq = queryCapsule(ctx, o.x, o.z, x1, z1, ENV.crystalBeamRadius, QE);
        for (let j = 0; j < nq; j++) hitEnemy(ctx, QE[j], s);
      }
      o.charged = 0;
      break;
    }
    case 'rubbleBarrage': {
      const rr = o.r + ENV.rubbleExtraRadius;
      emitEnv(ctx, 'rubbleBarrage', o.x, o.z, rr);
      ctx.events.push({ t: 'burst', kind: 'rubbleBarrage', x: o.x, y: 0.5, z: o.z, radius: rr, elements: EL1.earth, power: 1 });
      const nq = queryCircle(ctx, o.x, o.z, rr, QE);
      const s = resetWS(rule.damage, 'earth', depth + 1);
      s.knock = ENV.rubbleKnock; s.originX = o.x; s.originZ = o.z; s.status = 'stagger'; s.heavy = true;
      for (let j = 0; j < nq; j++) hitEnemy(ctx, QE[j], s);
      consume(ctx, o);
      break;
    }
  }
}

function linkedFx(o: EnvObjRt): FxRt | null {
  return o.fx && o.fx.alive && o.fx.id === o.fxId ? o.fx : null;
}

function consume(ctx: SimCtx, o: EnvObjRt): void {
  if (o.dynamic) {
    const f = linkedFx(o);
    if (f) ctx.fx.kill(f);
    o.alive = false;
  } else if (o.kind === 'sporePod') {
    o.consumed = ENV.sporeRegrow;
  } else {
    o.consumed = 1; // rubble / dryBrush stay consumed for the run
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Per-step update (after statuses: may further reduce slowMul)

const TS: HitSpec = { amount: 0, elements: ['lightning'], spellId: '', slot: -1, depth: 1 };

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
      env.weather = shift.weather; env.mul = computeMul(shift.weather);
      ctx.events.push({ t: 'announce', key: 'announce.weatherShift', params: { weather: shift.weather } });
      ctx.events.push({ t: 'env', kind: 'weatherShift', x: ctx.player.x, z: ctx.player.z, radius: 0 });
    }
  }
  // ---- mana storm random strikes
  const li = env.mul.lightningInterval;
  if (li > 0) {
    env.manaT += dt;
    if (env.manaT >= li) {
      env.manaT -= li;
      manaStrike(ctx);
    }
  }
  // ---- objects
  const objs = env.objs;
  const e = ctx.enemies;
  const recharge = env.mul.crystalRecharge;
  let w = 0;
  for (let k = 0; k < objs.length; k++) {
    const o = objs[k];
    if (o.alive && o.dynamic) {
      o.age += dt;
      const f = o.fx ? linkedFx(o) : null;
      if (o.fxId >= 0 && !f) o.alive = false;           // linked visual died → object gone
      else if (f) { o.x = f.x; o.z = f.z; o.r = f.radius; }
      if (o.age >= o.life) o.alive = false;
    }
    if (!o.alive) {
      if (o.stateFx && o.stateFx.alive && o.stateFx.id === o.stateFxId) ctx.fx.kill(o.stateFx);
      continue;
    }
    if (o.cd > 0) o.cd -= dt;
    if (o.kind === 'crystal' && o.charged < 1) o.charged = Math.min(1, o.charged + dt * recharge / 5);
    if (o.consumed > 0 && o.kind === 'sporePod') { o.consumed -= dt; if (o.consumed < 0) o.consumed = 0; }
    if (o.kind === 'puddle' && o.stateKind !== 'puddleFrozen') {
      o.ambT -= dt;
      if (o.ambT <= 0) { o.ambT += ENV.tick; puddleWet(ctx, o); }
    }
    if (o.stateT > 0) {
      o.stateT -= dt;
      o.tickT -= dt;
      const tick = o.tickT <= 0;
      if (tick) o.tickT += ENV.tick;
      stateStep(ctx, o, tick, e);
      if (o.stateT <= 0) {
        if (o.stateKind === 'brushfire') o.consumed = 1;
        o.stateKind = ''; o.stateT = 0;
      }
    }
    objs[w++] = o;
  }
  objs.length = w;
  env.count = w;
}

function puddleWet(ctx: SimCtx, o: EnvObjRt): void {
  const e = ctx.enemies;
  const nq = queryCircle(ctx, o.x, o.z, o.r, QE);
  for (let j = 0; j < nq; j++) {
    const i = QE[j];
    if ((e.flags[i] & EF.Floating) !== 0 && e.airT[i] <= 0) continue;
    applyStatus(ctx, i, 'wet', 1, ENV.puddleWetDuration, 1);
  }
}

function stateStep(ctx: SimCtx, o: EnvObjRt, tick: boolean, e: SimCtx['enemies']): void {
  const kind = o.stateKind;
  if (kind === 'puddleFrozen' || kind === 'puddleSteam' || kind === 'steamVent') {
    // continuous slow on enemies standing inside (after statuses computed slowMul this step)
    const slow = kind === 'puddleFrozen' ? ENV.frozenPuddleSlow : ENV.steamSlow;
    const nq = queryCircle(ctx, o.x, o.z, o.r, QE);
    for (let j = 0; j < nq; j++) {
      const i = QE[j];
      if ((e.flags[i] & EF.Floating) !== 0 && kind === 'puddleFrozen') continue;
      e.slowMul[i] *= slow;
      if (tick && kind === 'puddleFrozen') applyStatus(ctx, i, 'chill', ENV.frostChill, 2, 1);
    }
  }
  if (!tick) return;
  let dmg = 0; let el: ElementId = 'lightning';
  if (kind === 'puddleElectrified') { dmg = WORLD_REACTIONS.puddle!.lightning!.damage; el = 'lightning'; }
  else if (kind === 'brushfire') { dmg = WORLD_REACTIONS.dryBrush!.fire!.damage; el = 'fire'; }
  else if (kind === 'steamVent') { dmg = WORLD_REACTIONS.heatVent!.ice!.damage; el = 'water'; }
  if (dmg <= 0) return;
  const nq = queryCircle(ctx, o.x, o.z, o.r, QE);
  TS.amount = dmg; TS.elements = EL1[el]; TS.spellId = ''; TS.slot = -1; TS.depth = 1; TS.noCrit = true; TS.dot = false;
  TS.groundOnly = kind !== 'steamVent'; TS.knock = 0;
  TS.status = kind === 'puddleElectrified' ? 'shock' : kind === 'brushfire' ? 'burn' : 'wet';
  TS.statusPower = kind === 'brushfire' ? ENV.brushBurnDps : 1; TS.statusDur = kind === 'puddleElectrified' ? 1 : 3;
  for (let j = 0; j < nq; j++) {
    const i = QE[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    hitEnemy(ctx, i, TS);
  }
}

function manaStrike(ctx: SimCtx): void {
  const p = ctx.player;
  const nq = queryCircle(ctx, p.x, p.z, ENV.manaRange, QE);
  if (nq === 0) return;
  const i = QE[ctx.rng.env.int(0, nq - 1)];
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  ctx.events.push({ t: 'chain', kind: 'manaStrike', points: [x, 14, z, x, e.y[i] + 0.5, z], elements: EL1.lightning, power: 1 });
  ctx.events.push({ t: 'burst', kind: 'manaStrike', x, y: 0.2, z, radius: ENV.manaRadius, elements: EL1.lightning, power: 1 });
  const s = resetWS(ENV.manaDamage, 'lightning', 1);
  s.status = 'shock';
  const n2 = queryCircle(ctx, x, z, ENV.manaRadius, QE);
  for (let j = 0; j < n2; j++) hitEnemy(ctx, QE[j], s);
  worldReaction(ctx, x, z, ENV.manaRadius, 'lightning', 1);
}

// ---------------------------------------------------------------------------------------------------------------
// World-zone fx behaviours
registerFx('envPuddle', (ctx, fx) => {
  // fade-out envelope; phase mirrors the linked object's state (0 normal, 1 electrified, 2 frozen, 3 steam)
  const remain = fx.life - fx.age;
  fx.power = remain < 1 ? Math.max(0, remain) : Math.min(1, fx.age / 0.3);
  const env = ctx.env;
  fx.phase = 0;
  for (let k = 0; k < env.objs.length; k++) {
    const o = env.objs[k];
    if (o.fxId !== fx.id) continue;
    fx.phase = o.stateKind === 'puddleElectrified' ? 1 : o.stateKind === 'puddleFrozen' ? 2 : o.stateKind === 'puddleSteam' ? 3 : 0;
    break;
  }
});
registerFx('envState', (_ctx, fx) => {
  const remain = fx.life - fx.age;
  fx.power = Math.min(1, fx.age / 0.15, remain / 0.3);
});
const CLOUD_SPEC: HitSpec = { amount: 0, elements: ['poison'], spellId: '', slot: -1, depth: 1 };
const DRIFT = { x: 0, z: 0 };
registerFx('envCloud', (ctx, fx) => {
  // spore cloud: drifts with wind, adds poison stacks every 0.5 s
  windDrift(ctx, DRIFT);
  fx.x += DRIFT.x * ctx.dt; fx.z += DRIFT.z * ctx.dt;
  const remain = fx.life - fx.age;
  fx.power = Math.min(1, fx.age / 0.3, remain / 0.6);
  fx.tickT -= ctx.dt;
  if (fx.tickT > 0) return;
  fx.tickT += 0.5;
  const nq = queryCircle(ctx, fx.x, fx.z, fx.radius, QE);
  CLOUD_SPEC.amount = 1; CLOUD_SPEC.elements = EL1.poison; CLOUD_SPEC.noCrit = true; CLOUD_SPEC.status = 'poison';
  CLOUD_SPEC.statusPower = 1; CLOUD_SPEC.statusDur = 4; CLOUD_SPEC.depth = 1;
  for (let j = 0; j < nq; j++) hitEnemy(ctx, QE[j], CLOUD_SPEC);
});

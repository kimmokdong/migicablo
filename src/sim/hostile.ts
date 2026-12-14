import { PATTERN_KEYS } from '../data/calamities';
// [W2] Hostile FxEntity behaviours (registered with registerFx at module load): enemy bolts, telegraphs, hostile zones,
// boss attacks. Every hostile attack is preceded by a telegraph FxEntity with hostile = true.
//
// Telegraph model (telegraphCircle / telegraphLine / telegraphRing / telegraphCone / volatileBlast):
//   phase 0 = warning: power ramps linearly 0 → 1 over the wind-up (n[0] seconds).
//   phase 1 = strike instant: set on the first step with age ≥ warn; power = 1; lasts HOSTILE.strikeFlash then dies.
//   At the strike instant the telegraph (a) deals its own damage if dmg > 0 (geometry = exactly the drawn shape) and/or
//   (b) spawns its follow-up (enemyBolt / enemyBeam / ringShock / sweepBeam / fragmentFall / summoned shardling).
//   Owner-bound telegraphs (n[1] = enemy id) die silently (no strike) if the owner dies or leaves the allowed AI states
//   (n[3] = bitmask of aiState values) before the strike — this is how stagger/freeze/knockback cancels a wind-up.
//
// FxRt.n[] layout for telegraph kinds:
//   0 warn (s) · 1 owner enemy id (0 = none) · 2 owner index hint · 3 allowed owner aiState bitmask · 4 struck flag
//   5 damage kind (DK_*) · 6 follow-up code (FU_*) · 7 follow-up life (s) · 8 follow-up damage · 9 follow-up extra
//   (bolt speed m/s | sweep beam half-width m | ring push m) · 10 element index (−1 none) · 11 shape (SH_*)
//   12 static environment index + 1 (0 = none) during wind-up, last hit time for active sweep beams
// See tools/sim/fx_fragments/W2.md for the visual contract of every kind.

import { BALANCE } from '../data/balance';
import { HOSTILE } from '../data/director';
import { ELEMENT_IDS, type ElementId } from '../data/elements';
import type { SimCtx } from './ctx';
import { EF, resolveEnemy } from './enemyStore';
import { enemyColumns, spawnEnemyOfType } from './director';
import { ENEMY_INDEX, ENEMY_TYPES } from '../data/enemies';
import { registerFx, type FxRt } from './fx';
import { damagePlayer } from './player';
import { Walk, walkAt } from '../world/types';
import { groundY, isWalkable } from './worldQuery';

export const DK_ZONE = 0, DK_PROJECTILE = 1, DK_BOSS = 2, DK_CONTACT = 3;
const DK_NAMES = ['zone', 'projectile', 'boss', 'contact'] as const;
export const FU_NONE = 0, FU_FRAGMENT = 1, FU_RING = 2, FU_BEAM = 3, FU_SWEEP = 4, FU_BOLT = 5, FU_SUMMON = 6;
export const SH_CIRCLE = 0, SH_LINE = 1, SH_RING = 2, SH_CONE = 3;

const PR = BALANCE.playerRadius;
const TAU = Math.PI * 2;

function seedFor(f: FxRt): void { f.seed = ((Math.imul(f.id, 2654435761) >>> 0) % 1000003) / 1000003; }

function elOf(idx: number): ElementId | undefined { return idx >= 0 ? ELEMENT_IDS[idx] : undefined; }
export function elIndex(el: ElementId | undefined): number { return el ? ELEMENT_IDS.indexOf(el) : -1; }

function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
}

/** Squared distance from point (px,pz) to the segment starting at (x,z) along unit (dx,dz) with length len. */
function segDist2(px: number, pz: number, x: number, z: number, dx: number, dz: number, len: number): number {
  const rx = px - x, rz = pz - z;
  let t = rx * dx + rz * dz;
  if (t < 0) t = 0; else if (t > len) t = len;
  const ex = rx - dx * t, ez = rz - dz * t;
  return ex * ex + ez * ez;
}

/** True if the player lies inside a gap of ring data (data[1] = gap half-angle, data[2] = count, data[3..] = centres). */
function inRingGap(f: FxRt, px: number, pz: number): boolean {
  const n = f.data[2] | 0;
  if (n <= 0) return false;
  const a = Math.atan2(px - f.x, pz - f.z), half = f.data[1];
  for (let k = 0; k < n; k++) if (Math.abs(wrapAngle(a - f.data[3 + k])) <= half) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------------------------
// Spawn helpers (used by enemyAI.ts, deaths.ts, boss.ts, pois.ts)

export interface TeleSpec {
  kind: 'telegraphCircle' | 'telegraphLine' | 'telegraphRing' | 'telegraphCone' | 'volatileBlast';
  x: number; z: number; y?: number; dx?: number; dz?: number;
  radius: number; length?: number; warn: number;
  dmg?: number; dmgKind?: number; element?: ElementId;
  ownerIdx?: number; ownerStates?: number;          // owner-bound cancel (bitmask of allowed aiState values)
  strikeTail?: number; // 타격 후 잔광만 유지한다. 추가 판정은 없다.
  follow?: number; followLife?: number; followDmg?: number; followExtra?: number;
  sourceEnv?: number; // 고정 물웅덩이·수정이 예고 도중 무력화되면 공격 취소
  ownerId?: string;
}

export function spawnTelegraph(ctx: SimCtx, s: TeleSpec): FxRt | null {
  const e = ctx.enemies;
  const oi = s.ownerIdx ?? -1;
  const f = ctx.fx.spawn(0, {
    kind: s.kind, x: s.x, y: s.y ?? groundY(ctx, s.x, s.z), z: s.z, dx: s.dx ?? 0, dz: s.dz ?? 1, radius: s.radius, length: s.length ?? 0,
    life: s.warn + (s.strikeTail ?? HOSTILE.strikeFlash), power: 0, phase: 0, hostile: true, dmg: s.dmg ?? 0,
    owner: oi >= 0 ? e.id[oi] : -1, ownerId: s.ownerId ?? (oi >= 0 ? ENEMY_TYPES[e.type[oi]].id : 'world'),
  });
  if (!f) return null;
  seedFor(f);
  const n = f.n;
  n[0] = Math.max(1e-3, s.warn);
  n[1] = oi >= 0 ? e.id[oi] : 0; n[2] = oi; n[3] = s.ownerStates ?? 0xff;
  n[5] = s.dmgKind ?? DK_ZONE; n[6] = s.follow ?? FU_NONE; n[7] = s.followLife ?? 0; n[8] = s.followDmg ?? 0;
  n[9] = s.followExtra ?? 0; n[10] = elIndex(s.element);
  n[12] = (s.sourceEnv ?? -1) + 1;
  n[11] = s.kind === 'telegraphLine' ? SH_LINE : s.kind === 'telegraphRing' ? SH_RING : s.kind === 'telegraphCone' ? SH_CONE : SH_CIRCLE;
  return f;
}

/** Hostile ground zone (voidPool / acidPool / emberZone): warning phase `warn`, then dps damage while inside. */
export function spawnZone(ctx: SimCtx, kind: 'voidPool' | 'acidPool' | 'emberZone', x: number, z: number, radius: number,
  life: number, warn: number, dps: number, element: ElementId | undefined, ownerId: number): FxRt | null {
  const f = ctx.fx.spawn(0, { kind, x, y: groundY(ctx, x, z), z, radius, life, power: 0, phase: 0, hostile: true, dmg: dps, owner: ownerId, ownerId: 'enemy' });
  if (!f) return null;
  seedFor(f);
  f.n[0] = Math.max(1e-3, warn); f.n[10] = elIndex(element);
  if (element) f.elements = ZONE_ELEMS[element] ?? f.elements;
  return f;
}
const ZONE_ELEMS: Partial<Record<ElementId, ElementId[]>> = { fire: ['fire'], poison: ['poison'], dark: ['dark'], gravity: ['gravity'] };

/** Tether visual from a support enemy (owner) to an ally (target). Non-damaging. */
export function spawnSupportLink(ctx: SimCtx, ownerIdx: number, targetIdx: number): FxRt | null {
  const e = ctx.enemies;
  const f = ctx.fx.spawn(0, {
    kind: 'supportLink', x: e.x[ownerIdx], y: e.y[ownerIdx], z: e.z[ownerIdx], radius: 0.15, life: HOSTILE.linkLife,
    power: 1, hostile: true, owner: e.id[ownerIdx], ownerId: 'enemy',
  });
  if (!f) return null;
  seedFor(f);
  f.n[1] = e.id[ownerIdx]; f.n[2] = ownerIdx; f.targetId = e.id[targetIdx]; f.targetIdx = targetIdx;
  linkPose(ctx, f, ownerIdx, targetIdx);
  return f;
}

// ---------------------------------------------------------------------------------------------------------------
// Behaviours

function hurt(ctx: SimCtx, f: FxRt, amount: number, kindCode: number): boolean {
  if (amount <= 0) return false;
  const attack = f.ownerId === 'shatteredGuardian' ? PATTERN_KEYS[f.data[13]-1] || ['','bossDash','bossBlink','bossPull','bossEcho','','bossReflect','bossAfter','solarDive'][f.data[12]] : '';
  return damagePlayer(ctx, amount, elOf(f.n[10]), f.x, f.z, DK_NAMES[kindCode] ?? 'zone', f.owner, f.ownerId, attack || f.kind);
}

function playerInShape(ctx: SimCtx, f: FxRt): boolean {
  const px = ctx.player.x, pz = ctx.player.z;
  const dx = px - f.x, dz = pz - f.z;
  switch (f.n[11]) {
    case SH_LINE: {
      const r = f.radius + PR;
      return segDist2(px, pz, f.x, f.z, f.dx, f.dz, f.length) <= r * r;
    }
    case SH_RING: {
      const d = Math.sqrt(dx * dx + dz * dz);
      return Math.abs(d - f.radius) <= f.data[0] * 0.5 + PR && !inRingGap(f, px, pz);
    }
    case SH_CONE: {
      const d = Math.sqrt(dx * dx + dz * dz);
      if (d > f.length + PR) return false;
      if (d < 1e-4) return true;
      return Math.abs(wrapAngle(Math.atan2(dx, dz) - Math.atan2(f.dx, f.dz))) <= f.data[0];
    }
    default: {
      const r = f.radius + PR;
      return dx * dx + dz * dz <= r * r;
    }
  }
}

function updTelegraph(ctx: SimCtx, f: FxRt): void {
  const n = f.n;
  if (n[4] === 0) {
    if (n[12]) {
      const o = ctx.env.objs[n[12] - 1];
      if (!o?.alive || o.consumed > 0 || o.stateKind === 'puddleFreeze') { ctx.fx.kill(f); return; }
    }
    if (n[1] > 0) {
      const e = ctx.enemies;
      const oi = resolveEnemy(e, n[1], n[2]);
      // the owner's own wind-up timer may end one step before the strike (float accumulation): tolerate that step
      const late = f.age + ctx.dt * 1.5 >= n[0];
      if (oi < 0 || (e.flags[oi] & EF.Falling) || (((n[3] >>> e.aiState[oi]) & 1) === 0 && !late)) { ctx.fx.kill(f); return; }
      if (oi >= 0) n[2] = oi;
    }
    if (f.age + 1e-6 < n[0]) { f.power = f.age / n[0]; f.phase = 0; return; }
    // strike instant
    n[4] = 1; f.phase = 1; f.power = 1;
    if (f.dmg > 0 && playerInShape(ctx, f)) hurt(ctx, f, f.dmg, n[5]);
    if (f.kind === 'volatileBlast') ctx.events.push({ t: 'burst', kind: 'volatileBlast', x: f.x, y: f.y, z: f.z, radius: f.radius, elements: f.elements, power: 1, hostile: true });
    if (n[6] !== FU_NONE) followUp(ctx, f);
  } else {
    f.power = Math.max(0, 1 - (f.age - n[0]) / Math.max(1e-3, f.life - n[0]));
  }
}

function followUp(ctx: SimCtx, t: FxRt): void {
  const n = t.n, code = n[6];
  let f: FxRt | null = null;
  if (code === FU_SUMMON) {
    const e = enemyColumns(ctx.enemies), i = n[2];
    if (ctx.dev.noSpawn || ctx.cfg.dev?.noSpawn || !isWalkable(ctx, t.x, t.z, false)) return;
    const c = spawnEnemyOfType(ctx, ENEMY_INDEX.shardling, t.x, t.z, { flags: EF.Seal | EF.Summoned | EF.NoXp });
    if (c < 0) return;
    e.summonParentId[c] = e.id[i]; e.summonParentHint[c] = i; e.summonCount[i]++;
    ctx.events.push({ t: 'burst', kind: 'riftSummon', x: t.x, y: t.y, z: t.z, radius: t.radius, elements: [], power: 1, hostile: true });
    return;
  } else if (code === FU_FRAGMENT) {
    f = ctx.fx.spawn(0, { kind: 'fragmentFall', x: t.x, y: t.y, z: t.z, radius: t.radius, life: HOSTILE.fragmentLife, power: 1, phase: 1, hostile: true, dmg: n[8], owner: t.owner, ownerId: t.ownerId });
  } else if (code === FU_RING) {
    f = ctx.fx.spawn(0, { kind: 'ringShock', x: t.x, y: t.y, z: t.z, radius: 0, length: t.radius, life: n[7], power: 1, phase: 1, hostile: true, dmg: n[8], owner: t.owner, ownerId: t.ownerId });
    if (f) { f.data.set(t.data); f.n[9] = n[9]; }
  } else if (code === FU_BEAM) {
    f = ctx.fx.spawn(0, { kind: 'enemyBeam', x: t.x, y: t.y, z: t.z, dx: t.dx, dz: t.dz, radius: t.radius, length: t.length, life: n[7], power: 1, phase: 1, hostile: true, dmg: n[8], owner: t.owner, ownerId: t.ownerId });
  } else if (code === FU_SWEEP) {
    const centre = Math.atan2(t.dx, t.dz), half = t.data[0], dir = t.data[1] < 0 ? -1 : 1;
    const a0 = centre - dir * half;
    f = ctx.fx.spawn(0, { kind: 'sweepBeam', x: t.x, y: t.y, z: t.z, dx: Math.sin(a0), dz: Math.cos(a0), radius: n[9], length: t.length, life: n[7], power: 1, phase: 1, hostile: true, dmg: n[8], owner: t.owner, ownerId: t.ownerId });
    if (f) { f.data[0] = a0; f.data[1] = centre + dir * half; f.n[12] = -1e9; }
  } else if (code === FU_BOLT) {
    const sp = n[9];
    f = ctx.fx.spawn(0, { kind: 'enemyBolt', x: t.x + t.dx * 0.3, y: t.y, z: t.z + t.dz * 0.3, dx: t.dx, dz: t.dz, vx: t.dx * sp, vz: t.dz * sp, radius: t.radius, life: n[7], power: 1, phase: 0, hostile: true, dmg: n[8], owner: t.owner, ownerId: t.ownerId });
  }
  if (!f) return;
  seedFor(f);
  f.data[13]=t.data[13];
  f.n[5] = n[5]; f.n[10] = n[10]; f.elements = t.elements;
}

function updBolt(ctx: SimCtx, f: FxRt): void {
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  if (walkAt(ctx.world, f.x, f.z) === Walk.Blocked || !isWalkable(ctx, f.x, f.z, true)) {
    ctx.events.push({ t: 'burst', kind: 'enemyBoltFizzle', x: f.x, y: f.y, z: f.z, radius: f.radius, elements: f.elements, power: 0.5, hostile: true });
    ctx.fx.kill(f); return;
  }
  const dx = ctx.player.x - f.x, dz = ctx.player.z - f.z, r = f.radius + PR;
  if (dx * dx + dz * dz <= r * r && hurt(ctx, f, f.dmg, DK_PROJECTILE)) ctx.fx.kill(f);
}

function updBeam(ctx: SimCtx, f: FxRt): void {
  f.power = Math.max(0, 1 - f.age / f.life);
  if (f.n[4] === 0 && f.dmg > 0) {
    const r = f.radius + PR;
    if (segDist2(ctx.player.x, ctx.player.z, f.x, f.z, f.dx, f.dz, f.length) <= r * r && hurt(ctx, f, f.dmg, f.n[5])) f.n[4] = 1;
  }
}

function updSweep(ctx: SimCtx, f: FxRt): void {
  const k = Math.min(1, f.age / f.life);
  const a = f.data[0] + (f.data[1] - f.data[0]) * k;
  f.dx = Math.sin(a); f.dz = Math.cos(a);
  f.power = k < 0.9 ? 1 : (1 - k) * 10;
  if (f.age - f.n[12] < HOSTILE.zoneTick) return;
  const r = f.radius + PR;
  if (segDist2(ctx.player.x, ctx.player.z, f.x, f.z, f.dx, f.dz, f.length) <= r * r && hurt(ctx, f, f.dmg, f.n[5])) f.n[12] = f.age;
}

function updRingShock(ctx: SimCtx, f: FxRt): void {
  const k = Math.min(1, f.age / f.life);
  f.radius = f.length * k;
  f.power = 1 - k * 0.5;
  if (f.n[4] !== 0 || f.dmg <= 0) return;
  const px = ctx.player.x, pz = ctx.player.z, dx = px - f.x, dz = pz - f.z;
  const d = Math.sqrt(dx * dx + dz * dz);
  if (Math.abs(d - f.radius) <= f.data[0] * 0.5 + PR && !inRingGap(f, px, pz) && hurt(ctx, f, f.dmg, f.n[5])) {
    f.n[4] = 1;
    if (f.n[9] > 0 && d > 1e-4) {
      const p = ctx.player;
      p.pushT = 0.22;
      p.pushVx = dx / d * f.n[9] / p.pushT;
      p.pushVz = dz / d * f.n[9] / p.pushT;
    }
  }
}

function updFragment(ctx: SimCtx, f: FxRt): void {
  f.power = Math.max(0, 1 - f.age / f.life);
  if (f.n[4] !== 0) return;
  f.n[4] = 1;
  ctx.events.push({ t: 'burst', kind: 'fragmentImpact', x: f.x, y: f.y, z: f.z, radius: f.radius, elements: f.elements, power: 1, hostile: true });
  const dx = ctx.player.x - f.x, dz = ctx.player.z - f.z, r = f.radius + PR;
  if (f.dmg > 0 && dx * dx + dz * dz <= r * r) hurt(ctx, f, f.dmg, f.n[5] || DK_BOSS);
}

function updZone(ctx: SimCtx, f: FxRt): void {
  const warn = f.n[0];
  if (f.age < warn) { f.phase = 0; f.power = f.age / warn; return; }
  if (f.phase === 0) { f.phase = 1; f.tickT = HOSTILE.zoneTick; }
  const left = f.life - f.age;
  f.power = left < HOSTILE.zoneFade ? Math.max(0, left / HOSTILE.zoneFade) : 1;
  f.tickT += ctx.dt;
  if (f.tickT < HOSTILE.zoneTick) return;
  const dx = ctx.player.x - f.x, dz = ctx.player.z - f.z, r = f.radius + PR;
  if (dx * dx + dz * dz <= r * r) { f.tickT -= HOSTILE.zoneTick; hurt(ctx, f, f.dmg * HOSTILE.zoneTick, DK_ZONE); }
  else f.tickT = HOSTILE.zoneTick; // re-entering damages immediately
}

function linkPose(ctx: SimCtx, f: FxRt, oi: number, ti: number): void {
  const e = ctx.enemies;
  f.x = e.x[oi]; f.y = e.y[oi]; f.z = e.z[oi];
  f.data[0] = e.x[ti]; f.data[1] = e.y[ti]; f.data[2] = e.z[ti];
  const dx = e.x[ti] - f.x, dz = e.z[ti] - f.z, d = Math.sqrt(dx * dx + dz * dz);
  f.length = d;
  if (d > 1e-4) { f.dx = dx / d; f.dz = dz / d; }
}

function updLink(ctx: SimCtx, f: FxRt): void {
  const e = ctx.enemies;
  const oi = resolveEnemy(e, f.n[1], f.n[2]);
  const ti = resolveEnemy(e, f.targetId, f.targetIdx);
  if (oi < 0 || ti < 0) { ctx.fx.kill(f); return; }
  f.n[2] = oi; f.targetIdx = ti;
  linkPose(ctx, f, oi, ti);
  f.power = Math.max(0, 1 - f.age / f.life);
}

/** sealField / coreGate are driven entirely by pois.ts / boss.ts (persistent, life = Infinity). */
function updPassive(_ctx: SimCtx, _f: FxRt): void {}

registerFx('telegraphCircle', updTelegraph);
registerFx('telegraphLine', updTelegraph);
registerFx('telegraphRing', updTelegraph);
registerFx('telegraphCone', updTelegraph);
registerFx('volatileBlast', updTelegraph);
registerFx('enemyBolt', updBolt);
registerFx('enemyBeam', updBeam);
registerFx('sweepBeam', updSweep);
registerFx('ringShock', updRingShock);
registerFx('fragmentFall', updFragment);
registerFx('voidPool', updZone);
registerFx('acidPool', updZone);
registerFx('emberZone', updZone);
registerFx('supportLink', updLink);
registerFx('sealField', updPassive);
registerFx('coreGate', updPassive);

/** Kill every hostile fx (boss defeat / run end). */
export function clearHostileFx(ctx: SimCtx): void {
  const a = ctx.fx.active;
  for (let i = 0; i < a.length; i++) {
    const f = a[i];
    if (f.alive && f.hostile && f.kind !== 'sealField' && f.kind !== 'coreGate') ctx.fx.kill(f);
  }
}

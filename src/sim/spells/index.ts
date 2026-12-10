// [W3] Spell framework: slots, cooldowns, targeting, behaviour dispatch, level/evolve/fuse/master rules.
import type { SimCtx, SpellSlotRt } from '../ctx';
import type { ElementId } from '../../data/elements';
import { pairKey } from '../../data/elements';
import { EVOLUTIONS, FUSIONS, SPELLS } from '../../data/spells';
import { COMBAT, REACTION_COUNT } from '../../data/reactions';
import { RESONANCE, MANA_PHASE } from '../../data/environment';
import { BEHAVIOURS } from './behaviours/index';
import { beginCast, CAST, slotSpec, hitCircle, type Target } from './common';
import { densestPoint, nearestEnemy, queryCircle, randomEnemy, strongestEnemy } from '../spatial';
import { weatherAdd, manaPhaseElement, resonanceFactor } from '../environment';
import { statusColumns } from '../statuses';

export const MAX_SPELL_SLOTS = 5;

export interface SpellRt {
  slots: SpellSlotRt[];
  lifestealBudget: number;             // HP that lifesteal may still heal (refills at COMBAT.lifestealCapPerSecond)
  srcNames: string[];                  // interned spell ids for status attribution (statuses.ts)
  castSeq: number;                     // monotonically increasing (visual seeds)
  statusEvents: number;                // status events emitted this second (cap 30/s)
  reactStepTick: number; reactStep: number;      // reactions processed this step (cap 64)
  reactSec: number; reactEvt: Int32Array;        // reaction events per kind this second (cap 40)
}

export function createSpells(ctx: SimCtx): SpellRt {
  if (ctx.enemies) statusColumns(ctx.enemies);
  return {
    slots: [], lifestealBudget: COMBAT.lifestealCapPerSecond, srcNames: [], castSeq: 0, statusEvents: 0,
    reactStepTick: -1, reactStep: 0, reactSec: -1, reactEvt: new Int32Array(REACTION_COUNT + 1),
  };
}

/** Called by W1's sim creation if present (kept for the hook convention; spells currently need no hooks). */
export function installSpellHooks(_ctx: SimCtx): void { /* no hooks needed */ }

// ---------------------------------------------------------------------------------------------------------------
// Targeting

const T: Target = { idx: -1, id: -1, x: 0, z: 0, dx: 0, dz: 1, dist: 0 };
const QT = new Int32Array(2048);
const DP = { x: 0, z: 0 };

function setDir(ctx: SimCtx, t: Target): void {
  const p = ctx.player;
  const dx = t.x - p.x, dz = t.z - p.z;
  const l = Math.hypot(dx, dz);
  t.dist = l;
  if (l > 1e-4) { t.dx = dx / l; t.dz = dz / l; }
  else { aimDir(ctx, t); }
}
function aimDir(ctx: SimCtx, t: Target): void {
  const p = ctx.player;
  const l = Math.hypot(p.aimX, p.aimZ);
  if (l > 1e-4) { t.dx = p.aimX / l; t.dz = p.aimZ / l; } else { t.dx = 0; t.dz = 1; }
}
function fromIdx(ctx: SimCtx, i: number, t: Target): boolean {
  if (i < 0) return false;
  const e = ctx.enemies;
  t.idx = i; t.id = e.id[i]; t.x = e.x[i]; t.z = e.z[i];
  setDir(ctx, t);
  return true;
}

/** Resolve the target of `def` from the player's position. False = nothing in range (cast is held). */
export function acquireTarget(ctx: SimCtx, targeting: string, range: number, t: Target, densestR = 3): boolean {
  const p = ctx.player;
  t.idx = -1; t.id = -1;
  switch (targeting) {
    case 'nearest': case 'aim': return fromIdx(ctx, nearestEnemy(ctx, p.x, p.z, range), t);
    case 'strongest': return fromIdx(ctx, strongestEnemy(ctx, p.x, p.z, range), t);
    case 'random': return fromIdx(ctx, randomEnemy(ctx, ctx.rng.combat, p.x, p.z, range), t);
    case 'farthest': {
      const n = queryCircle(ctx, p.x, p.z, range, QT);
      const e = ctx.enemies;
      let best = -1, bd = -1;
      for (let j = 0; j < n; j++) {
        const i = QT[j]; const dx = e.x[i] - p.x, dz = e.z[i] - p.z; const d = dx * dx + dz * dz;
        if (d > bd) { bd = d; best = i; }
      }
      return fromIdx(ctx, best, t);
    }
    case 'densest': {
      const n = densestPoint(ctx, p.x, p.z, range, densestR, DP);
      if (n <= 0) return fromIdx(ctx, nearestEnemy(ctx, p.x, p.z, range), t);
      t.x = DP.x; t.z = DP.z;
      const i = nearestEnemy(ctx, DP.x, DP.z, 4);
      if (i >= 0) { t.idx = i; t.id = ctx.enemies.id[i]; }
      setDir(ctx, t);
      return true;
    }
    case 'bestLine': {
      // of 8 directions (+ aim), the one whose capsule(range, 1.2) contains the most enemies
      const e = ctx.enemies;
      const n = queryCircle(ctx, p.x, p.z, range, QT);
      if (n === 0) return false;
      let bx = 0, bz = 1, bc = -1;
      const al = Math.hypot(p.aimX, p.aimZ);
      for (let d = 0; d <= 8; d++) {
        let dx: number, dz: number;
        if (d < 8) { dx = Math.sin(d * Math.PI / 4); dz = Math.cos(d * Math.PI / 4); }
        else if (al > 1e-4) { dx = p.aimX / al; dz = p.aimZ / al; } else continue;
        let c = 0;
        for (let j = 0; j < n; j++) {
          const i = QT[j]; const ex = e.x[i] - p.x, ez = e.z[i] - p.z;
          const along = ex * dx + ez * dz;
          if (along < 0) continue;
          const perp = Math.abs(ex * dz - ez * dx);
          if (perp <= 1.2 + e.radius[i]) c++;
        }
        if (c > bc) { bc = c; bx = dx; bz = dz; }
      }
      if (bc <= 0) return fromIdx(ctx, nearestEnemy(ctx, p.x, p.z, range), t);
      t.dx = bx; t.dz = bz; t.x = p.x + bx * range * 0.5; t.z = p.z + bz * range * 0.5; t.dist = range * 0.5;
      return true;
    }
    case 'self': default: {
      t.x = p.x; t.z = p.z; t.dist = 0;
      const i = nearestEnemy(ctx, p.x, p.z, range);
      if (i >= 0) {
        const e = ctx.enemies;
        t.idx = i; t.id = e.id[i];
        const dx = e.x[i] - p.x, dz = e.z[i] - p.z; const l = Math.hypot(dx, dz);
        if (l > 1e-4) { t.dx = dx / l; t.dz = dz / l; } else aimDir(ctx, t);
      } else aimDir(ctx, t);
      return true;
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Update

export function cooldownFor(ctx: SimCtx, slot: SpellSlotRt): number {
  const cd = slot.def.levels[slot.level - 1].cd;
  const red = Math.min(0.6, ctx.mods ? ctx.mods.cooldown : 0);
  const phase = manaPhaseElement(ctx) === slot.def.elements[0] ? MANA_PHASE.cooldown : 1;
  return cd * (1 - red) / (ctx.player.ultActive > 0 ? 2 : 1) * phase * (ctx.env ? ctx.env.deviceCast : 1);
}

export function updateSpells(ctx: SimCtx): void {
  const sp = ctx.spells;
  const dt = ctx.dt;
  const lsCap = COMBAT.lifestealCapPerSecond * (resonanceFactor(ctx, 'dark') > 0 ? RESONANCE.dark.lifestealCap : 1);
  sp.lifestealBudget = Math.min(lsCap, sp.lifestealBudget + lsCap * dt);
  if (!ctx.player.alive) { refreshSpellViews(ctx); return; }
  const rangeCap = weatherAdd(ctx, 'targetRangeCap') || Infinity;      // dense fog: auto-target ≤ 12 m
  for (let s = 0; s < sp.slots.length; s++) {
    const slot = sp.slots[s];
    if (slot.cooldown > 0) slot.cooldown -= dt;
    if (slot.cooldown > 0) continue;
    const def = slot.def;
    const beh = BEHAVIOURS[def.kind];
    if (!beh) { slot.cooldown = 1; continue; }
    const range = Math.min(def.range, rangeCap);
    const targeting = def.tags?.includes('bestLine') ? 'bestLine' : def.targeting;
    const dr = def.levels[slot.level - 1].dr ?? 3;
    if (!acquireTarget(ctx, targeting, range, T, dr)) { slot.cooldown = 0; continue; }
    castSlot(ctx, s, slot, range);
    // relic rule: echoCast — 15 % chance to cast once more (combat stream)
    if (ctx.mods?.rules.has('echoCast') && ctx.rng.combat.next() < COMBAT.echoCastChance) {
      if (acquireTarget(ctx, targeting, range, T, dr)) castSlot(ctx, s, slot, range);
    }
    slot.cooldownMax = cooldownFor(ctx, slot);
    slot.cooldown += slot.cooldownMax;
    if (slot.cooldown < 0) slot.cooldown = 0;
  }
  refreshSpellViews(ctx);
}

function castSlot(ctx: SimCtx, s: number, slot: SpellSlotRt, range: number): void {
  const def = slot.def;
  beginCast(ctx, s, slot, range);
  const p = def.levels[slot.level - 1];
  BEHAVIOURS[def.kind].cast(ctx, slot, p, T);
  slot.castCount++;
  const pl = ctx.player;
  pl.castPulse = 1;
  ctx.events.push({
    t: 'cast', spellId: slot.id, kind: def.fxKind, x: pl.x, y: pl.y + 1.2, z: pl.z, dx: T.dx, dz: T.dz,
    level: slot.level, tier: def.tier, elements: def.elements,
  });
}

/** Mirror slots into player.spellViews (idempotent; W1 may also refresh). */
export function refreshSpellViews(ctx: SimCtx): void {
  const pl = ctx.player;
  if (!pl || !pl.spellViews) return;
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) {
    const s = slots[k];
    const v = pl.spellViews[k] ??= { id: s.id, elements: s.def.elements, level: s.level, maxLevel: s.def.maxLevel, tier: s.def.tier, mastered: s.mastered, cooldown: 0, cooldownMax: 0, damageDealt: 0 };
    v.id = s.id; v.elements = s.def.elements; v.level = s.level; v.maxLevel = s.def.maxLevel; v.tier = s.def.tier;
    v.mastered = s.mastered; v.cooldown = Math.max(0, s.cooldown); v.cooldownMax = s.cooldownMax; v.damageDealt = s.damageDealt;
  }
  pl.spellViews.length = slots.length;
  pl.spells = pl.spellViews;
}

// ---------------------------------------------------------------------------------------------------------------
// Ownership changes

function findSlot(ctx: SimCtx, id: string): number {
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === id) return k;
  return -1;
}
function isMastered(slot: SpellSlotRt): boolean { return slot.def.tier === 0 && slot.level >= slot.def.maxLevel; }
function timeline(ctx: SimCtx, type: string, id: string): void {
  ctx.stats?.timeline.push({ time: ctx.time, type, id });
}
function makeSlot(ctx: SimCtx, id: string, level: number): SpellSlotRt {
  const def = SPELLS[id];
  const lv = Math.max(1, Math.min(def.maxLevel, Math.floor(level)));
  const slot: SpellSlotRt = {
    id, def, level: lv, mastered: false, cooldown: 0.25, cooldownMax: def.levels[lv - 1].cd, damageDealt: 0, castCount: 0,
    acquiredAt: ctx.time, state: new Float64Array(8),
  };
  slot.mastered = isMastered(slot);
  return slot;
}

export function grantSpell(ctx: SimCtx, id: string, level?: number): boolean {
  if (!Object.hasOwn(SPELLS, id)) return false;
  const k = findSlot(ctx, id);
  if (k >= 0) {
    // already owned: dev/test grants may raise the level
    const s = ctx.spells.slots[k];
    if (level === undefined || level <= s.level) return false;
    s.level = Math.min(s.def.maxLevel, Math.floor(level));
    s.mastered = isMastered(s);
    ctx.events.push({ t: 'spellChange', spellId: id, change: s.mastered ? 'master' : 'level' });
    refreshSpellViews(ctx);
    return true;
  }
  if (ctx.spells.slots.length >= MAX_SPELL_SLOTS) return false;
  const slot = makeSlot(ctx, id, level ?? 1);
  ctx.spells.slots.push(slot);
  ctx.events.push({ t: 'spellChange', spellId: id, change: 'new' });
  timeline(ctx, 'spellNew', id);
  refreshSpellViews(ctx);
  return true;
}

export function removeSpell(ctx: SimCtx, id: string): void {
  const k = findSlot(ctx, id);
  if (k < 0) return;
  ctx.spells.slots.splice(k, 1);
  // kill this spell's persistent effects (their slot index would be stale)
  const a = ctx.fx.active;
  for (let j = 0; j < a.length; j++) if (a[j].alive && a[j].spellId === id && !a[j].hostile) ctx.fx.kill(a[j]);
  refreshSpellViews(ctx);
}

export function levelUpSpell(ctx: SimCtx, id: string): boolean {
  const k = findSlot(ctx, id);
  if (k < 0) return false;
  const s = ctx.spells.slots[k];
  if (s.level >= s.def.maxLevel) return false;
  s.level++;
  s.mastered = isMastered(s);
  ctx.events.push({ t: 'spellChange', spellId: id, change: s.mastered ? 'master' : 'level' });
  timeline(ctx, s.mastered ? 'spellMaster' : 'spellLevel', id);
  refreshSpellViews(ctx);
  return true;
}

export function evolveSpell(ctx: SimCtx, fromId: string, toId: string): boolean {
  const k = findSlot(ctx, fromId);
  if (k < 0 || !Object.hasOwn(SPELLS, toId)) return false;
  const s = ctx.spells.slots[k];
  if (!s.mastered || !EVOLUTIONS.some(ev => ev.from === fromId && ev.to === toId)) return false;
  if (findSlot(ctx, toId) >= 0) return false;
  ctx.spells.slots[k] = makeSlot(ctx, toId, 1);
  ctx.events.push({ t: 'spellChange', spellId: toId, change: 'evolve' });
  timeline(ctx, 'evolve', toId);
  refreshSpellViews(ctx);
  return true;
}

/** Fuse two mastered base spells into `resultId` at Lv1. The result takes the slot of `aId`; `bId`'s slot is freed. */
export function fuseSpells(ctx: SimCtx, aId: string, bId: string, resultId: string): boolean {
  if (aId === bId || !Object.hasOwn(SPELLS, resultId)) return false;
  const ka = findSlot(ctx, aId), kb = findSlot(ctx, bId);
  if (ka < 0 || kb < 0) return false;
  const a = ctx.spells.slots[ka], b = ctx.spells.slots[kb];
  if (!a.mastered || !b.mastered) return false;
  const ea = a.def.elements[0], eb = b.def.elements[0];
  if (ea === eb) return false;
  const recipe = FUSIONS[pairKey(ea, eb)];
  if (!recipe || recipe.result !== resultId) return false;
  if (findSlot(ctx, resultId) >= 0) return false;
  ctx.spells.slots[ka] = makeSlot(ctx, resultId, 1);
  ctx.spells.slots.splice(kb, 1);
  ctx.events.push({ t: 'spellChange', spellId: resultId, change: 'fuse' });
  timeline(ctx, 'fuse', resultId);
  refreshSpellViews(ctx);
  return true;
}

export function eligibleEvolutions(ctx: SimCtx): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  for (const s of ctx.spells.slots) {
    if (!s.mastered || s.def.tier !== 0) continue;
    for (const ev of EVOLUTIONS) if (ev.from === s.id && findSlot(ctx, ev.to) < 0) out.push({ from: ev.from, to: ev.to });
  }
  return out;
}

export function eligibleFusions(ctx: SimCtx): Array<{ a: string; b: string; result: string }> {
  const out: Array<{ a: string; b: string; result: string }> = [];
  const slots = ctx.spells.slots;
  for (let i = 0; i < slots.length; i++) {
    const a = slots[i];
    if (!a.mastered || a.def.tier !== 0) continue;
    for (let j = i + 1; j < slots.length; j++) {
      const b = slots[j];
      if (!b.mastered || b.def.tier !== 0) continue;
      const ea: ElementId = a.def.elements[0], eb: ElementId = b.def.elements[0];
      if (ea === eb) continue;
      const r = FUSIONS[pairKey(ea, eb)];
      if (r && findSlot(ctx, r.result) < 0) out.push({ a: a.id, b: b.id, result: r.result });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// Ultimate

const LIGHTNING: ElementId[] = ['lightning'];
export const ULT_NOVA = { radius: 9, base: 60, perLevel: 8, knock: 8 } as const;

/** 원소 폭주 opening shock nova. */
export function ultimateNova(ctx: SimCtx): void {
  const p = ctx.player;
  const r = ULT_NOVA.radius;
  ctx.events.push({ t: 'burst', kind: 'ultimateNova', x: p.x, y: p.y + 0.5, z: p.z, radius: r, elements: LIGHTNING, power: 1 });
  CAST.slotIdx = -1;
  const fake = { id: 'ultimate', def: SPELLS.chainLightning } as SpellSlotRt;
  const s = slotSpec(fake, ULT_NOVA.base + ULT_NOVA.perLevel * (p.level || 1));
  s.spellId = 'ultimate'; s.slot = -1; s.elements = LIGHTNING; s.groundOnly = false;
  s.knock = ULT_NOVA.knock; s.originX = p.x; s.originZ = p.z; s.status = 'shock';
  hitCircle(ctx, p.x, p.z, r, s, null);
}

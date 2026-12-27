// [W3] Spell framework: slots, cooldowns, aim, input models, auto slots, behaviour dispatch, level/evolve/fuse/master rules.
// CASTING MODEL v2 (2026-12-11, GAME_DESIGN.md box 2, SPELL_DATABASE.md §0.6) — see `updateSpells` for the rules.
import type { Mods, SimCtx, SpellSlotRt } from '../ctx';
import type { SpellDef } from '../../data/defs';
import type { SpellSlotView } from '../api';
import { Walk, walkAt } from '../../world/types';
import type { ElementId } from '../../data/elements';
import { pairKey } from '../../data/elements';
import { OWNER, ownerIndex } from '../statusOwner';
import { CAST_PROFILES, EVOLUTIONS, FUSIONS, MANA, SPELLS, spellMakesHeavy, type CastProfile } from '../../data/spells';
import { AUTO_CAST_PASSIVE, PASSIVES } from '../../data/passives';
import { COMBAT, REACTION_COUNT } from '../../data/reactions';
import { RESONANCE, MANA_PHASE } from '../../data/environment';
import { BEHAVIOURS } from './behaviours/index';
import { sideOffset, CAST, beginCast, CHANNEL_OUT, steered, type Target } from './common';
import { nearestEnemy } from '../spatial';
import { weatherAdd, manaPhaseElement, resonanceFactor } from '../environment';
import { statusColumns } from '../statuses';
import type { FxRt } from '../fx';

import { MAX_SPELL_SLOTS, MAX_AUTO_SLOTS, initialAutoSlots } from '../../data/balance';
export { MAX_SPELL_SLOTS, MAX_AUTO_SLOTS };

export interface SpellRt {
  slots: SpellSlotRt[];
  lifestealBudget: number;             // HP that lifesteal may still heal (refills at COMBAT.lifestealCapPerSecond)
  srcNames: string[];                  // interned spell ids for status attribution (statuses.ts)
  castSeq: number;                     // monotonically increasing (visual seeds)
  statusEvents: number;                // status events emitted this second (cap 30/s)
  reactStepTick: number; reactStep: number;      // reactions processed this step (cap 64)
  reactSec: number; reactEvt: Int32Array;        // reaction events per kind this second (cap 40)
  // ---- casting model v2
  autoOn: boolean[];                   // per slot POSITION (not per spell): switched on (only meaningful when unlocked)
  autoCount: number;                   // unlocked auto slot positions (the last `autoCount` positions)
  manaReactSec: number; manaReactN: number;      // reaction mana refunded in the current second (cap MANA.reactionCapPerSec)
}

export function createSpells(ctx: SimCtx): SpellRt {
  if (ctx.enemies) statusColumns(ctx.enemies);
  return {
    slots: [], lifestealBudget: COMBAT.lifestealCapPerSecond, srcNames: [], castSeq: 0, statusEvents: 0,
    reactStepTick: -1, reactStep: 0, reactSec: -1, reactEvt: new Int32Array(REACTION_COUNT + 1),
    autoOn: Array<boolean>(MAX_SPELL_SLOTS).fill(false), autoCount: 0, manaReactSec: -1, manaReactN: 0,
  };
}

/** Called by W1's sim creation if present (kept for the hook convention; spells currently need no hooks). */
export function installSpellHooks(_ctx: SimCtx): void { /* no hooks needed */ }

// ---------------------------------------------------------------------------------------------------------------
// Auto slots (earned, slot-bound)

/** Unlocked auto slots: (difficulty 0 ? 1 : 0) + level of the passive `autoCast` (2 levels), max 2. */
export function autoSlotCount(ctx: SimCtx, passives: ReadonlyArray<{ id: string; level: number }> | undefined = ctx.offers?.passives): number {
  const base = initialAutoSlots(ctx.cfg?.difficulty);
  const pas = passives?.find(p => p.id === AUTO_CAST_PASSIVE);
  return Math.min(MAX_AUTO_SLOTS, base + (pas ? pas.level : 0));
}
/** Recompute the unlocked count; a newly unlocked position starts ON. */
export function syncAutoSlots(ctx: SimCtx): void {
  const sp = ctx.spells;
  const n = autoSlotCount(ctx);
  while (sp.autoCount < n) { sp.autoOn[MAX_SPELL_SLOTS - 1 - sp.autoCount] = true; sp.autoCount++; }
  if (sp.autoCount > n) sp.autoCount = n;
  if (ctx.player) ctx.player.autoSlots = sp.autoCount;
}
/** Is slot position `s` an unlocked auto slot? */
export function isAutoSlot(ctx: SimCtx, s: number): boolean {
  return s >= MAX_SPELL_SLOTS - ctx.spells.autoCount && s < MAX_SPELL_SLOTS;
}

// ---------------------------------------------------------------------------------------------------------------
// Update

const T: Target = { idx: -1, id: -1, x: 0, z: 0, dx: 0, dz: 1, dist: 0 };

export function cooldownFor(ctx: SimCtx, slot: SpellSlotRt): number {
  return cooldownValue(ctx, ctx.mods, slot.def, slot.level);
}
/** Cooldown of `def` at `level` under modifiers `mods` and the current world (mana phase, charged device). The ONE
 *  formula: cooldownFor and the stat preview (sim/statRows.ts) both use it. */
export function cooldownValue(ctx: SimCtx, mods: Mods | null | undefined, def: SpellDef, level: number): number {
  const cd = def.levels[level - 1].cd;
  const red = Math.min(0.6, mods ? mods.cooldown : 0);
  return cd * (1 - red) * cooldownWorldMul(ctx, def);
}
/** World factor of a cooldown: mana phase of the spell's first element × charged-device factor. */
export function cooldownWorldMul(ctx: SimCtx, def: SpellDef): number {
  const phase = manaPhaseElement(ctx) === def.elements[0] ? MANA_PHASE.cooldown : 1;
  return phase * (ctx.env ? ctx.env.deviceCast : 1);
}

const FALLBACK_PROFILE: CastProfile = {
  input: 'tap', aim: 'direction', shape: 'line', castType: 'aimed', range: 12, aoe: 0, mana: [0, 0, 0, 0, 0], anchor: '', prototype: false,
};
export function profileOf(slot: SpellSlotRt): CastProfile { return CAST_PROFILES[slot.id] ?? FALLBACK_PROFILE; }

/** Per-step casting — CASTING MODEL v2.
 *  A slot is HELD when its button bit is set, or when its POSITION is an unlocked auto slot that is switched on (an auto
 *  slot behaves exactly like a held button: no enemy check, no mana reserve).
 *  - rapid / tap: casts whenever held AND cooldown ≤ 0 AND mana ≥ cost (rapid: cost 0).
 *  - channel: starts when held AND mana ≥ MANA.channelMin; while held it drains mana per second (regen keeps running)
 *    and its fx follow the aim (behaviour.steer); stops on release or at 0 mana. No cooldown. Movement × channelSlow.
 *    Channelling never blocks the other slots.
 *  - sustained: no re-cast while the anchor lives. Only the persistence bonus overlaps the cooldown.
 *  A button press that cannot cast emits `castFail` once ('mana' / 'invalid' — point aim at void). Auto slots never emit it.
 *  LEGACY (InputState.cast absent): every owned slot is held, the aim is the nearest enemy within MANA.legacyAim, mana is
 *  NOT spent (free casting) — and with no enemy within MANA.legacyAim nothing is cast (no cooldown spent). */
export function updateSpells(ctx: SimCtx): void {
  const sp = ctx.spells;
  const dt = ctx.dt;
  const lsCap = COMBAT.lifestealCapPerSecond * (resonanceFactor(ctx, 'dark') > 0 ? RESONANCE.dark.lifestealCap : 1);
  sp.lifestealBudget = Math.min(lsCap, sp.lifestealBudget + lsCap * dt);
  syncAutoSlots(ctx);
  const pl = ctx.player;
  if (!pl.alive) { for (const s of sp.slots) stopChannel(s); refreshSpellViews(ctx); return; }
  if (ctx.dev?.infiniteMana) pl.mana = pl.maxMana;                  // playtest panel only
  const rangeCap = weatherAdd(ctx, 'targetRangeCap') || Infinity;      // dense fog: reach ≤ 12 m
  const ci = ctx.cast;
  const legacy = !ci || ci.legacy;
  const free = legacy || pl.mana === undefined;
  if (ci) ci.failSent &= ci.held & ci.prevHeld;           // a released (or newly pressed) button may report again
  const legacyIdle = legacy && nearestEnemy(ctx, pl.x, pl.z, MANA.legacyAim) < 0;
  let channelling = false;
  for (let s = 0; s < sp.slots.length; s++) {
    const slot = sp.slots[s];
    const def = slot.def;
    const prof = profileOf(slot);
    const bit = 1 << s;
    const pressed = !legacy && (ci.held & bit) !== 0;
    const held = legacy ? !legacyIdle : pressed || (isAutoSlot(ctx, s) && sp.autoOn[s]);
    const range = Math.min(prof.range, rangeCap);
    // 지속형은 연장된 구간에만 대기 시간을 차감한다. 효과가 끝나기 전에는 재시전할 수 없다.
    if (prof.input === 'sustained' && slot.activeT > 0) {
      slot.activeT = sustainLeft(ctx, slot, prof.anchor);
      if (slot.activeT > 0) {
        if (slot.activeT <= slot.cooldownOverlap) slot.cooldown = Math.max(0, slot.cooldown - dt);
        continue;
      }
    }
    if (slot.cooldown > 0) slot.cooldown -= dt;
    if (ctx.dev?.noCooldown && slot.cooldown > DEV_MIN_COOLDOWN) slot.cooldown = DEV_MIN_COOLDOWN;   // playtest panel only
    const beh = BEHAVIOURS[def.kind];
    if (!beh) { slot.cooldown = 1; continue; }
    if (prof.input === 'channel') {
      if (updateChannel(ctx, s, slot, prof, held, pressed, free, range)) channelling = true;
      continue;
    }
    if (!held || slot.cooldown > 0) continue;
    const cost = free ? 0 : slot.manaCost;
    if (cost > pl.mana + 1e-6) { if (pressed) castFail(ctx, s, 'mana'); continue; }
    if (resolveAim(ctx, prof, range, T) !== AIM_OK) { slot.cooldown = 0; if (pressed) castFail(ctx, s, 'invalid'); continue; }
    castSlot(ctx, s, slot, range, pressed ? 'manual' : 'auto');
    if (cost > 0) { const b = pl.mana; pl.mana = Math.max(0, pl.mana - cost); if (ctx.stats) ctx.stats.manaSpent = (ctx.stats.manaSpent ?? 0) + b - pl.mana; }
    pl.faceAimT = MANA.faceAimT; pl.faceAimX = T.dx; pl.faceAimZ = T.dz;
    // relic rule: echoCast — 15 % chance to cast once more (combat stream), free (not for sustained effects)
    if (prof.input !== 'sustained' && ctx.mods?.rules.has('echoCast') && ctx.rng.combat.next() < COMBAT.echoCastChance) {
      if (resolveAim(ctx, prof, range, T) === AIM_OK) castSlot(ctx, s, slot, range, 'echo');
    }
    slot.cooldownMax = cooldownFor(ctx, slot);
    slot.cooldown += slot.cooldownMax;
    if (slot.cooldown < 0) slot.cooldown = 0;
    if (prof.input === 'sustained') {
      slot.activeT = sustainLeft(ctx, slot, prof.anchor);
      slot.activeMax = slot.activeT;
      const seal = ctx.offers?.passives.find(p => p.id === 'persistence');
      const bonus = seal ? PASSIVES.persistence.levels[seal.level - 1].duration ?? 0 : 0;
      // 시전 시점에 고정한다. 준비·종료 연출과 유물로 늘어난 시간은 제외한다.
      const params = def.levels[slot.level - 1];
      const life = prof.anchor === 'miasmaTrail' ? params.dur ?? 5
        : prof.anchor === 'galeStorm' ? params.dur ?? 6 : params.life ?? 0;
      slot.cooldownOverlap = Math.min(life, slot.activeMax / (1 + (ctx.mods?.duration ?? 0))) * bonus;
    }
  }
  pl.channelT = channelling ? 0.1 : 0;
  refreshSpellViews(ctx);
}

/** Seconds left of a sustained effect: the longest remaining life among this spell's alive `anchor` fx. */
function sustainLeft(ctx: SimCtx, slot: SpellSlotRt, anchor: string): number {
  if (!anchor) return 0;
  const a = ctx.fx.active;
  let left = 0;
  for (let k = 0; k < a.length; k++) {
    const f = a[k];
    if (!f.alive || f.hostile || f.kind !== anchor || f.spellId !== slot.id) continue;
    const l = f.life - f.age;
    if (l > left) left = l;
  }
  return left;
}

// ---- channel
function liveChannel(slot: SpellSlotRt): boolean {
  const c = slot.chan;
  if (c.length === 0) return false;
  const f = c[0];
  if (!f.alive || f.id !== slot.chanIds[0] || f.phase === 2) { stopChannel(slot); return false; }
  return true;
}
/** End a channel now (fx fade out over 0.15 s). */
export function stopChannel(slot: SpellSlotRt): void {
  for (let k = 0; k < slot.chan.length; k++) {
    const f = slot.chan[k];
    if (f.alive && f.id === slot.chanIds[k] && f.phase !== 2) { f.phase = 2; f.life = Math.min(f.life, f.age + 0.15); }
  }
  slot.chan.length = 0; slot.chanIds.length = 0; slot.activeT = 0;
}
/** Mana per second drained by a channel slot (after the manaCost mod). */
export function channelDrain(ctx: SimCtx, slot: SpellSlotRt): number {
  return manaValue(profileOf(slot), slot.level, ctx.mods) * devManaMul(ctx, slot.id);
}
/** Playtest panel mana multiplier of spell `id` (1 when unset — always in a normal run). */
function devManaMul(ctx: SimCtx, id: string): number { return ctx.dev?.manaMul?.[id] ?? 1; }
/** Playtest `noCooldown`: the shortest cooldown a cast keeps (s), so a held tap spell does not fire every step. */
export const DEV_MIN_COOLDOWN = 0.12;
/** Profile mana at `level` (per cast; per second for channels) after the manaCost modifier of `mods`. The ONE formula
 *  for manaCostOf / channelDrain and the stat preview. */
export function manaValue(prof: CastProfile, level: number, mods: Mods | null | undefined): number {
  const base = prof.mana[Math.min(prof.mana.length, level) - 1] ?? 0;
  return base * (1 - (mods ? mods.manaCost : 0));
}

function updateChannel(ctx: SimCtx, s: number, slot: SpellSlotRt, prof: CastProfile, held: boolean, pressed: boolean, free: boolean, range: number): boolean {
  const pl = ctx.player;
  const beh = BEHAVIOURS[slot.def.kind];
  if (liveChannel(slot)) {
    if (!held) { stopChannel(slot); return false; }
    // runs dry: this step's drain is not affordable → mana to 0 and stop (regen alone never keeps a channel alive;
    // while still held it restarts once mana is back at MANA.channelMin)
    const stepCost = free ? 0 : channelDrain(ctx, slot) * ctx.dt;
    if (stepCost > 0 && pl.mana < stepCost) { if (ctx.stats) ctx.stats.manaSpent = (ctx.stats.manaSpent ?? 0) + pl.mana; pl.mana = 0; stopChannel(slot); return false; }
    const ok = resolveAim(ctx, prof, range, T) === AIM_OK;
    beginCast(ctx, s, slot, range, true);
    for (let k = 0; k < slot.chan.length; k++) {
      const f = slot.chan[k];
      if (!f.alive || f.id !== slot.chanIds[k]) continue;
      if (ok && beh.steer) beh.steer(ctx, slot, f, T, k);
      steered(ctx, f);
    }
    if (stepCost > 0) { const b = pl.mana; pl.mana = Math.max(0, pl.mana - stepCost); if (ctx.stats) ctx.stats.manaSpent = (ctx.stats.manaSpent ?? 0) + b - pl.mana; }
    slot.activeT += ctx.dt;
    if (ok) { pl.faceAimT = MANA.faceAimT; pl.faceAimX = T.dx; pl.faceAimZ = T.dz; }
    return true;
  }
  if (!held || slot.cooldown > 0) return false;
  if (!free && pl.mana < MANA.channelMin) { if (pressed) castFail(ctx, s, 'mana'); return false; }
  if (resolveAim(ctx, prof, range, T) !== AIM_OK) { if (pressed) castFail(ctx, s, 'invalid'); return false; }
  CHANNEL_OUT.length = 0;
  castSlot(ctx, s, slot, range, pressed ? 'manual' : 'auto');
  for (const f of CHANNEL_OUT) { slot.chan.push(f); slot.chanIds.push(f.id); steered(ctx, f); }
  CHANNEL_OUT.length = 0;
  slot.activeT = 0;
  pl.faceAimT = MANA.faceAimT; pl.faceAimX = T.dx; pl.faceAimZ = T.dz;
  return slot.chan.length > 0;
}

export const AIM_OK = 0, AIM_INVALID = 2;

function castFail(ctx: SimCtx, slot: number, reason: 'mana' | 'invalid'): void {
  const ci = ctx.cast, bit = 1 << slot;
  if (!ci || (ci.failSent & bit) !== 0) return;
  ci.failSent |= bit;
  ctx.events.push({ t: 'castFail', slot, reason });
}

/** Ground aim: the aim point if walkable, else the nearest walkable cell centre within GROUND_SNAP m (written to t).
 *  false = nothing walkable nearby. */
const GROUND_SNAP = 2;
function snapGround(ctx: SimCtx, t: Target): boolean {
  const w = ctx.world;
  if (walkAt(w, t.x, t.z) === Walk.Open) return true;
  const c = w.cell, n = Math.ceil(GROUND_SNAP / c);
  let bd = Infinity, bx = 0, bz = 0;
  for (let dz = -n; dz <= n; dz++) for (let dx = -n; dx <= n; dx++) {
    const x = t.x + dx * c, z = t.z + dz * c;
    const d = Math.hypot(dx * c, dz * c);
    if (d > GROUND_SNAP || d >= bd || walkAt(w, x, z) !== Walk.Open) continue;
    bd = d; bx = x; bz = z;
  }
  if (bd === Infinity) return false;
  t.x = bx; t.z = bz;
  return true;
}

/** Aim resolution: aim point (input, else the nearest enemy within MANA.legacyAim, else ahead) clamped to `range`.
 *  direction: t.dx/dz toward it, t.x/z = the clamped point · point: snapped to walkable ground (else AIM_INVALID) ·
 *  none: centred on the player, direction = aim. t.idx = the enemy nearest the point within MANA.snap (info only). */
export function resolveAim(ctx: SimCtx, prof: CastProfile | undefined, range: number, t: Target): number {
  const p = ctx.player, ci = ctx.cast;
  let ax: number, az: number;
  if (ci && ci.hasAim && !ci.legacy) { ax = ci.aimX; az = ci.aimZ; }
  else {
    const i = nearestEnemy(ctx, p.x, p.z, MANA.legacyAim);
    if (i >= 0) { ax = ctx.enemies.x[i]; az = ctx.enemies.z[i]; }
    else { ax = p.x + p.aimX * range * 0.5; az = p.z + p.aimZ * range * 0.5; }
  }
  let dx = ax - p.x, dz = az - p.z;
  let d = Math.hypot(dx, dz);
  if (d > 1e-3) { dx /= d; dz /= d; } else { const l = Math.hypot(p.aimX, p.aimZ) || 1; dx = p.aimX / l; dz = p.aimZ / l; d = 0; }
  if (d > range) d = range;
  t.dx = dx; t.dz = dz; t.dist = d; t.x = p.x + dx * d; t.z = p.z + dz * d; t.idx = -1; t.id = -1;
  const aim = prof?.aim ?? 'direction';
  if (aim === 'none') { t.x = p.x; t.z = p.z; t.dist = 0; return AIM_OK; }
  if (aim === 'point' && !snapGround(ctx, t)) return AIM_INVALID;
  let i = nearestEnemy(ctx, t.x, t.z, MANA.snap);
  if (i >= 0) {
    const e = ctx.enemies;
    if (Math.hypot(e.x[i] - p.x, e.z[i] - p.z) > range + e.radius[i]) i = -1;
  }
  if (i >= 0) { t.idx = i; t.id = ctx.enemies.id[i]; }
  return AIM_OK;
}

function castSlot(ctx: SimCtx, s: number, slot: SpellSlotRt, range: number, source: 'manual' | 'auto' | 'echo'): void {
  const def = slot.def;
  beginCast(ctx, s, slot, range);
  const p = def.levels[slot.level - 1];
  const prevOwner = OWNER.cur;
  OWNER.cur = ownerIndex(ctx.spells.srcNames, slot.id);          // reaction ownership: the cast's own statuses
  BEHAVIOURS[def.kind].cast(ctx, slot, p, T, source === 'echo');
  if (slot.id === 'hellfire' || slot.id === 'blackFlame' || slot.id === 'crystalConductor') {
    // 부가 발사는 전도탑 카운터, 마나, 에코, 시전 횟수를 진행하지 않는다.
    for (let k = 0; k < CAST.extra; k++) {
      const off = sideOffset(k), a = off * (slot.id === 'crystalConductor' ? 0.07 : 0.13), c = Math.cos(a), sn = Math.sin(a);
      BEHAVIOURS[def.kind].cast(ctx, slot, p, { ...T,
        x: T.x + T.dz * off * 1.7, z: T.z - T.dx * off * 1.7,
        dx: c * T.dx + sn * T.dz, dz: c * T.dz - sn * T.dx }, true);
    }
  }
  OWNER.cur = prevOwner;
  slot.castCount++;
  const pl = ctx.player;
  pl.castPulse = 1;
  ctx.events.push({
    t: 'cast', manualSlot: source === 'manual' ? s : undefined, spellId: slot.id, kind: def.fxKind, x: pl.x, y: pl.y + 1.2, z: pl.z, dx: T.dx, dz: T.dz,
    level: slot.level, tier: def.tier, elements: def.elements,
  });
}

/** Mana a slot needs per cast at its current level (after the manaCost mod). Channel: MANA.channelMin (to start). */
export function manaCostOf(ctx: SimCtx, slot: SpellSlotRt): number {
  const prof = profileOf(slot);
  if (prof.input === 'channel') return MANA.channelMin;
  return manaValue(prof, slot.level, ctx.mods) * devManaMul(ctx, slot.id);
}

/** Write one slot's public view (cooldowns + casting fields). Reticle `aoe` = the real hit radius at the aim point
 *  (level radius param when the spell has one, × area mods), so the reticle never lies. */
export function fillSlotView(ctx: SimCtx, s: SpellSlotRt, v: SpellSlotView, pos = -1): void {
  v.id = s.id; v.elements = s.def.elements; v.level = s.level; v.maxLevel = s.def.maxLevel; v.tier = s.def.tier;
  v.mastered = s.mastered; v.cooldown = Math.max(0, s.cooldown); v.cooldownMax = s.cooldownMax; v.damageDealt = s.damageDealt;
  const prof = profileOf(s);
  s.manaCost = manaCostOf(ctx, s);
  v.manaCost = s.manaCost;
  v.cooldownOverlap = prof.input === 'sustained' ? s.cooldownOverlap : undefined;
  v.crystalCharge = s.id === 'crystalConductor' ? s.state[0] : undefined;
  const k = pos >= 0 ? pos : ctx.spells.slots.indexOf(s);
  const capable = k >= 0 && isAutoSlot(ctx, k);
  v.autoCapable = capable;
  v.heavy = spellMakesHeavy(s.id);
  v.auto = capable && ctx.spells.autoOn[k];
  v.input = prof.input; v.aim = prof.aim; v.shape = prof.shape;
  v.castType = prof.castType;
  v.range = prof.range;
  v.aoe = reticleAoe(prof, s.def, s.level, ctx.mods);
  if (prof.input === 'channel') {
    const drain = channelDrain(ctx, s);
    v.manaPerSec = drain;
    const on = s.chan.length > 0;
    const mana = ctx.player?.mana ?? 0, maxMana = ctx.player?.maxMana ?? MANA.max;
    v.active = on ? (drain > 0 ? Math.max(0.01, mana / drain) : 1) : 0;
    v.activeMax = drain > 0 ? maxMana / drain : 0;
  } else if (prof.input === 'sustained') {
    v.manaPerSec = 0; v.active = Math.max(0, s.activeT); v.activeMax = s.activeT > 0 ? s.activeMax : 0;
  } else { v.manaPerSec = 0; v.active = 0; v.activeMax = 0; }
}

/** Reticle radius at the aim point (m): the level radius param when the spell has one, × area mods; 0 = none. The ONE
 *  formula for SpellSlotView.aoe and the stat preview row 'aoe'. */
export function reticleAoe(prof: CastProfile, def: SpellDef, level: number, mods: Mods | null | undefined): number {
  let aoe = prof.aoe;
  if (aoe > 0) {
    const lvR = def.levels[level - 1].radius;
    if (lvR !== undefined && prof.prototype) aoe = lvR;
    const area = 1 + (mods ? mods.area : 0);
    aoe *= ['eyeOfStorm','eclipse','toxicCondensate','sanctuaryMonolith'].includes(def.id) ? Math.sqrt(area) : area;
  }
  return aoe;
}

/** Mirror slots into player.spellViews (idempotent; sim.ts refreshes them too). */
export function refreshSpellViews(ctx: SimCtx): void {
  const pl = ctx.player;
  if (!pl || !pl.spellViews) return;
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) {
    const s = slots[k];
    const v = pl.spellViews[k] ??= { id: s.id, elements: s.def.elements, level: s.level, maxLevel: s.def.maxLevel, tier: s.def.tier, mastered: s.mastered, cooldown: 0, cooldownMax: 0, damageDealt: 0 };
    fillSlotView(ctx, s, v, k);
  }
  pl.spellViews.length = slots.length;
  pl.spells = pl.spellViews;
}

/** Switch an unlocked auto slot POSITION on/off (positions that are not unlocked auto slots are ignored). */
export function setAutoCast(ctx: SimCtx, slot: number, on: boolean): void {
  syncAutoSlots(ctx);
  if (!isAutoSlot(ctx, slot)) return;
  ctx.spells.autoOn[slot] = !!on;
  refreshSpellViews(ctx);
}

/** Swap two slots (which spell sits on which button). Cooldowns / levels / running channels travel with the spell;
 *  the auto flags stay with the POSITIONS. */
export function swapSlots(ctx: SimCtx, a: number, b: number): void {
  const sl = ctx.spells.slots;
  if (a === b || a < 0 || b < 0 || a >= sl.length || b >= sl.length) return;
  const t = sl[a]; sl[a] = sl[b]; sl[b] = t;
  // persistent effects remember their slot index (owner) for stats: remap
  const fx = ctx.fx.active;
  for (let k = 0; k < fx.length; k++) {
    const f = fx[k];
    if (!f.alive || f.hostile) continue;
    if (f.owner === a) f.owner = b; else if (f.owner === b) f.owner = a;
  }
  refreshSpellViews(ctx);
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
    acquiredAt: ctx.time, state: new Float64Array(8), manaCost: 0,
    activeT: 0, activeMax: 0, cooldownOverlap: 0, chan: [] as FxRt[], chanIds: [], refunded: -1,
  };
  slot.manaCost = manaCostOf(ctx, slot);
  slot.mastered = isMastered(slot);
  return slot;
}
/** A slot is replaced (evolve / fuse / remove): end its channel. */
function retire(slot: SpellSlotRt): void { stopChannel(slot); }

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
  retire(ctx.spells.slots[k]);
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
  retire(s);
  ctx.spells.slots[k] = makeSlot(ctx, toId, 1);
  ctx.events.push({ t: 'spellChange', spellId: toId, change: 'evolve', slot: k });
  timeline(ctx, 'evolve', toId);
  refreshSpellViews(ctx);
  return true;
}

/** Elemental-altar replace (M2, GAME_DESIGN v2 box item 5b): the owned base spell `oldId` leaves and the base spell
 *  `newId` takes ITS slot (the position's auto flag stays) at `level` (clamped 1..maxLevel). Both must be tier 0;
 *  `newId` must not be owned. Emits spellChange 'new' for the new spell. */
export function replaceSpell(ctx: SimCtx, oldId: string, newId: string, level: number): boolean {
  if (oldId === newId || !Object.hasOwn(SPELLS, newId) || SPELLS[newId].tier !== 0) return false;
  const k = findSlot(ctx, oldId);
  if (k < 0 || findSlot(ctx, newId) >= 0) return false;
  const old = ctx.spells.slots[k];
  if (old.def.tier !== 0) return false;
  retire(old);
  const a = ctx.fx.active;
  for (let j = 0; j < a.length; j++) if (a[j].alive && a[j].spellId === oldId && !a[j].hostile) ctx.fx.kill(a[j]);
  ctx.spells.slots[k] = makeSlot(ctx, newId, level);
  ctx.events.push({ t: 'spellChange', spellId: newId, change: 'new' });
  timeline(ctx, 'spellNew', newId);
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
  retire(a); retire(b);
  ctx.spells.slots[ka] = makeSlot(ctx, resultId, 1);
  ctx.spells.slots.splice(kb, 1);
  ctx.events.push({ t: 'spellChange', spellId: resultId, change: 'fuse', slot: kb < ka ? ka - 1 : ka, removedSlot: kb });
  timeline(ctx, 'fuse', resultId);
  refreshSpellViews(ctx);
  return true;
}

/** Playtest panel only (sim.dev.setSlot): put spell `id` at slot POSITION `k` at `level` (clamped 1..maxLevel; evolved /
 *  fused forms are always 1). Owned elsewhere → the two slots swap first. An occupied position is replaced (its channel
 *  ends, its effects are removed). A position past the last owned slot appends (slots are dense: no holes). Bypasses
 *  every offer rule (mastery, element pool, recipes). Returns the position used, or -1. */
export function devSetSlot(ctx: SimCtx, k: number, id: string, level: number): number {
  if (!Object.hasOwn(SPELLS, id)) return -1;
  const sl = ctx.spells.slots;
  k = Math.max(0, Math.min(MAX_SPELL_SLOTS - 1, Math.floor(k)));
  const other = findSlot(ctx, id);
  if (other >= 0 && other !== k) {
    if (k < sl.length) swapSlots(ctx, other, k);
    else k = other;                                       // already owned and the target is past the end: stays put
  }
  if (findSlot(ctx, id) === k) {                          // owned here: set the level (up or down)
    const s = sl[k], lv = Math.max(1, Math.min(s.def.maxLevel, Math.floor(level)));
    if (lv !== s.level) {
      s.level = lv; s.mastered = isMastered(s);
      ctx.events.push({ t: 'spellChange', spellId: id, change: s.mastered ? 'master' : 'level' });
    }
    refreshSpellViews(ctx);
    return k;
  }
  if (k < sl.length) {
    const old = sl[k];
    retire(old);
    const a = ctx.fx.active;
    for (let j = 0; j < a.length; j++) if (a[j].alive && a[j].spellId === old.id && !a[j].hostile) ctx.fx.kill(a[j]);
    sl[k] = makeSlot(ctx, id, level);
  } else {
    if (sl.length >= MAX_SPELL_SLOTS) return -1;
    k = sl.length;
    sl.push(makeSlot(ctx, id, level));
  }
  ctx.events.push({ t: 'spellChange', spellId: id, change: 'new' });
  timeline(ctx, 'spellNew', id);
  refreshSpellViews(ctx);
  return k;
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

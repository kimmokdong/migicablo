// [W4] Modifier aggregation from character + passives + relics; passive/relic ownership.
import { BALANCE } from '../data/balance';
import { researchLevels } from '../data/research';
import { MANA } from '../data/spells/cast';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import type { ModPatch } from '../data/defs';
import { ELEMENT_IDS, ELEMENTS } from '../data/elements';
import { MAX_PASSIVE_SLOTS, PASSIVES, passiveCap } from '../data/passives';
import { RELICS, RELIC_GRANTS, RELIC_MAX_HP_MULTIPLIERS } from '../data/relics';
import type { SimCtx, Mods } from './ctx';

const ZERO = {
  damage: 0, cooldown: 0, area: 0, duration: 0, projSpeed: 0, projectileWidth: 0, projectiles: 0, pierce: 0, chains: 0,
  critChance: 0, critMul: 0, statusPotency: 0, statusDuration: 0, reactionPotency: 0, moveSpeed: 0, maxHp: 0,
  armor: 0, regen: 0, pickupRadius: 0, dashCharges: 0, dashCooldown: 0, xpGain: 0, shieldOnKill: 0,
  lifesteal: 0, offerCards: 0, luck: 0, maxMana: 0, manaRegen: 0, manaCost: 0,
} satisfies Omit<Mods, 'elemDamage' | 'rules'>;
/** Scalar ModValues keys in a fixed order (also used by offers.ts to describe passive/relic cards). */
export const STAT_KEYS = Object.keys(ZERO) as Array<keyof typeof ZERO>;
export const MAX_COOLDOWN_REDUCTION = 0.6;

export function runCharacter(ctx: Pick<SimCtx, 'cfg'>) {
  return Object.hasOwn(CHARACTERS, ctx.cfg.characterId) ? CHARACTERS[ctx.cfg.characterId] : CHARACTERS[DEFAULT_CHARACTER];
}

export function createMods(): Mods {
  return { ...ZERO, elemDamage: new Float32Array(ELEMENT_IDS.length), rules: new Set() };
}

/** Who contributes to the modifiers (stat preview breakdown): the character, each passive at its level, each relic. */
export interface ModSource { source: 'character' | 'research' | 'passive' | 'relic'; id: string; level?: number; patch: ModPatch }
/** What modifiers are computed from (the owned passives / relics, or a hypothetical set for a card preview). */
export interface ModLoadout {
  passives: ReadonlyArray<{ id: string; level: number }>;
  relics: ReadonlyArray<{ id: string }>;
  maxHpMultiplier: number;             // persistent curse multiplier (cursed altar)
}
/** The sources of a loadout, in the order recomputeMods adds them. */
export function modSources(ctx: Pick<SimCtx, 'cfg'>, lo: ModLoadout): ModSource[] {
  const ch = runCharacter(ctx);
  const out: ModSource[] = [{ source: 'character', id: ch.id, patch: ch.patch }];
  if (ctx.cfg.research) {
    const r = researchLevels(ctx.cfg.research);
    out.push({ source: 'research', id: 'memory', patch: {
      maxHp: ch.baseHp * r.health / 10, damage: r.damage / 20, moveSpeed: r.move * 0.04,
      maxMana: r.mana * 10, manaRegen: MANA.regen * r.regen / 20, cooldown: r.cooldown * 0.04,
      xpGain: r.experience / 20, pickupRadius: r.pickup * 0.15,
    } });
  }
  for (const { id, level } of lo.passives) out.push({ source: 'passive', id, level, patch: PASSIVES[id].levels[level - 1] });
  for (const { id } of lo.relics) out.push({ source: 'relic', id, patch: RELICS[id].patch });
  return out;
}
/** Pure aggregation (no ctx mutation): fills `out` with the capped modifiers of `lo` and returns the max-HP multiplier.
 *  `out.maxHp` is the FLAT bonus here (recomputeMods rewrites it to maxHp − baseMaxHp after the multiplier). */
export function aggregateMods(ctx: Pick<SimCtx, 'cfg'>, lo: ModLoadout, out: Mods): number {
  Object.assign(out, ZERO);
  out.elemDamage.fill(0);
  out.rules.clear();
  let maxHpMultiplier = lo.maxHpMultiplier;
  for (const src of modSources(ctx, lo)) {
    addPatch(out, src.patch);
    if (src.source === 'relic') maxHpMultiplier *= RELIC_MAX_HP_MULTIPLIERS[src.id] ?? 1;
  }
  out.cooldown = Math.min(MAX_COOLDOWN_REDUCTION, out.cooldown);
  out.dashCooldown = Math.min(MAX_COOLDOWN_REDUCTION, out.dashCooldown);
  out.armor = Math.min(BALANCE.maxArmor, out.armor);
  out.critChance = Math.min(1, out.critChance);
  out.lifesteal = Math.min(0.5, out.lifesteal);
  out.manaCost = Math.min(MANA.costCap, Math.max(0, out.manaCost));
  return maxHpMultiplier;
}

function addPatch(mods: Mods, patch: ModPatch): void {
  for (const key of STAT_KEYS) mods[key] += patch[key] ?? 0;
  if (patch.elemDamage) {
    for (const id of ELEMENT_IDS) mods.elemDamage[ELEMENTS[id].index] += patch.elemDamage[id] ?? 0;
  }
  if (patch.rules) for (const rule of patch.rules) mods.rules.add(rule);
}

export function recomputeMods(ctx: SimCtx): void {
  const { mods, player, offers } = ctx;
  const maxHpMultiplier = aggregateMods(ctx, offers, mods);
  // mana axes (casting model v2): max mana keeps the current fraction, regen is base + bonus
  const maxMana = Math.max(1, MANA.max + mods.maxMana);
  if (player.maxMana !== undefined && player.maxMana !== maxMana) {
    const ratio = player.maxMana > 0 ? (player.mana ?? 0) / player.maxMana : 1;
    player.maxMana = maxMana; player.mana = Math.min(maxMana, Math.max(0, ratio * maxMana));
  }
  if (player.manaRegen !== undefined) player.manaRegen = Math.max(0, MANA.regen + mods.manaRegen);

  const hpRatio = player.maxHp > 0 ? player.hp / player.maxHp : 1;
  const maxHp = Math.max(1, (player.baseMaxHp + mods.maxHp) * maxHpMultiplier);
  mods.maxHp = maxHp - player.baseMaxHp;
  player.maxHp = maxHp;
  player.hp = maxHp * Math.min(1, Math.max(0, hpRatio));
  player.shield = Math.min(player.shield, maxHp * BALANCE.maxShieldFraction);
  player.moveSpeed = player.baseMoveSpeed * (1 + mods.moveSpeed);
  player.pickupRadius = BALANCE.pickupRadius * (1 + mods.pickupRadius);
  player.armor = BALANCE.playerArmor + mods.armor;
  const dashChargesMax = 1 + mods.dashCharges;
  player.dashCharges = Math.min(dashChargesMax, player.dashCharges + Math.max(0, dashChargesMax - player.dashChargesMax));
  player.dashChargesMax = dashChargesMax;

  for (let i = 0; i < offers.passives.length; i++) {
    const { id, level } = offers.passives[i];
    const view = player.passiveViews[i] ??= { id, level };
    view.id = id;
    view.level = level;
  }
  player.passiveViews.length = offers.passives.length;
  for (let i = 0; i < offers.relics.length; i++) {
    const { id } = offers.relics[i];
    const view = player.relicViews[i] ??= { id };
    view.id = id;
  }
  player.relicViews.length = offers.relics.length;
  player.passives = player.passiveViews;
  player.relics = player.relicViews;
}

export function grantPassive(ctx: SimCtx, id: string): boolean {
  if (!Object.hasOwn(PASSIVES, id)) return false;
  const { passives } = ctx.offers;
  const owned = passives.find(p => p.id === id);
  if (owned) {
    if (owned.level >= passiveCap(id, ctx.cfg.difficulty)) return false;
    owned.level++;
  } else {
    if (passives.length >= MAX_PASSIVE_SLOTS) return false;
    passives.push({ id, level: 1 });
  }
  recomputeMods(ctx);
  ctx.stats?.timeline.push({ time: ctx.time, type: owned ? 'passiveLevel' : 'passive', id });
  return true;
}

export function grantRelic(ctx: SimCtx, id: string): boolean {
  if (!Object.hasOwn(RELICS, id) || ctx.offers.relics.some(relic => relic.id === id)) return false;
  ctx.offers.relics.push({ id });
  const grant = RELIC_GRANTS[id];
  if (grant) {
    ctx.player.rerolls += grant.rerolls ?? 0;
    ctx.player.banishes += grant.banishes ?? 0;
  }
  recomputeMods(ctx);
  ctx.stats?.timeline.push({ time: ctx.time, type: 'relic', id });
  ctx.events.push({ t: 'announce', key: 'announce.relic', params: { id } });
  return true;
}

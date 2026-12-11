// [W4] Modifier aggregation from character + passives + relics; passive/relic ownership.
import { BALANCE } from '../data/balance';
import { MANA } from '../data/spells/cast';
import { CHARACTERS, DEFAULT_CHARACTER } from '../data/characters';
import type { ModPatch } from '../data/defs';
import { ELEMENT_IDS, ELEMENTS } from '../data/elements';
import { MAX_PASSIVE_SLOTS, PASSIVES } from '../data/passives';
import { RELICS, RELIC_GRANTS, RELIC_MAX_HP_MULTIPLIERS } from '../data/relics';
import type { SimCtx, Mods } from './ctx';

const ZERO = {
  damage: 0, cooldown: 0, area: 0, duration: 0, projSpeed: 0, projectiles: 0, pierce: 0, chains: 0,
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

function addPatch(mods: Mods, patch: ModPatch): void {
  for (const key of STAT_KEYS) mods[key] += patch[key] ?? 0;
  if (patch.elemDamage) {
    for (const id of ELEMENT_IDS) mods.elemDamage[ELEMENTS[id].index] += patch.elemDamage[id] ?? 0;
  }
  if (patch.rules) for (const rule of patch.rules) mods.rules.add(rule);
}

export function recomputeMods(ctx: SimCtx): void {
  const { mods, player, offers } = ctx;
  Object.assign(mods, ZERO);
  mods.elemDamage.fill(0);
  mods.rules.clear();
  addPatch(mods, runCharacter(ctx).patch);
  for (const { id, level } of offers.passives) addPatch(mods, PASSIVES[id].levels[level - 1]);
  let maxHpMultiplier = offers.maxHpMultiplier;
  for (const { id } of offers.relics) {
    addPatch(mods, RELICS[id].patch);
    maxHpMultiplier *= RELIC_MAX_HP_MULTIPLIERS[id] ?? 1;
  }
  mods.cooldown = Math.min(MAX_COOLDOWN_REDUCTION, mods.cooldown);
  mods.dashCooldown = Math.min(MAX_COOLDOWN_REDUCTION, mods.dashCooldown);
  mods.armor = Math.min(BALANCE.maxArmor, mods.armor);
  mods.critChance = Math.min(1, mods.critChance);
  mods.lifesteal = Math.min(0.5, mods.lifesteal);
  mods.manaCost = Math.min(MANA.costCap, Math.max(0, mods.manaCost));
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
    if (owned.level === PASSIVES[id].maxLevel) return false;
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
    ctx.player.catalysts += grant.catalysts ?? 0;
  }
  recomputeMods(ctx);
  ctx.stats?.timeline.push({ time: ctx.time, type: 'relic', id });
  ctx.events.push({ t: 'announce', key: 'announce.relic', params: { id } });
  return true;
}

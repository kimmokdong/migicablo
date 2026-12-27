import { isLaunch } from '../data/spellTraits';
// [W4] Offer generation (GAME_DESIGN §5.3) + resolution: level-up, chest, altar, seal, crucible, cursed altar.
// Every random decision here uses ONLY ctx.rng.offers (the element pool uses its own seed-derived Rng),
// so other systems never perturb offers and vice versa.
//
// Structure (testable without the whole sim):
//   buildElementPool(seed, charElement, resonance)  pure — per-run 7-element pool (세계의 마력)
//   generateCards(input, rng)                         pure — weighted draw incl. element variety, mastery odds, filler
//   beginMasteryLevel / noteMasteryShown / endMasteryLevel   pure — mastery guarantee + pity bookkeeping
//   levelUpCandidates(ctx) / masteryCandidates(ctx)  ctx → weighted cards (weights per §5.3)
// Card `lines` format: see tools/sim/fx_fragments/W4.md ("key" or "key|k=v;k2=v2", values are numbers or ids).
import { Rng } from '../core/rng';
import { LAW_IDS, WORLD_LAWS, lawCard, type WorldLawId } from '../data/worldLaws';
import type { ModPatch, PassiveDef, RelicDef, SpellDef } from '../data/defs';
import { ELEMENT_IDS, ELEMENTS, pairKey, type ElementId } from '../data/elements';
import { ENEMY_TYPES } from '../data/enemies';
import { AUTO_CAST_PASSIVE, MAX_PASSIVE_SLOTS, PASSIVES, passiveCap } from '../data/passives';
import { RELICS, RELIC_GRANTS, RELIC_MAX_HP_MULTIPLIERS } from '../data/relics';
import { memoryRecipe, MEMORY_WEIGHT } from '../data/inheritance';
import { BASE_SPELL_BY_ELEMENT, CAST_PROFILES, FUSIONS, SPELLS } from '../data/spells';
import type { Weather } from '../world/types';
import type { GrowthOption, Offer, OfferCard, PassiveView, RelicView } from './api';
import type { SimCtx } from './ctx';
import { hitEnemy } from './combat';
import { grantPassive, grantRelic, recomputeMods, runCharacter, STAT_KEYS } from './mods';
import { vacuumXp } from './pickups';
import { addShield, healPlayer } from './player';
import { queryCircle } from './spatial';
import {
  eligibleEvolutions, eligibleFusions, evolveSpell, fuseSpells, grantSpell, levelUpSpell, MAX_SPELL_SLOTS, replaceSpell,
} from './spells';

// ---------------------------------------------------------------------------------------------------------------
// Tuning (all offer numbers live here)
export const OFFER_TUNING = {
  poolSize: 7,
  baseCards: 3,
  maxSameElement: 2,            // never 3 cards sharing an element unless nothing else is available
  weightOwned: 2.5,             // owned-and-not-maxed spell / passive
  weightFusePartner: 1.2,       // element that fuses with an owned base spell at ≥ fusePartnerFromLevel (and is not itself mastered)
  fusePartnerFromLevel: 3,      // M2: the partner weight starts at Lv3 of an owned base spell (the fuse card still needs both Lv5)
  weightFuseParent: 1.3,        // 보유 조합의 성장 보정. 한쪽이 Lv3 이상일 때 적용
  weightResonance: 1.3,         // run's resonant element
  weightNewPassive: 0.45,       // per unowned passive (bot-tuned: 12 passives at ×1 crowded out new spells)
  masteryChance: 0.35,          // per eligible mastery option per level-up after the first guarantee
  masteryPity: 3,               // level-ups without a mastery card before it is guaranteed again
  startRerolls: 2, startBanishes: 2,
  skipHeal: 0.05,               // fraction of maxHp
  specialHeal: 0.30,            // filler card: heal fraction
  specialRerolls: 1,
  specialShards: 7,
  passiveChestChance: 0.25,     // unguarded chest: chance to be a passive-upgrade chest instead of a relic choice
  relicChoices: 3,
  altarMaxCards: 3,
  relicRarityWeights: [55, 32, 11, 2] as readonly number[],  // common, rare, epic, legendary (before boost/luck)
  curseMaxHpMultiplier: 0.8,    // cursed altar cost A: −20% max HP (persistent)
  curseInstability: 1,          // cursed altar cost B: +1 instability
  dashNova: { radius: 3, damage: 12, knock: 5 },
};

// ---------------------------------------------------------------------------------------------------------------
// Runtime state
type CurseCost = 'maxHp' | 'instability';
interface OfferRequest {
  reason: Offer['reason'];
  element?: ElementId;
  poi?: number;
  onChosen?: () => void;
  curseCost?: CurseCost;
  passiveChest?: boolean;
}

export interface MasteryTracker {
  seen: Set<string>;            // mastery card keys offered since they became eligible
  misses: number;               // consecutive level-ups with eligible options but no mastery card shown
  hadEligible: boolean;         // current level-up had ≥ 1 eligible option
  shown: boolean;               // current level-up showed ≥ 1 mastery card (incl. rerolls/banish redraws)
}

export interface OfferRt {
  laws: WorldLawId[];
  lawReady: Partial<Record<WorldLawId, number>>;
  pending: Offer | null;
  pool: ElementId[];            // per-run element pool (세계의 마력), element-index order
  passives: PassiveView[];      // owned passives (authoritative; mods.ts mirrors into player.passiveViews)
  relics: RelicView[];          // owned relics (authoritative)
  maxHpMultiplier: number;      // persistent curse multiplier (cursed altar maxHp cost)
  banished: Set<string>;        // banished card ids (spell / passive / relic / special ids)
  queue: OfferRequest[];        // non-level-up offers waiting (FIFO, served before pending level-ups)
  active: OfferRequest | null;  // request behind `pending`
  nextId: number;
  mastery: MasteryTracker;
  // casting model v2: the passive `autoCast` is offered at least once within the first AUTO_CAST_BY level-ups
  levelUps: number;             // level-up offers opened so far
  autoCastShown: boolean;       // an autoCast card was shown in a level-up offer
}

/** The autoCast passive card is forced into the AUTO_CAST_BY-th level-up offer if it was not shown before (and is not
 *  owned / banished / blocked by full passive slots). Normal weights otherwise. */
export const AUTO_CAST_BY = 4;

const MASTERY_KINDS: ReadonlySet<OfferCard['kind']> = new Set(['evolve', 'fuse', 'legendary']);

export function createMasteryTracker(): MasteryTracker {
  return { seen: new Set(), misses: 0, hadEligible: false, shown: false };
}

/** Pure: per-run 7-element pool. Always contains the character element and the resonant element; the rest are drawn
 *  from Rng(`${seed}/pool`). Returned in element-index order. */
export function buildElementPool(seed: string, characterElement: ElementId, resonance: ElementId, goal?: string): ElementId[] {
  const pool: ElementId[] = [characterElement];
  if (resonance !== characterElement) pool.push(resonance);
  // 7칸 안에서만 재료를 확보한다. 이미 포함된 원소와 나머지 추첨 순서를 유지한다.
  const recipe = memoryRecipe(goal);
  if (recipe) for (const e of [recipe.a, recipe.b]) if (!pool.includes(e)) pool.push(e);
  const rest = ELEMENT_IDS.filter(e => !pool.includes(e));
  new Rng(`${seed}/pool`).shuffle(rest);
  for (const e of rest) {
    if (pool.length >= OFFER_TUNING.poolSize) break;
    pool.push(e);
  }
  return pool.sort((a, b) => ELEMENTS[a].index - ELEMENTS[b].index);
}

export function createOffers(ctx: SimCtx): OfferRt {
  const pool = buildElementPool(ctx.cfg.seed, runCharacter(ctx).element, ctx.world.environment.resonance, ctx.cfg.memoryGoal);
  // Per-run reroll/banish budget (relics add more at grant). Only set if the player already exists.
  if (ctx.player) {
    ctx.player.rerolls = OFFER_TUNING.startRerolls;
    ctx.player.banishes = OFFER_TUNING.startBanishes;
  }
  return {
    pending: null, pool, passives: [], relics: [], laws: [], lawReady: {}, maxHpMultiplier: 1, banished: new Set(), queue: [], active: null,
    nextId: 1, mastery: createMasteryTracker(), levelUps: 0, autoCastShown: false,
  };
}

/** The run's element pool (W1 announces it at run start; UI briefing card shows it). */
export function elementPool(ctx: SimCtx): readonly ElementId[] { return ctx.offers.pool; }

// ---------------------------------------------------------------------------------------------------------------
// Mastery guarantee / pity (pure)

/** Call at the start of each level-up offer with the keys of all currently eligible mastery cards. Returns the keys of
 *  which at least one MUST be offered (unseen options, or every option when the pity counter is due), else null. */
export function beginMasteryLevel(t: MasteryTracker, eligibleKeys: readonly string[]): readonly string[] | null {
  for (const key of [...t.seen]) if (!eligibleKeys.includes(key)) t.seen.delete(key);
  t.hadEligible = eligibleKeys.length > 0;
  t.shown = false;
  if (!t.hadEligible) return null;
  const unseen = eligibleKeys.filter(key => !t.seen.has(key));
  if (unseen.length > 0) return unseen;
  return t.misses >= OFFER_TUNING.masteryPity ? eligibleKeys : null;
}
export function noteMasteryShown(t: MasteryTracker, cards: readonly OfferCard[]): void {
  for (const card of cards) {
    if (!MASTERY_KINDS.has(card.kind)) continue;
    t.seen.add(card.key);
    t.shown = true;
  }
}
export function endMasteryLevel(t: MasteryTracker): void {
  t.misses = t.hadEligible && !t.shown ? t.misses + 1 : 0;
}

// ---------------------------------------------------------------------------------------------------------------
// Pure card draw

export interface WeightedCard { card: OfferCard; weight: number }
export interface OfferGenInput {
  count: number;
  candidates: WeightedCard[];   // regular cards (spells, passives, relics)
  mastery?: WeightedCard[];     // evolve/fuse options: each appears with masteryChance
  guaranteed?: WeightedCard[];  // one of these is drawn first (mastery guarantee / pity)
  filler?: WeightedCard[];      // special cards, only when candidates run out
  keep?: readonly OfferCard[];  // cards already in the offer (banish redraw)
  rarityBoost?: number;         // relic draws: + rarity tiers (guarded chest)
  luck?: number;                // relic draws: shifts rarity weights toward rare (×(1+luck)^tier)
}

/** Draw `count` distinct cards (by key). Keeps ≤ maxSameElement cards per element whenever an alternative exists. */
export function generateCards(input: OfferGenInput, rng: Rng): OfferCard[] {
  const cards = [...(input.keep ?? [])];
  const keys = new Set(cards.map(card => card.key));
  const counts = new Map<ElementId, number>();
  const addCounts = (card: OfferCard) => {
    for (const element of card.elements) counts.set(element, (counts.get(element) ?? 0) + 1);
  };
  cards.forEach(addCounts);
  const fits = ({ card }: WeightedCard) => card.elements.every(e => (counts.get(e) ?? 0) < OFFER_TUNING.maxSameElement);
  const available = (group: readonly WeightedCard[]) => group.filter(({ card, weight }) => weight > 0 && !keys.has(card.key));
  const take = (group: readonly WeightedCard[], strictVariety = false): boolean => {
    let options = available(group);
    const varied = options.filter(fits);
    if (varied.length > 0 || strictVariety) options = varied;
    if (options.length === 0) return false;
    if (input.rarityBoost !== undefined && options.every(o => o.card.kind === 'relic')) {
      const luck = input.luck ?? 0;
      const weights = OFFER_TUNING.relicRarityWeights;
      const tier = rng.weighted([0, 1, 2, 3], t => weights[t] * Math.pow(1 + luck, t));
      const rolled = Math.min(3, tier + input.rarityBoost);
      // Nearest available rarity to the roll (ties → higher rarity).
      let best = options[0].card.rarity;
      for (const { card } of options) {
        const d = Math.abs(card.rarity - rolled), bd = Math.abs(best - rolled);
        if (d < bd || (d === bd && card.rarity > best)) best = card.rarity;
      }
      options = options.filter(({ card }) => card.rarity === best);
    }
    const { card } = rng.weighted(options, option => option.weight);
    cards.push(card);
    keys.add(card.key);
    addCounts(card);
    return true;
  };

  if (cards.length < input.count && input.guaranteed) {
    // fourth pass: a newly eligible fusion and a newly eligible evolution each get their own place, so the fuse card
    // is guaranteed in the next offer without crowding out the evolve card (before: one card of the two)
    const fuses = input.guaranteed.filter(g => g.card.kind !== 'evolve'), evolves = input.guaranteed.filter(g => g.card.kind === 'evolve');
    if (fuses.length > 0 && evolves.length > 0) { take(fuses); if (cards.length < input.count - 1) take(evolves); }
    else take(input.guaranteed);
  }
  // Independent 35% roll per remaining eligible mastery option.
  const rolled = available(input.mastery ?? []).filter(() => rng.chance(OFFER_TUNING.masteryChance));
  while (cards.length < input.count) {
    if (take(rolled, true)) continue;                          // rolled mastery cards that keep element variety
    const regularVaried = available(input.candidates).some(fits);
    if (!regularVaried && take(rolled)) continue;             // forced: only same-element options remain
    if (take(input.candidates)) continue;
    if (take(input.filler ?? [])) continue;
    break;
  }
  return cards;
}

// ---------------------------------------------------------------------------------------------------------------
// Card builders

const WEATHER_HINTS: Partial<Record<Weather, Partial<Record<ElementId, string>>>> = {
  rain: { water: 'env.rain.boostsWet', lightning: 'env.rain.conducts', ice: 'env.rain.flashFreeze', fire: 'env.rain.dampensBurn' },
  gale: { wind: 'env.gale.boostsWind', fire: 'env.gale.spreadsFire' },
  coldSnap: { ice: 'env.coldSnap.boostsChill' },
  heatWave: { fire: 'env.heatWave.boostsBurn' },
  fog: { dark: 'env.fog.boostsDark' },
  lowGravity: { gravity: 'env.lowGravity.boostsPull', wind: 'env.lowGravity.longAirborne' },
  manaStorm: { lightning: 'env.manaStorm.boostsLightning' },
  crystalResonance: { light: 'env.crystalResonance.boostsLight' },
  // combat v3: no dark hint — the rift only widens gravity (ENV.dimensionalRift.gravityRadius); nothing boosts dark there
  dimensionalRift: { gravity: 'env.dimensionalRift.boostsGravity' },
};

const num = (n: number) => Math.round(n * 1000) / 1000;
const weighted = (card: OfferCard, weight = 1): WeightedCard => ({ card, weight });

function spellSynergy(ctx: SimCtx, def: SpellDef, consumes?: string[]): OfferCard['synergy'] {
  const environment = ctx.world.environment;
  let env: string | undefined;
  for (const element of def.elements) env ??= WEATHER_HINTS[environment.weather]?.[element];
  if (!env && def.elements.includes(environment.resonance)) env = `env.resonance|element=${environment.resonance}`;
  const { dominant, minor } = ctx.world.ecology;
  const favoured: string[] = [];
  const unfavoured: string[] = [];
  for (const enemy of ENEMY_TYPES) {
    if (enemy.noSpawn) continue;
    const present = dominant.includes(enemy.family) || minor.includes(enemy.family)
      || dominant.includes(enemy.id) || minor.includes(enemy.id);
    if (!present) continue;
    if (def.elements.some(e => (enemy.elementMul[e] ?? 1) > 1)) favoured.push(enemy.id);
    if (def.elements.some(e => (enemy.elementMul[e] ?? 1) < 1)) unfavoured.push(enemy.id);
  }
  let partners: string[];
  if (consumes) partners = consumes;
  else if (def.tier === 0) {
    partners = ctx.spells.slots
      .filter(s => s.id !== def.id && s.def.tier === 0 && FUSIONS[pairKey(def.elements[0], s.def.elements[0])] !== undefined)
      .map(s => s.id);
  } else partners = [];
  return { env, favoured, unfavoured, partners };
}

/** Spell card. fromLevel = current level (0 = not owned; the consumed spell's level for evolve). */
function spellCard(ctx: SimCtx, def: SpellDef, kind: OfferCard['kind'], fromLevel: number, consumes?: string[]): OfferCard {
  const toLevel = kind === 'spellLevel' ? fromLevel + 1 : 1;
  const lines = [...(def.levelLines[toLevel - 1] ?? [`${def.i18n}.lv${toLevel}`])];
  const prevDef = kind === 'evolve' && consumes ? SPELLS[consumes[0]] : kind === 'spellLevel' ? def : undefined;
  const prev = prevDef?.levels[fromLevel - 1];
  const next = def.levels[toLevel - 1];
  if (next) {
    // a channel has no cooldown (its `cd` is the damage tick) — the card shows damage only
    const channel = CAST_PROFILES[def.id]?.input === 'channel';
    if (prev) {
      if (!channel) lines.push(`stat.cooldown|from=${num(prev.cd)};to=${num(next.cd)}`);
      lines.push(`stat.damage|from=${num(prev.dmg)};to=${num(next.dmg)}`);
    } else {
      if (!channel) lines.push(`stat.cooldown|to=${num(next.cd)}`);
      lines.push(`stat.damage|to=${num(next.dmg)}`);
    }
  }
  if (kind === 'evolve' && consumes) lines.push(`card.evolve.from|id=${consumes[0]}`);
  if ((kind === 'fuse' || kind === 'legendary') && consumes) lines.push(`card.fuse.consumes|a=${consumes[0]};b=${consumes[1]}`);
  if (kind === 'spellLevel' && toLevel === def.maxLevel && def.tier === 0) lines.push('card.mastery');
  const rarity: OfferCard['rarity'] = kind === 'legendary' ? 3 : kind === 'evolve' || kind === 'fuse' ? 2
    : kind === 'spellLevel' && toLevel === def.maxLevel ? 1 : 0;
  return {
    key: `${kind}:${def.id}`, kind, id: def.id, elements: def.elements, fromLevel, toLevel, rarity,
    consumes, lines, synergy: spellSynergy(ctx, def, consumes),
  };
}

/** `bonus.<stat>|from=a;to=b` lines for every scalar stat in `next` (relative to `prev`), plus rules/elemDamage. */
function patchLines(lines: string[], next: ModPatch, prev?: ModPatch): void {
  for (const key of STAT_KEYS) {
    const to = next[key];
    if (to === undefined) continue;
    const from = prev?.[key] ?? 0;
    if (to !== from) lines.push(prev ? `bonus.${key}|from=${num(from)};to=${num(to)}` : `bonus.${key}|to=${num(to)}`);
  }
  if (next.elemDamage) {
    for (const element of ELEMENT_IDS) {
      const to = next.elemDamage[element];
      if (to !== undefined && to !== (prev?.elemDamage?.[element] ?? 0)) lines.push(`bonus.elemDamage|element=${element};to=${num(to)}`);
    }
  }
  for (const rule of next.rules ?? []) if (!prev?.rules?.includes(rule)) lines.push(`rule.${rule}`);
}

function passiveCard(def: PassiveDef, fromLevel: number, difficulty: number): OfferCard {
  const kind = fromLevel > 0 ? 'passiveLevel' : 'newPassive';
  const toLevel = fromLevel + 1;
  const lines = [...(def.levelLines[toLevel - 1] ?? [`${def.i18n}.lv${toLevel}`])];
  patchLines(lines, def.levels[toLevel - 1], fromLevel > 0 ? def.levels[fromLevel - 1] : undefined);
  return {
    key: `${kind}:${def.id}`, kind, id: def.id, elements: [], fromLevel, toLevel,
    rarity: toLevel === passiveCap(def.id, difficulty) ? 1 : 0, lines,
  };
}

function relicCard(def: RelicDef, curse?: CurseCost): OfferCard {
  const lines = [...def.lines];
  patchLines(lines, def.patch);
  const hpMul = RELIC_MAX_HP_MULTIPLIERS[def.id];
  if (hpMul !== undefined) lines.push(`bonus.maxHpMul|to=${num(hpMul)}`);
  const grant = RELIC_GRANTS[def.id];
  if (grant?.rerolls) lines.push(`card.grant.rerolls|amount=${grant.rerolls}`);
  if (grant?.banishes) lines.push(`card.grant.banishes|amount=${grant.banishes}`);
  if (curse === 'maxHp') lines.push(`card.curse.maxHp|percent=${num((1 - OFFER_TUNING.curseMaxHpMultiplier) * 100)}`);
  if (curse === 'instability') lines.push(`card.curse.instability|amount=${OFFER_TUNING.curseInstability}`);
  return { key: `relic:${def.id}`, kind: 'relic', id: def.id, elements: [], fromLevel: 0, toLevel: 1, rarity: def.rarity, lines };
}

const FILLER: WeightedCard[] = [
  { id: 'heal', line: `card.special.heal|percent=${num(OFFER_TUNING.specialHeal * 100)}` },
  { id: 'reroll', line: `card.special.reroll|amount=${OFFER_TUNING.specialRerolls}` },
  { id: 'shards', line: `card.special.shards|amount=${OFFER_TUNING.specialShards}` },
].map(({ id, line }) => weighted({
  key: `special:${id}`, kind: 'special', id, elements: [], fromLevel: 0, toLevel: 0, rarity: 0, lines: [line],
}));

// ---------------------------------------------------------------------------------------------------------------
// Candidates

function spellCandidates(ctx: SimCtx): WeightedCard[] {
  const { slots } = ctx.spells;
  const resonance = ctx.world.environment.resonance;
  const masteredElements: ElementId[] = [];
  const anchorElements: ElementId[] = [];               // owned base spells at ≥ fusePartnerFromLevel (M2: from Lv3)
  for (const s of slots) {
    if (s.def.tier !== 0) continue;
    if (s.mastered) masteredElements.push(s.def.elements[0]);
    if (s.level >= OFFER_TUNING.fusePartnerFromLevel) anchorElements.push(s.def.elements[0]);
  }
  const isFusePartner = (e: ElementId) => !masteredElements.includes(e)
    && anchorElements.some(m => m !== e && FUSIONS[pairKey(e, m)] !== undefined);
  const affinity = (def: SpellDef) => (def.elements.includes(resonance) ? OFFER_TUNING.weightResonance : 1)
    * (def.tier === 0 && isFusePartner(def.elements[0]) ? OFFER_TUNING.weightFusePartner : 1);

  // fourth pass: the second fusion parent catches up — ×weightFuseParent on a base spell's level-up while an owned base
  // spell it fuses with exists and either of the two is at ≥ fusePartnerFromLevel (Lv3)
  const fuseParent = (slot: typeof slots[number]) => slot.def.tier === 0 && slots.some(t => t !== slot && t.def.tier === 0
    && t.def.elements[0] !== slot.def.elements[0] && FUSIONS[pairKey(slot.def.elements[0], t.def.elements[0])] !== undefined
    && Math.max(t.level, slot.level) >= OFFER_TUNING.fusePartnerFromLevel);
  const cards: WeightedCard[] = [];
  for (const slot of slots) {
    if (slot.level < slot.def.maxLevel) {
      cards.push(weighted(spellCard(ctx, slot.def, 'spellLevel', slot.level),
        OFFER_TUNING.weightOwned * affinity(slot.def) * (fuseParent(slot) ? OFFER_TUNING.weightFuseParent : 1)));
    }
  }
  if (slots.length < MAX_SPELL_SLOTS) {               // slots full → no new spell cards (fusion frees a slot)
    for (const element of ctx.offers.pool) {
      const id = BASE_SPELL_BY_ELEMENT[element];
      if (!id || !SPELLS[id]) continue;
      // Not offered while a single-element spell of this element (base or its evolution) is owned.
      if (slots.some(s => s.id === id || (s.def.elements.length === 1 && s.def.elements[0] === element))) continue;
      cards.push(weighted(spellCard(ctx, SPELLS[id], 'newSpell', 0), affinity(SPELLS[id])));
    }
  }
  return cards;
}

/** Altar replace (M2): with all spell slots full, the base spell of `element` can replace one owned base spell. Which one:
 *  the owned tier-0 spell with the lowest level (ties → the later slot), never the only rapid spell when another
 *  candidate exists. The new spell starts at ceil(old level / 2) (min 1) in the same slot. At most one card (one base
 *  spell per element); none when a single-element spell of that element is owned or no tier-0 spell is owned. */
export function replacePlan(ctx: SimCtx, element: ElementId): { newId: string; oldId: string; level: number } | null {
  const { slots } = ctx.spells;
  if (slots.length < MAX_SPELL_SLOTS) return null;
  const newId = BASE_SPELL_BY_ELEMENT[element];
  if (!newId || !SPELLS[newId]) return null;
  if (slots.some(s => s.id === newId || (s.def.elements.length === 1 && s.def.elements[0] === element))) return null;
  const rapid = (id: string) => CAST_PROFILES[id]?.input === 'rapid';
  const rapidOwned = slots.filter(s => rapid(s.id)).length;
  let best = -1;
  const pick = (skipSoleRapid: boolean) => {
    best = -1;
    for (let k = 0; k < slots.length; k++) {
      const s = slots[k];
      if (s.def.tier !== 0) continue;
      if (skipSoleRapid && rapidOwned === 1 && rapid(s.id)) continue;
      if (best < 0 || s.level <= slots[best].level) best = k;        // `<=`: ties → the later slot
    }
  };
  pick(true);
  if (best < 0) pick(false);
  if (best < 0) return null;
  const old = slots[best];
  return { newId, oldId: old.id, level: Math.max(1, Math.min(SPELLS[newId].maxLevel, Math.ceil(old.level / 2))) };
}

function replaceCard(ctx: SimCtx, plan: { newId: string; oldId: string; level: number }): OfferCard {
  const def = SPELLS[plan.newId];
  const lines = [...(def.levelLines[0] ?? [`${def.i18n}.lv1`])];
  const row = def.levels[plan.level - 1];
  if (row) {
    if (CAST_PROFILES[def.id]?.input !== 'channel') lines.push(`stat.cooldown|to=${num(row.cd)}`);
    lines.push(`stat.damage|to=${num(row.dmg)}`);
  }
  lines.push(`card.replace.from|old=${plan.oldId};n=${plan.level}`);
  return {
    key: `replaceSpell:${def.id}`, kind: 'replaceSpell', id: def.id, elements: def.elements, fromLevel: 0, toLevel: plan.level,
    rarity: 0, consumes: [plan.oldId], lines, synergy: spellSynergy(ctx, def),
  };
}

function passiveCandidates(ctx: SimCtx): WeightedCard[] {
  const owned = ctx.offers.passives;
  const cards: WeightedCard[] = [];
  for (const id in PASSIVES) {
    const def = PASSIVES[id];
    const have = owned.find(p => p.id === id);
    if (have) {
      if (have.level < passiveCap(id, ctx.cfg.difficulty)) cards.push(weighted(passiveCard(def, have.level, ctx.cfg.difficulty), OFFER_TUNING.weightOwned));
    } else if (owned.length < MAX_PASSIVE_SLOTS) {
      cards.push(weighted(passiveCard(def, 0, ctx.cfg.difficulty), OFFER_TUNING.weightNewPassive * (id === 'multicast' && !ctx.spells.slots.some(s => isLaunch(s.id)) ? 0.05 : 1)));
    }
  }
  return cards;
}

/** Evolve / fuse / legendary cards for every option W3 reports as eligible. */
export function masteryCandidates(ctx: SimCtx): WeightedCard[] {
  const cards: WeightedCard[] = [];
  for (const { from, to } of eligibleEvolutions(ctx)) {
    const slot = ctx.spells.slots.find(s => s.id === from);
    if (slot && SPELLS[to]) cards.push(weighted(spellCard(ctx, SPELLS[to], 'evolve', slot.level, [from])));
  }
  for (const { a, b, result } of eligibleFusions(ctx)) {
    const def = SPELLS[result];
    if (def) cards.push(weighted(spellCard(ctx, def, def.tier === 4 ? 'legendary' : 'fuse', 0, [a, b])));
  }
  return allowed(ctx, cards);
}

function evolutionCandidates(ctx: SimCtx): WeightedCard[] {
  return masteryCandidates(ctx).filter(({ card }) => card.kind === 'evolve');
}

/** SimApi.growthOptions (2026-12-12): per owned slot, the evolve / fuse options exactly as masteryCandidates (the
 *  offer path) sees them; a recipe option the filters drop is reported as `blocked` instead. */
export function growthOptions(ctx: SimCtx): GrowthOption[] {
  const slots = ctx.spells.slots;
  const allowedCards = masteryCandidates(ctx).map(({ card }) => card);
  const ok = (id: string, consumes: string[]) => allowedCards.some(c => c.id === id && c.consumes?.length === consumes.length && consumes.every(x => c.consumes!.includes(x)));
  const why = (id: string): GrowthOption['blocked'] => ctx.offers.banished.has(id) ? 'banished' : 'elementPool';
  const out: GrowthOption[] = slots.map((s, k) => ({ slot: k, spellId: s.id }));
  const at = (id: string) => slots.findIndex(s => s.id === id);
  for (const { from, to } of eligibleEvolutions(ctx)) {
    const o = out[at(from)];
    if (ok(to, [from])) o.evolve = to; else o.blocked ??= why(to);
  }
  for (const { a, b, result } of eligibleFusions(ctx)) {
    const ka = at(a), kb = at(b);
    if (!ok(result, [a, b])) { out[ka].blocked ??= why(result); out[kb].blocked ??= why(result); continue; }
    (out[ka].fuse ??= []).push({ partnerSlot: kb, result });
    (out[kb].fuse ??= []).push({ partnerSlot: ka, result });
  }
  return out;
}

/** Removes banished cards and cards with an element outside the run pool (weight 0 in §5.3 terms). */
function allowed(ctx: SimCtx, cards: WeightedCard[]): WeightedCard[] {
  const { banished, pool } = ctx.offers;
  return cards.filter(({ card }) => !banished.has(card.id) && card.elements.every(e => pool.includes(e)));
}

/** Regular level-up candidates (spells + passives), weighted per §5.3, already filtered by pool/banish. */
export function levelUpCandidates(ctx: SimCtx): WeightedCard[] {
  const candidates = allowed(ctx, [...spellCandidates(ctx), ...passiveCandidates(ctx)]);
  const goal = memoryRecipe(ctx.cfg.memoryGoal);
  if (goal && !ctx.spells.slots.some(s => s.id === goal.result)) {
    for (const c of candidates) {
      const {kind,id} = c.card;
      if ((kind === 'newSpell' || kind === 'spellLevel') &&
          (id === BASE_SPELL_BY_ELEMENT[goal.a] || id === BASE_SPELL_BY_ELEMENT[goal.b])) {
        c.weight *= MEMORY_WEIGHT;
      }
    }
  }
  return candidates;
}

function relicCandidates(ctx: SimCtx, request: OfferRequest): WeightedCard[] {
  const source = request.reason;
  if (source !== 'chest' && source !== 'cursedAltar') return [];
  const owned = (id: string) => ctx.offers.relics.some(r => r.id === id);
  const out: WeightedCard[] = [];
  for (const id in RELICS) {
    const def = RELICS[id];
    if (owned(id) || !(def.source ?? ['chest']).includes(source)) continue;
    out.push(weighted(relicCard(def, request.curseCost)));
  }
  // Cursed altar fallback once every cursed relic is owned: any remaining legendary relic.
  if (source === 'cursedAltar' && out.length === 0) {
    for (const id in RELICS) if (!owned(id) && RELICS[id].rarity === 3) out.push(weighted(relicCard(RELICS[id], request.curseCost)));
  }
  return allowed(ctx, out);
}

function isGuarded(ctx: SimCtx, request: OfferRequest): boolean {
  return request.poi !== undefined && ctx.world.pois.some(p => p.id === request.poi && p.kind === 'guardedChest');
}

/** Build the card list for a request. `guaranteedKeys` only for the first draw of a level-up offer. */
function cardsFor(ctx: SimCtx, request: OfferRequest, guaranteedKeys: readonly string[] | null, keep: OfferCard[] = []): OfferCard[] {
  const rng = ctx.rng.offers;
  const filler = allowed(ctx, FILLER);
  const draw = (input: Omit<OfferGenInput, 'keep'>) => generateCards({ ...input, keep }, rng);
  switch (request.reason) {
    case 'levelUp': {
      const mastery = masteryCandidates(ctx);
      const guaranteed = guaranteedKeys ? mastery.filter(({ card }) => guaranteedKeys.includes(card.key)) : undefined;
      const cards = draw({
        count: OFFER_TUNING.baseCards + Math.max(0, Math.floor(ctx.mods.offerCards)),
        candidates: levelUpCandidates(ctx), mastery, guaranteed, filler,
      });
      forceAutoCast(ctx, cards, keep.length);
      return cards;
    }
    case 'crucible':
      return masteryCandidates(ctx).map(({ card }) => card);
    case 'altar': {
      const requested = request.element;
      const element = requested && ctx.offers.pool.includes(requested) ? requested : ctx.world.environment.resonance;
      const spells = allowed(ctx, spellCandidates(ctx)).filter(({ card }) => card.elements.includes(element));
      // M2: all slots full → a "replace" card for the altar element's base spell (always shown when possible)
      const plan = replacePlan(ctx, element);
      const replace = plan ? allowed(ctx, [weighted(replaceCard(ctx, plan))]) : [];
      const n = spells.length + replace.length;
      if (n > 0) return draw({ count: Math.min(OFFER_TUNING.altarMaxCards, Math.max(n, keep.length + 1)), candidates: spells, guaranteed: replace });
      const mastery = evolutionCandidates(ctx).filter(({ card }) => card.elements.includes(element));
      if (mastery.length > 0 && keep.length === 0) return mastery.map(({ card }) => card);
      return draw({ count: keep.length + 1, candidates: allowed(ctx, passiveCandidates(ctx)), filler });
    }
    case 'cursedAltar':
      return draw({ count: OFFER_TUNING.relicChoices, candidates: relicCandidates(ctx, request), filler });
    case 'seal': {
      const owned = ctx.offers.laws;
      const pool = rng.shuffle(LAW_IDS.filter(id => !owned.includes(id)));
      const picks = pool.slice(0, 3);
      if (!picks.some(id => WORLD_LAWS[id].free)) {
        const free = pool.find(id => WORLD_LAWS[id].free);
        if (free) picks[2] = free;
      }
      return picks.map(id => lawCard(id, owned.length));
    }
    case 'chest': {
      const upgrades = allowed(ctx, passiveCandidates(ctx)).filter(({ card }) => card.kind === 'passiveLevel');
      if (request.passiveChest && upgrades.length > 0) return draw({ count: 1, candidates: upgrades });
      const relics = relicCandidates(ctx, request);
      const rarityBoost = isGuarded(ctx, request) ? 1 : 0;
      if (relics.length > 0) return draw({ count: OFFER_TUNING.relicChoices, candidates: relics, rarityBoost, luck: ctx.mods.luck });
      return draw({ count: keep.length + 1, candidates: upgrades, filler });
    }
  }
}

/** Casting model v2: put the autoCast passive card into the AUTO_CAST_BY-th level-up offer if it has not been shown yet
 *  (replaces the last card). No-op when owned, banished, passive slots are full, or this is a banish redraw. */
function forceAutoCast(ctx: SimCtx, cards: OfferCard[], kept: number): void {
  const o = ctx.offers;
  if (kept > 0 || o.autoCastShown || o.levelUps < AUTO_CAST_BY || cards.length === 0) return;
  const def = PASSIVES[AUTO_CAST_PASSIVE];
  if (!def || o.banished.has(def.id) || o.passives.some(p => p.id === def.id) || o.passives.length >= MAX_PASSIVE_SLOTS) return;
  if (cards.some(c => c.id === def.id)) return;
  cards[cards.length - 1] = passiveCard(def, 0, ctx.cfg.difficulty);
}
function noteAutoCast(ctx: SimCtx, cards: readonly OfferCard[]): void {
  if (cards.some(c => c.id === AUTO_CAST_PASSIVE && (c.kind === 'newPassive' || c.kind === 'passiveLevel'))) ctx.offers.autoCastShown = true;
}

// ---------------------------------------------------------------------------------------------------------------
// Offer lifecycle

function openOffer(ctx: SimCtx, request: OfferRequest): boolean {
  const { offers, player } = ctx;
  if (request.reason === 'cursedAltar') request.curseCost = ctx.rng.offers.chance(0.5) ? 'maxHp' : 'instability';
  if (request.reason === 'chest' && !isGuarded(ctx, request)) request.passiveChest = ctx.rng.offers.chance(OFFER_TUNING.passiveChestChance);
  let guaranteedKeys: readonly string[] | null = null;
  if (request.reason === 'levelUp') {
    offers.levelUps++;
    if (offers.passives.some(p => p.id === AUTO_CAST_PASSIVE)) offers.autoCastShown = true;
    guaranteedKeys = beginMasteryLevel(offers.mastery, masteryCandidates(ctx).map(({ card }) => card.key));
  }
  const cards = cardsFor(ctx, request, guaranteedKeys);
  if (cards.length === 0) {
    if (request.reason === 'crucible') ctx.events.push({ t: 'announce', key: 'announce.crucibleEmpty' });
    return false;
  }
  const redraw = request.reason !== 'crucible' && request.reason !== 'seal';
  offers.active = request;
  offers.pending = {
    id: offers.nextId++, reason: request.reason, cards,
    canReroll: redraw && player.rerolls > 0, canBanish: redraw && player.banishes > 0, canSkip: request.reason !== 'seal',
  };
  if (request.reason === 'levelUp') { noteMasteryShown(offers.mastery, cards); noteAutoCast(ctx, cards); }
  return true;
}

function finishOffer(ctx: SimCtx): void {
  const { offers } = ctx;
  if (offers.active?.reason === 'levelUp') endMasteryLevel(offers.mastery);
  offers.pending = null;
  offers.active = null;
}

/** Called every step: turns queued reasons (first) and pendingLevelUps into a pending offer (one at a time). */
export function updateOffers(ctx: SimCtx): void {
  if (ctx.offers.pending || ctx.progress.runOver) return;
  let next: OfferRequest | undefined;
  while ((next = ctx.offers.queue.shift()) !== undefined) if (openOffer(ctx, next)) return;
  while (ctx.player.pendingLevelUps > 0) {
    ctx.player.pendingLevelUps--;
    if (openOffer(ctx, { reason: 'levelUp' })) return;
  }
}

export function queueOffer(ctx: SimCtx, reason: Offer['reason'], opts?: Pick<OfferRequest, 'element' | 'poi' | 'onChosen'>): void {
  if (reason === 'levelUp') ctx.player.pendingLevelUps++;
  else ctx.offers.queue.push({ reason, ...opts });
}

export function chooseOffer(ctx: SimCtx, cardKey: string): void {
  const { pending, active } = ctx.offers;
  const card = pending?.cards.find(c => c.key === cardKey);
  if (!card || !active) return;
  let applied = false;
  switch (card.kind) {
    case 'worldLaw': {
      const id = LAW_IDS.find(key => key === card.id);
      if (!id || active.reason !== 'seal' || ctx.offers.laws.includes(id)) return;
      ctx.offers.laws.push(id);
      ctx.events.push({ t: 'announce', key: 'announce.worldLaw', params: { law: id } });
      applied = true;
      break;
    }
    case 'newSpell': applied = grantSpell(ctx, card.id, 1); break;
    case 'spellLevel': applied = levelUpSpell(ctx, card.id); break;
    case 'newPassive':
    case 'passiveLevel': applied = grantPassive(ctx, card.id); break;
    case 'evolve': applied = card.consumes !== undefined && evolveSpell(ctx, card.consumes[0], card.id); break;
    case 'replaceSpell': applied = card.consumes !== undefined && replaceSpell(ctx, card.consumes[0], card.id, card.toLevel); break;
    case 'fuse':
    case 'legendary':
      applied = card.consumes !== undefined && fuseSpells(ctx, card.consumes[0], card.consumes[1], card.id);
      break;
    case 'relic': {
      applied = grantRelic(ctx, card.id);   // emits announce.relic
      if (applied && active.curseCost === 'maxHp') {
        ctx.offers.maxHpMultiplier *= OFFER_TUNING.curseMaxHpMultiplier;
        recomputeMods(ctx);
        ctx.events.push({ t: 'announce', key: 'announce.curse', params: { cost: 'maxHp', percent: num((1 - OFFER_TUNING.curseMaxHpMultiplier) * 100) } });
      } else if (applied && active.curseCost === 'instability') {
        ctx.progress.instability += OFFER_TUNING.curseInstability;
        ctx.events.push({ t: 'announce', key: 'announce.curse', params: { cost: 'instability', amount: OFFER_TUNING.curseInstability } });
      }
      break;
    }
    case 'special': {
      if (card.id === 'heal') healPlayer(ctx, ctx.player.maxHp * OFFER_TUNING.specialHeal);
      else if (card.id === 'reroll') ctx.player.rerolls += OFFER_TUNING.specialRerolls;
      else if (card.id === 'shards') ctx.player.shards += OFFER_TUNING.specialShards;
      applied = true;
      break;
    }
  }
  // A failed application (should not happen) keeps the offer open; the player can still pick another card or skip.
  if (applied) {
    active.onChosen?.();
    finishOffer(ctx);
  }
}

/** 각인 개편 전의 보유 단계와 선택 중이던 카드에만 새 상한과 효과를 적용한다. */
export function restorePassiveBalance(ctx: SimCtx): void {
  const { passives, pending, active } = ctx.offers;
  const difficulty = ctx.cfg.difficulty;
  for (const p of passives) p.level = Math.min(p.level, passiveCap(p.id, difficulty));
  recomputeMods(ctx);
  if (!pending || !active) return;
  const keep: OfferCard[] = [];
  let replaceAt = -1;
  for (const card of pending.cards) {
    if (card.kind !== 'newPassive' && card.kind !== 'passiveLevel') keep.push(card);
    else if (card.fromLevel >= passiveCap(card.id, difficulty)) replaceAt = keep.length;
    else keep.push(passiveCard(PASSIVES[card.id], card.fromLevel, difficulty));
  }
  // 이미 완성된 흡인석의 3단계 카드가 있으면 그 자리만 다시 뽑는다.
  if (replaceAt >= 0) {
    const next = cardsFor(ctx, active, null, keep).find(c => !keep.some(k => k.key === c.key));
    if (next) keep.splice(replaceAt, 0, next);
    else if (!keep.length) keep.push(FILLER.find(c => c.card.id === 'shards')!.card);
  }
  pending.cards = keep;
}

export function rerollOffer(ctx: SimCtx): void {
  const { pending, active } = ctx.offers;
  if (!pending?.canReroll || !active || ctx.player.rerolls <= 0) return;
  const cards = cardsFor(ctx, active, null);
  if (cards.length === 0) return;
  pending.cards = cards;
  ctx.player.rerolls--;
  pending.canReroll = ctx.player.rerolls > 0;
  if (active.reason === 'levelUp') { noteMasteryShown(ctx.offers.mastery, cards); noteAutoCast(ctx, cards); }
}

/** Banish: the card's id never appears again this run; only that card is redrawn (if a replacement exists). */
export function banishOffer(ctx: SimCtx, cardKey: string): void {
  const { pending, active, banished } = ctx.offers;
  if (!pending?.canBanish || !active || ctx.player.banishes <= 0) return;
  const index = pending.cards.findIndex(c => c.key === cardKey);
  if (index < 0) return;
  const keep = pending.cards.filter((_, i) => i !== index);
  const id = pending.cards[index].id;
  const wasBanished = banished.has(id);
  banished.add(id);
  const replacement = cardsFor(ctx, active, null, keep).find(c => !keep.some(k => k.key === c.key));
  if (replacement) pending.cards[index] = replacement;
  else if (keep.length > 0) pending.cards.splice(index, 1);   // nothing left to draw: the card just disappears
  else {                                                      // never empty an offer: refuse
    if (!wasBanished) banished.delete(id);
    return;
  }
  ctx.player.banishes--;
  pending.canBanish = ctx.player.banishes > 0;
  if (replacement && active.reason === 'levelUp') noteMasteryShown(ctx.offers.mastery, [replacement]);
}

export function skipOffer(ctx: SimCtx): void {
  if (!ctx.offers.pending?.canSkip) return;
  if (ctx.offers.pending.reason !== 'crucible') healPlayer(ctx, ctx.player.maxHp * OFFER_TUNING.skipHeal);
  finishOffer(ctx);
}

/** A fusion that consumes a rapid parent and is not rapid itself. Combat v3 (2026-12-12): rapid spells cost mana too,
 *  so this is information ("the build would have no rapid-input spell left"), not a danger. With `owned` (the build's
 *  spell ids) it is true only when, after the fusion, no owned spell is rapid any more; without it (2-argument form, as
 *  src/ui/offer.ts uses it) it keeps the old per-card rule. */
export function fuseLosesRapid(consumes: readonly string[], resultId: string, owned?: readonly string[]): boolean {
  const rapid = (id: string) => CAST_PROFILES[id]?.input === 'rapid';
  if (!consumes.some(rapid) || rapid(resultId)) return false;
  return !owned || !owned.some(id => !consumes.includes(id) && rapid(id));
}

/** Playtest panel only (sim.dev.offerGrowth): open a crucible-style offer holding the ONE evolve / fuse / legendary card
 *  whose result is `resultId`, exactly as masteryCandidates builds it (same eligibility and filters). The caller then
 *  picks it with chooseOffer, so the growth goes through the real card path. Returns the card key, or null when no such
 *  card is eligible, an offer is already open or the run is over. */
export function devOpenGrowthOffer(ctx: SimCtx, resultId: string): string | null {
  const { offers } = ctx;
  if (offers.pending || ctx.progress.runOver) return null;
  const card = masteryCandidates(ctx).map(({ card }) => card).find(c => c.id === resultId);
  if (!card) return null;
  offers.active = { reason: 'crucible' };
  offers.pending = { id: offers.nextId++, reason: 'crucible', cards: [card], canReroll: false, canBanish: false, canSkip: true };
  return card.key;
}

// ---------------------------------------------------------------------------------------------------------------
// Hooks: rules/stats that W4 consumes itself (see relics.ts header).

const novaHits = new Int32Array(512);

function onKillShield(ctx: SimCtx): void {
  if (ctx.mods.shieldOnKill > 0) addShield(ctx, ctx.mods.shieldOnKill);
}

function onDashNova(ctx: SimCtx): void {
  if (!ctx.mods.rules.has('dashNova')) return;
  const { x, y, z } = ctx.player;
  const { radius, damage, knock } = OFFER_TUNING.dashNova;
  ctx.events.push({ t: 'burst', kind: 'dashNova', x, y, z, radius, elements: ['fire'], power: 1 });
  const n = queryCircle(ctx, x, z, radius, ctx.scratch);
  const count = Math.min(n, novaHits.length);
  novaHits.set(ctx.scratch.subarray(0, count));
  for (let k = 0; k < count; k++) {
    hitEnemy(ctx, novaHits[k], { amount: damage, elements: ['fire'], spellId: '', slot: -1, knock, originX: x, originZ: z });
  }
}

function onLevelVacuum(ctx: SimCtx): void {
  if (ctx.mods.rules.has('levelVacuum')) vacuumXp(ctx);
}

export function installOfferHooks(ctx: SimCtx): void {
  ctx.hooks.onKill.push(onKillShield);
  ctx.hooks.onDash.push(onDashNova);
  ctx.hooks.onLevelUp.push(onLevelVacuum);
}

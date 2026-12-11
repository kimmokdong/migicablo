// Shared data-definition types (pure). Every data table in src/data/** is typed by these interfaces so that the
// sim, offers, bots and the presentation layer agree on shapes. Player-facing Korean names live in `nameKo`;
// `i18n` is the key prefix used by the UI (e.g. 'spell.fireball' → 'spell.fireball.name', 'spell.fireball.lv2').

import type { ElementId } from './elements';

// ---------------------------------------------------------------------------------------------------------------
// Statuses & reactions
export type StatusId = 'burn' | 'wet' | 'chill' | 'freeze' | 'shock' | 'poison' | 'curse' | 'stagger' | 'airborne' | 'pull' | 'purge';

/** LEGACY (pre ELEMENTAL_INTERACTIONS.md) reaction ids, kept only for the unused EnemyRt.icd array.
 *  The authoritative reaction ids/table/ICDs live in src/data/reactions.ts (REACTIONS) and docs/FX_CONTRACT.md §5. */
export type ReactionId =
  | 'electrocute'   // Wet + Lightning → 감전 확산
  | 'flashFreeze'   // Wet + Ice → instant freeze
  | 'steamBurst'    // Burn + Water → 증기 폭발
  | 'toxicBlast'    // Poison + Fire → 독폭발
  | 'shatter'       // Freeze + Earth/heavy → 파쇄
  | 'purgeBurst'    // Curse + Light → 정화 폭발
  | 'slam'          // Airborne + Gravity → 낙하 강타
  | 'wildfire'      // Burn + Wind → 불길 확산 (downwind)
  | 'thermalShock'; // Frozen + Burning (thermalShock fusion / generic) → 열충격 폭발
export const REACTION_IDS: readonly ReactionId[] = [
  'electrocute', 'flashFreeze', 'steamBurst', 'toxicBlast', 'shatter', 'purgeBurst', 'slam', 'wildfire', 'thermalShock',
];
export const REACTION_N = REACTION_IDS.length;

// ---------------------------------------------------------------------------------------------------------------
// Enemies
export type EnemyFamily = 'crystal' | 'wisp' | 'guardian' | 'rift' | 'construct' | 'calamity' | 'collapse';
export type EnemyRole =
  | 'chaser' | 'charger' | 'ranged' | 'defender' | 'splitter' | 'summoner' | 'support' | 'zone' | 'teleporter' | 'turret' | 'boss';

export interface EnemyDef {
  /** combat v3: trash / mid / boss (src/data/enemies.ts TIERS). */
  tier?: 'trash' | 'mid' | 'boss';
  id: string; index: number;
  nameKo: string; i18n: string;
  family: EnemyFamily; role: EnemyRole;
  materials: string[];                 // 'crystal' | 'ethereal' | 'stone' | 'metal' | 'void' …
  floating: boolean;                   // ignores low obstacles, takes 50% from groundOnly hits
  hp: number; speed: number;           // base values at instability 0, difficulty 0
  radius: number; mass: number; scale: number; hoverHeight: number;
  contactDamage: number; armor: number; // armor: flat fraction 0..0.6 damage reduction
  xp: number;                          // XP units dropped
  elementMul: Partial<Record<ElementId, number>>; // 1.25 weak, 0.75 resist (missing = 1)
  unlockTime: number;                  // seconds before which the director never spawns it
  spawnWeight: number;                 // relative weight inside its family roster
  params: Record<string, number>;      // role-specific tuning (documented in enemies.ts)
  noSpawn?: boolean;                   // only spawned by other enemies / scripts (splitterling, boss)
}

/** Mutation bit flags (EnemyStore.mutation). */
export const MutationFlag = {
  fireCore: 1, frostCore: 2, conductiveHull: 4, corrosiveHull: 8, splitting: 16,
  shielded: 32, swift: 64, heavy: 128, volatile: 256, empowering: 512,
} as const;
export type MutationId = keyof typeof MutationFlag;
export interface MutationDef {
  id: MutationId; flag: number; nameKo: string; i18n: string;
  excludes: MutationId[];
  element?: ElementId;                 // elemental affinity of the mutation, if any
  tier: 1 | 2 | 3;                     // unlocked by instability (tier ≤ 1 + instability)
  params: Record<string, number>;
}

// ---------------------------------------------------------------------------------------------------------------
// Spells
export type SpellTier = 0 | 1 | 2 | 3 | 4;          // 0 base, 1 evolved II, 2 apex III, 3 fusion, 4 legendary
export type Targeting = 'nearest' | 'densest' | 'random' | 'self' | 'aim' | 'farthest' | 'strongest';

/** Per-level parameter table. `cd` (s) and `dmg` are mandatory; everything else is behaviour-specific and documented
 *  in the spell's data file. Every level must change behaviour (count/shape/rule), never only damage. */
export interface SpellLevel { cd: number; dmg: number; [param: string]: number }

export interface SpellDef {
  id: string; nameKo: string; i18n: string;
  elements: ElementId[];               // 1 for base/evolved, 2 for fusion
  tier: SpellTier;
  kind: string;                        // behaviour module id (src/sim/spells/behaviours/*)
  fxKind: string;                      // primary FxEntity.kind emitted (see docs/FX_CONTRACT.md)
  maxLevel: number;                    // 5 base, 3 evolved/fusion
  targeting: Targeting;
  range: number;                       // acquisition range (m)
  groundOnly?: boolean;                // floating enemies take 50% unless airborne/pulled
  statuses: StatusId[];                // statuses this spell can apply (offer/synergy display)
  levels: SpellLevel[];                // index 0 = Lv1
  /** i18n keys describing what changes at each level (index 0 = what Lv1 does). Params are pulled from `levels`. */
  levelLines: string[][];
  tags?: string[];                     // 'projectile' | 'zone' | 'beam' | 'chain' | 'summon' | …
}

export interface EvolutionDef { from: string; to: string }
/** Fusion recipe: two mastered base spells (of elements a and b) → `result` spell at fusion Lv1. */
export interface FusionDef { a: ElementId; b: ElementId; result: string }

// ---------------------------------------------------------------------------------------------------------------
// Modifiers (passives, relics, characters). Scalar fields only — see sim/ctx.ts `Mods` for semantics.
export interface ModValues {
  damage: number;          // multiplicative bonus, additive between sources: final ×(1 + Σ)
  cooldown: number;        // cooldown reduction fraction, additive, capped 0.6 (cd × (1 − Σ))
  area: number;            // area bonus, additive (radius × (1 + Σ))
  duration: number;        // duration bonus, additive
  projSpeed: number;       // additive bonus
  projectiles: number;     // flat extra projectiles / blades / lances
  pierce: number;          // flat extra pierce
  chains: number;          // flat extra chain jumps
  critChance: number;      // additive (base 0.05)
  critMul: number;         // additive to base 1.5
  statusPotency: number;   // additive bonus to status damage/strength
  statusDuration: number;  // additive bonus to status duration
  reactionPotency: number; // additive bonus to reaction damage
  moveSpeed: number;       // additive bonus
  maxHp: number;           // flat
  armor: number;           // flat fraction, total capped 0.5
  regen: number;           // hp per second
  pickupRadius: number;    // additive bonus
  dashCharges: number;     // flat extra charges
  dashCooldown: number;    // reduction fraction, additive
  xpGain: number;          // additive bonus
  shieldOnKill: number;    // shield points per kill (shield capped at 25% maxHp)
  lifesteal: number;       // fraction of spell damage healed (capped 0.5 hp/s worth per hit stream; see mods.ts)
  offerCards: number;      // flat extra cards (3 base)
  luck: number;            // additive; raises rare card/relic rarity odds
  // ---- casting model v2 (2026-12-11): mana axes (replace the removed ultimate's ultCharge)
  maxMana: number;         // flat extra max mana (base MANA.max)
  manaRegen: number;       // flat extra mana per second (base MANA.regen)
  manaCost: number;        // mana cost reduction fraction, additive, capped at MANA.costCap (cast cost and channel drain)
}
export type ModPatch = Partial<ModValues> & { elemDamage?: Partial<Record<ElementId, number>>; rules?: string[] };

export interface PassiveDef {
  id: string; nameKo: string; i18n: string;
  maxLevel: number;                    // 3
  levels: ModPatch[];                  // cumulative patch AT each level (index 0 = Lv1), not deltas
  levelLines: string[][];
  tags?: string[];
}
export interface RelicDef {
  id: string; nameKo: string; i18n: string;
  rarity: 0 | 1 | 2 | 3;
  patch: ModPatch;                     // rules[] = rule-changer flags consumed by sim systems (documented in relics.ts)
  lines: string[];
  source?: Array<'chest' | 'seal' | 'cursedAltar'>;
}
export interface CharacterDef {
  id: string; nameKo: string; i18n: string;
  element: ElementId; startSpell: string;          // slot 0: the character element's base spell (any input model)
  extraStartSpells?: string[];                     // further starting spells (slots 1..), e.g. the character's signature spell
  baseHp: number; moveSpeed: number;
  /** @deprecated casting model v2 removed the ultimate; kept (always 'overload') only so the character screen compiles. */
  ultimate: string;
  patch: ModPatch;                     // passive trait
}

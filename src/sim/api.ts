// Simulation ↔ presentation contract.
// The sim (src/sim/**, src/data/**, src/world/** generation) is pure TypeScript: NO three.js, NO DOM, NO Math.random, NO Date.
// It advances in fixed 1/60 s steps and exposes plain data. Rendering, VFX, audio and UI only READ this data and consume events.
// The same sim runs headless in Node for balance tests.

import type { ElementId } from '../data/elements';
import type { WorldLawId } from '../data/worldLaws';
import type { WorldData } from '../world/types';

export const SIM_DT = 1 / 60;

export interface RunConfig {
  seed: string;
  characterId: string;
  difficulty: 0 | 1 | 2;              // 순례 / 시련 / 붕괴
  world: WorldData;
  /** 일반 플레이는 세계 관측 후 시작 마법을 선택한다. 시뮬레이터와 빠른 실행은 기존 기본값을 쓴다. */
  chooseStarter?: boolean;
  memoryGoal?: string;
  research?: import('../data/research').Research;
  dev?: { invincible?: boolean; noSpawn?: boolean; startSpells?: Array<{ id: string; level: number }>; timeScale?: number };
}

export interface InputState {
  moveX: number; moveZ: number;        // desired move direction in WORLD space (already camera-relative), length ≤ 1
  dash: boolean;                       // edge-triggered by the caller (true for one step)
  /** @deprecated casting model v2 (2026-12-11): there is no ultimate any more; the sim ignores this field. */
  ultimate: boolean;
  interact: boolean;                   // edge-triggered
  // ---- manual casting (control redesign 2026-12-11) ----
  /** world-space aim point on the ground (mouse cursor / right stick). Absent = aim at the nearest enemy (bots, legacy). */
  targetX?: number; targetZ?: number;
  /** bitmask of spell-slot buttons HELD this step (bit i = slot i). A held slot casts whenever it is ready (hold-to-repeat);
   *  a held channel slot stays active. Absent = legacy mode (every owned slot held, aim at the nearest enemy, no mana). */
  cast?: number;
}

// ---------------------------------------------------------------------------------------------------------------
// Enemies — struct of arrays. Index i in [0, count). Renderer reads these directly every frame (no per-enemy objects).
export const enum EnemyState { Spawning = 0, Alive = 1, Dying = 2 }
export interface EnemyStore {
  count: number; capacity: number;
  id: Uint32Array;                     // stable unique id
  type: Uint16Array;                   // index into ENEMY_TYPES (src/data/enemies.ts)
  mutation: Uint32Array;               // bitmask of MutationFlag
  state: Uint8Array;                   // EnemyState
  stateTime: Float32Array;             // seconds in current state (Spawning ≈ 0.5 s rise, Dying ≈ 0.7 s death anim then removed)
  x: Float32Array; y: Float32Array; z: Float32Array;   // y = feet height (ground or hover base)
  vx: Float32Array; vz: Float32Array;
  yaw: Float32Array;                   // facing, radians, 0 = +Z
  radius: Float32Array; scale: Float32Array;
  hp: Float32Array; maxHp: Float32Array; shield: Float32Array;
  anim: Float32Array;                  // free-running animation phase (seconds, speed-scaled)
  attack: Float32Array;                // 0..1 attack wind-up/strike progress (0 = idle)
  hitFlash: Float32Array;              // 1 → 0 after being hit
  // status intensities 0..1 for visuals (the authoritative timers are internal)
  burn: Float32Array; wet: Float32Array; chill: Float32Array; frozen: Float32Array; shock: Float32Array;
  poison: Float32Array; curse: Float32Array; airborne: Float32Array;
  elite: Uint8Array;                   // 0 normal, 1 elite, 2 mini-boss, 3 boss part
  guardPoi?: Uint16Array;              // 수호 대상의 world.pois 인덱스 + 1, 일반 적은 0
  deathElement: Uint8Array;            // element index of the killing blow (valid in Dying) → per-element death VFX; 255 = none (fell / despawn)
  // ---- additive (sim v1; optional in the type so mock stores stay valid — the sim ALWAYS provides them) ----
  ally?: Uint8Array;                    // 1 = fights for the player (summons/thralls): enemies and spells target accordingly
  grounded?: Float32Array;              // 0..1 Grounded (floating enemy pulled/frozen down) — render at ground height
  stagger?: Float32Array;               // 0..1 stagger/stun intensity (interrupted)
  shieldMax?: Float32Array;             // max shield for shield-bar visuals (shield / shieldMax)
  spore?: Float32Array;                 // M4: 0..1 spored by 역병 포자 (plagueSpores; 1 while > 0.4 s left, fades to 0 at expiry)
  blind?: Float32Array;                 // M4: 0..1 blinded by 공허의 장막 (voidVeil; same convention)
  blackFlame?: Float32Array;            // M5b: 흑염 Black Flame: (tier + 1) / 7 while burning (fades over the last 0.4 s), 0 = none
  stasis?: Float32Array;                // M5b: 0..1 held in 정지의 저주 Stasis (time frozen; same fade convention)
  sunk?: Float32Array;                  // M5b: 0..1 fallen into a 지반 함몰 pit (hidden below the ground, untargetable)
  graveDepth?: Float32Array;            // 무덤의 손아귀에 끌려간 깊이 0..1. 피격 판정은 유지한다.
  // M5c (all 0..1, fading over the last 0.4 s): fear = Terrified (통곡의 바람, flees the player) · root = Rooted (no
  // movement) · corrode = Corroded (독전류, resistances neutral) · irradiate = Irradiated (독광 맥동) · dazzle = Dazzled
  // (무지개 렌즈, half attack speed) · hex = Hexed (역병 노예, rises as a thrall when it dies)
  fear?: Float32Array; root?: Float32Array; corrode?: Float32Array; irradiate?: Float32Array; dazzle?: Float32Array; hex?: Float32Array;
  // combat v3 (2026-12-12):
  /** Elemental ward of an elite: 0 = none / broken, else REACTIONS index + 1 of the ONE reaction that breaks it at once
   *  (src/data/reactions.ts order; id = REACTIONS[ward − 1].id). While warded it takes ×REACTION_PARAMS.ward.mul damage. */
  ward?: Uint8Array;
  /** Innate (pre-primed) status the enemy arrives with and keeps re-gaining: 0 none · 1 wet (흠뻑 젖은) · 2 burn
   *  (불붙은) · 3 frost (서리 덮인: Chill 2). INNATE_STATUS in src/data/enemies.ts. */
  innate?: Uint8Array;
}

export const enum PickupKind { Xp = 0, XpBig = 1, Heal = 2, Shard = 3, Magnet = 4 }
export interface PickupStore {
  count: number; capacity: number;
  kind: Uint8Array; x: Float32Array; y: Float32Array; z: Float32Array; value: Float32Array; age: Float32Array;
  attract: Float32Array;               // 0..1 being pulled toward the player
}

// ---------------------------------------------------------------------------------------------------------------
// Persistent spell/effect entities: anything that lives longer than one step and needs a visual (projectile, zone, beam, tornado…).
// The VFX layer keeps one visual object per FxEntity id, created from `kind`.
export interface FxEntity {
  ownerId?: string;
  thickness?: number;
  id: number;
  kind: string;                        // VFX key, e.g. 'fireball', 'tidalWave', 'infernoTornado', 'enemyBolt', 'telegraphCircle'
  spellId: string;                     // owning spell id ('' for enemy/world effects)
  elements: ElementId[];               // 1 (base/evolved) or 2+ (fusion)
  level: number;                       // 1..5 base, tier-relative for evolved/fused
  tier: 0 | 1 | 2 | 3 | 4;             // 0 base, 1 evolved II, 2 apex III, 3 fusion, 4 legendary
  x: number; y: number; z: number;
  dx: number; dz: number;              // unit direction (heading) if meaningful
  radius: number;                      // gameplay radius (hit volume) — VFX must match it
  length: number;                      // beams/lines/walls
  age: number; life: number;           // seconds; life = Infinity for persistent
  power: number;                       // 0..1 intensity (charge-up, fade-out…)
  phase: number;                       // spell-specific discrete state (0 travel, 1 active, 2 collapse…)
  seed: number;                        // per-entity random 0..1 for visual variation
  hostile: boolean;                    // true = enemy/boss attack (rendered in the reserved hostile colour language)
  data: Float32Array;                  // spell-specific extras (e.g. chain points, orbit angles) — documented per spell kind
}

// ---------------------------------------------------------------------------------------------------------------
// One-shot events, appended during step(); the presentation layer drains them once per rendered frame via Sim.drainEvents().
export const enum HitFlag { Crit = 1, Weak = 2, Resist = 4, Dot = 8, Reaction = 16, Shield = 32, Kill = 64 }
export type SimEvent =
  | { t: 'cast'; manualSlot?: number; spellId: string; kind: string; x: number; y: number; z: number; dx: number; dz: number; level: number; tier: number; elements: ElementId[] }
  | { t: 'burst'; kind: string; x: number; y: number; z: number; radius: number; elements: ElementId[]; power: number; dx?: number; dz?: number; hostile?: boolean }
  | { t: 'chain'; kind: string; points: number[] /* xyz triplets */; elements: ElementId[]; power: number }
  | { t: 'hit'; dx?:number; dz?:number; enemy: number /* id */; x: number; y: number; z: number; amount: number; element: ElementId; flags: number }
  | { t: 'kill'; enemy?:number; deathElement?:ElementId; frozen?:boolean; enemyType: number; x: number; y: number; z: number; element: ElementId; elite: number; radius: number }
  /** count (combat v3, optional for old emitters): enemies the reaction affected — the struck one + the primed crowd it
   *  detonated + the ones its burst / chain / spread reached. One event per reaction, centred on the struck enemy. */
  | { t: 'reaction'; kind: string; x: number; y: number; z: number; radius: number; elements: ElementId[]; count?: number;
      /** 2026-12-12: a small modifier reaction (evaporate) — show the burst, keep it out of the HUD reaction feed */
      minor?: boolean; targets?: number[] }
  | { t: 'status'; enemy: number; status: string; x: number; y: number; z: number }
  /** amount는 방어력 적용 후 총피해, absorbed는 그중 보호막으로 막은 양이다. */
  | { t: 'playerHit'; amount: number; absorbed: number; x: number; z: number; element?: ElementId }
  | { t: 'playerHeal'; amount: number }
  | { t: 'dash'; x: number; z: number; dx: number; dz: number }
  | { t: 'pickup'; kind: number; value: number }
  | { t: 'levelUp'; level: number }
  | { t: 'spellChange'; spellId: string; change: 'new' | 'level' | 'master' | 'evolve' | 'fuse' | 'legendary';
      /** evolve / fuse (2026-12-12): the slot index the result now occupies */
      slot?: number;
      /** fuse only (2026-12-12): the second parent's slot index, removed — every later slot shifts down by one */
      removedSlot?: number }
  | { t: 'ultimate'; x: number; z: number }                                       // @deprecated: never emitted (no ultimate, casting model v2)
  | { t: 'poi'; poi: number; state: string; x: number; z: number }
  | { t: 'seal'; poi: number; stage: 'start' | 'progress' | 'pause' | 'resume' | 'done'; count: number }
  | { t: 'env'; kind: string; x: number; z: number; radius: number }              // environment object changed (puddle frozen, crystal shattered…)
  | { t: 'announce'; key: string; params?: Record<string, string | number> }       // HUD banner (i18n key)
  | { t: 'boss'; stage: 'intro' | 'phase' | 'defeated'; phase: number }
  | { t: 'runEnd'; victory: boolean }
  // ---- manual casting (control redesign 2026-12-11): a pressed slot button could not cast.
  //      'mana' = not enough mana (channel: below MANA.channelMin to start) · 'invalid' = point spell aimed at void /
  //      blocked ground with no walkable cell within 2 m. Once per press; no mana spent, no cooldown started.
  //      'noTarget' is deprecated (casting model v2 removed the auto-target cast type) and never emitted.
  | { t: 'castFail'; slot: number; reason: 'mana' | 'noTarget' | 'invalid' };

// ---------------------------------------------------------------------------------------------------------------
/** Casting model v2 (2026-12-11): how the button is used. rapid = hold, 0 mana, short cooldown · tap = one cast per
 *  ready cooldown while held, mana per cast · channel = active while held, mana per second, no cooldown · sustained =
 *  one press starts an effect lasting N s; its cooldown starts when the effect ends. */
export type InputModel = 'rapid' | 'tap' | 'channel' | 'sustained';
/** Casting model v2: direction = from the player toward the cursor · point = at the cursor's ground point ·
 *  none = centred on / around the player (cursor irrelevant). */
export type AimType = 'direction' | 'point' | 'none';

export interface SpellSlotView {
  crystalCharge?: number;              // 결정 전도체 0~3칸. 가득 차면 다음 기본 시전이 전도 결정
  id: string; elements: ElementId[]; level: number; maxLevel: number; tier: number; mastered: boolean;
  cooldown: number; cooldownMax: number; damageDealt: number;
  cooldownOverlap?: number;            // 지속형 효과와 재사용 대기 시간이 동시에 흐르는 구간
  // ---- manual casting (control redesign 2026-12-11) ----
  manaCost?: number;                   // mana per cast after mods (0 for rapid; channel: the minimum mana needed to START)
  auto?: boolean;                      // this slot POSITION is an unlocked auto slot and is switched on (acts as a held button)
  castType?: CastType;                 // @deprecated best mapping of input/aim for old UI code (never 'target')
  range?: number;                      // max distance from the player to the aim point / reach of the spell (m)
  aoe?: number;                        // radius drawn at the aim point for point spells (m); 0 = none
  // ---- casting model v2 (2026-12-11) ----
  input?: InputModel;
  aim?: AimType;
  shape?: 'line' | 'cone' | 'beam' | 'circle' | 'self';   // reticle hint
  manaPerSec?: number;                 // channel: mana drained per second while active (after mods); else 0
  active?: number;                     // sustained: seconds left of the running effect · channel: > 0 while channelling
                                       // (= seconds of mana left at the current drain) · else 0
  activeMax?: number;                  // sustained: total seconds of the running effect · channel: maxMana / drain · else 0
  autoCapable?: boolean;               // this slot POSITION is an unlocked auto slot (setAutoCast works on it)
  heavy?: boolean;                     // combat v3: its hits can be heavy → 파쇄 on Frozen (spellMakesHeavy; earth or heavy code)
}
/** @deprecated (casting model v2 uses InputModel × AimType). aimed = skillshot along the aim direction · target = never
 *  produced any more · ground = lands at the aim point · cone = fan toward the aim direction · beam = channelled toward the
 *  aim direction · self = centred on the player */
export type CastType = 'aimed' | 'target' | 'ground' | 'cone' | 'beam' | 'self';
export interface PassiveView { id: string; level: number; }
export interface RelicView { id: string; }

export interface PlayerState {
  x: number; y: number; z: number; vx: number; vz: number; yaw: number;
  hp: number; maxHp: number; shield: number;
  level: number; xp: number; xpNext: number;
  dashCooldown: number; dashCooldownMax: number; dashing: number;        // dashing: 1→0 during dash
  ultCharge: number;                                                    // @deprecated: always 0 (no ultimate, casting model v2)
  ultActive: number;                                                    // @deprecated: always 0
  invuln: number; alive: boolean;
  castPulse: number;                                                    // 1→0 after any spell cast (drives cast animation)
  aimX: number; aimZ: number;                                           // current auto-aim direction (unit)
  spells: SpellSlotView[]; passives: PassiveView[]; relics: RelicView[];
  rerolls: number; banishes: number;
  shards: number;
  // ---- additive (sim v1) ----
  chilled: number;                                                      // 0..1 player slowed by frost (frostCore contact)
  // ---- manual casting (control redesign 2026-12-11) ----
  mana?: number; maxMana?: number; manaRegen?: number;                  // manaRegen = per second
  // ---- casting model v2 (2026-12-11) ----
  /** number of unlocked auto slots (0..2); they are the LAST slot positions (index 3, then 2). Optional in the
   *  type only so UI mocks stay valid — the sim always provides it. */
  autoSlots?: number;
}

export type CardKind = 'newSpell' | 'spellLevel' | 'newPassive' | 'passiveLevel' | 'evolve' | 'fuse' | 'legendary' | 'relic' | 'special' | 'worldLaw'
  | 'replaceSpell';                     // M2: altar replace — `id` = new base spell, `consumes` = [replaced id], `toLevel` = starting level
export interface OfferCard {
  key: string;                         // unique within the offer
  kind: CardKind;
  id: string;                          // spell / passive / relic id (result id for evolve/fuse)
  elements: ElementId[];
  fromLevel: number; toLevel: number;
  rarity: 0 | 1 | 2 | 3;               // common, rare, epic, legendary
  consumes?: string[];                 // spell ids consumed by a fusion
  lines: string[];                     // i18n keys / pre-formatted change descriptions
  synergy?: { env?: string; favoured?: string[]; unfavoured?: string[]; partners?: string[] };
}
/** One owned slot's growth options (SimApi.growthOptions). `blocked` is set when an option exists by recipe but the
 *  offer filters remove it: 'banished' (the result card is banished) or 'elementPool' (an element outside the run pool). */
export interface GrowthOption { slot: number; spellId: string; evolve?: string; fuse?: Array<{ partnerSlot: number; result: string }>; blocked?: 'banished' | 'elementPool' }
export interface Offer { id: number; reason: 'levelUp' | 'chest' | 'altar' | 'crucible' | 'seal' | 'cursedAltar'; cards: OfferCard[]; canReroll: boolean; canBanish: boolean; canSkip: boolean; }

export interface RunStats {
  time: number; kills: number; killsByFamily: Record<string, number>; damageBySpell: Record<string, number>;
  statusCounts: Record<string, number>; reactionCounts: Record<string, number>;
  timeline: Array<{ time: number; type: string; id: string }>;
  sealsActivated: number; chestsOpened: number; exploredPct: number; level: number;
  manaGained?: number;                 // M5: total mana restored by recovery sources (rapid hits, reactions, kills)
  // ---- run record (stat preview, 2026-12-11; keyed like damageBySpell: spell id, or 'dot' / 'world' / 'reaction')
  hitsBySpell?: Record<string, number>;          // enemy hits (every hitEnemy call that reached an alive enemy)
  killsBySpell?: Record<string, number>;         // killing blows
  statusesBySpell?: Record<string, Record<string, number>>;   // status id → times applied (new status on an enemy), per source spell
  reactionsBySpell?: Record<string, Record<string, number>>;  // reaction id → times fired, per spell whose hit fired it
  // ---- combat v3 measurement (2026-12-12; counters only)
  /** mana actually gained, by source: regen = base regeneration, passive = regeneration above the base (각인 / relics),
   *  hit = on-hit refund, kill = on-kill refund, reaction = reaction refund, other. */
  manaIn?: Record<ManaSource, number>;
  manaSpent?: number;                            // mana actually paid (casts + channel drain)
  reactionDamageBySpell?: Record<string, number>; // damageBySpell 중 반응 타격 및 타격 증폭분 (중복 합산 금지)
  reactionDetails?: Record<string, Record<string, { damage: number; targets: number }>>;
  fatalHit?: { source: string; attack: string; kind: string; damage: number };
  damageReaction?: number;                       // damage dealt by reaction hits (also counted in damageBySpell)
  damageDot?: number;                            // damage dealt by DoT ticks (burn / poison …; damageBySpell.dot)
}
export type ManaSource = 'regen' | 'passive' | 'hit' | 'kill' | 'reaction' | 'other';

// ---------------------------------------------------------------------------------------------------------------
// Stat preview (2026-12-11; docs/FX_CONTRACT.md §9.3). Read-only queries: they never change the sim, its RNG or its
// events. Every number comes from the formula the sim itself uses (sim/statRows.ts names each one).

/** Where a modifier comes from. character = the run character's trait · passive / relic = an owned (or previewed) one ·
 *  world = mana phase / charged device / weather that the shared formula applies · spell = the spell's own level
 *  factor (`pw`) · curse = the cursed-altar max-HP multiplier · difficulty = the difficulty's base value · grant = a
 *  one-shot relic / card grant. */
export type StatSource = 'character' | 'research' | 'passive' | 'relic' | 'world' | 'spell' | 'curse' | 'difficulty' | 'grant';
/** One contribution to a row. op: add = +amount to the value (flat: +1 projectile, +12 max HP) · pct = +amount to an
 *  ADDITIVE percentage pool (the row multiplies by 1 + Σ; amount 0.12 = +12 %; a reduction is negative) · mul = × amount. */
export interface StatMod { source: StatSource; id: string; level?: number; op: 'add' | 'pct' | 'mul'; amount: number }
/** Display hint of a row (i18n fallback `statKind.<kind>` when there is no `statRow.<key>`). */
export type StatKind = 'damage' | 'dps' | 'count' | 'pierce' | 'chains' | 'radius' | 'size' | 'duration' | 'interval'
  | 'cooldown' | 'mana' | 'manaPerSec' | 'speed' | 'chance' | 'status' | 'flag' | 'percent' | 'number';
/** Unit hint: '' plain number · 's' seconds · 'm' metres · 'm/s' · '/s' per second · '%' a fraction shown as percent
 *  (0.12 → 12 %) · 'x' a multiplier (1.2 → ×1.2). */
export type StatUnit = '' | 's' | 'm' | 'm/s' | '/s' | '%' | 'x';
export interface StatRow {
  key: string;                         // stable: a level param ('dmg', 'count', 'radius' …) or a derived key ('cooldown', 'manaCost' …)
  kind: StatKind; unit: StatUnit;
  base: number;                        // from the level table (spells) / the base value without modifiers (player)
  value: number;                       // effective now (after character, passives, relics, world)
  mods: StatMod[];                     // what makes value differ from base (empty = none)
  capped?: boolean;                    // a cap clipped the modifiers (cooldown 60 %, armor, mana cost, projectile cap …)
  primary?: boolean;                   // a headline number (show first / on the card face)
}
export interface SpellStats {
  id: string; level: number; maxLevel: number; tier: number; elements: ElementId[];
  input: InputModel; aim: AimType;
  rows: StatRow[];
  /** i18n line keys of this level (SpellDef.levelLines[level − 1]). */
  lines: string[];
}
export interface SpellLevelTable {
  id: string; maxLevel: number; ownedLevel: number;          // ownedLevel 0 = not owned
  levels: Array<{ level: number; stats: SpellStats; changed: string[] /* row keys whose base differs from the level before (Lv1: none) */ }>;
}
export interface CardPreview {
  cardKey: string; kind: CardKind; id: string;
  /** spell cards: the spell the card gives / raises, before (null = not owned) and after. */
  spell?: { id: string; before: SpellStats | null; after: SpellStats };
  /** evolve / fuse / replace: the spells it removes, at their current level. */
  consumed?: SpellStats[];
  losesRapid?: boolean;                // fuse: after it the build has no rapid-input spell left (fuseLosesRapid with the owned spells; information only since combat v3)
  freesSlot?: boolean;                 // fuse: one spell slot becomes free
  /** passive / relic cards: every OWNED spell whose rows change (before → after). */
  affected?: Array<{ id: string; before: SpellStats; after: SpellStats }>;
  /** player stats before → after (all rows; `changed` lists the keys whose value changes). */
  player?: { before: StatRow[]; after: StatRow[]; changed: string[] };
}
export interface SpellRecord {
  id: string; slot: number; level: number; tier: number;
  ownedFor: number;                    // seconds since this spell entered its slot
  damage: number; dps: number;         // damage over ownedFor
  casts: number; hits: number; kills: number;
  statuses: Record<string, number>;    // status id → applications caused
  reactions: Record<string, number>;   // reaction id → reactions fired by its hits
}
export interface RunRecord {
  time: number; level: number; kills: number; damage: number;            // damage = every source (spells, DoTs, world, reactions)
  spells: SpellRecord[];                                                   // owned, in slot order
  /** spells no longer owned (evolved / fused / replaced) and the non-spell keys ('dot' / 'world' / 'reaction'). */
  other: Array<{ id: string; damage: number; hits: number; kills: number }>;
}

// ---- interactable objects (2026-12-11, §9.4) ----
/** idle: waiting (seal not started / one-use object unused) · channel / paused / done: seal · used: one-use object consumed ·
 *  locked: guards remain or core sealed · open / boss: core ready / fight started. */
export type PoiViewState = 'idle' | 'channel' | 'paused' | 'done' | 'used' | 'open' | 'boss' | 'locked';
export interface PoiView {
  id: number; kind: string; x: number; y: number; z: number;
  element: ElementId | null;           // altar element (else null)
  state: PoiViewState;
  /** Centre distance (m) within which pressing interact uses this object (seal: starts the channel). 0 = no interaction.
   *  The single source of truth for the HUD prompt. Device footprints are already added (large devices reach farther). */
  interactRadius: number;
  /** 호환용. 모든 탐험 지점은 상호작용 입력이 필요하므로 항상 0. */
  autoRadius: number;
  guardsLeft?: number;                 // 아직 등장하지 못한 수호자까지 포함
  xpReward?: number;                   // 지금 사용하면 얻는 경험치 (난이도·획득 보너스 포함)
  ringRadius: number;                  // seal channel ring (9 m), else 0
  progress: number;                    // 0..1 (seal channel; done = 1), else 0 (1 once used)
  secondsLeft: number;                 // seal: channel seconds still needed; else 0
  secondsTotal: number;                // seal: 25; else 0
  /** Interacting now would do something. false once consumed, while locked, or when a precondition is unmet. */
  usable: boolean;
  /** i18n key suffix when !usable: 'poi.used' | 'poi.sealDone' | 'poi.sealActive' | 'poi.coreLocked' | 'poi.coreBoss' |
   *  'poi.guarded' | 'poi.springFull' | 'poi.crucibleEmpty' | 'poi.noInteract'. '' when usable. */
  reason: string;
}

/** HUD와 실제 동작이 같은 대상을 고른다. 사용 가능한 지점이 우선이며 그 안에서는 가까운 순이다. */
export function nearestPoiIndex(views: readonly PoiView[], x: number, z: number): number {
  let best = -1, distance = Infinity;
  for (let k = 0; k < views.length; k++) {
    const v = views[k];
    if (v.interactRadius <= 0 || v.reason === 'poi.sealActive' || v.reason === 'poi.coreBoss') continue;
    const d = (v.x - x) ** 2 + (v.z - z) ** 2;
    if (d > v.interactRadius ** 2) continue;
    if (best < 0 || (v.usable !== views[best].usable ? v.usable : d < distance)) {
      best = k; distance = d;
    }
  }
  return best;
}

/** 재시전까지 남은 비율. 지속형은 효과가 끝날 때까지 남은 시간도 세되 중복 구간은 한 번만 센다. */
export function cooldownFraction(sp: SpellSlotView): number {
  let left = sp.cooldown, total = sp.cooldownMax;
  if (sp.input === 'sustained') {
    const active = sp.active ?? 0, duration = sp.activeMax ?? 0, overlap = sp.cooldownOverlap ?? 0;
    left += active - Math.min(active, overlap, left);
    total += duration - Math.min(duration, overlap, total);
  }
  return total > 0 ? Math.max(0, Math.min(1, left / total)) : 0;
}

/** What the presentation layer may call. Implemented by src/sim/sim.ts */
export interface SimApi {
  readonly config: RunConfig;
  readonly time: number;                               // seconds of simulated run time
  readonly paused: boolean;                            // awaiting a starter or an offer
  readonly starterChoices: readonly string[];
  chooseStarter(id: string): boolean;
  readonly player: PlayerState;
  readonly enemies: EnemyStore;
  readonly pickups: PickupStore;
  /** 맵에 배치된 반응 지점의 사용 가능 여부. 인덱스는 world.envObjects 순서다. */
  environmentActive?(index: number): boolean;
  readonly fx: readonly FxEntity[];
  readonly instability: number;
  readonly sealsActivated: number; readonly sealsRequired: number;
  readonly worldLaws?: readonly WorldLawId[];
  readonly coreOpen: boolean; readonly bossActive: boolean;
  readonly bossDefeated?: boolean;
  readonly bossWards?: readonly import('../data/calamities').BossWard[];
  readonly bossArena?: Readonly<Pick<import('./boss').BossRt, 'phase' | 'radius' | 'coreX' | 'coreZ' | 'hint' | 'type' | 'element' | 'enemyId' | 'enraged' | 'fightT' | 'introT' | 'pose' | 'poseT' | 'strike' | 'drill'>> | null;
  readonly pendingOffer: Offer | null;
  readonly stats: RunStats;
  /** additive (sim v1): this run's 7-element pool (세계의 마력), fixed at run start. */
  readonly elementPool: readonly ElementId[];
  /** additive (sim v1): seconds until Collapse (negative once running); boss/collapse HUD. */
  readonly collapseIn: number;
  step(input: InputState): void;                       // advance exactly SIM_DT (no-op while an offer is pending)
  drainEvents(): SimEvent[];                           // returns and clears the accumulated event list
  chooseOffer(cardKey: string): void;
  rerollOffer(): void; banishOffer(cardKey: string): void; skipOffer(): void;
  // ---- manual casting (control redesign 2026-12-11) ----
  /** switch an unlocked auto slot POSITION on/off (0-based); no effect on positions that are not unlocked auto slots */
  setAutoCast?(slot: number, on: boolean): void;
  /** swap two spell slots (which spell sits on which button). Auto flags stay with the positions. */
  swapSlots?(a: number, b: number): void;
  // ---- stat preview (2026-12-11, §9.3): read-only, never changes the sim or its RNG
  /** Stat rows of spell `id` at `level` (default: the owned level, else 1) under the current passives / relics / world. */
  spellStats?(id: string, level?: number): SpellStats | null;
  /** Combat v3 (FX_CONTRACT §9.7): would a hit from the spell in slot `slot` fire reaction `reaction` (REACTIONS index)
   *  on enemy index `enemy` right now? Element / heavy, status present, the ownership rule ("a reaction needs two
   *  different spells"), spell exclusions and the per-target ICD. False for an empty slot / dead enemy. */
  reactionReady?(slot: number, reaction: number, enemy: number): boolean;
  /** Combat v3 (FX_CONTRACT §9.9, 2026-12-12): per owned slot, the evolve / fuse options the OFFER code considers
   *  eligible right now (same path as level-up / crucible cards: mastery, ownership, banish, element pool). */
  growthOptions?(): GrowthOption[];
  /** Rows for every level 1..max of spell `id` (base and effective) with each level's i18n lines. */
  spellLevelTable?(id: string): SpellLevelTable | null;
  /** Before / after of an offer card (a card of the pending offer by key, or any OfferCard object). */
  previewCard?(card: string | OfferCard): CardPreview | null;
  /** The player's global numbers, with the modifier breakdown. */
  playerStats?(): StatRow[];
  /** Run record so far: per owned spell damage / dps / casts / hits / kills / statuses / reactions. */
  runRecord?(): RunRecord;
  /** Interactable objects (§9.4): one view per world.pois entry, same order. The array and its objects are reused
   *  between calls (no per-frame garbage): read them now, do not keep references. Read-only. */
  poiViews?(): readonly PoiView[];
  /** 진행 중인 전투 전체를 문자열로 저장한다(이어하기). */
  snapshot?(): string;
  /** Dev/test hooks (used by the Spell Lab and automated tests). */
  dev: {
    grantSpell(id: string, level?: number): void; removeSpell(id: string): void; setLevel(level: number): void;
    /** opts.ward / opts.innate (playtest panel): ward = REACTIONS index + 1 that breaks it, 0 = none, absent = the
     *  normal roll (elites only) · innate = 0 none · 1 wet · 2 burn · 3 frost (INNATE_STATUS), absent = the normal roll. */
    spawnEnemy(type: string, x: number, z: number, opts?: { mutation?: number; elite?: number; flags?: number; ward?: number; innate?: number; galleryHp?: number }): void;
    // triggerBoss(x, z) (playtest panel): centre the fight there instead of the core
    killAll(): void; setTime(seconds: number): void; triggerBoss(x?: number, z?: number, type?: string, drill?: boolean): void; setInvincible(v: boolean): void;
    grantRelic(id: string): void; forceOffer(reason: Offer['reason']): void;
    // ---- playtest panel (src/ui/playtest, dev / QA builds only; FX_CONTRACT § playtest dev hooks). Optional so mocks stay valid.
    /** Put spell `id` at slot position `slot` (swap if owned elsewhere; past the end appends). Returns the position or -1. */
    setSlot?(slot: number, id: string, level?: number): number;
    /** Remove the spell at slot position `slot` (later slots shift down — slots are dense). */
    clearSlot?(slot: number): void;
    /** Natural spawning (director waves / packs, POI guards) on / off — the runtime form of &nospawn=1. */
    setNoSpawn?(v: boolean): void;
    setInfiniteMana?(v: boolean): void;
    setNoCooldown?(v: boolean): void;
    /** Live multipliers for spell `id` (1 / 1 removes the entry): dmg on its own hits, mana per cast / per second. */
    setSpellMul?(id: string, dmg: number, mana: number): void;
    clearSpellMuls?(): void;
    /** End a running boss fight WITHOUT a victory (the boss leaves, no kill / runEnd); it can be summoned again. */
    dismissBoss?(): void;
    /** HP and mana to max. */
    refill?(): void;
    /** Add a passive or raise it one level (same function the offer uses). false at max level / slots full. */
    grantPassive?(id: string): boolean;
    /** Apply the evolve / fuse / legendary result `resultId` through a one-card offer and chooseOffer. false if not eligible. */
    offerGrowth?(resultId: string): boolean;
    // ---- spell gallery (?scene=gallery, src/ui/gallery; dev / QA builds only). Optional so mocks stay valid.
    /** 허수아비: non-boss, non-allied enemies stand still and never attack (knockback / pull / airborne still move them). */
    setDummies?(v: boolean): void;
    /** 불사: a killing blow restores the enemy's max HP instead of killing it (dev killAll and falling still kill). */
    setUndying?(v: boolean): void;
    /** Remove what earlier casts left on the field: every spell-owned effect and every dynamic world object (puddles, ice
     *  sheets, clouds, burning ground). Static world objects and POI effects stay. */
    clearField?(): void;
  };
}

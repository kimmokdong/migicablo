// Simulation ↔ presentation contract.
// The sim (src/sim/**, src/data/**, src/world/** generation) is pure TypeScript: NO three.js, NO DOM, NO Math.random, NO Date.
// It advances in fixed 1/60 s steps and exposes plain data. Rendering, VFX, audio and UI only READ this data and consume events.
// The same sim runs headless in Node for balance tests.

import type { ElementId } from '../data/elements';
import type { WorldData } from '../world/types';

export const SIM_DT = 1 / 60;

export interface RunConfig {
  seed: string;
  characterId: string;
  difficulty: 0 | 1 | 2;              // 순례 / 시련 / 붕괴
  world: WorldData;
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
  // M5c (all 0..1, fading over the last 0.4 s): fear = Terrified (통곡의 바람, flees the player) · root = Rooted (no
  // movement) · corrode = Corroded (독전류, resistances neutral) · irradiate = Irradiated (독광 맥동) · dazzle = Dazzled
  // (무지개 렌즈, half attack speed) · hex = Hexed (역병 노예, rises as a thrall when it dies)
  fear?: Float32Array; root?: Float32Array; corrode?: Float32Array; irradiate?: Float32Array; dazzle?: Float32Array; hex?: Float32Array;
}

export const enum PickupKind { Xp = 0, XpBig = 1, Heal = 2, Shard = 3, Magnet = 4, Catalyst = 5 }
export interface PickupStore {
  count: number; capacity: number;
  kind: Uint8Array; x: Float32Array; y: Float32Array; z: Float32Array; value: Float32Array; age: Float32Array;
  attract: Float32Array;               // 0..1 being pulled toward the player
}

// ---------------------------------------------------------------------------------------------------------------
// Persistent spell/effect entities: anything that lives longer than one step and needs a visual (projectile, zone, beam, tornado…).
// The VFX layer keeps one visual object per FxEntity id, created from `kind`.
export interface FxEntity {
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
  | { t: 'cast'; spellId: string; kind: string; x: number; y: number; z: number; dx: number; dz: number; level: number; tier: number; elements: ElementId[] }
  | { t: 'burst'; kind: string; x: number; y: number; z: number; radius: number; elements: ElementId[]; power: number; dx?: number; dz?: number; hostile?: boolean }
  | { t: 'chain'; kind: string; points: number[] /* xyz triplets */; elements: ElementId[]; power: number }
  | { t: 'hit'; enemy: number /* id */; x: number; y: number; z: number; amount: number; element: ElementId; flags: number }
  | { t: 'kill'; enemyType: number; x: number; y: number; z: number; element: ElementId; elite: number; radius: number }
  | { t: 'reaction'; kind: string; x: number; y: number; z: number; radius: number; elements: ElementId[] }
  | { t: 'status'; enemy: number; status: string; x: number; y: number; z: number }
  | { t: 'playerHit'; amount: number; x: number; z: number; element?: ElementId }
  | { t: 'playerHeal'; amount: number }
  | { t: 'dash'; x: number; z: number; dx: number; dz: number }
  | { t: 'pickup'; kind: number; value: number }
  | { t: 'levelUp'; level: number }
  | { t: 'spellChange'; spellId: string; change: 'new' | 'level' | 'master' | 'evolve' | 'fuse' | 'legendary' }
  | { t: 'ultimate'; x: number; z: number }                                       // @deprecated: never emitted (no ultimate, casting model v2)
  | { t: 'poi'; poi: number; state: string; x: number; z: number }
  | { t: 'seal'; poi: number; stage: 'start' | 'progress' | 'done'; count: number }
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
  id: string; elements: ElementId[]; level: number; maxLevel: number; tier: number; mastered: boolean;
  cooldown: number; cooldownMax: number; damageDealt: number;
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
  rerolls: number; banishes: number; catalysts: number;
  shards: number;
  // ---- additive (sim v1) ----
  chilled: number;                                                      // 0..1 player slowed by frost (frostCore contact)
  // ---- manual casting (control redesign 2026-12-11) ----
  mana?: number; maxMana?: number; manaRegen?: number;                  // manaRegen = per second
  // ---- casting model v2 (2026-12-11) ----
  /** number of unlocked auto slots (0..3); they are the LAST slot positions (index 4, then 3, then 2). Optional in the
   *  type only so UI mocks stay valid — the sim always provides it. */
  autoSlots?: number;
}

export type CardKind = 'newSpell' | 'spellLevel' | 'newPassive' | 'passiveLevel' | 'evolve' | 'fuse' | 'legendary' | 'relic' | 'special'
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
export interface Offer { id: number; reason: 'levelUp' | 'chest' | 'altar' | 'crucible' | 'seal' | 'cursedAltar'; cards: OfferCard[]; canReroll: boolean; canBanish: boolean; canSkip: boolean; }

export interface RunStats {
  time: number; kills: number; killsByFamily: Record<string, number>; damageBySpell: Record<string, number>;
  statusCounts: Record<string, number>; reactionCounts: Record<string, number>;
  timeline: Array<{ time: number; type: string; id: string }>;
  sealsActivated: number; chestsOpened: number; exploredPct: number; level: number;
  manaGained?: number;                 // M5: total mana restored by recovery sources (rapid hits, reactions, kills)
}

/** What the presentation layer may call. Implemented by src/sim/sim.ts */
export interface SimApi {
  readonly config: RunConfig;
  readonly time: number;                               // seconds of simulated run time
  readonly paused: boolean;                            // true while an Offer is pending
  readonly player: PlayerState;
  readonly enemies: EnemyStore;
  readonly pickups: PickupStore;
  readonly fx: readonly FxEntity[];
  readonly instability: number;
  readonly sealsActivated: number; readonly sealsRequired: number;
  readonly coreOpen: boolean; readonly bossActive: boolean;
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
  /** additive (sim v1): spend one Catalyst to open the evolve/fuse choice (crucible-style offer). false if nothing eligible/no catalyst. */
  useCatalyst(): boolean;
  // ---- manual casting (control redesign 2026-12-11) ----
  /** switch an unlocked auto slot POSITION on/off (0-based); no effect on positions that are not unlocked auto slots */
  setAutoCast?(slot: number, on: boolean): void;
  /** swap two spell slots (which spell sits on which button). Auto flags stay with the positions. */
  swapSlots?(a: number, b: number): void;
  /** Dev/test hooks (used by the Spell Lab and automated tests). */
  dev: {
    grantSpell(id: string, level?: number): void; removeSpell(id: string): void; setLevel(level: number): void;
    spawnEnemy(type: string, x: number, z: number, opts?: { mutation?: number; elite?: number }): void;
    killAll(): void; setTime(seconds: number): void; triggerBoss(): void; setInvincible(v: boolean): void;
    grantRelic(id: string): void; forceOffer(reason: Offer['reason']): void;
  };
}

// Internal simulation context — the ONE mutable state object passed to every system function.
// The public SimApi (api.ts) is a read-only facade over this. Systems are plain functions `updateX(ctx)`.
// Ownership of the runtime sub-states is per module (see the import list); this file only wires them together.

import type { RunConfig, PlayerState, RunStats, SpellSlotView, PassiveView, RelicView } from './api';
import type { ElementId } from '../data/elements';
import type { WorldData } from '../world/types';
import type { Rng } from '../core/rng';
import type { SpellDef, ModValues } from '../data/defs';
import type { EnemyRt } from './enemyStore';
import type { EventQueue } from './events';
import type { FxPool, FxRt } from './fx';
import type { PickupRt } from './pickups';
import type { SpatialGrid } from './spatial';
import type { FlowField } from './flowfield';
import type { DirectorRt } from './director';
import type { PoiRt } from './pois';
import type { BossRt } from './boss';
import type { EnvRt } from './environment';
import type { OfferRt } from './offers';
import type { SpellRt } from './spells/index';

export interface Vec2 { x: number; z: number }

/** Named RNG streams (TECHNICAL_DESIGN §3). Never share a stream between subsystems. */
export interface SimRngs {
  spawn: Rng; ai: Rng; combat: Rng; offers: Rng; loot: Rng; boss: Rng; env: Rng; ecology: Rng; poi: Rng;
}

/** Aggregated modifiers. Rebuilt by mods.ts `recomputeMods` whenever passives/relics/character change.
 *  Transient effects (ultimate, resonance boost, environment) are NOT baked in here; systems apply them at use. */
export interface Mods extends ModValues {
  elemDamage: Float32Array;            // per ElementDef.index, additive bonus (×(1 + damage + elemDamage[e]))
  rules: Set<string>;                  // rule-changer flags from relics/passives/characters (see relics.ts header)
}

/** One equipped spell. Owned by spells/*, read by offers/sim views. */
export interface SpellSlotRt {
  id: string;
  def: SpellDef;
  level: number;                       // 1..def.maxLevel
  mastered: boolean;                   // base spell at Lv5 (tier 0) — eligible for evolve/fuse
  cooldown: number;                    // seconds remaining
  cooldownMax: number;                 // last computed cooldown (after mods)
  damageDealt: number;
  castCount: number;
  remainder?: { shots: number; pierce: number; jumps: number; side: number };
  acquiredAt: number;                  // sim time
  /** behaviour-private persistent state (e.g. orbit angle, alternating pulse phase) */
  state: Float64Array;                 // length 8
  // ---- manual casting (control redesign 2026-12-11) / casting model v2
  manaCost: number;                    // current mana per cast after the manaCost mod (channel: MANA.channelMin to start)
  /** sustained: seconds left of the running effect (cooldown does not tick while > 0); channel: seconds channelled */
  activeT: number;
  activeMax: number;                   // sustained: total seconds of the effect started by the last cast
  cooldownOverlap: number;             // 지속의 인장으로 늘어난 시간 중 재사용 대기가 진행되는 구간
  /** channel: the steered FxRt(s) while channelling (validate with `alive && id === chanIds[k]`), else empty */
  chan: FxRt[]; chanIds: number[];
  refunded: number;                    // rapid: castCount whose hit already refunded mana (once per cast)
}

/** Per-step casting input (copied from InputState by sim.step; read by spells/index.ts). */
export interface CastInput {
  hasAim: boolean;                     // false → legacy aim (nearest enemy)
  aimX: number; aimZ: number;          // world-space aim point (unclamped)
  held: number;                        // slot bits held this step
  prevHeld: number;                    // slot bits held last step (rising-edge detection)
  failSent: number;                    // slot bits whose current press already emitted castFail
  legacy: boolean;                     // InputState.cast absent → every owned slot held, aim at the nearest enemy, no mana
}

/** Player runtime = public PlayerState + internals. */
export interface PlayerRt extends PlayerState {
  baseMaxHp: number; baseMoveSpeed: number;
  moveSpeed: number;                   // current max speed (after mods)
  pickupRadius: number;
  armor: number;
  dashCharges: number; dashChargesMax: number;
  dashT: number; dashDirX: number; dashDirZ: number;
  pushT: number; pushVx: number; pushVz: number;
  contactInvT: number;                 // brief invulnerability after taking a hit
  pendingLevelUps: number;             // consumed by offers.ts
  regenAcc: number;
  lastSafeX: number; lastSafeZ: number;
  damageTaken: number;
  standingStillT: number;
  spellViews: SpellSlotView[]; passiveViews: PassiveView[]; relicViews: RelicView[];
  // ---- manual casting (required here; optional in the public PlayerState type)
  mana: number; maxMana: number; manaRegen: number;
  faceAimT: number;                    // seconds left facing the aim direction after a cast
  faceAimX: number; faceAimZ: number;
  channelT: number;                    // > 0 while a channel spell is active (refreshed every step; movement slowed)
  autoSlots: number;                   // unlocked auto slot positions (casting model v2)
  wardUntil?: number;                  // M5c sanctuaryMonolith: ctx.time until which damage taken is ×0.8 (inside the Sanctuary)
}

export interface Progress {
  instability: number;
  sealsActivated: number; sealsRequired: number;
  coreOpen: boolean; bossActive: boolean; bossDefeated: boolean;
  collapse: boolean;                   // Collapse (세계 붕괴) escalation running (20:00+)
  runOver: boolean; victory: boolean;
  wardsRemoved: number;
  resonanceBoostT: number;             // resonance crystal empower timer (s)
}

/** Cross-module hooks registered once at sim creation (order of registration = call order; deterministic). */
export interface Hooks {
  // 자동 플레이에서만 등록한다. 피격 피해는 보호막과 남은 체력을 반영한 실제 HP 감소량이다.
  onSpawnProbe?: (ctx: SimCtx, index: number) => void;
  onDamageProbe?: (ctx: SimCtx, lost: number, kind: string, owner: number, source: string, attack: string) => void;
  onKill: Array<(ctx: SimCtx, enemyIdx: number, element: ElementId | null) => void>;
  onPlayerHit: Array<(ctx: SimCtx, amount: number) => void>;
  onDash: Array<(ctx: SimCtx) => void>;
  onLevelUp: Array<(ctx: SimCtx, level: number) => void>;
  /** measurement probe (tools only; empty in the game): every hitEnemy that dealt damage, after HP was reduced. */
  onHit?: Array<(ctx: SimCtx, enemyIdx: number, spec: import('./combat').HitSpec, amount: number) => void>;
}

export interface SimCtx {
  cfg: RunConfig;
  world: WorldData;
  rng: SimRngs;
  tick: number;
  time: number;                        // seconds; = tick * SIM_DT (+ dev setTime offset)
  dt: number;                          // always SIM_DT
  events: EventQueue;
  player: PlayerRt;
  enemies: EnemyRt;
  pickups: PickupRt;
  fx: FxPool;
  grid: SpatialGrid;
  flow: FlowField;
  spells: SpellRt;
  mods: Mods;
  director: DirectorRt;
  pois: PoiRt;
  boss: BossRt;
  env: EnvRt;
  offers: OfferRt;
  progress: Progress;
  cast: CastInput;
  stats: RunStats;
  hooks: Hooks;
  dev: {
    invincible: boolean; noSpawn: boolean;
    neutralTrial?: boolean;           // 단독 성능 시험에서 날씨·공명과 종족별 원소 배율을 제외
    // ---- playtest panel (dev / QA builds only; FX_CONTRACT § playtest dev hooks). Absent in a normal run = inert.
    infiniteMana?: boolean;            // spells/index.ts: mana refilled to max before each casting step
    noCooldown?: boolean;              // spells/index.ts: a cast's cooldown is cut to DEV_MIN_COOLDOWN
    dmgMul?: Record<string, number>;   // combat.ts hitEnemy: × on a spell's own hits (same gate as `pw`), by spell id
    manaMul?: Record<string, number>;  // spells/index.ts manaCostOf / channelDrain: × mana per cast / per second, by spell id
    // ---- spell gallery (?scene=gallery; dev / QA builds only). Absent in a normal run = inert.
    dummies?: boolean;                 // enemyAI.ts: non-boss, non-allied enemies stand still and never attack
    undying?: boolean;                 // deaths.ts killEnemy: a killing blow restores max HP instead (killAll / falls still kill)
  };
  /** Shared scratch buffers for spatial queries (never hold across calls; nested users take scratch2). */
  scratch: Int32Array; scratch2: Int32Array; scratch3: Int32Array;
  tmp: Vec2; tmp2: Vec2;
}

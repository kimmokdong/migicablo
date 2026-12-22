// FxEntity pool + behaviour registry. Every persistent effect (player spell projectile/zone/beam, hostile bolt,
// telegraph, world zone) is an FxRt. `active` is exposed to the presentation layer as SimApi.fx (FxEntity view —
// internals are extra fields the renderer ignores). Objects are pooled: never keep a reference to a killed FxRt
// (check `alive` and `id`). Removal is deferred to `compactFx` (once per step, order-preserving) so iteration is safe.

import type { FxEntity } from './api';
import type { ElementId } from '../data/elements';
import type { SimCtx } from './ctx';
import { OWNER, ownerIndex } from './statusOwner';

export const FX_DATA_LEN = 24;
export const FX_HIT_MEMORY = 48;

export interface FxRt extends FxEntity {
  alive: boolean;
  beh: string;                         // behaviour updater key (registry); usually === kind
  owner: number;                       // spell slot index (player spells), enemy id (hostile), -1 world
  ownerId: string;                     // spell id or enemy type id for stats
  vx: number; vy: number; vz: number;
  dmg: number;                         // damage per hit (pre-mods snapshot at cast time)
  volley?: Set<number>;
  thickness?: number;
  splitPower?: number;                 // 분열 추가탄과 그 파생 효과의 피해 배율
  hitEvery: number;                    // seconds between re-hits of the same target (0 = once per entity)
  tickT: number;                       // generic accumulator
  targetId: number; targetIdx: number; // homing / tethered target (validate with resolveEnemy)
  pierce: number;                      // remaining pierces (projectiles)
  depth: number;                       // reaction depth of the source (0 for direct casts)
  n: Float64Array;                     // 16 behaviour-private numbers
  hitIds: Int32Array; hitTimes: Float32Array; hitN: number; // recent hit memory (ring)
  params: Readonly<Record<string, number>> | null;            // level param snapshot (spell levels row), read-only
  memo?: unknown;                      // 마법이 직접 쓰는 기록. 효과와 함께 저장되므로 WeakMap 대신 여기에 둔다
}

export type FxUpdater = (ctx: SimCtx, fx: FxRt) => void;
const updaters = new Map<string, FxUpdater>();
/** Register at module load. Keys must be unique; collisions throw (caught at sim creation in tests). */
export function registerFx(beh: string, fn: FxUpdater): void {
  if (updaters.has(beh) && updaters.get(beh) !== fn) throw new Error(`fx behaviour '${beh}' registered twice`);
  updaters.set(beh, fn);
}
export function getFxUpdater(beh: string): FxUpdater | undefined { return updaters.get(beh); }

export interface FxSpawn {
  splitPower?: number;
  dataLen?: number;                    // 전도망처럼 기본 크기를 넘는 효과만 별도 크기 지정
  kind: string; beh?: string; spellId?: string; elements?: ElementId[]; level?: number; tier?: FxEntity['tier'];
  x: number; y?: number; z: number; dx?: number; dz?: number; radius?: number; length?: number; life: number;
  power?: number; phase?: number; hostile?: boolean; owner?: number; ownerId?: string; dmg?: number; hitEvery?: number;
  vx?: number; vy?: number; vz?: number; pierce?: number; depth?: number; params?: Readonly<Record<string, number>> | null;
}

const EMPTY_ELEMS: ElementId[] = [];

export class FxPool {
  active: FxRt[] = [];
  private free: FxRt[] = [];
  private nextId = 1;
  private dirty = false;
  cap = 2500;

  spawn(rngNext: number, s: FxSpawn): FxRt | null {
    if (this.active.length >= this.cap) return null;
    const f = this.free.pop() ?? makeFx();
    f.alive = true; f.id = this.nextId++;
    f.kind = s.kind; f.beh = s.beh ?? s.kind; f.spellId = s.spellId ?? ''; f.elements = s.elements ?? EMPTY_ELEMS;
    f.level = s.level ?? 1; f.tier = s.tier ?? 0;
    f.x = s.x; f.y = s.y ?? 0; f.z = s.z; f.dx = s.dx ?? 0; f.dz = s.dz ?? 1;
    f.radius = s.radius ?? 1; f.length = s.length ?? 0; f.age = 0; f.life = s.life;
    f.power = s.power ?? 1; f.phase = s.phase ?? 0; f.seed = rngNext; f.hostile = s.hostile ?? false;
    const dataLen = s.dataLen ?? FX_DATA_LEN;
    if (f.data.length !== dataLen) f.data = new Float32Array(dataLen);
    else f.data.fill(0);
    f.owner = s.owner ?? -1; f.ownerId = s.ownerId ?? s.spellId ?? '';
    f.vx = s.vx ?? 0; f.vy = s.vy ?? 0; f.vz = s.vz ?? 0; f.dmg = s.dmg ?? 0; f.hitEvery = s.hitEvery ?? 0; f.tickT = 0;
    f.volley = f.memo = undefined; f.thickness = 1;
    f.splitPower = s.splitPower;
    f.targetId = -1; f.targetIdx = -1; f.pierce = s.pierce ?? 0; f.depth = s.depth ?? 0;
    f.n.fill(0); f.hitN = 0; f.params = s.params ?? null;
    this.active.push(f);
    return f;
  }

  kill(f: FxRt): void { if (f.alive) { f.alive = false; this.dirty = true; } }

  /** Remove dead entities, preserving order (deterministic). Call once per step after all updates. */
  compact(): void {
    if (!this.dirty) return;
    const a = this.active; let w = 0;
    for (let r = 0; r < a.length; r++) { const f = a[r]; if (f.alive) a[w++] = f; else this.free.push(f); }
    a.length = w; this.dirty = false;
  }

  clear(): void { for (const f of this.active) { f.alive = false; this.free.push(f); } this.active.length = 0; }
}

function makeFx(): FxRt {
  return {
    id: 0, kind: '', spellId: '', elements: EMPTY_ELEMS, level: 1, tier: 0, x: 0, y: 0, z: 0, dx: 0, dz: 1, radius: 1, length: 0,
    age: 0, life: 1, power: 1, phase: 0, seed: 0, hostile: false, data: new Float32Array(FX_DATA_LEN),
    alive: false, beh: '', owner: -1, ownerId: '', vx: 0, vy: 0, vz: 0, dmg: 0, hitEvery: 0, tickT: 0, targetId: -1, targetIdx: -1,
    pierce: 0, depth: 0, n: new Float64Array(16), hitIds: new Int32Array(FX_HIT_MEMORY), hitTimes: new Float32Array(FX_HIT_MEMORY), hitN: 0,
    params: null,
  };
}

/** Hit memory helper: returns true if `enemyId` may be hit now (not hit before, or last hit ≥ hitEvery ago) and records it. */
export function fxCanHit(fx: FxRt, enemyId: number, now: number): boolean {
  const n = fx.hitN < FX_HIT_MEMORY ? fx.hitN : FX_HIT_MEMORY;
  for (let k = 0; k < n; k++) {
    if (fx.hitIds[k] === enemyId) {
      if (fx.hitEvery > 0 && now - fx.hitTimes[k] >= fx.hitEvery) { fx.hitTimes[k] = now; return true; }
      return false;
    }
  }
  const slot = fx.hitN % FX_HIT_MEMORY;
  fx.hitIds[slot] = enemyId; fx.hitTimes[slot] = now; fx.hitN++;
  return true;
}

/** Generic per-step driver: ages entities, dispatches to their behaviour, kills expired ones, compacts. */
export function updateFx(ctx: SimCtx): void {
  const a = ctx.fx.active; const dt = ctx.dt;
  // iterate by index over a snapshot length: entities spawned during this pass are updated next step
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const f = a[i];
    if (!f.alive) continue;
    f.age += dt;
    const up = updaters.get(f.beh);
    if (up) {
      // reaction ownership: everything a spell's fx does counts as that spell (statusOwner.ts)
      const prev = OWNER.cur;
      OWNER.cur = f.spellId && !f.hostile ? ownerIndex(ctx.spells.srcNames, f.spellId) : 0;
      up(ctx, f);
      OWNER.cur = prev;
    }
    if (f.alive && f.age >= f.life) ctx.fx.kill(f);
  }
  ctx.fx.compact();
}

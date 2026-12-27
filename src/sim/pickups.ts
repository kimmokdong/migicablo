// [W1] Pickups SoA (capacity 6144): magnet, attraction, collection, XP gem merging when crowded.
//
// value semantics per kind: Xp/XpBig = XP units; Heal = HP points (values ≤ 1 are treated as a fraction of max HP);
// Shard = shards; Magnet = unused.
// Merging (deterministic, index order): above pickupMergeHard gems (or every pickupMergeInterval s above pickupMergeSoft)
// idle XP gems farther than pickupMergeDistance from the player are folded per 4 m cell into the cell's first gem;
// once per second idle XP gems older than 90 s and farther than 40 m are folded per 16 m cell.
import type { PickupStore } from './api';
import { PickupKind } from './api';
import type { SimCtx } from './ctx';
import { BALANCE } from '../data/balance';
import { cellIndex, WORLD_CELLS } from '../world/types';
import { groundY } from './worldQuery';
import { addXp, healPlayer } from './player';

export const PICKUP_CAPACITY = 6144;
const MERGE_SIDE_MAX = Math.ceil(WORLD_CELLS / 4) + 1;
const HALF = WORLD_CELLS / 2;

export interface PickupRt extends PickupStore {
  vx: Float32Array; vz: Float32Array;
  // ---- internals
  dead: Uint8Array;                    // marked for removal by merging
  mergeHead: Int32Array; mergeStamp: Int32Array; stamp: number;
  mergeT: number; oldMergeT: number;
}

export function createPickups(): PickupRt {
  const c = PICKUP_CAPACITY;
  const f = () => new Float32Array(c);
  return {
    count: 0, capacity: c,
    kind: new Uint8Array(c), x: f(), y: f(), z: f(), value: f(), age: f(), attract: f(),
    vx: f(), vz: f(),
    dead: new Uint8Array(c),
    mergeHead: new Int32Array(MERGE_SIDE_MAX * MERGE_SIDE_MAX), mergeStamp: new Int32Array(MERGE_SIDE_MAX * MERGE_SIDE_MAX), stamp: 0,
    mergeT: 0, oldMergeT: 1,
  };
}

const isXp = (k: number) => k === PickupKind.Xp || k === PickupKind.XpBig;

export function spawnPickup(ctx: SimCtx, kind: PickupKind, x: number, z: number, value: number, attract = false): void {
  const s = ctx.pickups;
  if (!(value > 0) && kind !== PickupKind.Magnet) value = 0;
  if (s.count >= s.capacity) {
    // 탐험 보상은 결정이 가득 차도 멀리 있는 결정에 합쳐지지 않도록 바로 지급한다.
    if (attract && isXp(kind)) { addXp(ctx, value); return; }
    if (isXp(kind)) { addToNearestGem(ctx, x, z, value); return; }
    // make room: aggressive merge of every idle XP gem, then retry once
    mergeGems(ctx, 0, BALANCE.pickupMergeCell * 2, 0);
    if (s.count >= s.capacity) return;
  }
  const i = s.count++;
  s.kind[i] = kind; s.x[i] = x; s.z[i] = z; s.y[i] = groundY(ctx, x, z) + BALANCE.pickupHover;
  s.value[i] = value; s.age[i] = 0; s.attract[i] = 0; s.vx[i] = 0; s.vz[i] = 0; s.dead[i] = 0;
  // 허공·장애물·고립된 섬의 보상은 흡수 반경 밖이라도 즉시 플레이어에게 날아간다.
  if (attract || !ctx.flow.reachable[cellIndex(ctx.world, x, z)]) s.attract[i] = 0.01;
  if (kind === PickupKind.Xp && value >= BALANCE.pickupBigValue) s.kind[i] = PickupKind.XpBig;
}

function addToNearestGem(ctx: SimCtx, x: number, z: number, value: number): void {
  const s = ctx.pickups;
  let best = -1, bd = Infinity;
  for (let i = 0; i < s.count; i++) {
    if (!isXp(s.kind[i])) continue;
    const dx = s.x[i] - x, dz = s.z[i] - z, d = dx * dx + dz * dz;
    if (d < bd) { bd = d; best = i; }
  }
  if (best >= 0) {
    s.value[best] += value;
    if (s.value[best] >= BALANCE.pickupBigValue) s.kind[best] = PickupKind.XpBig;
  }
}

/** Fold idle XP gems that are farther than minDist from the player (and older than minAge) per `cell` m cell. */
function mergeGems(ctx: SimCtx, minDist: number, cell: number, minAge: number): void {
  const s = ctx.pickups, p = ctx.player;
  const side = Math.ceil(WORLD_CELLS / cell);
  const stamp = ++s.stamp;
  const md2 = minDist * minDist;
  let merged = 0;
  for (let i = 0; i < s.count; i++) {
    if (!isXp(s.kind[i]) || s.attract[i] > 0 || s.age[i] < minAge) continue;
    const dx = s.x[i] - p.x, dz = s.z[i] - p.z;
    if (dx * dx + dz * dz <= md2) continue;
    let cx = Math.floor((s.x[i] + HALF) / cell), cz = Math.floor((s.z[i] + HALF) / cell);
    if (cx < 0) cx = 0; else if (cx >= side) cx = side - 1;
    if (cz < 0) cz = 0; else if (cz >= side) cz = side - 1;
    const c = cz * side + cx;
    if (s.mergeStamp[c] !== stamp) { s.mergeStamp[c] = stamp; s.mergeHead[c] = i; continue; }
    const h = s.mergeHead[c];
    s.value[h] += s.value[i];
    if (s.value[h] >= BALANCE.pickupBigValue) s.kind[h] = PickupKind.XpBig;
    s.dead[i] = 1; merged++;
  }
  if (merged > 0) compact(s);
}

/** Order-preserving removal of entries marked dead. */
function compact(s: PickupRt): void {
  let w = 0;
  for (let r = 0; r < s.count; r++) {
    if (s.dead[r]) { s.dead[r] = 0; continue; }
    if (w !== r) {
      s.kind[w] = s.kind[r]; s.x[w] = s.x[r]; s.y[w] = s.y[r]; s.z[w] = s.z[r]; s.value[w] = s.value[r];
      s.age[w] = s.age[r]; s.attract[w] = s.attract[r]; s.vx[w] = s.vx[r]; s.vz[w] = s.vz[r];
    }
    w++;
  }
  s.count = w;
}

function removeAt(s: PickupRt, i: number): void {
  const last = s.count - 1;
  if (i !== last) {
    s.kind[i] = s.kind[last]; s.x[i] = s.x[last]; s.y[i] = s.y[last]; s.z[i] = s.z[last]; s.value[i] = s.value[last];
    s.age[i] = s.age[last]; s.attract[i] = s.attract[last]; s.vx[i] = s.vx[last]; s.vz[i] = s.vz[last]; s.dead[i] = s.dead[last];
  }
  s.dead[last] = 0;
  s.count = last;
}

export function updatePickups(ctx: SimCtx): void {
  const s = ctx.pickups, p = ctx.player, dt = ctx.dt;
  // ---- crowd control
  if (s.mergeT > 0) s.mergeT -= dt;
  if (s.count > BALANCE.pickupMergeHard || (s.count > BALANCE.pickupMergeSoft && s.mergeT <= 0)) {
    mergeGems(ctx, BALANCE.pickupMergeDistance, BALANCE.pickupMergeCell, 0);
    s.mergeT = BALANCE.pickupMergeInterval;
  }
  s.oldMergeT -= dt;
  if (s.oldMergeT <= 0) {
    s.oldMergeT = 1;
    mergeGems(ctx, BALANCE.pickupOldDistance, BALANCE.pickupOldCell, BALANCE.pickupOldAge);
  }

  const alive = p.alive;
  const R = BALANCE.pickupRadius * (1 + ctx.mods.pickupRadius);
  const R2 = R * R;
  const collect = BALANCE.pickupCollectRadius;
  // backwards so swap-remove never skips an unprocessed entry
  for (let i = s.count - 1; i >= 0; i--) {
    s.age[i] += dt;
    const dx = p.x - s.x[i], dz = p.z - s.z[i];
    const d2 = dx * dx + dz * dz;
    if (!alive) continue;
    if (s.attract[i] <= 0) {
      if (d2 > R2) continue;
      s.attract[i] = 0.01;
    }
    // attracted: accelerate toward the player
    s.attract[i] = Math.min(1, s.attract[i] + dt * 4);
    const d = Math.sqrt(d2);
    let sp = Math.hypot(s.vx[i], s.vz[i]) + BALANCE.pickupAcceleration * dt;
    if (sp > BALANCE.pickupSpeed) sp = BALANCE.pickupSpeed;
    if (d <= collect || d <= sp * dt) { collectAt(ctx, i); continue; }
    const ux = dx / d, uz = dz / d;
    s.vx[i] = ux * sp; s.vz[i] = uz * sp;
    s.x[i] += s.vx[i] * dt; s.z[i] += s.vz[i] * dt;
    s.y[i] = groundY(ctx, s.x[i], s.z[i]) + BALANCE.pickupHover;
  }
}

function collectAt(ctx: SimCtx, i: number): void {
  const s = ctx.pickups, p = ctx.player;
  const kind = s.kind[i] as PickupKind, value = s.value[i];
  removeAt(s, i);
  switch (kind) {
    case PickupKind.Xp: case PickupKind.XpBig: addXp(ctx, value); break;
    case PickupKind.Heal: healPlayer(ctx, value <= 1 ? value * p.maxHp : value); break;
    case PickupKind.Shard: p.shards += value; break;
    case PickupKind.Magnet: vacuumXp(ctx); break;
  }
  if (kind !== PickupKind.Xp) ctx.events.push({ t: 'pickup', kind, value });
}

/** Pull every XP gem to the player (seal reward, magnet pickup). */
export function vacuumXp(ctx: SimCtx): void {
  const s = ctx.pickups;
  for (let i = 0; i < s.count; i++) if (isXp(s.kind[i]) && s.attract[i] <= 0) s.attract[i] = 0.01;
}

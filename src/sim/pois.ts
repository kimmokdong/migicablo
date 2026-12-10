// [W2] POIs: start, chests, altars, crucible, cursed altar, spring, tablet, resonance crystal, seals (channel), core.
//
// Interaction: the nearest usable POI within OBJECTIVES.interactRadius (2.5 m) is used on an `input.interact` edge.
// Auto-trigger (keeps bots simple): chest / guardedChest / spring / tablet / resCrystal fire when the player is within
// OBJECTIVES.touchRadius (1.5 m). Altar / crucible / cursedAltar need interact. Every state change emits
// `{t:'poi', poi: Poi.id, state}` with state ∈ 'used' | 'channel' | 'paused' | 'done' | 'open' | 'boss'.
//   chest        → queueOffer('chest', {poi}); guardedChest → same (W4: rarity +1 when world.pois[poi].kind === 'guardedChest');
//                  its elite guard pack spawns on the first update near the chest (skipped with dev.noSpawn).
//   altar        → queueOffer('altar', {element: poi.element, poi}); crucible → queueOffer('crucible', {poi});
//   cursedAltar  → queueOffer('cursedAltar', {poi}) (W4 applies the cost). All one use.
//   spring       → heal OBJECTIVES.healFraction × maxHp once.
//   tablet       → XP burst + announce 'announce.tabletLore' {poi}.
//   resCrystal   → destroyed on touch: XP burst + progress.resonanceBoostT = 20 + burst 'resCrystalShatter'.
// Seals: channel OBJECTIVES.sealSeconds while the player is within sealRadius (pause outside, never reset); start spawns
// the seal wave (warden + elites of a dominant family + trickle, all EF.Seal). Done → sealsActivated++, instability +1,
// catalyst +1, vacuumXp, queueOffer('seal'), announce 'announce.sealInsight'. Optional seals (beyond sealsRequired)
// also remove a ward (progress.wardsRemoved++, announce 'announce.wardRemoved'). Core opens at sealsRequired seals.
// Core: entering coreRadius (or interact) while open → startBoss.

import { OBJECTIVES } from '../data/director';
import { ENEMY_INDEX } from '../data/enemies';
import type { EnemyFamily } from '../data/defs';
import { PickupKind, type InputState } from './api';
import { startBoss } from './boss';
import type { SimCtx } from './ctx';
import { pickEnemyType, spawnEnemyNear, enemyColumns } from './director';
import { EF } from './enemyStore';
import type { FxRt } from './fx';
import { queueOffer } from './offers';
import { spawnPickup, vacuumXp } from './pickups';
import { healPlayer } from './player';
import { DIRECTOR as D } from '../data/director';
import type { Poi } from '../world/types';

export const PS_IDLE = 0, PS_USED = 1, PS_CHANNEL = 2, PS_PAUSED = 3, PS_DONE = 4, PS_OPEN = 5, PS_BOSS = 6, PS_LOCKED = 7;

export interface PoiRt {
  count: number;
  state: Uint8Array;                   // PS_* per world.pois index
  progress: Float32Array;              // seal channel seconds
  trickleT: Float32Array;              // seal trickle timer
  lastTick: Int32Array;                // last whole second announced (seal progress events)
  fx: Array<FxRt | null>;              // sealField / coreGate visual per POI
  fxId: Int32Array;
  started: boolean;                    // first update ran (guards, visuals)
  coreIdx: number;                     // index of the core POI or −1
  guarded: Uint8Array;                 // guarded chest pack already spawned
  /** Device footprint per POI (m): outer radius of the colliders standing on it (generated worlds: core engine 6.8,
   *  crucible 4, spring 2.1 …). Touch / interact distances are measured from this edge, not the centre — otherwise a
   *  device bigger than the radius can never be reached (the core could not be entered on generated worlds). */
  foot: Float32Array;
}

function footprints(ctx: SimCtx): Float32Array {
  const pois = ctx.world.pois, out = new Float32Array(pois.length);
  const cols = ctx.world.colliders ?? [];
  for (let k = 0; k < pois.length; k++) {
    let fr = 0;
    for (const c of cols) {
      const d = Math.hypot(c.x - pois[k].x, c.z - pois[k].z);
      const r = c.t === 'circle' ? c.r : Math.hypot(c.hx, c.hz);
      if (d < 1.5 || d < r) fr = Math.max(fr, d + r);
    }
    out[k] = fr;
  }
  return out;
}
/** Squared distance from the player to a POI's device edge (0 inside). */
function edge2(foot: number, d2: number): number {
  if (foot <= 0) return d2;
  const e = Math.max(0, Math.sqrt(d2) - foot);
  return e * e;
}

export function createPois(ctx: SimCtx): PoiRt {
  const n = ctx.world.pois.length;
  let core = -1;
  for (let k = 0; k < n; k++) if (ctx.world.pois[k].kind === 'core') { core = k; break; }
  return {
    count: n, state: new Uint8Array(n), progress: new Float32Array(n), trickleT: new Float32Array(n),
    lastTick: new Int32Array(n), fx: new Array<FxRt | null>(n).fill(null), fxId: new Int32Array(n), started: false, coreIdx: core, guarded: new Uint8Array(n),
    foot: footprints(ctx),
  };
}

function poiEvent(ctx: SimCtx, k: number, state: string): void {
  const poi = ctx.world.pois[k];
  ctx.events.push({ t: 'poi', poi: poi.id, state, x: poi.x, z: poi.z });
}

function setState(ctx: SimCtx, k: number, s: number, name: string): void {
  ctx.pois.state[k] = s;
  poiEvent(ctx, k, name);
}

function visual(ctx: SimCtx, k: number): FxRt | null {
  const f = ctx.pois.fx[k];
  return f && f.alive && f.id === ctx.pois.fxId[k] ? f : null;
}

function ensureVisual(ctx: SimCtx, k: number, kind: 'sealField' | 'coreGate', radius: number): FxRt | null {
  const have = visual(ctx, k);
  if (have) return have;
  const poi = ctx.world.pois[k];
  const f = ctx.fx.spawn(ctx.rng.poi.next(), {
    kind, x: poi.x, y: poi.y, z: poi.z, radius, life: Infinity, power: 0, phase: 0, hostile: kind === 'sealField', owner: poi.id, ownerId: 'poi',
  });
  ctx.pois.fx[k] = f; ctx.pois.fxId[k] = f ? f.id : 0;
  if (f) f.data[0] = poi.id;
  return f;
}

function dominantFamily(ctx: SimCtx): EnemyFamily {
  const dom = ctx.world.ecology.dominant;
  const list = dom.length ? dom : D.fallbackDominant;
  return ctx.rng.poi.pick(list) as EnemyFamily;
}

function xpBurst(ctx: SimCtx, poi: Poi, total: number): void {
  const n = OBJECTIVES.xpBurstGems, rng = ctx.rng.poi;
  for (let g = 0; g < n; g++) {
    const a = rng.range(0, Math.PI * 2), r = rng.range(0.6, 1.8);
    spawnPickup(ctx, PickupKind.Xp, poi.x + Math.sin(a) * r, poi.z + Math.cos(a) * r, total / n);
  }
}

/** Guarded-chest packs ambush: they spawn around the chest when the player first comes within guardAmbushRange
 *  (so a chest near the start never sends elites at a player who has not chosen to go there). */
function spawnGuards(ctx: SimCtx): void {
  if (ctx.dev.noSpawn || ctx.cfg.dev?.noSpawn) return;
  const pois = ctx.world.pois, rng = ctx.rng.poi, s = ctx.pois;
  const px = ctx.player.x, pz = ctx.player.z, r2 = OBJECTIVES.guardAmbushRange ** 2;
  for (let k = 0; k < pois.length; k++) {
    if (pois[k].kind !== 'guardedChest' || s.guarded[k]) continue;
    const dx = pois[k].x - px, dz = pois[k].z - pz;
    if (dx * dx + dz * dz > r2) continue;
    s.guarded[k] = 1;
    const fam = dominantFamily(ctx);
    for (let g = 0; g < OBJECTIVES.guardedChestGuards; g++) {
      const type = pickEnemyType(ctx, rng, fam, 300);
      if (type < 0) continue;
      spawnEnemyNear(ctx, rng, type, pois[k].x, pois[k].z, 3, OBJECTIVES.guardRange, { elite: g === 0 ? 1 : 0 });
    }
  }
}

function startSealWave(ctx: SimCtx, k: number): void {
  if (ctx.dev.noSpawn || ctx.cfg.dev?.noSpawn) return;
  const poi = ctx.world.pois[k], rng = ctx.rng.poi;
  const w = spawnEnemyNear(ctx, rng, ENEMY_INDEX.warden, poi.x, poi.z, OBJECTIVES.sealMinRange, OBJECTIVES.sealMaxRange, { elite: 2, flags: EF.Seal });
  if (w >= 0) ctx.director.lastSealWardenAt = ctx.time;
  const fam = dominantFamily(ctx);
  for (let g = 0; g < OBJECTIVES.sealElites; g++) {
    const type = pickEnemyType(ctx, rng, fam, Math.max(ctx.time, 240));
    if (type >= 0) spawnEnemyNear(ctx, rng, type, poi.x, poi.z, OBJECTIVES.sealMinRange, OBJECTIVES.sealMaxRange, { elite: 1, flags: EF.Seal });
  }
}

function sealTrickle(ctx: SimCtx, k: number): void {
  if (ctx.dev.noSpawn || ctx.cfg.dev?.noSpawn) return;
  const poi = ctx.world.pois[k], rng = ctx.rng.poi;
  const fam = dominantFamily(ctx);
  for (let g = 0; g < OBJECTIVES.sealTrickleCount; g++) {
    const type = pickEnemyType(ctx, rng, fam);
    if (type >= 0) spawnEnemyNear(ctx, rng, type, poi.x, poi.z, OBJECTIVES.sealMinRange, OBJECTIVES.sealMaxRange, { flags: EF.Seal });
  }
}

function completeSeal(ctx: SimCtx, k: number): void {
  const p = ctx.progress, poi = ctx.world.pois[k];
  setState(ctx, k, PS_DONE, 'done');
  p.sealsActivated++;
  ctx.stats.sealsActivated = p.sealsActivated;
  ctx.stats.timeline.push({ time: ctx.time, type: 'seal', id: String(poi.id) });
  p.instability++;
  ctx.player.catalysts++;
  vacuumXp(ctx);
  queueOffer(ctx, 'seal', { poi: poi.id });
  ctx.events.push({ t: 'seal', poi: poi.id, stage: 'done', count: p.sealsActivated });
  ctx.events.push({ t: 'burst', kind: 'sealComplete', x: poi.x, y: poi.y, z: poi.z, radius: OBJECTIVES.sealRadius, elements: [], power: 1 });
  const cal = ctx.world.calamity;
  const pats = cal.patterns;
  ctx.events.push({
    t: 'announce', key: 'announce.sealInsight',
    params: { aspect: cal.aspect, pattern: pats.length ? pats[(p.sealsActivated - 1) % pats.length] : '', calamity: cal.type, n: p.sealsActivated },
  });
  const required = p.sealsRequired || OBJECTIVES.requiredSeals;
  if (p.sealsActivated > required && cal.wards.length > 0 && p.wardsRemoved < cal.wards.length) {
    const ward = cal.wards[p.wardsRemoved];
    p.wardsRemoved++;
    ctx.events.push({ t: 'announce', key: 'announce.wardRemoved', params: { ward, left: cal.wards.length - p.wardsRemoved } });
  }
  const f = visual(ctx, k);
  if (f) { f.phase = 3; f.power = 1; f.hostile = false; }
  if (!p.coreOpen && p.sealsActivated >= required) openCore(ctx);
}

function openCore(ctx: SimCtx): void {
  const p = ctx.progress, s = ctx.pois;
  p.coreOpen = true;
  ctx.events.push({ t: 'announce', key: 'announce.coreOpen' });
  if (s.coreIdx >= 0) {
    setState(ctx, s.coreIdx, PS_OPEN, 'open');
    const f = ensureVisual(ctx, s.coreIdx, 'coreGate', OBJECTIVES.coreRadius);
    if (f) { f.phase = 0; f.power = 1; }
  }
}

function useOnce(ctx: SimCtx, k: number): void {
  const poi = ctx.world.pois[k];
  switch (poi.kind) {
    case 'chest': case 'guardedChest':
      queueOffer(ctx, 'chest', { poi: poi.id }); ctx.stats.chestsOpened++; break;
    case 'altar': queueOffer(ctx, 'altar', { element: poi.element, poi: poi.id }); break;
    case 'crucible': queueOffer(ctx, 'crucible', { poi: poi.id }); break;
    case 'cursedAltar': queueOffer(ctx, 'cursedAltar', { poi: poi.id }); break;
    case 'spring': healPlayer(ctx, ctx.player.maxHp * OBJECTIVES.healFraction); break;
    case 'tablet':
      xpBurst(ctx, poi, OBJECTIVES.tabletXp);
      ctx.events.push({ t: 'announce', key: 'announce.tabletLore', params: { poi: poi.id } });
      break;
    case 'resCrystal':
      xpBurst(ctx, poi, OBJECTIVES.resCrystalXp);
      ctx.progress.resonanceBoostT = OBJECTIVES.resonanceSeconds;
      ctx.events.push({ t: 'burst', kind: 'resCrystalShatter', x: poi.x, y: poi.y, z: poi.z, radius: 2, elements: [ctx.world.environment.resonance], power: 1 });
      break;
    default: return;
  }
  setState(ctx, k, PS_USED, 'used');
}

const AUTO = new Set(['chest', 'guardedChest', 'spring', 'tablet', 'resCrystal']);
const ONCE = new Set(['chest', 'guardedChest', 'altar', 'crucible', 'cursedAltar', 'spring', 'tablet', 'resCrystal']);

export function updatePois(ctx: SimCtx, input: InputState): void {
  const s = ctx.pois, pois = ctx.world.pois, p = ctx.progress;
  if (p.resonanceBoostT > 0) p.resonanceBoostT = Math.max(0, p.resonanceBoostT - ctx.dt);
  if (!s.started) {
    s.started = true;
    enemyColumns(ctx.enemies);
    for (let k = 0; k < s.count; k++) if (pois[k].kind === 'seal') ensureVisual(ctx, k, 'sealField', OBJECTIVES.sealRadius);
  }
  if ((ctx.tick & 15) === 0) spawnGuards(ctx);
  if (p.runOver || !ctx.player.alive) return;
  const px = ctx.player.x, pz = ctx.player.z;
  const ir2 = OBJECTIVES.interactRadius ** 2, tr2 = OBJECTIVES.touchRadius ** 2;
  let best = -1, bestD = Infinity;

  for (let k = 0; k < s.count; k++) {
    const poi = pois[k], st = s.state[k];
    const dx = poi.x - px, dz = poi.z - pz, d2 = dx * dx + dz * dz;
    if (poi.kind === 'seal') { updateSeal(ctx, k, d2, input.interact); continue; }
    const e2 = edge2(s.foot[k], d2);
    if (poi.kind === 'core') {
      if (p.coreOpen && st === PS_OPEN && !p.bossActive && !p.bossDefeated && (d2 <= OBJECTIVES.coreRadius ** 2 || e2 <= tr2)) enterCore(ctx, k);
      else if (st === PS_OPEN && e2 <= ir2 && e2 < bestD) { best = k; bestD = e2; }
      continue;
    }
    if (st !== PS_IDLE || !ONCE.has(poi.kind)) continue;
    if (AUTO.has(poi.kind) && e2 <= tr2) { useOnce(ctx, k); continue; }
    if (e2 <= ir2 && e2 < bestD) { best = k; bestD = e2; }
  }
  if (input.interact && best >= 0) {
    if (pois[best].kind === 'core') { if (p.coreOpen && !p.bossActive && !p.bossDefeated) enterCore(ctx, best); }
    else useOnce(ctx, best);
  }
  // keep the core gate visual in sync with the boss
  if (s.coreIdx >= 0) {
    const f = visual(ctx, s.coreIdx);
    if (f) f.phase = p.bossActive ? 1 : p.bossDefeated ? 2 : 0;
  }
}

function enterCore(ctx: SimCtx, k: number): void {
  setState(ctx, k, PS_BOSS, 'boss');
  startBoss(ctx);
}

/** Seal activation is a decision: an idle seal starts when the player presses interact within sealStartRadius (4 m) of the
 *  device or touches it (within interactRadius). Walking through the ring does nothing. Once started, the channel only
 *  needs the player inside the ring (pause outside, never reset). */
function updateSeal(ctx: SimCtx, k: number, d2: number, interact: boolean): void {
  const s = ctx.pois, poi = ctx.world.pois[k], st = s.state[k];
  if (st === PS_DONE) return;
  const inside = d2 <= OBJECTIVES.sealRadius ** 2;
  const f = visual(ctx, k) ?? ensureVisual(ctx, k, 'sealField', OBJECTIVES.sealRadius);
  if (st === PS_IDLE) {
    if (!((interact && d2 <= OBJECTIVES.sealStartRadius ** 2) || d2 <= OBJECTIVES.interactRadius ** 2)) return;
    setState(ctx, k, PS_CHANNEL, 'channel');
    ctx.events.push({ t: 'seal', poi: poi.id, stage: 'start', count: ctx.progress.sealsActivated });
    s.trickleT[k] = OBJECTIVES.sealTrickleEvery;
    startSealWave(ctx, k);
  } else if (st === PS_CHANNEL && !inside) { setState(ctx, k, PS_PAUSED, 'paused'); }
  else if (st === PS_PAUSED && inside) { setState(ctx, k, PS_CHANNEL, 'channel'); }

  const cur = s.state[k];
  if (cur === PS_CHANNEL) {
    s.progress[k] += ctx.dt;
    s.trickleT[k] -= ctx.dt;
    if (s.trickleT[k] <= 0) { s.trickleT[k] += OBJECTIVES.sealTrickleEvery; sealTrickle(ctx, k); }
    const sec = Math.floor(s.progress[k] / OBJECTIVES.sealProgressEvery);
    if (sec > s.lastTick[k] && s.progress[k] < OBJECTIVES.sealSeconds) {
      s.lastTick[k] = sec;
      ctx.events.push({ t: 'seal', poi: poi.id, stage: 'progress', count: Math.round((s.progress[k] / OBJECTIVES.sealSeconds) * 100) });
    }
  }
  if (f) { f.power = Math.min(1, s.progress[k] / OBJECTIVES.sealSeconds); f.phase = cur === PS_CHANNEL ? 1 : cur === PS_PAUSED ? 2 : 0; }
  if (s.progress[k] >= OBJECTIVES.sealSeconds) completeSeal(ctx, k);
}

/** No hooks needed (seal kill counting is not required for completion). */
export function installPoiHooks(_ctx: SimCtx): void {}

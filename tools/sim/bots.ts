// [W5] Headless bot policies: movement (kite / idle / objective) and card picking.
// Pure functions of the public SimApi state (+ sim.config.world) and the event stream the runner feeds in.
// No sim internals are touched here.
import type { SimApi, InputState, OfferCard, Offer, SimEvent, SpellSlotView } from '../../src/sim/api';
import { EnemyState } from '../../src/sim/api';
import { Walk, walkAt, type WorldData, type Poi } from '../../src/world/types';
import { pairKey, type ElementId } from '../../src/data/elements';
import { FUSIONS, SPELLS } from '../../src/data/spells/index';
import { Rng } from '../../src/core/rng';

export type MovementPolicy = 'kite' | 'idle' | 'objective';
export type CardPolicy = 'fire-first' | 'lightning-chain' | 'ice-control' | 'random' | 'fusion-greedy' | 'evolve-greedy' | 'balanced' | 'no-evolve';
export const MOVEMENT_POLICIES: MovementPolicy[] = ['kite', 'idle', 'objective'];
export const CARD_POLICIES: CardPolicy[] = ['fire-first', 'lightning-chain', 'ice-control', 'random', 'fusion-greedy', 'evolve-greedy', 'balanced', 'no-evolve'];

const KITE = {
  enemyRange: 14, hostilePad: 3, hostileWeight: 12, gemRange: 18, gemWeight: 0.35,
  orbitRadius: 26, orbitSpeed: 0.2, anchorWeight: 0.25, probe: 2, dashRange: 2.2,
  sealRing: 9, sealKeep: 6.5, detourRange: 25, interactRange: 2.5, objectiveLevel: 8, objectiveTime: 240,
  // competent pacing: seal k is attempted no earlier than sealAt[k] (s); the core no earlier than coreAt.
  sealAt: [300, 600, 840, 1e9, 1e9], coreAt: 960,
};

// =================================================================================================================
// Movement
export interface BotState {
  policy: MovementPolicy;
  world: WorldData;
  cx: number; cz: number;                // island centroid (walkable cells)
  anchorA: number;                       // orbit anchor angle
  poiDone: Map<number, boolean>;         // poi id → finished (from events)
  sealsDone: number;
  sealActive: boolean;
  sealPoi: number;                       // poi id of the seal being channelled (-1 none)
  coreOpen: boolean; bossStarted: boolean;
  lastX: number; lastZ: number; stuckT: number; detourT: number; detourSign: number;
  lastInteract: number;
  rng: Rng;
}

export function createBot(sim: SimApi, policy: MovementPolicy, seed: string): BotState {
  const w = sim.config.world;
  const n = w.cells, half = (n * w.cell) / 2;
  let sx = 0, sz = 0, c = 0;
  for (let cz = 0; cz < n; cz += 2) for (let cx = 0; cx < n; cx += 2) {
    if (w.walk[cz * n + cx] !== Walk.Open) continue;
    sx += (cx + 0.5) * w.cell - half; sz += (cz + 0.5) * w.cell - half; c++;
  }
  return {
    policy, world: w, cx: c ? sx / c : 0, cz: c ? sz / c : 0, anchorA: 0, poiDone: new Map(), sealsDone: 0, sealActive: false, sealPoi: -1,
    coreOpen: false, bossStarted: false, lastX: sim.player.x, lastZ: sim.player.z, stuckT: 0, detourT: 0, detourSign: 1,
    lastInteract: -10, rng: new Rng(`${seed}/bot`),
  };
}

/** Feed drained events so the bot knows which POIs are used/done. */
export function botObserve(bot: BotState, events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.t === 'poi') { if (e.state === 'used' || e.state === 'done' || e.state === 'boss') bot.poiDone.set(e.poi, true); if (e.state === 'boss') bot.bossStarted = true; }
    else if (e.t === 'seal' && e.stage === 'start') { bot.sealActive = true; bot.sealPoi = e.poi; }
    else if (e.t === 'seal' && e.stage === 'done') { bot.sealActive = false; bot.sealPoi = -1; bot.poiDone.set(e.poi, true); bot.sealsDone = Math.max(bot.sealsDone, e.count); }
    else if (e.t === 'boss' && e.stage === 'intro') bot.bossStarted = true;
  }
}

function walkable(w: WorldData, x: number, z: number): boolean { return walkAt(w, x, z) === Walk.Open; }

const DETOUR_KINDS = new Set(['chest', 'guardedChest', 'altar', 'spring', 'crucible', 'tablet', 'resCrystal']);
const INTERACT_KINDS = new Set(['altar', 'crucible', 'core']);

/** Pick the current objective POI for competent bots (or null). */
function objective(bot: BotState, sim: SimApi): Poi | null {
  const p = sim.player, pois = bot.world.pois;
  if (bot.policy !== 'objective') return null;
  // an active seal channel wins over everything (generated worlds have chests within 25 m of seals: the old detour
  // rule walked the bot out of the ring ~1.5 s after the start)
  if (bot.sealActive) { for (const poi of pois) if (poi.id === bot.sealPoi) return poi; }
  if (p.level < KITE.objectiveLevel && sim.time < KITE.objectiveTime) return null;
  // detours: chests/altars/springs/crucible within 25 m (spring only when hurt)
  let best: Poi | null = null, bestD = KITE.detourRange;
  const views = sim.poiViews?.();
  for (let k = 0; k < pois.length; k++) {
    const poi = pois[k];
    if (!DETOUR_KINDS.has(poi.kind) || bot.poiDone.get(poi.id)) continue;
    if (poi.kind === 'crucible' && views && !views[k].usable) continue;   // empty crucibles are no longer consumed
    if (poi.kind === 'spring' && p.hp > p.maxHp * 0.7) continue;
    const d = Math.hypot(poi.x - p.x, poi.z - p.z);
    if (d < bestD) { bestD = d; best = poi; }
  }
  if (best) return best;
  if (sim.coreOpen || sim.sealsActivated >= sim.sealsRequired) {
    if (sim.bossActive || bot.bossStarted || sim.time < KITE.coreAt) return null;
    for (const poi of pois) if (poi.kind === 'core') return poi;
    return null;
  }
  if (sim.time < KITE.sealAt[Math.min(sim.sealsActivated, KITE.sealAt.length - 1)] && !bot.sealActive) return null;
  bestD = Infinity;
  for (const poi of pois) {
    if (poi.kind !== 'seal' || bot.poiDone.get(poi.id)) continue;
    const d = Math.hypot(poi.x - p.x, poi.z - p.z);
    if (d < bestD) { bestD = d; best = poi; }
  }
  return best;
}

const zeroInput = (): InputState => ({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false });

// ---- navigation: BFS distance field over walkable cells toward a target (cached per world + target cell) ------------
// Generated worlds are islands joined by bridges, so steering straight at an objective walks into the void edge.
const NAV = new WeakMap<WorldData, Map<number, Float32Array>>();
function navField(w: WorldData, tx: number, tz: number): Float32Array {
  const n = w.cells, half = (n * w.cell) / 2;
  const cx = Math.min(n - 1, Math.max(0, Math.floor((tx + half) / w.cell))), cz = Math.min(n - 1, Math.max(0, Math.floor((tz + half) / w.cell)));
  let m = NAV.get(w); if (!m) NAV.set(w, (m = new Map()));
  const key = cz * n + cx; let f = m.get(key); if (f) return f;
  f = new Float32Array(n * n).fill(Infinity);
  const q = new Int32Array(n * n); let qh = 0, qt = 0;
  for (let r = 0; r <= 4 && qt === 0; r++)                     // the target cell itself may be blocked (device collider)
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= n || z >= n) continue;
      const i = z * n + x; if (w.walk[i] !== Walk.Open || f[i] !== Infinity) continue;
      f[i] = Math.hypot(dx, dz); q[qt++] = i;
    }
  while (qh < qt) {
    const i = q[qh++], x = i % n, z = (i - x) / n, d = f[i] + 1;
    if (x > 0 && w.walk[i - 1] === Walk.Open && f[i - 1] === Infinity) { f[i - 1] = d; q[qt++] = i - 1; }
    if (x < n - 1 && w.walk[i + 1] === Walk.Open && f[i + 1] === Infinity) { f[i + 1] = d; q[qt++] = i + 1; }
    if (z > 0 && w.walk[i - n] === Walk.Open && f[i - n] === Infinity) { f[i - n] = d; q[qt++] = i - n; }
    if (z < n - 1 && w.walk[i + n] === Walk.Open && f[i + n] === Infinity) { f[i + n] = d; q[qt++] = i + n; }
  }
  m.set(key, f); return f;
}
/** Unit direction from (px,pz) along the walkable path to (tx,tz); falls back to the straight line. */
function navDir(w: WorldData, px: number, pz: number, tx: number, tz: number, out: { x: number; z: number }): void {
  const sdx = tx - px, sdz = tz - pz, sd = Math.hypot(sdx, sdz) + 1e-3;
  out.x = sdx / sd; out.z = sdz / sd;
  if (sd < 6) return;
  const f = navField(w, tx, tz), n = w.cells, half = (n * w.cell) / 2;
  const cx = Math.floor((px + half) / w.cell), cz = Math.floor((pz + half) / w.cell);
  let best = Infinity, bx = 0, bz = 0; const R = 3;
  for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= n || z >= n) continue;
    const v = f[z * n + x]; if (v < best) { best = v; bx = (x + 0.5) * w.cell - half; bz = (z + 0.5) * w.cell - half; }
  }
  if (best === Infinity) return;
  const dx = bx - px, dz = bz - pz, d = Math.hypot(dx, dz);
  if (d > 0.05) { out.x = dx / d; out.z = dz / d; }
}
const NAV_OUT = { x: 0, z: 0 };

// =================================================================================================================
// Casting (manual casting, 2026-12-11): every bot aims (targetX/Z) and holds slot bits.
//  * rapid (0-mana) slots: held whenever an enemy is within their range — aim at the nearest enemy (elites preferred
//    when they are within 1.5× the nearest distance);
//  * mana slots: pressed only when worth it — ≥ 3 enemies within the spell's area of the best point in range, or an
//    elite in range — and then the aim moves to that point for this step.
const CQ: number[] = [];
/** Last time the bot pressed each mana spell (round-robin). Reset when a new run starts (time goes backwards). */
const LAST_PRESS = new Map<string, number>();
let lastTime = -1;
/** Combat-v3 measurement (tools/sim/combatV3.ts): optional reaction-aware casting. `reacts(sim, view, enemy)` = the
 *  spell's hit would fire a reaction on that enemy now. When set, a mana spell is aimed at the cluster with the most
 *  reactable enemies, and among the ready spells the one that would react with the most enemies goes first (round-robin
 *  otherwise). null (default) = the casting above, unchanged. */
export const CAST_OPTS: { reacts: null | ((sim: SimApi, v: SpellSlotView, i: number) => boolean) } = { reacts: null };

export function botCast(sim: SimApi, out: InputState): void {
  const p = sim.player, e = sim.enemies, views = p.spells;
  if (sim.time < lastTime) LAST_PRESS.clear();
  lastTime = sim.time;
  // casting model v2: an auto slot is a held button. A channel left on auto would drain all mana, so the bot switches
  // such a slot off and channels it by hand when it owns other mana spells (it never swaps slots).
  for (let s = 0; s < views.length; s++) {
    const v = views[s];
    if (v.auto && v.input === 'channel' && views.some(o => o !== v && (o.input === 'tap' || o.input === 'sustained'))) sim.setAutoCast?.(s, false);
  }
  let best = -1, bd = Infinity;
  CQ.length = 0;
  for (let i = 0; i < e.count; i++) {
    if (e.state[i] === EnemyState.Dying || (e.ally && e.ally[i])) continue;
    const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z);
    if (d > 20) continue;
    CQ.push(i);
    const w = d / (e.elite[i] === 3 ? 4 : e.elite[i] ? 1.5 : 1);   // the boss is the focus when in range
    if (w < bd) { bd = w; best = i; }
  }
  out.cast = 0;
  if (best < 0) { out.targetX = p.x + p.aimX * 6; out.targetZ = p.z + p.aimZ * 6; return; }
  // fifth pass: range is measured to the target's body, not its centre (the boss is 2.8 m wide)
  const nd = Math.max(0, Math.hypot(e.x[best] - p.x, e.z[best] - p.z) - (e.radius ? e.radius[best] : 0));
  const bossFocus = e.elite[best] === 3;
  let ax = e.x[best], az = e.z[best];
  let mask = 0;
  const mana = p.mana ?? 0;
  // casting model v2: play each input model the way a person would (one shared aim point per step)
  const near = (r: number) => { let c = 0, el = false; for (const i of CQ) if (Math.hypot(e.x[i] - p.x, e.z[i] - p.z) <= r) { c++; if (e.elite[i]) el = true; } return c >= 3 || (el && c >= 1); };
  const maxMana = p.maxMana ?? 100;
  // mana spells (tap / sustained) take turns: among the ready ones whose target condition holds, the one pressed
  // longest ago goes next; if it is not affordable yet the bot saves up for it (no cheap spell jumps the queue)
  let pick = -1, pickT = Infinity, pickX = ax, pickZ = az, pickRx = 0, rapidMask = 0;
  // combat v3: rapid spells cost mana too — keep enough for the most expensive owned tap / sustained spell (≤ 40), so
  // the rapid spell only spends the surplus (a player who owns costly spells does the same; no reserve without them)
  let reserve = 0;
  for (const v of views) if (v.input === 'tap' || v.input === 'sustained') reserve = Math.max(reserve, Math.min(40, v.manaCost ?? 0));
  const reacts = CAST_OPTS.reacts;
  for (let s = 0; s < views.length; s++) {
    const v = views[s];
    const range = v.range ?? 12, cost = v.manaCost ?? 0;
    const input = v.input ?? (cost === 0 ? 'rapid' : 'tap');
    if (input === 'rapid') { if (nd <= range + 1) { if (cost > 0) rapidMask |= 1 << s; else mask |= 1 << s; } continue; }   // a free rapid is always held
    if (input === 'channel') {
      // hold while something is inside the line / field reach; start at ≥ 35 % mana and, when other spells need
      // mana too, let go below 15 % so they still get cast
      const shares = views.some(o => o !== v && (o.input === 'tap' || o.input === 'sustained'));
      const on = (v.active ?? 0) > 0;
      if (nd <= range + 1 && (on ? !shares || mana >= maxMana * 0.15 : mana >= Math.max(cost + 4, maxMana * 0.35))) mask |= 1 << s;
      continue;
    }
    if (v.cooldown > 0 || (v.active ?? 0) > 0) continue;
    let ok = false, tx = ax, tz = az;
    if (input === 'sustained' && v.aim === 'none') ok = near(Math.max(6, range + 4));   // blade storm / poison trail
    else {
      // best cluster point within range
      const r = Math.max(2.5, v.aoe || 0);
      let bc = 0, bx = 0, bz = 0, elite = false, brx = -1;
      for (const i of CQ) {
        const di = Math.hypot(e.x[i] - p.x, e.z[i] - p.z);
        if (di > range) continue;
        if (e.elite[i]) elite = true;
        let c = 0, rx = 0;
        for (const j of CQ) if (Math.hypot(e.x[j] - e.x[i], e.z[j] - e.z[i]) <= r) { c++; if (reacts && reacts(sim, v, j)) rx++; }
        if (reacts ? rx > brx || (rx === brx && c > bc) : c > bc) { bc = c; bx = e.x[i]; bz = e.z[i]; brx = rx; }
      }
      if (reacts && brx > 0) { ok = true; if (v.aim !== 'none') { tx = bx; tz = bz; } }
      ok = ok || (v.aim === 'none' ? bc >= 3 || elite : bc >= 3 || (elite && bc >= 1));
      if (reacts && brx > pickRx && ok) { pickRx = brx; pick = s; pickT = -Infinity; pickX = bx; pickZ = bz; continue; }
      if (v.aim !== 'none') { tx = bx; tz = bz; }
    }
    if (!ok) continue;
    const last = LAST_PRESS.get(v.id) ?? -1;
    if (pickRx === 0 && last < pickT) { pickT = last; pick = s; pickX = tx; pickZ = tz; }
  }
  if (pick >= 0 && mana >= (views[pick].manaCost ?? 0)) {
    mask |= 1 << pick; ax = pickX; az = pickZ;
    LAST_PRESS.set(views[pick].id, sim.time);
    if (mana >= (views[pick].manaCost ?? 0) + reserve) mask |= rapidMask;   // surplus: the rapid spell fires too
  } else if (pick < 0 && mana >= reserve) mask |= rapidMask;                 // nothing to cast: spend the surplus
  // fifth pass: against the boss the held rapid spell is the steady damage — a player does not stop firing it to save up
  // for a tap; it only keeps half the reserve so the taps still come round
  else if (pick >= 0 && bossFocus && mana >= reserve * 0.5) mask |= rapidMask;
  // (otherwise a picked but unaffordable mana spell: save up — the rapid spell waits)
  out.cast = mask; out.targetX = ax; out.targetZ = az;
}

export function botInput(bot: BotState, sim: SimApi, out: InputState = zeroInput()): InputState {
  out.moveX = 0; out.moveZ = 0; out.dash = false; out.ultimate = false; out.interact = false;
  botCast(sim, out);
  if (bot.policy === 'idle') return out;
  const p = sim.player, w = bot.world;
  const px = p.x, pz = p.z;
  let vx = 0, vz = 0, closest = Infinity;

  // --- enemy repulsion (1/d²)
  const e = sim.enemies, r2max = KITE.enemyRange * KITE.enemyRange;
  for (let i = 0; i < e.count; i++) {
    if (e.state[i] === EnemyState.Dying) continue;
    if (e.ally && e.ally[i]) continue;
    const dx = px - e.x[i], dz = pz - e.z[i], d2 = dx * dx + dz * dz;
    if (d2 > r2max) continue;
    const d = Math.sqrt(d2) + 1e-3, edge = Math.max(0.3, d - e.radius[i]);
    const wgt = (e.elite[i] >= 2 ? 3 : e.elite[i] === 1 ? 1.6 : 1) / (edge * edge);
    vx += (dx / d) * wgt; vz += (dz / d) * wgt;
    if (edge < closest) closest = edge;
  }
  // --- hostile fx (telegraphs, bolts, zones) — the seal field itself is "hostile"-coloured but harmless
  for (const f of sim.fx) {
    if (!f.hostile || f.kind === 'sealField' || f.kind === 'coreGate') continue;
    // lines/beams/cones: distance to the segment (x,z) → (x,z) + (dx,dz)·length; circles/rings: to the centre
    let qx = f.x, qz = f.z;
    if (f.length > 0 && f.kind !== 'telegraphRing' && f.kind !== 'ringShock') {
      const t = Math.max(0, Math.min(f.length, (px - f.x) * f.dx + (pz - f.z) * f.dz));
      qx = f.x + f.dx * t; qz = f.z + f.dz * t;
    }
    let dx = px - qx, dz = pz - qz, d = Math.hypot(dx, dz) + 1e-3;
    const ring = f.kind === 'telegraphRing' || f.kind === 'ringShock';
    let edge: number;
    if (ring) {
      // band at radius R (ringShock grows toward `length`): move away from the band, inward if already inside
      const R = f.kind === 'ringShock' ? Math.max(f.radius, f.length) : f.radius;
      const band = (f.data[0] || 1.5) / 2;
      const off = d - R;
      if (Math.abs(off) > band + KITE.hostilePad) continue;
      edge = Math.max(0.3, Math.abs(off) - band);
      if (off < 0) { dx = -dx; dz = -dz; }
    } else {
      if (d < 0.05) { dx = -f.dz; dz = f.dx; d = 1; }   // exactly on the line: step sideways
      if (d > f.radius + KITE.hostilePad) continue;
      edge = Math.max(0.3, d - f.radius);
    }
    const wgt = Math.min(6, KITE.hostileWeight / (edge * edge));
    vx += (dx / d) * wgt; vz += (dz / d) * wgt;
    if (edge < closest) closest = edge;
  }
  // normalise the threat vector so attractions can compete
  let tl = Math.hypot(vx, vz);
  const threat = tl;
  if (tl > 1) { vx /= tl; vz /= tl; tl = 1; }

  // --- objective pacing: competent bots keep out of seal rings / the core until they decide to take them
  if (bot.policy === 'objective') {
    const obj0 = objective(bot, sim);
    for (const poi of w.pois) {
      if (obj0 && obj0.id === poi.id) continue;
      const avoidR = poi.kind === 'seal' && !bot.poiDone.get(poi.id) ? 11 : poi.kind === 'core' && !bot.bossStarted ? 6.5 : 0;
      if (avoidR === 0) continue;
      const dx = px - poi.x, dz = pz - poi.z, d = Math.hypot(dx, dz) + 1e-3;
      if (d < avoidR) { const k = 3 * (avoidR - d) / avoidR + 0.5; vx += (dx / d) * k; vz += (dz / d) * k; }
    }
  }

  // --- gems
  const pk = sim.pickups;
  let gx = 0, gz = 0, gd = Infinity;
  for (let i = 0; i < pk.count; i++) {
    const dx = pk.x[i] - px, dz = pk.z[i] - pz, d = Math.hypot(dx, dz);
    if (d < gd && d < KITE.gemRange) { gd = d; gx = dx; gz = dz; }
  }
  if (gd < Infinity && gd > 0.01) { vx += (gx / gd) * KITE.gemWeight; vz += (gz / gd) * KITE.gemWeight; }

  // --- objective or orbit anchor
  const obj = objective(bot, sim);
  if (obj) {
    const d = Math.hypot(obj.x - px, obj.z - pz) + 1e-3;
    navDir(w, px, pz, obj.x, obj.z, NAV_OUT);                   // follow the walkable path (bridges), not the straight line
    const ux = NAV_OUT.x, uz = NAV_OUT.z;
    if (obj.kind === 'seal') {
      // stay inside the ring: weak pull near the centre, strong pull near the edge
      const k = !bot.sealActive ? 1.5 : d < KITE.sealKeep * 0.5 ? 0.1 : d < KITE.sealKeep ? 0.5 : 2.5;
      vx += ux * k; vz += uz * k;
      if (d < 3.5 && !bot.sealActive) out.interact = true;   // start the channel at the device (decision)
    } else {
      const k = threat > 2 ? 0.6 : 1.2;
      vx += ux * k; vz += uz * k;
      if (d < (obj.kind === 'core' ? 9.5 : obj.kind === 'crucible' ? 6.5 : KITE.interactRange) && INTERACT_KINDS.has(obj.kind) && sim.time - bot.lastInteract > 0.5) { out.interact = true; bot.lastInteract = sim.time; }
    }
  } else {
    bot.anchorA += KITE.orbitSpeed * (1 / 60);
    // during the Calamity: circle the boss at spell range instead of the island centre
    let ocx = bot.cx, ocz = bot.cz, orad = KITE.orbitRadius, boss = false;
    if (sim.bossActive) {
      for (let i = 0; i < e.count; i++) if (e.elite[i] === 3 && e.state[i] !== EnemyState.Dying) { ocx = e.x[i]; ocz = e.z[i]; orad = 11; boss = true; break; }
    }
    const ax = ocx + Math.sin(bot.anchorA) * orad, az = ocz + Math.cos(bot.anchorA) * orad;
    const dx = ax - px, dz = az - pz, d = Math.hypot(dx, dz) + 1e-3;
    // fifth pass: in the boss fight a player stays in spell range of the boss (the weak orbit pull let the adds push the
    // bot 20–45 m away, out of range of most spells); the pull grows past 14 m from the boss
    const bd = boss ? Math.hypot(ocx - px, ocz - pz) : 0;
    const k = boss ? KITE.anchorWeight * Math.min(1, d / 8) + (bd > 14 ? Math.min(1.5, (bd - 14) * 0.25) : 0)
      : KITE.anchorWeight * Math.min(1, d / 8);
    vx += (dx / d) * k; vz += (dz / d) * k;
  }

  // --- stuck detection → temporary perpendicular detour
  const moved = Math.hypot(px - bot.lastX, pz - bot.lastZ);
  bot.lastX = px; bot.lastZ = pz;
  const want = Math.hypot(vx, vz);
  if (want > 0.3 && moved < 0.02) bot.stuckT += 1 / 60; else bot.stuckT = Math.max(0, bot.stuckT - 1 / 30);
  if (bot.stuckT > 1) { bot.stuckT = 0; bot.detourT = 1; bot.detourSign = bot.rng.next() < 0.5 ? -1 : 1; }
  if (bot.detourT > 0) {
    bot.detourT -= 1 / 60;
    const nx = -vz * bot.detourSign, nz = vx * bot.detourSign;
    vx = vx * 0.3 + nx; vz = vz * 0.3 + nz;
  }

  let l = Math.hypot(vx, vz);
  if (l < 1e-4) return out;
  vx /= l; vz /= l;
  // --- look-ahead direction sampler: 16 candidates scored by preference minus danger along a short path
  //     (enemy proximity at 1.2/2.5/4 m ahead + hostile fx footprints); unwalkable candidates are rejected.
  let bestS = -Infinity, bx = 0, bz = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, sx = Math.sin(a), sz = Math.cos(a);
    if (!walkable(w, px + sx * KITE.probe, pz + sz * KITE.probe) || !walkable(w, px + sx, pz + sz)) continue;
    let danger = 0;
    for (let si = 0; si < 3; si++) {
      const dist = si === 0 ? 1.2 : si === 1 ? 2.5 : 4;
      const qx = px + sx * dist, qz = pz + sz * dist;
      for (let i = 0; i < e.count; i++) {
        if (e.state[i] === EnemyState.Dying || (e.ally && e.ally[i])) continue;
        const ex = e.x[i] - qx, ez = e.z[i] - qz;
        if (ex > 6 || ex < -6 || ez > 6 || ez < -6) continue;
        const edge = Math.max(0.35, Math.hypot(ex, ez) - e.radius[i] - 0.4);
        danger += (e.elite[i] >= 2 ? 2 : 1) / (edge * edge);
      }
      for (const f of sim.fx) {
        if (!f.hostile || f.kind === 'sealField' || f.kind === 'coreGate') continue;
        let fx = f.x, fz = f.z;
        if (f.length > 0 && f.kind !== 'telegraphRing' && f.kind !== 'ringShock') {
          const t = Math.max(0, Math.min(f.length, (qx - f.x) * f.dx + (qz - f.z) * f.dz)); fx = f.x + f.dx * t; fz = f.z + f.dz * t;
        }
        const d = Math.hypot(qx - fx, qz - fz);
        if (f.kind === 'telegraphRing' || f.kind === 'ringShock') {
          const R = f.kind === 'ringShock' ? Math.max(f.radius, f.length) : f.radius;
          if (Math.abs(d - R) < (f.data[0] || 1.5) / 2 + 0.8) danger += 6;
        } else if (d < f.radius + 0.8) danger += 6;
      }
    }
    const sc = 2.2 * (sx * vx + sz * vz) - danger;
    if (sc > bestS) { bestS = sc; bx = sx; bz = sz; }
  }
  if (bestS > -Infinity) { vx = bx; vz = bz; }
  else {   // boxed in: head to the island centre
    const dx = bot.cx - px, dz = bot.cz - pz; l = Math.hypot(dx, dz) + 1e-3; vx = dx / l; vz = dz / l;
  }
  // --- honest dodge: step / dash out of hostile telegraphs that will hit us (only the visible FxEntity list)
  if (dodge(sim, w, px, pz, DODGE)) {
    // urgent (needs a dash): take the escape line; otherwise blend it with the enemy-aware choice
    if (DODGE.dash) { vx = DODGE.x; vz = DODGE.z; }
    else { const bx2 = vx * 0.35 + DODGE.x, bz2 = vz * 0.35 + DODGE.z, bl = Math.hypot(bx2, bz2) || 1; vx = bx2 / bl; vz = bz2 / bl; }
    if (DODGE.dash && p.dashCooldown <= 0 && walkable(w, px + vx * 3.5, pz + vz * 3.5)) out.dash = true;
  }
  out.moveX = vx; out.moveZ = vz;
  // dash when something is about to touch us (only along a walkable direction: 7 m)
  if (!out.dash && !ringLive(sim) && closest < KITE.dashRange && p.dashCooldown <= 0 && walkable(w, px + vx * 7, pz + vz * 7) && walkable(w, px + vx * 3.5, pz + vz * 3.5)) out.dash = true;
  return out;
}

// =================================================================================================================
// Dodge (2026-12-11): reads only what a player sees — hostile telegraph shapes (circle / line / cone, plus the
// expanding ringShock band) and their remaining wind-up (life − age − strike flash). Escape = shortest way out of each
// shape we stand in (or will stand in within the margin), weighted by urgency; dash when walking out cannot make it.
const DODGE = { x: 0, z: 0, dash: false };
/** 0 = (px,pz) is inside a ring gap; else ±1 = the angular direction toward the nearest gap centre. */
function gapDir(f: { x: number; z: number; data: Float32Array }, px: number, pz: number): number {
  const n = f.data[2] | 0;
  if (n <= 0) return 1;
  const a = Math.atan2(px - f.x, pz - f.z), half = f.data[1];
  let best = Infinity, sign = 1;
  for (let k = 0; k < n; k++) {
    let da = f.data[3 + k] - a; da = Math.atan2(Math.sin(da), Math.cos(da));
    if (Math.abs(da) <= half * 0.8) return 0;
    if (Math.abs(da) < best) { best = Math.abs(da); sign = da > 0 ? 1 : -1; }
  }
  return sign;
}
const DODGE_MARGIN = 0.6, STRIKE_FLASH = 0.12, PRAD = 0.4;
function ringLive(sim: SimApi): boolean { for (const f of sim.fx) if (f.hostile && (f.kind === 'telegraphRing' || f.kind === 'ringShock' || f.kind === 'sweepBeam' || (f.kind === 'telegraphCone' && f.length > 15))) return true; return false; }
function dodge(sim: SimApi, w: WorldData, px: number, pz: number, out: { x: number; z: number; dash: boolean }): boolean {
  let ex = 0, ez = 0, any = false, dash = false;
  const speed = 6;                                              // ≈ base run speed
  for (const f of sim.fx) {
    if (!f.hostile) continue;
    let need = 0, dx = 0, dz = 0, left = 0;
    if (f.kind === 'sweepBeam') {
      // rotating beam from data[0] (start angle) to data[1] (end angle) over its life: when it is about to pass over
      // us, dash THROUGH it toward the side it came from (i-frames); else keep normal movement
      const d = Math.hypot(px - f.x, pz - f.z);
      if (d > f.length + 1) continue;
      const cur = Math.atan2(f.dx, f.dz), end = f.data[1], dir = Math.sign(Math.atan2(Math.sin(end - cur), Math.cos(end - cur))) || 1;
      const ap = Math.atan2(px - f.x, pz - f.z);
      const ahead = Math.atan2(Math.sin(ap - cur), Math.cos(ap - cur)) * dir;          // > 0: the beam has yet to reach us
      const span = Math.abs(Math.atan2(Math.sin(f.data[1] - f.data[0]), Math.cos(f.data[1] - f.data[0])));
      const omega = span / Math.max(0.1, f.life);
      const lat = d * Math.sin(Math.max(0, ahead)) - f.radius - PRAD;               // metres until the beam edge
      if (ahead < 0 || lat / Math.max(0.1, omega * d) > 0.16) continue;
      const tx = Math.cos(ap) * -dir, tz = -Math.sin(ap) * -dir;                      // tangential, against the sweep
      any = true; dash = true; ex += tx * 6; ez += tz * 6;
      continue;
    }
    if (f.kind === 'telegraphCone' && f.length > 15) continue;                       // boss sweep: handled on the beam
    if (f.kind === 'telegraphRing' || f.kind === 'ringShock') {
      // expanding band with visible gaps (data[1] = gap half-angle, data[2] = count, data[3..] = gap centres).
      // Inside a gap: stay. Else slide toward the nearest gap; when the band is about to reach us, dash through it.
      const d = Math.hypot(px - f.x, pz - f.z);
      const R = f.kind === 'ringShock' ? f.radius : 0, maxR = f.kind === 'ringShock' ? f.length : f.radius;
      if (d > maxR + 1 || (f.kind === 'ringShock' && d < R - 1)) continue;   // outside its reach / already passed
      const g = gapDir(f, px, pz);
      if (g === 0) continue;                                                // standing in a gap
      const a = Math.atan2(px - f.x, pz - f.z), tx = Math.cos(a) * g, tz = -Math.sin(a) * g;   // tangential
      any = true; ex += tx * 2; ez += tz * 2;
      if (f.kind === 'ringShock') {
        const v = f.length / Math.max(0.1, f.life), band = (f.data[0] || 1.5) / 2;
        if ((d - R - band - PRAD) / v < 0.14) { dash = true; const l = d + 1e-3; ex += (f.x - px) / l * 6; ez += (f.z - pz) / l * 6; }
      }
      continue;
    }
    if (f.phase !== 0 || !(f.kind === 'telegraphCircle' || f.kind === 'telegraphLine' || f.kind === 'telegraphCone' || f.kind === 'volatileBlast')) continue;
    left = f.life - f.age - STRIKE_FLASH;
    if (left < -0.02) continue;
    const ox = px - f.x, oz = pz - f.z;
    if (f.kind === 'telegraphLine') {
      const t = Math.max(0, Math.min(f.length, ox * f.dx + oz * f.dz));
      const qx = px - (f.x + f.dx * t), qz = pz - (f.z + f.dz * t), d = Math.hypot(qx, qz);
      need = f.radius + PRAD + DODGE_MARGIN - d;
      if (need <= 0) continue;
      if (d > 1e-3) { dx = qx / d; dz = qz / d; } else { dx = -f.dz; dz = f.dx; }
    } else if (f.kind === 'telegraphCone') {
      const d = Math.hypot(ox, oz);
      if (d > f.length + PRAD + DODGE_MARGIN) continue;
      const half = f.data[0] || 0.5;
      const ang = Math.atan2(ox, oz) - Math.atan2(f.dx, f.dz);
      const a = Math.atan2(Math.sin(ang), Math.cos(ang));
      const side = Math.abs(a) - half;                                     // > 0: outside the arc
      const lateral = side >= 0 ? d * Math.sin(Math.min(side, Math.PI / 2)) : -d * Math.sin(Math.min(-side, Math.PI / 2));
      need = PRAD + DODGE_MARGIN - lateral;
      if (need <= 0) continue;
      const out1 = f.length + PRAD + DODGE_MARGIN - d;                       // walking out of its reach instead
      if (out1 < need) { need = out1; const l = d + 1e-3; dx = ox / l; dz = oz / l; }
      else {                                                                  // sideways: the offset's part ⟂ the axis
        const al = ox * f.dx + oz * f.dz; let qx = ox - f.dx * al, qz = oz - f.dz * al; const ql = Math.hypot(qx, qz);
        if (ql > 1e-3) { qx /= ql; qz /= ql; } else { qx = f.dz; qz = -f.dx; }
        dx = qx; dz = qz;
      }
    } else {
      const d = Math.hypot(ox, oz);
      need = f.radius + PRAD + DODGE_MARGIN - d;
      if (need <= 0) continue;
      if (d > 1e-3) { dx = ox / d; dz = oz / d; } else { dx = 1; dz = 0; }
    }
    any = true;
    const urg = 1 / Math.max(0.1, left);
    ex += dx * urg; ez += dz * urg;
    if (need / speed > left - 0.05) dash = true;
  }
  if (!any) return false;
  let l = Math.hypot(ex, ez);
  if (l < 1e-4) { ex = 1; ez = 0; l = 1; }
  ex /= l; ez /= l;
  // keep to walkable ground: try the escape direction, then rotated ±45°, ±90°
  const rots = [0, 0.785, -0.785, 1.571, -1.571];
  for (const r of rots) {
    const c = Math.cos(r), s = Math.sin(r), x = ex * c + ez * s, z = -ex * s + ez * c;
    if (walkable(w, px + x * 1.5, pz + z * 1.5) && walkable(w, px + x * 0.6, pz + z * 0.6)) { out.x = x; out.z = z; out.dash = dash; return true; }
  }
  return false;
}

// =================================================================================================================
// Cards
export interface CardBot { policy: CardPolicy; rng: Rng; evolveDodged: { rerolls: number; skips: number }; }
export function createCardBot(policy: CardPolicy, seed: string): CardBot { return { policy, rng: new Rng(`${seed}/cards`), evolveDodged: { rerolls: 0, skips: 0 } }; }

const PREF: Partial<Record<CardPolicy, ElementId[]>> = {
  'fire-first': ['fire', 'wind', 'earth'],
  'lightning-chain': ['lightning', 'water', 'gravity'],
  'ice-control': ['ice', 'water', 'gravity'],
};
const GOOD_PASSIVES: Record<string, number> = {
  amplifier: 3, arcaneHaste: 3, multicast: 2.6, expansion: 2.2, persistence: 1.6, deadeye: 1.8, vitality: 2,
  ward: 1.8, swiftstep: 1.5, lodestone: 1.2, resonantChain: 1.4, reactionCatalyst: 1.4,
};
const POLICY_PASSIVES: Partial<Record<CardPolicy, Record<string, number>>> = {
  'lightning-chain': { resonantChain: 3 },
  'ice-control': { persistence: 2.6, expansion: 2.6 },
  'fire-first': { amplifier: 3.5, reactionCatalyst: 2 },
};

/** M4: the owned base spell that `id` (an owned base spell) could fuse with — un-evolved, a registered recipe, and far
 *  enough along (≥ FUSE_PLAN.partnerFrom) that waiting for its Lv5 is a plan. null = no plan. */
export const FUSE_PLAN = { partnerFrom: 1, until: 14 * 60 };
export function fusePartner(sim: SimApi, id: string): { id: string; level: number } | null {
  const me = sim.player.spells.find(v => v.id === id);
  if (!me || me.tier !== 0) return null;
  let best: { id: string; level: number } | null = null;
  for (const v of sim.player.spells) {
    if (v.id === id || v.tier !== 0 || v.elements[0] === me.elements[0]) continue;
    const r = FUSIONS[pairKey(me.elements[0], v.elements[0])];
    if (!r || !Object.hasOwn(SPELLS, r.result) || sim.player.spells.some(o => o.id === r.result)) continue;
    if (v.level >= FUSE_PLAN.partnerFrom && (!best || v.level > best.level)) best = { id: v.id, level: v.level };
  }
  return best;
}

/** M4: spend a Catalyst only when the crucible would hold something the policy wants now: a fusion of two mastered base
 *  spells, or an evolution of a mastered spell with no fusion plan (otherwise the crucible would force the held evolution). */
export function wantsCatalyst(cb: CardBot, sim: SimApi): boolean {
  const m = sim.player.spells.filter(v => v.mastered && v.tier === 0);
  if (m.length === 0) return false;
  if (cb.policy === 'no-evolve') {        // M5: catalysts only for a fusion
    for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) if (recipeOf(m[i].elements[0], m[j].elements[0])) return true;
    return false;
  }
  if (cb.policy === 'evolve-greedy' || sim.time >= FUSE_PLAN.until) return true;
  for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
    if (m[i].elements[0] !== m[j].elements[0] && FUSIONS[pairKey(m[i].elements[0], m[j].elements[0])]) return true;
  }
  return m.some(v => !fusePartner(sim, v.id));
}

/** A registered fusion result for two base elements (null: no recipe or not implemented). */
function recipeOf(a: ElementId, b: ElementId): string | null {
  if (a === b) return null;
  const r = FUSIONS[pairKey(a, b)];
  return r && Object.hasOwn(SPELLS, r.result) ? r.result : null;
}

/** M5 `no-evolve`: level bonus for an owned base spell that is one half of a registered recipe with another owned,
 *  un-evolved base spell — larger for the parent that lags behind its partner, so the pair reaches Lv5 together. */
function pairLevelBonus(sim: SimApi, id: string): number {
  const me = sim.player.spells.find(v => v.id === id);
  if (!me || me.tier !== 0) return 0;
  let best = 0;
  for (const v of sim.player.spells) {
    if (v.id === id || v.tier !== 0) continue;
    const res = recipeOf(me.elements[0], v.elements[0]);
    if (!res || sim.player.spells.some(o => o.id === res)) continue;
    best = Math.max(best, 14 + Math.max(0, v.level - me.level) * 3);
  }
  return best;
}

function completesRecipe(sim: SimApi, c: OfferCard): boolean {
  const el = c.elements[0];
  if (!el || SPELLS[c.id]?.tier !== 0) return false;
  return sim.player.spells.some(v => {
    if (v.tier !== 0 || v.elements[0] === el) return false;
    const r = FUSIONS[pairKey(el, v.elements[0])];
    return !!r && Object.hasOwn(SPELLS, r.result) && !sim.player.spells.some(o => o.id === r.result);
  });
}

export function scoreCard(cb: CardBot, sim: SimApi, c: OfferCard): number {
  const pol = cb.policy, p = sim.player;
  const pref = PREF[pol];
  const prefHit = pref ? c.elements.reduce((s, el) => s + (pref.indexOf(el) === 0 ? 3 : pref.includes(el) ? 1.5 : 0), 0) : 0;
  let s = 0;
  if (pol === 'no-evolve') return scoreNoEvolve(sim, c, s);
  switch (c.kind) {
    case 'legendary': s = 100; break;
    // M4: a fuse card frees a slot and gives a tier-3 spell — worth more than an evolution unless the bot is evolve-greedy
    case 'fuse': s = pol === 'fusion-greedy' ? 97 : pol === 'evolve-greedy' ? 70 : 92; break;
    case 'evolve': {
      s = pol === 'evolve-greedy' ? 95 : pol === 'fusion-greedy' ? 70 : 88;
      // M4: hold the evolution while this spell has a fusion partner on the way (≥ Lv3, before the late game): evolving
      // would close the fusion branch for good (evolved spells cannot fuse). The evolve card keeps coming back.
      if (pol !== 'evolve-greedy' && c.consumes?.[0] && sim.time < FUSE_PLAN.until && fusePartner(sim, c.consumes[0])) s = 20;
      break;
    }
    case 'spellLevel': {
      s = 40 + c.toLevel * 2 + (c.lines.includes('card.mastery') ? 8 : 0);
      // M4: levelling the partner of a mastered spell that waits to fuse
      if (pol !== 'evolve-greedy' && sim.player.spells.some(v => v.mastered && v.tier === 0 && fusePartner(sim, v.id)?.id === c.id)) s += 12;
      break;
    }
    // M2 altar replace: worth it only when the replaced spell was weak (the new one starts at half its level)
    case 'replaceSpell': s = 22 + c.toLevel * 3 + (pref && c.consumes?.[0] && !pref.includes(p.spells.find(v => v.id === c.consumes![0])?.elements[0] ?? 'fire') ? 8 : 0); break;
    case 'newSpell': {
      const owned = p.spells.length;
      s = owned < 3 ? 46 : owned < 5 ? 43 : 0;
      if (pol === 'fusion-greedy' && c.synergy?.partners?.length) s += 10;
      // M4: a new base spell that completes an authored fusion recipe with an owned, un-evolved base spell
      else if (pol !== 'evolve-greedy' && completesRecipe(sim, c)) s += 6;
      break;
    }
    case 'passiveLevel': s = 24 + (GOOD_PASSIVES[c.id] ?? 1) * 3 + (POLICY_PASSIVES[pol]?.[c.id] ?? 0) * 3; break;
    case 'newPassive': s = 18 + (GOOD_PASSIVES[c.id] ?? 1) * 3 + (POLICY_PASSIVES[pol]?.[c.id] ?? 0) * 3; break;
    case 'relic': s = 35 + c.rarity * 8; break;
    case 'special': s = c.id === 'heal' ? (p.hp < p.maxHp * 0.5 ? 60 : 10) : c.id === 'catalyst' ? 30 : 12; break;
  }
  if (c.kind === 'newSpell' || c.kind === 'spellLevel' || c.kind === 'replaceSpell') s += prefHit * 6;
  if (c.synergy?.favoured?.length) s += 2;
  if (c.synergy?.unfavoured?.length) s -= 2;
  return s;
}

/** M5 `no-evolve` (fusion test bot): never evolves (resolveOffer filters evolve cards), fuse cards first, recipe parents
 *  levelled in pairs, new spells that complete a registered recipe preferred; passives / relics as `balanced`. */
function scoreNoEvolve(sim: SimApi, c: OfferCard, s: number): number {
  const p = sim.player;
  switch (c.kind) {
    case 'legendary': return 99;
    case 'fuse': return 100;
    case 'evolve': return -Infinity;
    case 'spellLevel': return 40 + c.toLevel * 2 + pairLevelBonus(sim, c.id);
    case 'replaceSpell': return 22 + c.toLevel * 3;
    case 'newSpell': {
      const owned = p.spells.length;
      s = owned < 3 ? 46 : owned < 5 ? 43 : 0;
      return s + (completesRecipe(sim, c) ? 14 : 0);
    }
    case 'passiveLevel': return 24 + (GOOD_PASSIVES[c.id] ?? 1) * 3;
    case 'newPassive': return 18 + (GOOD_PASSIVES[c.id] ?? 1) * 3;
    case 'relic': return 35 + c.rarity * 8;
    case 'special': return c.id === 'heal' ? (p.hp < p.maxHp * 0.5 ? 60 : 10) : c.id === 'catalyst' ? 30 : 12;
  }
  return s;
}

export const REROLL_THRESHOLD = 25;

/** Resolve the pending offer with the policy. `movement === 'idle'` bots pick the first card (no thinking). */
export function resolveOffer(cb: CardBot, sim: SimApi, idle: boolean): void {
  const offer: Offer | null = sim.pendingOffer;
  if (!offer) return;
  if (offer.cards.length === 0) { if (offer.canSkip) sim.skipOffer(); return; }
  if (idle) { sim.chooseOffer(offer.cards[0].key); return; }
  if (cb.policy === 'random') { sim.chooseOffer(offer.cards[Math.floor(cb.rng.next() * offer.cards.length)].key); return; }
  for (let attempt = 0; attempt < 3; attempt++) {
    const cur = sim.pendingOffer;
    if (!cur) return;
    // M5 no-evolve: an offer with nothing but evolve cards is rerolled (while rerolls last), else skipped (all offers can
    // be skipped — offers.ts canSkip: true — so the offer rules never force an evolution).
    if (cb.policy === 'no-evolve' && cur.cards.every(c => c.kind === 'evolve')) {
      if (cur.canReroll && sim.player.rerolls > 0) { const before = sim.player.rerolls; sim.rerollOffer(); if (sim.player.rerolls < before) { cb.evolveDodged.rerolls++; continue; } }
      cb.evolveDodged.skips++;
      if (cur.canSkip) sim.skipOffer();
      return;
    }
    let best = cur.cards[0], bestS = -Infinity;
    for (const c of cur.cards) { const s = scoreCard(cb, sim, c); if (s > bestS) { bestS = s; best = c; } }
    if (bestS < REROLL_THRESHOLD && cur.canReroll && sim.player.rerolls > 0 && attempt < 2) {
      const before = sim.player.rerolls; sim.rerollOffer();
      if (sim.player.rerolls < before) continue;
    }
    sim.chooseOffer(best.key);
    if (sim.pendingOffer === cur) { if (cur.canSkip) sim.skipOffer(); }   // failed application: skip
    return;
  }
}

// plagueFlood 역병의 홍수 (Water 40 / Poison 60, SPELL_DATABASE §3.1 #4) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index): one press places a Source at the cursor (nudged to the lowest ground within 3 m);
// the flood spreads and lives for `life` s (anchor 'plagueFlood'; cooldown after it drains). Mana MID: a long area
// denial with no burst, neither parent is rapid, and it should be cast every flood rather than saved.
// ALL NUMBERS ARE PLACEHOLDERS.
// Every 0.3 s the Source adds one FLOOD CELL (r`cellR`) next to (2.5–3.5 m from) an existing cell, choosing among 4
// candidates by (−height × 2 + enemies within 3 m); up to `cells` cells (+1 per absorbed puddle, max +4), all ending with
// the Source. Every 0.5 s each enemy wading in the union (ground only) takes dmg + Wet + 1 Poison (cap `stackCap`) and
// −30 % speed; every step it drifts with the CURRENT (`drift` m/s, downhill, or with the wind in a gale, else outward).
// Each cell is a `puddle` world object (wet + toxic): lightning electrifies it, fire steams it, ice freezes it.
// F1: 12 cells, 7 s. F2: 16 cells; an enemy dying in the flood adds `deathStacks` Poison to all within 3 m.
// F3: at `riseAt` s the flood RISES (cells +1 m) and everything inside takes 2 × its Poison stacks (not consumed).
// fx 'plagueFlood' (Source, anchor): x,z, radius = cell r; data[0] = cells, data[1] = 1 after the rise; dx,dz = current.
// fx 'floodCell' [G]: x,z, radius (grows +1 m on the rise), life = the Source's; data[0] = spawn order. Burst 'floodRise'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, registerDeathWatch, statusColumns, STATUS_OVR } from '../../statuses';
import { queryCircle } from '../../spatial';
import { addDynamicEnv, windDrift, worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx, gy } from '../common';

const ID = 'plagueFlood';
const GROW_EVERY = 0.3;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QF = new Int32Array(2048);
const QC = new Int32Array(512);
const SEEN = new Set<number>();

export const plagueFlood: SpellBehaviour = {
  kind: ID,
  cast(ctx, slot, p, t) {
    // nudge to the lowest walkable ground within 3 m
    let bx = t.x, bz = t.z, bh = gy(ctx, t.x, t.z);
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, x = t.x + Math.sin(a) * 3, z = t.z + Math.cos(a) * 3;
      if (walkAt(ctx.world, x, z) !== Walk.Open) continue;
      const h = gy(ctx, x, z);
      if (h < bh - 0.05) { bh = h; bx = x; bz = z; }
    }
    const life = (p.life ?? 7) * CAST.dur * (ctx.env?.weather === 'heatWave' ? 0.7 : ctx.env?.weather === 'rain' ? 1 + 2 / (p.life ?? 7) : 1);
    const src = spawnSpellFx(ctx, slot, { kind: 'plagueFlood', x: bx, y: 0, z: bz, radius: (p.cellR ?? 2.5) * CAST.area, life, dmg: p.dmg, phase: 1 });
    if (!src) return;
    src.n[0] = 0; src.n[1] = (p.cells ?? 12) + (ctx.env?.weather === 'rain' ? 4 : 0); src.tickT = 0.5;
    cell(ctx, src, bx, bz);
  },
};

function cells(ctx: SimCtx, src: FxRt): FxRt[] {
  const out: FxRt[] = [];
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.kind === 'floodCell' && o.targetId === src.id) out.push(o); }
  return out;
}

function cell(ctx: SimCtx, src: FxRt, x: number, z: number): void {
  const c = spawnChildFx(ctx, src, { kind: 'floodCell', x, y: 0.03, z, radius: src.radius, life: Math.max(0.1, src.life - src.age), dmg: 0, phase: 1 });
  if (!c) return;
  c.targetId = src.id; c.data[0] = src.data[0];
  src.data[0]++;
  // each cell is a wet + toxic puddle world object (lightning / fire / ice act on it)
  addDynamicEnv(ctx, 'puddle', x, z, c.radius, c.life, c);
  worldReaction(ctx, x, z, c.radius, 'poison', src.depth);
  // natural puddles under the new cell are absorbed: +1 cell each (max +4)
  for (const o of ctx.env.objs) {
    if (!o.alive || o.kind !== 'puddle' || o.dynamic || src.n[2] >= 4) continue;
    if (Math.hypot(o.x - x, o.z - z) <= c.radius + o.r && o.consumed <= 0) { o.consumed = c.life; src.n[1]++; src.n[2]++; }
  }
}

function grow(ctx: SimCtx, src: FxRt): void {
  const list = cells(ctx, src);
  if (list.length === 0) return;
  const rng = ctx.rng.combat;
  let bx = 0, bz = 0, best = -Infinity;
  for (let c = 0; c < 4; c++) {
    const base = list[rng.int(0, list.length - 1)];
    const a = rng.next() * Math.PI * 2, d = 2.5 + rng.next();
    const x = base.x + Math.sin(a) * d, z = base.z + Math.cos(a) * d;
    if (walkAt(ctx.world, x, z) !== Walk.Open) continue;
    let overlap = false;
    for (const o of list) if (Math.hypot(o.x - x, o.z - z) < 1.6) { overlap = true; break; }
    if (overlap) continue;
    const score = -gy(ctx, x, z) * 2 + queryCircle(ctx, x, z, 3, QC);
    if (score > best) { best = score; bx = x; bz = z; }
  }
  if (best > -Infinity) cell(ctx, src, bx, bz);
}

/** Current direction at (x,z): with the wind in a gale, else downhill, else away from the source. */
function current(ctx: SimCtx, src: FxRt, x: number, z: number, out: { x: number; z: number }): void {
  windDrift(ctx, V);
  if (ctx.env?.weather === 'gale' && (V.x || V.z)) { const l = Math.hypot(V.x, V.z); out.x = V.x / l; out.z = V.z / l; return; }
  const gx = gy(ctx, x + 1, z) - gy(ctx, x - 1, z), gz = gy(ctx, x, z + 1) - gy(ctx, x, z - 1);
  const gl = Math.hypot(gx, gz);
  if (gl > 0.05) { out.x = -gx / gl; out.z = -gz / gl; return; }
  const dx = x - src.x, dz = z - src.z, l = Math.hypot(dx, dz);
  if (l > 0.3) { out.x = dx / l; out.z = dz / l; } else { out.x = 0; out.z = 0; }
}

/** Enemies (ground) inside the union of the cells → QF, deduplicated. */
function wading(ctx: SimCtx, list: FxRt[]): number {
  const e = ctx.enemies;
  SEEN.clear();
  let w = 0;
  for (const c of list) {
    const n = queryCircle(ctx, c.x, c.z, c.radius, QC);
    for (let j = 0; j < n; j++) {
      const i = QC[j];
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Floating) !== 0 || SEEN.has(i)) continue;
      SEEN.add(i); QF[w++] = i;
    }
  }
  return w;
}

const CUR = { x: 0, z: 0 };
registerSpellFx('plagueFlood', (ctx, src) => {
  const p = src.params;
  const dt = ctx.dt;
  src.power = envelope(src.age, src.life, 0.2, 0.5);
  if (src.data[0] < src.n[1]) {
    src.n[3] -= dt;
    if (src.n[3] <= 0) { src.n[3] += GROW_EVERY; grow(ctx, src); }
  }
  const list = cells(ctx, src);
  const e = statusColumns(ctx.enemies);
  // drift with the current (every step)
  const drift = p?.drift ?? 1.2;
  const n = wading(ctx, list);
  for (let j = 0; j < n; j++) {
    const i = QF[j];
    current(ctx, src, e.x[i], e.z[i], CUR);
    e.kx[i] += CUR.x * drift * dt * 8; e.kz[i] += CUR.z * drift * dt * 8;
  }
  current(ctx, src, src.x + 1, src.z, CUR); src.dx = CUR.x; src.dz = CUR.z;
  // F3 rise
  if (p?.riseAt && src.data[1] === 0 && src.age >= p.riseAt) {
    src.data[1] = 1;
    for (const c of list) c.radius += 1;
    ctx.events.push({ t: 'burst', kind: 'floodRise', x: src.x, y: gy(ctx, src.x, src.z) + 0.3, z: src.z, radius: src.radius + 3, elements: src.elements, power: 1 });
    const m = wading(ctx, list);
    for (let j = 0; j < m; j++) {
      const i = QF[j];
      if (e.state[i] !== EnemyState.Alive || e.poisonN[i] <= 0) continue;
      Object.assign(S, fxSpec(src, 2 * e.poisonN[i]));
      S.noCrit = true;
      hitEnemy(ctx, i, S);
    }
  }
  src.tickT -= dt;
  if (src.tickT > 0) return;
  src.tickT += 0.5;
  const cap = p?.stackCap ?? 12;
  STATUS_OVR.poisonCap = cap;
  for (let j = 0; j < n; j++) {
    const i = QF[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    Object.assign(S, fxSpec(src));
    S.noCrit = true; S.groundOnly = true;
    S.status = 'wet'; S.statusPower = 1; S.statusDur = 3;
    S.status2 = 'poison'; S.status2Power = 1; S.status2Dur = 5;
    hitEnemy(ctx, i, S);
    if (e.state[i] === EnemyState.Alive) applyStatus(ctx, i, 'slow', 0.3 + (ctx.env?.weather === 'coldSnap' ? 0.2 : 0), 0.6, src.depth);
  }
  STATUS_OVR.poisonCap = 0;
});

registerSpellFx('floodCell', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.4);
  const src = ctx.fx.active.find(o => o.id === f.targetId);
  if (!src || !src.alive) f.life = Math.min(f.life, f.age + 0.3);
});

// F2: an enemy dying in the flood adds `deathStacks` Poison to all within 3 m
registerDeathWatch((ctx, i, depth) => {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const c = a[k];
    if (!c.alive || c.kind !== 'floodCell' || !c.params?.deathStacks) continue;
    if (Math.hypot(c.x - x, c.z - z) > c.radius) continue;
    const n = queryCircle(ctx, x, z, 3, QC);
    STATUS_OVR.poisonCap = c.params.stackCap ?? 12;
    for (let j = 0; j < n; j++) if (QC[j] !== i) applyStatus(ctx, QC[j], 'poison', c.params.deathStacks, 5, Math.min(2, depth));
    STATUS_OVR.poisonCap = 0;
    return;
  }
});

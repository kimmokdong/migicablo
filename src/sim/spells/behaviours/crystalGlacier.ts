// crystalGlacier 수정 빙하 (Ice 50 / Earth 50, SPELL_DATABASE §3.1 #7) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index "growing wall"): one press grows a crystal wall centred on the cursor point,
// perpendicular to the line player → cursor; it stands `life` s and then shatters (anchor 'glacierWall'; cooldown
// after). Mana MID: a defensive control spell that consumes the ice rapid. §3.1 placed it toward Densest at half the
// distance; v2 lets the player put it anywhere in range. ALL NUMBERS ARE PLACEHOLDERS.
// The wall grows one 2 m SEGMENT every 0.15 s from the centre outward (`segments`). Each segment is an obstacle for
// enemies and destroys enemy projectiles that enter it; enemies standing where a segment rises take `growDmg` + 2 Chill
// and are ENCASED (Frozen `encase` s; elites +3 Chill instead); enemies that run into it at speed (chargers) take
// `smash` + Stagger (once per segment per second). Puddles under it freeze (ice world reaction), the ground cracks
// (earth). At the end it SHATTERS away from the player: a cone r6 in front of each wall, `shatter` + Chill + Stagger.
// F1: straight wall, 7 segments (14 m). F2: the wall is an ARC (120° at r`arcR` around the player, 9 segments);
// Encased enemies take +50 % from the shatter. F3: a second wall behind the player (60 % length) — a corridor; every
// 1.5 s each segment fires a crystal SPIKE outward (2 m, `spike` + Chill).
// fx 'glacierWall' (anchor): x,z = centre, dx,dz = the wall normal (away from the player), radius = half length,
//   data[0] = segments grown, data[1] = segment total, data[2] = 1 for the back wall. fx 'glacierSegment' (obstacle):
//   x,z, radius 1 (2 m wide), dx,dz = normal, life = the wall's; data[0] = spike flash 1 → 0.
//   Bursts 'glacierEncase' (per encased enemy), 'glacierShatter' (cone: x,z, dx,dz, radius 6). Chain 'glacierSpike'.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { fxCanHit } from '../../fx';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const GROW_T = 0.15, SEG = 2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QG = new Int32Array(1024);
const ICE: ['ice'] = ['ice'];

export const crystalGlacier: SpellBehaviour = {
  kind: 'crystalGlacier',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    let nx = t.x - pl.x, nz = t.z - pl.z;
    const d = Math.hypot(nx, nz);
    if (d < 0.5) { nx = t.dx; nz = t.dz; } else { nx /= d; nz /= d; }
    const life = (p.life ?? 6) * CAST.dur * (ctx.env?.weather === 'coldSnap' ? 1.5 : ctx.env?.weather === 'heatWave' ? 0.7 : 1);
    wall(ctx, slot, p, t.x, t.z, nx, nz, p.segments ?? 7, life, false);
    if (p.backWall) {
      const bd = Math.max(3, Math.min(6, d));
      wall(ctx, slot, p, pl.x - nx * bd, pl.z - nz * bd, -nx, -nz, Math.max(3, Math.round((p.segments ?? 7) * 0.6)), life, true);
    }
  },
};

function wall(ctx: SimCtx, slot: Parameters<SpellBehaviour['cast']>[1], p: Readonly<Record<string, number>>, x: number, z: number, nx: number, nz: number, segs: number, life: number, back: boolean): void {
  const f = spawnSpellFx(ctx, slot, { kind: 'glacierWall', x, y: 0, z, dx: nx, dz: nz, radius: segs * SEG * 0.5, life, dmg: p.dmg, phase: 1 });
  if (!f) return;
  f.data[0] = 0; f.data[1] = segs; f.data[2] = back ? 1 : 0;
  f.n[0] = 0;
}

/** Position of segment k (0 = centre, then ±1, ±2 …) of a wall; arc walls bend around the player. */
function segPos(ctx: SimCtx, f: FxRt, k: number, out: { x: number; z: number; nx: number; nz: number }): void {
  const side = k === 0 ? 0 : (k % 2 ? 1 : -1) * Math.ceil(k / 2);
  const p = f.params;
  if (p?.arcR && f.data[2] === 0) {
    const pl = ctx.player;
    const n = f.data[1];
    const span = (120 * Math.PI / 180) / Math.max(1, n - 1);
    const base = Math.atan2(f.dx, f.dz);
    const a = base + side * span;
    out.nx = Math.sin(a); out.nz = Math.cos(a);
    out.x = f.n[1] + out.nx * p.arcR; out.z = f.n[2] + out.nz * p.arcR;
    void pl;
    return;
  }
  out.nx = f.dx; out.nz = f.dz;
  out.x = f.x + f.dz * side * SEG; out.z = f.z - f.dx * side * SEG;
}

const SP = { x: 0, z: 0, nx: 0, nz: 0 };

function growSegment(ctx: SimCtx, f: FxRt, k: number): void {
  const p = f.params;
  segPos(ctx, f, k, SP);
  const g = spawnChildFx(ctx, f, { kind: 'glacierSegment', x: SP.x, y: 0, z: SP.z, dx: SP.nx, dz: SP.nz, radius: SEG * 0.5, length: 3, life: Math.max(0.1, f.life - f.age), dmg: 0, phase: 1, hitEvery: 1 });
  if (!g) return;
  g.targetId = f.id; g.tickT = 1.5;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, SP.x, SP.z, SEG * 0.6, QG);
  Object.assign(S, fxSpec(f, p?.growDmg ?? 40));
  S.status = 'chill'; S.statusPower = 2; S.statusDur = 3; S.noCrit = true;
  for (let j = 0; j < n; j++) {
    const i = QG[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    hitEnemy(ctx, i, S);
    if (e.state[i] !== EnemyState.Alive) continue;
    if (e.elite[i] > 0 || (e.flags[i] & EF.Boss) !== 0) applyStatus(ctx, i, 'chill', 3, 3, f.depth);
    else {
      applyStatus(ctx, i, 'freeze', 1, p?.encase ?? 1.5, f.depth);
      ctx.events.push({ t: 'burst', kind: 'glacierEncase', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 0.9, elements: ICE, power: 0.7 });
    }
  }
  worldReaction(ctx, SP.x, SP.z, SEG * 0.6, 'ice', f.depth);
  worldReaction(ctx, SP.x, SP.z, SEG * 0.6, 'earth', f.depth);
}

function shatter(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  const r = 6 * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'glacierShatter', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: r, elements: f.elements, power: 1 });
  const cx = p?.arcR && f.data[2] === 0 ? f.n[1] : f.x - f.dx * 0.5, cz = p?.arcR && f.data[2] === 0 ? f.n[2] : f.z - f.dz * 0.5;
  const n = queryCircle(ctx, cx, cz, r + (p?.arcR ?? 0), QG);
  for (let j = 0; j < n; j++) {
    const i = QG[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const dx = e.x[i] - cx, dz = e.z[i] - cz;
    const along = dx * f.dx + dz * f.dz;
    if (p?.arcR && f.data[2] === 0) { const d = Math.hypot(dx, dz); if (d < p.arcR - 0.5 || d > p.arcR + r) continue; }
    else if (along < -0.5 || along > r || Math.abs(dx * f.dz - dz * f.dx) > f.radius + 1) continue;
    const encased = e.frozenT[i] > 0;             // still encased (Frozen) when the wall breaks
    Object.assign(S, fxSpec(f, (p?.shatter ?? 50) * (encased && p?.encaseBonus ? 1.5 : 1)));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3; S.status2 = 'stagger'; S.status2Power = 1; S.status2Dur = 0.4;
    S.heavy = true; S.originX = cx; S.originZ = cz; S.knock = 3;
    hitEnemy(ctx, i, S);
  }
  // segments go with the wall
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].kind === 'glacierSegment' && a[k].targetId === f.id) ctx.fx.kill(a[k]);
}

registerSpellFx('glacierWall', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.2);
  if (f.age === 0 || f.n[0] === 0) { f.n[0] = 1; f.n[1] = ctx.player.x; f.n[2] = ctx.player.z; f.n[3] = 0; }
  if (f.data[0] < f.data[1]) {
    f.n[3] -= ctx.dt;
    if (f.n[3] <= 0) { f.n[3] += GROW_T; growSegment(ctx, f, f.data[0]); f.data[0]++; }
  }
  if (f.age + ctx.dt >= f.life && f.n[7] === 0) { f.n[7] = 1; shatter(ctx, f); }
});

registerSpellFx('glacierSegment', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.1, 0.1);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - ctx.dt * 3);
  const e = statusColumns(ctx.enemies);
  // obstacle: push enemies out of the 2 m footprint (floaters above 2.5 m pass over — none in the roster)
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.4, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || e.frozenT[i] > 0) continue;
    let dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = f.dx; dz = f.dz; } else { dx /= l; dz /= l; }
    const speed = Math.hypot(e.vx[i], e.vz[i]);
    if (speed > 4 && fxCanHit(f, e.id[i], ctx.time)) {
      Object.assign(S, fxSpec(f, p?.smash ?? 30));
      S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.5; S.noCrit = true; S.heavy = true;
      hitEnemy(ctx, i, S);
    }
    const along = e.kx[i] * dx + e.kz[i] * dz;
    if (along < 6) { e.kx[i] += dx * (6 - along); e.kz[i] += dz * (6 - along); }
  }
  // enemy projectiles are blocked
  if ((ctx.tick & 1) === 0) {
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.hostile && o.kind === 'enemyBolt' && Math.hypot(o.x - f.x, o.z - f.z) <= f.radius + 0.3) ctx.fx.kill(o); }
  }
  // F3 spikes outward (both faces of a straight wall point along ±normal; the outer face only)
  if (!p?.spike) return;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 1.5;
  f.data[0] = 1;
  const x1 = f.x + f.dx * 2.5, z1 = f.z + f.dz * 2.5;
  const m = queryCapsule(ctx, f.x, f.z, x1, z1, 0.6, QG);
  Object.assign(S, fxSpec(f, p.spike));
  S.status = 'chill'; S.statusPower = 1; S.statusDur = 3; S.noCrit = true;
  for (let j = 0; j < m; j++) if (e.state[QG[j]] === EnemyState.Alive) hitEnemy(ctx, QG[j], S);
  ctx.events.push({ t: 'chain', kind: 'glacierSpike', points: [f.x, f.y + 1, f.z, x1, gy(ctx, x1, z1) + 1, z1], elements: ICE, power: 0.6 });
});

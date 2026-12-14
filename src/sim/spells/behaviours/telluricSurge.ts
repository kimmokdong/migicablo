// telluricSurge 지전류 (Lightning 50 / Earth 50, SPELL_DATABASE §3.3 #36) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R). Mana MID, cooldown short (자주, `cd` 2.6 s): a ground sweep that replaces the
// lightning rapid against ground packs (a deliberate drawback against floaters).
// ALL NUMBERS ARE PLACEHOLDERS.
// A crack HEAD runs along the ground from the player along the aim at 14 m/s (rain +30 %), r1.5, up to 16 m. Its contact
// is ground-only [G]: `dmg` + Stagger + Shock (once per enemy per cast, shared by all heads of the cast). Every enemy it
// hits FORKS a new head toward the nearest enemy not yet hit (cap `heads` heads per cast). Behind the heads the crack
// stays ELECTRIFIED for 2 s (`crackDps` [G], segments every 2 m, max 40). Puddles crossed conduct (lightning world
// reaction). F2: cap 9 heads; a head passing within 2 m of a stone pillar / glacier segment / basalt mound (the player's
// constructs) bursts r3 (`relay`). F3: each head ERUPTS a spire where it ends (heavy, r1.5, `spire` + Stagger).
// fx 'telluricHead': ground projectile (y offset 0.1), dx,dz, radius 1.5; data[0] = cast id (first head's id), data[1]
//   = metres travelled. fx 'telluricCrack' [G]: capsule from x,z along dx,dz, length, radius 0.5, 2 s.
// Bursts 'telluricFork' (r0.8 where a head forks), 'telluricRelay' (r3), 'telluricSpire' (r1.5).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const RANGE = 16, SEG = 2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QH = new Int32Array(256);
const RELAYS = new Set(['stonePillar', 'glacierSegment', 'basaltMound', 'stoneSpire']);
/** per cast: ids hit and heads spawned (keyed by the cast id; pruned when the cast's heads are gone) */
const CASTS = new WeakMap<SimCtx, Map<number, { hit: Set<number>; heads: number }>>();
function castState(ctx: SimCtx, id: number): { hit: Set<number>; heads: number } {
  let m = CASTS.get(ctx);
  if (!m) { m = new Map(); CASTS.set(ctx, m); }
  let s = m.get(id);
  if (!s) { s = { hit: new Set(), heads: 0 }; m.set(id, s); }
  return s;
}

export const telluricSurge: SpellBehaviour = {
  kind: 'telluricSurge',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'telluricHead', x: pl.x + t.dx, y: 0.1, z: pl.z + t.dz, dx: t.dx, dz: t.dz, radius: 1.5 * CAST.area, life: 3, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.data[0] = f.id; f.data[1] = 0; f.n[1] = f.x; f.n[2] = f.z;
    castState(ctx, f.id).heads = 1;
    // prune finished casts
    const m = CASTS.get(ctx)!;
    for (const k of [...m.keys()]) if (k !== f.id && !ctx.fx.active.some(o => o.alive && o.beh === 'telluricHead' && o.data[0] === k)) m.delete(k);
  },
};

function end(ctx: SimCtx, f: FxRt): void {
  if (f.phase === 2) return;
  f.phase = 2;
  const p = f.params;
  if (p?.spire) {
    ctx.events.push({ t: 'burst', kind: 'telluricSpire', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: 1.5 * CAST.area, elements: f.elements, power: 1 });
    Object.assign(S, fxSpec(f, p.spire));
    S.heavy = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.5; S.originX = f.x; S.originZ = f.z; S.knock = 2;
    hitCircle(ctx, f.x, f.z, 1.5 * CAST.area, S, null);
  }
  ctx.fx.kill(f);
}

registerSpellFx('telluricHead', (ctx, f) => {
  const p = f.params;
  if (f.phase === 2) return;
  f.power = 1;
  f.n[Y_OFF] = 0.1;
  const st = 14 * (ctx.env?.weather === 'rain' ? 1.3 : 1) * ctx.dt;
  const nx = f.x + f.dx * st, nz = f.z + f.dz * st;
  if (walkAt(ctx.world, nx, nz) !== Walk.Open || f.data[1] >= RANGE) { end(ctx, f); return; }
  f.x = nx; f.z = nz; f.data[1] += st;
  const cs = castState(ctx, f.data[0]);
  const cap = p?.heads ?? 6;
  // contact
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.5, QH);
  for (let j = 0; j < n; j++) {
    const i = QH[j];
    if (e.state[i] !== EnemyState.Alive || cs.hit.has(e.id[i]) || Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i] * 0.5) continue;
    cs.hit.add(e.id[i]);
    Object.assign(S, fxSpec(f));
    S.groundOnly = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.3; S.status2 = 'shock'; S.status2Power = 1; S.status2Dur = 1.5;
    S.originX = f.x; S.originZ = f.z;
    const ex = e.x[i], ez = e.z[i];
    hitEnemy(ctx, i, S);
    // fork toward the nearest enemy not hit yet
    if (cs.heads >= cap) continue;
    const m = queryCircle(ctx, ex, ez, 8, Q);
    let best = -1, bd = Infinity;
    for (let k = 0; k < m; k++) {
      const o = Q[k];
      if (e.state[o] !== EnemyState.Alive || cs.hit.has(e.id[o])) continue;
      const d = (e.x[o] - ex) ** 2 + (e.z[o] - ez) ** 2;
      if (d < bd) { bd = d; best = o; }
    }
    if (best < 0) continue;
    const dx = e.x[best] - ex, dz = e.z[best] - ez, l = Math.hypot(dx, dz) || 1;
    const h = spawnChildFx(ctx, f, { kind: 'telluricHead', x: ex, y: 0.1, z: ez, dx: dx / l, dz: dz / l, radius: 1.5 * CAST.area, life: 3, dmg: f.dmg, phase: 1 });
    if (h) { h.data[0] = f.data[0]; h.data[1] = 0; h.n[1] = ex; h.n[2] = ez; cs.heads++; }
    ctx.events.push({ t: 'burst', kind: 'telluricFork', x: ex, y: gy(ctx, ex, ez) + 0.2, z: ez, radius: 0.8, elements: f.elements, power: 0.6 });
  }
  // F2 relays (player constructs)
  if (p?.relay && f.n[3] === 0) for (const o of ctx.fx.active) {
    if (!o.alive || o.hostile || !RELAYS.has(o.kind) || Math.hypot(o.x - f.x, o.z - f.z) > 2) continue;
    f.n[3] = 1;
    ctx.events.push({ t: 'burst', kind: 'telluricRelay', x: o.x, y: gy(ctx, o.x, o.z) + 1, z: o.z, radius: 3 * CAST.area, elements: f.elements, power: 1 });
    Object.assign(S, fxSpec(f, p.relay));
    S.originX = o.x; S.originZ = o.z;
    hitCircle(ctx, o.x, o.z, 3 * CAST.area, S, null);
    break;
  }
  // crack segments
  const sx = f.x - f.n[1], sz = f.z - f.n[2], sl = Math.hypot(sx, sz);
  if (sl >= SEG) {
    capFx(ctx, 'telluricCrack', f.spellId, 40);
    const c = spawnChildFx(ctx, f, { kind: 'telluricCrack', x: f.n[1], y: 0.02, z: f.n[2], dx: sx / sl, dz: sz / sl, length: sl, radius: 0.5 * CAST.area, life: 2, dmg: (p?.crackDps ?? 10) * 0.5, phase: 1 });
    if (c) c.tickT = 0.5;
    worldReaction(ctx, f.x, f.z, 1, 'lightning', f.depth);
    f.n[1] = f.x; f.n[2] = f.z;
  }
});

registerSpellFx('telluricCrack', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  const e = ctx.enemies;
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.noCrit = true;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], S);
});

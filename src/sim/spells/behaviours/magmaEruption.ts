// magmaEruption 용암 분출 (Fire 55 / Earth 45, SPELL_DATABASE §3.1 #5) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index): one press opens VENTS — the first at the cursor, the others at the densest packs
// within 8 m of it (≥ 5 m apart) — which erupt and then lob lava bombs for 2 s (anchor 'magmaVent'; cooldown after).
// Mana HIGH: the earth parent's expensive point strike grown into artillery that reshapes the ground; neither parent
// is rapid. ALL NUMBERS ARE PLACEHOLDERS.
// Vent: 0.5 s telegraph, eruption r2: dmg + Stagger + Airborne 0.4 s (heavy; fire + heavy earth world reactions —
// rubble shatters into shrapnel). Then `bombs` bombs over 2 s, each at a random enemy within 8 m (else a random point):
// r1.8 `bombDmg` + Burn, fire world reaction (puddles steam), a LAVA POOL [G] r1.8 for 3 s (`poolDps` + Burn) that
// cools into a BASALT MOUND (obstacle r1, 6 s; never within 2 m of the player; elites smash through). A `heatVent` world
// object within 10 m of the cursor becomes an extra vent. Caps: 12 pools, 10 mounds per spell (oldest removed).
// F1: 2 vents × 5 bombs. F2: 3 vents × 6 bombs. F3: PYROCLASM — mounds within 8 m of a new eruption burst (r2.5,
// `pyro` + Burn) instead of lingering; consecutive vents are joined by a LAVA RIVER (capsule w1.2, 3 s, `riverDps`).
// fx 'magmaVent' (anchor): x,z, radius 2, phase 0 telegraph → 1 lobbing; data[0] = bombs left. fx 'lavaBomb': flies
//   from the vent (n[0..1]) to x,z over 0.7 s, y offset = arc height; radius 1.8. fx 'lavaPool' [G] r1.8 3 s.
//   fx 'basaltMound' (obstacle) r1, 6 s. fx 'lavaRiver' [G]: capsule from x,z along dx,dz, length, radius 0.6.
//   Bursts 'magmaEruption' (r2), 'lavaImpact' (r1.8), 'pyroclasm' (r2.5).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { densestPoint, queryCircle, randomEnemy } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCapsule, hitCircle, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const TELE = 0.5, LOB_T = 2, FLY_T = 0.7;
const POOL_MAX = 12, MOUND_MAX = 10;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };

export const magmaEruption: SpellBehaviour = {
  kind: 'magmaEruption',
  cast(ctx, slot, p, t) {
    const pts: Array<[number, number]> = [[t.x, t.z]];
    const want = (p.vents ?? 2) + Math.min(1, CAST.extra);
    for (let tries = 0; tries < 6 && pts.length < want; tries++) {
      const a = tries * 2.1, ox = t.x + Math.sin(a) * 6, oz = t.z + Math.cos(a) * 6;
      let x = ox, z = oz;
      if (densestPoint(ctx, ox, oz, 4, 3, DP) > 0) { x = DP.x; z = DP.z; }
      if (Math.hypot(x - t.x, z - t.z) > 8 || pts.some(([px, pz]) => Math.hypot(px - x, pz - z) < 5)) continue;
      if (walkAt(ctx.world, x, z) !== Walk.Open) continue;
      pts.push([x, z]);
    }
    // a heat vent near the cursor erupts for free
    for (const o of ctx.env.objs) if (o.alive && o.kind === 'heatVent' && Math.hypot(o.x - t.x, o.z - t.z) <= 10 && !pts.some(([px, pz]) => Math.hypot(px - o.x, pz - o.z) < 3)) { pts.push([o.x, o.z]); break; }
    let prev: FxRt | null = null;
    pts.forEach(([x, z], k) => {
      const v = spawnSpellFx(ctx, slot, { kind: 'magmaVent', x, y: 0, z, radius: 2 * CAST.area, life: TELE + k * 0.15 + LOB_T + 0.3, dmg: p.dmg, phase: 0 });
      if (!v) return;
      v.n[2] = k * 0.15; v.data[0] = p.bombs ?? 5; v.tickT = 0;
      if (p.river && prev) {
        const dx = x - prev.x, dz = z - prev.z, d = Math.hypot(dx, dz);
        if (d > 0.5) {
          const r = spawnChildFx(ctx, v, { kind: 'lavaRiver', x: prev.x, y: 0.03, z: prev.z, dx: dx / d, dz: dz / d, length: d, radius: 0.6, life: 3 + TELE, dmg: (p.riverDps ?? 20) * 0.5, phase: 1 });
          if (r) r.tickT = TELE;
        }
      }
      prev = v;
    });
  },
};

function capKind(ctx: SimCtx, kind: string, spellId: string, max: number, onRemove?: (o: FxRt) => void): void {
  const a = ctx.fx.active;
  for (;;) {
    let n = 0, oldest: FxRt | null = null;
    for (let k = 0; k < a.length; k++) { const o = a[k]; if (o.alive && o.kind === kind && o.spellId === spellId) { n++; if (!oldest || o.age > oldest.age) oldest = o; } }
    if (n < max || !oldest) return;
    onRemove?.(oldest);
    ctx.fx.kill(oldest);
  }
}

function erupt(ctx: SimCtx, v: FxRt): void {
  const p = v.params;
  ctx.events.push({ t: 'burst', kind: 'magmaEruption', x: v.x, y: gy(ctx, v.x, v.z) + 0.3, z: v.z, radius: v.radius, elements: v.elements, power: 1 });
  Object.assign(S, fxSpec(v));
  S.heavy = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.4;
  S.status2 = 'airborne'; S.status2Power = 1; S.status2Dur = 0.4; S.originX = v.x; S.originZ = v.z; S.knock = 2;
  hitCircle(ctx, v.x, v.z, v.radius, S, null);
  worldReaction(ctx, v.x, v.z, v.radius, 'fire', v.depth);
  worldReaction(ctx, v.x, v.z, v.radius, 'earth', v.depth, true);
  // F3 pyroclasm: nearby mounds burst
  if (p?.pyro) {
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || o.kind !== 'basaltMound' || o.spellId !== v.spellId || Math.hypot(o.x - v.x, o.z - v.z) > 8) continue;
      ctx.events.push({ t: 'burst', kind: 'pyroclasm', x: o.x, y: gy(ctx, o.x, o.z) + 0.5, z: o.z, radius: 2.5, elements: v.elements, power: 1 });
      Object.assign(S, fxSpec(v, p.pyro));
      S.status = 'burn'; S.statusPower = 6; S.statusDur = 3; S.originX = o.x; S.originZ = o.z; S.knock = 3;
      hitCircle(ctx, o.x, o.z, 2.5, S, null);
      ctx.fx.kill(o);
    }
  }
}

function lob(ctx: SimCtx, v: FxRt): void {
  const e = ctx.enemies;
  const i = randomEnemy(ctx, ctx.rng.combat, v.x, v.z, 8);
  let x: number, z: number;
  if (i >= 0 && e.state[i] === EnemyState.Alive) { x = e.x[i]; z = e.z[i]; }
  else { const a = ctx.rng.combat.next() * Math.PI * 2, d = 2 + ctx.rng.combat.next() * 5; x = v.x + Math.sin(a) * d; z = v.z + Math.cos(a) * d; }
  const b = spawnChildFx(ctx, v, { kind: 'lavaBomb', x: v.x, y: 0, z: v.z, radius: 1.8, life: FLY_T, dmg: v.params?.bombDmg ?? 30, phase: 0 });
  if (b) { b.n[0] = v.x; b.n[1] = v.z; b.n[2] = x; b.n[3] = z; }
}

registerSpellFx('magmaVent', (ctx, v) => {
  v.power = envelope(v.age, v.life, 0.1, 0.3);
  if (v.age < v.n[2]) return;
  if (v.phase === 0) {
    if (v.age >= v.n[2] + TELE) { v.phase = 1; erupt(ctx, v); }
    return;
  }
  if (v.data[0] <= 0) return;
  v.tickT -= ctx.dt;
  if (v.tickT > 0) return;
  v.tickT += LOB_T / Math.max(1, v.params?.bombs ?? 5);
  v.data[0]--;
  lob(ctx, v);
});

registerSpellFx('lavaBomb', (ctx, b) => {
  const u = Math.min(1, b.age / FLY_T);
  b.x = b.n[0] + (b.n[2] - b.n[0]) * u; b.z = b.n[1] + (b.n[3] - b.n[1]) * u;
  b.n[Y_OFF] = 4 * u * (1 - u) * 3 + 0.3;
  b.power = 1;
  if (u < 1) return;
  const p = b.params;
  ctx.events.push({ t: 'burst', kind: 'lavaImpact', x: b.x, y: gy(ctx, b.x, b.z) + 0.2, z: b.z, radius: b.radius, elements: b.elements, power: 0.8 });
  Object.assign(S, fxSpec(b));
  S.status = 'burn'; S.statusPower = 6; S.statusDur = 3; S.originX = b.x; S.originZ = b.z;
  hitCircle(ctx, b.x, b.z, b.radius, S, null);
  worldReaction(ctx, b.x, b.z, b.radius, 'fire', b.depth);
  if (walkAt(ctx.world, b.x, b.z) === Walk.Open) {
    capKind(ctx, 'lavaPool', b.spellId, POOL_MAX);
    const life = 3 * (ctx.env?.weather === 'rain' ? 0.5 : ctx.env?.weather === 'heatWave' ? 1.5 : 1);
    const pool = spawnChildFx(ctx, b, { kind: 'lavaPool', x: b.x, y: 0.03, z: b.z, radius: 1.8, life, dmg: (p?.poolDps ?? 18) * 0.5, phase: 1 });
    if (pool) pool.tickT = 0.25;
  }
  ctx.fx.kill(b);
});

registerSpellFx('lavaPool', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.4);
  if (f.age + ctx.dt >= f.life) {
    if (f.n[0] === 1) return;
    f.n[0] = 1;
    // cools into a basalt mound (never on the player)
    const pl = ctx.player;
    if (Math.hypot(pl.x - f.x, pl.z - f.z) > 2) {
      capKind(ctx, 'basaltMound', f.spellId, MOUND_MAX);
      const life = 6 * (ctx.env?.weather === 'coldSnap' ? 2 : 1);
      spawnChildFx(ctx, f, { kind: 'basaltMound', x: f.x, y: 0, z: f.z, radius: 1, life, dmg: 0, phase: 1 });
    }
    return;
  }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  Object.assign(S, fxSpec(f));
  S.noCrit = true; S.groundOnly = true; S.status = 'burn'; S.statusPower = 6; S.statusDur = 3;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

registerSpellFx('basaltMound', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.3, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Floating) !== 0) continue;
    if (e.elite[i] > 0) { ctx.events.push({ t: 'burst', kind: 'moundSmash', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: 1.2, elements: f.elements, power: 0.6 }); ctx.fx.kill(f); return; }
    let dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = 1; dz = 0; } else { dx /= l; dz /= l; }
    const along = e.kx[i] * dx + e.kz[i] * dz;
    if (along < 6) { e.kx[i] += dx * (6 - along); e.kz[i] += dz * (6 - along); }
  }
});

registerSpellFx('lavaRiver', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.4, 0.4);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  Object.assign(S, fxSpec(f));
  S.noCrit = true; S.groundOnly = true; S.status = 'burn'; S.statusPower = 6; S.statusDur = 3;
  hitCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, S, null);
});

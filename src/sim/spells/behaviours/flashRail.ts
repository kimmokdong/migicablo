// flashRail 섬광 레일 (Lightning 50 / Light 50, SPELL_DATABASE §3.2 #24) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R: the lightning parent is rapid). Mana MID, cooldown short (자주, `cd` 3 s): a
// precise long-range line shot — the build's elite / ranged answer, used on most cooldowns.
// ALL NUMBERS ARE PLACEHOLDERS.
// After a `charge` s charge (mana storm 0.2 s) along the aim (locked at the press), a RAIL `length` m × `width` m
// (fog: 20 m; noon: +0.4 m) hits everything on it at once: `dmg` + Purge + Shock (the light half ×2 vs shields comes
// from the generic Light rule). At every pierced enemy a FORK bolt branches perpendicular (sides alternate) for 6 m:
// the first enemy on it takes `fork` × dmg (cap 10 forks per rail).
// F2: a second rail along the second-best line ≥ 30° away from the first. F3: rails leave an IONIZED LINE for 2 s:
// any Lightning or Light hit on an enemy standing on it chains to +1 target within 5 m at 50 % (combat.ts ionChain).
// Not translated: reflective crystals bouncing the rail; conductive objects emitting fork rings.
// fx 'flashRail': x,z origin, dx,dz, length, radius = half width; phase 0 charging (power 0..1) → 1 fired (0.25 s fade).
// fx 'ionizedLine' [G]: same line geometry, 2 s. Chain events 'railFork' (enemy → fork end / fork victim).
// Burst 'railFire' at the origin (dx,dz set, radius = length).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { queryCapsule } from '../../spatial';
import { worldReactionLine } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, rot, V, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const ORDER: number[] = [];

function railLen(ctx: SimCtx, p: Readonly<Record<string, number>>): number { return (ctx.env?.weather === 'fog' ? 20 : (p.length ?? 30)) * CAST.area; }

function lineCount(ctx: SimCtx, x: number, z: number, dx: number, dz: number, len: number, r: number): number {
  return queryCapsule(ctx, x, z, x + dx * len, z + dz * len, r, Q2);
}

export const flashRail: SpellBehaviour = {
  kind: 'flashRail',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const len = railLen(ctx, p);
    const w = ((p.width ?? 1.2) + (ctx.world.environment?.timeOfDay === 'noon' ? 0.4 : 0)) * CAST.area;
    const charge = ctx.env?.weather === 'manaStorm' ? 0.2 : (p.charge ?? 0.4);
    const dirs: Array<[number, number]> = [[t.dx, t.dz]];
    if (p.rails && p.rails > 1) {
      let best = -1, bx = 0, bz = 0;
      for (let k = 2; k <= 12; k++) {
        const a = (k % 2 ? 1 : -1) * Math.floor(k / 2) * (Math.PI / 12) ;   // ±30°, ±45° … ±90°
        if (Math.abs(a) < Math.PI / 6 - 1e-6) continue;
        rot(t.dx, t.dz, a, V);
        const c = lineCount(ctx, pl.x, pl.z, V.x, V.z, len, w / 2);
        if (c > best) { best = c; bx = V.x; bz = V.z; }
      }
      dirs.push([bx, bz]);
    }
    for (let i = 0; i < CAST.extra; i++) {
      rot(t.dx, t.dz, CAST.side * (i % 2 ? -1 : 1) * (0.19 + Math.floor(i / 2) * 0.15), V);
      dirs.push([V.x, V.z]);
    }
    for (const [dx, dz] of dirs) {
      const f = spawnSpellFx(ctx, slot, { kind: 'flashRail', x: pl.x + dx * 0.6, y: 1, z: pl.z + dz * 0.6, dx, dz, length: len, radius: w / 2, life: charge + 0.25, dmg: p.dmg, phase: 0 });
      if (f) f.n[0] = charge;
    }
  },
};

function fire(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  const x1 = f.x + f.dx * f.length, z1 = f.z + f.dz * f.length;
  ctx.events.push({ t: 'burst', kind: 'railFire', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: f.length, elements: f.elements, power: 1, dx: f.dx, dz: f.dz });
  const n = queryCapsule(ctx, f.x, f.z, x1, z1, f.radius, Q);
  ORDER.length = 0;
  for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) ORDER.push(Q[j]);
  ORDER.sort((a, b) => ((e.x[a] - f.x) * f.dx + (e.z[a] - f.z) * f.dz) - ((e.x[b] - f.x) * f.dx + (e.z[b] - f.z) * f.dz));
  let forks = 0, side = 1;
  for (const i of ORDER) {
    if (e.state[i] !== EnemyState.Alive) continue;
    const ex = e.x[i], ez = e.z[i], ey = e.y[i] + 1;
    Object.assign(S, fxSpec(f));
    S.purge = true; S.chain = true; S.status = 'shock'; S.statusPower = 1; S.statusDur = 2; S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
    if (forks >= 10) continue;
    forks++;
    // perpendicular fork, alternating sides
    const px = -f.dz * side, pz = f.dx * side;
    side = -side;
    const fx1 = ex + px * 6, fz1 = ez + pz * 6;
    const m = queryCapsule(ctx, ex, ez, fx1, fz1, 0.5, Q2);
    let best = -1, bd = Infinity;
    for (let j = 0; j < m; j++) {
      const k = Q2[j];
      if (k === i || e.state[k] !== EnemyState.Alive) continue;
      const d = (e.x[k] - ex) * px + (e.z[k] - ez) * pz;
      if (d > 0 && d < bd) { bd = d; best = k; }
    }
    if (best >= 0) {
      ctx.events.push({ t: 'chain', kind: 'railFork', points: [ex, ey, ez, e.x[best], e.y[best] + 1, e.z[best]], elements: f.elements, power: 0.6 });
      Object.assign(S, fxSpec(f, f.dmg * (p?.fork ?? 0.4)));
      S.noCrit = true; S.chain = true; S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5;
      hitEnemy(ctx, best, S);
    } else ctx.events.push({ t: 'chain', kind: 'railFork', points: [ex, ey, ez, fx1, gy(ctx, fx1, fz1) + 1, fz1], elements: f.elements, power: 0.4 });
  }
  worldReactionLine(ctx, f.x, f.z, x1, z1, f.radius, 'lightning', f.depth);
  if (p?.ion) {
    const l = spawnChildFx(ctx, f, { kind: 'ionizedLine', x: f.x, y: 0.05, z: f.z, dx: f.dx, dz: f.dz, length: f.length, radius: f.radius, life: 2 * CAST.dur, dmg: 0, phase: 1 });
    if (l) l.tickT = 0;
  }
}

registerSpellFx('flashRail', (ctx, f) => {
  if (f.phase === 0) {
    const pl = ctx.player;
    f.x = pl.x + f.dx * 0.6; f.z = pl.z + f.dz * 0.6;
    f.power = Math.min(1, f.age / Math.max(0.05, f.n[0]));
    if (f.age >= f.n[0]) { f.phase = 1; fire(ctx, f); }
    return;
  }
  f.power = envelope(f.age, f.life, 0, 0.25);
});

registerSpellFx('ionizedLine', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.05, 0.4);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.2;
  const e = statusColumns(ctx.enemies);
  const n = queryCapsule(ctx, f.x, f.z, f.x + f.dx * f.length, f.z + f.dz * f.length, f.radius, Q);
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive) e.ionT[i] = Math.max(e.ionT[i], 0.3); }
});

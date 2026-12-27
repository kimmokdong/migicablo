// blazingBile 맹화 독액 (Poison 50 / Fire 50, SPELL_DATABASE §3.2 #18) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: CHANNEL × DIRECTION (§0.6 index: "cone breath while held"). Mana per second (MID), no cooldown,
// MANA.channelMin to start — as the base channels.
// ALL NUMBERS ARE PLACEHOLDERS.
// While held, a bile cone (`angle` × `reach` m; gale +3 m) follows the aim. Every 0.3 s everything in the cone takes
// `dmg` (a light spray hit), +1 Poison stack and is coated VOLATILE (4 s); an oily ground spot (r1) is dropped at a
// random point of the cone (max 6 per spell, oldest removed). IGNITION: every `wave` s of continuous spray and when
// the channel ends, a fuse (1 s) is lit; when it burns down every Volatile enemy within 14 m of the player ignites —
// r2: `ign` + 4 × Poison stacks (consumes half the stacks) + Burn — and an ignition instantly ignites the Volatile
// enemies around it (spell-internal chain, cap 30 per fuse). Rain: Wet enemies ignite only with ≥ 6 stacks. The oily
// spots near the player turn into FIRE POOLS [G] r1 for 3 s (`poolDps` + Burn). Each ignition is a fire world reaction
// (poison clouds explode as fuel). This spell's own ignitions never trigger Toxic Detonation (REACTION_EXCLUSIONS);
// another fire spell hitting a Volatile enemy does, as usual.
// F2: `angle` 70° × 10 m and a second cone 30° off the aim that swaps sides every 0.6 s. F3: every ignition leaves
// TOXIC SMOKE r3 for 4 s (world poison cloud; at most 4 per fuse).
// fx 'bileBreath': cone origin = player, dx,dz = aim, radius = reach, length = half angle (rad), data[0] = second cone
//   offset (rad, 0 = none), phase 1 active / 2 ending. fx 'bileSpot' r1 (oily ground). fx 'bileFuse': x,z = player at
//   lighting, life 1 s (render may show a hiss). fx 'bileFire' [G] r1 3 s. Bursts 'bileIgnition' (r2).
import { spreadPower } from '../../../data/spellTraits';
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { queryCircle, queryCone } from '../../spatial';
import { worldReaction, spawnCloud } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, CHANNEL_OUT, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, channelReleased, steered, capFx, rot, V, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const TICK = 0.3, IGN_R = 2, CHAIN_CAP = 30, FUSE = 1, REACH_ALL = 14;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QI = new Int32Array(512);
const QN = new Int32Array(128);
const QUEUE: number[] = [];

export const blazingBile: SpellBehaviour = {
  kind: 'blazingBile',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const reach = ((p.reach ?? 8) + (ctx.env?.weather === 'gale' ? 3 : 0)) * CAST.area;
    const f = spawnSpellFx(ctx, slot, { kind: 'bileBreath', x: pl.x, y: 1, z: pl.z, dx: t.dx, dz: t.dz, radius: reach, length: (p.angle ?? 50) * Math.PI / 360, life: Infinity, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.tickT = 0; f.n[2] = 0;
    steered(ctx, f);
    CHANNEL_OUT.push(f);
  },
  steer(ctx, _slot, f, t) { steered(ctx, f); f.dx = t.dx; f.dz = t.dz; },
};

function lightFuse(ctx: SimCtx, f: FxRt): void {
  const u = spawnChildFx(ctx, f, { kind: 'bileFuse', x: ctx.player.x, y: 0, z: ctx.player.z, radius: REACH_ALL, life: FUSE, dmg: 0, phase: 0 });
  if (u) u.n[0] = 0;
}

registerSpellFx('bileBreath', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.15, 0.15);
  if (channelReleased(ctx, f)) {
    if (f.n[3] === 0) { f.n[3] = 1; lightFuse(ctx, f); }
    return;
  }
  const pl = ctx.player;
  f.x = pl.x; f.z = pl.z;
  f.n[2] += ctx.dt;
  if (f.n[2] >= (p?.wave ?? 1.2)) { f.n[2] = 0; lightFuse(ctx, f); }
  f.data[0] = p?.twin ? (Math.floor(f.age / 0.6) % 2 === 0 ? 0.52 : -0.52) : 0;
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += TICK;
  const e = statusColumns(ctx.enemies);
  const cosHalf = Math.cos(f.length);
  for (let c = 0; c < (f.data[0] ? 2 : 1); c++) {
    let dx = f.dx, dz = f.dz;
    if (c === 1) { rot(f.dx, f.dz, f.data[0], V); dx = V.x; dz = V.z; }
    const n = queryCone(ctx, f.x, f.z, dx, dz, cosHalf, f.radius, QI);
    Object.assign(S, fxSpec(f));
    S.noCrit = true; S.status = 'poison'; S.statusPower = 1; S.statusDur = 4;
    for (let j = 0; j < n; j++) {
      const i = QI[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      hitEnemy(ctx, i, S);
      if (e.state[i] === EnemyState.Alive) e.volatileT[i] = 4;
    }
    // oily spot at a random point of the cone
    const a = (ctx.rng.combat.next() * 2 - 1) * f.length, d = 2 + ctx.rng.combat.next() * (f.radius - 2);
    rot(dx, dz, a, V);
    const sx = f.x + V.x * d, sz = f.z + V.z * d;
    if (walkAt(ctx.world, sx, sz) === Walk.Open) {
      capFx(ctx, 'bileSpot', f.spellId, 6);
      spawnChildFx(ctx, f, { kind: 'bileSpot', x: sx, y: 0.03, z: sz, radius: 1, life: 8, dmg: 0, phase: 0 });
    }
  }
});

function ignite(ctx: SimCtx, fuse: FxRt, i: number, smoke: { n: number }): void {
  const p = fuse.params;
  const e = statusColumns(ctx.enemies);
  const x = e.x[i], z = e.z[i];
  const stacks = e.poisonN[i];
  e.volatileT[i] = 0;
  const radius = IGN_R + 0.5 * spreadPower(ctx.mods.chains);
  ctx.events.push({ t: 'burst', kind: 'bileIgnition', x, y: gy(ctx, x, z) + 0.8, z, radius, elements: fuse.elements, power: Math.min(1, 0.4 + stacks / 10) });
  e.poisonN[i] = Math.floor(stacks / 2);
  Object.assign(S, fxSpec(fuse, (p?.ign ?? 20) + 4 * stacks));
  S.status = 'burn'; S.statusPower = p?.burn ?? 6; S.statusDur = 3; S.originX = x; S.originZ = z; S.knock = 1.5;
  hitCircle(ctx, x, z, radius, S, null);
  // fifth pass (`bigIgn`): the coating of a giant (boss / elite) goes up at once — +(bigIgn − 1) × the ignition on it
  if (p?.bigIgn && p.bigIgn > 1 && ((e.flags[i] & EF.Boss) || e.elite[i] > 0) && e.state[i] === EnemyState.Alive) {
    S.amount *= p.bigIgn - 1; S.status = undefined; S.knock = 0; S.noCrit = true; hitEnemy(ctx, i, S); S.noCrit = false;
  }
  worldReaction(ctx, x, z, radius, 'fire', fuse.depth);
  if (p?.smoke && smoke.n < 4) { smoke.n++; spawnCloud(ctx, x, z, 3, 4, 'toxicSmoke'); }
}

function canIgnite(ctx: SimCtx, i: number): boolean {
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive || e.volatileT[i] <= 0) return false;
  if (ctx.env?.weather === 'rain' && e.wetT[i] > 0 && e.poisonN[i] < 6) return false;
  return true;
}

registerSpellFx('bileFuse', (ctx, f) => {
  f.power = Math.min(1, f.age / f.life);
  if (f.age + ctx.dt < f.life || f.n[0] === 1) return;
  f.n[0] = 1;
  const e = ctx.enemies;
  const pl = ctx.player;
  const smoke = { n: 0 };
  // seed: every Volatile enemy near the player, then chain through coated neighbours (cap 30)
  const n = queryCircle(ctx, pl.x, pl.z, REACH_ALL, Q);
  QUEUE.length = 0;
  for (let j = 0; j < n; j++) if (canIgnite(ctx, Q[j])) QUEUE.push(Q[j]);
  let done = 0;
  const spread = spreadPower(ctx.mods.chains);
  while (QUEUE.length && done < CHAIN_CAP + Math.floor(10 * spread)) {
    const i = QUEUE.shift()!;
    if (!canIgnite(ctx, i)) continue;
    const x = e.x[i], z = e.z[i];
    ignite(ctx, f, i, smoke);
    done++;
    const m = queryCircle(ctx, x, z, IGN_R + 0.5 + spread, QN);
    for (let j = 0; j < m; j++) if (canIgnite(ctx, QN[j]) && !QUEUE.includes(QN[j])) QUEUE.unshift(QN[j]);
  }
  // oily spots near the player → fire pools
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || o.beh !== 'bileSpot' || o.spellId !== f.spellId || Math.hypot(o.x - pl.x, o.z - pl.z) > REACH_ALL) continue;
    const pool = spawnChildFx(ctx, f, { kind: 'bileFire', x: o.x, y: 0.04, z: o.z, radius: 1 * CAST.area, life: 3 * CAST.dur, dmg: (f.params?.poolDps ?? 12) * 0.25, phase: 1 });
    if (pool) pool.tickT = 0.25;
    worldReaction(ctx, o.x, o.z, 1, 'fire', f.depth);
    ctx.fx.kill(o);
  }
});

registerSpellFx('bileSpot', (ctx, f) => { f.power = envelope(f.age, f.life, 0.2, 0.5); });

registerSpellFx('bileFire', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.4);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.25;
  Object.assign(S, fxSpec(f));
  S.groundOnly = true; S.noCrit = true; S.status = 'burn'; S.statusPower = 6; S.statusDur = 2;
  hitCircle(ctx, f.x, f.z, f.radius, S, null);
});

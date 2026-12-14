// toxicCondensate 맹독 응축핵 (Poison 60 / Gravity 40, SPELL_DATABASE §3.3 #39) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens a condenser at the cursor; the cooldown starts when the
// condenser has fired its core (anchor 'condenser'). Mana MID: a redistributor — it pays off with other poison.
// ALL NUMBERS ARE PLACEHOLDERS.
// CONDENSER r6 for `life` s: pulls enemies (2 m/s, Grounded), deals `dmg` + 1 Poison every 0.5 s inside (combat v3
// standalone floor) and draws world poison clouds from r10 (gale r14) — each
// absorbed cloud stores +10 stacks. At the end it EXTRACTS half of every inside enemy's stacks (4 damage per stack) and
// stores them (rain −20 %; at least 20 stored), then LAUNCHES the compressed core (0.8 s flight) at the densest pack ≥ 8 m
// from it (within 16 m of the player; else 10 m beyond the condenser away from the player). BURST r5: the stored stacks
// are spread evenly over the enemies hit (cap 15 each) and a toxic cloud r4 stays 6 s (world poison cloud).
// F2 (`splitCore`): the core splits into 3 smaller bursts (r3, a third each). F3: the burst cloud is also a mini-well (pull 1 m/s, 4 s).
// fx 'condenser' (anchor): x,z, radius 6, length = cloud draw radius; data[0] = stored stacks. fx 'condensateCore':
//   flies from n[0..1] to x,z over 0.8 s, y offset = arc; data[0] = stacks carried. fx 'condensateWell' (F3): x,z, r4.
// Bursts 'condenseExtract' (r6), 'condensateBurst' (r5 / r3).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { spawnCloud } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const FLY = 0.8;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
const QC = new Int32Array(512);

export const toxicCondensate: SpellBehaviour = {
  kind: 'toxicCondensate',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'condenser', x: t.x, y: 0.3, z: t.z, radius: 6 * Math.sqrt(CAST.area), length: ctx.env?.weather === 'gale' ? 14 : 10, life: (p.life ?? 2.5) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (f) { f.data[0] = 0; f.n[0] = 0; }
  },
};

function launch(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  // extraction
  ctx.events.push({ t: 'burst', kind: 'condenseExtract', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, f.x, f.z, f.radius, QC);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (e.state[QC[j]] === EnemyState.Alive) ids.push(QC[j]);
  let stored = f.data[0];
  for (const i of ids) {
    const take = Math.floor(e.poisonN[i] / 2);
    if (take <= 0) continue;
    e.poisonN[i] -= take; stored += take;
    Object.assign(S, fxSpec(f, 4 * take));
    S.noCrit = true; S.originX = f.x; S.originZ = f.z;
    hitEnemy(ctx, i, S);
  }
  stored = Math.max(p?.minStore ?? 20, Math.round(stored * (ctx.env?.weather === 'rain' ? 0.8 : 1)));
  // target
  const pl = ctx.player;
  let tx = f.x + (f.x - pl.x), tz = f.z + (f.z - pl.z);
  const l = Math.hypot(tx - f.x, tz - f.z) || 1;
  tx = f.x + (tx - f.x) / l * 10; tz = f.z + (tz - f.z) / l * 10;
  for (let k = 0; k < 6; k++) {
    const a = k * 1.05, ox = f.x + Math.sin(a) * 11, oz = f.z + Math.cos(a) * 11;
    if (densestPoint(ctx, ox, oz, 5, 3, DP) <= 0) continue;
    if (Math.hypot(DP.x - f.x, DP.z - f.z) >= 8 && Math.hypot(DP.x - pl.x, DP.z - pl.z) <= 16) { tx = DP.x; tz = DP.z; break; }
  }
  // fifth pass: a boss inside the condenser takes the core itself (a lone big target is the pack)
  for (const i of ids) if (e.flags[i] & EF.Boss) { tx = e.x[i]; tz = e.z[i]; break; }
  if (walkAt(ctx.world, tx, tz) !== Walk.Open) { tx = f.x; tz = f.z; }
  const parts = p?.splitCore ? 3 : 1;
  for (let k = 0; k < parts; k++) {
    let x = tx, z = tz;
    if (parts > 1) { const a = k * Math.PI * 2 / 3; x += Math.sin(a) * 3; z += Math.cos(a) * 3; if (walkAt(ctx.world, x, z) !== Walk.Open) { x = tx; z = tz; } }
    const c = spawnChildFx(ctx, f, { kind: 'condensateCore', x: f.x, y: 1, z: f.z, radius: parts > 1 ? 3 : 5, life: FLY, dmg: 0, phase: 1 });
    if (c) { c.n[0] = f.x; c.n[1] = f.z; c.n[2] = x; c.n[3] = z; c.data[0] = Math.round(stored / parts); }
  }
}

registerSpellFx('condenser', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.2);
  if (f.age + ctx.dt >= f.life) { if (f.n[0] === 0) { f.n[0] = 1; launch(ctx, f); } return; }
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    // fifth pass: the boss is immune to the pull / grounding only — before, the whole condenser skipped it (0 damage)
    if (!(e.flags[i] & EF.Boss)) {
      applyPull(ctx, i, f.x, f.z, 2, 0.15);
      if ((ctx.tick + i) % 15 === 0) applyStatus(ctx, i, 'grounded', 1, 0.5, f.depth);
    }
    // combat v3 standalone floor (2026-12-12): the condenser's own toxic pressure — `dmg` + 1 Poison stack every 0.5 s
    // to every enemy inside — so it has stacks to extract even with no other poison on the field
    if ((ctx.tick + i) % 30 === 0 && (f.dmg ?? 0) > 0) {
      Object.assign(S, fxSpec(f, f.dmg));
      S.status = 'poison'; S.statusPower = 1; S.statusDur = 6; S.noCrit = true; S.originX = f.x; S.originZ = f.z;
      hitEnemy(ctx, i, S);
    }
  }
  // draw world poison clouds
  for (const o of ctx.env.objs) {
    if (!o.alive || o.kind !== 'poisonCloud') continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    if (d > f.length) continue;
    if (d < 1.5 || !o.fx) { f.data[0] += 10; if (o.fx) ctx.fx.kill(o.fx); else o.consumed = 30; continue; }
    const st = Math.min(d, 4 * ctx.dt);
    o.fx.x += (f.x - o.fx.x) / d * st; o.fx.z += (f.z - o.fx.z) / d * st;
  }
});

registerSpellFx('condensateCore', (ctx, c) => {
  const u = Math.min(1, c.age / FLY);
  c.x = c.n[0] + (c.n[2] - c.n[0]) * u; c.z = c.n[1] + (c.n[3] - c.n[1]) * u;
  c.n[Y_OFF] = 1 + 4 * u * (1 - u) * 3;
  c.power = 1;
  if (u < 1 || c.n[4] === 1) return;
  c.n[4] = 1;
  const p = c.params;
  const e = statusColumns(ctx.enemies);
  ctx.events.push({ t: 'burst', kind: 'condensateBurst', x: c.x, y: gy(ctx, c.x, c.z) + 0.5, z: c.z, radius: c.radius, elements: c.elements, power: Math.min(1, c.data[0] / 60) });
  const n = queryCircle(ctx, c.x, c.z, c.radius * Math.sqrt(CAST.area), QC);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (e.state[QC[j]] === EnemyState.Alive) ids.push(QC[j]);
  const each = ids.length ? Math.min(15, Math.max(1, Math.floor(c.data[0] / ids.length))) : 0;
  Object.assign(S, fxSpec(c, c.params?.coreDmg ?? 30));
  S.status = 'poison'; S.statusPower = each; S.statusDur = 6; S.originX = c.x; S.originZ = c.z; S.knock = 1.5;
  for (const i of ids) hitEnemy(ctx, i, S);
  spawnCloud(ctx, c.x, c.z, c.radius > 4 ? 4 : 3, 6, 'toxicSmoke');
  if (p?.well) {
    const w = spawnChildFx(ctx, c, { kind: 'condensateWell', x: c.x, y: 0.1, z: c.z, radius: 4, life: 4, dmg: 0, phase: 1 });
    if (w) w.tickT = 0;
  }
  ctx.fx.kill(c);
});

registerSpellFx('condensateWell', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.4);
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && !(e.flags[i] & EF.Boss)) applyPull(ctx, i, f.x, f.z, 1, 0.15); }
});

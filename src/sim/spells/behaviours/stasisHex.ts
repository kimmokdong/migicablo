// stasisHex 정지의 저주 (Ice 50 / Dark 50, SPELL_DATABASE §3.2 #21) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × POINT (§0.6 index, R: the ice parent is rapid). Mana MID, cooldown long (가끔, `cd` 7 s): a set-up spell —
// it holds a pack for 2.5 s so the rest of the build can pile damage in, then pays it back at once; casting it often
// would keep packs frozen forever.
// ALL NUMBERS ARE PLACEHOLDERS.
// A bubble (r`radius`) opens at the cursor. Every enemy inside enters STASIS for `stasis` s (elite 1.0 s; cold snap
// +0.5 s; dimensional rift ±0.5 s): no movement, no attacks, no contact damage, and it cannot be hurt — every hit it
// takes (any source, DoT ticks too) is STORED raw (combat.ts hitEnemy). The hex itself adds `dmg` per 0.5 s (stored).
// When an enemy's Stasis ends its store is RELEASED as one hit of this spell: stored × `mul` (elite ×1.15) + Curse.
// Bosses are immune: Chill +2 and Curse instead. Enemy bolts inside the bubble stop in place and drop at release.
// Puddles inside freeze (ice world reaction). Not translated: statuses / reactions that other hits would have applied
// during Stasis are dropped, not queued (only the raw damage is stored).
// F2: an enemy killed by its release emits a SHARD NOVA (r2.5, `nova` + Chill). F3: bubble r5, release ×1.5, and
// enemies in r5–7 are slowed 40 % while the bubble lasts.
// fx 'stasisBubble': x,z, radius, phase 1 while holding → 2 released (fades 0.4 s); hitIds = the held enemies.
// Public column enemies.stasis (0..1). Bursts 'stasisRelease' (per enemy, power ∝ stored), 'stasisNova' (r2.5),
// 'stasisOpen' (bubble r).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCircle, queryRing } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

export const stasisHex: SpellBehaviour = {
  kind: 'stasisHex',
  cast(ctx, slot, p, t) {
    const r = (p.radius ?? 4) * CAST.area;
    let dur = (p.stasis ?? 2.5) + (ctx.env?.weather === 'coldSnap' ? 0.5 : 0);
    if (ctx.env?.weather === 'dimensionalRift') dur += (ctx.rng.combat.next() - 0.5);
    const f = spawnSpellFx(ctx, slot, { kind: 'stasisBubble', x: t.x, y: 0.05, z: t.z, radius: r, life: dur + 0.45, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.n[0] = dur; f.tickT = 0.5; f.hitN = 0;
    ctx.events.push({ t: 'burst', kind: 'stasisOpen', x: t.x, y: gy(ctx, t.x, t.z) + 0.5, z: t.z, radius: r, elements: f.elements, power: 1 });
    worldReaction(ctx, t.x, t.z, r, 'ice', 0);
    const e = statusColumns(ctx.enemies);
    const n = queryCircle(ctx, t.x, t.z, r, Q);
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      if (e.flags[i] & EF.Boss) { applyStatus(ctx, i, 'chill', 2, 3, 0); applyStatus(ctx, i, 'curse', 0.15, 3, 0); continue; }
      const d = e.elite[i] > 0 ? Math.min(dur, 1) : dur;
      if (e.stasisT[i] <= 0) e.stasisDmg[i] = 0;
      e.stasisT[i] = Math.max(e.stasisT[i], d);
      if (f.hitN < f.hitIds.length) { f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = 0; f.hitN++; }
      ctx.events.push({ t: 'status', enemy: e.id[i], status: 'stasis', x: e.x[i], y: e.y[i] + 1, z: e.z[i] });
    }
  },
};

function release(ctx: SimCtx, f: FxRt, i: number): void {
  const e = statusColumns(ctx.enemies);
  const p = f.params;
  const stored = e.stasisDmg[i];
  e.stasisDmg[i] = 0; e.stasisT[i] = 0;
  const mul = e.elite[i] > 0 ? 1.15 : (p?.mul ?? 1.3);
  ctx.events.push({ t: 'burst', kind: 'stasisRelease', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 1, elements: f.elements, power: Math.min(1, stored / 200) });
  Object.assign(S, fxSpec(f, stored * mul));
  S.release = true; S.noCrit = true; S.status = 'curse'; S.statusPower = 0.15; S.statusDur = 3;
  const x = e.x[i], z = e.z[i];
  if (stored > 0) hitEnemy(ctx, i, S);
  else applyStatus(ctx, i, 'curse', 0.15, 3, f.depth);
  if (p?.nova && e.state[i] !== EnemyState.Alive) {
    ctx.events.push({ t: 'burst', kind: 'stasisNova', x, y: gy(ctx, x, z) + 0.6, z, radius: 2.5, elements: f.elements, power: 0.8 });
    Object.assign(S, fxSpec(f, p.nova));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3; S.originX = x; S.originZ = z; S.knock = 1.5;
    hitCircle(ctx, x, z, 2.5, S, null);
  }
}

registerSpellFx('stasisBubble', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.4);
  const e = statusColumns(ctx.enemies as EnemyRt);
  const holding = f.phase === 1;
  // stop enemy bolts inside; drop them at the end
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || !o.hostile || o.kind !== 'enemyBolt' || Math.hypot(o.x - f.x, o.z - f.z) > f.radius) continue;
    if (holding) { o.vx = 0; o.vz = 0; o.life = o.age + 0.2; } else ctx.fx.kill(o);
  }
  // 빙결 돔의 균열은 경과 시간 대신 실제로 저장된 피해를 따른다.
  let stored = 0;
  // per-enemy releases (elites end early)
  for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) {
    if (f.hitTimes[k] !== 0) continue;
    const i = resolveEnemy(e, f.hitIds[k], -1);
    if (i < 0 || e.state[i] !== EnemyState.Alive) { f.hitTimes[k] = 1; continue; }
    if (e.stasisT[i] <= ctx.dt + 1e-6 || f.age >= f.n[0]) { f.hitTimes[k] = 1; release(ctx, f, i); }
    else stored += e.stasisDmg[i];
  }
  f.data[0] = stored / (stored + Math.max(1, f.dmg * Math.max(1, f.hitN) * 3));
  if (!holding) return;
  if (f.age >= f.n[0]) { f.phase = 2; return; }
  // hex tick (stored by Stasis)
  f.tickT -= ctx.dt;
  if (f.tickT <= 0) {
    f.tickT += 0.5;
    Object.assign(S, fxSpec(f));
    S.noCrit = true;
    hitCircle(ctx, f.x, f.z, f.radius, S, null);
  }
  // F3: slow ring r5–7
  if (f.params?.ring && (ctx.tick & 7) === 0) {
    const n = queryRing(ctx, f.x, f.z, f.radius, f.radius + 2, Q);
    for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive) applyStatus(ctx, i, 'slow', 0.4, 0.3, f.depth); }
  }
});

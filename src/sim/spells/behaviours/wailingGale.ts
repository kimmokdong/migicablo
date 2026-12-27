// wailingGale 통곡의 바람 (Wind 50 / Dark 50, SPELL_DATABASE §3.3 #42) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index). Mana MID, cooldown short (자주, `cd` 3 s): a panic button that turns a charge
// around; Fear has its own 4 s immunity, so spamming it does not chain-lock a pack.
// ALL NUMBERS ARE PLACEHOLDERS.
// A WAIL cone along the aim (`angle`° × `reach` m; gale +4 m): `dmg` + Curse + FEAR `fear` s (elite 0.5 s; fog +0.5 s;
// bosses immune; re-fear immunity 4 s; status fearT). Terrified enemies flee the player at 70 % speed (enemyAI: they
// steer around walls / edges and never leave walkable ground), do not attack, and take +15 % from Wind. A fleeing enemy
// that runs into another enemy hurts it: `coll` + Stagger (once per enemy per cast). Burning enemies hit trigger the
// generic Wildfire (wind on Burn); clouds in the cone are pushed (wind world reaction).
// F2: 120° × 12 m; Terrified enemies spread a 0.8 s Fear to enemies within 2 m (no chain). F3: a second wail 1.0 s later
// from behind the player (back cone).
// fx 'wailingGale': x,z = origin, dx,dz = cone direction, radius = reach, length = half angle (rad), phase 1 front
//   wail / 3 back wail (F3); data[0] = wail flash 1 → 0. Bursts 'wail' (cone: dx,dz, radius), 'panicCollision' (r0.8).
import { spreadPower } from '../../../data/spellTraits';
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF, resolveEnemy, type EnemyRt } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { queryCircle, queryCone } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, Q, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QW = new Int32Array(512);

export const wailingGale: SpellBehaviour = {
  kind: 'wailingGale',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const reach = (p.reach ?? 10) + (ctx.env?.weather === 'gale' ? 4 : 0);
    const f = spawnSpellFx(ctx, slot, { kind: 'wailingGale', x: pl.x, y: 1, z: pl.z, dx: t.dx, dz: t.dz, radius: reach, length: (p.angle ?? 80) * Math.sqrt(CAST.area) * Math.PI / 360, life: p.back ? 2.6 : 1.6, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.hitN = 0; f.n[0] = 0;
    wail(ctx, f, f.dx, f.dz);
  },
};

function fear(ctx: SimCtx, f: FxRt, i: number, dur: number): boolean {
  const e = statusColumns(ctx.enemies as EnemyRt);
  if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss) || e.fearIcd[i] > 0) return false;
  const d = (e.elite[i] > 0 ? 0.5 : dur) + (ctx.env?.weather === 'fog' ? 0.5 : 0);
  e.fearT[i] = d; e.fearIcd[i] = 4 + d;
  if (f.hitN < f.hitIds.length) { f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = ctx.time; f.hitN++; }
  ctx.events.push({ t: 'status', enemy: e.id[i], status: 'fear', x: e.x[i], y: e.y[i] + 1, z: e.z[i] });
  return true;
}

function wail(ctx: SimCtx, f: FxRt, dx: number, dz: number): void {
  const p = f.params;
  const pl = ctx.player;
  f.data[0] = 1;
  ctx.events.push({ t: 'burst', kind: 'wail', x: pl.x, y: gy(ctx, pl.x, pl.z) + 1, z: pl.z, radius: f.radius, elements: f.elements, power: f.length / Math.PI, dx, dz });
  const n = queryCone(ctx, pl.x, pl.z, dx, dz, Math.cos(f.length), f.radius, QW);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (ctx.enemies.state[QW[j]] === EnemyState.Alive) ids.push(QW[j]);
  Object.assign(S, fxSpec(f));
  S.status = 'curse'; S.statusPower = 0.15; S.statusDur = 4; S.originX = pl.x; S.originZ = pl.z;
  const feared: number[] = [];
  for (const i of ids) {
    hitEnemy(ctx, i, S);
    if (fear(ctx, f, i, p?.fear ?? 1.5)) feared.push(i);
  }
  worldReaction(ctx, pl.x + dx * f.radius / 2, pl.z + dz * f.radius / 2, f.radius / 2, 'wind', f.depth);
  if (p?.spread) {
    const e = ctx.enemies;
    for (const i of feared) {
      const m = queryCircle(ctx, e.x[i], e.z[i], 2 + spreadPower(ctx.mods.chains), Q);
      for (let j = 0; j < m; j++) fear(ctx, f, Q[j], 0.8);
    }
  }
}

registerSpellFx('wailingGale', (ctx, f) => {
  f.power = 1 - f.age / f.life;
  f.data[0] = Math.max(0, f.data[0] - ctx.dt * 3);
  const pl = ctx.player;
  f.x = pl.x; f.z = pl.z;
  if (f.params?.back && f.n[0] === 0 && f.age >= 1) { f.n[0] = 1; f.phase = 3; wail(ctx, f, -f.dx, -f.dz); }
  // panic collisions: a fleeing enemy of this cast running into another
  const e = statusColumns(ctx.enemies as EnemyRt);
  const set = (f.memo ??= new Set()) as Set<number>;
  for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) {
    const i = resolveEnemy(e, f.hitIds[k], -1);
    if (i < 0 || e.fearT[i] <= 0) continue;
    const m = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] + 1, Q);
    for (let j = 0; j < m; j++) {
      const o = Q[j];
      if (o === i || set.has(e.id[o]) || e.fearT[o] > 0 || e.state[o] !== EnemyState.Alive) continue;
      if (Math.hypot(e.x[o] - e.x[i], e.z[o] - e.z[i]) > e.radius[i] + e.radius[o] + 0.1) continue;
      set.add(e.id[o]);
      ctx.events.push({ t: 'burst', kind: 'panicCollision', x: e.x[o], y: e.y[o] + 0.6, z: e.z[o], radius: 0.8, elements: f.elements, power: 0.6 });
      Object.assign(S, fxSpec(f, f.params?.coll ?? 30));
      S.noCrit = true; S.status = 'stagger'; S.statusPower = 1; S.statusDur = 0.4; S.originX = e.x[i]; S.originZ = e.z[i];
      hitEnemy(ctx, o, S);
    }
  }
});

// thunderDiscs 뇌풍 원반 (Lightning 60 / Wind 40, SPELL_DATABASE §3.2 #23) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index, R: the lightning parent is rapid). Mana MID-LOW, cooldown short (자주, `cd`
// 2.5 s): a 1.5 s boomerang throw that is the build's bread-and-butter sweep, replacing the lightning rapid.
// ALL NUMBERS ARE PLACEHOLDERS.
// `discs` storm discs fly out in a fan (±40°) to `out` m (gale +3) at 14 m/s and come back to the player at 16 m/s.
// A disc hits each enemy once per pass (`dmg` + knockback ~1 m). Any two discs of the same throw within 8 m (mana storm
// +30 %) are joined by a moving ARC: `arcDmg` per 0.2 s + Shock to enemies crossing it (w0.8).
// F2: 4 discs; on return they ORBIT the player once at r3 (1 s) — the arcs between them close a ring cage.
// F3 (`splitDisc`): a disc hitting a Shocked enemy SPLITS once: a copy deflected 30° continues outward (copies count for arcs).
// fx 'thunderDisc': projectile (height 1), radius 0.6, phase 0 out / 1 back / 3 orbit; data[0] = throw id (discs with
//   the same data[0] are arced when within data[1] m). Burst 'discSplit' (at the split).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { queryCircle, queryCapsule } from '../../spatial';
import { EF } from '../../enemyStore';
import { fxCanHit } from '../../fx';
import { worldReaction } from '../../environment';
import { CAST, shotAngle, fxSpec, spawnSpellFx, spawnChildFx, rot, V, Q, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const OUT_SPEED = 14, BACK_SPEED = 16, ORBIT_R = 3, ORBIT_T = 1;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
// 같은 보스에 겹치는 전류는 0.2초당 두 줄까지. 원반의 왕복 타격과 다른 적은 그대로 둔다.
const arcBudget = new WeakMap<SimCtx, { tick: number; hits: number }>();
function bossArcAllowed(ctx: SimCtx): boolean {
  let window = arcBudget.get(ctx);
  if (!window) {
    window = { tick: ctx.tick, hits: 0 };
    arcBudget.set(ctx, window);
  }
  if (ctx.tick - window.tick >= Math.round(0.2 / ctx.dt)) {
    window.tick = ctx.tick;
    window.hits = 0;
  }
  return ++window.hits <= 2;
}

export const thunderDiscs: SpellBehaviour = {
  kind: 'thunderDiscs',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const n = (p.discs ?? 3) + CAST.extra;
    let id = -1;
    const out = ((p.out ?? 10) + (ctx.env?.weather === 'gale' ? 3 : 0));
    const arcR = 8 * CAST.area * (ctx.env?.weather === 'manaStorm' ? 1.3 : 1);
    for (let k = 0; k < n; k++) {
      const a = shotAngle(k, (80 * Math.PI / 180));
      rot(t.dx, t.dz, a, V);
      const f = spawnSpellFx(ctx, slot, { kind: 'thunderDisc', x: pl.x + V.x * 0.6, y: 1, z: pl.z + V.z * 0.6, dx: V.x, dz: V.z, radius: 0.6, life: 6, dmg: p.dmg, hitEvery: 0, phase: 0 });
      if (!f) continue;
      if (id < 0) id = f.id;   // throw id = the first disc's fx id (deterministic)
      f.n[11] = CAST.speed; f.data[0] = id; f.data[1] = arcR;
      f.n[0] = out; f.n[1] = 0; f.n[2] = 0; f.tickT = 0.2;
    }
  },
};

function passHits(ctx: SimCtx, f: FxRt): void {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i]) continue;
    if (!fxCanHit(f, e.id[i], ctx.time)) continue;
    const shocked = e.shockT[i] > 0;
    Object.assign(S, fxSpec(f));
    S.knock = 3; S.knockX = f.dx; S.knockZ = f.dz;
    hitEnemy(ctx, i, S);
    // F3: split on a Shocked enemy (once per disc), only while flying out
    if (!f.splitPower && f.params?.splitDisc && shocked && f.n[2] === 0 && f.phase === 0) {
      f.n[2] = 1;
      rot(f.dx, f.dz, 30 * Math.PI / 180, V);
      const c = spawnChildFx(ctx, f, { kind: 'thunderDisc', x: f.x, y: 1, z: f.z, dx: V.x, dz: V.z, radius: f.radius, life: 6, dmg: f.dmg, hitEvery: 0, phase: 0 });
      if (c) {
        c.n[11] = f.n[11]; c.data[0] = f.data[0]; c.data[1] = f.data[1]; c.n[0] = Math.max(2, f.n[0] - f.n[1]); c.n[1] = 0; c.n[2] = 1; c.tickT = 0.2;
        for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) fxCanHit(c, f.hitIds[k], ctx.time);
        ctx.events.push({ t: 'burst', kind: 'discSplit', x: f.x, y: f.y, z: f.z, radius: 1, elements: f.elements, power: 0.7 });
      }
    }
  }
}

registerSpellFx('thunderDisc', (ctx, f) => {
  const pl = ctx.player;
  f.n[Y_OFF] = 1;
  f.power = 1;
  const dt = ctx.dt;
  if (f.phase === 0) {
    const st = OUT_SPEED * (f.n[11] || 1) * dt;
    f.x += f.dx * st; f.z += f.dz * st; f.n[1] += st;
    if (f.n[1] >= f.n[0]) { f.phase = 1; f.hitN = 0; worldReaction(ctx, f.x, f.z, 1.5, 'wind', f.depth); }
  } else if (f.phase === 1) {
    const dx = pl.x - f.x, dz = pl.z - f.z, l = Math.hypot(dx, dz);
    if (l < 1) {
      if (f.params?.orbit) { f.phase = 3; f.n[3] = 0; f.hitN = 0; f.life = f.age + ORBIT_T + 0.05; }
      else { ctx.fx.kill(f); return; }
    } else {
      f.dx = dx / l; f.dz = dz / l;
      const st = Math.min(l, BACK_SPEED * (f.n[11] || 1) * dt);
      f.x += f.dx * st; f.z += f.dz * st;
    }
  } else {
    // F2 orbit: one turn at r3 around the player
    f.n[3] += dt / ORBIT_T;
    const a = Math.atan2(f.dx, f.dz) + f.n[3] * Math.PI * 2;
    f.x = pl.x + Math.sin(a) * ORBIT_R; f.z = pl.z + Math.cos(a) * ORBIT_R;
  }
  passHits(ctx, f);
  // arcs to discs of the same throw (each pair handled by the lower id)
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += 0.2;
  const act = ctx.fx.active;
  for (let k = 0; k < act.length; k++) {
    const o = act[k];
    if (o === f || !o.alive || o.beh !== 'thunderDisc' || o.data[0] !== f.data[0] || o.id < f.id) continue;
    if (Math.hypot(o.x - f.x, o.z - f.z) > f.data[1]) continue;
    Object.assign(S, fxSpec(f, f.params?.arcDmg ?? 12));
    S.noCrit = true; S.chain = true; S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5;
    const n = queryCapsule(ctx, f.x, f.z, o.x, o.z, 0.4 * CAST.area, Q);
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (ctx.enemies.state[i] !== EnemyState.Alive) continue;
      if ((ctx.enemies.flags[i] & EF.Boss) && !bossArcAllowed(ctx)) continue;
      hitEnemy(ctx, i, S);
    }
  }
});

// tidalLock 조석 고정 (Water 50 / Gravity 50, SPELL_DATABASE §3.3 #32) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index). One press opens a tidal field at the cursor for `life` s; the cooldown starts
// when it ends (anchor 'tidalLock'). Mana MID: displacement control whose damage comes from collisions and crests.
// ALL NUMBERS ARE PLACEHOLDERS.
// The field (r`radius`) alternates FLOW (pull toward the centre, `pull` m/s) and EBB (push outward, `push` m/s; elites
// ×0.33, low gravity ×1.5), each `period` s. During Ebb an enemy that runs into another enemy or a wall takes `coll`
// (once per Ebb per enemy). Every Flow → Ebb turn releases a CREST ring at r3: `crest` + Wet (rain +20 %). Floating
// enemies inside are Grounded. Puddles inside are touched by the water world reaction each turn.
// F2: period 1.1 s, r8. F3: when the field ends every enemy inside is LOCKED (Root 1.5 s) and Crushed.
// fx 'tidalLock' (anchor): x,z, radius, phase 0 Flow / 1 Ebb; data[0] = phase progress 0..1, data[1] = turns.
// Bursts 'tidalCrest' (ring r3), 'tidalCollision' (r0.8), 'tidalLock' (r = field, F3 end).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitRing, spawnSpellFx, envelope, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QT = new Int32Array(1024);

export const tidalLock: SpellBehaviour = {
  kind: 'tidalLock',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'tidalLock', x: t.x, y: 0.05, z: t.z, radius: (p.radius ?? 7) * CAST.area, life: (p.life ?? 6) * CAST.dur, dmg: p.coll ?? 30, phase: 0 });
    if (f) { f.n[0] = 0; f.n[1] = 0; f.hitN = 0; }
  },
};

function turn(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  f.data[1]++;
  f.hitN = 0;                      // collisions: once per Ebb
  const amt = (p?.crest ?? 35) * (ctx.env?.weather === 'rain' ? 1.2 : 1);
  ctx.events.push({ t: 'burst', kind: 'tidalCrest', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: 3, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, amt));
  S.status = 'wet'; S.statusPower = 1; S.statusDur = 3; S.originX = f.x; S.originZ = f.z;
  // 밀물에 끌려 물마루 안쪽으로 들어온 적까지 맞도록 폭을 넓힌다.
  hitRing(ctx, f.x, f.z, 1.4, 4.6, 0, 1, -2, S, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'water', f.depth);
}

registerSpellFx('tidalLock', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.3, 0.4);
  const period = p?.period ?? 1.5;
  const ph = Math.floor(f.age / period) % 2;
  f.data[0] = (f.age % period) / period;
  if (ph !== f.phase) { if (ph === 1) turn(ctx, f); f.phase = ph; }
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, QT);
  const lg = ctx.env?.weather === 'lowGravity' ? 1.5 : 1;
  for (let j = 0; j < n; j++) {
    const i = QT[j];
    if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz) || 1;
    const el = e.elite[i] > 0 ? 0.33 : 1;
    if ((e.flags[i] & EF.Floating) && (ctx.tick + i) % 15 === 0) applyStatus(ctx, i, 'grounded', 1, 0.6, f.depth);
    if (f.phase === 0) {
      const s = (p?.pull ?? 3) * el * lg;
      if (d > 0.6) { e.kx[i] = -dx / d * s; e.kz[i] = -dz / d * s; }
    } else {
      const s = (p?.push ?? 4) * el * lg;
      e.kx[i] = dx / d * s; e.kz[i] = dz / d * s;
      // collision: a wall ahead or another enemy touching
      let hit = walkAt(ctx.world, e.x[i] + dx / d * (e.radius[i] + 0.3), e.z[i] + dz / d * (e.radius[i] + 0.3)) !== Walk.Open;
      if (!hit) {
        const m = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] + 0.8, Q2);
        for (let k = 0; k < m && !hit; k++) { const o = Q2[k]; if (o !== i && Math.hypot(e.x[o] - e.x[i], e.z[o] - e.z[i]) < e.radius[i] + e.radius[o]) hit = true; }
      }
      if (hit && d > 1.5) {
        let seen = false;
        for (let k = 0; k < f.hitN && k < f.hitIds.length; k++) if (f.hitIds[k] === e.id[i]) { seen = true; break; }
        if (!seen && f.hitN < f.hitIds.length) {
          f.hitIds[f.hitN] = e.id[i]; f.hitTimes[f.hitN] = ctx.time; f.hitN++;
          ctx.events.push({ t: 'burst', kind: 'tidalCollision', x: e.x[i], y: e.y[i] + 0.6, z: e.z[i], radius: 0.8, elements: f.elements, power: 0.6 });
          Object.assign(S, fxSpec(f));
          S.noCrit = true; S.originX = f.x; S.originZ = f.z;
          hitEnemy(ctx, i, S);
        }
      }
    }
  }
  // F3 lock at the end
  if (p?.lock && f.n[0] === 0 && f.age + ctx.dt >= f.life) {
    f.n[0] = 1;
    ctx.events.push({ t: 'burst', kind: 'tidalLock', x: f.x, y: gy(ctx, f.x, f.z) + 0.2, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
    for (let j = 0; j < n; j++) {
      const i = QT[j];
      if (e.state[i] !== EnemyState.Alive || (e.flags[i] & EF.Boss)) continue;
      e.rootT[i] = Math.max(e.rootT[i], e.elite[i] > 0 ? 0.5 : 1.5);
      applyStatus(ctx, i, 'crush', 1, 3, f.depth);
    }
  }
});

// eventHorizon 사건의 지평선 (Dark 60 / Gravity 40, SPELL_DATABASE §3.1 #9) — CASTING MODEL v2 M5a (2026-12-11).
// Cell: SUSTAINED × POINT (§0.6 index): one press drops a black disc at the cursor; it lives `life` s and drifts 1 m/s
// toward the densest pack near it (anchor 'eventHorizon'; cooldown after). Mana HIGH: it ERASES enemies outright —
// the strongest effect in the batch — and neither parent is rapid. ALL NUMBERS ARE PLACEHOLDERS.
// DILATION (r`dilation`): enemies move 40 % slower (slow bucket; attack speed is not modelled), are pulled 1.5 m/s
// toward the disc (low gravity ×1.5), enemy projectiles bend toward it and are absorbed at the horizon.
// HORIZON (r`horizon`): every 0.5 s non-elites whose (HP + shield) / max HP ≤ the ERASE threshold are erased (killed
// without death effects: a splitter does not split; XP and drops as usual); everything else takes `dmg` + Curse;
// elites take 3 % max HP (cap 120) instead, bosses the tick only. Each erase raises the threshold +1 % (cap +15 %).
// Pullable rubble in the dilation is absorbed; dark world reaction (mana devices overload) on the horizon.
// F1: threshold 35 %, 6 s. F2: on expiry HAWKING RADIATION (r8, `hawking` + Curse). F3: threshold 45 %.
// (§3.1 F3 "support auras disabled": no enemy support auras exist in the sim yet — not translated.)
// fx 'eventHorizon' (anchor): x,z, radius = dilation r, length = horizon r; data[0] = current threshold (0..1),
//   data[1] = erases. Bursts 'horizonErase' (at the erased enemy, radius 1), 'hawkingRadiation' (r8).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyPull, applyStatus, statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { killEnemy } from '../../deaths';
import { CAST, fxSpec, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx, gy } from '../common';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QH = new Int32Array(2048);
const DP = { x: 0, z: 0 };

export const eventHorizon: SpellBehaviour = {
  kind: 'eventHorizon',
  cast(ctx, slot, p, t) {
    const life = ((p.life ?? 6) + (ctx.world.environment.timeOfDay === 'eclipse' ? 2 : 0)) * CAST.dur;
    const f = spawnSpellFx(ctx, slot, { kind: 'eventHorizon', x: t.x, y: 0.1, z: t.z, radius: (p.dilation ?? 8) * CAST.area, length: (p.horizon ?? 2.5) * CAST.area, life, dmg: p.dmg, phase: 1 });
    if (!f) return;
    f.data[0] = p.threshold ?? 0.35; f.data[1] = 0;
    f.n[0] = 0; f.n[1] = t.x; f.n[2] = t.z; f.tickT = 0.5;
  },
};

function hawking(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  ctx.events.push({ t: 'burst', kind: 'hawkingRadiation', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 8, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f, p?.hawking ?? 80));
  S.status = 'curse'; S.statusPower = 0.2; S.statusDur = 4; S.originX = f.x; S.originZ = f.z; S.knock = 3;
  const n = queryCircle(ctx, f.x, f.z, 8, QH);
  for (let j = 0; j < n; j++) if (ctx.enemies.state[QH[j]] === EnemyState.Alive) hitEnemy(ctx, QH[j], S);
}

registerSpellFx('eventHorizon', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  const e = statusColumns(ctx.enemies);
  f.power = envelope(f.age, f.life, 0.3, 0.3);
  if (f.age + dt >= f.life) { if (p?.hawking && f.n[6] === 0) { f.n[6] = 1; hawking(ctx, f); } return; }
  // drift toward the densest pack (re-evaluated every 1 s)
  f.n[0] -= dt;
  if (f.n[0] <= 0) { f.n[0] = 1; if (densestPoint(ctx, f.x, f.z, 14, 6, DP) > 0) { f.n[1] = DP.x; f.n[2] = DP.z; } }
  const dx = f.n[1] - f.x, dz = f.n[2] - f.z, l = Math.hypot(dx, dz);
  if (l > 0.2) { const st = Math.min(l, 1 * dt); f.x += dx / l * st; f.z += dz / l * st; }
  // dilation: slow + pull (every 4th step), projectiles bend and are absorbed
  if ((ctx.tick & 3) === 0) {
    const n = queryCircle(ctx, f.x, f.z, f.radius, QH);
    for (let j = 0; j < n; j++) {
      const i = QH[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      applyStatus(ctx, i, 'slow', 0.4, 0.15, f.depth);
      applyPull(ctx, i, f.x, f.z, 1.5, 0.1);
    }
    const a = ctx.fx.active;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || !o.hostile || o.kind !== 'enemyBolt') continue;
      const ox = f.x - o.x, oz = f.z - o.z, d = Math.hypot(ox, oz);
      if (d > f.radius) continue;
      if (d <= f.length) { ctx.fx.kill(o); continue; }
      const sp = Math.hypot(o.vx, o.vz) || 1;
      o.vx = o.vx * 0.8 + ox / d * sp * 0.2; o.vz = o.vz * 0.8 + oz / d * sp * 0.2;
      const s2 = Math.hypot(o.vx, o.vz) || 1; o.vx *= sp / s2; o.vz *= sp / s2; o.dx = o.vx / sp; o.dz = o.vz / sp;
    }
    // pullable rubble is absorbed
    for (const o of ctx.env.objs) if (o.alive && o.dynamic && o.kind === 'rubble' && Math.hypot(o.x - f.x, o.z - f.z) <= f.radius) { o.alive = false; }
  }
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const n = queryCircle(ctx, f.x, f.z, f.length, QH);
  const maxT = (p?.threshold ?? 0.35) + 0.15;
  for (let j = 0; j < n; j++) {
    const i = QH[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const boss = (e.flags[i] & EF.Boss) !== 0, elite = e.elite[i] > 0;
    if (!boss && !elite && (e.hp[i] + e.shield[i]) / Math.max(1, e.maxHp[i]) <= f.data[0]) {
      ctx.events.push({ t: 'burst', kind: 'horizonErase', x: e.x[i], y: e.y[i] + 1, z: e.z[i], radius: 1, elements: f.elements, power: 1 });
      killEnemy(ctx, i, 'dark', { erased: true });
      f.data[1]++;
      f.data[0] = Math.min(maxT, f.data[0] + 0.01);
      continue;
    }
    // 정예는 처형 면역이므로 일반 타격의 일부를 보장한다. 체력이 높을수록 증가하되 상한은 유지한다.
    Object.assign(S, fxSpec(f, elite && !boss ? Math.min(150, 0.35 * f.dmg + 0.03 * e.maxHp[i]) : f.dmg));
    S.status = 'curse'; S.statusPower = 0.2; S.statusDur = 3; S.noCrit = elite;
    hitEnemy(ctx, i, S);
  }
  worldReaction(ctx, f.x, f.z, f.length, 'dark', f.depth);
  worldReaction(ctx, f.x, f.z, f.length, 'gravity', f.depth);
});

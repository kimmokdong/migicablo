// 독전류 · 첫 시전에 독낭을 만들고 5m 안의 중독된 적들을 움직이는 회로로 연결한다.
// 재시전, 중독 포화, 전하 축적 중 하나로 방전한다. 독립 표적은 자체 축전한다.
// toxicNode.data = [충전율, 연결 여부, 연결 상대의 x, y, z]. 연결은 작은 ID 쪽에만 그린다.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, setStatusSource, statusSourceIndex } from '../../statuses';
import { queryCircle } from '../../spatial';
import { slotSpec, fxSpec, ownedSlot, Y_OFF, chainReset, chainMark, chainVisited, Q, type SpellBehaviour, gy,
  spawnSpellFx, registerSpellFx, capFx } from '../common';
import { resolveEnemy } from '../../enemyStore';
import type { FxRt } from '../../fx';
import type { SpellLevel } from '../../../data/defs';

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QN = new Int32Array(256);

function firstTarget(ctx: SimCtx, dx: number, dz: number, skip: number, cone = true): number {
  const e = statusColumns(ctx.enemies);
  const pl = ctx.player;
  const n = queryCircle(ctx, pl.x, pl.z, 12, Q);
  let best = -1, bs = -Infinity;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (i === skip || e.state[i] !== EnemyState.Alive) continue;
    const ox = e.x[i] - pl.x, oz = e.z[i] - pl.z, d = Math.hypot(ox, oz);
    if (cone && d > 0.5 && (ox * dx + oz * dz) / d < 0.5) continue;
    const s = e.poisonN[i] * 100 - d;
    if (s > bs) { bs = s; best = i; }
  }
  return best;
}

// 첫 감염 타격도 처치했다면 이웃에게 씨앗을 남긴다. 전이는 직접 피해를 주지 않는다.
function spread(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, x: number, z: number, seed = false): void {
  const e = statusColumns(ctx.enemies);
  ctx.events.push({ t: 'burst', kind: 'toxicNova', x, y: gy(ctx, x, z) + 0.8, z, radius: 2.5, elements: slot.def.elements, power: 0.8 });
  const m = queryCircle(ctx, x, z, 2.5, QN);
  const prev = setStatusSource(statusSourceIndex(ctx, slot.id));
  // 기본 중독 전염도 가장 가까운 두 적에게 퍼진다. 이미 중독된 적을 건너뛰면
  // 한 번 처치할 때 네 적에게 번질 수 있으므로 같은 두 자리 안에서만 보충한다.
  let selected = -1;
  for (let count = 0; count < 2; count++) {
    let k = -1, nearest = Infinity;
    for (let j = 0; j < m; j++) {
      const other = QN[j];
      if (e.state[other] !== EnemyState.Alive || other === selected) continue;
      const d = (e.x[other] - x) ** 2 + (e.z[other] - z) ** 2;
      if (d < nearest) { nearest = d; k = other; }
    }
    if (k < 0) break;
    selected = k;
    if (!e.poisonN[k]) applyStatus(ctx, k, 'poison', 3, 6, 1);
    // 첫 감염 타격으로 처치한 경우에만 독낭도 이어받는다.
    if (seed) mark(ctx, slot, p, k);
  }
  setStatusSource(prev);
}

function mark(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, i: number): void {
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive || !e.poisonN[i]) return;
  if (ctx.fx.active.some(o => o.alive && o.kind === 'toxicNode' && o.targetId === e.id[i])) return;
  capFx(ctx, 'toxicNode', slot.id, p.cap ?? 20);
  const f = spawnSpellFx(ctx, slot, { kind: 'toxicNode', x: e.x[i], y: 1.85, z: e.z[i],
    owner: ownedSlot(ctx, slot.id), radius: 0.26, life: p.overload ?? 2.6, dmg: p.dmg, phase: 1 });
  if (f) { f.targetId = e.id[i]; f.targetIdx = i; }
}

registerSpellFx('toxicNode', (ctx, f) => {
  const e = statusColumns(ctx.enemies);
  const i = f.targetIdx = resolveEnemy(e, f.targetId, f.targetIdx);
  const slot = ctx.spells.slots[f.owner];
  if (i < 0 || !e.poisonN[i] || slot?.id !== f.spellId) { ctx.fx.kill(f); return; }
  f.x = e.x[i]; f.z = e.z[i];
  f.n[Y_OFF] = e.y[i] + 1.85 - gy(ctx, f.x, f.z);
  const p = slot.def.levels[slot.level - 1];
  f.data[0] = Math.min(1, Math.max(f.age / f.life, e.poisonN[i] / (p.chargeStacks ?? 8)));
  if (f.data[0] >= 1 && f.age >= 0.25) {
    bolt(ctx, slot, p, i, f);
    ctx.fx.kill(f);
    return;
  }
  f.data[1] = 0;
  let best = 25;
  const n = queryCircle(ctx, f.x, f.z, 5, QN);
  for (let j = 0; j < n; j++) {
    const k = QN[j];
    if (e.id[k] >= f.targetId || !e.poisonN[k] || e.state[k] !== EnemyState.Alive) continue;
    const dist = (e.x[k] - f.x) ** 2 + (e.z[k] - f.z) ** 2;
    if (dist > best) continue;
    best = dist;
    f.data[1] = 1; f.data[2] = e.x[k]; f.data[3] = e.y[k] + 1.85; f.data[4] = e.z[k];
  }
});

function bolt(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, first: number, source?: FxRt): void {
  const e = statusColumns(ctx.enemies);
  const els = slot.def.elements;
  const pl = ctx.player;
  if (e.poisonN[first] <= 0) {
    // SEED: the bolt poisons its target and (combat v3, 2026-12-12) hops on to `seedHops` more enemies ≤ 5 m, seeding
    // each — so the spell makes its own field to chain through on the next cast
    const pts: number[] = [pl.x, 1.2 + gy(ctx, pl.x, pl.z), pl.z];
    chainReset();
    let cur = first;
    for (let k = 0; k <= (p.seedHops ?? 2) && cur >= 0; k++) {
      chainMark(e.id[cur]);
      const x = e.x[cur], z = e.z[cur];
      pts.push(x, e.y[cur] + 1, z);
      ctx.events.push({ t: 'burst', kind: 'toxicSeed', x, y: e.y[cur] + 1, z, radius: 0.8, elements: els, power: 0.6 });
      Object.assign(S, slotSpec(slot, p.dmg * 0.72));
      S.status = 'poison'; S.statusPower = p.seed ?? 3; S.statusDur = 6; S.status2 = 'shock'; S.status2Power = 1; S.status2Dur = 1.5; S.chain = true; S.noCrit = k > 0;
      hitEnemy(ctx, cur, S);
      if (p.spreadOnKill && e.state[cur] !== EnemyState.Alive) spread(ctx, slot, p, x, z, true);
      else mark(ctx, slot, p, cur);
      const m = queryCircle(ctx, x, z, 5, QN);
      let nx = -1, bd = Infinity;
      for (let j = 0; j < m; j++) {
        const o = QN[j];
        if (e.state[o] !== EnemyState.Alive || chainVisited(e.id[o])) continue;
        const d = (e.x[o] - x) ** 2 + (e.z[o] - z) ** 2;
        if (d < bd) { bd = d; nx = o; }
      }
      cur = nx;
    }
    ctx.events.push({ t: 'chain', kind: 'toxicCurrent', points: pts, elements: els, power: 0.6 });
    return;
  }
  const cap = (p.cap ?? 20) + (ctx.env?.weather === 'manaStorm' ? 5 : 0);
  const conv = 3 + (ctx.env?.weather === 'rain' ? 1 : 0);
  chainReset();
  const pts: number[] = source ? [source.x, source.y + 1, source.z] : [pl.x, 1.2 + gy(ctx, pl.x, pl.z), pl.z];
  let cur = first;
  for (let k = 0; k < cap && cur >= 0; k++) {
    chainMark(e.id[cur]);
    const x = e.x[cur], z = e.z[cur];
    pts.push(x, e.y[cur] + 1, z);
    const c = Math.min(conv, e.poisonN[cur]);
    e.poisonN[cur] -= c;
    e.corrodeT[cur] = Math.max(e.corrodeT[cur], 4);
    for (const node of ctx.fx.active) {
      if (node.alive && node.kind === 'toxicNode' && node.targetId === e.id[cur]) ctx.fx.kill(node);
    }
    const conversion = 0.75 + (p.perStack ?? 0.16) * c;
    const amount = p.dmg * conversion;
    Object.assign(S, source ? fxSpec(source, amount) : slotSpec(slot, amount));
    ctx.events.push({ t: 'burst', kind: 'toxicDischarge', x, y: e.y[cur] + 1, z, radius: 1.1, elements: els, power: c / conv });
    S.chain = true; S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.noCrit = k > 0;
    hitEnemy(ctx, cur, S);
    if (p.spreadOnKill && e.state[cur] !== EnemyState.Alive) spread(ctx, slot, p, x, z);
    // next: nearest poisoned, unvisited, within 5 m
    const m = queryCircle(ctx, x, z, 5, QN);
    let nx = -1, bd = Infinity;
    for (let j = 0; j < m; j++) {
      const o = QN[j];
      if (e.state[o] !== EnemyState.Alive || e.poisonN[o] <= 0 || chainVisited(e.id[o])) continue;
      const d = (e.x[o] - x) ** 2 + (e.z[o] - z) ** 2;
      if (d < bd) { bd = d; nx = o; }
    }
    cur = nx;
  }
  if (pts.length >= 6) ctx.events.push({ t: 'chain', kind: 'toxicCurrent', points: pts, elements: els, power: 1 });
}

export const toxicCurrent: SpellBehaviour = {
  kind: 'toxicCurrent',
  cast(ctx, slot, p, t) {
    let a = firstTarget(ctx, t.dx, t.dz, -1);
    if (a < 0) a = firstTarget(ctx, t.dx, t.dz, -1, false);
    if (a < 0) return;
    // 새로 심은 독을 같은 시전의 두 번째 줄기가 곧바로 소모하지 않도록 한다.
    const b = (p.bolts ?? 1) > 1 && ctx.enemies.poisonN[a] > 0 ? firstTarget(ctx, t.dx, t.dz, a) : -1;
    bolt(ctx, slot, p, a);
    if (b >= 0 && ctx.enemies.state[b] === EnemyState.Alive) bolt(ctx, slot, p, b);
  },
};

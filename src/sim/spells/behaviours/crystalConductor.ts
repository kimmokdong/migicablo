// 결정 전도체 — 일반 시전 세 번으로 충전하고 네 번째 창이 멈춘 곳에 탑을 세운다.
// 투사체 data[0]은 전도 결정 표시. 전도망 데이터와 연출 이벤트는 FX_CONTRACT §9 참고.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { ENEMY_TYPES } from '../../../data/enemies';
import { resolveCircle } from '../../worldQuery';
import { hitEnemy, type HitSpec } from '../../combat';
import { EF, ENEMY_CAPACITY } from '../../enemyStore';
import { applyStatus } from '../../statuses';
import { queryCapsule, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { Walk, walkAt } from '../../../world/types';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, capFx, Q, Q2, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const SPEED = 26, RANGE = 12, LINK_R = 9;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const RING = 2.8, BASE = 0.6, MAX_NODES = 6;
const hits = new Uint8Array(ENEMY_CAPACITY);
const resolved = { x: 0, z: 0 };
const PYL: FxRt[] = [];
const NODES: number[] = [];

export const crystalConductor: SpellBehaviour = {
  kind: 'crystalConductor',
  cast(ctx, slot, p, t, echo) {
    const pl = ctx.player;
    const sp = SPEED * CAST.speed;
    const f = spawnSpellFx(ctx, slot, { kind: 'crystalShard', x: pl.x + t.dx * 0.7, y: 1, z: pl.z + t.dz * 0.7, dx: t.dx, dz: t.dz, vx: t.dx * sp, vz: t.dz * sp, radius: 0.3, life: RANGE / sp, dmg: p.dmg, phase: 1 });
    if (!f) return;
    if (!echo) slot.state[0] = (slot.state[0] + 1) % 4;
    f.data[0] = !echo && slot.state[0] === 0 ? 1 : 0;
    f.n[0] = 2.2 * CAST.area;
    f.n[1] = CAST.dur;
  },
};

function collectPylons(ctx: SimCtx, spellId: string): void {
  PYL.length = 0;
  for (const o of ctx.fx.active) {
    if (o.alive && o.beh === 'conductorPylon' && o.spellId === spellId && !o.data[0]) PYL.push(o);
  }
}

function nearest(x: number, z: number, radius: number): FxRt | undefined {
  let best: FxRt | undefined;
  for (const y of PYL) {
    const d = Math.hypot(y.x - x, y.z - z);
    if (d <= radius) { best = y; radius = d; }
  }
  return best;
}

// 탑 밑면 전체가 벽·낭떠러지·고정 장애물을 피해야 한다.
function free(ctx: SimCtx, x: number, z: number): boolean {
  return Math.hypot(x - ctx.player.x, z - ctx.player.z) >= 2 && !nearest(x, z, BASE * 2)
    && !resolveCircle(ctx, x, z, BASE, false, false, resolved);
}

function plant(ctx: SimCtx, f: FxRt): void {
  if (!f.data[0]) return;
  const p = f.params;
  collectPylons(ctx, f.spellId);
  let x = f.x, z = f.z;
  if (nearest(x, z, 3) || !free(ctx, x, z)) {
    // 발사 방향의 직각에서 시작해 144°씩 회전. 막혔으면 중간 각도, 작은 원, 비행 경로 순으로 탐색.
    const start = Math.atan2(f.dz, f.dx) + Math.PI / 2;
    let found = false;
    for (let k = 0; k < 20; k++) {
      const angle = start + (k % 5) * Math.PI * 0.8 + (Math.floor(k / 5) % 2) * Math.PI / 5;
      const r = k < 10 ? RING : RING * 0.6;
      x = f.x + Math.cos(angle) * r; z = f.z + Math.sin(angle) * r;
      if (free(ctx, x, z)) { found = true; break; }
    }
    for (let d = 0; !found && d <= f.length; d += 0.5) {
      x = f.x - f.dx * d; z = f.z - f.dz * d;
      found = free(ctx, x, z);
    }
    if (!found) return;
  }
  const max = (p?.pylons ?? 5) + (ctx.env?.weather === 'manaStorm' ? 2 : 0);
  capFx(ctx, 'conductorPylon', f.spellId, max);
  const life = ((p?.pylonLife ?? 8) + (ctx.env?.weather === 'crystalResonance' ? 4 : 0)) * f.n[1];
  const y = spawnChildFx(ctx, f, { kind: 'conductorPylon', x, y: 0, z, radius: BASE, life, dmg: p?.fence ?? 20, phase: 1 });
  if (!y) return;
  ctx.events.push({ t: 'burst', kind: 'pylonPlant', x, y: gy(ctx, x, z) + 1, z, radius: 3, elements: f.elements, power: 0.4 });
  y.n[0] = 2;
  // the per-spell web fx carries the link list for the renderer
  let web: FxRt | null = null;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'conductorWeb' && o.spellId === f.spellId) web = o;
  if (web) web.life = Math.max(web.life, web.age + life);
  else {
    // 날씨가 바뀌어도 마력 폭풍의 추가 탑 2개와 모든 빙결 노드를 표시할 수 있다.
    const towers = (p?.pylons ?? 5) + 2;
    const links = towers * (towers - 1) / 2 + MAX_NODES + MAX_NODES * (MAX_NODES - 1) / 2;
    spawnChildFx(ctx, f, { kind: 'conductorWeb', x, y: 1.5, z, radius: 0, life, dmg: 0, phase: 1, dataLen: 1 + links * 4 });
  }
}

registerSpellFx('crystalShard', (ctx, f) => {
  if (f.phase === 2) return;
  f.n[Y_OFF] = 1;
  f.length += Math.hypot(f.vx, f.vz) * ctx.dt;
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive || Math.hypot(e.x[i] - f.x, e.z[i] - f.z) > f.radius + e.radius[i]) continue;
    Object.assign(S, fxSpec(f));
    S.status = 'chill'; S.statusPower = 1; S.statusDur = 3;
    // 결정 파열은 최초 충돌을 포함해 대상별 한 번만 적용한다.
    if (!f.data[0]) {
      collectPylons(ctx, f.spellId);
      const tower = nearest(e.x[i], e.z[i], LINK_R);
      if (tower) ctx.events.push({ t: 'chain', kind: 'crystalFeed', elements: f.elements, power: 0.4,
        points: [tower.x, tower.y + 3.4, tower.z, e.x[i], gy(ctx, e.x[i], e.z[i]) + 1, e.z[i]] });
    }
    hitCircle(ctx, f.x, f.z, f.n[0], S, null);
    ctx.events.push({ t: 'burst', kind: 'crystalImpact', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: f.n[0], elements: f.elements, power: 0.4, dx: f.dx, dz: f.dz });
    f.phase = 2; plant(ctx, f); ctx.fx.kill(f); return;
  }
  if (walkAt(ctx.world, f.x, f.z) === Walk.Blocked) { f.phase = 2; f.x -= f.vx * ctx.dt; f.z -= f.vz * ctx.dt; plant(ctx, f); ctx.fx.kill(f); return; }
  if (f.age + ctx.dt >= f.life) { f.phase = 2; plant(ctx, f); ctx.fx.kill(f); }
});

registerSpellFx('conductorPylon', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.15, 0.3);
  f.n[Y_OFF] = 0;
  const e = ctx.enemies;
  // enemy-only obstacle
  const n = queryCircle(ctx, f.x, f.z, f.radius + 1, Q2);
  for (let j = 0; j < n; j++) {
    const i = Q2[j];
    if (e.elite[i] || (e.flags[i] & EF.Boss) || (e.aiState[i] === 2 && ENEMY_TYPES[e.type[i]].role === 'charger')) continue;
    const dx = e.x[i] - f.x, dz = e.z[i] - f.z, d = Math.hypot(dx, dz), rr = f.radius + e.radius[i];
    if (d >= rr || d <= 1e-4) continue;
    const x = f.x + dx / d * rr, z = f.z + dz / d * rr;
    if (!resolveCircle(ctx, x, z, e.radius[i], !!(e.flags[i] & EF.Floating), false, resolved)) {
      e.x[i] = x; e.z[i] = z;
    }
  }
  // F2 shatter on expiry
  if (f.age + ctx.dt >= f.life) {
    if (p?.shatter && f.data[0] === 0) {
      f.data[0] = 1;
      ctx.events.push({ t: 'burst', kind: 'pylonShatter', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 3, elements: f.elements, power: 1 });
      Object.assign(S, fxSpec(f, p.shatter));
      S.originX = f.x; S.originZ = f.z; S.knock = 2;
      const m = queryCircle(ctx, f.x, f.z, 3, Q2);
      hitCircle(ctx, f.x, f.z, 3, S, null);
      for (let j = 0; j < m; j++) { const i = Q2[j]; if (e.state[i] === EnemyState.Alive && !e.elite[i] && !(e.flags[i] & EF.Boss)) applyStatus(ctx, i, 'freeze', 1, 0.8, f.depth); }
    }
    return;
  }
  // pulse every 2 s
  f.n[0] -= ctx.dt;
  if (f.n[0] <= 0) {
    f.n[0] += 2;
    ctx.events.push({ t: 'burst', kind: 'pylonPulse', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: 3, elements: f.elements, power: 0.7 });
    Object.assign(S, fxSpec(f, p?.pulse ?? 35));
    S.status = 'shock'; S.statusPower = 1; S.statusDur = 1.5; S.originX = f.x; S.originZ = f.z;
    hitCircle(ctx, f.x, f.z, 3, S, null);
    worldReaction(ctx, f.x, f.z, 3, 'lightning', f.depth);
  }
});

// 같은 목록에서 표시와 피해를 처리한다. 빙결 노드의 검색 결과(Q2)는 울타리 판정(Q)과 분리한다.
function tether(ctx: SimCtx, web: FxRt, x0: number, z0: number, x1: number, z1: number, hit: boolean): void {
  const data = web.data, k = 1 + 4 * data[0]++;
  data[k] = x0; data[k + 1] = z0; data[k + 2] = x1; data[k + 3] = z1;
  if (!hit) return;
  S.originX = x0; S.originZ = z0;
  const n = queryCapsule(ctx, x0, z0, x1, z1, 0.4, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    // 큰 보스가 한자리에 서서 모든 교차선에 계속 닿는 경우를 제한한다.
    if (hits[i] >= ((ctx.enemies.flags[i] & EF.Boss) ? 1 : 2)) continue;
    hits[i]++;
    hitEnemy(ctx, i, S);
  }
}

registerSpellFx('conductorWeb', (ctx, web) => {
  web.power = 1;
  web.data[0] = 0;
  collectPylons(ctx, web.spellId);
  if (!PYL.length) { ctx.fx.kill(web); return; }
  web.x = PYL[0].x; web.z = PYL[0].z;
  web.tickT -= ctx.dt;
  const hit = web.tickT <= 0;
  if (hit) {
    web.tickT += 0.25; web.n[0] = (web.n[0] + 1) % 2;
    hits.fill(0);
    Object.assign(S, fxSpec(web, web.params?.fence ?? 20));
    S.noCrit = true; S.chain = true;
    if (!web.n[0]) { S.status = 'chill'; S.statusPower = 1 + (ctx.env?.weather === 'coldSnap' ? 1 : 0); S.statusDur = 3; }
  }
  for (let a = 0; a < PYL.length; a++) for (let b = a + 1; b < PYL.length; b++) {
    const A = PYL[a], B = PYL[b];
    if (Math.hypot(A.x - B.x, A.z - B.z) <= LINK_R) tether(ctx, web, A.x, A.z, B.x, B.z, hit);
  }
  const e = ctx.enemies;
  NODES.length = 0;
  const n = queryCircle(ctx, web.x, web.z, 30, Q2);
  for (let j = 0; j < n && NODES.length < MAX_NODES; j++) {
    const i = Q2[j];
    if (e.frozenT[i] <= 0) continue;
    const best = nearest(e.x[i], e.z[i], LINK_R);
    if (!best) continue;
    NODES.push(i);
    tether(ctx, web, best.x, best.z, e.x[i], e.z[i], hit);
  }
  if (web.params?.web) {
    for (let a = 0; a < NODES.length; a++) for (let b = a + 1; b < NODES.length; b++) {
      const A = NODES[a], B = NODES[b];
      if (Math.hypot(e.x[A] - e.x[B], e.z[A] - e.z[B]) <= LINK_R) tether(ctx, web, e.x[A], e.z[A], e.x[B], e.z[B], hit);
    }
  }
});

// stormDeluge 전격 폭우 (fusion Water 30 / Lightning 70) — CASTING MODEL v2 milestone M2 (2026-12-11): sustained × none.
// One press: for `life` s a downpour covers a wide disc (`radius`) around the player — the cell follows the player with
// a short lag (`lag` s; the old thunderstorm cloud-follow) — and the cooldown starts when it ends. Everything inside is
// Wet (every 0.5 s); every `interval` s `bolts` bolt(s) strike a random Wet enemy inside (not struck in the last 1 s
// preferred): dmg + Wet/Shock, then ARC across the conductive sheet (`arc` × dmg) to every Wet enemy ≤ `arcR` m of it
// (max `arcMax`). Every `puddleEvery` s a puddle (r`puddleR`, `puddleLife` s) is left at a random point inside, so the
// rain leaves conductive ground behind. F2: 2 bolts per interval, r10. F3: 7 s, Torrent in the last 1 s (every Wet enemy
// inside takes `torrent` + Shock; 6 puddles on a ring, electrified). This spell never triggers the generic Conductive
// Surge (REACTION_EXCLUSIONS). Weather: 폭우 r+2 / interval −25 %, 열풍 life −25 %, 마력 폭풍 25 % double strike.
// ALL NUMBERS ARE PLACEHOLDERS. (Before M2 it was a storm cell placed on the densest point that drifted; the drift code
// is gone, the strike/arc/torrent code is unchanged.)
// fx 'stormDeluge' (the sustained anchor): x,z = centre (follows the player), y = ground; radius = rain radius;
//   data[0] = bolt flash 0..1, data[1] = torrent 0/1; n[2] puddle timer, n[3] wet timer, n[4] torrent done.
// chain events: kind 'stormBolt' (sky → target), 'stormArc' (struck → wet neighbours). Puddles: the shared `puddle` kind.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus } from '../../statuses';
import { queryCircle } from '../../spatial';
import { Walk, walkAt } from '../../../world/types';
import { spawnPuddle, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

export const stormDeluge: SpellBehaviour = {
  kind: 'stormDeluge',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const w = ctx.env?.weather;
    const r = (p.radius + (w === 'rain' ? 2 : 0)) * CAST.area;
    const life = p.life * CAST.dur * (w === 'heatWave' ? 0.75 : 1);
    const f = spawnSpellFx(ctx, slot, { kind: 'stormDeluge', x: pl.x, y: 0, z: pl.z, radius: r, life, dmg: p.dmg, phase: 1, hitEvery: 0.01 });
    if (!f) return;
    f.n[2] = (p.puddleEvery ?? 1.5) * 0.5; f.n[3] = 0;
    // 범위 증가에 맞춰 낙뢰를 분산 추가한다. 연쇄 거리는 고정해 주변 적의 습윤을 과소비하지 않는다.
    f.n[5] = Math.max(0, CAST.area - 1) * (p.bolts ?? 1);
    f.n[6] = (p.arcMax ?? 6) + CAST.chains;
    // 확장 완성 시 웅덩이 중심은 기본 비구름 안에 두고 웅덩이 자체를 넓힌다.
    f.n[8] = ctx.mods.rules.has('rainCore') ? CAST.area : 1;
    f.tickT = 0.3;
  },
};

// local copies: death rules of other spells may reuse common.H while we loop
const ARC: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const TOR: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };

/** True if enemy id was struck by this cell within the last second (reads the fx hit memory, no mutation). */
function recentlyHit(f: FxRt, id: number, now: number): boolean {
  const n = Math.min(f.hitN, f.hitIds.length);
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) return now - f.hitTimes[k] < 1;
  return false;
}
function remember(f: FxRt, id: number, now: number): void {
  const n = Math.min(f.hitN, f.hitIds.length);
  for (let k = 0; k < n; k++) if (f.hitIds[k] === id) { f.hitTimes[k] = now; return; }
  const s = f.hitN % f.hitIds.length;
  f.hitIds[s] = id; f.hitTimes[s] = now; f.hitN++;
}

function bolt(ctx: SimCtx, f: FxRt): void {
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  if (n === 0) return;
  const start = ctx.rng.combat.int(0, n - 1);
  let pick = -1, fallback = -1;
  for (let jj = 0; jj < n; jj++) {
    const i = Q[(start + jj) % n];
    if (e.state[i] !== EnemyState.Alive || e.wetT[i] <= 0) continue;
    if (fallback < 0) fallback = i;
    if (!recentlyHit(f, e.id[i], ctx.time)) { pick = i; break; }
  }
  if (pick < 0) pick = fallback;
  if (pick < 0) pick = Q[start];
  if (e.state[pick] !== EnemyState.Alive) return;
  const strikes = ctx.env?.weather === 'manaStorm' && ctx.rng.combat.next() < 0.25 ? 2 : 1;
  for (let s2 = 0; s2 < strikes; s2++) strike(ctx, f, pick);
}

function strike(ctx: SimCtx, f: FxRt, i: number): void {
  const e = ctx.enemies;
  if (e.state[i] !== EnemyState.Alive) return;
  const x = e.x[i], z = e.z[i], y = e.y[i] + 1;
  remember(f, e.id[i], ctx.time);
  f.data[0] = 1;
  ctx.events.push({ t: 'chain', kind: 'stormBolt', points: [x, gy(ctx, x, z) + 9, z, x, y, z], elements: f.elements, power: 1 });
  const p = f.params;
  const s = fxSpec(f);
  s.status = 'wet'; s.statusPower = 1; s.statusDur = p?.wet ?? 4;
  s.status2 = 'shock'; s.status2Power = 1; s.status2Dur = 3;
  hitEnemy(ctx, i, s);
  // arcs across the conductive sheet (keeps the parent's depth)
  const arcR = p?.arcR ?? 3, max = f.n[6];
  const m = queryCircle(ctx, x, z, arcR, Q2);
  const pts: number[] = [];
  const s2 = Object.assign(ARC, fxSpec(f, f.dmg * (p?.arc ?? 0.5)));
  s2.chain = true; s2.noCrit = true;
  s2.status = 'shock'; s2.statusPower = 1; s2.statusDur = 3;
  let c = 0;
  for (let j = 0; j < m && c < max; j++) {
    const k = Q2[j];
    if (k === i || e.state[k] !== EnemyState.Alive || e.wetT[k] <= 0) continue;
    pts.push(x, y, z, e.x[k], e.y[k] + 1, e.z[k]);
    hitEnemy(ctx, k, s2);
    c++;
  }
  if (pts.length) ctx.events.push({ t: 'chain', kind: 'stormArc', points: pts, elements: f.elements, power: 0.7 });
  worldReaction(ctx, x, z, 1.5, 'lightning', f.depth);
}

function torrent(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const amt = p?.torrent ?? 0;
  if (amt <= 0) return;
  f.data[1] = 1;
  ctx.events.push({ t: 'burst', kind: 'stormTorrent', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  const s = Object.assign(TOR, fxSpec(f, amt));
  s.status = 'shock'; s.statusPower = 1; s.statusDur = 3;
  for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive && e.wetT[i] > 0) hitEnemy(ctx, i, s); }
  // 6 puddles on a ring, electrified (world reaction at the cell's depth)
  for (let k = 0; k < 6; k++) {
    const a = k * Math.PI / 3 + f.data[0];
    const d = f.radius * 0.6 / f.n[8];
    const px = f.x + Math.sin(a) * d, pz = f.z + Math.cos(a) * d;
    spawnPuddle(ctx, px, pz, 1.5 * Math.sqrt(f.n[8]), 8);
    worldReaction(ctx, px, pz, 0.5, 'lightning', f.depth);
  }
}

registerSpellFx('stormDeluge', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  f.power = envelope(f.age, f.life, 0.4, 0.6);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - dt * 4);
  // follow the player with a short first-order lag (time constant `lag`)
  const pl = ctx.player;
  const k = Math.min(1, dt / Math.max(0.05, p?.lag ?? 0.6));
  f.x += (pl.x - f.x) * k; f.z += (pl.z - f.z) * k;
  // puddles left by the rain (combat stream: positions are gameplay)
  if (p?.puddleEvery) {
    f.n[2] -= dt;
    if (f.n[2] <= 0) {
      f.n[2] += p.puddleEvery;
      const a = ctx.rng.combat.next() * Math.PI * 2, d = Math.sqrt(ctx.rng.combat.next()) * f.radius * 0.85 / f.n[8];
      const px = f.x + Math.sin(a) * d, pz = f.z + Math.cos(a) * d;
      if (walkAt(ctx.world, px, pz) === Walk.Open) spawnPuddle(ctx, px, pz, (p.puddleR ?? 1.5) * Math.sqrt(f.n[8]), p.puddleLife ?? 6);
    }
  }
  // F3 torrent in the last second
  if (f.n[4] === 0 && p?.torrent && f.age >= f.life - 1) { f.n[4] = 1; torrent(ctx, f); }
  // rain: everything inside Wet (every 0.5 s)
  f.n[3] -= dt;
  if (f.n[3] <= 0) {
    f.n[3] += 0.5;
    const e = ctx.enemies;
    const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
    for (let j = 0; j < n; j++) { const i = Q[j]; if (e.state[i] === EnemyState.Alive) applyStatus(ctx, i, 'wet', 1, p?.wet ?? 4, f.depth); }
  }
  // bolts
  f.tickT -= dt;
  if (f.tickT > 0) return;
  f.tickT += (p?.interval ?? 0.4) * (ctx.env?.weather === 'rain' ? 0.75 : 1);
  f.n[7] += f.n[5];
  const nb = (p?.bolts ?? 1) + Math.floor(f.n[7]);
  f.n[7] %= 1;
  for (let b = 0; b < nb; b++) bolt(ctx, f);
});

// [W3] stormDeluge 전격 폭우 (Water 30 / Lightning 70, SPELL_DATABASE §3 #2) — a private storm cell over a cluster.
// Cell on Densest(7), drifts 1 m/s toward the next densest (re-target 1 s). Everything inside becomes Wet; every
// `interval` s `bolts` bolt(s) strike a random Wet enemy inside (not hit in the last 1 s preferred): dmg + Wet/Shock,
// then ARC across the conductive sheet (50 %) to every Wet enemy ≤ 3 m of the struck one (max 6). This spell never
// triggers the generic Conductive Surge (core exclusion). F2: 2 bolts, r8. F3: Torrent in the last 1 s (every Wet
// enemy inside takes `torrent` + Shock; 6 puddles left, electrified). Weather: 폭우 r+2 / interval −25 %, 열풍 life
// −25 %, 마력 폭풍 25 % double strike.
// fx 'stormDeluge': radius = cell radius; data[0] = bolt flash 0..1, data[1] = torrent 0/1; n[0..1] drift target,
//   n[2] retarget timer, n[3] wet timer, n[4] torrent done.
// chain events: kind 'stormBolt' (sky → target), 'stormArc' (struck → wet neighbours).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { spawnPuddle, worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy } from '../common';

export const stormDeluge: SpellBehaviour = {
  kind: 'stormDeluge',
  cast(ctx, slot, p, t) {
    const w = ctx.env?.weather;
    const r = (p.radius + (w === 'rain' ? 2 : 0)) * CAST.area;
    const life = p.life * CAST.dur * (w === 'heatWave' ? 0.75 : 1);
    const f = spawnSpellFx(ctx, slot, { kind: 'stormDeluge', x: t.x, y: 0, z: t.z, radius: r, life, dmg: p.dmg, phase: 1, hitEvery: 0.01 });
    if (!f) return;
    f.n[0] = t.x; f.n[1] = t.z; f.n[2] = 1; f.n[3] = 0;
    f.tickT = 0.3;
  },
};

const DP = { x: 0, z: 0 };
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
  const arcR = p?.arcR ?? 3, max = p?.arcMax ?? 6;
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
    const px = f.x + Math.sin(a) * f.radius * 0.6, pz = f.z + Math.cos(a) * f.radius * 0.6;
    spawnPuddle(ctx, px, pz, 1.5, 8);
    worldReaction(ctx, px, pz, 0.5, 'lightning', f.depth);
  }
}

registerSpellFx('stormDeluge', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  f.power = envelope(f.age, f.life, 0.4, 0.6);
  if (f.data[0] > 0) f.data[0] = Math.max(0, f.data[0] - dt * 4);
  // drift toward the next densest
  f.n[2] -= dt;
  if (f.n[2] <= 0) {
    f.n[2] = 1;
    if (densestPoint(ctx, f.x, f.z, 10, p?.dr ?? 7, DP) > 0) { f.n[0] = DP.x; f.n[1] = DP.z; }
  }
  const dx = f.n[0] - f.x, dz = f.n[1] - f.z; const l = Math.hypot(dx, dz);
  if (l > 0.3) { const st = Math.min(l, (p?.drift ?? 1) * dt); f.x += dx / l * st; f.z += dz / l * st; }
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
  const nb = p?.bolts ?? 1;
  for (let b = 0; b < nb; b++) bolt(ctx, f);
});

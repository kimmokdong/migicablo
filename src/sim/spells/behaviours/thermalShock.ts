// [W3] thermalShock 열충격 (Fire 50 / Ice 50, SPELL_DATABASE §3 #11) — two-phase mark-and-detonate on Densest(5).
// Cold Phase (instant, r`radius`): dmg (Ice) + `chill` Chill + Thermal Mark (`mark` s; 한파 +1 Chill). Heat Phase
// (`delay` s later, same spot; 열풍 +20 %): `heat` dmg (Fire; Burn only on non-marked enemies), then every marked enemy
// inside FRACTURES: `fracture` + hpPct of max HP (elite 2 %, boss 0.5 %; Frozen ×2) + 3 shards (4 m, `shard` dmg,
// Mark). Shards mark what they hit for the next Heat Phase. F2: 2 cycles per cast (second at the then-densest point
// once the first completes). F3: a Fracture on an enemy with ≥ 3 Chill fractures marked neighbours ≤ 3 m (max
// `chainFracture` per cycle). This spell's Fire never triggers the generic Thermal Crack (core exclusion).
// fx 'thermalShock': radius = phase radius; phase 0 = cold (charging), 1 = heat, 2 = done; data[0] = temperature
//   (−1 cold → +1 heat), data[1] = fractures this cycle; n[0] start delay, n[1] cycles left after this one,
//   n[2] chain fractures this cycle, n[3] cold phase done.
// bursts 'thermalCold' / 'thermalHeat' / 'thermalFracture'; chain 'thermalShard' (fracture → shard targets).
// CASTING MODEL v2 M4 (2026-12-11): tap × point at the cursor (no Densest). The Heat phase is delivered by a METEOR
// (fx 'hellfireMeteor', beh 'thermalMeteor', reused from the parked meteor pits): x,z = the cast point, y offset falls
// 14 → 0 m over `delay` s, radius = phase radius; it lands exactly when the Heat phase fires. II-2 `pit`: the landing
// opens a 'meteorPit' (parked meteorPits.ts updater: burning ground, Heat → Combust), at most `maxPits` per spell.
// Heat damage key is `heatDmg` (`heat` is the pit's Heat per tick); rows without `heatDmg` fall back to `heat`.
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns } from '../../statuses';
import { densestPoint, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, spawnChildFx, envelope, Q, Q2, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';
import '../parked/meteorPits';   // M4: registers the 'meteorPit' updater (burning pit + Heat → Combust) used at II-2

const FIRE: ['fire'] = ['fire'];
const ICE: ['ice'] = ['ice'];
const SHARD_R = 4;

export const thermalShock: SpellBehaviour = {
  kind: 'thermalShock',
  cast(ctx, slot, p, t) {
    const f = spawnSpellFx(ctx, slot, { kind: 'thermalShock', x: t.x, y: 0, z: t.z, radius: p.radius * CAST.area, life: p.delay + 0.4, dmg: p.dmg, phase: 0 });
    if (!f) return;
    f.n[0] = 0; f.n[1] = (p.cycles ?? 1) - 1;
    f.data[0] = -1;
    meteor(ctx, f);
  },
};

const FALL_H = 14;
/** The falling meteor that IS the Heat phase (visual + II-2 pit on landing). */
function meteor(ctx: SimCtx, f: FxRt): void {
  const delay = f.params?.delay ?? 0.8;
  const m = spawnChildFx(ctx, f, { kind: 'hellfireMeteor', beh: 'thermalMeteor', x: f.x, y: FALL_H, z: f.z, dx: 0.35, dz: 0.94, radius: f.radius, life: delay + 0.05, dmg: 0, phase: 0 });
  if (m) { m.n[0] = delay; m.n[Y_OFF] = FALL_H; }
}

registerSpellFx('thermalMeteor', (ctx, f) => {
  const delay = f.n[0] || 0.8;
  const u = Math.min(1, f.age / delay);
  f.n[Y_OFF] = FALL_H * (1 - u);
  f.power = 1;
  if (u < 1) return;
  f.phase = 1;
  const p = f.params;
  if (p?.pit) pit(ctx, f, p);
  ctx.fx.kill(f);
});

function pit(ctx: SimCtx, f: FxRt, p: Readonly<Record<string, number>>): void {
  const a = ctx.fx.active;
  for (;;) {
    let n = 0, oldest: FxRt | null = null;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || o.beh !== 'meteorPit' || o.spellId !== f.spellId) continue;
      n++;
      if (!oldest || o.age > oldest.age) oldest = o;
    }
    if (n < (p.maxPits ?? 2) || !oldest) break;
    ctx.fx.kill(oldest);
  }
  const c = spawnChildFx(ctx, f, { kind: 'meteorPit', x: f.x, y: 0.05, z: f.z, radius: (p.pitR ?? 3) * CAST.area, life: (p.pitLife ?? 4) * CAST.dur, dmg: (p.pitDps ?? 16) * 0.5, phase: 1 });
  if (c) c.tickT = 0.25;
}

const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const FR: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DP = { x: 0, z: 0 };
// snapshots (nested hits may reuse the shared common query buffers)
const SNAP = new Int32Array(2048);
const MARKED = new Int32Array(2048);

function cold(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  const cy = gy(ctx, f.x, f.z);
  ctx.events.push({ t: 'burst', kind: 'thermalCold', x: f.x, y: cy + 0.3, z: f.z, radius: f.radius, elements: ICE, power: 1 });
  Object.assign(S, fxSpec(f));
  S.elements = ICE; S.split = undefined;
  S.status = 'chill'; S.statusPower = (p?.chill ?? 3) + (ctx.env?.weather === 'coldSnap' ? 1 : 0); S.statusDur = 3;
  const mark = p?.mark ?? 3;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    hitEnemy(ctx, i, S);
    if (e.state[i] === EnemyState.Alive && e.markT[i] < mark) e.markT[i] = mark;
  }
  worldReaction(ctx, f.x, f.z, f.radius, 'ice', f.depth);
}

function fracture(ctx: SimCtx, f: FxRt, i: number): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  if (e.state[i] !== EnemyState.Alive) return;
  e.markT[i] = 0;
  const boss = (e.flags[i] & EF.Boss) !== 0;
  const pct = boss ? 0.005 : e.elite[i] > 0 ? 0.02 : (p?.hpPct ?? 0.06);
  const frozen = e.frozenT[i] > 0;
  const chill3 = e.chillAmt[i] >= 3 || frozen;
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  ctx.events.push({ t: 'burst', kind: 'thermalFracture', x, y, z, radius: 1.2, elements: f.elements, power: frozen ? 1 : 0.7 });
  Object.assign(FR, fxSpec(f, ((p?.fracture ?? 50) + pct * e.maxHp[i]) * (frozen ? 2 : 1)));
  FR.heavy = true;
  hitEnemy(ctx, i, FR);
  f.data[1]++;
  // 3 shards to the nearest enemies within 4 m; they mark what they hit
  const m = queryCircle(ctx, x, z, SHARD_R, Q2);
  Object.assign(FR, fxSpec(f, p?.shard ?? 15));
  FR.elements = ICE; FR.split = undefined; FR.noCrit = true;
  const pts: number[] = [];
  let c = 0;
  const nShard = p?.shards ?? 3;
  for (let j = 0; j < m && c < nShard; j++) {
    const k = Q2[j];
    if (k === i || e.state[k] !== EnemyState.Alive) continue;
    pts.push(x, y, z, e.x[k], e.y[k] + 1, e.z[k]);
    hitEnemy(ctx, k, FR);
    if (e.state[k] === EnemyState.Alive && e.markT[k] < (p?.mark ?? 3)) e.markT[k] = p?.mark ?? 3;
    c++;
  }
  if (pts.length) ctx.events.push({ t: 'chain', kind: 'thermalShard', points: pts, elements: ICE, power: 0.7 });
  // F3: chain fracture into marked neighbours ≤ 3 m
  const maxChain = p?.chainFracture ?? 0;
  if (maxChain > 0 && chill3 && f.n[2] < maxChain) {
    const m2 = queryCircle(ctx, x, z, 3, Q2);
    for (let j = 0; j < m2 && f.n[2] < maxChain; j++) {
      const k = Q2[j];
      if (k === i || e.state[k] !== EnemyState.Alive || e.markT[k] <= 0) continue;
      f.n[2]++;
      fracture(ctx, f, k);
      break;   // recursion continues the chain from the new target (Q2 is reused by it)
    }
  }
}

function heat(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  const cy = gy(ctx, f.x, f.z);
  ctx.events.push({ t: 'burst', kind: 'thermalHeat', x: f.x, y: cy + 0.4, z: f.z, radius: f.radius, elements: FIRE, power: 1 });
  const amt = (p?.heatDmg ?? p?.heat ?? 25) * (ctx.env?.weather === 'heatWave' ? 1.2 : 1);
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  SNAP.set(Q.subarray(0, n));
  // first pass: heat damage (Burn only on non-marked); remember marked ones
  let w = 0;
  for (let j = 0; j < n; j++) {
    const i = SNAP[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    const marked = e.markT[i] > 0;
    Object.assign(S, fxSpec(f, amt));
    S.elements = FIRE; S.split = undefined;
    if (!marked) { S.status = 'burn'; S.statusPower = 4; S.statusDur = 3; }
    hitEnemy(ctx, i, S);
    if (marked) MARKED[w++] = i;
  }
  // second pass: fractures
  f.n[2] = 0;
  for (let j = 0; j < w; j++) fracture(ctx, f, MARKED[j]);
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth);
}

registerSpellFx('thermalShock', (ctx, f) => {
  const p = f.params;
  const dt = ctx.dt;
  if (f.n[0] > 0) { f.n[0] -= dt; f.age = 0; f.power = 0; return; }   // waiting for the second cycle
  const delay = p?.delay ?? 0.8;
  if (f.n[3] === 0) { f.n[3] = 1; cold(ctx, f); }
  f.data[0] = Math.min(1, -1 + 2 * f.age / delay);
  f.power = envelope(f.age, f.life, 0.05, 0.3);
  if (f.phase === 0 && f.age >= delay) {
    f.phase = 1;
    heat(ctx, f);
    // F2: next cycle at the then-densest point
    if (f.n[1] > 0 && densestPoint(ctx, f.x, f.z, 12, p?.dr ?? 5, DP) > 0) {
      const c = spawnChildFx(ctx, f, { kind: 'thermalShock', x: DP.x, y: 0, z: DP.z, radius: f.radius, life: f.life, dmg: f.dmg, phase: 0 });
      if (c) { c.n[0] = 0.3; c.n[1] = f.n[1] - 1; c.data[0] = -1; meteor(ctx, c); }
    }
  }
  if (f.phase === 1 && f.age >= delay + 0.3) f.phase = 2;
});

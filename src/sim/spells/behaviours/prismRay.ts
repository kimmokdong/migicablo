// [W3] prismRay 프리즘 광선 — CASTING MODEL v2 (2026-12-11): channel × direction.
// While the button is held a continuous beam (chest height) runs from the player toward the aim; its direction follows
// the aim with a turn-rate cap (`turn` rad/s). Every `tick` s everything on the beam (capsule, half-width = width/2,
// length `reach` × weather beamLength) takes `dmg` + Purge (Light ×2 vs shields in combat). Light world reactions along
// the line every 0.1 s. Lv2 wider · Lv3 longer · Lv4 Refraction: the first enemy the beam hits (nearest along it) splits
// it into two sub-beams ±30°, 8 m, 50 % (also on a crystal / frozen puddle it touches) · Lv5 Twin beams at ±`twin` rad
// around the aim (two fx, both steered). Kill rules kept: light resonance refraction ray (death rule).
// Ends when released / out of mana (fade 0.15 s, phase 2) or when not steered for > 1 step (slot gone, player dead).
// fx 'prismRay': x,z = player; dx,dz = current beam direction; length; radius = half-width; phase 1 active, 2 ending.
//   data[3..4] refraction point x,z, data[5] = 1 while a refraction is active this tick (sub-beams at beam yaw ±30°, 8 m),
//   data[6] = twin offset (rad, 0 for a single beam). n[0] target yaw, n[1] tick timer, n[14] last steer tick.
// fx 'prismShard': homing shard (targetId), radius 0.3, hits once (kept for the death rule; no level spawns it now).
import type { SimCtx, SpellSlotRt } from '../../ctx';
import { type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { RESONANCE } from '../../../data/environment';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy, type HitSpec } from '../../combat';
import { registerDeathRule } from '../../statuses';
import { nearestEnemy, queryCapsule, queryCircle } from '../../spatial';
import { resonanceFactor, weatherMul, worldReactionLine } from '../../environment';
import { CAST, CHANNEL_OUT, fxSpec, spawnSpellFx, envelope, channelReleased, steered, type SpellBehaviour, registerSpellFx, Y_OFF } from '../common';

const REFRACT_ANG = Math.PI / 6, REFRACT_LEN = 8, REFRACT_MUL = 0.5;
const SHARD_RANGE = 8, SHARD_SPEED = 14;
const RES_RAY = RESONANCE.light.killRefract;
const Q = new Int32Array(2048);
const QD = new Int32Array(256);
const RS: HitSpec = { amount: 0, elements: ['light'], spellId: 'prismRay', slot: -1, purge: true, noCrit: true };

function wrap(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

export const prismRay: SpellBehaviour = {
  kind: 'prismRay',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const aim = Math.atan2(t.dx, t.dz);
    const len = (p.reach ?? 12) * Math.sqrt(CAST.area) * weatherMul(ctx, 'beamLength');
    // M3 sanctumPrisms: `prism` = half-spread (rad) of `beams` beams fanning out of a prism `prismAt` m ahead
    const nb = p.prism ? Math.max(2, p.beams ?? 3) : 0;
    const offs = nb ? Array.from({ length: nb }, (_, k) => -p.prism + (2 * p.prism * k) / (nb - 1)) : p.twin ? [-p.twin, p.twin] : [0];
    // 조준선은 보존하고 추가 광선을 기존 줄기 사이와 양옆에 배치한다.
    const base = offs.length;
    for (let i = 0; i < CAST.extra; i++) {
      const side = CAST.side * (i % 2 ? -1 : 1);
      if (base === 1) offs.push(side * (1 + Math.floor(i / 2)) * 0.12);
      else if (i < base - 1) {
        const k = side > 0 ? Math.floor((base - 1) / 2) + Math.floor(i / 2) : Math.ceil((base - 1) / 2) - 1 - Math.floor(i / 2);
        offs.push((offs[k] + offs[k + 1]) / 2);
      } else offs.push(side * (offs[base - 1] + 0.12 * (1 + Math.floor((i - base + 1) / 2))));
    }
    for (const off of offs) {
      const a = aim + off;
      const f = spawnSpellFx(ctx, slot, {
        kind: 'prismRay', x: pl.x, y: 1.3, z: pl.z, dx: Math.sin(a), dz: Math.cos(a), radius: (p.width ?? 0.8) * 0.5 * CAST.area,
        length: len, life: Infinity, dmg: p.dmg, phase: 1,
      });
      if (!f) continue;
      f.n[0] = a; f.n[1] = 0; f.data[6] = off;
      if (off === offs[0]) f.n[3] = 1;
      steered(ctx, f);
      CHANNEL_OUT.push(f);
      if (p.prismAt && off === offs[0]) {          // one prism node per cast (follows the first beam, which owns the stalk)
        f.n[2] = 1;
        const node = spawnSpellFx(ctx, slot, { kind: 'sanctumPrism', x: pl.x, y: 1.3, z: pl.z, radius: 0.5, life: Infinity, dmg: 0, phase: 1 });
        if (node) { node.targetId = f.id; node.n[Y_OFF] = 1.3; }
      }
    }
  },
  steer(_ctx, _slot, f, t) {
    f.n[0] = Math.atan2(t.dx, t.dz) + f.data[6];
  },
};

function crystalTouched(ctx: SimCtx, x0: number, z0: number, x1: number, z1: number, r: number, out: { x: number; z: number }): boolean {
  const objs = ctx.env?.objs;
  if (!objs) return false;
  const vx = x1 - x0, vz = z1 - z0, l2 = vx * vx + vz * vz;
  for (let k = 0; k < objs.length; k++) {
    const o = objs[k];
    if (!o.alive || o.consumed > 0 || (o.kind !== 'crystal' && o.stateKind !== 'puddleFreeze')) continue;
    let u = l2 > 0 ? ((o.x - x0) * vx + (o.z - z0) * vz) / l2 : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
    const dx = o.x - (x0 + vx * u), dz = o.z - (z0 + vz * u), rr = r + o.r;
    if (dx * dx + dz * dz <= rr * rr) { out.x = o.x; out.z = o.z; return true; }
  }
  return false;
}

const CP = { x: 0, z: 0 };

function refract(ctx: SimCtx, f: FxRt, x: number, z: number): void {
  f.data[3] = x; f.data[4] = z; f.data[5] = 1;
  const base = Math.atan2(f.dx, f.dz);
  const s = fxSpec(f, f.dmg * REFRACT_MUL);
  s.purge = true; s.status = 'purge'; s.originX = x; s.originZ = z; s.noCrit = true;
  const e = ctx.enemies;
  for (let k = -1; k <= 1; k += 2) {
    const a = base + k * REFRACT_ANG;
    const dx = Math.sin(a), dz = Math.cos(a);
    const n = queryCapsule(ctx, x + dx * 0.3, z + dz * 0.3, x + dx * REFRACT_LEN, z + dz * REFRACT_LEN, f.radius, Q);
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
    if ((ctx.tick + f.id) % 6 === 0) worldReactionLine(ctx, x, z, x + dx * REFRACT_LEN, z + dz * REFRACT_LEN, f.radius, 'light', f.depth);
  }
}

registerSpellFx('prismRay', (ctx, f) => {
  const pl = ctx.player;
  const p = f.params;
  f.x = pl.x; f.z = pl.z;
  if (p?.prismAt) {
    // M3 sanctumPrisms: the beam starts at the prism `prismAt` m ahead along the CENTRE direction (yaw − own offset)
    const c = Math.atan2(f.dx, f.dz) - f.data[6];
    f.x += Math.sin(c) * p.prismAt; f.z += Math.cos(c) * p.prismAt;
  }
  f.n[Y_OFF] = 1.3;
  f.power = envelope(f.age, f.life, 0.05, 0.15);
  if (channelReleased(ctx, f)) return;
  // turn toward the aim with a rate cap
  const cur = Math.atan2(f.dx, f.dz);
  const diff = wrap(f.n[0] - cur);
  const maxTurn = (p?.turn ?? 5) * ctx.dt;
  const a = cur + Math.max(-maxTurn, Math.min(maxTurn, diff));
  f.dx = Math.sin(a); f.dz = Math.cos(a);
  f.n[1] -= ctx.dt;
  if (f.n[1] > 0) return;
  f.n[1] += p?.tick ?? 0.1;
  if (f.n[3]) f.volley?.clear();
  const e = ctx.enemies;
  const x0 = f.x + f.dx * 0.4, z0 = f.z + f.dz * 0.4, x1 = f.x + f.dx * f.length, z1 = f.z + f.dz * f.length;
  const n = queryCapsule(ctx, x0, z0, x1, z1, f.radius, Q);
  f.data[5] = 0;
  let rx = NaN, rz = NaN, best = Infinity;
  if (n > 0) {
    const s = fxSpec(f);
    s.purge = true; s.status = 'purge'; s.noCrit = true;
    for (let j = 0; j < n; j++) {
      const i = Q[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      if (p?.refract) {
        const d = (e.x[i] - f.x) * f.dx + (e.z[i] - f.z) * f.dz;
        if (d < best) { best = d; rx = e.x[i]; rz = e.z[i]; }
      }
      hitEnemy(ctx, i, s);
    }
  }
  if (p?.refract) {
    if (!Number.isNaN(rx)) refract(ctx, f, rx, rz);
    else if (crystalTouched(ctx, x0, z0, x1, z1, f.radius, CP)) refract(ctx, f, CP.x, CP.z);
  }
  worldReactionLine(ctx, x0, z0, x1, z1, f.radius, 'light', f.depth);
  // M3 sanctumPrisms: the stalk player → prism (owned by the first beam, n[2] = 1) burns too
  if (p?.prismAt && f.n[2] === 1) {
    const m = queryCapsule(ctx, pl.x, pl.z, f.x, f.z, f.radius * 1.5, Q);
    const s = fxSpec(f);
    s.purge = true; s.status = 'purge'; s.noCrit = true;
    for (let j = 0; j < m; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
  }
});

/** M3 sanctumPrisms: the prism node (visual) sits where the beams fan out; it dies with its beam. */
registerSpellFx('sanctumPrism', (ctx, f) => {
  const a = ctx.fx.active;
  let beam: FxRt | null = null;
  for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].id === f.targetId) { beam = a[k]; break; }
  if (!beam || beam.phase === 2) { ctx.fx.kill(f); return; }
  const c = Math.atan2(beam.dx, beam.dz) - beam.data[6];
  f.dx = Math.sin(c); f.dz = Math.cos(c);
  f.x = beam.x; f.z = beam.z;
  f.n[Y_OFF] = 1.3;
  f.power = beam.power;
});

// ---- death rule: Lv5-era prism shards (params.shards, unused by v2 levels), light-resonance refraction ray
function slotOf(ctx: SimCtx): { slot: SpellSlotRt; idx: number } | null {
  const slots = ctx.spells.slots;
  for (let k = 0; k < slots.length; k++) if (slots[k].id === 'prismRay') return { slot: slots[k], idx: k };
  return null;
}

registerDeathRule('prismRay', (ctx, i, cause, params, depth) => {
  if (cause !== 'kill' || depth >= 2) return;
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const so = slotOf(ctx);
  if (!so) return;
  if (params.shards) {
    const n = queryCircle(ctx, x, z, SHARD_RANGE, QD);
    let made = 0;
    for (let j = 0; j < n && made < params.shards; j++) {
      const k = QD[j];
      if (k === i || e.state[k] !== EnemyState.Alive) continue;
      const f = spawnSpellFx(ctx, so.slot, {
        kind: 'prismShard', x, y: 1.2, z, radius: 0.3, life: 1.2, dmg: 10, owner: so.idx, depth,
      });
      if (!f) break;
      f.targetId = e.id[k]; f.targetIdx = k;
      made++;
    }
  }
  const resonance = resonanceFactor(ctx, 'light');
  if (resonance > 0) {
    // 처치 굴절광은 평소 광선 위력의 50%, 공명 수정 강화 중에는 100%.
    const pl = ctx.player;
    let dx = x - pl.x, dz = z - pl.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const x1 = x + dx * RES_RAY, z1 = z + dz * RES_RAY;
    ctx.events.push({ t: 'chain', kind: 'prismRefract', points: [x, e.y[i] + 1.3, z, x1, e.y[i] + 1.3, z1], elements: so.slot.def.elements, power: 0.6 });
    const n = queryCapsule(ctx, x, z, x1, z1, 0.4, QD);
    RS.amount = params.dmg * RESONANCE.light.refractFrac * resonance; RS.slot = so.idx; RS.depth = depth;
    for (let j = 0; j < n; j++) if (QD[j] !== i && e.state[QD[j]] === EnemyState.Alive) hitEnemy(ctx, QD[j], RS);
  }
});

registerSpellFx('prismShard', (ctx, f) => {
  const e = ctx.enemies;
  let i = f.targetId >= 0 ? resolveEnemy(e, f.targetId, f.targetIdx) : -1;
  if (i < 0) {
    i = nearestEnemy(ctx, f.x, f.z, SHARD_RANGE);
    if (i < 0) { ctx.fx.kill(f); return; }
    f.targetId = e.id[i];
  }
  f.targetIdx = i;
  const dx = e.x[i] - f.x, dz = e.z[i] - f.z, l = Math.hypot(dx, dz);
  const st = SHARD_SPEED * ctx.dt;
  f.power = 1;
  if (l <= st + e.radius[i] * 0.6) {
    if (e.state[i] === EnemyState.Alive) {
      const s = fxSpec(f);
      s.purge = true; s.status = 'purge'; s.noCrit = true;
      hitEnemy(ctx, i, s);
    }
    ctx.fx.kill(f);
    return;
  }
  f.dx = dx / l; f.dz = dz / l;
  f.x += f.dx * st; f.z += f.dz * st;
  f.n[Y_OFF] = 1.2;
});

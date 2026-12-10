// [W3] stoneSpires 대지 송곳 — SPELL_DATABASE §1.7. Lines of `circle` eruptions toward Aim (Nearest ≤ 10 m), spacing 1.2 m
// from 1.5 m, one every 0.06 s; [G], heavy (Shatter), Stagger; each enemy hit once per line (per pass).
// Lv1 one line of 6 · Lv2 2 lines at ±20° (7 each) · Lv3 the last spire of each line stays as a pillar (r0.8, 4 s,
// blocks enemies, breaks after 3 enemy contacts; max 6 alive) · Lv4 3 lines (−25°, 0°, +25°); Aftershock: 0.5 s after a
// line completes it erupts again at 50 % · Lv5 every 4th cast a radial star of 8 lines (10 m) around the player;
// expiring pillars explode (r2.5, 30 abs, Stagger). Earth resonance: pillars last 2× and explode for 30 (boosted 60) r2.
// Weather lowGravity: earthDamage ×0.85.
// fx 'stoneSpire': one spire. phase 0 pending (erupts at age ≥ data[0] = delay), 1 erupting (0.3 s spike), 3 aftershock
//   re-eruption. data[1] = index in line, data[2] = 1 if last spire. n[0] = line leader fx id (holds the line's hit
//   memory as a per-enemy pass bitmask: 1 first pass, 2 aftershock), n[1] = aftershock time (age), n[2] = leader idx hint.
// fx 'stonePillar': obstacle, radius 0.8; data[0] = contacts so far (breaks at 3).
import type { SimCtx } from '../../ctx';
import { FX_HIT_MEMORY, type FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { isVoid } from '../../worldQuery';
import { queryCircle } from '../../spatial';
import { RESONANCE } from '../../../data/environment';
import { resonanceFactor, weatherMul, worldReaction } from '../../environment';
import { CAST, fxSpec, rot, spawnSpellFx, spawnChildFx, envelope, V, type SpellBehaviour, registerSpellFx } from '../common';

const ERUPT_T = 0.3;
const PILLAR_R = 0.8, PILLAR_MAX = 6, PILLAR_HITS = 3, PILLAR_BLAST_R = 2.5, RES_BLAST_R = 2;
const STAR_LINES = 8, STAR_LEN = 10;
const Q = new Int32Array(2048);

function markBits(f: FxRt, id: number, bit: number): number {
  const n = f.hitN < FX_HIT_MEMORY ? f.hitN : FX_HIT_MEMORY;
  for (let k = 0; k < n; k++) {
    if (f.hitIds[k] === id) { const b = f.hitTimes[k] | 0; f.hitTimes[k] = b | bit; return b; }
  }
  const s = f.hitN % FX_HIT_MEMORY;
  f.hitIds[s] = id; f.hitTimes[s] = bit; f.hitN++;
  return 0;
}

export const stoneSpires: SpellBehaviour = {
  kind: 'stoneSpires',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const star = !!p.starEvery && (slot.castCount + 1) % p.starEvery === 0;
    const lines = star ? STAR_LINES : (p.lines ?? 1) + CAST.extra;
    const spacing = p.spacing ?? 1.2, start = p.start ?? 1.5;
    const count = star ? Math.floor((STAR_LEN - start) / spacing) + 1 : (p.count ?? 6);
    const r = (p.radius ?? 1) * CAST.area;
    const fan = p.fan ?? 0;
    const dmg = p.dmg * weatherMul(ctx, 'earthDamage');
    for (let L = 0; L < lines; L++) {
      let a: number;
      if (star) a = L * (Math.PI * 2 / STAR_LINES);
      else if (lines === 2) a = L === 0 ? -fan : fan;
      else a = (L - (lines - 1) / 2) * fan;
      rot(t.dx, t.dz, a, V);
      const dx = V.x, dz = V.z;
      let leader: FxRt | null = null;
      let leaderIdx = -1;
      for (let k = 0; k < count; k++) {
        const d = start + k * spacing;
        const x = pl.x + dx * d, z = pl.z + dz * d;
        if (isVoid(ctx, x, z)) break;
        const delay = k * (p.delay ?? 0.06);
        const last = k === count - 1 || isVoid(ctx, pl.x + dx * (d + spacing), pl.z + dz * (d + spacing));
        // the line is done at the last spire's delay; aftershock 0.5 s later
        const lineEnd = (count - 1) * (p.delay ?? 0.06);
        const after = p.aftershock ? lineEnd + 0.5 : 0;
        const f = spawnSpellFx(ctx, slot, {
          kind: 'stoneSpire', x, y: 0, z, dx, dz, radius: r, life: Math.max(k === 0 ? lineEnd : delay, after) + ERUPT_T + 0.05, dmg, phase: 0,
        });
        if (!f) break;
        f.data[0] = delay; f.data[1] = k; f.data[2] = last ? 1 : 0;
        if (!leader) { leader = f; leaderIdx = ctx.fx.active.length - 1; }
        f.n[0] = leader.id; f.n[2] = leaderIdx; f.n[1] = after;
        if (last) break;
      }
    }
  },
};

function leaderOf(ctx: SimCtx, f: FxRt): FxRt {
  const a = ctx.fx.active;
  const id = f.n[0], h = f.n[2] | 0;
  if (h >= 0 && h < a.length && a[h].id === id) return a[h];
  for (let k = 0; k < a.length; k++) if (a[k].id === id) { f.n[2] = k; return a[k]; }
  return f;                                     // leader gone (should not happen: it outlives the line) → own memory
}

function erupt(ctx: SimCtx, f: FxRt, bit: number, mul: number): void {
  const lead = leaderOf(ctx, f);
  const s = fxSpec(f, f.dmg * mul);
  s.status = 'stagger'; s.statusPower = 1; s.statusDur = 0.4; s.heavy = true; s.knock = 2;
  s.originX = f.x - f.dx; s.originZ = f.z - f.dz;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (markBits(lead, e.id[i], bit) & bit) continue;
    hitEnemy(ctx, i, s);
  }
  worldReaction(ctx, f.x, f.z, f.radius, 'earth', f.depth, true);
}

function spawnPillar(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  if (!p?.pillar) return;
  // max 6 alive per spell: retire the oldest
  const a = ctx.fx.active;
  let alive = 0, oldest: FxRt | null = null;
  for (let k = 0; k < a.length; k++) {
    const o = a[k];
    if (!o.alive || o.kind !== 'stonePillar' || o.spellId !== f.spellId) continue;
    alive++;
    if (!oldest || o.age > oldest.age) oldest = o;
  }
  if (alive >= PILLAR_MAX && oldest) pillarExpire(ctx, oldest);
  const life = p.pillar * CAST.dur * (resonanceFactor(ctx, 'earth') > 0 ? 2 : 1);
  const c = spawnChildFx(ctx, f, { kind: 'stonePillar', x: f.x, y: 0, z: f.z, dx: f.dx, dz: f.dz, radius: PILLAR_R, life, dmg: p.pillarBlast ?? 0 });
  if (c) c.data[0] = 0;
}

/** Pillar end: Lv5 explosion (r2.5, Stagger) and/or earth-resonance explosion (r2, 30/60). */
function pillarExpire(ctx: SimCtx, f: FxRt): void {
  if (!f.alive) return;
  const rf = resonanceFactor(ctx, 'earth');
  let dmg = 0, r = 0;
  if (f.dmg > 0) { dmg = f.dmg; r = PILLAR_BLAST_R; }
  if (rf > 0) {
    const rd = rf >= 2 ? RESONANCE.earth.boostedBlast : RESONANCE.earth.obstacleBlast;
    if (rd > dmg) dmg = rd;
    if (r === 0) r = RES_BLAST_R;
  }
  if (dmg > 0) {
    ctx.events.push({ t: 'burst', kind: 'pillarBlast', x: f.x, y: f.y + 0.6, z: f.z, radius: r, elements: f.elements, power: 1 });
    const s = fxSpec(f, dmg);
    s.noCrit = true; s.heavy = true; s.status = 'stagger'; s.statusPower = 1; s.statusDur = 0.4; s.knock = 3; s.originX = f.x; s.originZ = f.z;
    const e = ctx.enemies;
    const n = queryCircle(ctx, f.x, f.z, r, Q);
    for (let j = 0; j < n; j++) if (e.state[Q[j]] === EnemyState.Alive) hitEnemy(ctx, Q[j], s);
  }
  ctx.fx.kill(f);
}

registerSpellFx('stoneSpire', (ctx, f) => {
  const delay = f.data[0];
  if (f.phase === 0) {
    f.power = 0.25;
    if (f.age < delay) return;
    f.phase = 1;
    erupt(ctx, f, 1, 1);
    if (f.data[2]) spawnPillar(ctx, f);
  }
  if (f.phase === 1 && f.n[1] > 0 && f.age >= f.n[1]) {
    f.phase = 3;
    erupt(ctx, f, 2, f.params?.aftershock ?? 0.5);
  }
  const t = f.phase === 3 ? f.age - f.n[1] : f.age - delay;
  // between the eruption and the aftershock (or while the leader waits for its line) the spire is a faint stub
  f.power = t > ERUPT_T + 0.05 ? 0.15 : envelope(t, ERUPT_T + 0.05, 0.05, 0.15);
});

registerSpellFx('stonePillar', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.1, 0.3);
  // obstacle: push enemies out of the footprint; every 1 s of contact counts as one enemy hit (breaks at 3)
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius, Q);
  let touching = false;
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    touching = true;
    let dx = e.x[i] - f.x, dz = e.z[i] - f.z; const l = Math.hypot(dx, dz);
    if (l < 1e-3) { dx = f.dz; dz = -f.dx; } else { dx /= l; dz /= l; }
    const push = 6;
    const along = e.kx[i] * dx + e.kz[i] * dz;
    if (along < push) { e.kx[i] += dx * (push - along); e.kz[i] += dz * (push - along); }
  }
  if (touching) {
    f.tickT += ctx.dt;
    if (f.tickT >= 1) { f.tickT -= 1; f.data[0]++; }
    if (f.data[0] >= PILLAR_HITS) { pillarExpire(ctx, f); return; }
  }
  if (f.age + ctx.dt >= f.life) pillarExpire(ctx, f);
});

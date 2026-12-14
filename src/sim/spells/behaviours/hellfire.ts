// hellfire 지옥불 — fireball evolution (tier 1), CASTING MODEL v2 milestone M2 (2026-12-11).
// Same cell as fireball: RAPID × direction since combat v3 (2026-12-12), 5 mana, cd ~0.6 s (was tap, 18–22 mana). A heavier, slower fireball flies straight toward the aim point
// (clamped to range) and explodes on the first enemy it touches or at the aim point: a big blast (hits floaters fully,
// heavy) + Burn, then BURNING GROUND (the `hellfirePit` zone: Burn ticks, Heat → Combust, fire world reactions so dry
// brush ignites / ice sheets melt / gas explodes). ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: orb → blast r2 → burning patch r1.5, 2 s (max `maxPits` = 4 patches; the oldest is removed).
// Lv2: secondary bursts along the flight path (one every `trailEvery` m: r`trailR`, `trailDmg` + Burn); ground 3.5 s.
// Lv3: the burning ground erupts once more when it expires (r = ground r, `eruptDmg` + Burn, heavy, knock); ground r3.5.
// The old meteor-pit behaviour of this id is parked in src/sim/spells/parked/meteorPits.ts.
// fx 'fireball' (beh 'hellfireOrb') — the fireball visual, same layout as fireball (FX_CONTRACT §2.1): phase 0 flight,
//   1 burst (0.25 s); radius = blast r; data[0..1] target point, data[2] flight time; n[9] distance flown at the last
//   trail burst. Burst 'hellfireImpact' (blast), 'hellfireTrail' (Lv2 path bursts), 'hellfireErupt' (Lv3 expiry).
// fx 'hellfirePit' (beh 'hellfirePit'): burning ground [G], radius, phase 1, data[0] = 1 once erupted (the step it
//   expires); bursts 'hellfireCombust' when an enemy combusts.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { FxRt } from '../../fx';
import type { SpellLevel } from '../../../data/defs';
import { EnemyState } from '../../api';
import { EF, hovers } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { nearestEnemy, queryCircle } from '../../spatial';
import { statusColumns } from '../../statuses';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, type Target, registerSpellFx, gy, Y_OFF } from '../common';

const START_Y = 1.4;
const ARC_H = 0.5;               // heavier orb: flatter arc than fireball
const IMPACT_R = 1.1;
const MAX_FLIGHT = 1.8;
const COMBUST_R = 2;
const COMBUST_CAP = 10;          // per second per slot (slot.state[0] = second stamp, state[1] = count)
const ENV_EVERY = 1;             // burning ground re-touches the world (fire reaction) every N s

function launch(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, t: Target): void {
  const pl = ctx.player;
  const tx = t.x, tz = t.z;
  const dist = Math.hypot(tx - pl.x, tz - pl.z);
  const speed = (p.speed ?? 16) * CAST.speed;
  const T = Math.min(MAX_FLIGHT, Math.max(0.2, dist / speed));
  const f = spawnSpellFx(ctx, slot, {
    kind: 'fireball', beh: 'hellfireOrb', x: pl.x, y: START_Y, z: pl.z, radius: p.radius * CAST.area * Math.sqrt(CAST.thickness), life: T + 1,
    dmg: p.dmg, dx: dist > 0 ? (tx - pl.x) / dist : t.dx, dz: dist > 0 ? (tz - pl.z) / dist : t.dz, phase: 0,
  });
  if (!f) return;
  f.n[0] = tx; f.n[1] = tz; f.n[2] = pl.x; f.n[3] = pl.z; f.n[4] = T; f.n[5] = ARC_H; f.n[6] = CAST.dur; f.n[8] = CAST.area;
  f.n[9] = 0;
  f.data[0] = tx; f.data[1] = tz; f.data[2] = T;
}

export const hellfire: SpellBehaviour = {
  kind: 'hellfire',
  cast(ctx, slot, p, t) {
    launch(ctx, slot, p, t);
  },
};

/** Remove this spell's oldest burning grounds until fewer than `max` remain. */
function capGrounds(ctx: SimCtx, spellId: string, max: number, bonus: boolean): void {
  const a = ctx.fx.active;
  for (;;) {
    let n = 0, oldest: FxRt | null = null;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || !!o.splitPower !== bonus || o.beh !== 'hellfirePit' || o.spellId !== spellId) continue;
      n++;
      if (!oldest || o.age > oldest.age) oldest = o;
    }
    if (n < max || !oldest) return;
    ctx.fx.kill(oldest);
  }
}

function explode(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const x = f.x, z = f.z, r = f.radius;
  ctx.events.push({ t: 'burst', kind: 'hellfireImpact', x, y: gy(ctx, x, z) + 0.5, z, radius: r, elements: f.elements, power: 1 });
  const s = fxSpec(f);
  s.groundOnly = false; s.heavy = true;
  s.status = 'burn'; s.statusPower = p?.burn ?? 6; s.statusDur = 3; s.originX = x; s.originZ = z; s.knock = 3;
  hitCircle(ctx, x, z, r, s, null);
  worldReaction(ctx, x, z, r, 'fire', f.depth, true);
  if (!p) return;
  capGrounds(ctx, f.spellId, f.splitPower ? 1 : p.maxPits ?? 3, !!f.splitPower);
  const g = spawnChildFx(ctx, f, {
    kind: 'hellfirePit', beh: 'hellfirePit', x, y: 0.05, z, radius: (p.pitR ?? 3) * f.n[8], life: (p.pitLife ?? 3) * (f.n[6] || 1),
    dmg: (p.pitDps ?? 14) * (f.splitPower ? 0.24 : 0.5), phase: 1,
  });
  if (g) { g.tickT = 0.25; g.n[0] = ENV_EVERY; }
}

/** Lv2: a small burst under the orb every `trailEvery` m flown. */
function trailBurst(ctx: SimCtx, f: FxRt, p: Readonly<Record<string, number>>): void {
  const x = f.x, z = f.z, r = (p.trailR ?? 1.6) * f.n[8];
  ctx.events.push({ t: 'burst', kind: 'hellfireTrail', x, y: gy(ctx, x, z) + 0.3, z, radius: r, elements: f.elements, power: 0.5 });
  const s = fxSpec(f, p.trailDmg ?? 15);
  s.groundOnly = false; s.noCrit = true; s.status = 'burn'; s.statusPower = p.burn ?? 6; s.statusDur = 3;
  hitCircle(ctx, x, z, r, s, null);
  worldReaction(ctx, x, z, r, 'fire', f.depth);
}

registerSpellFx('hellfireOrb', (ctx, f) => {
  if (f.phase === 1) { f.power = envelope(f.age, f.life, 0, 0.25); return; }
  const T = f.n[4];
  const u = Math.min(1, f.age / T);
  const px = f.x, pz = f.z;
  f.x = f.n[2] + (f.n[0] - f.n[2]) * u;
  f.z = f.n[3] + (f.n[1] - f.n[3]) * u;
  f.n[Y_OFF] = START_Y * (1 - u) + 0.5 * u + f.n[5] * 4 * u * (1 - u);
  const dx = f.x - px, dz = f.z - pz; const l = Math.hypot(dx, dz);
  if (l > 1e-4) { f.dx = dx / l; f.dz = dz / l; }
  f.power = 1;
  const p = f.params;
  if (p?.trailEvery) {
    const flown = Math.hypot(f.x - f.n[2], f.z - f.n[3]);
    if (flown - f.n[9] >= p.trailEvery) { f.n[9] = flown; trailBurst(ctx, f, p); }
  }
  const hit = f.age > 0.05 && nearestEnemy(ctx, f.x, f.z, IMPACT_R) >= 0;
  if (u >= 1 || hit) {
    explode(ctx, f);
    f.phase = 1; f.n[Y_OFF] = 0.6; f.life = f.age + 0.25;
  }
});

// ---------------------------------------------------------------------------------------------------------------
// Burning ground: Burn tick, Heat → Combust, fire world reactions, Lv3 eruption on expiry

const QH = new Int32Array(1024);
const QC = new Int32Array(512);

function slotOf(ctx: SimCtx, f: FxRt): SpellSlotRt | null {
  const s = ctx.spells.slots[f.owner];
  return s && s.id === f.spellId ? s : null;
}

function combust(ctx: SimCtx, f: FxRt, i: number): void {
  const p = f.params!;
  const e = statusColumns(ctx.enemies);
  const slot = slotOf(ctx, f);
  if (slot) {
    const sec = Math.floor(ctx.time);
    if (slot.state[0] !== sec + 1) { slot.state[0] = sec + 1; slot.state[1] = 0; }
    if (slot.state[1] >= COMBUST_CAP) return;
    slot.state[1]++;
  }
  e.pitHeat[i] = 0;
  const x = e.x[i], z = e.z[i];
  ctx.events.push({ t: 'burst', kind: 'hellfireCombust', x, y: gy(ctx, x, z) + 0.8, z, radius: COMBUST_R, elements: f.elements, power: 1 });
  const n = queryCircle(ctx, x, z, COMBUST_R, QC);
  const s = fxSpec(f);
  s.groundOnly = false; s.noCrit = true; s.originX = x; s.originZ = z; s.knock = 2;
  for (let j = 0; j < n; j++) {
    const k = QC[j];
    if (e.state[k] !== EnemyState.Alive) continue;
    const frac = (e.flags[k] & EF.Boss) ? 0.0025 : e.elite[k] > 0 ? 0.01 : (p.combustHp ?? 0.03);
    s.amount = (p.combust ?? 30) + frac * e.maxHp[k];
    hitEnemy(ctx, k, s);
  }
}

function erupt(ctx: SimCtx, f: FxRt, p: Readonly<Record<string, number>>): void {
  f.data[0] = 1;
  ctx.events.push({ t: 'burst', kind: 'hellfireErupt', x: f.x, y: gy(ctx, f.x, f.z) + 0.4, z: f.z, radius: f.radius, elements: f.elements, power: 0.9 });
  const s = fxSpec(f, p.eruptDmg ?? 45);
  s.groundOnly = false; s.heavy = true; s.status = 'burn'; s.statusPower = p.burn ?? 6; s.statusDur = 3;
  s.originX = f.x; s.originZ = f.z; s.knock = 2.5;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth, true);
}

registerSpellFx('hellfirePit', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.2, 0.5);
  if (!p) return;
  if (p.erupt && f.data[0] === 0 && f.age >= f.life) { erupt(ctx, f, p); return; }
  // world: the ground keeps touching objects with fire (ignite brush, melt ice, light gas)
  f.n[0] -= ctx.dt;
  if (f.n[0] <= 0) { f.n[0] += ENV_EVERY; worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth); }
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.groundOnly = true; s.status = 'burn'; s.statusPower = p.burn ?? 6; s.statusDur = 3;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  // Heat (ground enemies, or floaters that are Grounded) → Combust
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, QH);
  const at = p.combustAt ?? 5;
  const grounded = (e as unknown as { grounded?: Float32Array }).grounded;
  for (let j = 0; j < n; j++) {
    const i = QH[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (hovers(e, i) && !(grounded && grounded[i] > 0)) continue;
    e.pitHeat[i] += p.heat ?? 1;
    if (e.pitHeat[i] >= at) combust(ctx, f, i);
  }
});

// PARKED (casting model v2, milestone M2, 2026-12-11) — the `meteorPits` behaviour is NOT registered or obtainable.
// M4 (2026-12-11): this module IS imported by behaviours/thermalShock.ts for its fx updaters: thermalShock II-2 opens a
// 'meteorPit' (burning ground, Heat → Combust). The 'hellfireMeteor' / 'fireWall' updaters stay unused (thermalShock
// drives its own meteor with beh 'thermalMeteor').
// This was the behaviour of `hellfire` 지옥불 (meteor pits at a point, tap × point). Evolutions must keep their base
// spell's cell (fireball = tap × direction), so `hellfire` was re-authored (behaviours/hellfire.ts) and this code is
// kept for a later fusion in the tap × point cell (SPELL_DATABASE §0.6 fusion index: 유성 낙하 meteorFall fire+gravity).
// To use it: register `meteorPits` in behaviours/index.ts under the new spell's kind, author SpellDef rows from
// PARKED_METEOR_LEVELS, give it a CAST_PROFILES row. Fx kinds: 'hellfireMeteor', 'meteorPit' (was 'hellfirePit' — renamed
// so it never collides with the new hellfire's burning ground), 'fireWall'; bursts 'hellfireImpact', 'hellfireCombust'.
// Original level rows (auto-cast numbers, II-1..II-3):
export const PARKED_METEOR_LEVELS = [
  { cd: 1.6, dmg: 55, dr: 3.5, count: 1, radius: 3, pitR: 3.5, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
    combust: 40, combustHp: 0.04, maxPits: 3 },
  { cd: 1.6, dmg: 55, dr: 3.5, count: 2, radius: 3, pitR: 3.5, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
    combust: 40, combustHp: 0.04, maxPits: 3, wall: 1, wallRange: 9, wallW: 1.2, wallDps: 20 },
  { cd: 1.6, dmg: 55, dr: 3.5, count: 2, radius: 3, pitR: 4, pitLife: 4, pitDps: 16, burn: 6, heat: 1, combustAt: 5,
    combust: 40, combustHp: 0.04, maxPits: 3, wall: 1, wallRange: 9, wallW: 1.2, wallDps: 20, chain: 1, chainHeat: 2 },
] as const;
// ---- original header ----
// [W3] hellfire 지옥불 (fireball evolution, tier 1) — docs/SPELL_DATABASE.md §2.1.
// II-1: a meteor (0.5 s telegraph) on Densest(3.5) ≤ 14 m: impact r3 (hits all, heavy) + Burn, opens a Hellfire Pit
// (r3.5, 4 s, [G] 16 dps + Burn 6 dps per 0.5 s tick); enemies in a pit gain 1 Heat per 0.5 s, at 5 Heat they
// Combust (r2: 40 + 4 % max HP, elite 1 %, boss 0.25 %; Heat reset). Max 3 pits (oldest removed).
// II-2: 2 meteors per cast; pits ≤ 9 m apart are joined by a Fire Wall (capsule w1.2, 20 dps + Burn) while both live.
// II-3: Combust gives 2 Heat to every enemy within r3 (chain combustions, rate cap 10/s); pits r4.
// fx 'hellfireMeteor': x,z = impact point; y falls 14 → 0 over the telegraph (phase 0); radius = impact r.
// fx 'meteorPit': zone, radius = pit r, phase 1. fx 'fireWall': capsule from (x,z) along (dx,dz), length = span,
// radius = half width; data[0..1] = ids of the two pits (render may ignore). Bursts: 'hellfireImpact', 'hellfireCombust'.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { queryCircle, randomEnemy } from '../../spatial';
import { statusColumns } from '../../statuses';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCapsule, hitCircle, spawnSpellFx, spawnChildFx, envelope, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const TELEGRAPH = 0.5;
const FALL_H = 14;
const COMBUST_R = 2;
const CHAIN_R = 3;
const COMBUST_CAP = 10;            // per second per spell slot

export const meteorPits: SpellBehaviour = {
  kind: 'meteorPits',
  cast(ctx, slot, p, t) {
    const n = (p.count ?? 1) + CAST.extra;
    const r = p.radius * CAST.area;
    let px = t.x, pz = t.z;
    for (let k = 0; k < n; k++) {
      let x = t.x, z = t.z;
      if (k > 0) {
        // further meteors: a random enemy ≥ 4 m away from the previous impact, else 5 m to the side
        const pl = ctx.player;
        const e = ctx.enemies;
        let pick = -1;
        for (let tries = 0; tries < 4 && pick < 0; tries++) {
          const i = randomEnemy(ctx, ctx.rng.combat, pl.x, pl.z, CAST.range);
          if (i >= 0 && Math.hypot(e.x[i] - px, e.z[i] - pz) >= 4) pick = i;
        }
        if (pick >= 0) { x = e.x[pick]; z = e.z[pick]; }
        else { x = px + t.dz * 5 * (k % 2 ? 1 : -1); z = pz - t.dx * 5 * (k % 2 ? 1 : -1); }
      }
      const delay = k * 0.12;
      const f = spawnSpellFx(ctx, slot, { kind: 'hellfireMeteor', x, y: FALL_H, z, dx: 0.35, dz: 0.94, radius: r, life: delay + TELEGRAPH + 0.05, dmg: p.dmg, phase: 0 });
      if (f) { f.n[0] = delay; f.n[1] = CAST.area; f.n[2] = CAST.dur; }
      px = x; pz = z;
    }
  },
};

function slotOf(ctx: SimCtx, f: FxRt): SpellSlotRt | null {
  const s = ctx.spells.slots[f.owner];
  return s && s.id === f.spellId ? s : null;
}

function findFx(ctx: SimCtx, id: number): FxRt | null {
  const a = ctx.fx.active;
  for (let k = 0; k < a.length; k++) if (a[k].id === id) return a[k].alive ? a[k] : null;
  return null;
}

function impact(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  ctx.events.push({ t: 'burst', kind: 'hellfireImpact', x: f.x, y: gy(ctx, f.x, f.z) + 0.4, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
  const s = fxSpec(f);
  s.groundOnly = false; s.heavy = true;
  s.status = 'burn'; s.statusPower = p?.burn ?? 6; s.statusDur = 3; s.knock = 3; s.originX = f.x; s.originZ = f.z;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  worldReaction(ctx, f.x, f.z, f.radius, 'fire', f.depth, true);
  if (!p) return;
  // ---- pit cap: remove the oldest pits of this spell
  const a = ctx.fx.active;
  const maxPits = p.maxPits ?? 3;
  for (;;) {
    let n = 0, oldest: FxRt | null = null;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (!o.alive || o.beh !== 'meteorPit' || o.spellId !== f.spellId) continue;
      n++;
      if (!oldest || o.age > oldest.age) oldest = o;
    }
    if (n < maxPits || !oldest) break;
    ctx.fx.kill(oldest);
  }
  const pr = (p.pitR ?? 3.5) * f.n[1];
  const pit = spawnChildFx(ctx, f, { kind: 'meteorPit', x: f.x, y: 0.05, z: f.z, radius: pr, life: (p.pitLife ?? 4) * f.n[2], dmg: (p.pitDps ?? 16) * 0.5, phase: 1 });
  if (!pit) return;
  pit.tickT = 0.25;
  // ---- II-2 fire walls to every live pit of this spell within wallRange
  if (p.wall) {
    const range = p.wallRange ?? 9;
    for (let k = 0; k < a.length; k++) {
      const o = a[k];
      if (o === pit || !o.alive || o.beh !== 'meteorPit' || o.spellId !== f.spellId) continue;
      const dx = o.x - pit.x, dz = o.z - pit.z, d = Math.hypot(dx, dz);
      if (d > range || d < 0.5) continue;
      const w = spawnChildFx(ctx, pit, { kind: 'fireWall', x: pit.x, y: 0.05, z: pit.z, dx: dx / d, dz: dz / d, length: d, radius: (p.wallW ?? 1.2) / 2, life: Math.min(pit.life, o.life - o.age), dmg: (p.wallDps ?? 20) * 0.5, phase: 1 });
      if (w) { w.data[0] = pit.id; w.data[1] = o.id; w.tickT = 0.25; }
    }
  }
}

registerSpellFx('hellfireMeteor', (ctx, f) => {
  const delay = f.n[0];
  if (f.age < delay) { f.phase = 0; f.power = 0; return; }
  f.phase = 0;
  const u = Math.min(1, (f.age - delay) / TELEGRAPH);
  f.n[Y_OFF] = FALL_H * (1 - u);
  f.power = 1;
  if (u >= 1) { f.phase = 1; impact(ctx, f); ctx.fx.kill(f); }
});

// ---------------------------------------------------------------------------------------------------------------
// Pit: [G] burn tick + Heat → Combust

const QH = new Int32Array(1024);
const QC: Int32Array[] = Array.from({ length: COMBUST_CAP + 2 }, () => new Int32Array(512));

function combust(ctx: SimCtx, f: FxRt, i: number, lvl: number): void {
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
  const q = QC[Math.min(QC.length - 1, lvl)];
  const n = queryCircle(ctx, x, z, COMBUST_R, q);
  const s = fxSpec(f);
  s.groundOnly = false; s.noCrit = true; s.originX = x; s.originZ = z; s.knock = 2;
  for (let j = 0; j < n; j++) {
    const k = q[j];
    if (e.state[k] !== EnemyState.Alive) continue;
    const frac = (e.flags[k] & EF.Boss) ? 0.0025 : e.elite[k] > 0 ? 0.01 : (p.combustHp ?? 0.04);
    s.amount = (p.combust ?? 40) + frac * e.maxHp[k];
    hitEnemy(ctx, k, s);
  }
  if (!p.chain || lvl >= COMBUST_CAP) return;
  const m = queryCircle(ctx, x, z, CHAIN_R, q);
  const at = p.combustAt ?? 5;
  for (let j = 0; j < m; j++) {
    const k = q[j];
    if (k === i || e.state[k] !== EnemyState.Alive) continue;
    e.pitHeat[k] += p.chainHeat ?? 2;
    if (e.pitHeat[k] >= at) combust(ctx, f, k, lvl + 1);
  }
}

registerSpellFx('meteorPit', (ctx, f) => {
  const p = f.params;
  f.power = envelope(f.age, f.life, 0.2, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0 || !p) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.groundOnly = true; s.status = 'burn'; s.statusPower = p.burn ?? 6; s.statusDur = 3;
  hitCircle(ctx, f.x, f.z, f.radius, s, null);
  // Heat (ground enemies, or floaters that are Grounded)
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, QH);
  const at = p.combustAt ?? 5;
  const grounded = (e as unknown as { grounded?: Float32Array }).grounded;
  for (let j = 0; j < n; j++) {
    const i = QH[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if ((e.flags[i] & EF.Floating) !== 0 && !(grounded && grounded[i] > 0)) continue;
    e.pitHeat[i] += p.heat ?? 1;
    if (e.pitHeat[i] >= at) combust(ctx, f, i, 0);
  }
});

registerSpellFx('fireWall', (ctx, f) => {
  const a = findFx(ctx, f.data[0]), b = findFx(ctx, f.data[1]);
  if (!a || !b) { ctx.fx.kill(f); return; }
  f.power = Math.min(a.power, b.power, envelope(f.age, f.life, 0.25, 0.3));
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const s = fxSpec(f);
  s.noCrit = true; s.groundOnly = true; s.status = 'burn'; s.statusPower = f.params?.burn ?? 6; s.statusDur = 3;
  hitCapsule(ctx, a.x, a.z, b.x, b.z, f.radius, s, null);
});

// PARKED (casting model v2, milestone M2, 2026-12-11) — NOT registered, NOT obtainable, never imported by the build.
// This was `absoluteZero` 절대 영도 (self-centred frost nova + cold aura + ice statues, tap × none), the old frostLances
// evolution. Evolutions must keep their base spell's cell (frostLances = rapid × direction), so the ice evolution is now
// `glacierLances` 빙하 창 (behaviours/glacierLances.ts) and this code waits for a fusion in the tap × none cell (none of
// the 45 fusions in SPELL_DATABASE §0.6 is tap × none today; 백색 폭풍 whiteout is sustained × direction).
// To use it: register `frostNova` in behaviours/index.ts under the new spell's kind, author SpellDef rows from
// PARKED_FROST_NOVA_LEVELS, give it a CAST_PROFILES row. Fx kinds 'absoluteZeroNova', 'coldAura'; burst
// 'statueShatter'; chain 'iceShards'. Uses the enemy column `statueT` (statuses.ts) — glacierLances uses it too, so do
// not run both on the same enemies without separating the flags.
// Original level rows (auto-cast numbers, II-1..II-3):
export const PARKED_FROST_NOVA_LEVELS = [
  { cd: 2.5, dmg: 40, radius: 6, chill: 3, aura: 3, auraChill: 1, freeze: 1.5 },
  { cd: 2.5, dmg: 40, radius: 7.5, chill: 3, aura: 3, auraChill: 1, freeze: 2, statueChill: 1 },
  { cd: 2.5, dmg: 40, radius: 7.5, chill: 3, aura: 3, auraChill: 1, freeze: 2, statueChill: 1, shatter: 60, shatterR: 3, shardChill: 2 },
] as const;
// ---- original header ----
// [W3] absoluteZero 절대 영도 (frostLances evolution, tier 1) — docs/SPELL_DATABASE.md §2.3. Self-centred.
// II-1: Frost Nova r6 from the player (40 + 3 Chill); permanent Cold Aura r3 (+1 Chill per 0.5 s). Non-elites frozen by
//       this spell become Ice Statues (statueT flag while Frozen).
// II-2: Nova r7.5; Freeze from this spell lasts 2.0 s; enemies touching a Statue gain +1 Chill per 0.5 s.
// II-3: Statues shatter when hit by the next nova or when their Freeze ends: r3 shards 60 + 2 Chill (statues are
//       consumed by this instead of the generic Shatter — the nova is not heavy, so no double-dip).
// fx 'absoluteZeroNova': centre = cast point; radius grows 0.3 → nova r over 0.25 s (phase 1), data[0] = max r.
// fx 'coldAura': follows the player, radius = aura r (life refreshed by every cast).
// Bursts: 'statueShatter' (+ chain 'iceShards' from the statue to the shard targets).
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { EF } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { queryCircle, queryRing } from '../../spatial';
import { statusColumns, STATUS_OVR, applyStatus } from '../../statuses';
import { fxCanHit } from '../../fx';
import type { ElementId } from '../../../data/elements';
import type { HitSpec } from '../../combat';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, spawnSpellFx, envelope, type SpellBehaviour, registerSpellFx } from '../common';

const NOVA_T = 0.25;
const STATUE_TOUCH = 1;            // m beyond both radii
const QA = new Int32Array(2048);
const QS = new Int32Array(512);
const PTS: number[] = [];

export const frostNova: SpellBehaviour = {
  kind: 'frostNova',
  cast(ctx, slot, p) {
    const pl = ctx.player;
    const r = p.radius * CAST.area;
    // II-3: statues standing inside the new nova shatter first
    if (p.shatter) {
      const e = statusColumns(ctx.enemies);
      const n = queryCircle(ctx, pl.x, pl.z, r, QA);
      for (let j = 0; j < n; j++) { const i = QA[j]; if (e.statueT[i] > 0) shatterStatue(ctx, null, i, p, slot.def.elements, slot.id); }
    }
    const f = spawnSpellFx(ctx, slot, { kind: 'absoluteZeroNova', x: pl.x, y: 0.2, z: pl.z, radius: 0.3, life: NOVA_T + 0.1, dmg: p.dmg, phase: 1 });
    if (f) f.data[0] = r;
    // permanent Cold Aura: refresh (or create) the one aura of this spell
    const a = ctx.fx.active;
    let aura: FxRt | null = null;
    for (let k = 0; k < a.length; k++) if (a[k].alive && a[k].beh === 'coldAura' && a[k].spellId === slot.id) { aura = a[k]; break; }
    const life = p.cd * 2 + 1;
    if (aura) { aura.life = aura.age + life; aura.radius = (p.aura ?? 3) * CAST.area; aura.params = p; aura.level = slot.level; }
    else {
      aura = spawnSpellFx(ctx, slot, { kind: 'coldAura', x: pl.x, y: 0.05, z: pl.z, radius: (p.aura ?? 3) * CAST.area, life, dmg: 0, phase: 1 });
      if (aura) aura.tickT = 0.5;
    }
  },
};

/** Apply this spell's chill (II-2: Freeze 2 s) and mark newly frozen non-elites as statues. */
function chillHit(ctx: SimCtx, f: FxRt, i: number, amount: number, stacks: number): void {
  const e = statusColumns(ctx.enemies);
  const s = fxSpec(f, amount);
  s.groundOnly = false; s.status = 'chill'; s.statusPower = stacks; s.statusDur = 3;
  if (amount <= 0) s.noCrit = true;
  STATUS_OVR.freezeDur = f.params?.freeze ?? 0;
  if (amount > 0) hitEnemy(ctx, i, s);
  else {
    // pure status tick (aura) — route through hitEnemy with 0 damage would emit hit events; apply directly instead
    STATUS_OVR.isIce = true;
    applyChill(ctx, i, stacks);
    STATUS_OVR.isIce = false;
  }
  STATUS_OVR.freezeDur = 0;
  if (e.state[i] === EnemyState.Alive && e.frozenT[i] > 0 && e.elite[i] === 0 && (e.flags[i] & EF.Boss) === 0) e.statueT[i] = 1;
}

function applyChill(ctx: SimCtx, i: number, stacks: number): void { applyStatus(ctx, i, 'chill', stacks, 3, 0); }

function shatterStatue(ctx: SimCtx, f: FxRt | null, i: number, p: Readonly<Record<string, number>>, elements: readonly ElementId[], spellId: string): void {
  const e = statusColumns(ctx.enemies);
  e.statueT[i] = 0;
  const x = e.x[i], y = e.y[i] + 1, z = e.z[i];
  const r = p.shatterR ?? 3;
  if (e.frozenT[i] > 0) e.frozenT[i] = 0.001;            // the shell breaks (freeze ends next step)
  ctx.events.push({ t: 'burst', kind: 'statueShatter', x, y, z, radius: r, elements: elements as ElementId[], power: 1 });
  const n = queryCircle(ctx, x, z, r, QS);
  PTS.length = 0;
  const s = SH;
  s.amount = p.shatter ?? 60; s.elements = elements; s.spellId = spellId; s.slot = f ? f.owner : -1; s.depth = f ? f.depth : 0;
  s.noCrit = true; s.status = 'chill'; s.statusPower = p.shardChill ?? 2; s.statusDur = 3; s.originX = x; s.originZ = z;
  for (let j = 0; j < n; j++) {
    const k = QS[j];
    if (e.state[k] !== EnemyState.Alive) continue;
    if (k !== i) PTS.push(x, y, z, e.x[k], e.y[k] + 1, e.z[k]);
    hitEnemy(ctx, k, s);
  }
  if (PTS.length) ctx.events.push({ t: 'chain', kind: 'iceShards', points: PTS.slice(), elements: elements as ElementId[], power: 1 });
}
const SH: HitSpec = { amount: 0, elements: ['ice'], spellId: '', slot: -1 };

registerSpellFx('absoluteZeroNova', (ctx, f) => {
  const prev = f.radius;
  const maxR = f.data[0];
  f.radius = Math.min(maxR, 0.3 + (maxR - 0.3) * Math.min(1, f.age / NOVA_T));
  f.power = envelope(f.age, f.life, 0.03, 0.1);
  const n = queryRing(ctx, f.x, f.z, Math.max(0, prev - 0.6), f.radius, QA);
  const e = ctx.enemies;
  const stacks = f.params?.chill ?? 3;
  for (let j = 0; j < n; j++) {
    const i = QA[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (!fxCanHitOnce(f, e.id[i])) continue;
    chillHit(ctx, f, i, f.dmg, stacks);
  }
  if (prev < maxR * 0.5 && f.radius >= maxR * 0.5) worldReaction(ctx, f.x, f.z, maxR, 'ice', f.depth);
});

function fxCanHitOnce(f: FxRt, id: number): boolean { return fxCanHit(f, id, 0); }

registerSpellFx('coldAura', (ctx, f) => {
  const pl = ctx.player;
  f.x = pl.x; f.z = pl.z;
  f.power = envelope(f.age, f.life, 0.3, 0.5);
  f.tickT -= ctx.dt;
  if (f.tickT > 0) return;
  f.tickT += 0.5;
  const p = f.params;
  if (!p) return;
  const e = statusColumns(ctx.enemies);
  const n = queryCircle(ctx, f.x, f.z, f.radius, QA);
  for (let j = 0; j < n; j++) chillHit(ctx, f, QA[j], 0, p.auraChill ?? 1);
  // statues: touch chill (II-2), expiry shatter (II-3)
  const cnt = e.count;
  for (let i = 0; i < cnt; i++) {
    if (e.statueT[i] <= 0) continue;
    if (e.state[i] !== EnemyState.Alive) { e.statueT[i] = 0; continue; }
    if (e.frozenT[i] <= 0.5) {
      // Freeze ends within this tick → II-3 shatter, else just release the statue
      if (p.shatter) shatterStatue(ctx, f, i, p, f.elements, f.spellId);
      else e.statueT[i] = 0;
      continue;
    }
    if (p.statueChill) {
      const m = queryCircle(ctx, e.x[i], e.z[i], e.radius[i] + STATUE_TOUCH, QS);
      for (let j = 0; j < m; j++) { const k = QS[j]; if (k !== i && e.frozenT[k] <= 0) chillHit(ctx, f, k, 0, p.statueChill); }
    }
  }
});

// blackFlame 흑염 (Fire 50 / Dark 50, SPELL_DATABASE §3.2 #17) — CASTING MODEL v2 M5b (2026-12-11).
// Cell: TAP × DIRECTION (§0.6 index). Mana MID, cooldown short (자주, `cd` 3 s): a single black fireball whose value
// is the contagion it starts — casting it often seeds new chains; the snowball itself costs nothing more.
// ALL NUMBERS ARE PLACEHOLDERS.
// A black fireball flies along the aim (18 m/s, 14 m) and bursts on the first enemy (r1.5, `dmg`): everything hit
// catches BLACK FLAME (BF) tier 0 + Curse. BF is this spell's own DoT (statuses.ts BF_HOOK, every 0.5 s):
// `bf` × (1 + 0.25 × tier) dps for 6 s; Water / steam / rain never put it out (it is not Burn). When a burning host
// dies the flame LEAPS to the `leaps` nearest enemies within `leapR` m (heat wave +2 m) at tier + 1 (cap 6; blue / star
// night 7), refreshing 6 s, and heals the player 1 HP per leap (≤ 3 HP/s). Elite hosts radiate BF tier 1 to enemies
// within r2 every 2 s. F2: 3 leaps within 8 m. F3: a tier-6 host's death releases a SOULFIRE BURST (r3, `soul`, BF tier 1
// to all hit). Not translated: BF does not count as Burn for other reactions / Kindling (its hits are fire + dark,
// so the hit reactions still happen).
// fx 'blackFireball': projectile (height 1), radius 0.4. Public column enemies.blackFlame = (tier + 1) / 7 while lit.
// Bursts 'blackFlameImpact' (r1.5), 'soulfireBurst' (r3). Chain events 'blackFlameLeap' (host → new host, one per leap).
import { spreadPower } from '../../../data/spellTraits';
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { statusColumns, registerDeathWatch, BF_HOOK } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, ownedParams, ownedSlot, Q, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';
import { SPELLS } from '../../../data/spells';
import { healPlayer } from '../../player';

const ID = 'blackFlame';
const BF_T = 6, RANGE = 14, SPEED = 18;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const DOT: HitSpec = { amount: 0, elements: [], spellId: ID, slot: -1, dot: true, noCrit: true };
const QB = new Int32Array(256);
// 적이 끝없이 충원돼도 최초 한 발로 전투 내내 연쇄가 이어지지 않도록 명중마다 갱신한다.
const jumpsLeft = new WeakMap<SimCtx, number>();
const SPLIT = [0.5, 0.5];

export const blackFlame: SpellBehaviour = {
  kind: 'blackFlame',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const f = spawnSpellFx(ctx, slot, { kind: 'blackFireball', x: pl.x + t.dx * 0.8, y: 1, z: pl.z + t.dz * 0.8, dx: t.dx, dz: t.dz, vx: t.dx * SPEED * CAST.speed, vz: t.dz * SPEED * CAST.speed, radius: 0.4, life: RANGE / (SPEED * CAST.speed), dmg: p.dmg, phase: 1 });
    if (f) f.n[0] = 0;
  },
};

function tierCap(ctx: SimCtx): number { const t = ctx.world.environment?.timeOfDay; return t === 'blueNight' || t === 'starNight' ? 7 : 6; }

/** Light enemy i with Black Flame at `tier` (keeps the higher tier, refreshes the duration). */
export function igniteBF(ctx: SimCtx, i: number, tier: number): void {
  const e = statusColumns(ctx.enemies);
  if (i < 0 || e.state[i] !== EnemyState.Alive) return;
  const t = Math.min(tierCap(ctx), Math.max(e.bfT[i] > 0 ? e.bfTier[i] : 0, tier));
  const isNew = e.bfT[i] <= 0;
  e.bfTier[i] = t; e.bfT[i] = BF_T;
  if (isNew) ctx.events.push({ t: 'status', enemy: e.id[i], status: 'blackFlame', x: e.x[i], y: e.y[i] + 1, z: e.z[i] });
}

function burst(ctx: SimCtx, f: FxRt): void {
  if (f.phase === 2) return;
  f.phase = 2;
  const r = 1.5 * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'blackFlameImpact', x: f.x, y: gy(ctx, f.x, f.z) + 1, z: f.z, radius: r, elements: f.elements, power: 1 });
  Object.assign(S, fxSpec(f));
  S.status = 'curse'; S.statusPower = 0.15; S.statusDur = BF_T; S.originX = f.x; S.originZ = f.z;
  const n = queryCircle(ctx, f.x, f.z, r, QB);
  // 범위가 커져 최초 점화 대상이 늘어나도 전염 기회가 일찍 소진되지 않게 한다.
  if (n > 0) jumpsLeft.set(ctx, Math.min(48, Math.round(32 * CAST.area)));
  // 첫 타격에 쓰러져도 사망 처리에서 전염을 발동하도록 피해보다 먼저 붙인다.
  for (let j = 0; j < n; j++) igniteBF(ctx, QB[j], 0);
  hitCircle(ctx, f.x, f.z, r, S, null);
  worldReaction(ctx, f.x, f.z, r, 'fire', f.depth);
  worldReaction(ctx, f.x, f.z, r, 'dark', f.depth);
  ctx.fx.kill(f);
}

registerSpellFx('blackFireball', (ctx, f) => {
  if (f.phase === 2) return;
  f.n[Y_OFF] = 1;
  f.x += f.vx * ctx.dt; f.z += f.vz * ctx.dt;
  const e = ctx.enemies;
  const n = queryCircle(ctx, f.x, f.z, f.radius + 0.6, Q);
  for (let j = 0; j < n; j++) {
    const i = Q[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if (Math.hypot(e.x[i] - f.x, e.z[i] - f.z) <= f.radius + e.radius[i]) { burst(ctx, f); return; }
  }
  if (f.age + ctx.dt >= f.life) burst(ctx, f);
});

// ---- the DoT (every 0.5 s per burning enemy) + elite radiation
BF_HOOK.tick = (ctx, i) => {
  const e = statusColumns(ctx.enemies);
  const p = ownedParams(ctx, ID);
  const dps = (p?.bf ?? 14) * (1 + 0.25 * e.bfTier[i]);
  DOT.amount = dps * 0.5; DOT.elements = SPELLS[ID]?.elements ?? DOT.elements; DOT.split = SPLIT; DOT.slot = ownedSlot(ctx, ID);
  DOT.depth = 1;
  if (e.elite[i] > 0 && e.bfRadT[i] <= ctx.time) {
    // elite host radiates tier 1 within r2 every 2 s
    e.bfRadT[i] = ctx.time + 2;
    const n = queryCircle(ctx, e.x[i], e.z[i], 2, QB);
    for (let j = 0; j < n; j++) if (QB[j] !== i) igniteBF(ctx, QB[j], 1);
  }
  hitEnemy(ctx, i, DOT);
};

// ---- leap on death (any cause)
const HEAL = new WeakMap<SimCtx, { sec: number; n: number }>();   // per-sim heal budget (1 HP per leap, ≤ 3 / s)
registerDeathWatch((ctx, i, depth) => {
  const e = statusColumns(ctx.enemies);
  if (e.bfT[i] <= 0) return;
  const tier = e.bfTier[i];
  e.bfT[i] = 0; e.bfTier[i] = 0;
  const p = ownedParams(ctx, ID);
  if (!p || depth > 4) return;
  const x = e.x[i], z = e.z[i];
  const spread = spreadPower(ctx.mods.chains);
  const range = (p.leapR ?? 6) * (1 + ctx.mods.area + spread * 0.25) + (ctx.env?.weather === 'heatWave' ? 2 : 0);
  const remaining = jumpsLeft.get(ctx) ?? 0;
  const want = Math.min((p.leaps ?? 2) + Math.floor(spread), remaining);
  const n = queryCircle(ctx, x, z, range, QB);
  // pick the `want` nearest not-yet-burning (else any) enemies
  const picks: number[] = [];
  for (let pass = 0; pass < 2 && picks.length < want; pass++) {
    for (;;) {
      let best = -1, bd = Infinity;
      for (let j = 0; j < n; j++) {
        const k = QB[j];
        if (k === i || e.state[k] !== EnemyState.Alive || picks.includes(k)) continue;
        if (pass === 0 && e.bfT[k] > 0) continue;
        const d = (e.x[k] - x) ** 2 + (e.z[k] - z) ** 2;
        if (d < bd) { bd = d; best = k; }
      }
      if (best < 0 || picks.length >= want) break;
      picks.push(best);
    }
  }
  const sec = Math.floor(ctx.time);
  jumpsLeft.set(ctx, remaining - picks.length);
  let hb = HEAL.get(ctx);
  if (!hb) { hb = { sec: -1, n: 0 }; HEAL.set(ctx, hb); }
  if (sec !== hb.sec) { hb.sec = sec; hb.n = 0; }
  for (const k of picks) {
    igniteBF(ctx, k, tier + 1);
    ctx.events.push({ t: 'chain', kind: 'blackFlameLeap', points: [x, e.y[i] + 1, z, e.x[k], e.y[k] + 1, e.z[k]], elements: SPELLS[ID]?.elements ?? [], power: Math.min(1, (tier + 1) / 6) });
    if (hb.n < 3 && ctx.player.alive) { hb.n++; healPlayer(ctx, 1); }
  }
  // F3 soulfire burst from a tier-6 host
  if (p.soul && tier >= 6) {
    ctx.events.push({ t: 'burst', kind: 'soulfireBurst', x, y: gy(ctx, x, z) + 1, z, radius: 3 * CAST.area, elements: SPELLS[ID]?.elements ?? [], power: 1 });
    const m = queryCircle(ctx, x, z, 3 * CAST.area, QB);
    S.amount = p.soul; S.elements = SPELLS[ID]!.elements; S.split = SPLIT; S.spellId = ID; S.slot = ownedSlot(ctx, ID);
    S.depth = Math.min(3, depth + 1); S.noCrit = true; S.dot = false; S.status = 'curse'; S.statusPower = 0.15; S.statusDur = 3;
    S.status2 = undefined; S.originX = x; S.originZ = z; S.knock = 2; S.chain = false; S.release = false;
    const ids: number[] = [];
    for (let j = 0; j < m; j++) ids.push(QB[j]);
    for (const k of ids) { if (k === i) continue; hitEnemy(ctx, k, S); igniteBF(ctx, k, 1); }
  }
});

// toxicRadiance 독광 맥동 (Poison 50 / Light 50, SPELL_DATABASE §3.3 #37) — CASTING MODEL v2 M5c (2026-12-11).
// Cell: SUSTAINED × NONE (§0.6 index: "alternating novas for N s"). One press makes the player pulse for `life` s; the
// cooldown starts when it ends (anchor 'toxicRadiance'). Mana MID: close-range autonomous uptime, no aim.
// ALL NUMBERS ARE PLACEHOLDERS.
// A pulse every 1.2 s from the player, r`radius` (noon +1), alternating LIGHT (`dmg` + Purge + IRRADIATE 3 s; status
// irradT) and POISON (+3 stacks to Irradiated enemies, +1 to the others; rain −1). An Irradiated enemy that dies emits a
// MINI PULSE (r2.5, `mini` + Irradiate; at most 6 per second).
// F2: r8.5; Irradiated enemies take +10 % poison tick damage (irradAmp). F3: every 5th pulse is a MELTDOWN: r10,
// `melt` + consumes 30 % of each enemy's stacks for 3 damage per stack.
// fx 'toxicRadiance' (anchor): x,z = player, radius = pulse r; data[0] = pulses, data[1] = flash 1 → 0, data[2] = last
//   pulse type (0 light, 1 poison, 2 meltdown). Bursts 'radianceLight', 'radiancePoison' (r = pulse r),
//   'radianceMeltdown' (r10), 'radianceMini' (r2.5).
import type { SimCtx } from '../../ctx';
import { EnemyState } from '../../api';
import { hitEnemy, type HitSpec } from '../../combat';
import { applyStatus, statusColumns, registerDeathWatch, setStatusSource, statusSourceIndex } from '../../statuses';
import { queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, fxSpec, hitCircle, spawnSpellFx, envelope, ownedParams, type SpellBehaviour, registerSpellFx, gy } from '../common';
import type { FxRt } from '../../fx';

const ID = 'toxicRadiance', EVERY = 1.2;
const S: HitSpec = { amount: 0, elements: [], spellId: '', slot: -1 };
const QX = new Int32Array(1024);
const QM = new Int32Array(256);   // death-watch buffer (deaths happen inside pulse loops)
const LIGHT: ('light')[] = ['light'];

export const toxicRadiance: SpellBehaviour = {
  kind: 'toxicRadiance',
  cast(ctx, slot, p, _t) {
    const pl = ctx.player;
    const r = ((p.radius ?? 7) + (ctx.world.environment?.timeOfDay === 'noon' ? 1 : 0)) * CAST.area;
    const f = spawnSpellFx(ctx, slot, { kind: 'toxicRadiance', x: pl.x, y: 0.1, z: pl.z, radius: r, life: (p.life ?? 8) * CAST.dur, dmg: p.dmg, phase: 1 });
    if (f) { f.tickT = 0.3; f.data[0] = 0; }
  },
};

function irradiate(ctx: SimCtx, i: number, amp: number): void {
  const e = statusColumns(ctx.enemies);
  e.irradT[i] = 3; e.irradAmp[i] = Math.max(e.irradAmp[i], amp);
}

function pulse(ctx: SimCtx, f: FxRt): void {
  const p = f.params;
  const e = statusColumns(ctx.enemies);
  f.data[0]++; f.data[1] = 1;
  const melt = !!p?.melt && f.data[0] % 5 === 0;
  const light = f.data[0] % 2 === 1;
  if (melt) {
    f.data[2] = 2;
    ctx.events.push({ t: 'burst', kind: 'radianceMeltdown', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: 10, elements: f.elements, power: 1 });
    const n = queryCircle(ctx, f.x, f.z, 10 * CAST.area, QX);
    for (let j = 0; j < n; j++) {
      const i = QX[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const take = Math.floor(e.poisonN[i] * 0.3);
      e.poisonN[i] -= take;
      Object.assign(S, fxSpec(f, p!.melt + 3 * take));
      S.originX = f.x; S.originZ = f.z; S.purge = true;
      hitEnemy(ctx, i, S);
    }
    return;
  }
  const n = queryCircle(ctx, f.x, f.z, f.radius, QX);
  if (light) {
    f.data[2] = 0;
    ctx.events.push({ t: 'burst', kind: 'radianceLight', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: LIGHT, power: 1 });
    Object.assign(S, fxSpec(f));
    S.elements = LIGHT; S.split = undefined; S.purge = true; S.originX = f.x; S.originZ = f.z;
    for (let j = 0; j < n; j++) {
      const i = QX[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      hitEnemy(ctx, i, S);
      if (e.state[i] === EnemyState.Alive) irradiate(ctx, i, p?.amp ?? 0);
    }
    worldReaction(ctx, f.x, f.z, f.radius, 'light', f.depth);
  } else {
    f.data[2] = 1;
    ctx.events.push({ t: 'burst', kind: 'radiancePoison', x: f.x, y: gy(ctx, f.x, f.z) + 0.5, z: f.z, radius: f.radius, elements: f.elements, power: 1 });
    const minus = ctx.env?.weather === 'rain' ? 1 : 0;
    const prev = setStatusSource(statusSourceIndex(ctx, ID));
    for (let j = 0; j < n; j++) {
      const i = QX[j];
      if (e.state[i] !== EnemyState.Alive) continue;
      const st = (e.irradT[i] > 0 ? 3 : 1) - minus;
      if (st > 0) applyStatus(ctx, i, 'poison', st, 5, f.depth);
    }
    setStatusSource(prev);
    worldReaction(ctx, f.x, f.z, f.radius, 'poison', f.depth);
  }
}

registerSpellFx('toxicRadiance', (ctx, f) => {
  f.power = envelope(f.age, f.life, 0.2, 0.4);
  f.x = ctx.player.x; f.z = ctx.player.z;
  f.data[1] = Math.max(0, f.data[1] - ctx.dt * 3);
  f.tickT -= ctx.dt;
  if (f.tickT > 0 || f.age + 0.1 > f.life) return;
  f.tickT += EVERY;
  pulse(ctx, f);
});

// Irradiated deaths → mini pulse (≤ 6 per second)
const MINI = new WeakMap<SimCtx, { sec: number; n: number }>();
registerDeathWatch((ctx, i, depth) => {
  const e = statusColumns(ctx.enemies);
  if (e.irradT[i] <= 0 || depth > 3) return;
  const p = ownedParams(ctx, ID);
  if (!p) return;
  let src: FxRt | null = null;
  for (const o of ctx.fx.active) if (o.alive && o.beh === 'toxicRadiance') { src = o; break; }
  if (!src) return;
  let b = MINI.get(ctx);
  if (!b) { b = { sec: -1, n: 0 }; MINI.set(ctx, b); }
  const sec = Math.floor(ctx.time);
  if (b.sec !== sec) { b.sec = sec; b.n = 0; }
  if (b.n >= 6) return;
  b.n++;
  const x = e.x[i], z = e.z[i];
  e.irradT[i] = 0;
  ctx.events.push({ t: 'burst', kind: 'radianceMini', x, y: gy(ctx, x, z) + 0.5, z, radius: 2.5, elements: src.elements, power: 0.6 });
  const n = queryCircle(ctx, x, z, 2.5, QM);
  const ids: number[] = [];
  for (let j = 0; j < n; j++) if (QM[j] !== i) ids.push(QM[j]);
  Object.assign(S, fxSpec(src, p.mini ?? 20));
  S.noCrit = true; S.originX = x; S.originZ = z; S.depth = Math.min(3, depth + 1);
  for (const k of ids) { hitEnemy(ctx, k, S); if (e.state[k] === EnemyState.Alive) irradiate(ctx, k, p.amp ?? 0); }
});

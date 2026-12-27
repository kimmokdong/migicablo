// plagueSpores 역병 포자 — miasma evolution (tier 1), CASTING MODEL v2 milestone M3 (2026-12-11).
// Same cell as miasma: sustained × none, the MOVEMENT TRAIL (anchor 'miasmaTrail'; cooldown starts when the trail ends,
// mid mana). The trail clouds are miasma's (Poison stacks, env 'poisonCloud' → fire still makes a gas explosion, wind
// pushes them). New: an enemy inside a cloud is SPORED for `sporeDur` s; a spored enemy that dies (any cause) bursts into
// a new poison cloud (r `burstR`, `burstLife` s) — capped at `burstCap` burst clouds alive. ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: trail clouds r2, 4.5 s; spores 4 s; burst cloud r2, 3 s, cap 4 (burst clouds do not spore: no chain).
// Lv2: burst clouds spore too (chain), cap 6; clouds creep toward enemies.
// Lv3: a burst also puffs `burstStacks` Poison stacks onto everything in its radius; burst clouds r2.5.
// fx 'miasmaTrail' / 'miasmaCloud' as miasma. Burst clouds: fx 'miasmaMini' (beh 'miasmaCloud'), n[5] = 1 (mini: no
//   drift / pulse), n[6] = 1 and data[2] = 1 (burst cloud; data[2] readable by presentation, M4). Burst event 'sporeBurst' (x, y ground + 0.5, z, radius = burst r, power 0.7).
import { spreadPower } from '../../../data/spellTraits';
import type { SimCtx } from '../../ctx';
import type { FxRt } from '../../fx';
import { EnemyState } from '../../api';
import { addDynamicEnv } from '../../environment';
import { applyStatus, registerDeathWatch, setStatusSource, statusColumns, statusSourceIndex } from '../../statuses';
import { queryCircle } from '../../spatial';
import { CAST, spawnSpellFx, type SpellBehaviour, gy } from '../common';
import { miasma, CLOUD_HOOK } from './miasma';

const ID = 'plagueSpores';
const QP = new Int32Array(512);

export const plagueSpores: SpellBehaviour = {
  kind: ID,
  cast(ctx, slot, p, t) { miasma.cast(ctx, slot, p, t); },
};

CLOUD_HOOK.fn = (ctx: SimCtx, f: FxRt, buf: Int32Array, n: number) => {
  const p = f.params;
  if (!p?.spores || f.spellId !== ID) return;
  if (f.n[6] === 1 && !p.sporeChain) return;                 // Lv1: burst clouds do not spore
  const e = statusColumns(ctx.enemies);
  const until = ctx.time + (p.sporeDur ?? 4);
  // 새 감염과 사망으로 생긴 구름의 첫 전파만 표시한다. 한 번에 포자 다섯 개까지.
  const burst = f.n[6] === 1 && f.data[3] === 0;
  let points: number[] | undefined;
  for (let j = 0; j < n; j++) {
    const i = buf[j];
    if (e.state[i] !== EnemyState.Alive) continue;
    if ((burst || e.sporeT[i] <= ctx.time) && (!points || points.length < 18)) {
      points ??= [f.x, gy(ctx, f.x, f.z) + (burst ? 1.2 : 0.35), f.z];
      points.push(e.x[i], e.y[i] + 1.35, e.z[i]);
    }
    e.sporeT[i] = Math.max(e.sporeT[i], until);
  }
  if (points) {
    ctx.events.push({ t: 'chain', kind: 'sporeDrift', points, elements: f.elements, power: burst ? 1.25 : 1 });
    f.data[3] = 1;
  }
};

registerDeathWatch((ctx, i, depth) => {
  const e = statusColumns(ctx.enemies);
  if (e.sporeT[i] <= ctx.time) return;
  e.sporeT[i] = 0;
  const slots = ctx.spells?.slots;
  if (!slots) return;
  let k = -1;
  for (let s = 0; s < slots.length; s++) if (slots[s].id === ID) { k = s; break; }
  if (k < 0) return;
  const slot = slots[k];
  const p = slot.def.levels[slot.level - 1];
  const a = ctx.fx.active;
  let alive = 0;
  for (let j = 0; j < a.length; j++) { const o = a[j]; if (o.alive && o.spellId === ID && o.beh === 'miasmaCloud' && o.n[6] === 1) alive++; }
  const spread = spreadPower(ctx.mods.chains);
  if (alive >= (p.burstCap ?? 4) + Math.floor(4 * spread)) return;
  const x = e.x[i], z = e.z[i];
  const r = (p.burstR ?? 2) * (1 + ctx.mods.area + 0.25 * spread);
  const c = spawnSpellFx(ctx, slot, {
    kind: 'miasmaMini', beh: 'miasmaCloud', x, y: 0, z, radius: r, life: p.burstLife ?? 3, dmg: 0, hitEvery: 0, phase: 1,
    owner: k, depth: Math.min(2, depth),
  });
  if (!c) return;
  c.n[5] = 1; c.n[6] = 1; c.data[2] = 1; c.tickT = 0.1;   // data[2] = 1: burst cloud (readable by presentation, M4)
  addDynamicEnv(ctx, 'poisonCloud', x, z, r, c.life, c);
  ctx.events.push({ t: 'burst', kind: 'sporeBurst', x, y: gy(ctx, x, z) + 0.5, z, radius: r, elements: slot.def.elements, power: 0.7 });
  if (p.burstStacks) {
    const n = queryCircle(ctx, x, z, r, QP);
    const prev = setStatusSource(statusSourceIndex(ctx, ID));
    for (let j = 0; j < n; j++) if (QP[j] !== i && e.state[QP[j]] === EnemyState.Alive) applyStatus(ctx, QP[j], 'poison', p.burstStacks, 5, Math.min(2, depth));
    setStatusSource(prev);
  }
});

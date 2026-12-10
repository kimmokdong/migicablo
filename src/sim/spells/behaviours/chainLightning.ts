// [W3] chainLightning 연쇄 번개 — SPELL_DATABASE §1.4. Instant chain from Strongest ≤ 12 m, jumps to the nearest unhit
// enemy ≤ jumpR, ×0.88 per jump, 4 targets [+N], Shock, Re-strike 35 % (max 2) when nothing new is in range.
// Lv2 2 bolts (2nd from Nearest) · Lv3 fork 35 %/jump, jump 6 m · Lv4 Overcharge: first target ×2, struck again 0.5 s
// later for 40 %; 6 targets · Lv5 every 5th cast a Sky Bolt on Strongest ≤ 16 m (90 abs + r3 blast 30 abs, Shock).
// Conduct (+1 jump on Shocked), conductiveHull, Crystal Conduct, resonance, fog/mana storm: handled by chainStrike.
// Events: `chain` kind 'chainLightning' per bolt. fx 'skyBolt' (0.3 s, radius = blast r, length = bolt height).
// fx 'chainEcho' (beh 'chainEcho', 0.5 s, invisible timer; emits a `chain` 'chainLightning' strike on expiry).
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import { resolveEnemy } from '../../enemyStore';
import { EnemyState } from '../../api';
import { hitEnemy } from '../../combat';
import { nearestEnemy, strongestEnemy, queryCircle } from '../../spatial';
import { worldReaction } from '../../environment';
import { CAST, chainReset, chainStrike, chainMark, nearestUnvisited, fxSpec, slotSpec, Q, spawnSpellFx, envelope, type ChainOpts, type SpellBehaviour, registerSpellFx, gy } from '../common';

const OPTS: ChainOpts = { kind: 'chainLightning', elements: ['lightning'], jumps: 3, jumpR: 5, falloff: 0.88, fork: 0, fromX: 0, fromY: 0, fromZ: 0, restrike: 0.35 };
const ST_SKY = 0;              // slot.state[0] = casts counted for the Sky Bolt
const SKY_RANGE = 16, SKY_R = 3, ECHO_T = 0.5, ECHO_FRAC = 0.4;

function bolt(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, start: number): void {
  const e = ctx.enemies, pl = ctx.player;
  chainReset();
  const spec = slotSpec(slot, p.dmg);
  spec.status = 'shock'; spec.originX = pl.x; spec.originZ = pl.z;
  OPTS.fromX = pl.x; OPTS.fromY = pl.y + 1.4; OPTS.fromZ = pl.z;
  const sx = e.x[start], sz = e.z[start];
  if (!p.overcharge) {
    chainStrike(ctx, start, spec, OPTS);
  } else {
    // Overcharge: first target ×2 (own segment), the chain continues from it at the normal falloff
    const sid = e.id[start];
    const fy = e.y[start] + 1;
    chainMark(sid);
    spec.amount = p.dmg * 2;
    hitEnemy(ctx, start, spec);
    ctx.events.push({ t: 'chain', kind: 'chainLightning', points: [OPTS.fromX, OPTS.fromY, OPTS.fromZ, sx, fy, sz], elements: OPTS.elements, power: 1.3 });
    const echo = spawnSpellFx(ctx, slot, { kind: 'chainEcho', beh: 'chainEcho', x: sx, y: 1, z: sz, radius: 0.5, life: ECHO_T, dmg: p.dmg * ECHO_FRAC });
    if (echo) { echo.targetId = sid; echo.targetIdx = start; }
    const next = nearestUnvisited(ctx, sx, sz, OPTS.jumpR);
    if (next >= 0) {
      const j = OPTS.jumps;
      OPTS.jumps = Math.max(0, j - 1); OPTS.fromX = sx; OPTS.fromY = fy; OPTS.fromZ = sz;
      spec.amount = p.dmg * OPTS.falloff; spec.chain = true;
      chainStrike(ctx, next, spec, OPTS);
      OPTS.jumps = j;
    }
  }
  worldReaction(ctx, sx, sz, 1.2, 'lightning', 0);
}

export const chainLightning: SpellBehaviour = {
  kind: 'chainLightning',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const e = ctx.enemies;
    OPTS.elements = slot.def.elements as typeof OPTS.elements;
    OPTS.jumps = (p.chains ?? 3) + CAST.chains;
    OPTS.jumpR = (p.jumpR ?? 5) * Math.sqrt(CAST.area);
    OPTS.falloff = p.falloff ?? 0.88;
    OPTS.fork = p.fork ?? 0;
    // Lv5 "revisit each hit target once at 50 %" is approximated by a 50 % re-strike (chainStrike has no revisit mode)
    OPTS.restrike = Math.max(p.restrike ?? 0, p.revisit ?? 0);
    const bolts = p.bolts ?? 1;
    for (let b = 0; b < bolts; b++) {
      const start = b === 0 ? t.idx : nearestEnemy(ctx, pl.x, pl.z, CAST.range);
      if (start < 0 || e.state[start] !== EnemyState.Alive) continue;
      bolt(ctx, slot, p, start);
    }
    if (p.skyEvery) {
      slot.state[ST_SKY] += 1;
      if (slot.state[ST_SKY] >= p.skyEvery) {
        const i = strongestEnemy(ctx, pl.x, pl.z, SKY_RANGE);
        if (i >= 0) {
          slot.state[ST_SKY] = 0;
          skyBolt(ctx, slot, p, i);
        }
      }
    }
  },
};

function skyBolt(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, i: number): void {
  const e = ctx.enemies;
  const x = e.x[i], z = e.z[i];
  const r = SKY_R * CAST.area;
  ctx.events.push({ t: 'burst', kind: 'skyBolt', x, y: gy(ctx, x, z) + 0.2, z, radius: r, elements: slot.def.elements, power: 1 });
  ctx.events.push({ t: 'chain', kind: 'skyBolt', points: [x, e.y[i] + 16, z, x, e.y[i] + 0.5, z], elements: slot.def.elements, power: 1 });
  spawnSpellFx(ctx, slot, { kind: 'skyBolt', x, y: 0, z, radius: r, length: 16, life: 0.3, dmg: 0 });
  const id = e.id[i];
  const spec = slotSpec(slot, p.skyDmg);
  spec.status = 'shock'; spec.originX = x; spec.originZ = z; spec.heavy = true;
  hitEnemy(ctx, i, spec);
  // blast 30 to everyone else within r3 (the struck target only takes the bolt)
  const s2 = slotSpec(slot, p.skyBlast);
  s2.status = 'shock'; s2.originX = x; s2.originZ = z; s2.knock = 3;
  const n = queryCircle(ctx, x, z, r, Q);
  for (let k = 0; k < n; k++) {
    const t = Q[k];
    if (e.state[t] !== EnemyState.Alive || e.id[t] === id) continue;
    hitEnemy(ctx, t, s2);
  }
  worldReaction(ctx, x, z, r, 'lightning', 0);
}

registerSpellFx('skyBolt', (_ctx, f) => { f.power = envelope(f.age, f.life, 0, 0.25); });

/** Overcharge echo: 0.5 s after the first strike, hit the same target again for 40 %. */
registerSpellFx('chainEcho', (ctx, f) => {
  f.power = 0;
  if (f.age + ctx.dt < f.life) return;
  const i = resolveEnemy(ctx.enemies, f.targetId, f.targetIdx);
  if (i < 0) return;
  const e = ctx.enemies;
  const s = fxSpec(f);
  s.status = 'shock';
  ctx.events.push({ t: 'chain', kind: 'chainLightning', points: [e.x[i], e.y[i] + 6, e.z[i], e.x[i], e.y[i] + 1, e.z[i]], elements: f.elements, power: 0.7 });
  hitEnemy(ctx, i, s);
});

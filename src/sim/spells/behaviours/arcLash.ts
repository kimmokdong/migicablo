// arcLash 뇌격 사슬 — chainLightning evolution (tier 1), CASTING MODEL v2 milestone M2 (2026-12-11).
// Same cell as chainLightning: TAP × direction since combat v3 (2026-12-12), 12–13 mana, cd ~1.2 s (was rapid, 0 mana). The bolt
// runs along the aim line to the first enemy within MANA.lineAssist (+ radius) of it, then chains with MORE jumps; every
// jump may FORK (`fork` chance: the jump also strikes a second target); after the chain ends the FIRST target is struck
// again (`restrike` × dmg, `echo` s later). Nothing on the line: one bolt to max range (miss, power 0.5) + a lightning
// world reaction there. Conduct / conductiveHull / Crystal Conduct / weather jump bonuses come from chainStrike.
// ALL NUMBERS ARE PLACEHOLDERS.
// Lv1: 5 jumps, fork 30 %, re-strike 60 %.
// Lv2: 6 jumps, fork 50 %, two bolts (the 2nd 0.12 rad off the aim, side alternating per cast).
// Lv3: 7 jumps; the re-strike chains again to `echoChain` more enemies (preferring none already struck by it).
// Events: `chain` kind 'arcLash' per bolt (player chest → targets; forks are their own 2-point 'arcLash' chains at
//   power 0.7); re-strike = vertical `chain` 'arcLash' (first target +6 m → chest, power 0.8) + its Lv3 chain.
// fx 'chainEcho' (beh 'arcLashEcho'): invisible timer (power 0) on the first target; fires the re-strike on expiry.
import type { SimCtx, SpellSlotRt } from '../../ctx';
import type { SpellLevel } from '../../../data/defs';
import { resolveEnemy } from '../../enemyStore';
import { hitEnemy } from '../../combat';
import { worldReaction } from '../../environment';
import { MANA } from '../../../data/spells/cast';
import { CAST, chainReset, chainStrike, chainMark, nearestUnvisited, fxSpec, slotSpec, spawnSpellFx, type ChainOpts, type SpellBehaviour, registerSpellFx, gy } from '../common';
import { firstOnLine } from './chainLightning';

const OPTS: ChainOpts = { kind: 'arcLash', elements: ['lightning'], jumps: 5, jumpR: 6, falloff: 0.9, fork: 0.3, fromX: 0, fromY: 0, fromZ: 0, restrike: 0 };
const BOLT_SPREAD = 0.12;
const ECHO_OPTS: ChainOpts = { kind: 'arcLash', elements: ['lightning'], jumps: 1, jumpR: 6, falloff: 0.9, fork: 0, fromX: 0, fromY: 0, fromZ: 0, power: 0.8 };

function bolt(ctx: SimCtx, slot: SpellSlotRt, p: SpellLevel, start: number): void {
  const e = ctx.enemies, pl = ctx.player;
  chainReset();
  const spec = slotSpec(slot, p.dmg);
  spec.status = 'shock'; spec.originX = pl.x; spec.originZ = pl.z;
  OPTS.fromX = pl.x; OPTS.fromY = pl.y + 1.4; OPTS.fromZ = pl.z;
  const sx = e.x[start], sz = e.z[start], sid = e.id[start];
  chainStrike(ctx, start, spec, OPTS);
  worldReaction(ctx, sx, sz, 1.2, 'lightning', 0);
  if (p.restrike) {
    const echo = spawnSpellFx(ctx, slot, { kind: 'chainEcho', beh: 'arcLashEcho', x: sx, y: 1, z: sz, radius: 0.5, life: p.echo ?? 0.35, dmg: p.dmg * p.restrike, power: 0 });
    if (echo) { echo.targetId = sid; echo.targetIdx = start; echo.n[0] = OPTS.jumpR; }
  }
}

export const arcLash: SpellBehaviour = {
  kind: 'arcLash',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    OPTS.elements = slot.def.elements as typeof OPTS.elements;
    OPTS.jumps = (p.chains ?? 5) + CAST.chains;
    OPTS.jumpR = (p.jumpR ?? 6) * Math.sqrt(CAST.area);
    OPTS.falloff = p.falloff ?? 0.9;
    OPTS.fork = p.fork ?? 0;
    OPTS.restrike = 0;
    const bolts = p.bolts ?? 1;
    for (let b = 0; b < bolts; b++) {
      const off = b === 0 ? 0 : (slot.castCount & 1 ? BOLT_SPREAD : -BOLT_SPREAD) * b;
      const c = Math.cos(off), s = Math.sin(off);
      const dx = t.dx * c + t.dz * s, dz = -t.dx * s + t.dz * c;
      const start = firstOnLine(ctx, pl.x, pl.z, dx, dz, CAST.range, MANA.lineAssist);
      if (start < 0) {
        if (b === 0) {
          const ex = pl.x + dx * CAST.range, ez = pl.z + dz * CAST.range;
          ctx.events.push({ t: 'chain', kind: 'arcLash', points: [pl.x, pl.y + 1.4, pl.z, ex, gy(ctx, ex, ez) + 0.3, ez], elements: OPTS.elements, power: 0.5 });
          worldReaction(ctx, ex, ez, 1.2, 'lightning', 0);
        }
        continue;
      }
      bolt(ctx, slot, p, start);
    }
  },
};

/** Re-strike the first target; Lv3 chains on from it. */
registerSpellFx('arcLashEcho', (ctx, f) => {
  f.power = 0;
  if (f.age + ctx.dt < f.life) return;
  const i = resolveEnemy(ctx.enemies, f.targetId, f.targetIdx);
  if (i < 0) return;
  const e = ctx.enemies;
  const s = fxSpec(f);
  s.status = 'shock'; s.statusPower = 1; s.statusDur = 3; s.chain = true; s.noRefund = true;
  ctx.events.push({ t: 'chain', kind: 'arcLash', points: [e.x[i], e.y[i] + 6, e.z[i], e.x[i], e.y[i] + 1, e.z[i]], elements: f.elements, power: 0.8 });
  const x = e.x[i], z = e.z[i], y = e.y[i] + 1;
  hitEnemy(ctx, i, s);
  const more = f.params?.echoChain ?? 0;
  if (more <= 0) return;
  chainReset();
  chainMark(f.targetId);
  const next = nearestUnvisited(ctx, x, z, f.n[0] || 6);
  if (next < 0) return;
  const o = ECHO_OPTS;
  o.elements = f.elements as typeof o.elements; o.jumps = more - 1; o.jumpR = f.n[0] || 6; o.falloff = f.params?.falloff ?? 0.9;
  o.fromX = x; o.fromY = y; o.fromZ = z;
  chainStrike(ctx, next, s, o);
});

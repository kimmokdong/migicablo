// [W3] chainLightning 연쇄 번개 — instant strike + jumps (shock). Lv2 +2 jumps, Lv3 forks (35 % per jump), Lv4 two
// strikes per cast (the 2nd starts at the nearest enemy), Lv5 every 4th cast a sky bolt AoE at the first target.
// Lightning resonance: +2 jumps. Conductive-hull enemies extend the chain by 1.
// Emits `chain` events kind 'chainLightning' (player hand → targets). Sky bolt: fx 'skyBolt' (0.35 s, radius = AoE)
// + burst 'skyBolt'.
import { nearestEnemy } from '../../spatial';
import { worldReaction, resonanceAmt } from '../../environment';
import { CAST, chainReset, chainStrike, hitCircle, slotSpec, spawnSpellFx, envelope, type ChainOpts, type SpellBehaviour, registerSpellFx, gy, Y_OFF } from '../common';

const OPTS: ChainOpts = { kind: 'chainLightning', elements: ['lightning'], jumps: 3, jumpR: 5, falloff: 0.85, fork: 0, fromX: 0, fromY: 0, fromZ: 0 };

export const chainLightning: SpellBehaviour = {
  kind: 'chainLightning',
  cast(ctx, slot, p, t) {
    const pl = ctx.player;
    const e = ctx.enemies;
    OPTS.elements = slot.def.elements as typeof OPTS.elements;
    OPTS.jumps = (p.chains ?? 3) + CAST.chains + Math.round(resonanceAmt(ctx, 'lightning', 'chains'));
    OPTS.jumpR = (p.radius ?? 5) * Math.sqrt(CAST.area);
    OPTS.falloff = p.falloff ?? 0.85;
    OPTS.fork = p.fork ? 0.35 : 0;
    OPTS.fromX = pl.x; OPTS.fromY = pl.y + 1.4; OPTS.fromZ = pl.z;
    const strikes = (p.strikes ?? 1);
    const first = t.idx;
    for (let s = 0; s < strikes; s++) {
      const start = s === 0 ? first : nearestEnemy(ctx, pl.x, pl.z, CAST.range);
      if (start < 0) continue;
      chainReset();
      const spec = slotSpec(slot, p.dmg);
      spec.status = 'shock'; spec.originX = pl.x; spec.originZ = pl.z;
      chainStrike(ctx, start, spec, OPTS);
      worldReaction(ctx, e.x[start], e.z[start], 1.2, 'lightning', 0);
    }
    if (p.skyEvery && (slot.castCount + 1) % p.skyEvery === 0 && first >= 0) {
      const x = e.x[first], z = e.z[first];
      const r = (p.skyRadius ?? 3.4) * CAST.area;
      ctx.events.push({ t: 'burst', kind: 'skyBolt', x, y: gy(ctx, x, z) + 0.2, z, radius: r, elements: slot.def.elements, power: 1 });
      ctx.events.push({ t: 'chain', kind: 'skyBolt', points: [x, e.y[first] + 16, z, x, e.y[first] + 0.5, z], elements: slot.def.elements, power: 1 });
      spawnSpellFx(ctx, slot, { kind: 'skyBolt', x, y: 0, z, radius: r, length: 16, life: 0.35, dmg: 0 });
      const spec = slotSpec(slot, p.dmg * 2);
      spec.status = 'shock'; spec.originX = x; spec.originZ = z; spec.knock = 3;
      hitCircle(ctx, x, z, r, spec, null);
      worldReaction(ctx, x, z, r, 'lightning', 0);
    }
  },
};

registerSpellFx('skyBolt', (_ctx, f) => { f.power = envelope(f.age, f.life, 0, 0.25); });

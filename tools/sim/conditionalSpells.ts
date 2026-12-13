// node --import tsx tools/sim/conditionalSpells.ts
// 처치가 필요한 마법은 적 체력과 마무리 공격 유무를 분리한다. 마나를 공유하는 조합과 보조 마법 단독을 같은 시드에서 비교한다.
import { fileURLToPath } from 'node:url';
import { SPELLS } from '../../src/data/spells';
import { arena } from './spellTable';

const effects = {
  plagueThralls: { event: 'thrallRise', kind: 'plagueThrall' },
  plagueSpores: { event: 'sporeBurst', kind: 'miasmaMini' },
} as const;
type Spell = keyof typeof effects;

export function conditionalRun(id: Spell, seed: string, hpMul: number, partner?: string, seconds = 45) {
  const ids = partner ? [id, partner] : [id];
  let triggers = 0, active = 0, peak = 0;
  const opts = { seed, hpMul, seconds, real: true, pack: 'L', move: 'kite', mana: 'regen' } as const;
  const spells = ids.map(key => ({ id: key, level: SPELLS[key].maxLevel }));
  const run = arena({ ...opts, spells, hold: ids, observe(sim, events) {
    for (const e of events) if (e.t === 'burst' && e.kind === effects[id].event) triggers++;
    let count = 0;
    for (const fx of sim.ctx.fx.active) if (fx.alive && fx.spellId === id && fx.kind === effects[id].kind) count++;
    if (count) active += sim.ctx.dt;
    peak = Math.max(peak, count);
  } });
  const control = partner ? arena({ ...opts, spells: spells.slice(1), hold: [partner] }) : undefined;
  return { kills: run.kills, triggers, peak, uptime: active / seconds, dps: run.hp / seconds,
    addedDps: control ? (run.hp - control.hp) / seconds : null };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const median = (a: number[]) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  for (const id of Object.keys(effects) as Spell[]) {
    for (const hp of [24, 1]) for (const partner of [undefined, 'fireball', 'chainLightning']) {
      const runs = ['a', 'b', 'c'].map(s => conditionalRun(id, s, hp, partner));
      const mid = (key: 'kills' | 'triggers' | 'peak' | 'uptime' | 'dps') => median(runs.map(r => r[key]));
      console.log(JSON.stringify({ id, hp, partner: partner ?? null, kills: mid('kills'), triggers: mid('triggers'),
        peak: mid('peak'), uptimePct: Math.round(mid('uptime') * 100), dps: Math.round(mid('dps')),
        addedDps: partner ? Math.round(median(runs.map(r => r.addedDps!))) : null }));
    }
  }
}

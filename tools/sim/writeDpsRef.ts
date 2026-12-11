// Writes src/data/spells/dpsRef.ts (FX_CONTRACT §9.10) from spellTable --json outputs: per spell and level, the
// median pack damage per second of the spell alone in the budget-mode reference fight (Val.hps.med).
//   npx tsx tools/sim/writeDpsRef.ts out1.json [out2.json …]
// Every level of every spell must be present (run spellTable with --levels all); a missing level is interpolated
// geometrically between its measured neighbours and reported.
import { readFileSync, writeFileSync } from 'node:fs';
import { SPELLS } from '../../src/data/spells';
import type { Meas } from './spellTable';

const rows: Meas[] = process.argv.slice(2).flatMap(f => JSON.parse(readFileSync(f, 'utf8')) as Meas[]);
const by = new Map<string, Map<number, number>>();
for (const r of rows) {
  const v = r.val?.hps?.med;
  if (!(v > 0)) continue;
  (by.get(r.id) ?? by.set(r.id, new Map()).get(r.id)!).set(r.level, v);
}
const out: string[] = [];
const missing: string[] = [];
for (const id of Object.keys(SPELLS).sort()) {
  const m = by.get(id);
  if (!m) { missing.push(id); continue; }
  const n = SPELLS[id].maxLevel;
  const vals: number[] = [];
  for (let l = 1; l <= n; l++) {
    let v = m.get(l);
    if (v === undefined) {
      const lo = [...m.keys()].filter(k => k < l).sort((a, b) => b - a)[0], hi = [...m.keys()].filter(k => k > l).sort((a, b) => a - b)[0];
      v = lo !== undefined && hi !== undefined ? m.get(lo)! * (m.get(hi)! / m.get(lo)!) ** ((l - lo) / (hi - lo)) : m.get(lo ?? hi)!;
      missing.push(`${id} Lv${l} (interpolated)`);
    }
    vals.push(Math.round(v));
  }
  out.push(`  ${id}: [${vals.join(', ')}],`);
}
const head = readFileSync('src/data/spells/dpsRef.ts', 'utf8').split('export const DPS_REF')[0];
writeFileSync('src/data/spells/dpsRef.ts', `${head}export const DPS_REF: Readonly<Record<string, readonly number[]>> = {\n${out.join('\n')}\n};\n`);
console.log(`wrote ${out.length} spells${missing.length ? `; missing: ${missing.join(', ')}` : ''}`);

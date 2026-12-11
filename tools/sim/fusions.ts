// Fusion sheet (casting model v2, milestone M5): the forced fusion path for every registered fusion, one row per fusion
// and level. Usage: npx tsx tools/sim/fusions.ts [--only id,id] [--minutes 3] [--levels 1] (fusions are one complete form since 2026-12-12)
// Columns: id · 이름 · cell (input × aim) · mana class and cost (per cast; per second for channels) · casts · mana spent ·
// total damage · damage per mana · kills · peak live entities (fx of the spell + dynamic world objects) · failures.
import { registeredFusions, runForcedFusion, type FusionRun } from './fusionHarness';

const argv = process.argv.slice(2);
const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const only = arg('--only')?.split(',').map(s => s.trim()).filter(Boolean);
const minutes = Number(arg('--minutes') ?? 2);
const levels = (arg('--levels') ?? '1').split(',').map(Number);

const rows: FusionRun[] = [];
for (const r of registeredFusions()) {
  if (only && !only.includes(r.result)) continue;
  for (const lv of levels) {
    const t0 = performance.now();
    const res = runForcedFusion(r, lv, { seconds: minutes * 60 });
    rows.push(res);
    process.stderr.write(`${r.result} F${lv} ${((performance.now() - t0) / 1000).toFixed(1)} s\n`);
  }
}
const head = ['id', '이름', 'F', 'cell', 'mana', 'casts', 'spent', 'damage', 'dmg/mana', 'kills', 'peak', 'result'];
const body = rows.map(r => [
  r.id, r.nameKo, String(r.level), `${r.input} × ${r.aim}`, `${r.manaClass} ${r.cost}${r.input === 'channel' ? '/s' : ''}`,
  String(r.casts), String(Math.round(r.manaSpent)), String(r.damage), String(r.dmgPerMana), String(r.kills),
  String(r.peakEntities), r.failures.length ? 'FAIL: ' + r.failures.join(' ; ') : 'ok',
]);
console.log(`| ${head.join(' | ')} |`);
console.log(`|${head.map(() => '---').join('|')}|`);
for (const b of body) console.log(`| ${b.join(' | ')} |`);
const bad = rows.filter(r => r.failures.length).length;
console.log(`\n${rows.length} runs (${minutes} min each), ${bad} with failures`);
if (bad) process.exitCode = 1;

import { RngStreams } from '../../src/core/rng';
import { rollPatterns } from '../../src/world/generator/patterns';
import { makeOutline } from '../../src/world/generator/layout';
const seed = process.argv[2] ?? 'sheet-3';
const rs = new RngStreams(seed);
const p = rollPatterns(rs.get('world:pattern'));
console.log(p.dominant, p.secondary, p.outline, p.islandTarget, p.margin, p.minVoid);
const st = new RngStreams(seed);
const o = makeOutline(st.get('world:layout'), p.outline);
let inside = 0; for (let z = -170; z <= 170; z += 10) { let row = ''; for (let x = -170; x <= 170; x += 5) { const v = o.value(x, z); row += v > 20 ? '#' : v > 0 ? '+' : '.'; if (v > 0) inside++; } console.log(row); }
console.log('cx', o.cx, o.cz, 'inside', inside);

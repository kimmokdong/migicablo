import { RngStreams } from '../../src/core/rng';
import { rollPatterns } from '../../src/world/generator/patterns';
import { buildLayout } from '../../src/world/generator/layout';
import { rasterize, RP } from '../../src/world/generator/raster';
import * as D from '../../src/world/generator/dressing';
import * as PO from '../../src/world/generator/pois';
import { seedNum } from '../../src/world/generator/dmath';
import { generateWorld, validateWorld } from '../../src/world/index';
const T: Record<string, number> = {};
const tm = (k: string, f: () => void) => { const t = performance.now(); f(); T[k] = (T[k] ?? 0) + performance.now() - t; };
for (let i = 0; i < 10; i++) {
  const seed = 'p' + i, st = new RngStreams(seed);
  const params = rollPatterns(st.get('world:pattern'));
  let plan: any; tm('layout', () => { plan = buildLayout(st.get('world:layout'), params, seedNum(seed)); });
  const n = 384, s = 385;
  const g: any = { seed, attemptSeed: seed, streams: st, plan, n, s, half: 192, land: new Float32Array(s * s), height: new Float32Array(s * s), walk: new Uint8Array(n * n), surface: new Uint8Array(n * n), region: new Int16Array(n * n), floorDist: new Float32Array(n * n), ridge: new Float32Array(n * n), keep: new Uint8Array(n * n), occ: new Uint8Array(n * n), props: [], colliders: [], propColliders: [], pois: [], envObjects: [], log: [] };
  tm('raster', () => rasterize(g));
  tm('struct', () => { D.markCorridors(g); D.placeStructures(g, st.get('a')); });
  let ctx: any; tm('poictx', () => { ctx = PO.poiContext(g); });
  tm('pois', () => { const s2 = PO.chooseSeals(g, st.get('b'), ctx); PO.placePois(g, st.get('b'), ctx, s2, ['fire', 'water', 'ice', 'earth', 'light', 'dark', 'wind']); });
  tm('dress', () => { const r = st.get('c'); D.dressNodes(g, r); D.dressLinks(g, r); D.dressFiller(g, r); D.dressEdges(g, r); });
}
for (const k in T) T[k] = Math.round(T[k] / 10);
console.log(T); for (const k in RP) RP[k] = Math.round(RP[k] / 10); console.log(RP);
let tv = 0; const w = generateWorld('p0', { noRepair: true, maxAttempts: 0 }); const t = performance.now(); for (let i = 0; i < 5; i++) validateWorld(w); tv = (performance.now() - t) / 5;
console.log('validate', Math.round(tv), 'gen total', w.stats.genMs);


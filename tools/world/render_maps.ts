// Top-down debug maps of generated worlds.
//   npx tsx tools/world/render_maps.ts --seeds a,b,c [--out tools/world/out/maps] [--sheet 12] [--scale 2] [--no-graph]
// Per seed: surface colours × hillshade, void, Blocked hatching, props as oriented footprints (by category), colliders,
// POI icons (seal rings, core, chests…), graph overlay (nodes + links by kind). `--sheet N` also writes a contact sheet
// of N seeds (sheet_<prefix>.png) so pattern variety can be judged at a glance.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld, validateWorld } from '../../src/world/index';
import { spec } from '../../src/world/generator/catalogue';
import { Surface, Walk, type WorldData } from '../../src/world/types';
import { ELEMENTS } from '../../src/data/elements';
import { Canvas, type RGB } from './lib/canvas';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) args.set(a.slice(2), process.argv[i + 1]?.startsWith('--') || i + 1 >= process.argv.length ? 'true' : process.argv[++i]); }
const outDir = resolve(root, args.get('out') ?? 'tools/world/out/maps');
const sheetN = args.has('sheet') ? +(args.get('sheet') || 12) : 0;
const seeds = (args.get('seeds') ?? (sheetN ? '' : 'map-0,map-1,map-2')).split(',').filter(Boolean);
if (sheetN && seeds.length < sheetN) { const p = args.get('prefix') ?? 'sheet-'; for (let i = seeds.length; i < sheetN; i++) seeds.push(`${p}${i}`); }
const scale = +(args.get('scale') ?? 2), graph = !args.has('no-graph');

const SURF: Record<number, RGB> = {
  [Surface.Flagstone]: [176, 166, 152], [Surface.Cobble]: [146, 134, 124], [Surface.Grass]: [92, 124, 62], [Surface.Dirt]: [128, 104, 78],
  [Surface.Rock]: [108, 102, 110], [Surface.Water]: [70, 122, 160], [Surface.CrystalGround]: [118, 112, 176], [Surface.Rune]: [196, 176, 120],
};
const CAT: Record<string, RGB> = {
  pillar: [236, 226, 206], pillar_broken: [210, 200, 182], pillar_fallen: [200, 190, 170], arch: [250, 236, 200], colonnade: [250, 236, 200],
  wall: [222, 210, 186], wall_corner: [222, 210, 186], stairs: [230, 190, 120], plinth: [210, 200, 190], obelisk: [240, 220, 160],
  brazier: [255, 150, 60], banner: [200, 60, 60], bridge: [205, 165, 110], temple: [255, 240, 200], floor_debris: [190, 182, 170],
  rock: [84, 80, 78], cliff: [70, 66, 66], crystal: [120, 226, 255], rubble: [150, 140, 130], landmark: [255, 210, 80], poi: [255, 230, 120], decor: [235, 225, 210],
};
const POI: Record<string, RGB> = {
  start: [80, 255, 120], seal: [80, 240, 255], core: [255, 80, 220], chest: [255, 215, 60], guardedChest: [255, 140, 30], altar: [255, 255, 255],
  crucible: [255, 60, 60], cursedAltar: [170, 70, 255], spring: [60, 150, 255], tablet: [235, 235, 235], resCrystal: [150, 220, 255],
};
const LINK: Record<string, RGB> = { ground: [255, 255, 255], ramp: [255, 240, 120], stairs: [255, 160, 60], bridge: [255, 120, 60], causeway: [120, 255, 140] };
const hex = (c: number): RGB => [(c >> 16) & 255, (c >> 8) & 255, c & 255];

export function renderMap(w: WorldData, S: number, withGraph: boolean): Canvas {
  const n = w.cells, s = n + 1, half = n / 2, cv = new Canvas(n * S, n * S, [14, 18, 34]);
  const H = w.height;
  let hmin = Infinity, hmax = -Infinity;
  for (let i = 0; i < n * n; i++) if (w.walk[i] !== Walk.Void) { const x = i % n, z = (i - x) / n, h = H[z * s + x]; hmin = Math.min(hmin, h); hmax = Math.max(hmax, h); }
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const i = z * n + x, v = z * s + x;
    const l = (w.land[v] + w.land[v + 1] + w.land[v + s] + w.land[v + s + 1]) / 4;
    let c: RGB;
    if (l <= 0) { const d = Math.min(1, -l / 8); c = [14 + 16 * (1 - d), 18 + 22 * (1 - d), 34 + 40 * (1 - d)]; }
    else {
      const base = SURF[w.surface[i]] ?? [100, 100, 100];
      const dx = (H[v + 1] + H[v + s + 1] - H[v] - H[v + s]) / 2, dz = (H[v + s] + H[v + s + 1] - H[v] - H[v + 1]) / 2;
      const shade = Math.max(0.35, Math.min(1.5, 1 + (-dx - dz) * 0.45));
      const elev = 0.82 + 0.36 * ((H[v] - hmin) / Math.max(1, hmax - hmin));
      c = [base[0] * shade * elev, base[1] * shade * elev, base[2] * shade * elev];
      if (w.walk[i] === Walk.Blocked) c = [c[0] * 0.62, c[1] * 0.58, c[2] * 0.6];
      if (w.walk[i] === Walk.Void) c = [c[0] * 0.5, c[1] * 0.5, c[2] * 0.7];
    }
    for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
      let cc = c;
      if (w.walk[i] === Walk.Blocked && ((x * S + sx + z * S + sy) % 6) === 0) cc = [c[0] * 0.6, c[1] * 0.6, c[2] * 0.6];
      cv.px(x * S + sx, z * S + sy, cc.map((q) => Math.max(0, Math.min(255, q))) as RGB);
    }
  }
  const P = (x: number, z: number): [number, number] => [(x + half) * S, (z + half) * S];
  // graph underlay
  if (withGraph) {
    for (const l of w.links) { const A = w.nodes[l.a], B = w.nodes[l.b]; const [ax, ay] = P(A.x, A.z), [bx, by] = P(B.x, B.z); cv.line(ax, ay, bx, by, LINK[l.kind] ?? [255, 255, 255], 0.45, Math.max(1, S * 0.8)); }
    for (const nd of w.nodes) { const [x, y] = P(nd.x, nd.z); cv.ring(x, y, nd.radius * S, [255, 255, 255], 0.28, 1); }
    if (S >= 2) for (const nd of w.nodes) { const [x, y] = P(nd.x, nd.z); cv.text(x + nd.radius * S * 0.5, y - nd.radius * S * 0.8, `${nd.id} ${nd.kind.slice(0, 5)}`, [255, 255, 200], 1); }
  }
  // props
  for (const p of w.props) {
    const sp = spec(p.module); if (!sp || /^(DistantIsle|IslandUnder|FloatRock)/.test(p.module)) continue;
    const col = CAT[sp.category] ?? [220, 220, 220];
    const hx = (sp.size[0] / 2) * p.scale, hz = (sp.size[2] / 2) * p.scale, c = Math.cos(p.rotY), s2 = Math.sin(p.rotY);
    const pts = ([[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]] as Array<[number, number]>).map(([lx, lz]) => P(p.x + lx * c + lz * s2, p.z - lx * s2 + lz * c));
    cv.poly(pts, col, sp.category === 'cliff' ? 0.35 : sp.category === 'floor_debris' || sp.category === 'bridge' || sp.category === 'stairs' ? 0.55 : 0.85);
    if (sp.blocksCamera) cv.polyLine(pts, [40, 30, 20], 0.6);
  }
  for (const c of w.colliders) {
    if (c.t === 'circle') { const [x, y] = P(c.x, c.z); cv.ring(x, y, c.r * S, [255, 70, 50], 0.9, 1); }
    else {
      const co = Math.cos(c.rot), si = Math.sin(c.rot);
      cv.polyLine(([[-c.hx, -c.hz], [c.hx, -c.hz], [c.hx, c.hz], [-c.hx, c.hz]] as Array<[number, number]>).map(([lx, lz]) => P(c.x + lx * co + lz * si, c.z - lx * si + lz * co)), [255, 70, 50], 0.9);
    }
  }
  // env objects (small dots)
  for (const e of w.envObjects) { const [x, y] = P(e.x, e.z); cv.circle(x, y, Math.max(1, S * 0.6), e.kind === 'puddle' ? [90, 170, 255] : e.kind === 'heatVent' || e.kind === 'brazier' ? [255, 110, 40] : e.kind === 'crystal' ? [180, 240, 255] : [200, 255, 120], 0.8); }
  // POIs
  for (const p of w.pois) {
    const [x, y] = P(p.x, p.z), c = p.kind === 'altar' && p.element ? hex(ELEMENTS[p.element].core) : POI[p.kind] ?? [255, 255, 255];
    if (p.kind === 'seal') { cv.ring(x, y, 9 * S, c, 0.95, Math.max(2, S)); cv.circle(x, y, 2.5 * S, c); }
    else if (p.kind === 'core') { cv.ring(x, y, 12 * S, c, 0.95, Math.max(2, S)); cv.circle(x, y, 3.5 * S, c); }
    else if (p.kind === 'start') { cv.ring(x, y, 12 * S, c, 0.9, Math.max(2, S)); cv.circle(x, y, 2.5 * S, c); }
    else { cv.circle(x, y, 2.2 * S, [0, 0, 0]); cv.circle(x, y, 1.6 * S, c); }
  }
  return cv;
}

function label(w: WorldData): string[] {
  const m = w.meta!, pat = Object.entries(w.pattern).filter(([, v]) => v > 0.02).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${Math.round(v * 100)}`).join(' + ');
  return [`${w.seed}  ${m.outline}  isl ${w.stats.islands}  a${m.attempt}${m.fallback ? ' fb' : ''}`, pat, `${w.environment.timeOfDay} ${w.environment.weather} res ${w.environment.resonance}  area ${w.stats.walkableCells}`];
}

const maps: Array<{ seed: string; cv: Canvas; w: WorldData }> = [];
const raw = args.has('raw');
for (const seed of seeds) {
  const w = generateWorld(seed, raw ? { noRepair: true, maxAttempts: 0 } : {});
  if (raw) { const r = validateWorld(w); console.log(seed, r.ok ? 'OK' : r.issues.filter((i) => i.hard).map((i) => `${i.rule}: ${i.detail}`).join(' | ')); }
  const cv = renderMap(w, scale, graph);
  label(w).forEach((t, k) => cv.text(6, 6 + k * 10 * Math.max(1, scale - 1), t, [255, 255, 255], Math.max(1, scale - 1)));
  const file = resolve(outDir, `map_${seed.replace(/[^\w#-]/g, '_').replace('#', '_')}.png`);
  cv.save(file);
  console.log(`${seed}: ${w.meta!.dominant}/${w.meta!.secondary} ${w.meta!.outline} islands=${w.stats.islands} props=${w.props.length} → ${file}`);
  maps.push({ seed, cv, w });
}
if (sheetN) {
  const cols = 4, rows = Math.ceil(Math.min(sheetN, maps.length) / cols), cell = 384 + 8;
  const sheet = new Canvas(cols * cell + 8, rows * cell + 8, [8, 8, 12]);
  maps.slice(0, sheetN).forEach((m, k) => {
    const small = renderMap(m.w, 1, graph);
    label(m.w).forEach((t, j) => small.text(4, 4 + j * 9, t, [255, 255, 255], 1));
    sheet.blit(small, 8 + (k % cols) * cell, 8 + Math.floor(k / cols) * cell);
  });
  const file = resolve(outDir, `sheet_${args.get('name') ?? 'main'}.png`);
  sheet.save(file);
  console.log(`contact sheet → ${file}`);
}

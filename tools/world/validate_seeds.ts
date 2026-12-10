// Bulk seed validation for the world generator.
//   npx tsx tools/world/validate_seeds.ts --count 1000 [--prefix seed-] [--raw] [--no-doc] [--verbose]
// Prints pass rates (first attempt / after repair), repair + re-roll histogram, timing percentiles, pattern /
// outline distributions, walkable area, island counts and POI path distances. Writes tools/world/out/report.json and,
// unless --no-doc, the results table between the RESULTS markers in docs/WORLD_GENERATION.md.
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateWorld, validateWorld, worldHash } from '../../src/world/index';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i++) { const a = process.argv[i]; if (a.startsWith('--')) args.set(a.slice(2), process.argv[i + 1]?.startsWith('--') || i + 1 >= process.argv.length ? 'true' : process.argv[++i]); }
const count = +(args.get('count') ?? 200), prefix = args.get('prefix') ?? 'seed-', verbose = args.has('verbose');

const pct = (arr: number[], p: number) => { const s = [...arr].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0; };
const hist = (arr: Array<string | number>) => { const m = new Map<string, number>(); for (const a of arr) m.set(String(a), (m.get(String(a)) ?? 0) + 1); return Object.fromEntries([...m].sort((a, b) => (a[0] < b[0] ? -1 : 1))); };

const rows: any[] = [];
let ok = 0, first = 0, fallback = 0;
const issueCount = new Map<string, number>();
const t0 = Date.now();
for (let i = 0; i < count; i++) {
  const seed = `${prefix}${i}`;
  const w = generateWorld(seed, args.has('raw') ? { noRepair: true, maxAttempts: 0 } : {});
  const r = validateWorld(w);
  const m = w.meta!;
  if (r.ok) ok++;
  if (m.firstPass) first++;
  if (m.fallback) fallback++;
  for (const l of m.repairLog) for (const k of l.replace(/^.*?: /, '').split(',')) if (k && !l.startsWith('repair')) issueCount.set(k, (issueCount.get(k) ?? 0) + 1);
  const pois = (k: string) => w.pois.filter((p) => p.kind === k).length;
  rows.push({
    seed, ok: r.ok, firstPass: m.firstPass, attempt: m.attempt, variant: m.stageVariant, fallback: m.fallback, repairs: w.stats.repairs, ms: w.stats.genMs,
    dominant: m.dominant, secondary: m.secondary, outline: m.outline, islands: w.stats.islands, area: r.metrics.walkableArea,
    nearestSeal: Math.round(r.metrics.nearestSeal), farthestSeal: Math.round(r.metrics.farthestSeal), maxReach: Math.round(r.metrics.maxReach),
    props: w.props.length, colliders: w.colliders.length, env: w.envObjects.length, occlusion: +r.metrics.occlusion.toFixed(3),
    chests: pois('chest') + pois('guardedChest'), altars: pois('altar'), crucibles: pois('crucible'), links: w.links.length,
    bridges: w.links.filter((l) => l.kind === 'bridge').length, stairs: w.links.filter((l) => l.kind === 'stairs').length,
    floating: r.metrics.floating, buried: r.metrics.buried, hash: worldHash(w),
    issues: r.issues.filter((x) => x.hard).map((x) => `${x.rule}: ${x.detail}`),
  });
  if (verbose || !r.ok) console.log(`${seed} ${r.ok ? 'OK ' : 'FAIL'} a${m.attempt}v${m.stageVariant} ${m.dominant}/${m.secondary} ${m.outline} isl=${w.stats.islands} area=${r.metrics.walkableArea} seals=${r.metrics.sealDists.join('/')} ${w.stats.genMs}ms ${r.ok ? '' : r.issues.filter((x) => x.hard).map((x) => x.rule + ':' + x.detail).join(' | ')}`);
  if (!verbose && i % 50 === 49) console.log(`… ${i + 1}/${count}`);
}
const ms = rows.map((r) => r.ms);
const summary = {
  count, passRate: ok / count, firstPassRate: first / count, fallbackRate: fallback / count,
  attempts: hist(rows.map((r) => r.attempt)), stageVariants: hist(rows.map((r) => r.variant)),
  timingMs: { p50: pct(ms, 50), p90: pct(ms, 90), p95: pct(ms, 95), p99: pct(ms, 99), max: Math.max(...ms) },
  firstAttemptFailures: Object.fromEntries([...issueCount].sort((a, b) => b[1] - a[1])),
  dominant: hist(rows.map((r) => r.dominant)), outline: hist(rows.map((r) => r.outline)), islands: hist(rows.map((r) => r.islands)),
  area: { min: Math.min(...rows.map((r) => r.area)), p50: pct(rows.map((r) => r.area), 50), max: Math.max(...rows.map((r) => r.area)) },
  nearestSeal: { min: Math.min(...rows.map((r) => r.nearestSeal)), p50: pct(rows.map((r) => r.nearestSeal), 50), max: Math.max(...rows.map((r) => r.nearestSeal)) },
  farthestSeal: { min: Math.min(...rows.map((r) => r.farthestSeal)), p50: pct(rows.map((r) => r.farthestSeal), 50), max: Math.max(...rows.map((r) => r.farthestSeal)) },
  props: { p50: pct(rows.map((r) => r.props), 50), max: Math.max(...rows.map((r) => r.props)) },
  colliders: { p50: pct(rows.map((r) => r.colliders), 50), max: Math.max(...rows.map((r) => r.colliders)) },
  bridges: hist(rows.map((r) => r.bridges)), stairs: hist(rows.map((r) => r.stairs)),
  occlusion: { p50: pct(rows.map((r) => r.occlusion), 50), max: Math.max(...rows.map((r) => r.occlusion)) },
  wallSeconds: (Date.now() - t0) / 1000,
};
// determinism spot check
const det = rows.slice(0, Math.min(10, rows.length)).every((r) => worldHash(generateWorld(r.seed)) === r.hash);
(summary as any).deterministic = det;
console.log(JSON.stringify(summary, null, 2));
const out = resolve(root, 'tools/world/out');
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, 'report.json'), JSON.stringify({ summary, rows }, null, 1));
console.log(`wrote ${resolve(out, 'report.json')}`);

if (!args.has('no-doc')) {
  const doc = resolve(root, 'docs/WORLD_GENERATION.md');
  if (existsSync(doc)) {
    const s = summary, f = (v: number) => (v * 100).toFixed(1) + '%';
    const table = [
      `<!-- RESULTS:BEGIN (generated by tools/world/validate_seeds.ts --count ${count}) -->`,
      '| Metric | Value |', '|---|---|',
      `| Seeds | ${count} (\`${prefix}0…${prefix}${count - 1}\`) |`,
      `| Pass rate after repair / re-roll | **${f(s.passRate)}** |`,
      `| First-attempt pass (no repair, no re-roll) | ${f(s.firstPassRate)} |`,
      `| Fallback layouts used | ${f(s.fallbackRate)} |`,
      `| Attempt histogram (full re-rolls) | ${JSON.stringify(s.attempts)} |`,
      `| Stage-variant histogram | ${JSON.stringify(s.stageVariants)} |`,
      `| First-attempt failure reasons | ${JSON.stringify(s.firstAttemptFailures)} |`,
      `| Generation time p50 / p95 / p99 / max (ms, Node) | ${s.timingMs.p50} / ${s.timingMs.p95} / ${s.timingMs.p99} / ${s.timingMs.max} |`,
      `| Dominant pattern distribution | ${JSON.stringify(s.dominant)} |`,
      `| Outline distribution | ${JSON.stringify(s.outline)} |`,
      `| Island count distribution | ${JSON.stringify(s.islands)} |`,
      `| Walkable area min / p50 / max (m²) | ${s.area.min} / ${s.area.p50} / ${s.area.max} |`,
      `| Nearest seal path distance min / p50 / max (m) | ${s.nearestSeal.min} / ${s.nearestSeal.p50} / ${s.nearestSeal.max} |`,
      `| Farthest seal path distance min / p50 / max (m) | ${s.farthestSeal.min} / ${s.farthestSeal.p50} / ${s.farthestSeal.max} |`,
      `| Props p50 / max · colliders p50 / max | ${s.props.p50} / ${s.props.max} · ${s.colliders.p50} / ${s.colliders.max} |`,
      `| Bridges per world | ${JSON.stringify(s.bridges)} |`,
      `| Stair links per world | ${JSON.stringify(s.stairs)} |`,
      `| Camera occlusion p50 / max | ${(s.occlusion.p50 * 100).toFixed(1)}% / ${(s.occlusion.max * 100).toFixed(1)}% |`,
      `| Deterministic (10-seed hash re-check) | ${det ? 'yes' : '**NO**'} |`,
      '<!-- RESULTS:END -->',
    ].join('\n');
    const txt = readFileSync(doc, 'utf8');
    const re = /<!-- RESULTS:BEGIN[\s\S]*?<!-- RESULTS:END -->/;
    writeFileSync(doc, re.test(txt) ? txt.replace(re, table) : txt + '\n' + table + '\n');
    console.log('updated docs/WORLD_GENERATION.md results table');
  }
}

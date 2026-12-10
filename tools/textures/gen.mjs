// ARCANE ASCENSION procedural texture generator.
// Usage: node tools/textures/gen.mjs [job ...]      (no args = everything)
// Deterministic: all randomness is seeded; no external images or dependencies.
import { Worker } from 'node:worker_threads';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const outDir = path.join(root, 'public/assets/textures');
const reviewDir = path.join(here, '_review');

export const JOBS = [
  // heaviest first
  'grass', 'flagstone', 'vfx_particles', 'vfx_sigils', 'rock', 'stone', 'masonry', 'cobble', 'dirt', 'gold', 'cloth', 'crystal',
  'vfx_noise', 'vfx_noise2', 'env_clouds', 'env_waterfall', 'vfx_ramps',
];

const want = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const jobs = want.length ? JOBS.filter((j) => want.includes(j)) : JOBS;
if (want.length && jobs.length !== want.length) {
  console.error('unknown job(s):', want.filter((w) => !JOBS.includes(w)).join(', '), '\nknown:', JOBS.join(', '));
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(reviewDir, { recursive: true });

const t0 = performance.now();
const results = {};
const queue = [...jobs];
const pool = Math.min(jobs.length, Math.max(1, os.cpus().length - 1));

function runOne(job) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.mjs', import.meta.url), { workerData: { job, outDir, reviewDir } });
    w.once('message', (m) => resolve(m));
    w.once('error', reject);
    w.once('exit', (code) => code !== 0 && reject(new Error(`${job} exited ${code}`)));
  });
}
async function lane() {
  while (queue.length) {
    const job = queue.shift();
    const r = await runOne(job);
    results[job] = r;
    const kb = Object.values(r.files || {}).reduce((s, b) => s + b, 0) / 1024;
    console.log(`  ${job.padEnd(14)} ${(r.ms / 1000).toFixed(1).padStart(5)} s  ${kb.toFixed(0).padStart(6)} KB`);
  }
}
console.log(`generating ${jobs.length} job(s) on ${pool} worker(s)…`);
await Promise.all(Array.from({ length: pool }, lane));

// manifest (merged so partial runs keep other entries)
const manPath = path.join(outDir, 'textures.json');
let man = {};
try { man = JSON.parse(fs.readFileSync(manPath, 'utf8')); } catch {}
man.generator = 'tools/textures/gen.mjs';
man.sets = man.sets || {};
for (const [job, r] of Object.entries(results)) if (r.meta) man.sets[job] = { ...r.meta, files: Object.keys(r.files) };
const ordered = { generator: man.generator, sets: Object.fromEntries(Object.entries(man.sets).sort()) };
fs.writeFileSync(manPath, JSON.stringify(ordered, null, 2) + '\n');
console.log(`done in ${((performance.now() - t0) / 1000).toFixed(1)} s → ${path.relative(root, outDir)}  (review: ${path.relative(root, reviewDir)})`);

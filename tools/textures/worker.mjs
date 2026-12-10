import { parentPort, workerData } from 'node:worker_threads';

const { job, outDir, reviewDir } = workerData;
const t0 = performance.now();
const mod = await import(`./sets/${job}.mjs`);
const r = (await mod.default({ outDir, reviewDir })) || {};
parentPort.postMessage({ files: r.files || {}, review: r.review, meta: r.meta, ms: performance.now() - t0 });

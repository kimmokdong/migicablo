// Automated browser capture for visual QA (real GPU via installed Chrome).
//
//   node tools/capture/capture.mjs --url "http://127.0.0.1:5173/?scene=art" --out captures/art.png
//        [--w 1600 --h 900] [--wait 2500] [--shots 1 --interval 500] [--timeout 60000]
//        [--eval "window.__dev.setTime(600)"] [--keys "KeyW:1500,Space:50"] [--headed] [--video captures/vid]
//        [--perf 3000]   (sample frame times for N ms via window.__perf or rAF and print stats)
//
// The page should set window.__ready = true when the scene is fully loaded (the script waits for it, then --wait ms).
// Prints: GPU renderer string, console errors, optional perf stats. Exit code 1 on page errors.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : 'true';
    args[k] = v;
  }
}
const url = args.url || 'http://127.0.0.1:5173/';
const out = resolve(args.out || 'captures/shot.png');
const W = +(args.w || 1600), H = +(args.h || 900);
const wait = +(args.wait || 2000), shots = +(args.shots || 1), interval = +(args.interval || 500);
const timeout = +(args.timeout || 60000);
mkdirSync(dirname(out), { recursive: true });

const browser = await chromium.launch({
  channel: 'chrome',
  headless: args.headed !== 'true',
  // --novsync true: uncapped frame rate, so --perf reports the real frame cost instead of a multiple of the refresh interval
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-webgpu',
    ...(args.novsync ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : ['--disable-gpu-vsync=false']),
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', `--window-size=${W},${H}`],
});
const ctx = await browser.newContext({
  viewport: { width: W, height: H }, deviceScaleFactor: 1,
  ...(args.video ? { recordVideo: { dir: resolve(args.video), size: { width: W, height: H } } } : {}),
});
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(url, { waitUntil: 'load', timeout });
try {
  await page.waitForFunction(() => window.__ready === true, null, { timeout });
} catch {
  console.log('WARN: window.__ready not set within timeout — capturing anyway');
}
if (args.eval) {
  const r = await page.evaluate(args.eval).catch((e) => 'EVAL ERROR ' + e.message);
  if (r !== undefined) console.log('EVAL', typeof r === 'string' ? r : JSON.stringify(r));
}
if (args.keys) {
  for (const part of args.keys.split(',')) {
    const [key, ms] = part.split(':');
    await page.keyboard.down(key);
    await page.waitForTimeout(+(ms || 50));
    await page.keyboard.up(key);
  }
}
await page.waitForTimeout(wait);
const gpu = await page.evaluate(() => {
  const c = document.createElement('canvas');
  const gl = c.getContext('webgl2');
  const e = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown';
});
console.log('GPU', gpu);
// --post "<js>": evaluated AFTER the wait (--eval runs before it); promises are awaited
if (args.post) {
  const r = await page.evaluate(args.post).catch((e) => 'POST ERROR ' + e.message);
  if (r !== undefined) console.log('POST', typeof r === 'string' ? r : JSON.stringify(r));
}
for (let i = 0; i < shots; i++) {
  const p = shots === 1 ? out : out.replace(/(\.\w+)$/, `_${String(i).padStart(2, '0')}$1`);
  await page.screenshot({ path: p });
  console.log('SHOT', p);
  if (i < shots - 1) await page.waitForTimeout(interval);
}
if (args.perf) {
  const stats = await page.evaluate((ms) => new Promise((res) => {
    const ts = []; let last = performance.now(); const t0 = last;
    function f(t) { ts.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else {
      ts.shift(); ts.sort((a, b) => a - b);
      const avg = ts.reduce((a, b) => a + b, 0) / ts.length;
      res({ frames: ts.length, avgMs: +avg.toFixed(2), fps: +(1000 / avg).toFixed(1), p50: +ts[Math.floor(ts.length * 0.5)].toFixed(2),
        p95: +ts[Math.floor(ts.length * 0.95)].toFixed(2), p99: +ts[Math.floor(ts.length * 0.99)].toFixed(2), max: +ts[ts.length - 1].toFixed(2),
        info: window.__perf ? window.__perf() : null });
    } }
    requestAnimationFrame(f);
  }), +args.perf);
  console.log('PERF', JSON.stringify(stats));
}
if (errors.length) console.log('ERRORS\n' + errors.slice(0, 20).join('\n'));
await ctx.close();
await browser.close();
process.exit(errors.some((e) => e.startsWith('PAGEERROR')) ? 1 : 0);

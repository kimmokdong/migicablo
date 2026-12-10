// Offline audio verification. Web Audio is not available in Node, so this drives the Audio Lab in headless Chrome
// (same setup as tools/capture/capture.mjs), renders every recipe through OfflineAudioContext, and prints:
//   per sound: peak dBFS, RMS, effective duration, spectral centroid, flags (clip > −0.3 dBFS, silent, dc,
//   similar:<id> = same action of another element with near-identical centroid/duration/low-band ratio);
//   the 20 s stress mix (40 overlapping spells + hits/kills/reactions + loops + music at intensity 1 + rain);
//   waveform/spectrogram PNGs of key sounds.
//
//   npm run dev   (in another terminal)
//   npx tsx tools/audio/analyze.ts [--url http://127.0.0.1:5173/?scene=audio] [--out captures/audio] [--viz id,id,...] [--no-stress]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args: Record<string, string> = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : 'true';
}
const url = args.url || 'http://127.0.0.1:5173/?scene=audio';
const outDir = resolve(args.out || 'captures/audio');
mkdirSync(outDir, { recursive: true });
const VIZ = (args.viz || 'cast.lightning,impact.lightning,impact.fire,impact.ice,impact.gravity,impact.dark,kill.crystal,rx.shatter,prog.fusion,sig.absoluteZero.nova,loop.water,mus.harp.57').split(',');

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--use-angle=d3d11'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors: string[] = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`); });
page.on('pageerror', (e) => errors.push('PAGEERROR ' + e.message));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => (window as any).__ready === true && (window as any).__dev, null, { timeout: 60000 });

// Vite may full-reload the page when other files change during a long run: retry an evaluation after a navigation.
async function ev<T>(fn: (arg: any) => T | Promise<T>, arg?: unknown): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try { return await page.evaluate(fn as any, arg) as T; } catch (e) {
      if (attempt >= 3 || !String(e).includes('context was destroyed')) throw e;
      console.log('RETRY after page reload');
      await page.waitForFunction(() => (window as any).__ready === true && (window as any).__dev, null, { timeout: 60000 });
    }
  }
}
const render = await ev(() => (window as any).__dev.renderAll());
console.log('RENDER', JSON.stringify(render));
const an: any = await ev(async () => {
  const a = await (window as any).__dev.analyze();
  return { totalMB: a.totalMB, flagged: a.flagged, reports: a.reports.map((r: any) => ({ id: r.id, group: r.group, v: r.variants, ch: r.channels,
    peak: +r.peakDb.toFixed(2), rms: +r.rmsDb.toFixed(1), dur: +r.dur.toFixed(3), centroid: Math.round(r.centroid), low: +r.lowRatio.toFixed(3), dc: +r.dc.toFixed(5), loopSpreadDb: r.loopSpreadDb, flags: r.flags })) };
});
writeFileSync(resolve(outDir, 'analysis.json'), JSON.stringify(an, null, 1));
console.log(`SOUNDS ${an.reports.length}  MB ${an.totalMB.toFixed(1)}  FLAGGED ${an.flagged.length}`);
for (const f of an.flagged) console.log('  FLAG', f.id, f.flags.join(' '));
const pad = (s: string, n: number): string => (s + ' '.repeat(n)).slice(0, n);
console.log(pad('id', 30), pad('peak', 7), pad('rms', 7), pad('dur', 7), pad('centroid', 9), 'low');
for (const r of an.reports) console.log(pad(r.id, 30), pad(String(r.peak), 7), pad(String(r.rms), 7), pad(String(r.dur), 7), pad(String(r.centroid), 9), r.low);

if (args['no-stress'] !== 'true') {
  const ref = await ev(() => (window as any).__dev.stress(6, 1));
  console.log('REFERENCE', JSON.stringify(ref));
  const mus = await ev(() => (window as any).__dev.stress(12, 2));
  console.log('MUSIC_ONLY', JSON.stringify(mus));
  const amb = await ev(() => (window as any).__dev.stress(12, 3));
  console.log('AMBIENCE_ONLY', JSON.stringify(amb));
  const sfx = await ev(() => (window as any).__dev.stress(20, 4));
  console.log('SFX_ONLY', JSON.stringify(sfx));
  const st = await ev(() => (window as any).__dev.stress(20));
  console.log('STRESS', JSON.stringify(st));
  writeFileSync(resolve(outDir, 'stress.json'), JSON.stringify({ stress: st, reference: ref, musicOnly: mus, ambienceOnly: amb, sfxOnly: sfx }, null, 1));
  VIZ.push('stress');
}
await ev((ids) => (window as any).__dev.viz(ids, 380, 190), VIZ);
await page.waitForTimeout(300);
await page.screenshot({ path: resolve(outDir, 'viz.png'), fullPage: true });
console.log('SHOT', resolve(outDir, 'viz.png'));
if (errors.length) console.log('CONSOLE\n' + errors.slice(0, 30).join('\n'));
await browser.close();

// Converts curated captures (captures/*.png, git-ignored) into small JPEGs under docs/screenshots/ for the manual.
// Usage: node tools/docs/shots.mjs
import { chromium } from 'playwright';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const SHOTS = { hud: 'manual_hud_v3_01', offer: 'my_art_offer', pause: 'art_pause_1280', controls: 'manual_controls_v2', boss: 'boss_gen', telegraph: 'hostile_fx', defeat: 'defeat' };
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
for (const [name, src] of Object.entries(SHOTS)) {
  const p = resolve('captures', src + '.png');
  if (!existsSync(p)) { console.warn('missing', p); continue; }
  const b64 = readFileSync(p).toString('base64');
  await page.setContent(`<body style="margin:0;background:#000"><img src="data:image/png;base64,${b64}" style="display:block;width:1280px;height:720px"></body>`);
  await page.waitForFunction(() => document.images[0]?.complete);
  await page.screenshot({ path: resolve('docs/screenshots', `manual_${name}.jpg`), type: 'jpeg', quality: 82 });
  console.log('wrote', name);
}
await browser.close();

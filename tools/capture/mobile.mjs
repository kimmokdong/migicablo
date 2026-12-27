// npm run build 후 node tools/capture/mobile.mjs [운영 주소]
// 실제 배포 파일만으로 첫 여정과 이어하기를 확인한다. 게스트 저장은 임시 브라우저 안에만 남는다.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const server = process.argv[2] ? null : await preview({ preview: { host: '127.0.0.1', port: 5198, strictPort: false } });
const url = process.argv[2] || server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--mute-audio'] });
const phone = { width: 844, height: 390 };
const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(60000);
await page.route('**/*', route => {
  const req = route.request();
  if (new URL(req.url()).origin !== new URL(url).origin || !['GET', 'HEAD'].includes(req.method())) return route.abort();
  return route.continue();
});
const el = s => page.locator(s).first();
const tap = s => el(s).tap();
const center = async (selector, id) => {
  const r = await el(selector).boundingBox();
  assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= phone.width && r.y + r.height <= phone.height, selector);
  return { id, x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const cdp = await page.context().newCDPSession(page);
const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
const shot = name => page.screenshot({ path: 'captures/mobile-' + name + '.png', scale: 'css' });
const readSave = () => page.evaluate(() => {
  const key = Object.keys(localStorage).find(k => k.endsWith(':run'));
  if (!key) return null;
  const { version, options, summary } = JSON.parse(localStorage.getItem(key));
  return { version, seed: options.seed, time: summary.time };
});
try {
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await el('#turn-device[open]').waitFor();
  await page.setViewportSize(phone);
  await el('.title-skip').waitFor();
  assert.equal(await page.evaluate(() => !!window.__dev), false, '운영용 빌드가 필요합니다.');
  await tap('.title-skip');
  await el('[data-touch=home] .touch-stick').waitFor();
  await tap('.sanctum-keys button:last-child');
  await tap('.sanctum-panel .journey-entry');
  await tap('[data-spell=fireball]');
  await tap('[data-spell=fireball].previewing');
  await el('[data-touch=combat] .touch-stick').waitFor();
  const stick = await center('.touch-stick', 1);
  const fire = await center('.hud-slots .slot:not(.empty)', 2);
  await send('touchStart', stick);
  await send('touchStart', stick, fire);
  await send('touchMove', { ...stick, x: stick.x + 40 }, { ...fire, y: fire.y - 46 });
  await el('.touch-stick.pressed').waitFor();
  await el('.slot.pressed.cooling').waitFor();
  await shot('combat');
  await send('touchEnd');
  await tap('.touch-pause');
  await el('.pause-menu').waitFor();
  const before = await readSave();
  assert.ok(before?.time > 0, '일시정지 시 전투가 저장되어야 합니다.');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: '화면을 터치해 이어하기' }).tap();
  await el('.pause-menu').waitFor();
  assert.deepEqual(await readSave(), before);
  await tap('.pause-menu button:first-child');
  await el('[data-touch=combat] .touch-stick').waitFor();
  await shot('resumed');
  assert.deepEqual(errors, []);
  console.log('회전, 성역, 첫 여정, 이동과 마법 동시 입력, 일시정지, 이어하기 통과', before);
} catch (err) {
  console.error(errors, (await page.locator('body').innerText()).slice(0, 400));
  await shot('error');
  throw err;
} finally {
  await browser.close();
  await server?.close();
}

// npm run build 후 node tools/capture/mobile.mjs [운영 주소]
// --online [운영 주소]를 주면 공개 순위 조회와 시작 인증까지 검사한다. 기록은 제출하지 않는다.
// 로컬 검증 빌드에서만 오브젝트 근처로 이동해 판정을 확인한다. --qa [빌드 경로]
// 실제 배포 파일만으로 첫 여정과 이어하기를 확인한다. 게스트 저장은 임시 브라우저 안에만 남는다.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { preview } from 'vite';

const qa = process.argv[2] === '--qa';
const online = process.argv[2] === '--online';
const targetUrl = online ? process.argv[3] : process.argv[2];
const server = targetUrl && !qa ? null : await preview({
  preview: { host: '127.0.0.1', port: 5198, strictPort: false },
  build: { outDir: (qa && process.argv[3]) || 'dist' },
});
const url = server ? server.resolvedUrls.local[0] + (qa ? '?dev=1&mute=1&god=1&nospawn=1' : '') : targetUrl;
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--mute-audio'] });
const phone = { width: 844, height: 390 };
const page = await browser.newPage({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.setDefaultTimeout(60000);
const isRead = req => req.method() === 'POST' && new URL(req.url()).pathname === '/rest/v1/rpc/magica_read';
await page.route('**/*', route => {
  const req = route.request();
  if (online && isRead(req) && ['board','build','start'].includes(req.postDataJSON().op)) return route.continue();
  if (new URL(req.url()).origin !== new URL(url).origin || !['GET', 'HEAD'].includes(req.method())) return route.abort();
  return route.continue();
});
const el = s => page.locator(s).first();
const tap = s => el(s).tap();
const center = async (selector, id) => {
  const r = await el(selector).boundingBox();
  const { width, height } = page.viewportSize();
  assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height, selector);
  return { id, x: r.x + r.width / 2, y: r.y + r.height / 2 };
};
const cdp = await page.context().newCDPSession(page);
const send = (type, ...touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
const shot = name => page.screenshot({ path: 'captures/mobile-' + name + '.png', scale: 'css' });
async function checkBoards() {
  const loaded = () => el('.rank-modern .rank-label').waitFor({timeout:15000});
  await tap('.rank-links button');
  await loaded();
  for (let d = 0; d < 3; d++) {
    await page.locator('.rank-tabs:not(.rank-modes) button').nth(d).tap();
    await loaded();
    for (const [i,name] of ['종합 점수','최단 정화','완전 정화'].entries()) {
      await page.getByRole('button',{name,exact:true}).tap();
      await loaded();
      assert.equal(await el('.rank-modes [aria-pressed=true]').innerText(),name);
      const rows = page.locator('button.rank-row');
      const count = await rows.count();
      console.log(d,name,count);
      if (count && i === 0) {
        await rows.first().tap();
        await el('.rank-build .rank-spell').waitFor({timeout:12000});
        assert.match(await el('.rank-points').innerText(),/점$/);
        if (d === 0) {
          for (const [width,height] of [[568,320],[844,390]]) {
            await page.setViewportSize({width,height});
            await page.waitForFunction(w => innerWidth === w,width);
            await shot('rank-' + width);
            const a = await rows.first().boundingBox(), b = await el('.rank-list').boundingBox();
            assert.ok(a && b && a.y + a.height <= b.y + b.height + 1, '첫 번째 순위 행이 가려짐');
          }
        }
      }
    }
  }
  await tap('.rank-panel .back-btn');
}
const moveRight = async () => {
  const stick = await center('.touch-stick', 1);
  const moving = { ...stick, x: stick.x + 38 };
  await send('touchStart', stick);
  await send('touchMove', moving);
  return moving;
};
const tapWhileMoving = async (moving, selector) => {
  const target = await center(selector, 2);
  assert.ok(target.x > page.viewportSize().width * .70);
  await send('touchStart', moving, target);
  await send('touchEnd', target);
};
async function checkObjects() {
  const button = el('.touch-interact');
  const goTo = kind => page.evaluate(kind => {
    const s = window.__dev.sim;
    const point = s.poiViews().find(v => v.kind === kind);
    // 기둥 한가운데로 순간이동하면 이동을 시작할 때 충돌에 의해 바깥으로 밀려난다.
    s.player.x = point.x - (kind === 'seal' ? 2.8 : 0);
    s.player.z = point.z;
  }, kind);
  await page.evaluate(() => {
    const s = window.__dev.sim;
    s.dev.setSlot(1, 'tidalWave', 1);
    s.dev.setSlot(2, 'meteorFall', 1);
    s.dev.setSlot(3, 'chainLightning', 1);
  });
  await goTo('core');
  await el('.hud-prompt.on.blocked').waitFor();
  assert.equal(await button.isVisible(), false);
  await goTo('seal');
  await button.waitFor();
  assert.equal(await button.innerText(), '가동');
  for (const [width, height] of [[568,320], [667,375], [1024,768], [844,390]]) {
    await page.setViewportSize({width, height});
    await page.waitForFunction(w => innerWidth === w, width);
    const info = await button.evaluate(b => {
      const r = b.getBoundingClientRect();
      const clash = [...document.querySelectorAll('.hud-slots .slot,.touch-pause,.hud-map')].some(el => {
        const a = el.getBoundingClientRect();
        return a.left < r.right && a.right > r.left && a.top < r.bottom && a.bottom > r.top;
      });
      return { size: r.width, clash, hit: b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) };
    });
    assert.ok(info.size >= 48 && info.hit && !info.clash, JSON.stringify({width, info}));
    await shot('interact-' + width);
  }
  await page.evaluate(() => { const p = window.__dev.sim.player; p.x = p.z = 0; });
  await button.waitFor({state:'hidden'});
  await goTo('seal');
  await button.waitFor();
  // 시전 버튼에서 시작한 드래그는 금빛 버튼 위를 지나도 마법만 조준한다.
  const spell = await center('.hud-slots .slot:first-child', 1);
  await send('touchStart', spell);
  await send('touchMove', await center('.touch-interact', 1));
  await page.waitForFunction(() => window.__dev.run.input.cast === 1);
  await send('touchEnd');
  await page.waitForFunction(() => !window.__dev.run.input.cast);
  assert.ok(await button.isVisible());
  const moving = await moveRight();
  await page.waitForFunction(() => window.__dev.run.input.moveX > .8);
  await tapWhileMoving(moving, '.touch-interact');
  await page.waitForFunction(() => window.__dev.sim.poiViews().some(v => v.kind === 'seal' && v.state === 'channel'), null, {timeout:5000});
  assert.ok(await page.evaluate(() => window.__dev.run.input.moveX > .8 && !window.__dev.run.input.cast));
  await send('touchEnd');
  await button.waitFor({state:'hidden'});
  console.log('잠금, 거리 이탈, 4종 화면, 이동 중 봉인 가동 통과');
}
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
  assert.equal(await page.evaluate(() => !!window.__dev), qa, '빌드 종류를 확인하세요.');
  await tap('.title-skip');
  await el('[data-touch=home] .touch-stick').waitFor();
  if (online) await checkBoards();
  const walk = await moveRight();
  await el('.sanctum-use:visible').waitFor();
  await shot('sanctuary-action');
  await tapWhileMoving(walk, '.sanctum-use');
  await send('touchEnd');
  const start = online && page.waitForResponse(r => isRead(r.request()) && r.request().postDataJSON().op === 'start');
  await tap('.sanctum-panel .journey-entry');
  await tap('[data-spell=fireball]');
  await tap('[data-spell=fireball].previewing');
  await el('[data-touch=combat] .touch-stick').waitFor();
  if (start) {
    const response = await start;
    assert.equal(response.request().postDataJSON().args.rules,1);
    const proof = await response.json();
    assert.ok(response.ok() && proof.rules === 1 && proof.signature, '점수제 시작 인증 실패');
    console.log('점수제 v1 모험 시작 인증 통과');
  }
  if (qa) {
    await checkObjects();
    assert.deepEqual(errors, []);
  } else {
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
    if (online) assert.ok(await page.evaluate(() => {
      const key = Object.keys(localStorage).find(k => k.endsWith(':run'));
      const ticket = JSON.parse(localStorage.getItem(key)).ticket;
      return ticket.ranked && ticket.value?.rules === 1 && !!ticket.value.signature;
    }), '이어하기 저장에 시작 인증이 누락됨');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: '화면을 터치해 이어하기' }).tap();
    await el('.pause-menu').waitFor();
    assert.deepEqual(await readSave(), before);
    await tap('.pause-menu button:first-child');
    await el('[data-touch=combat] .touch-stick').waitFor();
    await shot('resumed');
    assert.deepEqual(errors, []);
    console.log('회전, 성역, 첫 여정, 이동과 마법 동시 입력, 일시정지, 이어하기 통과', before);
  }
} catch (err) {
  console.error(errors, (await page.locator('body').innerText()).slice(0, 400));
  await shot('error');
  throw err;
} finally {
  await browser.close();
  await server?.close();
}

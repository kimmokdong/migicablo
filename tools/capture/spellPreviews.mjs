// 실행 중인 Vite 개발 서버의 마법 전시장에서 HUD 없는 실제 전투 장면을 녹화한다.
// node tools/capture/spellPreviews.mjs [fireball ...]  (Chrome, ffmpeg 필요)
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, copyFileSync } from 'node:fs';

const base = new URL(process.env.PREVIEW_BASE_URL || 'http://127.0.0.1:5173/');
if (!['localhost', '127.0.0.1'].includes(base.hostname)) throw Error('로컬 전시장 주소를 사용하세요.');
const browser = await chromium.launch({
  channel: 'chrome', headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'],
});
try {
  const page = await browser.newPage({ viewport: { width: 512, height: 256 } });
  // 이 녹화 탭만 Vite 자동 새로고침에 연결하지 않는다.
  await page.routeWebSocket('ws://' + base.host + '/**', () => {});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (/Shader Error|WebGL: INVALID/.test(msg.text())) errors.push(msg.text()); });
  console.log('전시장 로딩');
  await page.goto(new URL('?scene=gallery&mute=1&seed=PREVIEW', base).href, { timeout: 120000 });
  await page.waitForFunction(() => window.__ready && window.__gallery && window.__dev?.sim?.time > 0.25, null, { timeout: 180000 });
  const ids = await page.evaluate(async () => {
    const { CAST_PROFILES } = await import('/src/data/spells/index.ts');
    // 로딩이 끝난 뒤에만 시간을 고정한다. 캔버스는 게임이 그린 프레임 그대로 읽는다.
    const queue = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb => queue.push(cb);
    await new Promise(resolve => request(resolve));
    if (!queue.length) throw Error('전시장 프레임 대기열이 비어 있습니다.');
    let clock = performance.now();
    const rig = window.__dev.rig;
    const update = rig.update.bind(rig);
    let center = 0;
    rig.update = (...args) => {
      rig.showcase.z -= center;
      update(...args);
      rig.showcase.z += center;
    };
    rig.yaw = 1.18;
    window.captureSpell = id => {
      const { sim, stage, engine } = window.__dev;
      const self = CAST_PROFILES[id].aim === 'none';
      center = self ? 0 : 4;
      rig.distance = self ? 15 : 17;
      rig.snap(sim.player.x, sim.player.y, sim.player.z - center);
      history.replaceState(null, '', '#spell=' + id);
      dispatchEvent(new HashChangeEvent('hashchange'));
      const frames = [];
      for (let i = 0; i < 74; i++) {
        // 60Hz로 그린 세 프레임마다 한 장을 저장해 20fps 녹화 중에도 장식 효과를 유지한다.
        for (let j = 0; j < 3; j++) {
          clock += 1000 / 60;
          for (const cb of queue.splice(0)) cb(clock);
        }
        if (i === 4) stage.vfx.reset(0);
        if (i >= 10) frames.push(engine.canvas.toDataURL('image/jpeg', 0.96).split(',')[1]);
      }
      const { casts, id: selected } = window.__gallery.report();
      if (!casts || selected !== id) throw Error(id + ' 시전 실패');
      return frames;
    };
    return window.__gallery.spellIds;
  });
  const selected = process.argv.slice(2);
  if (selected.some(id => !ids.includes(id))) throw Error('등록되지 않은 마법');
  const output = 'captures/spells';
  mkdirSync(output, { recursive: true });
  const failed = [];
  for (const id of selected.length ? selected : ids) {
    const start = Date.now();
    const frames = await page.evaluate(key => window.captureSpell(key), id).catch(error => {
      console.error(error.message);
      failed.push(id);
    });
    if (errors.length) throw Error(errors[0]);
    if (!frames) continue;
    const file = 'preview_' + id + '.webm';
    const enc = spawnSync('ffmpeg', ['-v', 'error', '-y', '-framerate', '20', '-f', 'image2pipe', '-vcodec', 'mjpeg', '-i', '-',
      '-an', '-c:v', 'libvpx-vp9', '-crf', '31', '-b:v', '0', '-pix_fmt', 'yuv420p', '-row-mt', '1', '-cpu-used', '5', '-threads', '4',
      output + '/' + file], { input: Buffer.concat(frames.map(frame => Buffer.from(frame, 'base64'))), windowsHide: true });
    if (enc.status !== 0) throw enc.error ?? Error(enc.stderr.toString());
    copyFileSync(output + '/' + file, 'public/assets/ui/' + file);
    console.log(id, Date.now() - start, 'ms');
  }
  if (failed.length) throw Error('다시 녹화할 마법 ' + failed.join(' '));
} finally {
  await browser.close();
}

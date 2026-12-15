// node tools/capture/prologue.mjs [--proof | --opening] [--extend] [--reuse-models]  ·  Blender, Chrome과 FFmpeg 필요
// 촬영용 탭은 게임의 입력, 클라우드, 실시간 프레임 루프를 시작하지 않는다.
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const proof = process.argv.includes('--proof');
// 도입부만 다시 찍을 때는 직전 촬영에서 같은 길이로 만든 나머지 프레임을 그대로 쓴다.
const opening = !proof && process.argv.includes('--opening');
// 재회까지의 원본 영상은 컷 경계에서 무손실로 분리해 새 후반부와 잇는다.
const extend = process.argv.includes('--extend');
const dir = 'captures/prologue/film115', out = 'public/assets/prologue';
const encode = (...args) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args]);
mkdirSync(dir, { recursive: true });
const installed = 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
if (!process.argv.includes('--reuse-models') || !existsSync('captures/prologue/sanctum.glb') || !existsSync('captures/prologue/remnant.glb')) {
  execFileSync(process.env.BLENDER_PATH || (existsSync(installed) ? installed : 'blender'),
    ['--background', '--factory-startup', '--python-exit-code', '1', '--python', 'tools/blender/build_prologue.py']);
}
const server = await createServer({ server: { host: '127.0.0.1', port: 5194, hmr: false, watch: null, open: false } });
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  page.on('pageerror', console.error);
  page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0, 500)); });
  await page.route('**/film.html', r => r.fulfill({ contentType: 'text/html', body:
    '<!doctype html><link rel="icon" href="data:,"><body style="margin:0"><canvas width="1920" height="1080"></canvas>' }));
  await page.goto(server.resolvedUrls.local[0] + 'film.html');
  const { fps, shots } = await page.evaluate(async () => {
    const { prepare } = await import('/tools/capture/prologueScene.js');
    const film = await prepare(document.querySelector('canvas'));
    window.draw = film.draw;
    return { fps: film.fps, shots: film.shots };
  });
  const first = extend ? shots.findIndex(cut=>cut.scene==='aftermath') : 0;
  const head = shots.slice(0,first).reduce((n,q)=>n+q.seconds,0);
  let count = 0;
  const start = Date.now(), cuts = [], posters = [];
  for (const [i, shot] of shots.entries()) {
    if (i < first) continue;
    const frames = Math.round(shot.seconds * fps);
    cuts.push(count / fps);
    posters.push([shot.scene, count + Math.round(shot.poster * fps)]);
    if (opening && i >= shots.findIndex(cut => cut.scene === 'memory')) {
      for (let f = 0; f < frames; f++) {
        const file = dir + '/frame' + String(count++).padStart(4, '0') + '.jpg';
        if (!existsSync(file)) throw Error(file + ' 누락. --opening 없이 전체 장면을 다시 촬영하세요.');
      }
      continue;
    }
    for (let f = 0; f < frames; f++) {
      const snap = !proof || [0, Math.floor(frames * .32), Math.round(shot.poster * fps), frames - 11].includes(f);
      const data = await page.evaluate(args => window.draw(...args), [i, f, snap]);
      if (!snap) continue;
      const name = (proof ? 'proof' : 'frame') + String(count++).padStart(4, '0');
      writeFileSync(dir + '/' + name + '.jpg', Buffer.from(data.split(',')[1], 'base64'));
      if (count % 60 === 0 || f === 0) console.log(shot.scene, count, Math.round((Date.now() - start) / 1000) + '초');
    }
  }
  if (proof) {
    encode('-i', dir + '/proof%04d.jpg', '-vf', 'scale=352:198,tile=4x' + (shots.length-first), '-frames:v', '1', '-q:v', '2', dir + '/check.jpg');
  } else {
    mkdirSync(out, { recursive: true });
    // 타임라인의 각 장면 시작을 키프레임으로 고정한다. 오디오는 게임의 믹서를 사용한다.
    encode('-framerate', String(fps), '-i', dir + '/frame%04d.jpg', '-frames:v', String(count),
      '-vf', 'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709',
      '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-maxrate', '3900k', '-bufsize', '6000k',
      '-g', String(fps * 2), '-force_key_frames', cuts.join(','), '-movflags', '+faststart', dir + '/tail.mp4');
    if(extend) {
      // 분할기의 다음 키프레임 반올림을 피하고 앞부분의 패킷만 정확히 복사한다.
      encode('-i',out+'/echoes.mp4','-map','0:v','-c','copy','-frames:v',String(head*fps),dir+'/prior0.mp4');
      writeFileSync(dir+'/parts.txt',"file 'prior0.mp4'\nduration "+head+"\nfile 'tail.mp4'\n");
      encode('-f','concat','-i',dir+'/parts.txt','-c','copy','-movflags','+faststart',dir+'/joined.mp4');
    }
    const movie=dir+(extend?'/joined.mp4':'/tail.mp4');
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=nb_frames,duration','-of','json',movie]));
    if(+info.streams[0].nb_frames!==head*fps+count || Math.abs(+info.streams[0].duration-head-count/fps)>.01)
      throw Error('기존 영상과 새 장면 경계가 맞지 않습니다. --extend 없이 촬영하세요.');
    copyFileSync(movie,out+'/echoes.mp4');
    for (const [scene, frame] of posters) {
      encode('-i', dir + '/frame' + String(frame).padStart(4, '0') + '.jpg', '-vf', 'scale=1280:720',
        '-quality', '89', out + '/' + scene + '.webp');
    }
    console.log('촬영 완료', head*fps+count, head+count/fps);
  }
} finally {
  await browser?.close();
  await server.close();
}

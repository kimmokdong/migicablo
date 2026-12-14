// npm run dev 실행 후 node tools/capture/enemyPortraits.mjs
// 전투용 모델과 셰이더로 도감용 정지 이미지를 만든다. 도감 자체에는 WebGL이 필요 없다.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' || /\[tex\] missing|part missing/.test(m.text())) errors.push(m.text()); });
  // 게임 루프나 사용자 세이브를 불러오지 않는 촬영 전용 탭.
  await page.route('**/portraits.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>도감</title>' }));
  await page.goto('http://127.0.0.1:5173/portraits.html');
  const portraits = await page.evaluate(async () => {
    const { Assets } = await import('/src/render/assets.ts');
    const { EnemyRenderer, ENEMY_PACKS } = await import('/src/render/enemies.ts');
    const { texturesPending } = await import('/src/render/materials.ts');
    const { ENEMY_TYPES } = await import('/src/data/enemies.ts');
    const THREE = await import('/node_modules/.vite/deps/three.js');
    const assets = new Assets();
    await Promise.all(ENEMY_PACKS.map(pack => assets.loadPack(pack)));
    const enemies = new EnemyRenderer(assets, ENEMY_TYPES.map(e => ({ model: e.id, radius: e.radius })), 1);
    await Promise.all(texturesPending);

    const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(768, 768);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    const key = new THREE.DirectionalLight(0xffedd6, 3.1);
    key.position.set(-3, 5, 4);
    const rim = new THREE.DirectionalLight(0xb0c7ff, 4.5);
    rim.position.set(3, 3, -4);
    scene.add(new THREE.HemisphereLight(0xe5eaff, 0x9872b8, 1.4), key, rim);
    const frame = document.createElement('canvas');
    frame.width = frame.height = 384;
    const ctx = frame.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const result = {};
    for (const { id } of ENEMY_TYPES) {
      const mesh = enemies.group.getObjectByName('enemy:' + id);
      if (!mesh) throw Error('모델 누락 ' + id);
      mesh.count = 1;
      scene.add(mesh);
      mesh.geometry.computeBoundingSphere();
      const { center, radius } = mesh.geometry.boundingSphere;
      camera.position.set(0.44, 0.39, 1).normalize().multiplyScalar(24).add(center);
      camera.lookAt(center);
      camera.zoom = 0.75 / radius;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);

      // 발광부와 공중에 떠 있는 조각까지 포함한 실제 픽셀 경계에 맞춰 중앙 정렬.
      const gl = renderer.getContext();
      const size = gl.drawingBufferWidth;
      const pixels = new Uint8Array(size * size * 4);
      gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      let l = size, r = -1, b = size, t = -1;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        if (!pixels[(y * size + x) * 4 + 3]) continue;
        l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y);
      }
      if (r < l || !l || !b || r === size - 1 || t === size - 1) throw Error('촬영 범위 확인 필요 ' + id);
      const width = r - l + 1, height = t - b + 1;
      const scale = frame.width * 0.94 / Math.max(width, height);
      ctx.clearRect(0, 0, frame.width, frame.height);
      ctx.drawImage(renderer.domElement, l, size - t - 1, width, height,
        (frame.width - width * scale) / 2, (frame.height - height * scale) / 2, width * scale, height * scale);
      result[id] = frame.toDataURL('image/webp', 0.95).split(',')[1];
      scene.remove(mesh);
    }
    return result;
  });
  if (errors.length) throw Error(errors.join('\n'));
  for (const [id, data] of Object.entries(portraits)) {
    writeFileSync(`public/assets/ui/enemy_${id}.webp`, Buffer.from(data, 'base64'));
  }
  console.log('도감 이미지 생성 완료', Object.keys(portraits).length);
} finally {
  await browser.close();
}

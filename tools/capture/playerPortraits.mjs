// npm run dev 실행 후 node tools/capture/playerPortraits.mjs
// 마도 공방의 모델을 미리 촬영한다. 전투 중에는 추가 3D 렌더링 없이 한 칸만 표시한다.
import { chromium } from 'playwright';
import { writeFileSync } from 'node:fs';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.route('**/portraits.html', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>순례자</title>' }));
  await page.goto('http://127.0.0.1:5173/portraits.html');
  const data = await page.evaluate(async () => {
    const T = await import('/node_modules/.vite/deps/three.js');
    const { Assets } = await import('/src/render/assets.ts');
    const { PLAYER_PACK } = await import('/src/render/player.ts');
    const { SkinView } = await import('/src/render/skins.ts');
    const { styles, costumeIds, fullSet } = await import('/src/data/skins.ts');
    const assets = new Assets();
    if (!await assets.loadPack(PLAYER_PACK)) throw Error('순례자 모델 누락');
    const model = assets.gltf.get(PLAYER_PACK).scene;
    const colors = { M_ClothBlue: 0x2252c2, M_ClothDark: 0x090e24, M_Leather: 0x64372d, M_Gold: 0xffbe4f, M_CrystalCore: 0x65eaff, M_Rune: 0xffc981 };
    model.traverse(o => {
      if (!o.isMesh) return;
      const m = o.material;
      m.vertexColors = false;
      m.side = T.DoubleSide;
      m.color.setHex(colors[m.name] ?? 0x888888);
      m.metalness = m.name === 'M_Gold' ? .5 : 0;
      m.roughness = m.name === 'M_Gold' ? .34 : .78;
      if (m.name === 'M_CrystalCore') { m.emissive.copy(m.color); m.emissiveIntensity = 2.8; }
    });
    const skin = new SkinView(model);
    const scene = new T.Scene();
    scene.add(model, new T.HemisphereLight(0xe0ecff, 0xa399ec, 1.15));
    for (const [color, power, x, y, z] of [[0xffecd1, 3.5, -3, 5, 3], [0x91c8ff, 1.2, 3, 1, 3], [0x98ccff, 6, 3, 3, -4]]) {
      const light = new T.DirectionalLight(color, power);
      light.position.set(x, y, z);
      scene.add(light);
    }
    const camera = new T.OrthographicCamera(-.5, .5, .5, -.5, .1, 8);
    const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    renderer.toneMapping = T.ACESFilmicToneMapping;
    const size = 144;
    renderer.setSize(size * 3, size * 3);
    const sheet = document.createElement('canvas');
    // 열은 로브, 행은 후드 순서다. 인형옷은 마지막 행에 차례로 놓는다.
    const columns = styles.length;
    const rows = styles.length + Math.ceil(costumeIds.length / columns);
    sheet.width = columns * size;
    sheet.height = rows * size;
    const ctx = sheet.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    function capture(outfit, col, row) {
      skin.apply(outfit);
      model.getObjectByName('Staff').visible = false;
      model.getObjectByName('Cape').visible = false;
      const [span, y] = outfit.costume ? [.90, 1.655]
        : outfit.Hood === 'blue' ? [.674, 1.6] : [.805, 1.646];
      camera.position.set(-.82, y + .47, 4);
      camera.lookAt(0, y, .072);
      camera.zoom = 1 / span;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
      ctx.drawImage(renderer.domElement, col * size, row * size, size, size);
    }
    styles.forEach((Hood, row) => styles.forEach((Robe, col) =>
      capture({ ...fullSet('blue'), Hood, Robe }, col, row)));
    costumeIds.forEach((costume, i) =>
      capture({ ...fullSet('blue'), costume }, i % columns, styles.length + Math.floor(i / columns)));
    const url = sheet.toDataURL('image/webp', .82);
    if (!url.startsWith('data:image/webp;')) throw Error('WebP 인코딩 실패');
    return url.split(',')[1];
  });
  if (errors.length) throw Error(errors.join('\n'));
  writeFileSync('public/assets/ui/player_portraits.webp', Buffer.from(data, 'base64'));
} finally {
  await browser.close();
}

// 내려받는 용량을 줄인다. 생성 도구가 만든 PNG 텍스처는 WebP로 바꾸고 GLB는 meshopt로 압축한다.
//   node tools/assets/compress.mjs      (npm run textures / npm run assets 끝에서 자동 실행. 이미 압축한 파일은 건너뛴다)
import { readdirSync, readFileSync, writeFileSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { MeshoptEncoder } from 'meshoptimizer/encoder';

const assets = fileURLToPath(new URL('../../public/assets/', import.meta.url));
const mb = (n) => (n / 1048576).toFixed(2) + 'MB';

// ── 텍스처 ──────────────────────────────────────────────────────────────────────
// 노멀·ORM·높이는 채널마다 다른 수치라 색차를 줄이는 일반 손실 압축을 쓰면 요철이 뭉개진다. 준무손실로 저장한다.
// 이펙트와 구름은 투명한 픽셀의 RGB도 데이터로 읽으므로 값을 그대로 보존한다.
function webpOptions(name) {
  if (/_albedo$/.test(name)) return { quality: 90, smartSubsample: true, effort: 6 };
  if (/_(normal|orm|height)$/.test(name)) return { nearLossless: true, quality: 40, effort: 6 };
  return { lossless: true, exact: true, effort: 6 };
}

async function compressTexture(file) {
  const path = assets + 'textures/' + file, name = file.slice(0, -4), options = webpOptions(name);
  const out = await sharp(path).webp(options).toBuffer();
  if (options.lossless) {
    const [a, b] = await Promise.all([path, out].map((s) => sharp(s).ensureAlpha().toColourspace('srgb').raw().toBuffer()));
    if (!a.equals(b)) throw Error(file + ': 무손실 변환 결과가 원본과 다르다');
  }
  const before = statSync(path).size;
  writeFileSync(assets + 'textures/' + name + '.webp', out);
  rmSync(path);
  return [before, out.length];
}

// ── 모델 ────────────────────────────────────────────────────────────────────────
// 속성의 자료형과 정점 순서를 바꾸지 않아 정점 배열을 직접 읽는 렌더러 코드는 그대로 동작한다.
const EXT = 'EXT_meshopt_compression';
const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const ITEMS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
// 지수 필터의 가수 비트. 위치 15비트는 10m 모듈에서 1mm보다 작은 오차, 노멀 11비트는 0.1° 미만이다.
const BITS = { POSITION: [15, 'SharedVector'], NORMAL: [11, 'SharedVector'], TEXCOORD_0: [14, 'Separate'] };

function compressModel(file) {
  const path = assets + 'models/' + file, glb = readFileSync(path);
  const jsonLength = glb.readUInt32LE(12), gltf = JSON.parse(glb.subarray(20, 20 + jsonLength));
  if (gltf.extensionsUsed?.includes(EXT)) return null;
  const bin = glb.subarray(28 + jsonLength);

  const role = new Map();
  for (const mesh of gltf.meshes) for (const p of mesh.primitives) {
    if ((p.mode ?? 4) !== 4) throw Error(file + ': 삼각형 목록이 아닌 메시');
    for (const [k, i] of Object.entries(p.attributes)) role.set(i, k);
    if (p.indices !== undefined) role.set(p.indices, 'indices');
  }
  const views = new Set(), parts = [];
  let offset = 0, unpacked = 0;
  gltf.accessors.forEach((a, i) => {
    if (a.bufferView === undefined || a.sparse || a.byteOffset || views.has(a.bufferView)) throw Error(file + ': 지원하지 않는 접근자 ' + i);
    views.add(a.bufferView);
    const view = gltf.bufferViews[a.bufferView], stride = SIZE[a.componentType] * ITEMS[a.type];
    if (view.byteStride && view.byteStride !== stride) throw Error(file + ': 섞어 저장한 속성 ' + i);
    // 정렬된 새 버퍼로 복사해야 형식 배열로 읽을 수 있다.
    let data = new Uint8Array(bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + a.count * stride));
    const kind = role.get(i), filter = BITS[kind];
    if (filter && a.componentType === 5126) data = MeshoptEncoder.encodeFilterExp(new Float32Array(data.buffer), a.count, stride, ...filter);
    const mode = kind === 'indices' ? 'TRIANGLES' : 'ATTRIBUTES';
    const packed = MeshoptEncoder.encodeGltfBuffer(data, a.count, stride, mode, 0);
    view.extensions = { [EXT]: { buffer: 0, byteOffset: offset, byteLength: packed.length, byteStride: stride, count: a.count, mode, ...(filter && { filter: 'EXPONENTIAL' }) } };
    view.buffer = 1; view.byteOffset = unpacked; view.byteLength = a.count * stride;
    parts.push(Buffer.from(packed), Buffer.alloc(-packed.length & 3));
    offset += packed.length + (-packed.length & 3);
    unpacked += view.byteLength + (-view.byteLength & 3);
  });
  if (views.size !== gltf.bufferViews.length) throw Error(file + ': 접근자가 쓰지 않는 버퍼 구간이 있다');

  gltf.buffers = [{ byteLength: offset }, { byteLength: unpacked, extensions: { [EXT]: { fallback: true } } }];
  gltf.extensionsUsed = [...(gltf.extensionsUsed ?? []), EXT];
  gltf.extensionsRequired = [...(gltf.extensionsRequired ?? []), EXT];
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc(-json.length & 3, ' ')]);
  const head = Buffer.alloc(20), binHead = Buffer.alloc(8);
  head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + json.length + offset, 8);
  head.writeUInt32LE(json.length, 12); head.write('JSON', 16);
  binHead.writeUInt32LE(offset); binHead.write('BIN\0', 4);
  const out = Buffer.concat([head, json, binHead, ...parts]);
  writeFileSync(path, out);
  return [glb.length, out.length];
}

const total = [0, 0];
const report = (file, r) => {
  if (!r) return;
  total[0] += r[0]; total[1] += r[1];
  console.log(`${file.padEnd(24)} ${mb(r[0]).padStart(8)} → ${mb(r[1]).padStart(8)}  ${Math.round(100 * r[1] / r[0])}%`);
};
await MeshoptEncoder.ready;
for (const f of readdirSync(assets + 'models').filter((f) => f.endsWith('.glb'))) report(f, compressModel(f));
const images = readdirSync(assets + 'textures').filter((f) => f.endsWith('.png'));
// 네 장씩 처리해 다른 작업을 막지 않는다.
await Promise.all([0, 1, 2, 3].map(async (lane) => { for (let i = lane; i < images.length; i += 4) report(images[i], await compressTexture(images[i])); }));
const list = assets + 'textures/textures.json';
writeFileSync(list, readFileSync(list, 'utf8').replaceAll('.png"', '.webp"'));
console.log(total[0] ? `합계 ${mb(total[0])} → ${mb(total[1])}` : '새로 압축할 파일이 없다');

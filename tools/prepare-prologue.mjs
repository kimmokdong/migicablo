// Wrangler에서만 실행한다. Vite 개발 서버와 로컬 미리보기는 원본 MP4를 사용한다.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const base = 'dist/assets/prologue/echoes';
const film = readFileSync(base + '.mp4');
const size = 20 * 1024 * 1024;
const hash = createHash('sha256').update(film).digest('hex');
for (let offset = 0; offset < film.length; offset += size) {
  writeFileSync(base + '-' + offset / size + '.bin', film.subarray(offset, offset + size));
}
writeFileSync('dist/prologue-info.json', JSON.stringify({ size, length: film.length, hash }));
writeFileSync('dist/.assetsignore', '/assets/prologue/echoes.mp4\n/prologue-info.json\n');

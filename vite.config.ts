import { defineConfig, type Plugin } from 'vite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** `virtual:ui-art-manifest` = the file names in public/assets/ui, read at build / serve time, so the UI only requests
 *  painted icons that exist (no 404s while art is still being generated). Dev: re-read when a file is added / removed. */
function uiArtManifest(): Plugin {
  const id = 'virtual:ui-art-manifest', rid = '\0' + id;
  const dir = fileURLToPath(new URL('./public/assets/ui', import.meta.url));
  const list = (): string[] => { try { return readdirSync(dir).sort(); } catch { return []; } };
  return {
    name: 'ui-art-manifest',
    resolveId: (s) => (s === id ? rid : null),
    load: (i) => (i === rid ? `export default ${JSON.stringify(list())};` : null),
    configureServer(server) {
      server.watcher.add(dir);
      const touch = (f: string): void => {
        if (!f.replace(/\\/g, '/').includes('/public/assets/ui/')) return;
        const g = server.moduleGraph; const m = g?.getModuleById(rid); if (m) g.invalidateModule(m);
      };
      server.watcher.on('add', touch); server.watcher.on('unlink', touch);
    },
  };
}

/** 폴더 내용의 해시. 줄바꿈 형식은 PC마다 달라 코드에서는 무시한다. */
function contentVersion(...folders: string[]): string {
  const hash = createHash('sha256');
  for (const folder of folders) {
    const dir = fileURLToPath(new URL(folder, import.meta.url));
    for (const file of readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name)).sort()) {
      hash.update(file.slice(dir.length).replaceAll('\\', '/')).update(file.endsWith('.ts') ? readFileSync(file, 'utf8').replaceAll('\r\n', '\n') : readFileSync(file));
    }
  }
  return hash.digest('hex').slice(0, 10);
}

// Cloudflare에서 하위 경로에서도 실행되도록 정적 자산에 상대 경로를 사용한다.
// __DEV_TOOLS__ is a compile-time literal: true in the dev server and in `--mode qa` builds, false in the release build,
// so every `if (__DEV_TOOLS__)` branch (test scenes, autopilot, URL switches, window.__dev) is removed from release output.
// __ASSET_VERSION__: 텍스처나 모델이 바뀌면 주소(src/core/assetUrl.ts)가 달라져 오래 캐시해도 새 파일을 받는다.
// __SIM_VERSION__: 전투 규칙이나 세계 생성이 바뀌면 달라져, 이전 버전에서 저장한 전투를 잘못 이어 붙이지 않는다.
export default defineConfig(({ mode }) => ({
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production'), __ASSET_VERSION__: JSON.stringify(contentVersion('./public/assets/textures/', './public/assets/models/')),
    __SIM_VERSION__: JSON.stringify(contentVersion('./src/sim/', './src/data/', './src/world/', './src/core/')) },
  base: './',
  plugins: [uiArtManifest()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 2500,
    sourcemap: false,
  },
  server: { host: '127.0.0.1' },
  preview: { host: '127.0.0.1' },
}));

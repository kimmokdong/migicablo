import { defineConfig, type Plugin } from 'vite';
import { readdirSync } from 'node:fs';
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

// Static, relative-path build so the game runs from any sub-path (GitHub Pages, Netlify, file server).
// __DEV_TOOLS__ is a compile-time literal: true in the dev server and in `--mode qa` builds, false in the release build,
// so every `if (__DEV_TOOLS__)` branch (test scenes, autopilot, URL switches, window.__dev) is removed from release output.
export default defineConfig(({ mode }) => ({
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production') },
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

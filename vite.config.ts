import { defineConfig } from 'vite';

// Static, relative-path build so the game runs from any sub-path (GitHub Pages, Netlify, file server).
// __DEV_TOOLS__ is a compile-time literal: true in the dev server and in `--mode qa` builds, false in the release build,
// so every `if (__DEV_TOOLS__)` branch (test scenes, autopilot, URL switches, window.__dev) is removed from release output.
export default defineConfig(({ mode }) => ({
  define: { __DEV_TOOLS__: JSON.stringify(mode !== 'production') },
  base: './',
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

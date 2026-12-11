/// <reference types="vite/client" />
/** compile-time literal, see vite.config.ts */
declare const __DEV_TOOLS__: boolean;

/** File names in public/assets/ui (vite.config.ts plugin `ui-art-manifest`). */
declare module 'virtual:ui-art-manifest' { const files: string[]; export default files; }

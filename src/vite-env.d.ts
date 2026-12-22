/// <reference types="vite/client" />
/** compile-time literal, see vite.config.ts */
declare const __DEV_TOOLS__: boolean;
/** 텍스처와 모델 내용의 해시 (vite.config.ts) */
declare const __ASSET_VERSION__: string;
/** 전투 규칙과 세계 생성 코드의 해시 (vite.config.ts) */
declare const __SIM_VERSION__: string;

/** File names in public/assets/ui (vite.config.ts plugin `ui-art-manifest`). */
declare module 'virtual:ui-art-manifest' { const files: string[]; export default files; }

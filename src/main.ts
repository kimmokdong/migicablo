import { Engine } from './render/engine';
import { setTextureAnisotropy } from './render/materials';
import { QUALITY, type Quality } from './render/globals';
import type { TimeOfDay } from './world/types';
import { DEV_TOOLS } from './core/devtools';

export interface SceneController { update(dt: number): void; dispose?(): void; }

// Release builds ignore every URL parameter (they are all development switches) and always start the game.
const params = DEV_TOOLS ? new URLSearchParams(location.search) : new URLSearchParams();
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const quality = (params.get('quality') as Quality) || 'high';
setTextureAnisotropy(QUALITY[quality]?.anisotropy ?? 8);
const engine = new Engine(canvas, QUALITY[quality] ? quality : 'high');
if (params.get('tod')) engine.setTimeOfDay(params.get('tod') as TimeOfDay);
if (params.get('tm')) engine.setToneMapping(params.get('tm') as 'aces' | 'agx' | 'neutral');

const w = window as any;
w.__ready = false;
const cpu = { update: 0, render: 0 };
if (DEV_TOOLS) w.__perf = () => ({ ...engine.perf(), cpuUpdateMs: +cpu.update.toFixed(2), cpuRenderMs: +cpu.render.toFixed(2), ...(w.__perfExtra?.() ?? {}) });

async function boot(): Promise<void> {
  const sceneName = params.get('scene') || 'game';
  let scene: SceneController | null = null;
  // Test scenes exist only in dev / QA builds (the release build drops this whole block and its chunks).
  if (__DEV_TOOLS__) {
    switch (sceneName) {
      case 'lab': { const { createLabScene } = await import('./scenes/lab'); scene = await createLabScene(engine, params); break; }
      case 'ui': { const { createUiSandbox } = await import('./scenes/uiSandbox'); scene = await createUiSandbox(engine, params); break; }
      case 'audio': { const { createAudioLab } = await import('./scenes/audioLab'); scene = await createAudioLab(params); break; }
      case 'world': { const { createWorldPreview } = await import('./scenes/worldPreview'); scene = await createWorldPreview(engine, params); break; }
      case 'art': { const { createArtScene } = await import('./scenes/art'); scene = await createArtScene(engine, params); break; }
      // 마법 전시장 (spell & reaction gallery): a real run on the arena driven by src/ui/gallery (dev / QA only)
      case 'gallery': { const { createGameScene } = await import('./scenes/game'); scene = await createGameScene(engine, params, { gallery: true }); break; }
    }
  }
  if (!scene) { const { createGameScene } = await import('./scenes/game'); scene = await createGameScene(engine, params); }
  const active = scene;
  let last = performance.now();
  const freeze = params.get('t');
  if (freeze) engine.time = +freeze;
  let frames = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const t0 = performance.now();
    active.update(dt);
    const t1 = performance.now();
    engine.decayFlash(dt);
    engine.render(dt);
    const t2 = performance.now();
    cpu.update += (t1 - t0 - cpu.update) * 0.05; cpu.render += (t2 - t1 - cpu.render) * 0.05;
    if (++frames === 3) w.__ready = true;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:0;color:#f88;padding:24px;white-space:pre-wrap">${String(e?.stack || e)}</pre>`); });

import { Engine } from './render/engine';
import { setTextureAnisotropy } from './render/materials';
import { QUALITY, type Quality } from './render/globals';
import type { TimeOfDay } from './world/types';

export interface SceneController { update(dt: number): void; dispose?(): void; }

const params = new URLSearchParams(location.search);
const canvas = document.getElementById('gl') as HTMLCanvasElement;
const quality = (params.get('quality') as Quality) || 'high';
setTextureAnisotropy(QUALITY[quality]?.anisotropy ?? 8);
const engine = new Engine(canvas, QUALITY[quality] ? quality : 'high');
if (params.get('tod')) engine.setTimeOfDay(params.get('tod') as TimeOfDay);
if (params.get('tm')) engine.setToneMapping(params.get('tm') as 'aces' | 'agx' | 'neutral');

const w = window as any;
w.__ready = false;
w.__perf = () => engine.perf();

async function boot(): Promise<void> {
  const sceneName = params.get('scene') || 'art';
  let scene: SceneController;
  switch (sceneName) {
    case 'lab': {
      const { createLabScene } = await import('./scenes/lab');
      scene = await createLabScene(engine, params);
      break;
    }
    case 'game': {
      const { createGameScene } = await import('./scenes/game');
      scene = await createGameScene(engine, params);
      break;
    }
    case 'ui': {
      const { createUiSandbox } = await import('./scenes/uiSandbox');
      scene = await createUiSandbox(engine, params);
      break;
    }
    case 'audio': {
      const { createAudioLab } = await import('./scenes/audioLab');
      scene = await createAudioLab(params);
      break;
    }
    case 'art':
    default: {
      const { createArtScene } = await import('./scenes/art');
      scene = await createArtScene(engine, params);
    }
  }
  let last = performance.now();
  const freeze = params.get('t');
  if (freeze) engine.time = +freeze;
  let frames = 0;
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    scene.update(dt);
    engine.decayFlash(dt);
    engine.render(dt);
    if (++frames === 3) w.__ready = true;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="position:fixed;inset:0;color:#f88;padding:24px;white-space:pre-wrap">${String(e?.stack || e)}</pre>`); });

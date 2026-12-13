// Audio Lab (?scene=audio): every sound with play buttons, loop toggles, music state/intensity, weather/time selectors,
// live master meter, analysis + stress-mix + waveform/spectrogram views. Dev hooks: window.__dev.play(id),
// __dev.renderAll(), __dev.analyze(), __dev.stress(), __dev.viz(ids), __dev.director.

import { AudioDirector, type MusicState } from '../audio';
import { DEFAULT_VOLUMES } from '../audio/engine';
import { analyzeLibrary, drawBuffer, stressMix, type StressResult } from '../audio/analysis';
import { MUSIC_STATES } from '../audio/music';
import type { TimeOfDay, Weather } from '../world/types';

export interface LabScene { update(dt: number): void; dispose?(): void }

const TODS: TimeOfDay[] = ['dusk', 'dawn', 'noon', 'blueNight', 'starNight', 'eclipse', 'manaStorm'];
const WEATHERS: Weather[] = ['clear', 'rain', 'gale', 'coldSnap', 'heatWave', 'fog', 'lowGravity', 'manaStorm', 'crystalResonance', 'dimensionalRift'];

export async function createAudioLab(_params: URLSearchParams): Promise<LabScene> {
  const dir = new AudioDirector({ seed: 'lab' });
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#0b0810;color:#d9d3e6;font:13px/1.4 system-ui,sans-serif;padding:14px 18px;z-index:10;pointer-events:auto';
  document.body.appendChild(root);
  const css = document.createElement('style');
  css.textContent = `#alab button{background:#1c1726;color:#e8e0f5;border:1px solid #3a3050;border-radius:4px;padding:3px 7px;margin:2px;cursor:pointer;font:12px monospace}
#alab button:hover{background:#2a2238}#alab button.on{background:#5a3a8a}#alab h3{margin:12px 0 4px;color:#b9a6e0;font-size:13px;letter-spacing:.06em;text-transform:uppercase}
#alab select,#alab input{background:#1c1726;color:#e8e0f5;border:1px solid #3a3050}#alab .row{display:flex;gap:14px;align-items:center;flex-wrap:wrap}
#alab pre{background:#120f18;padding:8px;max-height:260px;overflow:auto;font-size:11px}`;
  document.head.appendChild(css);
  root.id = 'alab';
  root.innerHTML = `<div class="row"><b style="font-size:16px;color:#fff">ARCANE ASCENSION · Audio Lab</b>
    <button id="al-unlock">Unlock audio</button><span id="al-status">rendering…</span>
    <canvas id="al-meter" width="320" height="22" style="background:#120f18"></canvas><span id="al-mtxt" style="font-family:monospace"></span></div>
  <div class="row" style="margin-top:8px">
    <label>Music <select id="al-ms">${MUSIC_STATES.map((s) => `<option>${s}</option>`).join('')}</select></label>
    <label>Intensity <input id="al-int" type="range" min="0" max="1" step="0.01" value="0.3"><span id="al-intv">0.30</span></label>
    <label>Time <select id="al-tod">${TODS.map((s) => `<option>${s}</option>`).join('')}</select></label>
    <label>Weather <select id="al-w">${WEATHERS.map((s) => `<option>${s}</option>`).join('')}</select></label>
    ${(['master', 'music', 'sfx', 'ambience', 'ui'] as const).map((k) => `<label>${k} <input data-vol="${k}" type="range" min="0" max="1" step="0.01" value="${DEFAULT_VOLUMES[k]}" style="width:70px"></label>`).join('')}
    <button id="al-an">Analyze</button><button id="al-st">Stress mix 20 s</button><button id="al-stp">▶ stress</button>
  </div>
  <div id="al-info" style="font-family:monospace;font-size:11px;margin-top:4px"></div>
  <pre id="al-out" style="display:none"></pre>
  <div id="al-viz" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px"></div>
  <div id="al-list"></div>`;
  const $ = <T extends HTMLElement>(id: string): T => root.querySelector('#' + id) as T;

  // sound list grouped by prefix
  const list = $('al-list');
  const groups = new Map<string, string[]>();
  for (const d of dir.lib.defs) { const g = d.id.split('.')[0]; if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push(d.id); }
  const loopSlots = new Map<string, number>();
  const beds = new Map<string, { src: AudioBufferSourceNode; level: GainNode }>();
  let loopKey = 1_000_000;
  for (const [g, ids] of groups) {
    const h = document.createElement('h3'); h.textContent = `${g} (${ids.length})`; list.appendChild(h);
    const box = document.createElement('div'); list.appendChild(box);
    for (const id of ids) {
      const b = document.createElement('button'); b.textContent = id.slice(g.length + 1) || id; b.title = id;
      const isLoop = !!dir.lib.get(id)?.recipe.loop;
      if (isLoop) b.textContent = '⟳ ' + b.textContent;
      b.onclick = async () => {
        await dir.unlock();
        const e = dir.engine; if (!e) return;
        if (isLoop && dir.lib.get(id)?.recipe.bus === 'amb') {
          const active = beds.get(id);
          if (active) {
            active.level.gain.setTargetAtTime(0, e.now, 0.035);
            active.src.stop(e.now + 0.2); beds.delete(id); b.classList.remove('on'); return;
          }
          const def = dir.lib.get(id)!, buffer = def.buffers?.[0];
          if (!e.ctx || !buffer) return;
          const src = e.ctx.createBufferSource(), level = e.ctx.createGain();
          src.buffer = buffer; src.loop = true; level.gain.value = 0;
          level.gain.setTargetAtTime(def.recipe.vol ?? 0.4, e.now, 0.035);
          src.connect(level).connect(e.ambBus); src.start(); beds.set(id, { src, level }); b.classList.add('on');
        } else if (isLoop) {
          const s = loopSlots.get(id);
          if (s !== undefined) { e.loopStop(s); loopSlots.delete(id); b.classList.remove('on'); }
          else { const k = loopKey++; const si = e.loopStart(k, dir.lib.index(id), 1, NaN, NaN); if (si >= 0) { loopSlots.set(id, si); b.classList.add('on'); } }
        } else dir.play(id);
      };
      box.appendChild(b);
    }
  }

  $('al-unlock').onclick = () => { void dir.unlock().then(() => applyEnv()); };
  const applyEnv = (): void => dir.setEnvironment({ timeOfDay: $<HTMLSelectElement>('al-tod').value as TimeOfDay, weather: $<HTMLSelectElement>('al-w').value as Weather, windStrength: 0.6 });
  $<HTMLSelectElement>('al-tod').onchange = applyEnv; $<HTMLSelectElement>('al-w').onchange = applyEnv;
  $<HTMLSelectElement>('al-ms').value = 'silent';
  $<HTMLSelectElement>('al-ms').onchange = async () => { await dir.unlock(); dir.autoMusic = false; dir.setMusicState($<HTMLSelectElement>('al-ms').value as MusicState, +$<HTMLInputElement>('al-int').value); };
  $<HTMLInputElement>('al-int').oninput = () => { const v = +$<HTMLInputElement>('al-int').value; $('al-intv').textContent = v.toFixed(2); dir.music?.setIntensity(v); };
  root.querySelectorAll<HTMLInputElement>('[data-vol]').forEach((el) => { el.oninput = () => dir.setVolumes({ [el.dataset.vol!]: +el.value }); });

  const out = $('al-out');
  const show = (o: unknown): void => { out.style.display = 'block'; out.textContent = typeof o === 'string' ? o : JSON.stringify(o, null, 1); };
  let lastStress: AudioBuffer | null = null;
  const dev = {
    director: dir,
    play: (id: string) => { void dir.unlock(); return dir.play(id); },
    renderAll: async () => {
      const t0 = performance.now();
      await dir.lib.renderAll();
      return { sounds: dir.lib.size, rendered: dir.lib.rendered, wallMs: Math.round(performance.now() - t0), renderMs: Math.round(dir.lib.renderMs), MB: +(dir.lib.bytes / 1048576).toFixed(1) };
    },
    analyze: async () => { await dir.lib.renderAll(); const a = analyzeLibrary(dir.lib); show({ flagged: a.flagged, totalMB: a.totalMB }); return a; },
    stress: async (seconds = 20, mode: 0 | 1 | 2 | 3 | 4 = 0): Promise<StressResult> => {
      await dir.lib.renderAll();
      const { result, buffer } = await stressMix(dir.lib, seconds, mode);
      lastStress = buffer; show(result); return result;
    },
    playStress: async () => {
      await dir.unlock(); const e = dir.engine; if (!e || !lastStress || !e.ctx) return;
      const s = e.ctx.createBufferSource(); s.buffer = lastStress; s.connect(e.ctx.destination); s.start();
    },
    viz: async (ids: string[], w = 380, h = 200) => {
      await dir.lib.renderAll();
      const v = $('al-viz'); v.innerHTML = '';
      for (const id of ids) {
        const b = id === 'stress' ? lastStress : dir.lib.get(id)?.buffers?.[0];
        if (!b) continue;
        const c = document.createElement('canvas'); c.width = id === 'stress' ? w * 2 + 6 : w; c.height = h; v.appendChild(c);
        drawBuffer(c, b, id);
      }
      list.style.display = 'none'; out.style.display = 'none';
      return ids.length;
    },
    meter: () => ({ ...dir.meterOut }),
  };
  (window as unknown as { __dev: typeof dev }).__dev = dev;
  $('al-an').onclick = () => { void dev.analyze(); };
  $('al-st').onclick = () => { void dev.stress(); };
  $('al-stp').onclick = () => { void dev.playStress(); };

  void dir.loading.then(() => { $('al-status').textContent = `${dir.lib.size} sounds rendered in ${Math.round(dir.lib.renderMs)} ms · ${(dir.lib.bytes / 1048576).toFixed(1)} MB`; });
  (window as unknown as { __ready: boolean }).__ready = true;

  const mc = $<HTMLCanvasElement>('al-meter'); const mg = mc.getContext('2d')!;
  let peakHold = 0;
  return {
    update(dt: number) {
      dir.update(dt);
      const m = dir.meterOut;
      peakHold = Math.max(m.peak, peakHold - dt * 0.5);
      const db = (x: number): number => (x > 1e-6 ? 20 * Math.log10(x) : -96);
      const px = (d: number): number => Math.max(0, Math.min(1, (d + 60) / 60)) * mc.width;
      mg.fillStyle = '#120f18'; mg.fillRect(0, 0, mc.width, mc.height);
      mg.fillStyle = '#4caf7a'; mg.fillRect(0, 4, px(db(m.rms)), 14);
      mg.fillStyle = db(m.peak) > -1 ? '#ff5252' : '#c8e65a'; mg.fillRect(px(db(peakHold)) - 2, 2, 3, 18);
      $('al-mtxt').textContent = `peak ${db(m.peak).toFixed(1)} dBFS · rms ${db(m.rms).toFixed(1)} · voices ${dir.engine?.activeVoices() ?? 0}`;
      if (dir.music) $('al-info').textContent = `music ${dir.music.state} · ${dir.music.tempo.toFixed(0)} bpm · chord ${dir.music.currentChord} · I=${dir.music.intensity.toFixed(2)} · layers ${JSON.stringify(dir.music.levels(), (_k, v) => typeof v === 'number' ? +v.toFixed(2) : v)}`;
    },
    dispose() {
      for (const { src } of beds.values()) src.stop();
      for (const slot of loopSlots.values()) dir.engine?.loopStop(slot);
      root.remove(); css.remove();
    },
  };
}

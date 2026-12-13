// Generative ambience. An always-on high-altitude wind bed is synthesised live (two decorrelated pink-noise bands with
// slow LFOs on cutoff and level + a faint "through the ruins" whistle); weather/time-of-day beds are pre-rendered
// seamless loops crossfaded with long time constants; sparse one-shots (distant thunder, ice ticks, chimes, gusts,
// birds at dawn, star twinkles, rift groans, mana zaps, stone creaks) are scattered around the listener; POIs emit
// positional one-shots (seal hum, crystal chimes, spring water) when the listener is near.

import type { TimeOfDay, Weather } from '../world/types';
import type { AudioEngine } from './engine';
import { noiseBuffer } from './synth/core';

export interface AmbienceEnv { timeOfDay: TimeOfDay; weather: Weather; windStrength?: number }
export interface AmbiencePoi { kind: string; x: number; z: number }

type BedName = 'rain' | 'mana' | 'rift' | 'heat' | 'lowGrav' | 'fog' | 'eclipse' | 'crystal';
interface Bed { gain: GainNode; src: AudioBufferSourceNode | null; target: number; cur: number }
interface Spot { id: string; min: number; max: number; t: number; dist: [number, number]; gain: number }

const WEATHER_BEDS: Record<Weather, Partial<Record<BedName, number>>> = {
  clear: {}, rain: { rain: 0.9 }, gale: {}, coldSnap: {}, heatWave: { heat: 0.8 }, fog: { fog: 0.9 }, lowGravity: { lowGrav: 0.8 },
  manaStorm: { mana: 0.9 }, crystalResonance: { crystal: 0.8 }, dimensionalRift: { rift: 0.9 },
};
const WEATHER_WIND: Record<Weather, number> = {
  clear: 0.55, rain: 0.6, gale: 1, coldSnap: 0.7, heatWave: 0.35, fog: 0.3, lowGravity: 0.45, manaStorm: 0.6, crystalResonance: 0.45, dimensionalRift: 0.5,
};

export class Ambience {
  readonly engine: AudioEngine;
  env: AmbienceEnv = { timeOfDay: 'dusk', weather: 'clear', windStrength: 0.5 };
  private beds: Partial<Record<BedName, Bed>> = {};
  private windGain: GainNode | null = null; private windLp: BiquadFilterNode[] = []; private whistle: GainNode | null = null;
  private windTarget = 0; private windBright = 1;
  private spots: Spot[] = [];
  private pois: readonly AmbiencePoi[] = []; private poiTimer = 4;
  private started = false;

  constructor(engine: AudioEngine) { this.engine = engine; }

  private startWind(): void {
    const c = this.engine.ctx; if (!c || this.windGain) return;
    this.windGain = c.createGain(); this.windGain.gain.value = 0; this.windGain.connect(this.engine.ambBus);
    for (let side = -1; side <= 1; side += 2) {
      const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 'pink'); src.loop = true; src.playbackRate.value = side < 0 ? 0.93 : 1.07;
      const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 420; bp.Q.value = 0.7;
      const lfo = c.createOscillator(); lfo.frequency.value = side < 0 ? 0.061 : 0.083;
      const lg = c.createGain(); lg.gain.value = 260; lfo.connect(lg); lg.connect(bp.frequency);
      const amp = c.createGain(); amp.gain.value = 0.55;
      const lfo2 = c.createOscillator(); lfo2.frequency.value = side < 0 ? 0.047 : 0.031;
      const lg2 = c.createGain(); lg2.gain.value = 0.35; lfo2.connect(lg2); lg2.connect(amp.gain);
      const pan = c.createStereoPanner(); pan.pan.value = side * 0.7;
      src.connect(bp); bp.connect(amp); amp.connect(pan); pan.connect(this.windGain);
      src.start(0, side < 0 ? 0.3 : 1.7); lfo.start(); lfo2.start();
      this.windLp.push(bp);
    }
    // whistle through the arches
    const src = c.createBufferSource(); src.buffer = noiseBuffer(c, 'white'); src.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 940; bp.Q.value = 14;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.11; const lg = c.createGain(); lg.gain.value = 140; lfo.connect(lg); lg.connect(bp.frequency);
    this.whistle = c.createGain(); this.whistle.gain.value = 0.0;
    const lfo2 = c.createOscillator(); lfo2.frequency.value = 0.07; const lg2 = c.createGain(); lg2.gain.value = 0.06; lfo2.connect(lg2); lg2.connect(this.whistle.gain);
    src.connect(bp); bp.connect(this.whistle); this.whistle.connect(this.windGain);
    src.start(); lfo.start(); lfo2.start();
  }

  setEnvironment(env: AmbienceEnv, fade = 4): void {
    this.env = { windStrength: 0.5, ...env };
    const c = this.engine.ctx; if (!c) return;
    this.startWind(); this.started = true;
    const w = this.env.weather, tod = this.env.timeOfDay;
    const want: Partial<Record<BedName, number>> = { ...WEATHER_BEDS[w] };
    if (tod === 'eclipse') want.eclipse = 0.7;
    if (tod === 'manaStorm') want.mana = Math.max(want.mana ?? 0, 0.5);
    const names: BedName[] = ['rain', 'mana', 'rift', 'heat', 'lowGrav', 'fog', 'eclipse', 'crystal'];
    for (const n of names) this.setBed(n, want[n] ?? 0, fade);
    const ws = this.env.windStrength ?? 0.5;
    this.windTarget = WEATHER_WIND[w] * (0.6 + 0.6 * ws);
    this.windBright = tod === 'noon' ? 1.4 : tod === 'blueNight' ? 0.7 : tod === 'starNight' ? 0.8 : tod === 'eclipse' ? 0.6 : w === 'coldSnap' ? 1.8 : 1;
    const t = c.currentTime;
    this.windGain!.gain.setTargetAtTime(this.windTarget * 0.55, t, fade / 3);
    for (const b of this.windLp) b.Q.setTargetAtTime(w === 'gale' ? 1.1 : 0.7, t, fade / 3);
    this.whistle!.gain.setTargetAtTime(w === 'gale' || w === 'coldSnap' ? 0.09 : 0.04, t, fade / 3);
    // one-shot spots
    const S = (id: string, min: number, max: number, gain = 1, dist: [number, number] = [18, 40]): Spot => ({ id, min, max, t: min * 0.3 + Math.random() * min, gain, dist });
    this.spots = [S('amb.stoneCreak', 14, 30, 0.8)];
    if (w === 'rain') this.spots.push(S('amb.thunderFar', 9, 22, 1, [60, 90]));
    if (w === 'gale') this.spots.push(S('amb.gust', 3, 7));
    if (w === 'clear' || w === 'lowGravity') this.spots.push(S('amb.gust', 12, 25, 0.6));
    if (w === 'coldSnap') this.spots.push(S('amb.iceTick', 0.6, 2.5, 1, [4, 18]));
    if (w === 'manaStorm' || tod === 'manaStorm') this.spots.push(S('amb.manaZap', 2, 6, 1, [10, 30]));
    if (w === 'crystalResonance') this.spots.push(S('amb.chime', 2, 6));
    if (w === 'dimensionalRift') this.spots.push(S('amb.riftGroan', 8, 16));
    if (tod === 'dawn') this.spots.push(S('amb.bird', 4, 11, 1, [25, 50]));
    if (tod === 'starNight' || tod === 'blueNight') this.spots.push(S('amb.twinkle', 3, 8));
  }

  setPois(pois: readonly AmbiencePoi[]): void { this.pois = pois; this.poiTimer = 4; }

  private setBed(n: BedName, target: number, fade: number): void {
    const c = this.engine.ctx; if (!c) return;
    let b = this.beds[n];
    if (!b) {
      if (target <= 0) return;
      const g = c.createGain(); g.gain.value = 0; g.connect(this.engine.ambBus);
      b = { gain: g, src: null, target: 0, cur: 0 }; this.beds[n] = b;
    }
    b.target = target;
    const vg = this.engine.lib.get(`amb.${n}.loop`)?.recipe.vol ?? 0.4;
    b.gain.gain.setTargetAtTime(target * vg, c.currentTime, fade / 3);
  }

  update(dt: number): void {
    const e = this.engine, c = e.ctx; if (!c || !this.started) return;
    // start bed sources once their buffers exist; stop silent ones
    for (const key in this.beds) {
      const n = key as BedName; const b = this.beds[n]!;
      if (b.target > 0 && !b.src) {
        const d = e.lib.get(`amb.${n}.loop`);
        if (d?.buffers?.length) {
          const s = c.createBufferSource(); s.buffer = d.buffers[0]; s.loop = true; s.connect(b.gain);
          s.start(c.currentTime, Math.random() * d.buffers[0].duration); b.src = s;
        } else if (d) e.lib.enqueue(d);
      } else if (b.target <= 0 && b.src && b.gain.gain.value < 0.002) { try { b.src.stop(); } catch { /* */ } b.src = null; }
    }
    // wind brightness drifts with gusts
    const t = c.currentTime;
    for (const b of this.windLp) if (Math.random() < dt * 0.5) b.frequency.setTargetAtTime((280 + Math.random() * 420) * this.windBright, t, 1.5);
    // scattered one-shots around the listener
    for (const s of this.spots) {
      s.t -= dt;
      if (s.t > 0) continue;
      s.t = s.min + Math.random() * (s.max - s.min);
      const a = Math.random() * Math.PI * 2, r = s.dist[0] + Math.random() * (s.dist[1] - s.dist[0]);
      e.play(e.lib.index(s.id), s.gain, 0.92 + Math.random() * 0.16, e.listenerX + Math.cos(a) * r * 0.35, e.listenerZ + Math.sin(a) * r * 0.35);
    }
    // POI positional one-shots
    this.poiTimer -= dt;
    if (this.poiTimer <= 0 && this.pois.length) {
      this.poiTimer = 5 + Math.random() * 6;
      let best: AmbiencePoi | null = null, bd = 32 * 32;
      for (const p of this.pois) {
        if (p.kind !== 'seal' && p.kind !== 'resCrystal' && p.kind !== 'spring' && p.kind !== 'core') continue;
        const dx = p.x - e.listenerX, dz = p.z - e.listenerZ, d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = p; }
      }
      if (best) {
        const id = best.kind === 'seal' || best.kind === 'core' ? 'poi.sealHum' : best.kind === 'resCrystal' ? 'amb.chime' : 'poi.springWater';
        e.play(e.lib.index(id), 1, 1, best.x, best.z);
      }
    }
  }
}

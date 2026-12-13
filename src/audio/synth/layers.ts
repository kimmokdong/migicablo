// Declarative layer specs + their Web Audio graph builders. A Recipe is `{ layers, sends, variants, … }`; every layer
// is a plain object so recipes can be merged/scaled (e.g. the generic fusion fallback mixes two element palettes).
//
// Signal path of one layer:  source → [filter] → [filter2] → [shaper] → [comb] → amp(env) → [tremolo] → [pan] → out
// Every variant re-rolls small random offsets (pitch, cutoff, gain, timing) so repeated plays never sound identical.

import { applyEnv, noiseBuffer, tanhCurve, type Env, type NoiseColor, type Rnd } from './core';

export interface Filt { type: BiquadFilterType; f: number; f1?: number; t?: number; q?: number; gain?: number }
export interface Comb { ms: number; ms1?: number; fb: number; t?: number }
export interface LBase {
  at?: number;          // start offset (s)
  g: number;            // peak gain
  env: Env;
  pan?: number;         // stereo position (stereo renders only)
  filter?: Filt; filter2?: Filt;
  shape?: number;       // tanh drive
  comb?: Comb;          // feedback comb (metallic / "body" resonance / warble when ms glides)
  trem?: { rate: number; depth: number };
  jit?: number;         // per-variant pitch jitter (ratio, default 0.03)
}
export type Layer =
  | (LBase & { k: 'sample'; buffer: AudioBuffer; offset: number; len: number; rate: number })
  | (LBase & { k: 'noise'; color: NoiseColor; rate?: number })
  | (LBase & { k: 'osc'; wave: OscillatorType; f: number; f1?: number; t?: number; stack?: number[]; vib?: { rate: number; cents: number } })
  | (LBase & { k: 'fm'; f: number; f1?: number; t?: number; ratio: number; index: number; index1?: number; it?: number })
  | (LBase & { k: 'bell'; f: number; partials: number[]; amps?: number[]; spread?: number })
  | (LBase & { k: 'pluck'; f: number; damp: number; bright?: number })
  | (LBase & { k: 'crackle'; rate: number; len: number; color?: NoiseColor; fade?: number })
  | (LBase & { k: 'bubbles'; n: number; len: number; fLo: number; fHi: number; rise?: number; bd?: number })
  | (LBase & { k: 'grains'; n: number; len: number; fLo: number; fHi: number; gd?: number; wave?: OscillatorType; spread?: number; fall?: number })
  | (LBase & { k: 'formant'; f: number; vowel: Vowel; stack?: number[]; vib?: { rate: number; cents: number } });
export type Vowel = 'a' | 'o' | 'u' | 'e' | 'i';

export type Bus = 'sfx' | 'ui' | 'music' | 'amb';
export interface Recipe {
  id: string;
  dur: number;                     // render length per variant (loops: loop length)
  layers: Layer[];
  variants?: number;               // default by duration (5 for short hits … 2 for long stingers)
  stereo?: boolean;                // loops and wide stingers
  loop?: boolean; xfade?: number;  // seamless loop with equal-power crossfade
  peak?: number;                   // normalise variant peak to this dBFS (default −3)
  sr?: number;                     // render sample rate override (low-content sounds use 24 kHz)
  // runtime defaults
  bus?: Bus; vol?: number; send?: number; voidSend?: number;
  prio?: number;                   // 0 ambience … 5 critical
  max?: number;                    // concurrent instances
  gap?: number;                    // min retrigger interval (s)
  group?: string;                  // analysis group (e.g. 'impact') for element-distinctness checks
}

const VOWELS: Record<Vowel, [number, number, number]> = {
  a: [800, 1150, 2900], o: [450, 800, 2830], u: [325, 700, 2700], e: [400, 1600, 2700], i: [270, 2140, 2950],
};

const jr = (r: Rnd, amt: number): number => 1 + (r() * 2 - 1) * amt;

function mkFilter(ctx: BaseAudioContext, F: Filt, t: number, span: number, r: Rnd, pj: number): BiquadFilterNode {
  const b = ctx.createBiquadFilter();
  b.type = F.type;
  const f0 = Math.min(18000, F.f * jr(r, 0.08) * (F.type === 'bandpass' || F.type === 'peaking' ? Math.sqrt(pj) : 1));
  b.frequency.setValueAtTime(f0, t);
  if (F.f1 !== undefined) b.frequency.exponentialRampToValueAtTime(Math.max(20, Math.min(18000, F.f1 * jr(r, 0.08))), t + (F.t ?? span));
  b.Q.value = F.q ?? (F.type === 'bandpass' ? 1 : 0.707);
  if (F.gain !== undefined) b.gain.value = F.gain;
  return b;
}

/** Build one layer into `dest` at absolute time `t0`. Returns the layer end time. */
export function buildLayer(ctx: BaseAudioContext, L: Layer, t0: number, r: Rnd, dest: AudioNode, stereo: boolean): number {
  const t = t0 + (L.at ?? 0) * jr(r, 0.06);
  const pj = jr(r, L.jit ?? 0.03);
  const env = L.env;
  const span = (env.a ?? 0.002) + (env.h ?? 0) + env.d;
  const amp = ctx.createGain(); amp.gain.value = 0;
  const end = applyEnv(amp.gain, t, env, L.g * jr(r, 0.12)) + 0.03;

  // --- source ---
  let src: AudioNode;
  const sum = (): GainNode => ctx.createGain();
  switch (L.k) {
    case 'sample': {
      const s = ctx.createBufferSource();
      s.buffer = L.buffer;
      const rate = L.rate * pj;
      s.playbackRate.value = rate;
      s.start(t, L.offset);
      // 같은 파일의 다음 구간과 다음 변형에 소리가 넘어가지 않도록 재생 속도를 반영한다.
      s.stop(Math.min(end, t + L.len / rate));
      src = s; break;
    }
    case 'noise': {
      const s = ctx.createBufferSource();
      s.buffer = noiseBuffer(ctx, L.color); s.loop = true;
      s.playbackRate.value = (L.rate ?? 1) * pj;
      s.start(t, r() * 2.5); s.stop(end);
      src = s; break;
    }
    case 'osc': {
      const g = sum(); const st = L.stack ?? [0];
      g.gain.value = 1 / Math.sqrt(st.length);
      for (const c of st) {
        const o = ctx.createOscillator(); o.type = L.wave;
        o.frequency.setValueAtTime(L.f * pj, t);
        if (L.f1 !== undefined) o.frequency.exponentialRampToValueAtTime(Math.max(5, L.f1 * pj), t + (L.t ?? span));
        o.detune.value = c + (r() * 2 - 1) * 3;
        if (L.vib) {
          const lfo = ctx.createOscillator(); lfo.frequency.value = L.vib.rate * jr(r, 0.1);
          const lg = ctx.createGain(); lg.gain.value = L.vib.cents; lfo.connect(lg); lg.connect(o.detune);
          lfo.start(t); lfo.stop(end);
        }
        o.connect(g); o.start(t); o.stop(end);
      }
      src = g; break;
    }
    case 'fm': {
      const c = ctx.createOscillator(); const m = ctx.createOscillator(); const mg = ctx.createGain();
      const f = L.f * pj;
      c.frequency.setValueAtTime(f, t); m.frequency.setValueAtTime(f * L.ratio, t);
      if (L.f1 !== undefined) {
        const te = t + (L.t ?? span);
        c.frequency.exponentialRampToValueAtTime(Math.max(5, L.f1 * pj), te);
        m.frequency.exponentialRampToValueAtTime(Math.max(5, L.f1 * pj * L.ratio), te);
      }
      mg.gain.setValueAtTime(L.index * f, t);
      if (L.index1 !== undefined) mg.gain.linearRampToValueAtTime(L.index1 * f, t + (L.it ?? span));
      m.connect(mg); mg.connect(c.frequency);
      c.start(t); m.start(t); c.stop(end); m.stop(end);
      src = c; break;
    }
    case 'bell': {
      const g = sum();
      const d = env.d;
      L.partials.forEach((p, i) => {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.value = L.f * pj * p * jr(r, L.spread ?? 0.004);
        const pg = ctx.createGain();
        const a = (L.amps?.[i] ?? 1 / (1 + i * 0.7)) * jr(r, 0.15);
        pg.gain.setValueAtTime(0, t); pg.gain.linearRampToValueAtTime(a, t + 0.002);
        pg.gain.setTargetAtTime(0, t + 0.002, d / 4.6 / (1 + i * 0.45));
        o.connect(pg); pg.connect(g); o.start(t); o.stop(end);
      });
      src = g; break;
    }
    case 'pluck': {
      const sr = ctx.sampleRate; const len = Math.ceil(span * sr) + 64;
      const data = new Float32Array(len);
      const N = Math.max(2, Math.round(sr / (L.f * pj)));
      const br = L.bright ?? 0.5; let lp = 0;
      for (let i = 0; i < N; i++) { const w = r() * 2 - 1; lp += br * (w - lp); data[i] = lp; }
      for (let i = N; i < len; i++) data[i] = (data[i - N] + data[i - N + 1 < i ? i - N + 1 : i - N]) * 0.5 * L.damp;
      const b = ctx.createBuffer(1, len, sr); b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      const s = ctx.createBufferSource(); s.buffer = b; s.start(t); s.stop(end);
      src = s; break;
    }
    case 'crackle': {
      const sr = ctx.sampleRate; const len = Math.ceil(L.len * sr);
      const data = new Float32Array(len);
      const nImp = Math.max(1, Math.round(L.rate * L.len * jr(r, 0.2)));
      const fade = L.fade ?? 0;
      for (let k = 0; k < nImp; k++) {
        const pos = r(); const st = Math.floor(pos * (len - 400));
        const amp = Math.pow(r(), 1.8) * (fade > 0 ? Math.pow(1 - pos, fade) : 1) * (r() < 0.5 ? -1 : 1);
        const dl = 20 + Math.floor(r() * 180);
        for (let i = 0; i < dl; i++) data[st + i] += amp * (r() * 2 - 1) * Math.exp(-i / (dl * 0.25));
      }
      const b = ctx.createBuffer(1, len, sr); b.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
      const s = ctx.createBufferSource(); s.buffer = b; s.start(t); s.stop(end);
      src = s; break;
    }
    case 'bubbles': {
      const g = sum();
      for (let k = 0; k < L.n; k++) {
        const bt = t + r() * L.len; const f = L.fLo * Math.pow(L.fHi / L.fLo, r()) * pj;
        const bd = (L.bd ?? 0.05) * jr(r, 0.4);
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.setValueAtTime(f, bt); o.frequency.exponentialRampToValueAtTime(f * (L.rise ?? 1.9), bt + bd);
        const og = ctx.createGain(); og.gain.setValueAtTime(0, bt);
        og.gain.linearRampToValueAtTime(0.3 + r() * 0.7, bt + 0.003); og.gain.setTargetAtTime(0, bt + 0.003, bd / 3);
        o.connect(og); og.connect(g); o.start(bt); o.stop(Math.min(end, bt + bd * 2 + 0.02));
      }
      src = g; break;
    }
    case 'grains': {
      const g = sum();
      for (let k = 0; k < L.n; k++) {
        const pos = r();
        const gt = t + pos * L.len; const f = L.fLo * Math.pow(L.fHi / L.fLo, r()) * pj;
        const gd = (L.gd ?? 0.03) * jr(r, 0.5);
        const o = ctx.createOscillator(); o.type = L.wave ?? 'sine'; o.frequency.value = f;
        const og = ctx.createGain(); og.gain.setValueAtTime(0, gt);
        const a = (0.25 + r() * 0.75) * (L.fall ? Math.pow(1 - pos, L.fall) : 1);
        og.gain.linearRampToValueAtTime(a, gt + gd * 0.15); og.gain.setTargetAtTime(0, gt + gd * 0.15, gd / 3.5);
        o.connect(og);
        if (stereo && L.spread) { const p = ctx.createStereoPanner(); p.pan.value = (r() * 2 - 1) * L.spread; og.connect(p); p.connect(g); }
        else og.connect(g);
        o.start(gt); o.stop(Math.min(end, gt + gd * 1.6 + 0.01));
      }
      src = g; break;
    }
    case 'formant': {
      const srcSum = sum(); const st = L.stack ?? [-7, 0, 7];
      srcSum.gain.value = 1 / st.length;
      for (const c of st) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = L.f * pj; o.detune.value = c;
        if (L.vib) {
          const lfo = ctx.createOscillator(); lfo.frequency.value = L.vib.rate * jr(r, 0.15);
          const lg = ctx.createGain(); lg.gain.value = L.vib.cents; lfo.connect(lg); lg.connect(o.detune); lfo.start(t); lfo.stop(end);
        }
        o.connect(srcSum); o.start(t); o.stop(end);
      }
      const out = sum(); const fm = VOWELS[L.vowel];
      const gains = [1, 0.55, 0.28];
      for (let i = 0; i < 3; i++) {
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = fm[i] * jr(r, 0.04); bp.Q.value = fm[i] / 90;
        const fg = ctx.createGain(); fg.gain.value = gains[i] * 3;
        srcSum.connect(bp); bp.connect(fg); fg.connect(out);
      }
      src = out; break;
    }
  }

  // --- processing chain ---
  let node: AudioNode = src;
  if (L.filter) { const f = mkFilter(ctx, L.filter, t, span, r, pj); node.connect(f); node = f; }
  if (L.filter2) { const f = mkFilter(ctx, L.filter2, t, span, r, pj); node.connect(f); node = f; }
  if (L.shape) { const ws = ctx.createWaveShaper(); ws.curve = tanhCurve(L.shape); ws.oversample = '2x'; node.connect(ws); node = ws; }
  if (L.comb) {
    const mix = ctx.createGain(); const dl = ctx.createDelay(0.1); const fb = ctx.createGain(); const out = ctx.createGain();
    dl.delayTime.setValueAtTime(L.comb.ms / 1000, t);
    if (L.comb.ms1 !== undefined) dl.delayTime.linearRampToValueAtTime(L.comb.ms1 / 1000, t + (L.comb.t ?? span));
    fb.gain.value = L.comb.fb; out.gain.value = 1 - L.comb.fb * 0.85;
    node.connect(mix); mix.connect(dl); dl.connect(fb); fb.connect(mix); mix.connect(out);
    node = out;
  }
  node.connect(amp); node = amp;
  if (L.trem) {
    const tg = ctx.createGain(); tg.gain.value = 1 - L.trem.depth * 0.5;
    const lfo = ctx.createOscillator(); lfo.frequency.value = L.trem.rate * jr(r, 0.1);
    const lg = ctx.createGain(); lg.gain.value = L.trem.depth * 0.5;
    lfo.connect(lg); lg.connect(tg.gain); lfo.start(t); lfo.stop(end);
    node.connect(tg); node = tg;
  }
  if (stereo) {
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, (L.pan ?? 0) + (r() * 2 - 1) * 0.15));
    node.connect(p); node = p;
  }
  node.connect(dest);
  return end;
}

// ---- DSL ---------------------------------------------------------------------------------------------------------
type O = Partial<LBase>;
export const E = (d: number, a = 0.002, h = 0, ae = false): Env => ({ a, h, d, ae });
export const swell = (a: number, d: number, h = 0): Env => ({ a, h, d, ae: true });
export const bp = (f: number, q = 1, f1?: number, t?: number): Filt => ({ type: 'bandpass', f, q, f1, t });
export const lp = (f: number, f1?: number, t?: number, q = 0.707): Filt => ({ type: 'lowpass', f, f1, t, q });
export const hp = (f: number, f1?: number, t?: number, q = 0.707): Filt => ({ type: 'highpass', f, f1, t, q });

export const noise = (color: NoiseColor, g: number, env: Env, filter?: Filt, o: O & { rate?: number } = {}): Layer =>
  ({ k: 'noise', color, g, env, filter, ...o });
export const osc = (wave: OscillatorType, f: number, f1: number | undefined, g: number, env: Env,
  o: O & { t?: number; stack?: number[]; vib?: { rate: number; cents: number } } = {}): Layer =>
  ({ k: 'osc', wave, f, f1, g, env, ...o });
export const fm = (f: number, ratio: number, index: number, g: number, env: Env,
  o: O & { f1?: number; t?: number; index1?: number; it?: number } = {}): Layer => ({ k: 'fm', f, ratio, index, g, env, ...o });
export const bell = (f: number, partials: number[], g: number, env: Env, o: O & { amps?: number[]; spread?: number } = {}): Layer =>
  ({ k: 'bell', f, partials, g, env, ...o });
export const pluck = (f: number, g: number, env: Env, damp = 0.996, o: O & { bright?: number } = {}): Layer =>
  ({ k: 'pluck', f, damp, g, env, ...o });
export const crackle = (rate: number, len: number, g: number, filter: Filt, o: O & { color?: NoiseColor; fade?: number } = {}): Layer =>
  ({ k: 'crackle', rate, len, g, env: E(len, 0.002, len * 0.7), filter, ...o });
export const bubbles = (n: number, len: number, fLo: number, fHi: number, g: number, o: O & { rise?: number; bd?: number; env?: Env } = {}): Layer =>
  ({ k: 'bubbles', n, len, fLo, fHi, g, env: o.env ?? E(len * 0.4, 0.002, len * 0.7), ...o });
export const grains = (n: number, len: number, fLo: number, fHi: number, g: number,
  o: O & { gd?: number; wave?: OscillatorType; spread?: number; fall?: number; env?: Env } = {}): Layer =>
  ({ k: 'grains', n, len, fLo, fHi, g, env: o.env ?? E(len * 0.4, 0.002, len * 0.75), ...o });
export const formant = (f: number, vowel: Vowel, g: number, env: Env, o: O & { stack?: number[]; vib?: { rate: number; cents: number } } = {}): Layer =>
  ({ k: 'formant', f, vowel, g, env, ...o });
/** Sub-bass sine drop. */
export const thump = (f0: number, f1: number, g: number, d: number, o: O = {}): Layer =>
  ({ k: 'osc', wave: 'sine', f: f0, f1, t: d * 0.6, g, env: E(d, 0.003), ...o });
/** Noise whoosh with a moving band-pass. */
export const whoosh = (fLo: number, fHi: number, g: number, d: number, o: O & { color?: NoiseColor; q?: number; rise?: number } = {}): Layer =>
  ({ k: 'noise', color: o.color ?? 'pink', g, env: swell(d * (o.rise ?? 0.55), d * (1 - (o.rise ?? 0.55))), filter: bp(fLo, o.q ?? 1.4, fHi, d), ...o });

/** Scale a list of layers (gain × g, time offset +dt, pitch × p). Used for tier scaling and pair blending. */
export function scaleLayers(ls: Layer[], g: number, dt = 0, p = 1): Layer[] {
  return ls.map((L) => {
    const c: Layer = { ...L, g: L.g * g, at: (L.at ?? 0) + dt };
    if (p !== 1) {
      if ('f' in c && typeof c.f === 'number') (c as { f: number }).f *= p;
      if ('f1' in c && typeof c.f1 === 'number') (c as { f1: number }).f1 *= p;
      if (c.k === 'grains' || c.k === 'bubbles') { c.fLo *= p; c.fHi *= p; }
    }
    return c;
  });
}

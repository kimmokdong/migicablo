// Low-level synthesis helpers shared by every recipe: seeded cosmetic RNG, cached noise sources, shaper curves,
// envelope application and buffer post-processing (DC removal, seamless-loop crossfade, peak normalisation).
// Audio is presentation-only, so it has its own RNG (never touches sim streams).

export type NoiseColor = 'white' | 'pink' | 'brown';
export type Rnd = () => number;

export function mulberry32(seed: number): Rnd {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashStr(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}

export const dbToGain = (db: number): number => Math.pow(10, db / 20);
export const gainToDb = (g: number): number => (g <= 1e-9 ? -180 : 20 * Math.log10(g));

// ---- noise -------------------------------------------------------------------------------------------------------
const NOISE_SR = 44100;
const NOISE_LEN = NOISE_SR * 3;           // 3 s, made seamless so looped noise never clicks
const noiseData: Partial<Record<NoiseColor, Float32Array>> = {};

function makeNoise(color: NoiseColor): Float32Array {
  const xf = 4096;
  const raw = new Float32Array(NOISE_LEN + xf);
  const r = mulberry32(color === 'white' ? 11 : color === 'pink' ? 23 : 37);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
  for (let i = 0; i < raw.length; i++) {
    const w = r() * 2 - 1;
    if (color === 'white') raw[i] = w;
    else if (color === 'pink') {   // Paul Kellet's refined pink filter
      b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
      raw[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362; b6 = w * 0.115926;
    } else { last = (last + 0.02 * w) / 1.02; raw[i] = last; }
  }
  const out = seamless(raw, NOISE_LEN, xf);
  removeDc(out, NOISE_SR);
  normalizePeak(out, 0.95);
  return out;
}

export function noiseSamples(color: NoiseColor): Float32Array {
  return noiseData[color] ?? (noiseData[color] = makeNoise(color));
}

const bufCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
export function noiseBuffer(ctx: BaseAudioContext, color: NoiseColor): AudioBuffer {
  let m = bufCache.get(ctx);
  if (!m) { m = new Map(); bufCache.set(ctx, m); }
  let b = m.get(color);
  if (!b) {
    b = ctx.createBuffer(1, NOISE_LEN, NOISE_SR);
    b.copyToChannel(noiseSamples(color) as Float32Array<ArrayBuffer>, 0);
    m.set(color, b);
  }
  return b;
}

// ---- shaping -----------------------------------------------------------------------------------------------------
const curveCache = new Map<number, Float32Array>();
/** tanh soft-saturation curve, normalised so ±1 → ±1. */
export function tanhCurve(drive: number): Float32Array<ArrayBuffer> {
  const k = Math.round(drive * 10) / 10;
  let c = curveCache.get(k);
  if (!c) {
    c = new Float32Array(1024);
    const n = Math.tanh(k);
    for (let i = 0; i < c.length; i++) { const x = (i / (c.length - 1)) * 2 - 1; c[i] = Math.tanh(k * x) / n; }
    curveCache.set(k, c);
  }
  return c as Float32Array<ArrayBuffer>;
}

/** Soft-limiter curve: input domain ±1 represents ±(1/pre). Linear below ~-6 dBFS, asymptotic to `ceiling`. */
export function softClipCurve(ceiling: number, pre: number): Float32Array<ArrayBuffer> {
  const c = new Float32Array(4096);
  for (let i = 0; i < c.length; i++) {
    const u = (i / (c.length - 1)) * 2 - 1;     // shaper input
    const x = u / pre;                           // original signal value
    c[i] = ceiling * Math.tanh(x / ceiling);
  }
  return c as Float32Array<ArrayBuffer>;
}

// ---- envelopes ---------------------------------------------------------------------------------------------------
export interface Env { a?: number; h?: number; d: number; ae?: boolean /* exponential attack = reversed-like swell */ }

/** Apply an AHD envelope to `p` starting at t. Returns the time after which the layer is silent (≈ −40 dB). */
export function applyEnv(p: AudioParam, t: number, env: Env, peak: number): number {
  const a = Math.max(0.0005, env.a ?? 0.002), h = env.h ?? 0, d = Math.max(0.005, env.d);
  if (env.ae) { p.setValueAtTime(peak * 0.001, t); p.exponentialRampToValueAtTime(peak, t + a); }
  else { p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a); }
  p.setValueAtTime(peak, t + a + h);
  p.setTargetAtTime(0, t + a + h, d / 4.6);
  return t + a + h + d * 1.15;
}

// ---- buffer post-processing --------------------------------------------------------------------------------------
/** Build a seamless loop of `len` samples from `src` (length ≥ len + xf) by crossfading the overflow into the head. */
export function seamless(src: Float32Array, len: number, xf: number): Float32Array {
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    if (i < xf) {
      const k = i / xf;
      out[i] = src[i] * Math.sin(k * Math.PI * 0.5) + src[len + i] * Math.cos(k * Math.PI * 0.5);
    } else out[i] = src[i];
  }
  return out;
}

/** One-pole DC blocker (~10 Hz) plus mean removal. */
export function removeDc(x: Float32Array, sr: number): void {
  let mean = 0;
  for (let i = 0; i < x.length; i++) mean += x[i];
  mean /= Math.max(1, x.length);
  const R = 1 - (2 * Math.PI * 10) / sr;
  let px = 0, py = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] - mean;
    const y = v - px + R * py;
    px = v; py = y; x[i] = y;
  }
}

export function peakOf(x: Float32Array): number {
  let p = 0;
  for (let i = 0; i < x.length; i++) { const a = x[i] < 0 ? -x[i] : x[i]; if (a > p) p = a; }
  return p;
}

export function normalizePeak(x: Float32Array, target: number): number {
  const p = peakOf(x);
  if (p < 1e-6) return 0;
  const g = target / p;
  for (let i = 0; i < x.length; i++) x[i] *= g;
  return g;
}

/** Yield to the event loop (keeps loading work in < 16 ms chunks). */
export function yieldFrame(): Promise<void> {
  return new Promise((r) => setTimeout(r, 0));
}

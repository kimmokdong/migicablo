// Offline rendering: every Recipe is rendered once at load into N AudioBuffer variants (all variants of a recipe share
// one OfflineAudioContext, laid end-to-end, then sliced). Also generates the reverb impulse responses.

import { dbToGain, hashStr, mulberry32, normalizePeak, removeDc, seamless } from './core';
import { buildLayer, type Recipe } from './layers';

export const RENDER_SR = 32000;   // content is band-limited to ~14 kHz by design; saves ~27% memory vs 44.1 kHz

export function variantCount(r: Recipe): number {
  if (r.variants) return r.variants;
  if (r.loop) return 1;
  return r.dur < 0.6 ? 4 : r.dur < 1.5 ? 3 : 2;
}

export async function renderRecipe(r: Recipe, sr = r.sr ?? RENDER_SR): Promise<AudioBuffer[]> {
  const nv = variantCount(r);
  const ch = r.stereo || r.loop ? 2 : 1;
  const xf = r.loop ? (r.xfade ?? Math.min(0.6, r.dur * 0.25)) : 0;
  const seg = r.dur + xf + 0.05;
  const segN = Math.ceil(seg * sr);
  const ctx = new OfflineAudioContext(ch, segN * nv, sr);
  const seed = hashStr(r.id);
  for (let v = 0; v < nv; v++) {
    const rng = mulberry32(seed ^ Math.imul(v + 1, 0x9e3779b1));
    const out = ctx.createGain(); out.connect(ctx.destination);
    const t0 = (v * segN) / sr + 0.001;
    for (const L of r.layers) buildLayer(ctx, L, t0, rng, out, ch === 2);
  }
  const full = await ctx.startRendering();
  const res: AudioBuffer[] = [];
  const target = dbToGain(r.peak ?? -3);
  const lenN = Math.ceil(r.dur * sr), xfN = Math.ceil(xf * sr);
  for (let v = 0; v < nv; v++) {
    const chans: Float32Array[] = [];
    for (let c = 0; c < ch; c++) chans.push(full.getChannelData(c).subarray(v * segN, v * segN + segN).slice());
    let outLen = lenN;
    if (r.loop) {
      for (let c = 0; c < ch; c++) { removeDc(chans[c], sr); chans[c] = seamless(chans[c], lenN, xfN); }
    } else {
      for (let c = 0; c < ch; c++) removeDc(chans[c], sr);
      // trim the tail below −54 dB re peak (inaudible after normalisation; the runtime reverb provides the space)
      let pk0 = 0;
      for (let c = 0; c < ch; c++) { const d = chans[c]; for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > pk0) pk0 = a; } }
      const thr = Math.max(1e-6, pk0 * 0.002);
      let last = 0;
      for (let c = 0; c < ch; c++) { const d = chans[c]; for (let i = Math.min(d.length, lenN) - 1; i > last; i--) if (Math.abs(d[i]) > thr) { last = i; break; } }
      outLen = Math.max(64, Math.min(lenN, last + Math.ceil(0.01 * sr)));
      const fN = Math.min(outLen, Math.ceil(0.006 * sr));
      for (let c = 0; c < ch; c++) for (let i = 0; i < fN; i++) chans[c][outLen - 1 - i] *= i / fN;
    }
    // joint peak normalisation across channels
    let pk = 0;
    for (let c = 0; c < ch; c++) { const d = chans[c]; for (let i = 0; i < outLen; i++) { const a = Math.abs(d[i]); if (a > pk) pk = a; } }
    const g = pk > 1e-6 ? target / pk : 0;
    const buf = new AudioBuffer({ numberOfChannels: ch, length: outLen, sampleRate: sr });
    for (let c = 0; c < ch; c++) {
      const d = chans[c].subarray(0, outLen);
      for (let i = 0; i < outLen; i++) d[i] *= g;
      buf.copyToChannel(d as Float32Array<ArrayBuffer>, c);
    }
    res.push(buf);
  }
  return res;
}

/**
 * Generated stereo impulse response: pre-delay, a few discrete early taps, then decorrelated noise with an exponential
 * decay and a time-varying one-pole low-pass (tail darkens as it decays — stone hall air absorption).
 */
export function makeImpulse(ctx: BaseAudioContext, opts: { t60: number; pre: number; bright: number; dark: number; swell?: number; seed: number; taps?: number }): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.ceil((opts.pre + opts.t60) * sr);
  const buf = ctx.createBuffer(2, len, sr);
  const preN = Math.floor(opts.pre * sr);
  for (let c = 0; c < 2; c++) {
    const d = new Float32Array(len);
    const r = mulberry32(opts.seed + c * 977);
    let y = 0;
    for (let i = preN; i < len; i++) {
      const t = (i - preN) / sr;
      const k = t / opts.t60;
      const fc = opts.bright * Math.pow(opts.dark / opts.bright, Math.min(1, k * 1.4));
      const a = 1 - Math.exp((-2 * Math.PI * fc) / sr);
      y += a * ((r() * 2 - 1) - y);
      const sw = opts.swell ? Math.min(1, t / opts.swell) : 1;
      d[i] = y * Math.exp(-6.9 * k) * sw * (1 + 0.4 * Math.sqrt(opts.bright / fc));
    }
    const taps = opts.taps ?? 5;
    for (let k = 0; k < taps; k++) {
      const pos = preN + Math.floor((0.004 + r() * 0.05) * sr);
      if (pos < len) d[pos] += (r() < 0.5 ? -1 : 1) * (0.5 - k * 0.07);
    }
    normalizePeak(d, 0.9);
    buf.copyToChannel(d as Float32Array<ArrayBuffer>, c);
  }
  return buf;
}

// Measurement tools (browser-side): per-buffer metrics, element-distinctness checks, the offline stress mix and
// waveform/spectrogram drawing. Used by the audio lab (?scene=audio) and tools/audio/analyze.ts.

import { ELEMENT_IDS, type ElementId } from '../data/elements';
import { AudioEngine } from './engine';
import { Music } from './music';
import { Ambience } from './ambience';
import type { SoundLibrary } from './sfx/library';
import { gainToDb } from './synth/core';

export interface BufferStats { peakDb: number; rmsDb: number; dur: number; centroid: number; dc: number; lowRatio: number }
export interface SoundReport extends BufferStats { id: string; group: string; variants: number; channels: number; len: number; flags: string[] }

// ---- FFT (radix-2, in place) ----
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi; re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

function mono(b: AudioBuffer): Float32Array {
  if (b.numberOfChannels === 1) return b.getChannelData(0);
  const a = b.getChannelData(0), c = b.getChannelData(1), m = new Float32Array(b.length);
  for (let i = 0; i < m.length; i++) m[i] = (a[i] + c[i]) * 0.5;
  return m;
}

export function bufferStats(b: AudioBuffer): BufferStats {
  let pk = 0, ss = 0, sum = 0, n = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) { const v = d[i]; const a = v < 0 ? -v : v; if (a > pk) pk = a; ss += v * v; sum += v; n++; }
  }
  const x = mono(b);
  // effective duration: last sample above −50 dB re peak
  const thr = pk * 0.00316; let last = 0;
  for (let i = x.length - 1; i >= 0; i--) if (Math.abs(x[i]) > thr) { last = i; break; }
  // spectral centroid over all frames (energy weighted) + low-band (< 250 Hz) energy ratio
  const N = 1024, re = new Float64Array(N), im = new Float64Array(N), sr = b.sampleRate;
  let num = 0, den = 0, low = 0;
  for (let s = 0; s + N <= Math.max(N, last + 1); s += N / 2) {
    for (let i = 0; i < N; i++) { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)); re[i] = (x[s + i] ?? 0) * w; im[i] = 0; }
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const mag = Math.hypot(re[k], im[k]); const f = (k * sr) / N;
      num += f * mag; den += mag; if (f < 250) low += mag;
    }
  }
  return {
    peakDb: gainToDb(pk), rmsDb: gainToDb(Math.sqrt(ss / Math.max(1, n))), dur: (last + 1) / sr,
    centroid: den > 0 ? num / den : 0, dc: sum / Math.max(1, n), lowRatio: den > 0 ? low / den : 0,
  };
}

const elementOf = (id: string): ElementId | null => {
  for (const e of ELEMENT_IDS) if (id === `cast.${e}` || id.startsWith(`cast.${e}.`) || id.startsWith(`impact.${e}`) || id === `hit.${e}` || id === `loop.${e}`) return e;
  return null;
};

/** Analyse every rendered sound. Flags: clip (> −0.3 dBFS), silent, dc, similar:<id> (same action, other element, near-identical centroid & duration). */
export function analyzeLibrary(lib: SoundLibrary): { reports: SoundReport[]; flagged: Array<{ id: string; flags: string[] }>; totalMB: number } {
  const reports: SoundReport[] = [];
  let bytes = 0;
  for (const d of lib.defs) {
    if (!d.buffers || d.buffers.length === 0) {
      reports.push({ id: d.id, group: d.recipe.group ?? '', variants: 0, channels: 0, len: 0, peakDb: -180, rmsDb: -180, dur: 0, centroid: 0, dc: 0, lowRatio: 0, flags: ['unrendered'] });
      continue;
    }
    const st = d.buffers.map(bufferStats);
    for (const b of d.buffers) bytes += b.length * b.numberOfChannels * 4;
    const avg = (k: keyof BufferStats): number => st.reduce((a, s) => a + s[k], 0) / st.length;
    const r: SoundReport = {
      id: d.id, group: d.recipe.group ?? '', variants: d.buffers.length, channels: d.buffers[0].numberOfChannels, len: d.buffers[0].duration,
      peakDb: Math.max(...st.map((s) => s.peakDb)), rmsDb: avg('rmsDb'), dur: avg('dur'), centroid: avg('centroid'), dc: Math.max(...st.map((s) => Math.abs(s.dc))),
      lowRatio: avg('lowRatio'), flags: [],
    };
    if (r.peakDb > -0.3) r.flags.push('clip');
    if (r.peakDb < -50 || r.rmsDb < -65) r.flags.push('silent');
    if (r.dc > 0.005) r.flags.push('dc');
    if (d.recipe.loop) {   // seamless-loop checks: jump at the wrap point vs typical step; level dip over the loop
      const b = d.buffers[0]; const x = b.getChannelData(0); const n = x.length;
      let mean = 0; for (let i = 1; i < n; i++) mean += Math.abs(x[i] - x[i - 1]); mean /= n - 1;
      const seam = Math.abs(x[0] - x[n - 1]);
      if (seam > mean * 6 + 1e-4) r.flags.push(`seam:${(seam / mean).toFixed(1)}x`);
      const seg = Math.floor(n / 8); const rms: number[] = [];
      for (let k = 0; k < 8; k++) { let q = 0; for (let i = k * seg; i < (k + 1) * seg; i++) q += x[i] * x[i]; rms.push(10 * Math.log10(q / seg + 1e-12)); }
      const spread = Math.max(...rms) - Math.min(...rms);
      (r as SoundReport & { loopSpreadDb?: number }).loopSpreadDb = +spread.toFixed(1);
      if (spread > 6) r.flags.push(`loopLevel:${spread.toFixed(1)}dB`);
    }
    reports.push(r);
  }
  // element distinctness within the same action group
  const groups = ['cast', 'castBig', 'impact', 'impactBig', 'hit', 'loop'];
  for (const g of groups) {
    const rs = reports.filter((r) => r.group === g && elementOf(r.id));
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i], b = rs[j];
      const dc = Math.abs(Math.log2(Math.max(1, a.centroid) / Math.max(1, b.centroid)));
      const dd = Math.abs(a.dur - b.dur) / Math.max(a.dur, b.dur, 1e-3);
      const dl = Math.abs(a.lowRatio - b.lowRatio);
      if (dc < 0.12 && dd < 0.12 && dl < 0.08) { a.flags.push('similar:' + b.id); b.flags.push('similar:' + a.id); }
    }
  }
  return { reports, flagged: reports.filter((r) => r.flags.length).map((r) => ({ id: r.id, flags: r.flags })), totalMB: bytes / 1048576 };
}

export interface StressResult {
  seconds: number; postPeakDb: number; postRmsDb: number; postMaxWindowRmsDb: number; prePeakDb: number;
  samplesOverMinus1: number; samplesOverMinus03: number; voices: { played: number; dropped: number; stolen: number; capped: number; culled: number };
  musicNotes: number; renderMs: number;
}

/** 20 s offline stress mix: 40 overlapping spells (+ hits, kills, loops, big stingers) + music at intensity 1 + rain/wind. */
export async function stressMix(lib: SoundLibrary, seconds = 20, mode: 0 | 1 | 2 | 3 | 4 = 0): Promise<{ result: StressResult; buffer: AudioBuffer }> {
  // mode 0 = stress, 1 = reference (one fireball + exploration music + wind), 2 = music only (combat, I=1), 3 = ambience only (rain),
  // 4 = the stress sfx without music/ambience
  const light = mode !== 0 && mode !== 4;
  const sr = 44100;
  const ctx = new OfflineAudioContext(4, Math.ceil(sr * seconds), sr);
  ctx.destination.channelInterpretation = 'discrete';
  const merger = ctx.createChannelMerger(4); merger.connect(ctx.destination);
  const post = ctx.createGain(), pre = ctx.createGain();
  const sp = ctx.createChannelSplitter(2), sq = ctx.createChannelSplitter(2);
  post.connect(sp); pre.connect(sq);
  sp.connect(merger, 0, 0); sp.connect(merger, 1, 1); sq.connect(merger, 0, 2); sq.connect(merger, 1, 3);
  const eng = new AudioEngine(ctx, lib, { destination: post, preTap: pre, volumes: { master: 1, sfx: 1, music: 1, ambience: 1, ui: 1 } });
  eng.maxPlaysPerFrame = 1e9;
  const music = new Music(eng, 'stress');
  const mi = mode === 1 ? 0.3 : 1;
  music.intensity = mi; music.setIntensity(mi); if (mode !== 3 && mode !== 4) music.setState(mode === 1 ? 'exploration' : 'combat', mi);
  music.scheduleUntil(0.06);   // applies the state on the first bar line
  music.update(0.016);         // layer gains for intensity 1
  music.scheduleUntil(seconds);
  const amb = new Ambience(eng);
  if (mode !== 2 && mode !== 4) amb.setEnvironment({ timeOfDay: 'dusk', weather: mode === 1 ? 'clear' : 'rain', windStrength: mode === 1 ? 0.5 : 1 }, 0.5);
  amb.update(0.016);
  let r = 12345;
  const rnd = (): number => { r = (r * 1103515245 + 12345) & 0x7fffffff; return r / 0x7fffffff; };
  const I = (id: string): number => lib.index(id);
  const els = ELEMENT_IDS;
  type Ev0 = { t: number; id: number; g: number; rate: number; x: number; z: number };
  if (mode === 1) {   // reference: one fireball cast + impact 8 m away, music at exploration 0.3, clear weather
    const L0: Ev0[] = [{ t: 1, id: I('cast.fire'), g: 0.85, rate: 1, x: 0, z: 0 }, { t: 1.4, id: I('impact.fire'), g: 1, rate: 1, x: 3, z: 8 }];
    for (const e of L0) eng.play(e.id, e.g, e.rate, e.x, e.z, e.t);
  }
  // persistent loops
  if (!light) for (const [k, id] of [[1, 'sig.infernoTornado.loop'], [2, 'sig.stormDeluge.loop'], [3, 'sig.emSingularity.loop'], [4, 'loop.fire'], [5, 'loop.poison'], [6, 'loop.dark'], [7, 'loop.light']] as const) {
    eng.loopStart(k, I(id), 1, (rnd() - 0.5) * 20, (rnd() - 0.5) * 20);
  }
  type Ev = { t: number; id: number; g: number; rate: number; x: number; z: number };
  const evs: Ev[] = [];
  const spell = (t: number, big: boolean): void => {
    const a = els[(rnd() * 10) | 0], b = els[(rnd() * 10) | 0];
    const x = (rnd() - 0.5) * 24, z = (rnd() - 0.5) * 24;
    const pair = rnd() < 0.3 && a !== b;
    const castId = pair ? lib.pair(a, b, 'cast') : I(big ? `cast.${a}.big` : `cast.${a}`);
    const impId = pair ? lib.pair(a, b, 'impact') : I(big ? `impact.${a}.big` : `impact.${a}`);
    evs.push({ t, id: castId, g: 1, rate: 1, x, z }, { t: t + 0.25 + rnd() * 0.3, id: impId, g: 1.2, rate: 1, x, z });
  };
  // wave A: 40 overlapping spells within 2 s
  if (!light) for (let i = 0; i < 40; i++) spell(4 + rnd() * 2, rnd() < 0.4);
  // wave B: steady combat 0.5–19 s
  if (!light) for (let t = 0.5; t < seconds - 1; t += 0.35) spell(t, rnd() < 0.2);
  for (let t = 0.3; !light && t < seconds - 0.5; t += 1 / 30) {
    const n = 2 + ((rnd() * 10) | 0);
    evs.push({ t, id: I(`hit.${els[(rnd() * 10) | 0]}`), g: Math.min(1.6, 1 + 0.15 * Math.log2(n)) * 1.1, rate: 1, x: (rnd() - 0.5) * 20, z: (rnd() - 0.5) * 20 });
    if (rnd() < 0.3) evs.push({ t, id: I(['kill.crystal', 'kill.stone', 'kill.ethereal', 'kill.void', 'kill.metal'][(rnd() * 5) | 0]), g: 1.1, rate: 1, x: (rnd() - 0.5) * 20, z: (rnd() - 0.5) * 20 });
    if (rnd() < 0.15) evs.push({ t, id: I(['rx.conductiveSurge', 'rx.steamBurst', 'rx.toxicDetonation', 'rx.shatter', 'rx.purgingFlare', 'rx.gravitySlam'][(rnd() * 6) | 0]), g: 1.2, rate: 1, x: (rnd() - 0.5) * 16, z: (rnd() - 0.5) * 16 });
    if (rnd() < 0.2) evs.push({ t, id: I('pickup.xp'), g: 0.9, rate: Math.pow(2, ((rnd() * 12) | 0) / 12), x: NaN, z: NaN });
  }
  for (const [t, id] of [[5, 'player.hurt'], [8, 'prog.levelup'], [10, 'prog.fusion'], [12, 'boss.intro'], [15, 'boss.phase'], [16, 'sig.hellfire.impact'], [17, 'seal.complete'], [18, 'death.elite']] as const)
    if (!light) evs.push({ t, id: I(id), g: 1.2, rate: 1, x: NaN, z: NaN });
  evs.sort((p, q) => p.t - q.t);
  await lib.renderAll();   // lazily created pair sounds
  let lastFrame = -1;
  for (const e of evs) {
    const f = Math.floor(e.t * 60);
    if (f !== lastFrame) { eng.beginFrame(); lastFrame = f; }
    eng.play(e.id, e.g, e.rate, e.x, e.z, e.t);
  }
  const t0 = performance.now();
  const buf = await ctx.startRendering();
  const renderMs = performance.now() - t0;
  const L = buf.getChannelData(0), R = buf.getChannelData(1), PL = buf.getChannelData(2), PR = buf.getChannelData(3);
  let pk = 0, ppk = 0, ss = 0, o1 = 0, o03 = 0, wmax = 0, ws = 0;
  const W = Math.floor(0.4 * sr);
  const lim1 = Math.pow(10, -1 / 20), lim03 = Math.pow(10, -0.3 / 20);
  for (let i = 0; i < L.length; i++) {
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > pk) pk = a; if (a > lim1) o1++; if (a > lim03) o03++;
    const b = Math.max(Math.abs(PL[i]), Math.abs(PR[i])); if (b > ppk) ppk = b;
    const e = (L[i] * L[i] + R[i] * R[i]) * 0.5; ss += e; ws += e;
    if (i >= W) { const j = i - W; ws -= (L[j] * L[j] + R[j] * R[j]) * 0.5; }
    if (i >= W && ws / W > wmax) wmax = ws / W;
  }
  // stereo output buffer for listening/visualisation
  const out = new AudioBuffer({ numberOfChannels: 2, length: L.length, sampleRate: sr });
  out.copyToChannel(L, 0); out.copyToChannel(R, 1);
  return {
    buffer: out,
    result: {
      seconds, postPeakDb: gainToDb(pk), postRmsDb: gainToDb(Math.sqrt(ss / L.length)), postMaxWindowRmsDb: gainToDb(Math.sqrt(wmax)), prePeakDb: gainToDb(ppk),
      samplesOverMinus1: o1, samplesOverMinus03: o03, voices: { ...eng.stats }, musicNotes: music.scheduled, renderMs,
    },
  };
}

/** Render a waveform (top) + log-frequency spectrogram (bottom) of a buffer into a canvas. */
export function drawBuffer(cv: HTMLCanvasElement, b: AudioBuffer, title: string): void {
  const g = cv.getContext('2d')!; const W = cv.width, H = cv.height, wh = Math.floor(H * 0.35);
  g.fillStyle = '#0d0b12'; g.fillRect(0, 0, W, H);
  const x = mono(b);
  g.strokeStyle = '#7fd1ff'; g.beginPath();
  for (let px = 0; px < W; px++) {
    const s0 = Math.floor((px / W) * x.length), s1 = Math.max(s0 + 1, Math.floor(((px + 1) / W) * x.length));
    let mn = 0, mx = 0; for (let i = s0; i < s1; i++) { if (x[i] < mn) mn = x[i]; if (x[i] > mx) mx = x[i]; }
    g.moveTo(px + 0.5, wh / 2 - mx * wh / 2); g.lineTo(px + 0.5, wh / 2 - mn * wh / 2 + 1);
  }
  g.stroke();
  const N = 512, re = new Float64Array(N), im = new Float64Array(N), sr = b.sampleRate, sh = H - wh;
  const cols = W; const fMin = 40, fMax = Math.min(16000, sr / 2);
  const img = g.createImageData(cols, sh);
  for (let px = 0; px < cols; px++) {
    const s = Math.floor((px / cols) * Math.max(0, x.length - N));
    for (let i = 0; i < N; i++) { re[i] = (x[s + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1))); im[i] = 0; }
    fft(re, im);
    for (let py = 0; py < sh; py++) {
      const f = fMin * Math.pow(fMax / fMin, 1 - py / (sh - 1)); const k = Math.min(N / 2 - 1, Math.round((f * N) / sr));
      const db = 20 * Math.log10(Math.hypot(re[k], im[k]) / (N / 4) + 1e-9);
      const v = Math.max(0, Math.min(1, (db + 80) / 80));
      const o = (py * cols + px) * 4;
      img.data[o] = Math.floor(255 * Math.min(1, v * 1.6)); img.data[o + 1] = Math.floor(255 * Math.max(0, v * 1.4 - 0.4)); img.data[o + 2] = Math.floor(255 * Math.min(1, 0.25 + v * 0.5) * (1 - v * 0.6)); img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, wh);
  g.fillStyle = '#fff'; g.font = '12px monospace';
  g.fillText(`${title}  ${b.duration.toFixed(2)}s`, 6, 14);
}

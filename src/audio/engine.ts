// Audio engine: bus graph, generated-IR reverbs, master dynamics, voice pool, positional panning, loops, ducking,
// time-scale awareness. Works on any BaseAudioContext (the live AudioContext, or an OfflineAudioContext for the
// stress-mix verification render). With ctx === null every method is a no-op (mute-safe mode).
//
//  voice(src → lpf → gain → pan) → dry + per-bus hall/void returns → sfx bus → sfxTone(lpf) ─┐
//  ui voices → ui bus ────────────────────────────────────────────────────────┤
//  music layers → music bus → musicTone(lpf) → duckMusic ─────────────────────┤
//  ambience beds → amb bus → duckAmb ─────────────────────────────────────────┤
//                                                       preMaster (master vol)┘
//   → glue compressor → limiter compressor → soft-clip shaper (ceiling −1 dBFS) → analyser → destination

import { dbToGain, softClipCurve } from './synth/core';
import { makeImpulse } from './synth/render';
import type { SoundLibrary } from './sfx/library';

export interface Volumes { master: number; music: number; sfx: number; ambience: number; ui: number }
export const DEFAULT_VOLUMES: Volumes = { master: 0.9, music: 0.7, sfx: 0.9, ambience: 0.7, ui: 0.8 };

interface Voice {
  lpf: BiquadFilterNode; gain: GainNode; pan: StereoPannerNode; send: GainNode; vsend: GainNode;
  src: AudioBufferSourceNode | null; sound: number; prio: number; start: number; end: number; rate: number;
}
interface LoopSlot extends Voice { key: number; free: number; target: number; lastSet: number }

const SFX_VOICES = 28, UI_VOICES = 4, AMB_VOICES = 4, LOOP_SLOTS = 8;   // ≈ 40 voices total (+ music notes, scheduled separately)
const MASTER_TRIM = dbToGain(-3);                       // headroom into the dynamics chain (tuned by the stress mix)
// Chrome's DynamicsCompressorNode applies automatic make-up gain ((1/gain@0dBFS)^0.6). Undo it after the glue stage so
// quiet passages are not inflated (measured: reference mix pre/post delta ≈ 0 dB with this compensation).
const GLUE_MAKEUP_DB = 5.3;

export class AudioEngine {
  readonly ok: boolean;
  readonly ctx: BaseAudioContext | null;
  readonly lib: SoundLibrary;
  // graph
  preMaster!: GainNode; glue!: DynamicsCompressorNode; limiter!: DynamicsCompressorNode; clipPre!: GainNode; clip!: WaveShaperNode;
  analyser!: AnalyserNode;
  sfxBus!: GainNode; sfxTone!: BiquadFilterNode; uiBus!: GainNode; musicBus!: GainNode; musicTone!: BiquadFilterNode; ambBus!: GainNode;
  duckMusic!: GainNode; duckAmb!: GainNode; musicHall!: AudioNode;
  private sfxPool: Voice[] = []; private uiPool: Voice[] = []; private ambPool: Voice[] = []; loops: LoopSlot[] = [];
  private previewPool: Voice[] = [];
  private makePreviewVoice!: () => Voice;
  // state
  listenerX = 0; listenerZ = 0; listenerYaw = 0;
  timeScale = 1; private timeRate = 1;
  volumes: Volumes = { ...DEFAULT_VOLUMES };
  playsThisFrame = 0; maxPlaysPerFrame = 24;
  stats = { played: 0, dropped: 0, stolen: 0, capped: 0, culled: 0 };
  // spatial scratch (no allocation)
  private sPan = 0; private sGain = 1; private sCut = 18000;
  private meterBuf: Float32Array<ArrayBuffer> | null = null;
  // per-sound retrigger state lives in the engine (ctx-time based), not in the shared library
  private lastTime = new Float64Array(4096).fill(-1e9); private lastVar = new Int8Array(4096).fill(-1);

  constructor(ctx: BaseAudioContext | null, lib: SoundLibrary, opts: { destination?: AudioNode; preTap?: AudioNode; volumes?: Partial<Volumes> } = {}) {
    this.ctx = ctx; this.lib = lib; this.ok = !!ctx;
    if (opts.volumes) Object.assign(this.volumes, opts.volumes);
    if (!ctx) return;
    const c = ctx;
    const G = (v = 1): GainNode => { const g = c.createGain(); g.gain.value = v; return g; };
    this.preMaster = G();
    this.glue = c.createDynamicsCompressor();
    this.glue.threshold.value = -18; this.glue.ratio.value = 2.5; this.glue.knee.value = 10; this.glue.attack.value = 0.006; this.glue.release.value = 0.25;
    const glueComp = G(dbToGain(-GLUE_MAKEUP_DB));
    this.limiter = c.createDynamicsCompressor();
    this.limiter.threshold.value = -2; this.limiter.ratio.value = 20; this.limiter.knee.value = 0; this.limiter.attack.value = 0.001; this.limiter.release.value = 0.1;
    this.clipPre = G(0.5);
    this.clip = c.createWaveShaper(); this.clip.curve = softClipCurve(dbToGain(-1.2), 0.5); this.clip.oversample = '4x';
    this.analyser = c.createAnalyser(); this.analyser.fftSize = 2048; this.analyser.smoothingTimeConstant = 0;
    this.preMaster.connect(this.glue); this.glue.connect(glueComp); glueComp.connect(this.limiter); this.limiter.connect(this.clipPre); this.clipPre.connect(this.clip);
    this.clip.connect(this.analyser); this.analyser.connect(opts.destination ?? c.destination);
    if (opts.preTap) this.preMaster.connect(opts.preTap);

    this.sfxBus = G(); this.sfxTone = c.createBiquadFilter(); this.sfxTone.type = 'lowpass'; this.sfxTone.frequency.value = 20000;
    this.sfxBus.connect(this.sfxTone); this.sfxTone.connect(this.preMaster);
    this.uiBus = G(); this.uiBus.connect(this.preMaster);
    this.musicBus = G(); this.musicTone = c.createBiquadFilter(); this.musicTone.type = 'lowpass'; this.musicTone.frequency.value = 20000;
    this.duckMusic = G(); this.musicBus.connect(this.musicTone); this.musicTone.connect(this.duckMusic); this.duckMusic.connect(this.preMaster);
    this.ambBus = G(); this.duckAmb = G(); this.ambBus.connect(this.duckAmb); this.duckAmb.connect(this.preMaster);

    // 잔향까지 해당 버스의 음량·덕킹을 따르도록 임펄스만 공유하고 출력은 분리한다.
    const hallIR = makeImpulse(c, { t60: 2.4, pre: 0.018, bright: 7000, dark: 900, seed: 101, taps: 6 });
    const voidIR = makeImpulse(c, { t60: 3.2, pre: 0.04, bright: 2200, dark: 220, swell: 0.12, seed: 202, taps: 3 });
    const reverb = (bus: AudioNode, ir: AudioBuffer): AudioNode => {
      const conv = c.createConvolver(); conv.buffer = ir;
      conv.connect(G(ir === hallIR ? 0.42 : 0.5)).connect(bus);
      if (ir === voidIR) return conv;
      const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 180;
      hp.connect(conv); return hp;
    };
    this.musicHall = reverb(this.musicBus, hallIR);
    const sfxHall = reverb(this.sfxBus, hallIR), sfxVoid = reverb(this.sfxBus, voidIR);
    const ambHall = reverb(this.ambBus, hallIR), ambVoid = reverb(this.ambBus, voidIR);
    const uiHall = reverb(this.uiBus, hallIR);
    const mkVoice = (bus: AudioNode, hall: AudioNode, voidIn?: AudioNode): Voice => {
      const v: Voice = { lpf: c.createBiquadFilter(), gain: G(0), pan: c.createStereoPanner(), send: G(0), vsend: G(0), src: null, sound: -1, prio: 0, start: 0, end: 0, rate: 1 };
      v.lpf.type = 'lowpass'; v.lpf.frequency.value = 18000;
      v.lpf.connect(v.gain); v.gain.connect(v.pan); v.pan.connect(bus); v.pan.connect(v.send); v.pan.connect(v.vsend);
      v.send.connect(hall); if (voidIn) v.vsend.connect(voidIn);
      return v;
    };
    for (let i = 0; i < SFX_VOICES; i++) this.sfxPool.push(mkVoice(this.sfxBus, sfxHall, sfxVoid));
    for (let i = 0; i < UI_VOICES; i++) this.uiPool.push(mkVoice(this.uiBus, uiHall));
    for (let i = 0; i < AMB_VOICES; i++) this.ambPool.push(mkVoice(this.ambBus, ambHall, ambVoid));
    // 실제 배경음악은 Music이 연주하므로 악기 단독 재생용 노드는 첫 미리듣기 때 만든다.
    this.makePreviewVoice = () => mkVoice(this.musicBus, this.musicHall);
    for (let i = 0; i < LOOP_SLOTS; i++) this.loops.push({ ...mkVoice(this.sfxBus, sfxHall, sfxVoid), key: -1, free: 0, target: 0, lastSet: 0 });
    this.applyVolumes(true);
  }

  get now(): number { return this.ctx ? this.ctx.currentTime : 0; }

  setVolumes(v: Partial<Volumes>): void { Object.assign(this.volumes, v); this.applyVolumes(); }
  private applyVolumes(initial = false): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const set = (bus: GainNode, level: number, trim = 1): void => {
      const target = Math.max(0, Math.min(1, level)) ** 2 * trim;
      if (initial) { bus.gain.value = target; return; }
      const from = bus.gain.value;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(from, t);
      bus.gain.linearRampToValueAtTime(target, t + 0.03);
    };
    set(this.preMaster, this.volumes.master, MASTER_TRIM);
    set(this.sfxBus, this.volumes.sfx);
    set(this.uiBus, this.volumes.ui);
    set(this.musicBus, this.volumes.music);
    set(this.ambBus, this.volumes.ambience);
  }

  /** 전투와 장소에 귀속된 소리만 빠르게 정리하고 메뉴 확인음은 끝까지 재생한다. */
  resetRun(): void {
    this.beginFrame();
    this.lastTime.fill(-1e9);
    if (!this.ctx) return;
    const t = this.now;
    for (let i = 0; i < this.loops.length; i++) this.loopStop(i, 0.12);
    for (const pool of [this.sfxPool, this.ambPool]) for (const v of pool) {
      if (!v.src) continue;
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.008);
      v.src.stop(t + 0.05);
      v.src = null; v.end = t + 0.05; v.sound = -1; v.prio = 0;
    }
    for (const d of [this.duckMusic, this.duckAmb]) {
      d.gain.cancelScheduledValues(t);
      d.gain.setTargetAtTime(1, t, 0.05);
    }
  }

  setListener(x: number, z: number, yaw: number): void { this.listenerX = x; this.listenerZ = z; this.listenerYaw = yaw; }

  /** Hit-stop (s < 0.15) leaves audio untouched; slow-motion lowers pitch and darkens the sfx bus. */
  setTimeScale(s: number): void {
    if (!this.ctx || s === this.timeScale) return;
    this.timeScale = s;
    const eff = s < 0.15 ? 1 : Math.min(1, s);
    const rate = 0.65 + 0.35 * eff;
    if (Math.abs(rate - this.timeRate) < 1e-3) return;
    this.timeRate = rate;
    const t = this.ctx.currentTime;
    this.sfxTone.frequency.setTargetAtTime(eff >= 1 ? 20000 : 2500 + 15000 * eff * eff, t, 0.05);
    for (const v of this.sfxPool) if (v.src && v.end > t) v.src.playbackRate.setTargetAtTime(v.rate * rate, t, 0.03);
    for (const v of this.loops) if (v.src && v.key >= 0) v.src.playbackRate.setTargetAtTime(v.rate * rate, t, 0.05);
  }

  /** Duck music + ambience by `depth` (0..1) and recover after `hold` seconds. */
  duck(depth: number, hold = 0.25): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, g = 1 - Math.max(0, Math.min(0.85, depth));
    for (const d of [this.duckMusic.gain, this.duckAmb.gain]) {
      d.cancelScheduledValues(t); d.setTargetAtTime(g, t, 0.015); d.setTargetAtTime(1, t + hold, 0.35);
    }
  }

  /** Muffle music (menus / level-up): cutoff in Hz, or 0 to restore. */
  muffleMusic(cut: number): void {
    if (!this.ctx) return;
    this.musicTone.frequency.setTargetAtTime(cut > 0 ? cut : 20000, this.ctx.currentTime, 0.12);
  }

  beginFrame(): void { this.playsThisFrame = 0; }

  private spatial(x: number, z: number): void {
    if (x !== x) { this.sPan = 0; this.sGain = 1; this.sCut = 18000; return; }   // NaN = non-positional
    const dx = x - this.listenerX, dz = z - this.listenerZ;
    const cy = Math.cos(this.listenerYaw), sy = Math.sin(this.listenerYaw);
    const lateral = dx * cy - dz * sy;
    const dist = Math.sqrt(dx * dx + dz * dz);
    const p = lateral / 14;
    this.sPan = (p < -1 ? -1 : p > 1 ? 1 : p) * 0.75;
    const k = Math.max(0, dist - 6) / 14;
    this.sGain = dist > 75 ? 0 : 1 / Math.pow(1 + k, 1.4);
    this.sCut = Math.max(900, 18000 * Math.exp(-Math.max(0, dist - 8) / 32));
  }

  /**
   * Play a one-shot. idx = SoundLibrary index; x/z = world position (NaN = non-positional); when = absolute ctx time
   * (0 = now). Returns the voice index (or -1 if dropped). Aggregation happens in the director before this call.
   */
  play(idx: number, gain = 1, rate = 1, x = NaN, z = NaN, when = 0, prioBoost = 0): number {
    const c = this.ctx;
    if (!c || idx < 0) return -1;
    const def = this.lib.defs[idx];
    if (!def) return -1;
    if (!def.buffers) { this.lib.enqueue(def); return -1; }
    if (def.buffers.length === 0) return -1;
    const r = def.recipe;
    const prio = (r.prio ?? 2) + prioBoost;
    if (this.playsThisFrame >= this.maxPlaysPerFrame && prio < 4 && when === 0) { this.stats.dropped++; return -1; }
    const now = c.currentTime;
    let t = when > now ? when : now;
    if (idx < 4096 && t - this.lastTime[idx] < (r.gap ?? 0.02)) { this.stats.dropped++; return -1; }
    this.spatial(x, z);
    const g = gain * (r.vol ?? 0.7) * this.sGain;
    if (g < 0.003) { this.stats.culled++; return -1; }

    if (r.bus === 'music' && !this.previewPool.length) this.previewPool = Array.from({ length: 4 }, this.makePreviewVoice);
    const pool = r.bus === 'ui' ? this.uiPool : r.bus === 'amb' ? this.ambPool : r.bus === 'music' ? this.previewPool : this.sfxPool;
    // per-sound concurrency: steal the oldest instance of the same sound
    let same = 0, oldestSame = -1;
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (v.sound === idx && v.end > t) { same++; if (oldestSame < 0 || v.start < pool[oldestSame].start) oldestSame = i; }
    }
    let vi = -1;
    if (same >= (r.max ?? 4)) { vi = oldestSame; this.stats.capped++; }
    if (vi < 0) for (let i = 0; i < pool.length; i++) if (pool[i].end <= t) { vi = i; break; }
    if (vi < 0) {   // steal: lowest priority, then oldest
      for (let i = 0; i < pool.length; i++) {
        const v = pool[i];
        if (v.prio > prio) continue;
        if (vi < 0 || v.prio < pool[vi].prio || (v.prio === pool[vi].prio && v.start < pool[vi].start)) vi = i;
      }
      if (vi < 0) { this.stats.dropped++; return -1; }
      this.stats.stolen++;
    }
    const v = pool[vi];
    if (v.src && v.end > t) {   // click-free steal: 4 ms fade, start new voice after it
      v.gain.gain.cancelScheduledValues(t);
      v.gain.gain.setTargetAtTime(0, t, 0.003);
      try { v.src.stop(t + 0.015); } catch { /* already stopped */ }
      t += 0.016;
    }
    // variant (never the same twice in a row)
    const nb = def.buffers.length;
    let vr = (Math.random() * nb) | 0;
    if (nb > 1 && idx < 4096 && vr === this.lastVar[idx]) vr = (vr + 1) % nb;
    if (idx < 4096) { this.lastVar[idx] = vr; this.lastTime[idx] = t; }
    const buf = def.buffers[vr];
    const src = c.createBufferSource();
    src.buffer = buf;
    const rr = rate * (1 + (Math.random() * 2 - 1) * 0.03);
    src.playbackRate.value = rr * (r.bus === undefined || r.bus === 'sfx' ? this.timeRate : 1);
    src.connect(v.lpf);
    const gj = g * (1 + (Math.random() * 2 - 1) * 0.1);
    v.gain.gain.cancelScheduledValues(t); v.gain.gain.setValueAtTime(gj, t);
    v.pan.pan.setValueAtTime(this.sPan, t);
    v.lpf.frequency.setValueAtTime(this.sCut, t);
    v.send.gain.setValueAtTime((r.send ?? 0.15) * (x === x ? 1 + 0.6 * (1 - this.sGain) : 1), t);
    v.vsend.gain.setValueAtTime(r.voidSend ?? 0, t);
    src.start(t);
    v.src = src; v.sound = idx; v.prio = prio; v.start = t; v.rate = rr; v.end = t + buf.duration / src.playbackRate.value + 0.01;
    this.playsThisFrame++; this.stats.played++;
    return vi;
  }

  // ---- loops (FxEntity-driven, ambience positional) ----
  loopStart(key: number, idx: number, gain: number, x: number, z: number, fadeIn = 0.25): number {
    const c = this.ctx;
    if (!c || idx < 0) return -1;
    const def = this.lib.defs[idx];
    if (!def || !def.buffers) { if (def) this.lib.enqueue(def); return -1; }
    if (def.buffers.length === 0) return -1;
    const t = c.currentTime;
    let si = -1;
    for (let i = 0; i < this.loops.length; i++) if (this.loops[i].key < 0 && this.loops[i].free <= t) { si = i; break; }
    if (si < 0) return -1;
    const s = this.loops[si];
    const src = c.createBufferSource();
    src.buffer = def.buffers[0]; src.loop = true;
    s.rate = 1 + (Math.random() * 2 - 1) * 0.02;
    src.playbackRate.value = s.rate * this.timeRate;
    src.connect(s.lpf);
    this.spatial(x, z);
    const g = gain * (def.recipe.vol ?? 0.5) * this.sGain;
    s.gain.gain.cancelScheduledValues(t); s.gain.gain.setValueAtTime(0, t); s.gain.gain.setTargetAtTime(g, t, fadeIn / 3);
    s.pan.pan.setValueAtTime(this.sPan, t); s.lpf.frequency.setValueAtTime(this.sCut, t);
    s.send.gain.setValueAtTime(def.recipe.send ?? 0.2, t); s.vsend.gain.setValueAtTime(def.recipe.voidSend ?? 0, t);
    src.start(t, Math.random() * buf0Dur(def.buffers[0]));
    s.src = src; s.sound = idx; s.key = key; s.target = g; s.lastSet = t; s.start = t; s.end = Infinity; s.prio = def.recipe.prio ?? 2;
    return si;
  }

  loopSet(si: number, gain: number, x: number, z: number, rate = 1): void {
    const c = this.ctx; const s = this.loops[si];
    if (!c || !s || s.key < 0) return;
    const t = c.currentTime;
    if (t - s.lastSet < 0.066) return;   // ~15 Hz parameter updates
    s.lastSet = t;
    this.spatial(x, z);
    const def = this.lib.defs[s.sound];
    const g = gain * (def.recipe.vol ?? 0.5) * this.sGain;
    s.gain.gain.setTargetAtTime(g, t, 0.06); s.target = g;
    s.pan.pan.setTargetAtTime(this.sPan, t, 0.06);
    s.lpf.frequency.setTargetAtTime(this.sCut, t, 0.08);
    if (s.src && Math.abs(rate * s.rate * this.timeRate - s.src.playbackRate.value) > 0.01) s.src.playbackRate.setTargetAtTime(rate * s.rate * this.timeRate, t, 0.1);
  }

  loopStop(si: number, fade = 0.4): void {
    const c = this.ctx; const s = this.loops[si];
    if (!c || !s || s.key < 0) return;
    const t = c.currentTime;
    s.gain.gain.cancelScheduledValues(t); s.gain.gain.setTargetAtTime(0, t, fade / 4);
    try { s.src?.stop(t + fade + 0.05); } catch { /* noop */ }
    s.key = -1; s.free = t + fade + 0.06; s.src = null; s.sound = -1;
  }

  loopFind(key: number): number {
    for (let i = 0; i < this.loops.length; i++) if (this.loops[i].key === key) return i;
    return -1;
  }

  activeVoices(): number {
    const t = this.now; let n = 0;
    for (const v of this.sfxPool) if (v.end > t) n++;
    for (const v of this.uiPool) if (v.end > t) n++;
    for (const v of this.ambPool) if (v.end > t) n++;
    for (const v of this.previewPool) if (v.end > t) n++;
    for (const v of this.loops) if (v.key >= 0) n++;
    return n;
  }

  /** Peak / RMS (linear) of the most recent analyser window at the master output. */
  meter(out: { peak: number; rms: number }): void {
    if (!this.ctx) { out.peak = 0; out.rms = 0; return; }
    const b = this.meterBuf ?? (this.meterBuf = new Float32Array(this.analyser.fftSize));
    this.analyser.getFloatTimeDomainData(b);
    let pk = 0, s = 0;
    for (let i = 0; i < b.length; i++) { const v = b[i]; const a = v < 0 ? -v : v; if (a > pk) pk = a; s += v * v; }
    out.peak = pk; out.rms = Math.sqrt(s / b.length);
  }

  suspend(): void { const c = this.ctx; if (c && c instanceof AudioContext && c.state === 'running') void c.suspend(); }
  resume(): void { const c = this.ctx; if (c && c instanceof AudioContext && c.state !== 'running' && c.state !== 'closed') void c.resume(); }
}

function buf0Dur(b: AudioBuffer): number { return b.duration; }

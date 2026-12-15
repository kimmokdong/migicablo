// Adaptive generative score. Two-clock lookahead scheduler (25 ms timer, 150 ms lookahead) on the audio clock.
// Harmony: D Dorian with B♭ Lydian colour chords (B♭maj7♯11), Markov chord progression; Phrygian for boss/eclipse,
// Aeolian for defeat, B♭ Lydian for victory. Layers (vertical remix by `intensity`): drone pad (live oscillators),
// choir (formant samples), harp arpeggio (Karplus-Strong), sparse bell motif (seeded per run), percussion (frame drum,
// taiko, shaker, rim), string ostinato, bass. State changes, tempo changes and chord changes land on bar lines.

import type { TimeOfDay } from '../world/types';
import type { AudioEngine } from './engine';
import { hashStr, mulberry32, type Rnd } from './synth/core';
import { instrumentNote, mtof } from './sfx/instruments';

export type MusicState = 'silent' | 'title' | 'exploration' | 'combat' | 'seal' | 'boss' | 'victory' | 'defeat';
export const MUSIC_STATES: MusicState[] = ['title', 'exploration', 'combat', 'seal', 'boss', 'victory', 'defeat', 'silent'];

interface Chord { name: string; root: number; iv: number[] }
interface Table { mode: number[]; chords: Record<string, Chord>; next: Record<string, Array<[string, number]>>; start: string }

const MODES = {
  dorian: [0, 2, 3, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
};
const ch = (name: string, root: number, iv: number[]): Chord => ({ name, root, iv });
const TABLES: Record<'main' | 'boss' | 'defeat' | 'victory', Table> = {
  main: {
    mode: MODES.dorian, start: 'i',
    chords: { i: ch('i', 0, [0, 3, 7, 10]), IV: ch('IV', 5, [0, 4, 7, 14]), bVII: ch('bVII', 10, [0, 4, 7, 14]), bVI: ch('bVI', 8, [0, 4, 7, 11, 18]), v: ch('v', 7, [0, 3, 7, 10]), bIII: ch('bIII', 3, [0, 4, 7, 11]) },
    next: { i: [['IV', 0.3], ['bVII', 0.25], ['bVI', 0.3], ['v', 0.15]], IV: [['i', 0.4], ['bVII', 0.3], ['bVI', 0.3]], bVII: [['i', 0.4], ['IV', 0.2], ['bVI', 0.2], ['bIII', 0.2]],
      bVI: [['bVII', 0.4], ['IV', 0.2], ['i', 0.3], ['bIII', 0.1]], v: [['bVI', 0.5], ['IV', 0.3], ['i', 0.2]], bIII: [['bVII', 0.5], ['bVI', 0.3], ['IV', 0.2]] },
  },
  boss: {
    mode: MODES.phrygian, start: 'i',
    chords: { i: ch('i', 0, [0, 3, 7, 12]), bII: ch('bII', 1, [0, 4, 7, 11]), bVII: ch('bVII', 10, [0, 3, 7]), iv: ch('iv', 5, [0, 3, 7]), bVI: ch('bVI', 8, [0, 4, 7]) },
    next: { i: [['bII', 0.5], ['bVI', 0.3], ['iv', 0.2]], bII: [['i', 0.7], ['bVII', 0.3]], bVII: [['i', 0.6], ['bII', 0.4]], iv: [['bII', 0.5], ['i', 0.5]], bVI: [['bII', 0.5], ['bVII', 0.5]] },
  },
  defeat: {
    mode: MODES.aeolian, start: 'i',
    chords: { i: ch('i', 0, [0, 3, 7]), bVI: ch('bVI', 8, [0, 4, 7]), iv: ch('iv', 5, [0, 3, 7]), bVII: ch('bVII', 10, [0, 4, 7]) },
    next: { i: [['bVI', 0.6], ['iv', 0.4]], bVI: [['iv', 0.5], ['bVII', 0.5]], iv: [['i', 0.7], ['bVI', 0.3]], bVII: [['i', 1]] },
  },
  victory: {   // B♭ Lydian, expressed relative to D: B♭ = −4
    mode: MODES.lydian.map((s) => s - 4), start: 'I',
    chords: { I: ch('I', -4, [0, 4, 7, 11, 14]), II: ch('II', -2, [0, 4, 7, 14]), vi: ch('vi', 3, [0, 3, 7, 10]) },
    next: { I: [['II', 0.7], ['vi', 0.3]], II: [['I', 1]], vi: [['II', 0.5], ['I', 0.5]] },
  },
};

const TONIC = 50;  // D3

type LayerName = 'drone' | 'choir' | 'harp' | 'bell' | 'perc' | 'str' | 'bass';
const LAYERS: LayerName[] = ['drone', 'choir', 'harp', 'bell', 'perc', 'str', 'bass'];

const smooth = (x: number, a: number, b: number): number => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const euclid = (k: number, n: number, rot = 0): boolean[] => { const out: boolean[] = []; for (let i = 0; i < n; i++) out.push(((((i + rot) * k) % n) + n) % n < k); return out; };

export class Music {
  readonly engine: AudioEngine;
  state: MusicState = 'silent';
  prologue = false;
  private pending: MusicState | null = null;
  intensity = 0; private target = 0;
  tod: TimeOfDay = 'dusk';
  bossPhase = 0;
  private rng: Rnd;
  private motif: Array<{ step: number; deg: number; len: number }> = [];
  // scheduler
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextTime = 0; private step = 0; private bar = 0; private bpm = 84;
  private table: Table = TABLES.main; private chord: Chord = TABLES.main.chords.i; private barsPerChord = 2; private chordBar = 0;
  private arpIdx = 0;
  // nodes
  private out: GainNode | null = null; private tone: BiquadFilterNode | null = null; private send: GainNode | null = null;
  private layer: Partial<Record<LayerName, GainNode>> = {};
  private level: Record<LayerName, number> = { drone: 0, choir: 0, harp: 0, bell: 0, perc: 0, str: 0, bass: 0 };
  private droneOsc: OscillatorNode[] = []; private droneLp: BiquadFilterNode | null = null;
  private frame = euclid(5, 16); private frame2 = euclid(7, 16, 2);
  scheduled = 0;

  constructor(engine: AudioEngine, seed = 'arcane') {
    this.engine = engine;
    this.rng = mulberry32(hashStr('music:' + seed));
    this.makeMotif();
    const c = engine.ctx;
    if (!c) return;
    this.out = c.createGain(); this.out.gain.value = 0;
    this.tone = c.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.frequency.value = 16000;
    this.send = c.createGain(); this.send.gain.value = 0.35;
    this.out.connect(this.tone); this.tone.connect(engine.musicBus); this.tone.connect(this.send); this.send.connect(engine.musicHall);
    for (const n of LAYERS) { const g = c.createGain(); g.gain.value = 0; g.connect(this.out); this.layer[n] = g; }
    // drone: 2 detuned saws + sine sub through a slow low-pass
    this.droneLp = c.createBiquadFilter(); this.droneLp.type = 'lowpass'; this.droneLp.frequency.value = 420; this.droneLp.Q.value = 0.9;
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07; const lg = c.createGain(); lg.gain.value = 180; lfo.connect(lg); lg.connect(this.droneLp.frequency); lfo.start();
    const dg = c.createGain(); dg.gain.value = 0.16;
    for (const [type, det, mul] of [['sawtooth', -7, 1], ['sawtooth', 7, 1], ['sine', 0, 0.5], ['triangle', 3, 2]] as const) {
      const o = c.createOscillator(); o.type = type; o.detune.value = det; o.frequency.value = mtof(TONIC - 12) * mul;
      const og = c.createGain(); og.gain.value = type === 'sine' ? 1.6 : type === 'triangle' ? 0.35 : 0.6;
      o.connect(og); og.connect(this.droneLp); o.start(); this.droneOsc.push(o);
    }
    this.droneLp.connect(dg); dg.connect(this.layer.drone!);
  }

  private makeMotif(): void {
    const r = this.rng; const m: Array<{ step: number; deg: number; len: number }> = [];
    let step = 0, deg = 4 + ((r() * 3) | 0) - 1;
    const n = 4 + ((r() * 3) | 0);
    for (let i = 0; i < n && step < 30; i++) {
      m.push({ step, deg, len: 1 });
      step += [4, 6, 8, 4, 12, 2][(r() * 6) | 0];
      deg += [-2, -1, 1, 2, -1, 3][(r() * 6) | 0];
      deg = Math.max(-2, Math.min(9, deg));
    }
    m[m.length - 1].deg = r() < 0.5 ? 0 : 2;
    this.motif = m;
  }

  /** Request a state (applied at the next bar line; immediate when silent). */
  setState(s: MusicState, intensity?: number): void {
    if (intensity !== undefined) this.target = Math.max(0, Math.min(1, intensity));
    if (s === this.state && !this.pending) return;
    if (this.state === 'silent' || !this.timer && this.engine.ctx instanceof AudioContext) { this.pending = s; this.start(); return; }
    this.pending = s;
  }
  setIntensity(x: number): void { this.target = Math.max(0, Math.min(1, x)); }
  setTimeOfDay(t: TimeOfDay): void {
    this.tod = t;
    const c = this.engine.ctx; if (!c || !this.tone) return;
    const cut = t === 'eclipse' ? 2600 : t === 'blueNight' || t === 'starNight' ? 7000 : 16000;
    this.tone.frequency.setTargetAtTime(cut, c.currentTime, 1.5);
  }

  start(): void {
    const c = this.engine.ctx; if (!c || !this.out) return;
    this.out.gain.setTargetAtTime(1, c.currentTime, 0.5);
    if (this.nextTime < c.currentTime) { this.nextTime = c.currentTime + 0.05; this.step = 0; }
    if (!this.timer && c instanceof AudioContext) this.timer = setInterval(() => this.tick(), 25);
  }
  stop(): void {
    const c = this.engine.ctx; if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (c && this.out) this.out.gain.setTargetAtTime(0, c.currentTime, 0.6);
    this.state = 'silent'; this.pending = null;
  }
  tick(): void {
    const c = this.engine.ctx; if (!c) return;
    if (c instanceof AudioContext && c.state !== 'running') return;
    if (this.nextTime < c.currentTime - 0.2) this.nextTime = c.currentTime + 0.02;   // resumed after a stall
    this.scheduleUntil(c.currentTime + 0.15);
  }

  private stepDur(): number { return 60 / this.bpm / 4; }

  /** Schedule every 16th-note step that starts before `tEnd`. Public so offline renders can pre-schedule. */
  scheduleUntil(tEnd: number): void {
    if (!this.engine.ctx) return;
    while (this.nextTime < tEnd) {
      if (this.step === 0) this.onBar(this.nextTime);
      if (this.state !== 'silent') this.onStep(this.step, this.nextTime);
      this.nextTime += this.stepDur();
      this.step = (this.step + 1) & 15;
      if (this.step === 0) this.bar++;
    }
  }

  private onBar(t: number): void {
    if (this.pending) {
      const prev = this.state; this.state = this.pending; this.pending = null;
      const tb = this.state === 'boss' || this.tod === 'eclipse' && this.state !== 'victory' && this.state !== 'defeat' ? TABLES.boss
        : this.state === 'defeat' ? TABLES.defeat : this.state === 'victory' ? TABLES.victory : TABLES.main;
      if (tb !== this.table || prev === 'silent') { this.table = tb; this.chord = tb.chords[tb.start]; this.chordBar = 0; this.changeChord(t, true); }
      if (this.state === 'victory') this.victorySting(t);
    }
    const I = this.intensity;
    this.bpm = ({ silent: 84, title: 66, exploration: 84, combat: 96 + I * 12, seal: 92, boss: 112 + this.bossPhase * 4, victory: 72, defeat: 58 } as Record<MusicState, number>)[this.state];
    this.barsPerChord = this.state === 'combat' || this.state === 'boss' ? 1 : this.state === 'title' || this.state === 'defeat' ? 4 : 2;
    if (this.state === 'silent') return;
    if (++this.chordBar >= this.barsPerChord) { this.chordBar = 0; this.advanceChord(); this.changeChord(t, false); }
    // choir: retrigger every bar (samples overlap)
    if (this.level.choir > 0.02) {
      const notes = this.voicing(2);
      for (let i = 0; i < 3; i++) this.note('choir', notes[i], t + i * 0.03, 0.5, this.layer.choir!);
    }
    if (this.level.bass > 0.02) this.note('bass', TONIC - 12 + this.chord.root, t, 0.8, this.layer.bass!);
  }

  private advanceChord(): void {
    const opts = this.table.next[this.chord.name] ?? [[this.table.start, 1]];
    let x = this.rng();
    for (const [n, p] of opts) { x -= p; if (x <= 0) { this.chord = this.table.chords[n]; return; } }
    this.chord = this.table.chords[opts[opts.length - 1][0]];
  }

  private changeChord(t: number, hard: boolean): void {
    const f = mtof(TONIC - 12 + this.chord.root);
    const tc = hard ? 0.05 : 0.6;
    this.droneOsc.forEach((o, i) => o.frequency.setTargetAtTime(f * (i === 2 ? 0.5 : i === 3 ? 2 : 1), t, tc));
  }

  /** Chord tones as MIDI notes around octave `oct` (0 = TONIC). */
  private voicing(oct: number): number[] {
    const base = TONIC + 12 * (oct - 1) + this.chord.root;
    return this.chord.iv.map((iv) => base + iv);
  }
  private scaleNote(deg: number, base: number): number {
    const m = this.table.mode; const o = Math.floor(deg / 7); const d = ((deg % 7) + 7) % 7;
    return base + 12 * o + m[d];
  }

  private onStep(s: number, t: number): void {
    const I = this.intensity, r = this.rng, L = this.level;
    const night = this.tod === 'blueNight' || this.tod === 'starNight';
    const sparse = night ? 0.55 : 1;
    // harp arpeggio
    if (L.harp > 0.02) {
      const div = I > 0.7 || this.state === 'seal' ? 2 : I > 0.3 ? 4 : 8;
      if (s % div === 0 && r() < (div === 8 ? 0.85 : 0.95) * (night ? 0.75 : 1)) {
        const tones = this.voicing(2).concat(this.voicing(3));
        const n = tones.length; const k = this.arpIdx++ % (n * 2 - 2);
        const idx = k < n ? k : n * 2 - 2 - k;
        this.note('harp', tones[idx], t, 0.42 + r() * 0.15, this.layer.harp!);
      }
    }
    // bell motif: phrase every 4 bars
    if (L.bell > 0.02 && this.bar % 4 === 0 || L.bell > 0.02 && this.bar % 4 === 1) {
      const local = (this.bar % 4) * 16 + s;
      for (const m of this.motif) if (m.step === local && r() < 0.92 * sparse) {
        const deg = m.deg + (r() < 0.2 ? (r() < 0.5 ? -1 : 1) : 0);
        this.note('bell', this.scaleNote(deg, TONIC + 24), t, 0.5, this.layer.bell!);
      }
    }
    // percussion
    if (L.perc > 0.02) {
      const boss = this.state === 'boss';
      if (this.frame[s] && r() < 0.9) this.note('frame', 0, t, 0.45 + (s === 0 ? 0.3 : 0), this.layer.perc!, 1 + (s % 8 === 0 ? 0 : 0.06));
      if (I > 0.65 && this.frame2[s] && r() < 0.5) this.note('frame', 0, t, 0.25, this.layer.perc!, 1.25);
      if ((s === 0 || (I > 0.6 && s === 8) || (boss && (s === 6 || s === 14))) ) this.note('taiko', 0, t, boss ? 0.9 : 0.65, this.layer.perc!);
      const shk = I > 0.75 ? 1 : I > 0.4 ? 2 : 4;
      if (s % shk === 0) this.note('shaker', 0, t, (s % 4 === 2 ? 0.5 : 0.3) * (0.6 + 0.4 * I), this.layer.perc!);
      if (I > 0.8 && (s === 4 || s === 12)) this.note('rim', 0, t, 0.4, this.layer.perc!);
    }
    // string ostinato (16ths at high intensity, 8ths otherwise)
    if (L.str > 0.02) {
      const div = I > 0.75 || this.state === 'boss' ? 1 : 2;
      if (s % div === 0) {
        const v = this.voicing(1); const pat = [0, 2, 1, 2];
        const m = v[Math.min(v.length - 1, pat[(s / div) & 3])] + (s >= 8 && this.state === 'seal' ? 12 : 0);
        this.note('str', m, t, s % 4 === 0 ? 0.55 : 0.38, this.layer.str!);
      }
    }
    if (L.bass > 0.02 && I > 0.5 && s === 10) this.note('bass', TONIC - 12 + this.chord.root, t, 0.5, this.layer.bass!);
  }

  private victorySting(t: number): void {
    const seq = [58, 65, 70, 74, 77, 82, 86];
    seq.forEach((m, i) => this.note('harp', m, t + i * 0.11, 0.6, this.layer.harp ?? this.out!));
    this.note('bell', 82, t + 0.8, 0.6, this.layer.bell ?? this.out!);
  }

  private note(kind: string, midi: number, t: number, gain: number, dest: AudioNode, rateMul = 1): void {
    const c = this.engine.ctx; if (!c) return;
    const lib = this.engine.lib;
    let id: string, rate: number;
    if (kind === 'frame' || kind === 'taiko' || kind === 'shaker' || kind === 'rim') { id = `mus.${kind}`; rate = rateMul; }
    else { const n = instrumentNote(kind, midi); id = n.id; rate = n.rate * rateMul; }
    const d = lib.get(id);
    if (!d || !d.buffers || d.buffers.length === 0) { if (d) lib.enqueue(d); return; }
    const src = c.createBufferSource(); src.buffer = d.buffers[(Math.random() * d.buffers.length) | 0];
    src.playbackRate.value = rate;
    const g = c.createGain(); g.gain.value = gain;
    src.connect(g); g.connect(dest); src.start(t);
    this.scheduled++;
  }

  /** Per-frame: slew intensity (up ≈3 s, down ≈7 s) and crossfade layer gains. */
  update(dt: number): void {
    const c = this.engine.ctx; if (!c) return;
    const rate = this.target > this.intensity ? dt / 3 : dt / 7;
    this.intensity += Math.max(-rate, Math.min(rate, this.target - this.intensity));
    const I = this.state === 'combat' ? Math.max(0.45, this.intensity) : this.state === 'boss' ? Math.max(0.75, this.intensity) : this.intensity;
    const T = this.targets(I);
    for (const n of LAYERS) {
      if (Math.abs(T[n] - this.level[n]) < 0.004) continue;
      this.level[n] = T[n];
      this.layer[n]?.gain.setTargetAtTime(T[n], c.currentTime, 0.8);
    }
    if (this.droneLp) this.droneLp.frequency.setTargetAtTime(380 + 900 * I, c.currentTime, 1.2);
  }

  private targets(I: number): Record<LayerName, number> {
    const z = { drone: 0, choir: 0, harp: 0, bell: 0, perc: 0, str: 0, bass: 0 };
    switch (this.state) {
      case 'silent': return z;
      case 'title':
        // 서장의 하프와 종이 주선율을 맡는 동안 성역 음악은 배경에 남는다.
        if (this.prologue) return { ...z, drone: .35, choir: .18, bass: .1 };
        return { drone: 0.6, choir: 0.5, harp: 0.3, bell: 0.5, perc: 0, str: 0, bass: 0.25 };
      case 'seal': return { drone: 0.6, choir: 0.4, harp: 0.5, bell: 0.2, perc: 0.35 + 0.3 * I, str: 0.4 + 0.2 * I, bass: 0.4 };
      case 'boss': return { drone: 0.7, choir: 0.5, harp: 0.3, bell: 0.15, perc: 0.9, str: 0.6, bass: 0.6 };
      case 'victory': return { drone: 0.5, choir: 0.6, harp: 0.55, bell: 0.55, perc: 0, str: 0, bass: 0.3 };
      case 'defeat': return { drone: 0.5, choir: 0.45, harp: 0.15, bell: 0.2, perc: 0, str: 0, bass: 0.3 };
      default: return {
        drone: 0.55, choir: 0.45 * (1 - 0.45 * I), harp: 0.15 + 0.4 * smooth(I, 0.05, 0.35), bell: 0.45 * (1 - 0.6 * smooth(I, 0.6, 1)),
        perc: 0.75 * smooth(I, 0.28, 0.6), str: 0.55 * smooth(I, 0.55, 0.85), bass: 0.3 + 0.3 * smooth(I, 0.4, 0.8),
      };
    }
  }

  levels(): Readonly<Record<LayerName, number>> { return this.level; }
  get currentChord(): string { return this.chord.name; }
  get tempo(): number { return this.bpm; }
}

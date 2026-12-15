import type { Shot } from '../data/prologue';
import type { AudioDirector } from './index';
import { instrumentNote } from './sfx/instruments';

type Scene = Shot['scene'];
interface Cue { at: number; id: string; gain: number; rate: number }
const sound = (at: number, id: string, gain: number, rate = 1): Cue => ({ at, id, gain, rate });
const note = (at: number, voice: 'harp' | 'bell' | 'choir' | 'bass', midi: number, gain: number): Cue =>
  ({ at, gain, ...instrumentNote(voice, midi) });

// 레 단조. 수정이 종으로 부른 네 음을 원소술사가 한 옥타브 아래의 하프로 받아 마친다.
const call = [74, 81, 77, 76];
export const SCORE: Record<Scene, Cue[]> = {
  opening: [
    note(.14, 'bass', 38, .19), sound(.29, 'poi.sealHum', .16, .63),
    note(1.05, 'bell', 81, .27), note(1.5, 'bass', 38, .24), sound(2.1, 'amb.twinkle', .09),
  ],
  islands: [
    sound(.34, 'amb.gust', .13, .8), note(.7, 'harp', 50, .32), note(1.22, 'harp', 57, .28),
    note(1.74, 'harp', 62, .35), note(2.26, 'harp', 65, .26), note(3.3, 'bell', 69, .21),
    sound(3.74, 'amb.bird', .045), note(4.86, 'harp', 64, .23), note(5.9, 'harp', 62, .29),
    sound(6.48, 'amb.iceTick', .14, .67), note(6.5, 'choir', 49, .21),
  ],
  promise: [
    sound(.09, 'amb.gust', .14, .64), note(.18, 'harp', 62, .27),
    note(1.11, 'harp', 57, .22), sound(1.85, 'amb.stoneCreak', .08, 1.3),
    sound(2.6, 'amb.twinkle', .095), note(3.53, 'bell', 69, .16),
    note(4.46, 'harp', 64, .22), sound(5.18, 'amb.thunderFar', .13, .7),
  ],
  ruins: [
    sound(.32, 'amb.thunderFar', .21, .86), note(.58, 'bass', 38, .33),
    sound(1.38, 'amb.stoneCreak', .13, .78), sound(1.69, 'env.rubble', .16, .72),
    note(2.14, 'harp', 57, .28), sound(2.86, 'env.rubble', .11, .91),
    note(3.18, 'harp', 53, .27), sound(3.85, 'env.rubble', .068, .66),
    note(4.22, 'harp', 52, .24), note(5.26, 'choir', 50, .24), sound(7.04, 'rx.shatter', .084, 1.55),
  ],
  memory: [
    sound(.42, 'amb.chime', .075, .5), note(.58, 'harp', 50, .3),
    ...call.map((m, i) => note(1.1 + i * 1.04, 'bell', m, .225 - i * .017)),
    note(5.78, 'harp', 57, .21), sound(6.3, 'amb.twinkle', .055, .75),
    note(6.9, 'bass', 38, .31), sound(7.03, 'poi.sealHum', .2, .76),
  ],
  rift: [
    sound(.14, 'amb.riftGroan', .09, .75), note(.36, 'choir', 50, .14),
    note(1.75, 'choir', 57, .24), sound(2.56, 'amb.twinkle', .06),
    note(3.48, 'bell', 81, .35),
  ],
  ember: [
    sound(.84, 'amb.gust', .03, .6), sound(3.86, 'env.ignite', .07, .75),
    note(4.3, 'harp', 50, .34), note(4.82, 'harp', 57, .28),
    note(5.26, 'choir', 62, .28), note(5.34, 'harp', 62, .35), note(5.86, 'harp', 65, .26),
    note(6.9, 'bell', 69, .24),
  ],
  aftermath: [
    sound(.18, 'amb.gust', .11, .7), note(.72, 'harp', 62, .26),
    note(2.28, 'harp', 57, .2), sound(3.35, 'amb.chime', .052, .54),
    note(4.12, 'choir', 50, .22), note(5.16, 'harp', 53, .24),
    note(6.72, 'harp', 52, .21), note(8.28, 'bass', 38, .19),
  ],
  absence: [
    sound(.27, 'amb.stoneCreak', .055, .85), note(.66, 'harp', 50, .25),
    sound(1.89, 'amb.gust', .14, .63), note(3.78, 'bell', 69, .12),
    sound(4.36, 'amb.iceTick', .06, .66), note(5.15, 'harp', 57, .19),
    note(6.19, 'harp', 62, .26),
  ],
  gate: [
    sound(.42, 'poi.sealHum', .18, .76), note(1.08, 'choir', 50, .22),
    sound(1.96, 'amb.gust', .115, 1.16), note(2.14, 'harp', 50, .31), note(2.66, 'harp', 57, .27),
    note(3.18, 'harp', 62, .31), note(3.7, 'harp', 65, .28), note(4.22, 'harp', 69, .24),
    // 정령이 알아듣기 직전, 기억의 수정에서 들렸던 음을 되풀이한다.
    ...call.map((m, i) => note(5.26 + i * .52, 'bell', m, .33 - i * .024)),
    sound(7.7, 'amb.twinkle', .095), sound(8.7, 'amb.gust', .16, .82),
  ],
  seal: [
    sound(.05, 'amb.rainCurtain', .12), sound(.38, 'amb.thunderFar', .18, .76),
    note(.63, 'bass', 38, .27), note(2.19, 'choir', 50, .25),
    sound(3.22, 'poi.sealHum', .15, .74), note(4.27, 'harp', 57, .25),
    sound(5.26, 'amb.rainCurtain', .105, .95), sound(5.84, 'env.ignite', .08, .78),
    note(6.35, 'bell', 74, .29), note(7.39, 'harp', 62, .24),
    note(9.47, 'choir', 57, .19), note(10.51, 'harp', 65, .28),
    note(11.55, 'harp', 69, .24), sound(12.57, 'amb.twinkle', .1, .8),
  ],
  rekindle: [
    sound(.12, 'amb.gust', .11, .7), note(.21, 'harp', 50, .31), note(.73, 'harp', 57, .27),
    note(1.25, 'bell', 74, .24), note(1.77, 'harp', 65, .27), note(2.81, 'harp', 69, .27),
    note(3.85, 'choir', 53, .22), sound(4.4, 'amb.chime', .08),
    note(4.89, 'bell', 77, .27), note(5.93, 'harp', 69, .26), note(6.97, 'harp', 72, .23),
    sound(8.02, 'amb.twinkle', .11), note(8.13, 'bell', 81, .26), note(8.53, 'choir', 57, .25),
    note(9.57, 'harp', 69, .26), note(10.61, 'harp', 65, .26), note(11.65, 'harp', 64, .22),
  ],
  together: [
    sound(.21, 'amb.gust', .075, .68), note(.54, 'harp', 62, .24), note(2.1, 'harp', 57, .17),
    sound(4.64, 'amb.twinkle', .08, .8),
    ...call.map((m, i) => note(5.71 + i * .52, 'harp', m - 12, .28)),
    note(7.79, 'harp', 62, .34), note(7.86, 'choir', 50, .24), note(8.83, 'harp', 57, .24),
    note(10.54, 'bass', 38, .24), note(10.58, 'harp', 62, .29),
    note(10.63, 'choir', 57, .2), note(10.71, 'bell', 74, .23),
  ],
};

export class PrologueScore {
  private scene?: Scene;
  private cursor = 0;
  private voices = new Map<AudioBufferSourceNode, GainNode>();

  constructor(private audio: AudioDirector) {}

  update(scene?: Scene, elapsed = 0, paused = false) {
    const { engine, music, lib } = this.audio;
    if (music) music.prologue = !!scene;
    if (scene !== this.scene) {
      this.fade();
      this.scene = scene;
      this.cursor = 0;
    }
    if (scene === 'ruins' && elapsed >= 7.48) { this.fade(); return; }
    const ctx = engine?.ctx;
    if (!scene || !engine || !ctx || paused || ctx.state !== 'running') return;
    // 화면의 시계를 따라가되 실제 발음은 오디오 시계에 맞춘다. 멈추거나 넘긴 장면은 뒤늦게 몰아서 틀지 않는다.
    const cues = SCORE[scene];
    while (this.cursor < cues.length && cues[this.cursor].at <= elapsed + .08) {
      const cue = cues[this.cursor];
      const def = lib.get(cue.id);
      if (!def?.buffers && elapsed - cue.at < .35) break;
      this.cursor++;
      if (!def?.buffers?.length || elapsed - cue.at > .55) continue;
      const src = ctx.createBufferSource(), level = ctx.createGain();
      src.buffer = def.buffers[0];
      src.playbackRate.value = cue.rate;
      src.connect(level);
      level.gain.value = cue.gain;
      if (def.recipe.bus === 'music') {
        level.connect(engine.musicBus);
        const send = ctx.createGain();
        send.gain.value = .5;
        level.connect(send).connect(engine.musicHall);
      } else level.connect(def.recipe.bus === 'amb' ? engine.ambBus : engine.sfxBus);
      this.voices.set(src, level);
      src.onended = () => this.voices.delete(src);
      src.start(ctx.currentTime + Math.max(0, cue.at - elapsed));
    }
  }

  private fade() {
    for (const [src, level] of this.voices) {
      const now = src.context.currentTime;
      level.gain.setTargetAtTime(0, now, .035);
      src.stop(now + .18);
    }
    this.voices.clear();
  }
}

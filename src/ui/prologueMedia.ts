import { STORY_DURATION } from '../data/prologue';
import { h, prefersReducedMotion } from './dom';

// 탐색으로 떨어져 있는 뒷부분은 현재 장면에서 재생할 수 있는 분량에 넣지 않는다.
export function bufferedAhead(ranges: TimeRanges, time: number) {
  for (let i = 0; i < ranges.length; i++) {
    if (ranges.start(i) <= time + .04 && ranges.end(i) > time) return ranges.end(i) - time;
  }
  return 0;
}

// 기본 16초. 속도가 재생 속도보다 느리면 남은 시간 동안 모자랄 분량도 먼저 확보한다.
export function bufferGoal(remaining: number, rate?: number) {
  const reserve = rate === undefined ? 0 : remaining * (1 - rate * .85);
  return Math.min(remaining, Math.max(16, reserve + 3));
}

let prepared: HTMLVideoElement | undefined;
export function preloadPrologue() {
  if (prefersReducedMotion()) { cancelPrologue(); return; }
  if (prepared) return prepared;
  const video = h('video', 'story-film', { playsinline: true, preload: 'auto', 'aria-hidden': true });
  if (!video.canPlayType('video/mp4; codecs="avc1.640028"')) return;
  video.muted = true;
  video.disablePictureInPicture = true;
  video.src = import.meta.env.BASE_URL + 'assets/prologue/echoes.mp4?v=3';
  prepared = video;
  return video;
}

export function takePrologue() {
  const video = preloadPrologue();
  prepared = undefined;
  return video;
}

export function cancelPrologue() {
  if (prepared) releaseFilm(prepared);
  prepared = undefined;
}

export function releaseFilm(video: HTMLVideoElement) {
  video.pause();
  video.remove();
  video.removeAttribute('src');
  video.load();
}

// 대기 중에는 재생 시계와 별개로 실제로 늘어난 연속 재생 구간을 측정한다.
export class FilmBuffer {
  private initial?: number;
  private previous = 0;
  private age = 0;
  private idle = 0;

  check(video: HTMLVideoElement, time: number, delta: number) {
    const ahead = bufferedAhead(video.buffered, time);
    const remaining = STORY_DURATION - time;
    this.initial ??= ahead;
    this.age += delta;
    this.idle = ahead > this.previous + .01 ? 0 : this.idle + delta;
    this.previous = ahead;
    const rate = this.age >= 1 && ahead > this.initial ? (ahead - this.initial) / this.age : undefined;
    const goal = bufferGoal(remaining, rate);
    // 절전 환경에서 브라우저가 선로딩을 스스로 멈춘 경우 재생으로 전송을 재개한다.
    const limited = this.idle > 1 && video.networkState === video.NETWORK_IDLE && video.readyState >= 3 && ahead > 0;
    const ready = video.readyState >= 2 && !video.seeking && (ahead + .05 >= goal || limited);
    return { ready, ahead, goal, failed: !!video.error || (!ready && this.idle >= 12) };
  }
}

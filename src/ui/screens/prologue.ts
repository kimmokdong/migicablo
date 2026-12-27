import { PROLOGUE, SHOT_STARTS, STORY_DURATION, shotAt, captionAt, type Caption } from '../../data/prologue';
import { h, prefersReducedMotion } from '../dom';
import { FilmBuffer, releaseFilm, takePrologue } from '../prologueMedia';
import { light } from '../guideLight';
import { remember } from '../journey';
import { portrait } from '../touch';
import { navBtn, wordmark } from './common';
import type { ScreenFactory } from './types';
import './prologue.css';

const folder = import.meta.env.BASE_URL + 'assets/prologue/';
export const prologueScreen: ScreenFactory = (ctx, params) => {
  // 모션 감소는 자막과 화면 전환에만 적용하고, 프롤로그는 영상으로 시작한다.
  const reduced = prefersReducedMotion();
  const video = takePrologue();
  let bufferTime = 0;
  let buffer = video ? new FilmBuffer() : null;
  let still = !video, paused = false, disposed = false;
  let index = -1, time = 0, last = performance.now(), stalled = 0;
  let caption: Caption | undefined;
  const end = () => {
    if (!el.isConnected) return;
    if (params?.replay) return ctx.nav.back();
    ctx.hooks.finishPrologue?.();
    remember('prologue');
    ctx.nav.show('sanctuary');
  };
  const art = h('div', 'story-art', { 'aria-hidden': true }, video);
  const waitTime = h('span', 'story-wait-time');
  const waitBar = h('progress', '', { max: STORY_DURATION, value: 0, 'aria-label': '미리 받은 영상' });
  const stillButton = navBtn('정지 장면으로 보기', fallback, 'story-stills');
  const waiting = h('div', 'story-wait', { hidden: true }, light(),
    h('div', 'display', { role: 'status' }, '프롤로그를 준비하는 중…'), waitBar, waitTime, stillButton);
  const shade = h('div', 'story-shade');
  const closing = h('div', 'story-closing', { hidden: true }, wordmark(),
    h('div', 'display', null, '부서진 세계의 메아리'));
  const lines = h('p', 'story-lines', { 'aria-live': 'polite', 'aria-atomic': 'true' });
  const bars = PROLOGUE.map(() => h('i'));
  const skip = navBtn('프롤로그 건너뛰기', end, 'story-skip');
  skip.append(h('kbd', '', null, 'Esc'));
  const prev = navBtn('이전', () => show(index - 1), 'story-prev');
  const next = navBtn('다음', () => show(index + 1), 'story-next', { 'data-autofocus': '' });
  const pause = navBtn('일시정지', () => {
    paused = !paused;
    syncPlayback();
    pause.textContent = paused ? '계속 보기' : '일시정지';
    pause.setAttribute('aria-pressed', String(paused));
  }, 'story-pause');
  pause.title = '스페이스바';
  prev.title = '왼쪽 방향키';
  next.title = '오른쪽 방향키 또는 Enter';
  const dialogue = h('div', 'story-dialogue', null,
    h('div', 'story-speaker display', null, light(), '빛의 정령'), lines);
  const el = h('div', 'screen prologue interactive', { 'aria-label': '서장 · 부서진 세계의 메아리' },
    art, h('div', 'story-matte'), closing, shade, waiting,
    h('header', '', null, h('span', 'display', null, '서장', h('i'), '부서진 세계의 메아리'), skip),
    dialogue,
    h('footer', '', null,
      h('div', 'story-track', { 'aria-hidden': 'true' }, ...bars.map(bar => h('span', '', null, bar))),
      prev, pause, next));

  function fallback() {
    if (disposed || still) return;
    still = true;
    last = performance.now();
    stalled = 0;
    buffer = null;
    if (video) releaseFilm(video);
    paint();
  }
  function syncPlayback() {
    last = performance.now();
    if (!video || still) return;
    if (buffer || paused || document.hidden || portrait?.matches) video.pause();
    else void video.play().catch(error => {
      if (error.name !== 'AbortError') fallback();
    });
  }
  function show(page: number) {
    if (page < 0) return;
    if (page === PROLOGUE.length) return end();
    const first = PROLOGUE[page].captions[0];
    time = SHOT_STARTS[page] + (paused && first ? first.start + .01 : 0);
    stalled = 0;
    last = performance.now();
    if (video && !still) {
      buffer = new FilmBuffer();
      bufferTime = 0;
      video.pause();
      video.currentTime = time;
    }
    paint();
  }
  function paint() {
    const page = shotAt(time), shot = PROLOGUE[page], elapsed = time - SHOT_STARTS[page];
    if (page !== index) {
      index = page;
      art.classList.toggle('story-wide', !['opening', 'memory', 'ember'].includes(shot.scene));
      prev.disabled = index === 0;
      next.textContent = index < PROLOGUE.length - 1 ? '다음' : params?.replay ? '돌아가기' : '성역으로';
      bars.forEach((bar, i) => bar.style.transform = i < index ? 'scaleX(1)' : 'scaleX(0)');
      if (prev.disabled && document.activeElement === prev) next.focus();
    }
    if (still) art.style.backgroundImage = 'url("' + folder + shot.scene + '.webp?v=3")';
    const blocked = paused || document.hidden || !!buffer || stalled > .2;
    waiting.hidden = !buffer || paused || document.hidden || bufferTime < .35;
    ctx.hooks.prologueAudio?.(shot.scene, elapsed, blocked);
    // 3D 영상에 들어간 광원 전환과 중복되는 암전은 피한다.
    const fade = Math.min(page === 0 ? elapsed : 1, params?.replay && page === PROLOGUE.length - 1 ? shot.seconds - elapsed : 1);
    shade.style.opacity = String(reduced || paused ? 0 : Math.max(0, 1 - fade / .45));
    const titleAge = elapsed - (shot.captions.at(-1)?.end ?? shot.seconds);
    closing.hidden = shot.scene !== 'together' || titleAge < 0;
    if (!closing.hidden) closing.style.opacity = String(reduced || paused ? 1 : Math.min(1, titleAge / .62));
    const active = captionAt(shot, elapsed);
    if (caption !== active) {
      caption = active;
      lines.replaceChildren(...(active?.lines ?? []).map(line => h('span', '', null, line ?? '')));
    }
    dialogue.hidden = !active || !waiting.hidden;
    if (active) {
      const age = elapsed - active.start;
      dialogue.style.opacity = String(reduced || paused ? 1 : Math.min(1, Math.min(age,active.end-elapsed)/.3));
      const second = lines.children[1] as HTMLElement | undefined;
      if (second && active.delay) {
        second.style.visibility = age < active.delay ? 'hidden' : 'visible';
        second.style.opacity = String(reduced || paused ? 1 : Math.min(1, Math.max(0,age-active.delay)/.3));
      }
    }
    bars[index].style.transform = 'scaleX(' + elapsed / shot.seconds + ')';
  }

  function checkBuffer(delta: number) {
    if (!video || !buffer || paused || document.hidden) return;
    bufferTime += delta;
    const { ready, ahead, goal, failed } = buffer.check(video, time, delta);
    if (failed) return fallback();
    if (ready) {
      buffer = null;
      bufferTime = 0;
      stalled = 0;
      syncPlayback();
      return;
    }
    waitBar.max = goal;
    waitBar.value = ahead;
    const message = '재생 준비 ' + Math.floor(ahead) + '초 / ' + Math.ceil(goal) + '초';
    if (waitTime.textContent !== message) waitTime.textContent = message;
  }
  if (video?.error) fallback();
  if (video && !still) {
    video.addEventListener('error', fallback, { once: true });
    checkBuffer(0);
  }
  paint();
  document.addEventListener('visibilitychange', syncPlayback);
  const rotate = () => {
    syncPlayback();
    if (portrait?.matches) ctx.hooks.prologueAudio?.(PROLOGUE[index].scene, time - SHOT_STARTS[index], true);
  };
  portrait?.addEventListener('change', rotate);
  return {
    el,
    dispose() {
      disposed = true;
      document.removeEventListener('visibilitychange', syncPlayback);
      portrait?.removeEventListener('change', rotate);
      video?.removeEventListener('error', fallback);
      if (video && !still) releaseFilm(video);
      ctx.hooks.prologueAudio?.();
    },
    onKey(e) {
      if (e.altKey || e.ctrlKey || e.metaKey) return false;
      if (e.repeat) return true;
      switch (e.key) {
        case 'Escape': end(); break;
        case ' ':
          if (e.target === skip) skip.click();
          else if (e.target === stillButton) stillButton.click();
          else pause.click();
          break;
        case 'ArrowLeft': prev.click(); break;
        case 'ArrowRight': next.click(); break;
        case 'Enter': (el.querySelector<HTMLButtonElement>('button:focus') ?? next).click(); break;
        default: return false;
      }
      return true;
    },
    update() {
      const now = performance.now(), delta = (now - last) / 1000;
      last = now;
      if (!paused && !document.hidden) {
        if (still || !video) time += delta;
        else if (buffer) checkBuffer(delta);
        else {
          // 자막과 악보는 프레임 수가 아니라 디코더의 재생 위치를 따른다.
          if (video.ended) return end();
          if (!video.seeking && video.readyState >= 2 && video.currentTime > time) {
            time = video.currentTime;
            stalled = 0;
          } else if ((stalled += delta) > .55) {
            buffer = new FilmBuffer();
            bufferTime = stalled;
            video.pause();
          }
        }
      }
      if (time >= STORY_DURATION) return end();
      paint();
    },
  };
};

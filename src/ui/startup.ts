import { loadUiFonts } from './fonts';
import { needsPrologue, remember } from './journey';
import { wordmark } from './screens/common';
import { bufferedAhead, cancelPrologue, preloadPrologue } from './prologueMedia';

// 첫 HTML의 로딩 화면을 첫 성역 프레임까지 그대로 사용한다. 전투 로딩과는 독립적이다.
export function startLoading() {
  const root = document.getElementById('first-light')!;
  const bar = root.querySelector('progress')!;
  const label = root.querySelector('label span')!;
  const percent = root.querySelector('output')!;
  const film = root.querySelector<HTMLElement>('#first-film')!;
  const skip = root.querySelector<HTMLButtonElement>('#first-skip')!;
  const fonts = loadUiFonts();
  root.querySelector('#first-brand span')!.replaceWith(wordmark());
  const step = (value: number, message: string) => {
    bar.value = Math.round(value);
    percent.value = bar.value + '%';
    if (label.textContent !== message) label.textContent = message;
  };
  step(5, '여정의 기록을 확인하는 중…');

  function prepareStory() {
    if (!needsPrologue()) return;
    skip.hidden = false;
    const video = preloadPrologue();
    if (video) {
      const status = () => {
        const seconds = Math.floor(bufferedAhead(video.buffered, 0));
        film.textContent = video.error ? '프롤로그 · 정지 장면으로 준비 중' :
          seconds ? '프롤로그 · ' + seconds + '초 분량 준비됨' : '프롤로그를 준비하는 중…';
      };
      status();
      video.addEventListener('progress', status);
      video.addEventListener('error', status);
      const stop = () => {
        video.removeEventListener('progress', status);
        video.removeEventListener('error', status);
      };
      root.addEventListener('finish', stop, { once: true });
      skip.addEventListener('click', stop, { once: true });
    }
    skip.onclick = () => {
      skip.hidden = true;
      cancelPrologue();
      remember('prologue');
      film.textContent = '프롤로그를 건너뜁니다. 설정에서 다시 볼 수 있어요.';
    };
  }
  return { fonts, step, prepareStory };
}

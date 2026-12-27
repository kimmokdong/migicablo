import { h } from './dom';
import { touchDevice } from './touch';

type EscapeKeyboard = { lock(keys: string[]): Promise<void>; unlock(): void };
const keyboard = (navigator as Navigator & { keyboard?: EscapeKeyboard }).keyboard;
const active = () => document.fullscreenElement === document.documentElement;
let escapeLocked = false;

// 브라우저가 허용한 경우에만 짧은 Esc를 게임에서 처리한다. 길게 누르는 비상 해제는 브라우저에 맡긴다.
document.addEventListener('fullscreenchange', async () => {
  escapeLocked = false;
  if (!active()) {
    keyboard?.unlock?.();
    return;
  }
  if (touchDevice) {
    // 지원하지 않는 브라우저는 세로 화면 안내와 자동 일시정지를 사용한다.
    const orientation = screen.orientation as ScreenOrientation & { lock?(mode: 'landscape'): Promise<void> };
    try { await orientation?.lock?.('landscape'); } catch { /* 회전 잠금 권한 없음 */ }
  }
  if (!keyboard?.lock) return;
  try {
    await keyboard.lock(['Escape']);
    escapeLocked = active();
    if (!escapeLocked) keyboard.unlock();
  } catch { /* 권한 거절 시 브라우저의 기본 Esc 동작을 유지한다. */ }
});

export async function enterFullscreen(): Promise<boolean> {
  if (active()) return true;
  if (!document.fullscreenEnabled) return false;
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
    return active();
  } catch { return false; }
}

export function fullscreenButton(cls: string) {
  const button = h('button', cls + ' fullscreen-switch', { type: 'button', 'data-nav': '' });
  function sync() {
    button.textContent = active() ? '전체화면 나가기' : '전체화면으로 전환';
    button.title = active() ? (escapeLocked ? '창 모드로 돌아갑니다' : '창 모드로 돌아갑니다. 브라우저에 따라 Esc로도 해제됩니다.') : '게임 화면을 창 전체로 확대합니다';
    button.hidden = !document.fullscreenEnabled && !active();
  }
  sync();
  document.addEventListener('fullscreenchange', sync);
  button.addEventListener('click', async () => {
    if (active()) {
      try { await document.exitFullscreen(); } catch { sync(); }
    } else if (!await enterFullscreen()) {
      button.textContent = '전체화면 권한 확인 후 재시도';
    }
  });
  return { button, dispose: () => document.removeEventListener('fullscreenchange', sync) };
}

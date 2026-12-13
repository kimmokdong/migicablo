// "마법 전시장" corner link on the title screen — DEV / QA BUILDS ONLY. Loaded by src/scenes/game.ts through a dynamic
// import behind the compile-time literal __DEV_TOOLS__ (absent from the release bundle). Opens ?scene=gallery.
import './gallery.css';
import type { GameUI } from '../index';
import { h } from '../dom';

export function installTitleLink(ui: GameUI): void {
  const link = h('a', 'gl-title-link hidden', { href: '?scene=gallery', title: '모든 마법과 원소 반응을 하나씩 실제 효과로 확인 (개발·QA 빌드 전용)' },
    h('span', 'gl-title-link-k', null, 'DEV'), ' 마법 전시장');
  ui.root.append(link);
  const tick = (): void => { link.classList.toggle('hidden', ui.screen !== 'title'); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

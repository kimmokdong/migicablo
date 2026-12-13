// Loading screen and fatal-error overlay.
import { h } from '../dom';
import { t } from '../../i18n/index';
import { uiIcon } from '../icons';
import { wordmark, navBtn } from './common';
import type { ScreenFactory } from './types';

let progressFill: HTMLElement | null = null;
let progressLabel: HTMLElement | null = null;
/** Drive the active loading screen's bar (0..1) and optional step key. */
export function setLoadingProgress(p: number, stepKey?: string): void {
  if (progressFill) progressFill.style.transform = `scaleX(${Math.max(0, Math.min(1, p))})`;
  if (progressLabel && stepKey) progressLabel.textContent = t(stepKey);
}

export const loadingScreen: ScreenFactory = (_ctx, params) => {
  const fill = h('span', 'load-fill');
  const label = h('span', 'load-step caption', { text: t((params?.step as string) ?? 'loading.step.world') });
  const tip = h('div', 'load-tip-text');
  let tipIdx = Math.floor(Math.random() * 8), tipT = 0;
  const setTip = () => { tip.textContent = t(`tip.${tipIdx % 8}`); tip.classList.remove('rise'); void tip.offsetWidth; tip.classList.add('rise'); };
  setTip();
  progressFill = fill; progressLabel = label;
  setLoadingProgress(typeof params?.progress === 'number' ? params.progress : 0.15);
  const el = h('div', 'screen load-screen', null,
    h('div', 'load-bg'),
    h('div', 'load-center', null,
      wordmark('load-wordmark'),
      h('div', 'load-title display', { text: t('loading.title') }),
      h('div', 'load-sigil', { html: uiIcon('seal') })),
    h('div', 'load-bottom', null,
      h('div', 'load-tip', null, h('span', 'load-tip-k display', { text: t('loading.tip') }), h('span', 'load-tip-sep'), tip),
      h('div', 'load-bar', null, fill),
      label));
  return {
    el,
    update(dt) { tipT += dt; if (tipT > 6) { tipT = 0; tipIdx++; setTip(); } },
    onKey: () => true,
    dispose() { if (progressFill === fill) { progressFill = null; progressLabel = null; } },
  };
};

export const errorScreen: ScreenFactory = (_ctx, params) => {
  const msg = String(params?.message ?? '');
  const stack = String(params?.stack ?? '');
  const el = h('div', 'screen center err-screen', null,
    h('div', 'backdrop err-backdrop'),
    h('div', 'panel ornate err-panel', null,
      h('div', 'panel-header', null,
        h('div', 'err-ico', { html: uiIcon('instability') }),
        h('div', 'panel-title err-title', { text: t('error.title') }),
        h('div', 'panel-sub', { text: t('error.desc') }),
        h('div', 'divider')),
      h('div', 'panel-body', null,
        h('div', 'err-msg', { text: msg }),
        stack ? h('pre', 'err-stack scroll', { text: stack }) : null),
      h('div', 'panel-footer', null, navBtn(t('error.reload'), () => location.reload(), 'btn btn-primary', { 'data-autofocus': '' }))));
  return { el };
};

import { touchDevice } from '../touch';
import { enterFullscreen } from '../fullscreen';
import { h } from '../dom';
import { t } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { needsPrologue, remember } from '../journey';
import { cancelPrologue, preloadPrologue } from '../prologueMedia';
import { investedShards, RESTORE_PATH } from '../../data/sanctuary';
import { wordmark, panel, navBtn, backBtn, escBack } from './common';
import { savedRun, takeRunNotice } from '../runSave';
import { runSummary } from './runSetup';
import type { ScreenFactory } from './types';

export const titleScreen: ScreenFactory = (ctx) => {
  const story = needsPrologue();
  if (story) preloadPrologue();
  else cancelPrologue();
  let entering = false;
  const run = savedRun(), note = run ? runSummary(run) : takeRunNotice();
  const enter = (skip = false) => {
    if (entering) return;
    entering = true;
    const fullscreen = enterFullscreen();
    ctx.sound('confirm');
    if (skip && needsPrologue()) {
      cancelPrologue();
      remember('prologue');
      ctx.hooks.finishPrologue?.();
    }
    const finish = () => {
      if (!el.isConnected) return;
      if (run && (story || !skip)) { ctx.hooks.onStartRun?.(run.options); return; }
      if (!needsPrologue()) cancelPrologue();
      ctx.nav.show(needsPrologue() ? 'prologue' : 'sanctuary');
    };
    // 페이드가 없을 때도 전체화면의 새 크기로 3D 배경을 그린 다음 서장을 연다.
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      void fullscreen.then(() => requestAnimationFrame(() => requestAnimationFrame(finish)));
    }
    else el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, fill: 'forwards' }).onfinish = finish;
  };
  const skip = story ? navBtn('프롤로그 건너뛰기', () => enter(true), 'title-skip') : run ? navBtn('성역으로', () => enter(true), 'title-skip') : null;
  const el = h('div', 'screen sanctuary-title interactive', { onclick: () => enter() },
    h('div', 'title-brand', null, wordmark('title-wordmark'),
      h('div', 'title-sub', null, h('span', 'title-sub-line'), t('game.subtitle'), h('span', 'title-sub-line r'))),
    h('button', 'enter-sanctuary', { type: 'button', 'data-nav': '' }, touchDevice ? (run ? '화면을 터치해 이어하기' : '화면을 터치해 시작')
      : (run ? '아무 키나 눌러 이어하기' : '아무 키나 눌러 시작')),
    note ? h('div', 'title-run', { text: note }) : null, skip);
  el.classList.toggle('has-tower', investedShards(saveStore.meta.research) >= RESTORE_PATH.tower[3][0]);
  return { el, onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|Meta|Tab)/.test(e.code)) return false;
    if (!e.repeat) enter(!!skip && (e.key === 'Escape' || (e.target === skip && (e.key === 'Enter' || e.key === ' '))));
    return true;
  } };
};

function randomSeed(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const r = (n: number) => Math.floor(Math.random() * n);
  return `${A[r(24)]}${A[r(24)]}${A[r(24)]}-${1000 + r(9000)}`;
}

export const seedScreen: ScreenFactory = (ctx) => {
  const { panel: p, body, footer } = panel(t('seed.title'), t('seed.hint'), 'seed-panel');
  const input = h('input', 'text-input', { 'data-nav': '', 'data-autofocus': '', type: 'text', maxlength: 24, placeholder: t('seed.placeholder'), spellcheck: 'false', autocomplete: 'off' });
  input.value = ctx.pending.seed ?? '';
  const go = () => {
    const v = input.value.trim();
    ctx.pending.seed = v || randomSeed();
    ctx.sound('confirm');
    ctx.nav.show('difficulty', undefined, true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  body.append(h('div', 'seed-field', null, input));
  footer.append(backBtn(ctx),
    navBtn(t('seed.random'), () => { input.value = randomSeed(); ctx.sound('tick'); }),
    navBtn(t('seed.confirm'), go, 'btn btn-primary'));
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx) };
};

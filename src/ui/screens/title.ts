import { enterFullscreen } from '../fullscreen';
import { h } from '../dom';
import { t } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { investedShards, RESTORE_PATH } from '../../data/sanctuary';
import { wordmark, panel, navBtn, backBtn, escBack } from './common';
import type { ScreenFactory } from './types';

export const titleScreen: ScreenFactory = (ctx) => {
  let entering = false;
  const enter = () => {
    if (entering) return;
    entering = true;
    void enterFullscreen();
    ctx.sound('confirm');
    const finish = () => { if (el.isConnected) ctx.nav.show('sanctuary'); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) finish();
    else el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 280, fill: 'forwards' }).onfinish = finish;
  };
  const el = h('div', 'screen sanctuary-title interactive', { onclick: enter },
    h('div', 'title-brand', null, wordmark('title-wordmark'),
      h('div', 'title-sub', null, h('span', 'title-sub-line'), t('game.subtitle'), h('span', 'title-sub-line r'))),
    h('button', 'enter-sanctuary', { type: 'button', 'data-nav': '' }, '아무 키나 눌러 시작'));
  el.classList.toggle('has-tower', investedShards(saveStore.meta.research) >= RESTORE_PATH.tower[3][0]);
  return { el, onKey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || /^(F\d+|Shift|Control|Alt|Meta|Tab)/.test(e.code)) return false;
    if (!e.repeat) enter();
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

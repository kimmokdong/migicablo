// Title + seed entry.
import { h } from '../dom';
import { t } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { uiIcon } from '../icons';
import { wordmark, panel, navBtn, backBtn, escBack } from './common';
import type { ScreenFactory } from './types';

export const titleScreen: ScreenFactory = (ctx) => {
  const meta = saveStore.meta;
  const menu = h('nav', 'title-menu');
  const item = (key: string, fn: () => void, opts: { sub?: string; disabled?: boolean; auto?: boolean } = {}) => {
    const b = h('button', 'menu-item', { 'data-nav': '', type: 'button', 'data-autofocus': opts.auto || undefined, disabled: opts.disabled || undefined },
      h('span', 'menu-label', { text: t(key) }), opts.sub ? h('span', 'menu-sub', { text: opts.sub }) : null);
    b.addEventListener('click', () => { ctx.sound('confirm'); fn(); });
    b.addEventListener('mouseenter', () => ctx.sound('hover'));
    menu.append(b);
    return b;
  };
  item('menu.newWorld', () => { ctx.pending.seed = undefined; ctx.nav.show('character', undefined, true); }, { auto: true });
  item('menu.retryWorld', () => { ctx.pending.seed = meta.lastSeed ?? undefined; ctx.nav.show('character', undefined, true); },
    { sub: meta.lastSeed ?? t('menu.retryWorld.none'), disabled: !meta.lastSeed });
  item('menu.enterSeed', () => ctx.nav.show('seed', undefined, true));
  menu.append(h('div', 'title-menu-gap'));
  item('menu.spellCodex', () => ctx.nav.show('spellCodex', undefined, true));
  item('menu.monsterCodex', () => ctx.nav.show('monsterCodex', undefined, true));
  item('menu.records', () => ctx.nav.show('records', undefined, true));
  item('menu.settings', () => ctx.nav.show('settings', undefined, true));

  const el = h('div', 'screen title-screen', null,
    h('div', 'title-vignette'),
    h('div', 'title-col', null,
      h('div', 'title-brand', null,
        wordmark('title-wordmark'),
        h('div', 'title-sub', null, h('span', 'title-sub-line'), h('span', 'title-sub-text display', { text: t('game.subtitle') }), h('span', 'title-sub-line r'))),
      menu),
    h('div', 'title-foot', null,
      h('span', 'title-hint', null, h('span', 'key', { text: '↑↓' }), ' ', h('span', 'key', { text: 'Enter' }), ' ', t('menu.footer').split('   ')[0]),
      h('span', 'title-shards', { html: `<span class="ico">${uiIcon('shard')}</span>` }, h('span', 'label', { text: t('menu.shards') }), h('b', 'num', { text: String(meta.shards) }))),
    h('div', 'title-version caption', { text: t('game.version') }),
  );
  return { el };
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
    ctx.nav.show('character', undefined, true);
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } });
  body.append(h('div', 'seed-field', null, input));
  footer.append(backBtn(ctx),
    navBtn(t('seed.random'), () => { input.value = randomSeed(); ctx.sound('tick'); }),
    navBtn(t('seed.confirm'), go, 'btn btn-primary'));
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx) };
};

import { skinsScreen } from './skins';
import { ORNAMENTS, installOrnament, ornamentIds, type Ornament } from '../../data/ornaments';
import { h } from '../dom';
import { uiIcon } from '../icons';
import { saveStore } from '../saveStore';
import { backBtn, escBack, navBtn } from './common';
import type { ScreenFactory } from './types';

export const workshopScreen: ScreenFactory = (ctx,params) => {
  if(!params?.ornaments)return skinsScreen(ctx);
  let choice = saveStore.meta.workshop.equipped;
  const balance = h('b', 'num');
  const options = h('div', 'forge-options');
  const note = h('div', 'forge-note', { 'aria-live': 'polite' });
  const detail = h('p', 'forge-detail');
  const cards = new Map<Ornament, HTMLButtonElement>();
  const equip = navBtn('', () => {
    let installed = false;
    saveStore.updateMeta(m => { installed = installOrnament(m, choice); });
    render();
    if (installed) {
      ctx.sound('confirm');
      note.textContent = ORNAMENTS[choice].name + ' 설치 완료';
      cards.get(choice)?.focus({ preventScroll: true });
    }
  }, 'btn btn-primary forge-install');

  function render() {
    const { shards, workshop } = saveStore.meta;
    balance.textContent = String(shards);
    for (const [id, card] of cards) {
      card.setAttribute('aria-pressed', String(choice === id));
      card.querySelector('small')!.textContent = id === workshop.equipped ? '설치됨'
        : workshop.owned.includes(id) ? '보유 중' : ORNAMENTS[id].cost + ' 파편';
    }
    const active = choice === workshop.equipped;
    const owned = workshop.owned.includes(choice);
    const cost = ORNAMENTS[choice].cost;
    detail.textContent = ORNAMENTS[choice].detail;
    equip.disabled = active || (!owned && shards < cost);
    equip.textContent = active ? '설치된 장식' : owned ? '무료로 교체' : '제작 후 설치 · ' + cost + ' 파편';
    note.textContent = active ? '광장에 설치된 모습입니다.' : owned ? '보유한 장식은 자유롭게 교체할 수 있습니다.'
      : shards >= cost ? '제작 후 남는 파편 ' + (shards - cost) + '개' : '제작에 파편 ' + (cost - shards) + '개가 더 필요합니다.';
    ctx.hooks.previewOrnament?.(choice);
  }
  for (const id of ornamentIds) {
    const item = ORNAMENTS[id];
    const select = () => {
      if (choice === id) return;
      choice = id;
      ctx.sound('tick');
      render();
    };
    const card = h('button', 'forge-option', { type: 'button', 'data-nav': '', 'data-ornament': id,
      'data-autofocus': choice === id ? '' : undefined, onclick: select, onfocus: select },
      h('i', '', { style: '--gem:#' + item.color.toString(16).padStart(6, '0') }),
      item.name, h('small'));
    cards.set(id, card);
    options.append(card);
  }
  const el = h('div', 'screen forge-screen', null,
    h('div', 'forge-panel ornate scroll', null,
      h('header', '', null, h('h2', 'display gold-text', null, '마도 공방'),
        h('span', 'forge-shards', { title: '기억의 파편' }, h('span', 'ico', { html: uiIcon('shard') }), balance)),
      h('div', 'divider'),
      h('p', 'caption', null, '광장 장식 미리보기 · 전투 능력에는 영향이 없습니다.'),
      options, detail, equip, note, backBtn(ctx)));
  render();
  return { el, onKey: escBack(ctx), dispose: () => ctx.hooks.previewOrnament?.() };
};

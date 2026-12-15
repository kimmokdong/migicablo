import { JOURNAL, lightStage } from '../../data/echoes';
import { RESEARCH, buyResearch, researchIds, type ResearchId } from '../../data/research';
import { t } from '../../i18n';
import { h } from '../dom';
import { uiIcon } from '../icons';
import { saveStore } from '../saveStore';
import { learned, remember } from '../journey';
import { investedShards, restorationHint } from '../../data/sanctuary';
import { backBtn, escBack, navBtn, panel } from './common';
import type { ScreenFactory } from './types';

export const researchScreen: ScreenFactory = (ctx) => {
  if (learned('start')) remember('research');
  const { panel: plate, body, footer } = panel(t('menu.research'),
    '연구에 쓴 파편만큼 성역이 복원됩니다. 연구 효과는 다음 출발부터 적용됩니다.', 'research-panel');
  const balance = h('b', 'num');
  const restoration = h('b');
  const progress = h('span', 'caption');
  const status = h('span', 'study-status', { 'aria-live': 'polite' });
  const grid = h('div', 'study-grid');
  const cards = new Map<ResearchId, HTMLButtonElement>();
  let selected: ResearchId = 'health';
  const buy = navBtn('', () => {
    const before = investedShards(saveStore.meta.research);
    let purchased = false;
    saveStore.updateMeta(meta => { purchased = buyResearch(meta, selected); });
    if (!purchased) return;
    ctx.sound('confirm');
    render(true);
    const after = investedShards(saveStore.meta.research);
    const count = JOURNAL.filter(r=>before<r.cost && r.cost<=after).length;
    if (count) status.textContent = '정령의 일지 ' + count + '편 복원' + (lightStage(before)!==lightStage(after) ? ' · 정령이 밝아졌습니다' : '');
    cards.get(selected)?.focus({ preventScroll: true });
  }, 'btn btn-primary');

  for (const id of researchIds) {
    const card = h('button', 'study-card', { type: 'button', 'data-nav': '', 'data-study': id,
      'data-autofocus': id === selected || undefined });
    card.addEventListener('click', () => {
      selected = id;
      ctx.sound('tick');
      render(false);
    });
    cards.set(id, card);
    grid.append(card);
  }
  function render(purchased: boolean) {
    const { shards, research } = saveStore.meta;
    balance.textContent = String(shards);
    const spent = investedShards(research);
    restoration.textContent = restorationHint(spent);
    let sum = 0, total = 0;
    for (const [id, card] of cards) {
      const def = RESEARCH[id], level = research[id] ?? 0, cost = def.costs[level];
      sum += level; total += def.costs.length;
      card.setAttribute('aria-pressed', String(id === selected));
      card.replaceChildren(
        h('span', 'study-row', null, h('b', null, { text: def.name }), h('span', 'num', { text: level + ' / ' + def.costs.length })),
        h('span', 'study-effect', { text: def.effect }),
        h('span', 'study-row', null, h('span', 'study-marks', { 'aria-hidden': 'true' },
          ...def.costs.map((_, i) => h('i', i < level ? 'lit' : ''))),
          h('span', cost === undefined ? 'study-max' : cost > shards ? 'study-low' : 'study-price',
            { text: cost === undefined ? '완료' : cost + ' 파편' })));
    }
    progress.textContent = '연구 단계  ' + sum + ' / ' + total;
    const def = RESEARCH[selected], level = research[selected] ?? 0, cost = def.costs[level];
    buy.disabled = cost === undefined || shards < cost;
    buy.textContent = cost === undefined ? '연구 완료' : def.name + ' 연구 · ' + cost;
    status.textContent = purchased ? def.name + ' ' + level + '단계 연구 완료'
      : cost === undefined ? def.name + ' 최고 단계'
      : shards < cost ? '파편 ' + (cost - shards) + '개 부족' : '연구 후 남는 파편 ' + (shards - cost) + '개';
  }
  grid.append(h('div', 'study-help', null,
    restoration,
    h('span', null, { text: '봉인당 5개 · 300마리 처치와 생존 4분마다 각각 1개 · 승리 시 30개. 난이도에 따라 최대 1.8배를 얻습니다.' })));
  body.append(h('div', 'study-row study-summary', null, progress,
    navBtn('정령의 일지', () => ctx.nav.show('chronicle', undefined, true), 'btn btn-s'),
    navBtn('✦  기억 계승 · 연구 목표', () => ctx.nav.show('spellCodex', { tab: 'stars' }, true), 'btn btn-s'),
    h('span', 'study-balance', null, h('span', 'ico-inline', { html: uiIcon('shard') }), ' 보유 파편 ', balance)), grid);
  footer.append(backBtn(ctx), status, buy);
  render(false);
  return { el: h('div', 'screen center', null, h('div', 'backdrop'), plate), onKey: escBack(ctx) };
};

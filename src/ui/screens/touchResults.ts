import { h } from '../dom';
import { tooltip } from '../tooltip';
import { backBtn, escBack, navBtn } from './common';
import type { ScreenCtx } from './types';
import './touchResults.css';

interface ReportSection {
  title: string;
  rows: HTMLCollection;
  minWidth: number;
  note?: string | HTMLElement;
}

/** 측정한 목록 높이에 완전히 들어가는 행만 한 페이지에 넣는다. 제목과 버튼은 항상 목록 바깥이다. */
export function touchReport(ctx: ScreenCtx, el: HTMLElement, head: HTMLElement, actions: HTMLElement,
  sections: ReportSection[], records = false) {
  const data = sections.map(section => ({ ...section, rows: Array.from(section.rows) }));
  const list = h('div', 'tr-items');
  const note = h('div', 'tr-note');
  const page = h('span', 'tr-counter num', { 'aria-live': 'polite' });
  const previous = navBtn('‹', () => move(-1), 'tr-prev', { 'aria-label': '이전 페이지' });
  const next = navBtn('›', () => move(1), 'tr-next', { 'aria-label': '다음 페이지' });
  const pager = h('div', 'tr-pager', null, previous, page, next);
  const tabs = data.map(({ title }, i) => navBtn(title, () => choose(i), 'tr-tab'));
  let selected = 0;
  let first = 0;
  let perPage = 1;

  function draw() {
    if (!list.clientHeight || !list.clientWidth) return;
    const { rows, minWidth } = data[selected];
    const columns = Math.max(1, Math.min(4, Math.floor((list.clientWidth + 16) / (minWidth + 16))));
    const rowHeight = parseFloat(getComputedStyle(list).getPropertyValue('--row-size'));
    const lines = Math.max(1, Math.floor(list.clientHeight / rowHeight));
    perPage = lines * columns;
    first = Math.floor(first / perPage) * perPage;
    list.style.gridTemplateColumns = `repeat(${columns}, minmax(0, 1fr))`;
    list.style.gridAutoRows = Math.min(rowHeight * 1.3, Math.floor(list.clientHeight / lines)) + 'px';
    list.replaceChildren(...rows.slice(first, first + perPage));
    if (!rows.length) list.append(h('span', 'caption', null, '아직 기록이 없습니다.'));
    pager.hidden = rows.length <= perPage;
    page.textContent = `${first / perPage + 1} / ${Math.ceil(rows.length / perPage)}`;
  }

  function move(delta: number) {
    tooltip()?.hide();
    const count = Math.ceil(data[selected].rows.length / perPage);
    if (count <= 1) return;
    first = ((first / perPage + delta + count) % count) * perPage;
    draw();
  }

  function choose(index: number) {
    tooltip()?.hide();
    selected = index;
    first = 0;
    tabs.forEach((button, i) => button.setAttribute('aria-pressed', String(i === selected)));
    const { title, note: text, rows } = data[selected];
    note.replaceChildren(text ?? (title + ' · ' + rows.length + '종'));
    list.setAttribute('aria-label', title);
    draw();
  }

  const controls = h('div', 'tr-tabs', null, ...tabs);
  const footer = h('div', 'panel-footer', null, !records && backBtn(ctx), actions);
  const panel = h('div', 'panel ornate tr-panel ' + (records ? 'rec-panel' : 'res-panel'), null,
    head, controls, h('div', 'tr-meta', null, note, pager), list, footer);
  el.append(panel);
  choose(0);
  const observer = new ResizeObserver(draw);
  observer.observe(list);
  return { el, onKey: escBack(ctx), dispose: () => observer.disconnect() };
}

import type { OfferCard } from '../sim/api';
import { formatLine, has, spellName, t } from '../i18n';
import { h, scrollMoreButton } from './dom';
import { tooltip } from './tooltip';
import './touchOffer.css';

// 작은 카드에는 효과를 먼저 보여 준다. 수치는 기존 카드에서 읽어 시뮬레이션과 항상 같은 값이다.
function headline(c: OfferCard): string {
  const raw = c.lines.find(s => !/^(stat|bonus|card\.(curse|mastery|evolve|fuse|replace))\./.test(s) && s !== 'card.mastery');
  if (!raw) return '';
  return has('touch.' + raw) ? t('touch.' + raw) : formatLine(raw).replaceAll('커서', '조준');
}

function valueRow(label: string, from: string, to: string, down: boolean) {
  return h('div', 'tc-value' + (down ? ' loss' : ''), null,
    h('span', null, null, label), h('span', 'num', null,
      from && h('span', 'tc-old', null, from, ' → '), h('b', null, null, to)));
}

function compareFace(card: HTMLElement, c: OfferCard, icon: string, name: string) {
  const text = (sel: string) => card.querySelector(sel)?.textContent?.trim() ?? '';
  const kind = t('offer.kind.' + c.kind);
  const leveled = c.kind === 'spellLevel' || c.kind === 'passiveLevel';
  const level = leveled ? 'Lv.' + c.fromLevel + ' → ' + c.toLevel :
    c.kind === 'relic' ? t('offer.rarity.' + c.rarity) : c.kind === 'newSpell' || c.kind === 'newPassive' ? 'Lv.' + c.toLevel : '';
  const source = c.consumes?.map(spellName).join(' + ');
  const title = h('div', 'tc-name', null, name);
  const label = h('div', 'tc-kind', null, kind, level && h('span', 'tc-level', null, level));
  const head = h('div', 'tc-head', null, h('div', 'tc-icon', { html: icon }), h('div', 'tc-identity', null, label, title));
  const body = h('div', 'tc-effect', null, headline(c));
  const meta = [text('.c-els'), text('.c-cast-type'), text('.c-cast-mana') || text('.c-cast-free')].filter(Boolean).join(' · ');
  const impact = h('div', 'tc-impact');
  const penalty = text('.curse');
  if (penalty) impact.append(h('div', 'tc-warning', null, penalty));
  if (source) {
    const what = c.kind === 'evolve' ? ' → 융합 불가' : c.kind === 'replaceSpell' ? ' 교체' : ' 소모';
    impact.append(h('div', 'tc-warning', null, source + what));
  }
  if (text('.hl-from')) impact.append(valueRow('초당 피해', text('.hl-from'), text('.hl-to'), false));
  for (const stat of card.querySelectorAll('.c-lines > .stat')) {
    if (impact.childElementCount >= 2) break;
    const read = (sel: string) => stat.querySelector(sel)?.textContent?.trim() ?? '';
    const key = read('.sl'), from = read('.sv-from'), to = read('.sv-to');
    if (key && to && from !== to) impact.append(valueRow(key, from, to, stat.classList.contains('down')));
  }
  if (!impact.childElementCount) {
    const more = text('.c-lines .lead + li') || text('.c-lines .feat') || text('.c-lines .note');
    if (more && more !== body.textContent) impact.append(h('div', 'tc-note', null, more));
  }
  if (!impact.childElementCount && meta) impact.append(h('div', 'tc-note', null, meta));
  const tags = meta && !source && !impact.querySelector('.tc-note') ? h('div', 'tc-meta', null, meta) : null;
  return h('div', 'tc-face', null, head, tags, body, impact);
}

/** 원래 카드의 노드를 옮겨 용어 설명, 시뮬레이션 수치, 반응과 융합 정보를 모두 유지한다. */
export class TouchOffer {
  private pages: HTMLElement[] = [];
  private page = -1;
  private timer = 0;
  private viewport = h('div', 'tc-scroll');
  private count = h('span', 'tc-count');
  private back = h('button', 'btn btn-primary', { type: 'button', onclick: () => this.close() }, '비교로 돌아가기');
  private detail = h('div', 'tc-detail', { hidden: true, role: 'region', 'aria-label': '카드 상세 정보' },
    this.viewport, h('div', 'tc-nav', null,
      h('button', 'btn', { type: 'button', onclick: () => this.open(this.page - 1) }, '‹ 이전'),
      this.count, h('button', 'btn', { type: 'button', onclick: () => this.open(this.page + 1) }, '다음 ›'),
      this.back, scrollMoreButton(this.viewport)));

  constructor(private host: HTMLElement, private list: HTMLElement) {
    host.append(this.detail);
    // 글꼴 로딩, 회전, 브라우저 주소 표시줄 변화에 맞춰 실제 남은 높이를 확인한다.
    new ResizeObserver(() => this.fit()).observe(list);
    document.fonts.ready.then(() => this.fit());
  }

  get reading() { return this.page >= 0; }

  reset(count = 0) {
    this.close();
    this.pages = [];
    this.list.style.setProperty('--choices', String(count));
    this.host.classList.toggle('tc-four', count === 4);
    this.host.classList.toggle('tc-compare', count > 0);
  }

  prepare(card: HTMLButtonElement, c: OfferCard, icon: string, name: string) {
    const face = compareFace(card, c, icon, name);
    const top = h('div', 'tc-about'), numbers = h('div', 'tc-data');
    const page = h('div', card.className + ' tc-page', null, top, numbers);
    page.classList.remove('animate');
    page.style.cssText = card.style.cssText;
    for (const node of Array.from(card.children)) {
      if (node.matches('.c-bg,.c-frame,.c-art,.key,.divider')) continue;
      (node.matches('.c-lines,.c-foot,.c-giveup') ? numbers : top).append(node);
    }
    card.replaceChildren(face);
    card.classList.remove('ornate','ornate-s','ornate-hi');
    card.classList.add('tc-choice');
    this.addDetail(card, page);
  }

  /** 시작 마법과 전투 보상에서 동일한 길게 누르기, 이전/다음, 선택 방지를 사용한다. */
  addDetail(card: HTMLButtonElement, page: HTMLElement) {
    const index = this.pages.push(page) - 1;
    let x = 0, y = 0, held = false;
    const stop = () => { window.clearTimeout(this.timer); card.classList.remove('holding'); };
    card.addEventListener('touchstart', e => {
      stop();
      if (e.touches.length !== 1 || this.reading || this.list.classList.contains('resolving')) return;
      held = false;
      x = e.touches[0].clientX; y = e.touches[0].clientY;
      card.classList.add('holding');
      this.timer = window.setTimeout(() => {
        if (!card.isConnected || this.pages[index] !== page) return;
        held = true; stop(); this.open(index);
      }, 370);
    }, { passive: true });
    card.addEventListener('touchmove', e => {
      const f = e.touches[0];
      if (f && Math.hypot(f.clientX - x, f.clientY - y) > 10) stop();
    }, { passive: true });
    card.addEventListener('touchend', e => {
      stop();
      if (held && e.cancelable) e.preventDefault();
    }, { passive: false });
    card.addEventListener('touchcancel', stop);
    card.addEventListener('click', e => {
      if (held || this.reading) { e.preventDefault(); e.stopImmediatePropagation(); held = false; }
    }, true);
  }

  fit() {
    if (!this.pages.length || this.reading || !this.list.offsetHeight) return;
    const faces = this.list.querySelectorAll<HTMLElement>('.tc-face');
    for (const face of faces) face.removeAttribute('data-fit');
    // 맨 아래 수치가 경계를 넘을 때는 상세 보기로 옮긴다. 글씨 크기를 내려 맞추지 않는다.
    for (const mode of ['tight', 'primary', 'brief', 'essential']) {
      const over = Array.from(faces).filter(face => face.scrollHeight > face.clientHeight + 1 || face.scrollWidth > face.clientWidth + 1);
      if (!over.length) break;
      for (const face of over) face.dataset.fit = mode;
    }
  }

  private open(index: number) {
    tooltip()?.hide();
    this.page = (index + this.pages.length) % this.pages.length;
    this.count.textContent = (this.page + 1) + ' / ' + this.pages.length;
    this.viewport.replaceChildren(this.pages[this.page]);
    this.host.classList.add('tc-reading');
    this.detail.hidden = false;
    this.viewport.scrollTop = 0;
  }

  close() {
    window.clearTimeout(this.timer);
    if (!this.reading) return;
    tooltip()?.hide();
    this.page = -1;
    this.host.classList.remove('tc-reading');
    this.detail.hidden = true;
    this.viewport.replaceChildren();
    this.fit();
  }
}

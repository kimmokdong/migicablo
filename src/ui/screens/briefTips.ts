import { ENEMY_TYPES } from '../../data/enemies';
import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { elementName, has, spellName, t } from '../../i18n/index';
import type { EnvObjectKind } from '../../world/types';
import { elUi, h } from '../dom';
import { markTerms } from '../glossary';
import { familyIcon } from '../icons';
import { setTip, tooltip, type TipContent } from '../tooltip';

// 관측 기록에는 클릭 동작이 없는 글자와 그림에도 같은 방식으로 도움말을 붙인다.
export function explain(el: HTMLElement, info: TipContent): HTMLElement {
  el.classList.add('brief-help');
  el.tabIndex = 0;
  el.dataset.nav = '';
  el.setAttribute('aria-description', [...(info.body ?? []), ...(info.rows ?? []).map(r => r.label + ' ' + r.value), info.foot].filter(Boolean).join(' '));
  return setTip(el, () => ({ kicker: t('brief.guide'), ...info }));
}

export function familyHelp(id: string, dominant: boolean, pool: ReadonlySet<ElementId>): TipContent {
  const mul = ENEMY_TYPES.find(enemy => enemy.family === id)?.elementMul;
  const rows = ELEMENT_IDS.flatMap(e => {
    const delta = Math.round(((mul?.[e] ?? 1) - 1) * 100);
    if (!pool.has(e) || !delta) return [];
    const sign = delta > 0 ? '+' : '−';
    return [{ label: elementName(e), value: t(delta > 0 ? 'brief.weak' : 'brief.resist') + '  ' + sign + Math.abs(delta) + '%',
      cls: delta > 0 ? 'hi' : '', tip: 'el:' + e }];
  });
  return { title: t('family.' + id), kicker: t(dominant ? 'brief.dominant' : 'brief.minor'), icon: familyIcon(id),
    body: [t(dominant ? 'brief.domTip' : 'brief.minorTip')], rows, foot: rows.length ? t('brief.matchTip') : undefined };
}

export function objectHelp(kind: EnvObjectKind, pool: ReadonlySet<ElementId>): TipContent {
  const actions = ELEMENT_IDS.filter(e => pool.has(e) && has(`starter.object.${e}.${kind}`));
  const body = actions.map(e => elementName(e) + ' · ' + t(`starter.object.${e}.${kind}`));
  if (!body.length) body.push(t(kind === 'brazier' ? 'brief.object.brazier' : 'brief.object.other'));
  return { kicker: t('brief.objects'), title: t('brief.' + kind), body };
}

// 기상 수치 사이에 등장하는 마법 이름은 해당 마법 설명과 연결한다.
export function briefText(text: string): DocumentFragment {
  const out = document.createDocumentFragment();
  const links = ['prismRay','tidalWave','miasma','umbralField','gravityWell','stoneSpires']
    .map(id => ({ name: spellName(id), spec: 'spell:' + id }));
  links.push({ name: t('brief.jump'), spec: '' });
  const seen = new Set<string>();
  while (text) {
    const hit = links.map(link => ({ ...link, at: text.indexOf(link.name) })).filter(x => x.at >= 0).sort((a,b) => a.at-b.at)[0];
    if (!hit) { out.append(markTerms(text, seen)); break; }
    out.append(markTerms(text.slice(0, hit.at), seen));
    const link = h('span','term', { text: hit.name, tabindex: '0', style: '--term-c:var(--gold-hi)' });
    if (hit.spec) link.dataset.tip = hit.spec;
    else explain(link, { title: hit.name, body: [t('brief.jumpTip')] });
    out.append(link);
    text = text.slice(hit.at + hit.name.length);
  }
  out.querySelectorAll<HTMLElement>('.term').forEach(x => x.tabIndex = 0);
  return out;
}

// 터치에는 호버가 없으므로 탭으로 열고 빈 곳을 누르거나 스크롤하면 닫는다.
export function bindBriefHelp(screen: HTMLElement) {
  screen.addEventListener('pointerdown', e => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tip]') : null;
    if (!target) { tooltip()?.hide(); return; }
    if (e.pointerType === 'mouse') e.preventDefault();
    else tooltip()?.show(target);
  });
  screen.addEventListener('scroll', () => {
    const target = document.activeElement;
    if (target instanceof HTMLElement && screen.contains(target) && target.dataset.tip && target.matches(':focus-visible')) {
      tooltip()?.show(target);
    } else tooltip()?.hide();
  }, true);
}

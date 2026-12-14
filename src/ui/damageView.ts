// 마법별 누적 피해는 반응을 포함한다. 구간별 너비의 합은 항상 그 마법의 총피해에 비례한다.
import type { RunStats, SpellRecord } from '../sim/api';
import { h, fmtNum, fmtTime } from './dom';
import { t, has, spellName } from '../i18n/index';
import { spellIcon, uiIcon } from './icons';
import { reactionName } from './reactionInfo';
import type { TipContent } from './tooltip';

import { breakdown } from './damageSummary';
export { breakdown, damageSources } from './damageSummary';
export function sourceName(id: string): string {
  return has('panel.src.' + id) ? t('panel.src.' + id) : spellName(id);
}
export function sourceIcon(id: string): string {
  switch (id) {
    case 'reaction': return uiIcon('instability');
    case 'world': return uiIcon('core');
    case 'dot': return uiIcon('timer');
    case 'other': return uiIcon('star');
    default: return spellIcon(id);
  }
}
type Damage = ReturnType<typeof breakdown>;
export function damageLegend() {
  return h('span', 'section-aside dmg-legend', null, h('i'), '마법 피해', h('i', 'rx-fill'), '원소 반응');
}
export function damageBar(d: Damage, max: number) {
  return h('span', 'split-bar', { role: 'img', 'aria-label': `기본 피해 ${fmtNum(d.base)}, 원소 반응 ${fmtNum(d.reaction)} (${d.percent}%)` },
    h('i', null, { style: `width:${100 * d.base / max}%` }),
    h('i', 'rx-fill', { style: `width:${100 * d.reaction / max}%` }));
}
/** 막대 옆에는 피해가 가장 큰 반응을 우선하고, 피해 없는 반응은 횟수로 비교한다. */
export function leadingReaction(s: RunStats, id: string) {
  const details = s.reactionDetails?.[id] ?? {}, counts = s.reactionsBySpell?.[id] ?? {};
  const key = [...new Set([...Object.keys(details), ...Object.keys(counts)])]
    .sort((a,b) => (details[b]?.damage ?? 0)-(details[a]?.damage ?? 0) || (counts[b] ?? 0)-(counts[a] ?? 0))[0];
  return key ? reactionName(key) : '';
}
export function damageTip(s: RunStats, id: string, d: Damage, rec?: SpellRecord): TipContent {
  const n = (v: number) => Math.round(v).toLocaleString('ko-KR');
  if (id === 'world') return { title: '세계 효과', icon: sourceIcon(id), body: ['지형과 세계 법칙 등 특정 마법에 귀속되지 않는 피해입니다.'], rows: [{ label: '총피해', value: n(d.total) }] };
  const counts = s.reactionsBySpell?.[id] ?? {}, details = s.reactionDetails?.[id] ?? {};
  const keys = [...new Set([...Object.keys(details), ...Object.keys(counts)])]
    .sort((a,b) => (details[b]?.damage ?? 0) - (details[a]?.damage ?? 0) || (counts[b] ?? 0) - (counts[a] ?? 0));
  return {
    title: sourceName(id), icon: sourceIcon(id), kicker: '누적 피해 상세',
    rows: [
      { label: '총피해', value: n(d.total), cls: 'hi' },
      { label: '기본 피해', value: n(Math.round(d.total) - Math.round(d.reaction)) },
      { label: '원소 반응', value: n(d.reaction), note: d.percent + '%' },
      { label: '적중 / 처치', value: n(s.hitsBySpell?.[id] ?? 0) + ' / ' + n(s.killsBySpell?.[id] ?? 0) },
      ...(rec ? [{ label: '보유 시간 / 초당 피해', value: fmtTime(rec.ownedFor) + ' / ' + n(rec.dps) },
        { label: '시전 횟수', value: n(rec.casts) }] : []),
    ],
    sections: keys.length ? [{ title: '발동한 반응 · 총피해 기준', rows: keys.map(key => {
      const r = details[key], dmg = r?.damage ?? 0;
      return { label: reactionName(key) + (counts[key] ? ' · ' + counts[key] + '회' : ''),
        value: dmg ? n(dmg) + ' (' + (100 * dmg / (d.total || 1)).toFixed(1) + '%)' : '피해 없음',
        note: r?.targets ? '누적 ' + n(r.targets) + '명' : '' };
    }) }] : [],
    foot: '원소 반응은 반응 타격과 증폭으로 늘어난 피해입니다. 총피해에 이미 포함됩니다.',
  };
}

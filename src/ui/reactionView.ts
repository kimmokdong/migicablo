// Elemental reactions in the UI (three layers): the reaction line and "새 반응" badge on offer cards, the per-spell
// reaction tooltip (also on element chips), the "가능한 반응" block of the 내 상태 panel, the reaction codex and the
// results line. Facts come from reactionInfo.ts (derived from data); names reuse the combat pop-ups.
import type { ElementId } from '../data/elements';
import { REACTIONS } from '../data/reactions';
import { MANA } from '../data/spells/cast';
import { h, elUi } from './dom';
import { t, has, spellName, elementName } from '../i18n/index';
import { spellIcon, elementIcon, uiIcon } from './icons';
import { registerTip, setTip, type TipContent, type TipRow } from './tooltip';
import { termStyle } from './glossary';
import {
  REACTION_INFO, reactionInfo, reactionName, reactionDesc, statusNeedName, triggerName, spellReactions, pairReactions,
  buildReactions, triggers, type PairReaction, type ReactStatus,
} from './reactionInfo';

/** Status id → the glossary term / colour used for it everywhere. */
const NEED_TERM: Partial<Record<ReactStatus, string>> = {
  freeze: 'freeze', poison: 'poison', poison3: 'poison', wet: 'wet', burn: 'burn', curse: 'curse', airborne: 'airborne',
  shock: 'shock', chill2OrFreeze: 'chill', groundedPull: 'pull', shield: 'shield',
};
/** Status emblem (the element glyph of the status' colour family, as termStyle gives it). */
export function needIcon(s: ReactStatus): string { return termStyle(NEED_TERM[s] ?? 'shield').icon ?? uiIcon('shield'); }
export function triggerIcon(el: ElementId | 'heavy'): string { return el === 'heavy' ? elementIcon('earth') : elementIcon(el); }
const pairIcon = (p: PairReaction) => `<span>${spellIcon(p.primer)}</span><span class="plus">+</span><span>${spellIcon(p.trigger)}</span>`;

/** Tooltip of one reaction: recipe + what it does (numbers live from the data). */
export function reactionTip(id: string): TipContent | null {
  const r = reactionInfo(id);
  if (!r) return null;
  const el = r.element === 'heavy' ? 'earth' : r.element;
  const rule = REACTIONS[r.rule];
  const rows: TipRow[] = [
    { label: t('react.primer'), value: statusNeedName(r.status), icon: needIcon(r.status) },
    { label: t('react.trigger'), value: triggerName(r.element), icon: triggerIcon(r.element) },
  ];
  if (rule) rows.push({ label: t('react.cooldown'), value: t('react.reward', {
    icd: rule.icd, mana: rule.manaPerEnemy ?? MANA.reactionPerEnemy,
  }) });
  return {
    kicker: t('react.kicker'), title: reactionName(id), icon: triggerIcon(r.element), accent: elUi(el),
    body: [t(`reactionEffect.${id}`), reactionDesc(id)],
    rows,
    // combat v3 §9.7: a spell never sets off a status only it applied (방벽 붕괴 needs no status)
    foot: r.status === 'shield' ? undefined : t('react.ownRule'),
  };
}

/** Combat v3 own-status rule (§9.7): a spell cannot detonate a status it applied itself, so a "pair" of a spell with
 *  itself is not a reaction the build makes on its own. buildReactions (shared module) still lists self pairs. */
function crossReactions(spells: Array<{ id: string; level: number }>): Map<string, PairReaction[]> {
  const out = new Map<string, PairReaction[]>();
  for (const [rid, pairs] of buildReactions(spells)) {
    const cross = pairs.filter((p) => p.primer !== p.trigger);
    if (cross.length) out.set(rid, cross);
  }
  return out;
}

/** Owned spells as {id, level}, minus `skip` ids. */
export function ownedSpells(player: { spells: Array<{ id: string; level: number }> } | null, skip: string[] = []): Array<{ id: string; level: number }> {
  return (player?.spells ?? []).filter((s) => s && s.id && !skip.includes(s.id)).map((s) => ({ id: s.id, level: s.level }));
}
/** Reactions spell `id` (at `level`) makes with each owned spell, one entry per reaction id, owned partners only. */
export function reactionsWithOwned(id: string, level: number | undefined, owned: Array<{ id: string; level: number }>): PairReaction[] {
  const seen = new Set<string>();
  const out: PairReaction[] = [];
  for (const o of owned) {
    if (o.id === id) continue;
    for (const p of pairReactions(o.id, id, o.level, level)) if (!seen.has(p.id)) { seen.add(p.id); out.push(p); }
  }
  return out;
}

/** Full reaction list of one spell: owned partners first (highlighted), then the statuses it leaves (and what sets
 *  them off), then the statuses it can set off. Every reaction name is a term with its own nested tip. */
export function spellReactionTip(id: string, level: number | undefined, owned: Array<{ id: string; level: number }>, element?: ElementId): TipContent {
  const withOwned = reactionsWithOwned(id, level, owned);
  const shown = new Set(withOwned.map((p) => p.id));
  const sections: NonNullable<TipContent['sections']> = [];
  if (withOwned.length) sections.push({ title: t('react.owned'), rows: withOwned.map((p) => ({ label: reactionName(p.id), tip: `react:${p.id}`, icon: pairIcon(p), value: `${spellName(p.primer)} → ${spellName(p.trigger)}`, cls: 'hi' })) });
  const sr = spellReactions(id, level);
  const self = pairReactions(id, id, level, level).filter((p) => !shown.has(p.id));
  // its own status + its own element: NOT by itself (own-status rule) — another source must supply the status
  if (self.length) { sections.push({ title: t('react.selfBlocked'), rows: self.map((p) => ({ label: reactionName(p.id), tip: `react:${p.id}`, value: t('react.needOther', { status: statusNeedName(reactionInfo(p.id)!.status) }) })) }); self.forEach((p) => shown.add(p.id)); }
  const leaveRows: TipRow[] = [];
  for (const g of sr.primes) for (const r of g.reactions) if (!shown.has(r.id)) leaveRows.push({ label: reactionName(r.id), tip: `react:${r.id}`, icon: needIcon(g.status), value: `${statusNeedName(g.status)} + ${triggerName(r.element)}` });
  if (leaveRows.length) sections.push({ title: t('react.leaves'), rows: leaveRows });
  const detRows: TipRow[] = sr.detonates.filter((r) => !shown.has(r.id) && !leaveRows.some((x) => x.tip === `react:${r.id}`))
    .map((r) => ({ label: reactionName(r.id), tip: `react:${r.id}`, icon: needIcon(r.status), value: `${statusNeedName(r.status)} + ${triggerName(r.element)}` }));
  if (detRows.length) sections.push({ title: t('react.detonates'), rows: detRows });
  return {
    kicker: element ? `${t('tip.element')} · ${elementName(element)}` : t('react.kicker'), title: spellName(id), icon: spellIcon(id),
    accent: element ? elUi(element) : undefined,
    body: element ? [t(`element.status.${element}`)] : sections.length ? [] : [t('react.none')],
    sections: sections.length ? sections : undefined,
  };
}

/** Card face row "반응": [owned icon] + [this spell] → name, at most two, "+N" for more (tooltip = the full list). */
export function reactionRow(id: string, level: number | undefined, owned: Array<{ id: string; level: number }>): HTMLElement | null {
  const list = reactionsWithOwned(id, level, owned);
  if (!list.length) return null;
  const row = h('div', 'row react');
  const lab = h('span', 'lbl tipped', { text: t('react.line'), tabindex: '-1' });
  setTip(lab, () => spellReactionTip(id, level, owned));
  row.append(lab);
  list.slice(0, 2).forEach((p, k) => {
    const r = reactionInfo(p.id)!;
    const it = h('span', k ? 'react-it r2' : 'react-it', { tabindex: '-1', 'data-tip': `react:${p.id}`, style: `--rc:${elUi(r.element === 'heavy' ? 'earth' : r.element)}` },
      h('span', 'react-ico', { html: spellIcon(p.primer) }), h('span', 'react-plus', { text: '+' }), h('span', 'react-ico', { html: spellIcon(p.trigger) }),
      h('span', 'react-arrow', { text: '→' }), h('span', 'react-name', { text: reactionName(p.id) }));
    row.append(it);
  });
  // "+N": the normal count after two items, and (CSS, four cards on a narrow screen) the count after one item
  const more = (n: number, cls: string) => {
    const m = h('span', `react-more num ${cls}`, { text: t('react.more', { n }), tabindex: '-1' });
    setTip(m, () => spellReactionTip(id, level, owned));
    row.append(m);
  };
  if (list.length > 2) more(list.length - 2, 'm2');
  if (list.length > 1) more(list.length - 1, 'm1');
  return row;
}

/** World-law card footer. A law is not a spell: its element is only the card's colour. What links it to the build is
 *  the status it leaves on enemies, so the card says that status and the reactions it feeds; the ones an owned spell
 *  can set off come first, in full colour. */
export function lawReactionRows(leaves: readonly ReactStatus[], owned: Array<{ id: string; level: number }>): HTMLElement[] {
  if (!leaves.length) return [];
  const st = leaves[0];
  const term = NEED_TERM[st];
  const chip = h('span', 'law-st', { tabindex: '-1', style: `--rc:${termStyle(term ?? 'shield').color ?? 'var(--gold)'}` },
    h('span', 'react-ico', { html: needIcon(st) }), h('span', null, { text: has(`status.${term}`) ? t(`status.${term}`) : statusNeedName(st) }));
  if (term) chip.dataset.tip = `term:${term}`;
  const out = [h('div', 'row law-leaves', null, h('span', 'lbl', { text: t('react.leaves') }), chip)];
  const list = REACTION_INFO.filter((r) => leaves.includes(r.status))
    .map((r) => ({ r, by: owned.find((o) => triggers(o.id, r))?.id }))
    .sort((a, b) => +!a.by - +!b.by);
  if (!list.length) return out;
  const tip = (): TipContent => ({
    kicker: t('react.kicker'), title: t('law.reactTitle'), body: [t('law.reactBody')],
    rows: list.map(({ r, by }) => ({ label: reactionName(r.id), tip: `react:${r.id}`, icon: triggerIcon(r.element), cls: by ? 'hi' : undefined,
      value: by ? spellName(by) : t('law.needElement', { element: triggerName(r.element) }) })),
  });
  const row = h('div', 'row react');
  const lab = h('span', 'lbl tipped', { text: t('react.line'), tabindex: '-1' });
  setTip(lab, tip);
  row.append(lab);
  list.slice(0, 2).forEach(({ r, by }, k) => {
    row.append(h('span', `react-it${k ? ' r2' : ''}${by ? '' : ' far'}`, { tabindex: '-1', 'data-tip': `react:${r.id}`, style: `--rc:${elUi(r.element === 'heavy' ? 'earth' : r.element)}` },
      h('span', 'react-ico', { html: by ? spellIcon(by) : triggerIcon(r.element) }), h('span', 'react-arrow', { text: '→' }), h('span', 'react-name', { text: reactionName(r.id) })));
  });
  if (list.length > 2) { const m = h('span', 'react-more num m2', { text: t('react.more', { n: list.length - 2 }), tabindex: '-1' }); setTip(m, tip); row.append(m); }
  if (list.length > 1) { const m = h('span', 'react-more num m1', { text: t('react.more', { n: list.length - 1 }), tabindex: '-1' }); setTip(m, tip); row.append(m); }
  out.push(row);
  return out;
}

/** Reactions this card would ADD to the build (none the current build can already make). */
export function newReactions(id: string, level: number | undefined, owned: Array<{ id: string; level: number }>, consumes: string[] = []): PairReaction[] {
  const before = crossReactions(owned);
  const after = owned.filter((o) => o.id !== id && !consumes.includes(o.id)).concat([{ id, level: level ?? 1 }]);
  const out: PairReaction[] = [];
  for (const [rid, pairs] of crossReactions(after)) if (!before.has(rid)) out.push(pairs.find((p) => p.primer === id || p.trigger === id) ?? pairs[0]);
  return out;
}
export function newReactionBadge(list: PairReaction[]): HTMLElement {
  const b = h('span', 'c-newreact', { tabindex: '-1', text: t('react.new') });
  setTip(b, () => ({
    kicker: t('react.kicker'), title: t('react.newTip'),
    rows: list.map((p) => ({ label: reactionName(p.id), tip: `react:${p.id}`, icon: pairIcon(p), value: `${spellName(p.primer)} → ${spellName(p.trigger)}`, cls: 'hi' })),
  }));
  return b;
}

/** 내 상태 panel: every reaction the build can make (pair → name), this run's count or "아직 안 일으킴". */
export function buildReactionBlock(owned: Array<{ id: string; level: number }>, counts: Record<string, number> | undefined): HTMLElement {
  const box = h('div', 'sp-react');
  const all = crossReactions(owned);
  if (!all.size) { box.append(h('div', 'sp-none', { text: t('react.noneBuild') })); return box; }
  const order = REACTION_INFO.map((r) => r.id).filter((id) => all.has(id));
  order.sort((a, z) => (counts?.[z] ?? 0) - (counts?.[a] ?? 0));
  for (const id of order) {
    const p = all.get(id)![0];
    const n = counts?.[id] ?? 0;
    const it = h('div', `sp-react-it${n ? '' : ' untried'}`, { tabindex: '-1', 'data-nav': '', 'data-tip': `react:${id}`, 'data-spk': `react:${id}` },
      h('span', 'sp-react-ico', { html: pairIcon(p) }), h('span', 'sp-react-n', { text: reactionName(id) }),
      h('span', 'sp-react-c num', { text: n ? t('react.count', { n }) : t('react.untried') }));
    box.append(it);
  }
  return box;
}

/** The element family of a needed status (for the undiscovered hint and the emblem colour). */
const NEED_ELEMENT: Partial<Record<ReactStatus, ElementId>> = {
  freeze: 'ice', chill2OrFreeze: 'ice', poison: 'poison', poison3: 'poison', wet: 'water', burn: 'fire', curse: 'dark',
  airborne: 'wind', shock: 'lightning', groundedPull: 'gravity',
};
/** Reaction codex (layer 3): every reaction as recipe → result. Discovered (triggered in any run) entries show the
 *  recipe, name and short effect; undiscovered ones show "? + ?" with the two elements as a hint. */
export function reactionCodexView(discovered: Record<string, number>): { el: HTMLElement; found: number; total: number } {
  const grid = h('div', 'rx-grid');
  let found = 0;
  for (const r of REACTION_INFO) {
    const n = discovered[r.id] ?? 0;
    const known = n > 0;
    if (known) found++;
    const needEl = NEED_ELEMENT[r.status];
    const trigEl: ElementId = r.element === 'heavy' ? 'earth' : r.element;
    const card = h('div', `rx-entry${known ? ' known' : ''}`, { tabindex: '-1', 'data-nav': '', style: `--rc:${elUi(trigEl)}` });
    const recipe = h('div', 'rx-recipe');
    if (known) {
      recipe.append(h('span', 'rx-em', { html: needIcon(r.status), style: needEl ? `--ec:${elUi(needEl)}` : '' }), h('span', 'rx-plus', { text: '+' }),
        h('span', 'rx-em', { html: triggerIcon(r.element), style: `--ec:${elUi(trigEl)}` }));
    } else {
      recipe.append(h('span', 'rx-em q', { html: uiIcon('question') }), h('span', 'rx-plus', { text: '+' }), h('span', 'rx-em q', { html: uiIcon('question') }));
    }
    const text = h('div', 'rx-text', null,
      h('div', 'rx-head', null,
        h('span', 'rx-name', { text: known ? reactionName(r.id) : t('react.unknown') }),
        known ? h('span', 'rx-sub', { text: t('react.recipe', { status: statusNeedName(r.status), trigger: triggerName(r.element) }) }) : null,
        known ? h('span', 'rx-count num', { text: t('react.count', { n }) }) : null),
      known ? h('div', 'rx-effect', { text: t(`reactionEffect.${r.id}`) })
        : h('div', 'rx-sub', { text: t('react.codexHint', { a: needEl ? elementName(needEl) : statusNeedName(r.status), b: triggerName(r.element) }) }));
    card.append(recipe, text);
    if (known) card.dataset.tip = `react:${r.id}`;
    grid.append(card);
  }
  return { el: grid, found, total: REACTION_INFO.length };
}

/** Results screen line: the run's most-used reaction and how many reactions are still undiscovered. */
export function reactionResultLine(counts: Record<string, number> | undefined, discovered: Record<string, number>): string {
  const left = REACTION_INFO.filter((r) => !((discovered[r.id] ?? 0) > 0 || (counts?.[r.id] ?? 0) > 0)).length;
  const top = Object.entries(counts ?? {}).filter(([id, n]) => n > 0 && reactionInfo(id)).sort((a, z) => z[1] - a[1])[0];
  return top ? t('react.resultLine', { name: reactionName(top[0]), n: top[1], left }) : t('react.resultNone', { left });
}

let installed = false;
export function installReactionTips(): void {
  if (installed) return;
  installed = true;
  registerTip('react', (id) => reactionTip(id));
}

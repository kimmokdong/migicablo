// Spell codex (base/evolution tree, 45-fusion triangle, legendaries), monster codex, records.
import { h, elUi, fmtNum, fmtTime } from '../dom';
import { t, spellName, enemyName, elementName, characterName, has } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { ELEMENT_IDS, type ElementId } from '../../data/elements';
import { ENEMY_TYPES } from '../../data/enemies';
import { CHARACTERS } from '../../data/characters';
import type { EnemyFamily } from '../../data/defs';
import { spellIcon, elementIcon, fusionIcon, evolutionIcon, legendaryIcon, uiIcon, enemySilhouette, familyIcon, roleIcon } from '../icons';
import { BASE_BY_ELEMENT, EVOLUTION_CHAIN, FUSIONS_45, LEGENDARIES, fusionFor, catalogEntry } from '../catalog';
import { backBtn, escBack, ledger } from './common';
import type { ScreenFactory } from './types';
import { reactionCodexView, installReactionTips } from '../reactionView';

type State = 'discovered' | 'hinted' | 'unknown';

export const spellCodexScreen: ScreenFactory = (ctx) => {
  const codex = saveStore.codex;
  const mastered = new Set(codex.mastered);
  const masteredEl = new Set(ELEMENT_IDS.filter((e) => mastered.has(BASE_BY_ELEMENT[e])));
  const known = (id: string) => (codex.spells[id] ?? 0) >= 2;
  const seen = (id: string) => (codex.spells[id] ?? 0) >= 1;
  let total = 0, found = 0;
  const count = (id: string) => { total++; if (known(id)) found++; };

  const detail = h('div', 'cx-detail plate ornate');
  const showDetail = (id: string, state: State, hintEls: ElementId[] = []) => {
    const cat = catalogEntry(id);
    detail.replaceChildren();
    if (!cat) return;
    const els = cat.elements;
    const c1 = elUi(els[0]), c2 = elUi(els[1] ?? els[0]);
    const big = state === 'discovered' ? iconFor(id) : (hintEls.length === 2 && cat.tier === 3 ? fusionIcon(hintEls[0], hintEls[1]) : uiIcon('question'));
    let recipe = '';
    if (cat.tier === 0) recipe = elementName(els[0]);
    else if (cat.tier === 1) recipe = `${spellName(BASE_BY_ELEMENT[els[0]])} Lv5 →`;
    else if (cat.tier === 2) recipe = `${spellName(EVOLUTION_CHAIN[els[0]][0])} →`;
    else if (cat.tier === 3) recipe = state === 'unknown' ? t('codex.hint') : els.map((e) => (state === 'discovered' || hintEls.includes(e) ? spellName(BASE_BY_ELEMENT[e]) : '?')).join(' + ');
    else recipe = state === 'discovered' ? els.map((e) => elementName(e)).join(' · ') : '? · ? · ?';
    const desc = has(`spell.${id}.desc`) ? t(`spell.${id}.desc`) : has(`spell.${id}.lv1`) ? t(`spell.${id}.lv1`) : '';
    detail.append(
      h('div', `cx-detail-ico ${state}`, { style: `--c:${c1};--c2:${c2}`, html: big }),
      h('div', 'cx-detail-tier caption latin', { text: t(`codex.tier.${cat.tier}`) }),
      h('div', 'cx-detail-name display gold-text', { text: state === 'discovered' ? spellName(id) : '???' }),
      h('div', 'divider'),
      h('div', 'cx-detail-els', null, ...(state === 'unknown' && cat.tier >= 3 ? [] : els.filter((e) => state === 'discovered' || cat.tier < 3 || hintEls.includes(e)))
        .map((e) => h('span', 'el-chip', { style: `--c:${elUi(e)}`, html: elementIcon(e) }, elementName(e)))),
      ledger(t('codex.recipe'), recipe),
      h('div', 'cx-detail-desc', { text: state === 'discovered' ? desc : t('codex.undiscovered') }),
    );
    // evolved / fused: ONE complete form (no levels, §9.8) — its parts listed as feature lines
    const feats = state === 'discovered' && cat.tier >= 1 ? h('div', 'cx-detail-feats', null,
        h('div', 'cx-feat-h caption', { text: t('form.complete') }),
        ...[1, 2, 3].filter((n) => has(`spell.${id}.lv${n}`)).map((n) => h('div', 'cx-feat', { text: t(`spell.${id}.lv${n}`) }))) : null;
    if (feats) detail.append(feats);
  };

  const cell = (id: string, state: State, svg: string, cls: string, colorEls: ElementId[], hintEls: ElementId[] = [], label?: string) => {
    const b = h('button', `cx-cell ${cls} ${state}`, { 'data-nav': '', type: 'button', style: `--c:${elUi(colorEls[0])};--c2:${elUi(colorEls[1] ?? colorEls[0])}` },
      h('span', 'cx-cell-ico', { html: svg }), label ? h('span', 'cx-cell-label', { text: label }) : null);
    const f = () => showDetail(id, state, hintEls);
    b.addEventListener('mouseenter', f); b.addEventListener('focus', f);
    return b;
  };

  // Base + evolution tree: one column per element.
  const tree = h('div', 'cx-tree');
  for (const e of ELEMENT_IDS) {
    const base = BASE_BY_ELEMENT[e];
    const [e2, e3] = EVOLUTION_CHAIN[e];
    count(base); count(e2); count(e3);
    const bs: State = known(base) ? 'discovered' : seen(base) ? 'hinted' : 'unknown';
    const s2: State = known(e2) ? 'discovered' : mastered.has(base) ? 'hinted' : 'unknown';
    const s3: State = known(e3) ? 'discovered' : known(e2) ? 'hinted' : 'unknown';
    tree.append(h('div', 'cx-col', { style: `--c:${elUi(e)}` },
      h('span', 'cx-col-head', { html: elementIcon(e), title: elementName(e) }),
      cell(base, bs, bs === 'unknown' ? elementIcon(e) : bs === 'hinted' ? spellIcon(base, { svg: true }) : spellIcon(base), 'base', [e], [], bs === 'discovered' ? spellName(base) : '???'),
      h('span', 'cx-link'),
      cell(e2, s2, s2 === 'discovered' ? spellIcon(e2) : evolutionIcon(e, 1), 'evo', [e]),
      h('span', 'cx-link'),
      cell(e3, s3, s3 === 'discovered' ? spellIcon(e3) : evolutionIcon(e, 2), 'apex', [e])));
  }

  // Fusion triangle: rows i, cols j < i.
  const matrix = h('div', 'cx-matrix');
  matrix.style.setProperty('--n', String(ELEMENT_IDS.length));
  matrix.append(h('span', 'cx-mx-corner'));
  ELEMENT_IDS.forEach((e) => matrix.append(h('span', 'cx-mx-head', { style: `color:${elUi(e)}`, html: elementIcon(e), title: elementName(e) })));
  ELEMENT_IDS.forEach((ei, i) => {
    matrix.append(h('span', 'cx-mx-head row', { style: `color:${elUi(ei)}`, html: elementIcon(ei), title: elementName(ei) }));
    ELEMENT_IDS.forEach((ej, j) => {
      if (j >= i) { matrix.append(h('span', j === i ? 'cx-mx-diag' : 'cx-mx-void')); return; }
      const id = fusionFor(ej, ei)!;
      count(id);
      const hint = [ej, ei].filter((e) => masteredEl.has(e));
      const st: State = known(id) ? 'discovered' : hint.length ? 'hinted' : 'unknown';
      // discovered: the same painted icon as HUD slots / cards (spellIcon falls back to the element-pair glyph without art)
      const svg = st === 'discovered' ? spellIcon(id) : st === 'hinted' ? `<span class="cx-q">?</span>` : '';
      matrix.append(cell(id, st, svg, 'fuse', [ej, ei], hint));
    });
  });

  const legend = h('div', 'cx-legend-row');
  for (const [id, els] of LEGENDARIES) {
    count(id);
    const st: State = known(id) ? 'discovered' : 'unknown';
    legend.append(cell(id, st, st === 'discovered' ? legendaryIcon(els) : uiIcon('question'), 'legend', els));
  }

  const firstBase = BASE_BY_ELEMENT.fire;
  showDetail(firstBase, known(firstBase) ? 'discovered' : 'unknown');
  (tree.querySelector('.cx-cell') as HTMLElement)?.setAttribute('data-autofocus', '');
  void FUSIONS_45;

  const prog = (label: string, ids: string[]) => {
    const n = ids.filter(known).length;
    return h('div', 'cx-prog', null, h('span', 'cx-prog-l', { text: label }),
      h('span', 'cx-prog-bar', null, h('span', 'cx-prog-fill', { style: `transform:scaleX(${(n / ids.length).toFixed(3)})` })),
      h('span', 'cx-prog-v num', { text: `${n} / ${ids.length}` }));
  };
  const progress = h('div', 'cx-progress', null,
    h('div', 'section-title cx-gap', { text: t('codex.progress') }),
    prog(t('codex.tier.0'), ELEMENT_IDS.map((e) => BASE_BY_ELEMENT[e])),
    prog(t('codex.tier.1'), ELEMENT_IDS.map((e) => EVOLUTION_CHAIN[e][0])),
    prog(t('codex.tier.2'), ELEMENT_IDS.map((e) => EVOLUTION_CHAIN[e][1])),
    prog(t('codex.tier.3'), FUSIONS_45.map((f) => f[0])),
    prog(t('codex.tier.4'), LEGENDARIES.map((l) => l[0])));
  const key = h('div', 'cx-key', null,
    h('span', 'cx-key-i discovered', null, h('i'), t('codex.legend.discovered')),
    h('span', 'cx-key-i hinted', null, h('i'), t('codex.legend.hinted')),
    h('span', 'cx-key-i unknown', null, h('i'), t('codex.legend.unknown')));

  // tabs: 마법 (the tree / fusions below) · 원소 반응 (recipe → result, discovered in any run)
  installReactionTips();
  const rx = reactionCodexView(codex.reactions ?? {});
  const rxBody = h('div', 'cx-body rx-body hidden', null,
    h('div', 'section-title', null, t('react.tab.reactions'), h('span', 'section-aside caption', { text: t('react.codexSub', { n: rx.found, total: rx.total }) })), rx.el);
  const sub = h('div', 'panel-sub', { text: t('codex.discovered', { n: found, total }) });
  const tabBtn = (label: string, which: 'spells' | 'reactions') => {
    const b = h('button', `cx-tab${which === 'spells' ? ' on' : ''}`, { type: 'button', 'data-nav': '', text: label });
    b.addEventListener('click', () => showTab(which));
    return b;
  };
  const tabs = h('div', 'cx-tabs', null, tabBtn(t('react.tab.spells'), 'spells'), tabBtn(t('react.tab.reactions'), 'reactions'));
  const showTab = (which: 'spells' | 'reactions') => {
    spellBody.classList.toggle('hidden', which !== 'spells');
    rxBody.classList.toggle('hidden', which !== 'reactions');
    tabs.querySelectorAll('.cx-tab').forEach((b, i) => b.classList.toggle('on', (i === 0) === (which === 'spells')));
    sub.textContent = which === 'spells' ? t('codex.discovered', { n: found, total }) : t('react.codexSub', { n: rx.found, total: rx.total });
  };
  const spellBody = h('div', 'cx-body', null,
      h('div', 'cx-left', null,
        h('div', 'section-title', null, t('codex.base'), h('span', 'section-aside caption', { text: `→ ${t('codex.evolutions')} II · III` })), tree,
        h('div', 'section-title cx-gap', { text: t('codex.legendary') }), legend, progress, key),
      h('div', 'cx-mid', null, h('div', 'section-title', { text: t('codex.fusions') }), matrix),
      detail);
  const p = h('div', 'panel ornate cx-panel', null,
    h('div', 'panel-header', null,
      h('div', 'panel-title gold-text', { text: t('codex.spells') }),
      sub, tabs,
      h('div', 'divider')),
    spellBody, rxBody,
    h('div', 'panel-footer', null, backBtn(ctx)));
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx) };
};

function iconFor(id: string): string { return spellIcon(id); }

// ── Monster codex ────────────────────────────────────────────────────────────────────────
const FAMILIES: EnemyFamily[] = ['crystal', 'wisp', 'guardian', 'rift', 'construct', 'calamity'];
export const monsterCodexScreen: ScreenFactory = (ctx) => {
  const kills = saveStore.codex.enemies;
  const detail = h('div', 'cx-detail mx-detail plate ornate');
  let total = 0, found = 0;
  const show = (i: number) => {
    const d = ENEMY_TYPES[i];
    const k = kills[d.id] ?? 0;
    const knownE = k > 0;
    detail.replaceChildren();
    const weak = (Object.entries(d.elementMul) as Array<[ElementId, number]>).filter(([, m]) => m > 1);
    const res = (Object.entries(d.elementMul) as Array<[ElementId, number]>).filter(([, m]) => m < 1);
    const els = (list: Array<[ElementId, number]>, cls: string, ico: string) => h('div', `mx-els ${cls}`, null,
      ...(list.length ? list.map(([e]) => h('span', 'el-chip', { style: `--c:${elUi(e)}`, html: elementIcon(e) }, elementName(e), h('span', 'mx-mark', { html: ico })))
        : [h('span', 'caption', { text: '—' })]));
    detail.append(
      h('div', `mx-detail-sil${knownE ? '' : ' unknown'}`, { html: enemySilhouette(d.id) }),
      h('div', 'cx-detail-tier caption latin', { text: t(`family.${d.family}`) }),
      h('div', 'cx-detail-name display gold-text', { text: knownE ? enemyName(d.id) : '???' }),
      h('div', 'divider'),
      knownE ? h('div', 'mx-rows', null,
        ledger(t('codex.family'), h('span', 'ledger-v mx-fam', { html: `<span class="ico-inline">${familyIcon(d.family, { small: true })}</span>${t('family.' + d.family)}` })),
        ledger(t('codex.role'), h('span', 'ledger-v mx-fam', { html: `<span class="ico-inline">${roleIcon(d.role)}</span>${t('role.' + d.role)}` })),
        ledger('처치', fmtNum(k)),
        h('div', 'caption mx-sub', { text: t('codex.weak') }), els(weak, 'weak', uiIcon('weak')),
        h('div', 'caption mx-sub', { text: t('codex.resist') }), els(res, 'resist', uiIcon('resist')))
        : h('div', 'cx-detail-desc', { text: t('codex.monsterUnknown') }));
  };
  const cols = h('div', 'mx-families');
  let first: HTMLElement | null = null;
  for (const fam of FAMILIES) {
    const list = ENEMY_TYPES.filter((e) => e.family === fam);
    if (!list.length) continue;
    const grid = h('div', 'mx-grid');
    for (const d of list) {
      total++;
      const k = kills[d.id] ?? 0;
      if (k > 0) found++;
      const b = h('button', `mx-tile${k > 0 ? '' : ' unknown'}${d.role === 'boss' ? ' boss' : ''}`, { 'data-nav': '', type: 'button' },
        h('span', 'mx-tile-frame'),
        h('span', 'mx-tile-sil', { html: enemySilhouette(d.id) }),
        h('span', 'mx-tile-name', { text: k > 0 ? enemyName(d.id) : '???' }),
        k > 0 ? h('span', 'mx-tile-kills num', { text: fmtNum(k) }) : null);
      b.addEventListener('mouseenter', () => show(d.index));
      b.addEventListener('focus', () => show(d.index));
      if (!first) { first = b; b.setAttribute('data-autofocus', ''); show(d.index); }
      grid.append(b);
    }
    cols.append(h('div', 'mx-family', null,
      h('div', 'section-title', null, h('span', 'ico-inline', { html: familyIcon(fam, { small: true }) }), t(`family.${fam}`)), grid));
  }
  const p = h('div', 'panel ornate cx-panel mx-panel', null,
    h('div', 'panel-header', null, h('div', 'panel-title gold-text', { text: t('codex.monsters') }),
      h('div', 'panel-sub', { text: t('codex.discovered', { n: found, total }) }), h('div', 'divider')),
    h('div', 'cx-body mx-body', null, h('div', 'mx-scroll scroll', null, cols), detail),
    h('div', 'panel-footer', null, backBtn(ctx)));
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx) };
};

// ── Records ──────────────────────────────────────────────────────────────────────────────
export const recordsScreen: ScreenFactory = (ctx) => {
  const m = saveStore.meta;
  const stat = (label: string, v: string, svg: string) => h('div', 'rec-stat', null,
    h('span', 'rec-stat-ico', { html: svg }), h('div', 'rec-stat-v display', { text: v }), h('div', 'caption', { text: label }));
  const unlocks = h('div', 'rec-unlocks');
  const unlockedChars = new Set(m.unlockedCharacters);
  for (const id of Object.keys(CHARACTERS)) {
    const on = unlockedChars.has(id);
    unlocks.append(h('div', `rec-unlock${on ? ' on' : ''}`, null,
      h('span', 'rec-unlock-ico', { html: on ? uiIcon('check') : uiIcon('lock') }),
      h('span', 'caption', { text: t('unlock.char') }),
      h('span', 'rec-unlock-name', { text: characterName(id) }),
      !on ? h('span', 'caption rec-unlock-hint', { text: t(`char.unlockHint.${id}`) }) : null));
  }
  for (const d of [0, 1, 2]) {
    const on = m.unlockedDifficulties.includes(d);
    unlocks.append(h('div', `rec-unlock${on ? ' on' : ''}`, null,
      h('span', 'rec-unlock-ico', { html: on ? uiIcon('check') : uiIcon('lock') }),
      h('span', 'caption', { text: t('unlock.diff') }), h('span', 'rec-unlock-name', { text: t(`diff.${d}`) }),
      !on ? h('span', 'caption rec-unlock-hint', { text: t('diff.locked') }) : null));
  }
  const hist = h('div', 'rec-history');
  if (!m.history.length) hist.append(h('div', 'caption', { text: t('records.empty') }));
  for (const r of m.history.slice(0, 8)) {
    hist.append(h('div', `rec-run${r.victory ? ' win' : ''}`, null,
      h('span', 'rec-run-mark', { html: r.victory ? uiIcon('star') : uiIcon('skull') }),
      h('span', 'rec-run-seed', { text: r.seed }),
      h('span', 'caption', { text: characterName(r.characterId) }),
      h('span', 'caption', { text: t(`diff.${r.difficulty}`) }),
      h('span', 'num', { text: fmtTime(r.time) }),
      h('span', 'num caption', { text: `Lv.${r.level}` })));
  }
  const p = h('div', 'panel ornate rec-panel', null,
    h('div', 'panel-header', null, h('div', 'panel-title gold-text', { text: t('records.title') }), h('div', 'divider')),
    h('div', 'rec-stats', null,
      stat(t('records.runs'), String(m.runs), uiIcon('eye')),
      stat(t('records.wins'), String(m.wins), uiIcon('star')),
      stat(t('records.bestTime'), m.bestWinTime ? fmtTime(m.bestWinTime) : '—', uiIcon('timer')),
      stat(t('records.kills'), fmtNum(m.totalKills), uiIcon('kills')),
      stat(t('records.shards'), fmtNum(m.shards), uiIcon('shard'))),
    h('div', 'rec-body', null,
      h('div', 'rec-col', null, h('div', 'section-title', { text: t('records.unlocks') }), unlocks),
      h('div', 'rec-col', null, h('div', 'section-title', { text: t('records.history') }), hist)),
    h('div', 'panel-footer', null, backBtn(ctx)));
  (p.querySelector('.back-btn') as HTMLElement)?.setAttribute('data-autofocus', '');
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx) };
};

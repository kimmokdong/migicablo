import { touchDevice } from '../touch';
import { touchReport } from './touchResults';
import { spellTraits } from '../../data/spellTraits';
// Spell codex (base/evolution tree, fusion triangle), monster codex, records.
import { h, elUi, fmtNum, fmtTime } from '../dom';
import { t, spellName, enemyName, elementName, characterName, has } from '../../i18n/index';
import { saveStore } from '../saveStore';
import { ELEMENT_IDS, pairKey, type ElementId } from '../../data/elements';
import { BASE_SPELL_BY_ELEMENT, EVOLUTIONS, FUSIONS, SPELLS } from '../../data/spells';
import { ENEMY_TYPES } from '../../data/enemies';
import type { EnemyFamily } from '../../data/defs';
import { spellIcon, elementIcon, fusionIcon, evolutionIcon, uiIcon, enemySilhouette, familyIcon, roleIcon } from '../icons';
import { backBtn, escBack, ledger, navBtn } from './common';
import type { ScreenFactory } from './types';
import { reactionCodexView, installReactionTips } from '../reactionView';
import { constellation } from './constellation';
import { enemyPortraitUrl, spellPreviewUrl } from '../art';

type State = 'discovered' | 'hinted' | 'unknown';

export const spellCodexScreen: ScreenFactory = (ctx, params) => {
  const codex = saveStore.codex;
  const mastered = new Set(codex.mastered);
  const baseFor = (e: ElementId) => BASE_SPELL_BY_ELEMENT[e]!;
  const masteredEl = new Set(ELEMENT_IDS.filter((e) => mastered.has(baseFor(e))));
  const known = (id: string) => (codex.spells[id] ?? 0) >= 2;
  const seen = (id: string) => (codex.spells[id] ?? 0) >= 1;
  // 실제로 표시한 마법만 발견 현황과 전체 수에 집계한다.
  const bases: string[] = [], evolutions: string[] = [], fusions: string[] = [];

  const detail = h('div', 'cx-detail-content scroll');
  const plate = h('div', 'cx-detail cx-spell plate ornate', null, detail);
  const video = h('video', '', { loop: true, playsinline: true, 'aria-hidden': true });
  video.muted = true;
  const preview = h('div', 'cx-preview', null, video);
  const stop = () => {
    if (!video.hasAttribute('src')) return;
    video.pause();
    video.removeAttribute('src');
    video.load();
    preview.remove();
  };
  const showDetail = (id: string, state: State, hintEls: ElementId[] = []) => {
    const cat = SPELLS[id];
    stop();
    detail.replaceChildren();
    detail.scrollTop = 0;
    if (!cat) return;
    const els = cat.elements;
    const c1 = elUi(els[0]), c2 = elUi(els[1] ?? els[0]);
    const big = state === 'discovered' ? iconFor(id) : (hintEls.length === 2 && cat.tier === 3 ? fusionIcon(hintEls[0], hintEls[1]) : uiIcon('question'));
    let recipe = '';
    if (cat.tier === 0) recipe = elementName(els[0]);
    else if (cat.tier === 1) recipe = `${spellName(baseFor(els[0]))} Lv${SPELLS[baseFor(els[0])].maxLevel} →`;
    else if (cat.tier === 3) recipe = state === 'unknown' ? t('codex.hint') : els.map((e) => (state === 'discovered' || hintEls.includes(e) ? spellName(baseFor(e)) : '?')).join(' + ');
    const desc = has(`spell.${id}.desc`) ? t(`spell.${id}.desc`) : has(`spell.${id}.lv1`) ? t(`spell.${id}.lv1`) : '';
    detail.append(
      h('div', `cx-detail-ico ${state}`, { style: `--c:${c1};--c2:${c2}`, html: big }),
      h('div', 'cx-detail-tier caption latin', { text: t(`codex.tier.${cat.tier}`) }),
      state === 'discovered' ? h('div', 'trait-list', { text: spellTraits(id).join(' · ') }) : '',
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
    const url = state === 'discovered' && spellPreviewUrl(id);
    if (url) {
      plate.append(preview);
      video.src = url;
      void video.play().catch(() => {});
    }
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
    const base = baseFor(e);
    const evo = EVOLUTIONS.find(({ from }) => from === base)!.to;
    bases.push(base);
    evolutions.push(evo);
    const bs: State = known(base) ? 'discovered' : seen(base) ? 'hinted' : 'unknown';
    const es: State = known(evo) ? 'discovered' : mastered.has(base) ? 'hinted' : 'unknown';
    tree.append(h('div', 'cx-col', { style: `--c:${elUi(e)}` },
      h('span', 'cx-col-head', { html: elementIcon(e), title: elementName(e) }),
      cell(base, bs, bs === 'unknown' ? elementIcon(e) : bs === 'hinted' ? spellIcon(base, { svg: true }) : spellIcon(base), 'base', [e], [], bs === 'discovered' ? spellName(base) : '???'),
      h('span', 'cx-link'),
      cell(evo, es, es === 'discovered' ? spellIcon(evo) : evolutionIcon(e, 1), 'evo', [e], [], es === 'discovered' ? spellName(evo) : '???')));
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
      const id = FUSIONS[pairKey(ej, ei)].result;
      fusions.push(id);
      const hint = [ej, ei].filter((e) => masteredEl.has(e));
      const st: State = known(id) ? 'discovered' : hint.length ? 'hinted' : 'unknown';
      // discovered: the same painted icon as HUD slots / cards (spellIcon falls back to the element-pair glyph without art)
      const svg = st === 'discovered' ? spellIcon(id) : st === 'hinted' ? `<span class="cx-q">?</span>` : '';
      matrix.append(cell(id, st, svg, 'fuse', [ej, ei], hint));
    });
  });

  const listed = [...bases, ...evolutions, ...fusions];
  const total = listed.length, found = listed.filter(known).length;
  const firstBase = bases[0];
  showDetail(firstBase, known(firstBase) ? 'discovered' : 'unknown');
  (tree.querySelector('.cx-cell') as HTMLElement)?.setAttribute('data-autofocus', '');

  const prog = (label: string, ids: string[]) => {
    const n = ids.filter(known).length;
    return h('div', 'cx-prog', null, h('span', 'cx-prog-l', { text: label }),
      h('span', 'cx-prog-bar', null, h('span', 'cx-prog-fill', { style: `transform:scaleX(${(n / ids.length).toFixed(3)})` })),
      h('span', 'cx-prog-v num', { text: `${n} / ${ids.length}` }));
  };
  const progress = h('div', 'cx-progress', null,
    h('div', 'section-title cx-gap', { text: t('codex.progress') }),
    prog(t('codex.tier.0'), bases),
    prog(t('codex.tier.1'), evolutions),
    prog(t('codex.tier.3'), fusions));
  const key = h('div', 'cx-key', null,
    h('span', 'cx-key-i discovered', null, h('i'), t('codex.legend.discovered')),
    h('span', 'cx-key-i hinted', null, h('i'), t('codex.legend.hinted')),
    h('span', 'cx-key-i unknown', null, h('i'), t('codex.legend.unknown')));

  // tabs: 마법 (the tree / fusions below) · 원소 반응 (recipe → result, discovered in any run)
  installReactionTips();
  const rx = reactionCodexView(codex.reactions ?? {});
  const rxBody = h('div', 'cx-body rx-body hidden', null, rx.el);
  const sub = h('div', 'panel-sub', { text: t('codex.discovered', { n: found, total }) });
  const orbit = constellation((id,els)=>showDetail(id,known(id)?'discovered':'hinted',els),()=>ctx.sound('confirm'));
  type Tab = 'spells' | 'reactions' | 'stars';
  const tabBtn = (label: string, which: Tab) => {
    const b = h('button', `cx-tab${which === 'spells' ? ' on' : ''}`, { type: 'button', 'data-nav': '', text: label });
    b.addEventListener('click', () => showTab(which));
    return b;
  };
  const tabs = h('div', 'cx-tabs', null, tabBtn(t('react.tab.spells'), 'spells'), tabBtn(t('react.tab.reactions'), 'reactions'), tabBtn('기억의 별자리', 'stars'));
  const showTab = (which: Tab) => {
    spellBody.classList.toggle('hidden', which === 'reactions');
    catalog.classList.toggle('hidden', which === 'stars');
    orbit.el.classList.toggle('hidden', which !== 'stars');
    if (which === 'stars') orbit.open();
    if (which === 'spells') showDetail(firstBase, known(firstBase) ? 'discovered' : 'unknown');
    rxBody.classList.toggle('hidden', which !== 'reactions');
    if (which === 'reactions') video.pause();
    else if (video.hasAttribute('src')) void video.play().catch(() => {});
    tabs.querySelectorAll('.cx-tab').forEach((b, i) => b.classList.toggle('on', ['spells','reactions','stars'][i] === which));
    sub.textContent = which !== 'reactions' ? t('codex.discovered', { n: found, total }) : t('react.codexSub', { n: rx.found, total: rx.total });
  };
  const spellBody = h('div', 'cx-body', null,
    h('div', 'cx-catalog scroll', null,
      h('div', 'cx-left', null,
        h('div', 'section-title', { text: `${t('codex.base')} → ${t('codex.tier.1')}` }), tree, progress, key),
      h('div', 'cx-mid', null, h('div', 'section-title', { text: `${t('codex.tier.3')} — ${fusions.length}` }), matrix)),
    plate);
  const catalog = spellBody.firstElementChild!;
  orbit.el.classList.add('hidden');
  spellBody.insertBefore(orbit.el,plate);
  const p = h('div', 'panel ornate cx-panel', null,
    h('div', 'panel-header', null,
      h('div', 'panel-title gold-text', { text: t('codex.spells') }),
      sub, tabs,
      h('div', 'divider')),
    spellBody, rxBody,
    h('div', 'panel-footer', null, backBtn(ctx)));
  if (params?.tab === 'reactions' || params?.tab === 'stars') {
    showTab(params.tab);
    tree.querySelector('[data-autofocus]')?.removeAttribute('data-autofocus');
    tabs.querySelector('.on')?.setAttribute('data-autofocus', '');
  }
  const el = h('div', 'screen center', null, h('div', 'backdrop'), p);
  return { el, onKey: escBack(ctx), dispose: stop };
};

function iconFor(id: string): string { return spellIcon(id); }

// ── Monster codex ────────────────────────────────────────────────────────────────────────
const FAMILIES: EnemyFamily[] = ['crystal', 'wisp', 'guardian', 'rift', 'construct', 'calamity', 'collapse'];
function monsterPortrait(id: string, cls: string): HTMLElement {
  const frame = h('span', cls, { 'aria-hidden': true });
  const fallback = () => { frame.innerHTML = enemySilhouette(id); };
  const src = enemyPortraitUrl(id);
  if (src) frame.append(h('img', '', { alt: '', draggable: 'false', onerror: fallback, src }));
  else fallback();
  return frame;
}

export const monsterCodexScreen: ScreenFactory = (ctx) => {
  const kills = saveStore.codex.enemies;
  const detail = h('div', 'cx-detail-content scroll');
  let total = 0, found = 0;
  let selected: HTMLButtonElement | undefined;
  const show = (i: number, button: HTMLButtonElement) => {
    if (button === selected) return;
    selected?.removeAttribute('aria-current');
    selected = button;
    selected.setAttribute('aria-current', 'true');
    const d = ENEMY_TYPES[i];
    const k = kills[d.id] ?? 0;
    const knownE = k > 0;
    detail.replaceChildren();
    detail.scrollTop = 0;
    const weak = (Object.entries(d.elementMul) as Array<[ElementId, number]>).filter(([, m]) => m > 1);
    const res = (Object.entries(d.elementMul) as Array<[ElementId, number]>).filter(([, m]) => m < 1);
    const els = (list: Array<[ElementId, number]>, cls: string, ico: string) => h('div', `mx-els ${cls}`, null,
      ...(list.length ? list.map(([e]) => h('span', 'el-chip', { style: `--c:${elUi(e)}`, html: elementIcon(e) }, elementName(e), h('span', 'mx-mark', { html: ico })))
        : [h('span', 'caption', { text: '—' })]));
    detail.append(
      monsterPortrait(d.id, `mx-detail-sil${knownE ? '' : ' unknown'}`),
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
        monsterPortrait(d.id, 'mx-tile-sil'),
        h('span', 'mx-tile-name', { text: k > 0 ? enemyName(d.id) : '???' }),
        k > 0 ? h('span', 'mx-tile-kills num', { text: fmtNum(k) }) : null);
      const select = () => show(d.index, b);
      b.addEventListener('mouseenter', select);
      b.addEventListener('focus', select);
      b.addEventListener('click', select);
      if (!selected) { b.setAttribute('data-autofocus', ''); select(); }
      grid.append(b);
    }
    cols.append(h('div', 'mx-family', null,
      h('div', 'section-title', null, h('span', 'ico-inline', { html: familyIcon(fam, { small: true }) }), t(`family.${fam}`)), grid));
  }
  const p = h('div', 'panel ornate cx-panel mx-panel', null,
    h('div', 'panel-header', null, h('div', 'panel-title gold-text', { text: t('codex.monsters') }),
      h('div', 'panel-sub', { text: t('codex.discovered', { n: found, total }) }), h('div', 'divider')),
    h('div', 'cx-body mx-body', null, h('div', 'mx-scroll scroll', null, cols),
      h('div', 'cx-detail mx-detail plate ornate', null, detail)),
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
  for (const d of [0, 1, 2]) {
    const on = m.unlockedDifficulties.includes(d);
    unlocks.append(h('div', `rec-unlock${on ? ' on' : ''}`, null,
      h('span', 'rec-unlock-ico', { html: on ? uiIcon('check') : uiIcon('lock') }),
      h('span', 'caption', { text: t('unlock.diff') }), h('span', 'rec-unlock-name', { text: t(`diff.${d}`) }),
      !on ? h('span', 'caption rec-unlock-hint', { text: t(d === 1 ? 'diff.trialLocked' : 'diff.locked') }) : null));
  }
  const hist = h('div', 'rec-history');
  if (!m.history.length && !touchDevice) hist.append(h('div', 'caption', { text: t('records.empty') }));
  for (const r of m.history.slice(0, 8)) {
    hist.append(h('div', `rec-run${r.victory ? ' win' : ''}`, null,
      h('span', 'rec-run-mark', { html: r.victory ? uiIcon('star') : uiIcon('skull') }),
      h('span', 'rec-run-seed', { text: r.seed }),
      h('span', 'caption', { text: characterName(r.characterId) }),
      h('span', 'caption', { text: t(`diff.${r.difficulty}`) }),
      h('span', 'num', { text: fmtTime(r.time) }),
      h('span', 'num caption', { text: `Lv.${r.level}` })));
  }
  const heading = h('div', 'panel-title gold-text', { text: t('records.title') });
  const stats = h('div', 'rec-stats', null,
      stat(t('records.runs'), String(m.runs), uiIcon('eye')),
      stat(t('records.wins'), String(m.wins), uiIcon('star')),
      stat(t('records.bestTime'), m.bestWinTime ? fmtTime(m.bestWinTime) : '—', uiIcon('timer')),
      stat(t('records.kills'), fmtNum(m.totalKills), uiIcon('kills')),
      stat('승률', m.runs ? Math.round(m.wins / m.runs * 100) + '%' : '—', uiIcon('seal')));
  const back = backBtn(ctx);
  back.setAttribute('data-autofocus', '');
  const ranks = navBtn('명예의 전당', () => ctx.nav.show('rankings', undefined, true), 'btn btn-primary');
  const el = h('div', 'screen center', null, h('div', 'backdrop'));
  if (touchDevice) {
    return touchReport(ctx, el, h('div','panel-header',null,heading,stats), h('div','end-btns',null,back,ranks), [
      { title:t('records.history'), rows:hist.children, minWidth:510, note:'최근 모험 · ' + hist.childElementCount + '회' },
      { title:t('records.unlocks'), rows:unlocks.children, minWidth:440, note:'난이도 해금 조건' },
    ], true);
  }
  const p = h('div', 'panel ornate rec-panel', null,
    h('div', 'panel-header', null, heading, h('div', 'divider')), stats,
    h('div', 'rec-body scroll', null,
      h('div', 'rec-col', null, h('div', 'section-title', { text: t('records.unlocks') }), unlocks),
      h('div', 'rec-col', null, h('div', 'section-title', { text: t('records.history') }), hist)),
    h('div', 'panel-footer', null, back, ranks));
  el.append(p);
  return { el, onKey: escBack(ctx) };
};

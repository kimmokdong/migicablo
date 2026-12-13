// Game over, victory and the results / build-analysis screen.
import { h, elUi, fmtNum, fmtTime } from '../dom';
import { t, spellName, relicName, anyName, has, characterName } from '../../i18n/index';
import { SPELLS } from '../../data/spells/index';
import { RELICS } from '../../data/relics';
import { spellIcon, relicIcon, passiveIcon, uiIcon, familyIcon } from '../icons';
import { catalogEntry } from '../catalog';
import { navBtn } from './common';
import { saveStore } from '../saveStore';
import { reactionResultLine } from '../reactionView';
import type { ScreenFactory, ScreenCtx, EndInfo } from './types';
import type { ElementId } from '../../data/elements';

function spellEls(id: string): ElementId[] {
  return SPELLS[id]?.elements ?? catalogEntry(id)?.elements ?? ['light'];
}

function endButtons(ctx: ScreenCtx, end: EndInfo, withResults: boolean): HTMLElement {
  return h('div', 'end-btns', null,
    withResults ? navBtn(t('end.results'), () => { ctx.sound('confirm'); ctx.nav.show('results', undefined, true); }, 'btn btn-primary', { 'data-autofocus': '' }) : null,
    navBtn(t('end.retry'), () => { ctx.sound('confirm'); ctx.hooks.onRetrySameSeed?.(end.seed); }, withResults ? 'btn' : 'btn btn-primary', withResults ? undefined : { 'data-autofocus': '' }),
    navBtn(t('end.newWorld'), () => { ctx.sound('confirm'); ctx.hooks.onNewWorld?.(); }),
    navBtn(t('menu.research'), () => { ctx.sound('confirm'); ctx.nav.show('research', undefined, true); }),
    navBtn(t('end.title'), () => { ctx.sound('back'); ctx.hooks.onQuitToTitle?.(); }));
}

function endScreen(victory: boolean): ScreenFactory {
  return (ctx) => {
    const end = ctx.getEnd();
    const el = h('div', `screen center end-screen ${victory ? 'victory' : 'defeat'}`, null, h('div', 'end-backdrop'));
    const s = end?.stats;
    const stat = (label: string, v: string) => h('div', 'end-stat', null, h('div', 'end-stat-v display', { text: v }), h('div', 'caption', { text: label }));
    const sep = () => h('span', 'end-stat-sep');
    const col = h('div', 'end-col rise', null,
      h('div', 'end-kicker latin', { text: victory ? 'World Restored' : 'Echo Fades' }),
      h('div', 'end-headline display', { text: t(victory ? 'end.victory' : 'end.defeat') }),
      h('div', 'end-sub', { text: t(victory ? 'end.victory.sub' : 'end.defeat.sub') }),
      h('div', 'divider end-divider'),
      s ? h('div', 'end-stats', null,
        stat(t('end.time'), fmtTime(s.time)), sep(),
        stat(t('end.level'), String(s.level)), sep(),
        stat(t('end.kills'), fmtNum(s.kills)), sep(),
        stat(t('end.seals'), `${s.sealsActivated}`), sep(),
        stat(t('end.explored'), `${Math.round(s.exploredPct * (s.exploredPct <= 1 ? 100 : 1))}%`)) : null,
      end ? h('div', 'end-shards', null, h('span', 'ico-inline', { html: uiIcon('shard') }), h('span', 'caption', { text: t('end.shardsEarned') }), h('b', 'num', { text: `+${end.shardsEarned}` })) : null,
      h('div', 'end-unlocks scroll', null, end?.unlocked?.length ? h('div', 'gold-text', { text: '새로 해금 · ' + end.unlocked.map(key =>
        key.startsWith('character.') ? characterName(key.slice(10)) : t(key)).join(' / ') }) : null),
      end ? endButtons(ctx, end, true) : null);
    el.append(col);
    return { el, onKey(e) {
      if (e.key !== 'Escape') return false;
      if (!e.repeat) ctx.hooks.onQuitToTitle?.();
      return true;
    } };
  };
}
export const gameoverScreen = endScreen(false);
export const victoryScreen = endScreen(true);

// ── Results ──────────────────────────────────────────────────────────────────────────────
export const resultsScreen: ScreenFactory = (ctx) => {
  const end = ctx.getEnd();
  const el = h('div', 'screen center', null, h('div', 'backdrop'));
  if (!end) return { el };
  const s = end.stats;

  // Damage per spell
  const dmg = Object.entries(s.damageBySpell).sort((a, b) => b[1] - a[1]);
  const total = dmg.reduce((a, [, v]) => a + v, 0) || 1;
  const max = dmg[0]?.[1] || 1;
  const dmgList = h('div', 'res-dmg');
  for (const [id, v] of dmg.slice(0, 8)) {
    const els = spellEls(id);
    dmgList.append(h('div', 'res-dmg-row', { style: `--c:${elUi(els[0])};--c2:${elUi(els[1] ?? els[0])}` },
      h('span', 'res-dmg-ico', { html: spellIcon(id) }),
      h('div', 'res-dmg-main', null,
        h('div', 'res-dmg-top', null, h('span', 'res-dmg-name', { text: spellName(id) }),
          h('span', 'num res-dmg-v', { text: fmtNum(v) }), h('span', 'num caption res-dmg-pct', { text: `${Math.round((v / total) * 100)}%` })),
        h('span', 'res-dmg-bar', null, h('span', 'res-dmg-fill', { style: `transform:scaleX(${(v / max).toFixed(3)})` })))));
  }

  // Timeline
  // level-ups (spell / passive) would crowd the line; the milestones stay
  const tl = s.timeline.filter((e) => e.type !== 'level' && e.type !== 'spellLevel' && e.type !== 'passiveLevel');
  const span = Math.max(s.time, 60);
  const axis = h('div', 'res-axis');
  for (let m = 0; m * 60 <= span - span * 0.06; m += 5) axis.append(h('span', 'res-tick', { style: `left:${((m * 60) / span) * 100}%` }, h('span', 'caption', { text: `${m}:00` })));
  // labels go to the upper / lower lane with room; one that would overlap both lanes keeps only its diamond (+ tooltip)
  const GAP = 9.5;   // % of the axis one label card needs
  const laneEnd = { up: -100, down: -100 };
  tl.forEach((e) => {
    const x = (e.time / span) * 100;
    const lane: 'up' | 'down' | null = x - laneEnd.up >= GAP && laneEnd.up <= laneEnd.down ? 'up' : x - laneEnd.down >= GAP ? 'down' : x - laneEnd.up >= GAP ? 'up' : null;
    if (lane) laneEnd[lane] = x;
    const els = SPELLS[e.id]?.elements ?? catalogEntry(e.id)?.elements;
    const c = els ? elUi(els[0]) : 'var(--gold-hi)';
    const ico = e.type === 'seal' ? uiIcon('seal') : e.type === 'relic' ? relicIcon(e.id) : e.type === 'passive' ? passiveIcon(e.id) : spellIcon(e.id);
    const label = `${has(`results.timeline.${e.type}`) ? t(`results.timeline.${e.type}`) : e.type}`;
    const name = e.type === 'seal' ? t('poi.seal') : anyName(e.id);
    axis.append(h('div', `res-mark ${e.type} ${lane ?? 'up compact'}`, { style: `left:${x}%;--c:${c}`, title: `${fmtTime(e.time)} · ${label} · ${name}` },
      h('span', 'res-mark-dia'),
      lane === null ? null : h('span', 'res-mark-card', null,
        h('span', 'res-mark-ico', { html: ico }),
        h('span', 'res-mark-text', null, h('span', 'caption', { text: `${fmtTime(e.time)} · ${label}` }), h('span', 'res-mark-name', { text: name })))));
  });
  axis.append(h('span', 'res-axis-end', { style: 'left:100%' }, h('span', 'caption', { text: fmtTime(s.time) })));

  const counts = (obj: Record<string, number>, prefix: string) => {
    const list = h('div', 'res-counts');
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    if (!entries.length) list.append(h('span', 'caption', { text: '—' }));
    for (const [k, v] of entries.slice(0, 8)) {
      let label = has(`${prefix}.${k}`) ? t(`${prefix}.${k}`) : k;
      if (prefix === 'reaction') label = label.replace(/!$/, '');
      list.append(h('div', 'ledger', null, h('span', 'ledger-l', { text: label }), h('span', 'ledger-dots'), h('span', 'ledger-v num', { text: fmtNum(v) })));
    }
    return list;
  };
  const fams = h('div', 'res-fams');
  const famEntries = Object.entries(s.killsByFamily).sort((a, b) => b[1] - a[1]);
  const famMax = famEntries[0]?.[1] || 1;
  for (const [f, v] of famEntries) {
    fams.append(h('div', 'res-fam', null, h('span', 'res-fam-ico', { html: familyIcon(f, { small: true }) }),
      h('div', 'res-dmg-main', null,
        h('div', 'res-dmg-top', null, h('span', 'res-dmg-name', { text: t(`family.${f}`) }), h('span', 'num res-dmg-v', { text: fmtNum(v) })),
        h('span', 'res-dmg-bar fam', null, h('span', 'res-dmg-fill', { style: `transform:scaleX(${(v / famMax).toFixed(3)})` })))));
  }
  const relics = h('div', 'res-relics');
  if (!end.player.relics.length) relics.append(h('span', 'caption', { text: t('pause.noRelics') }));
  for (const r of end.player.relics) relics.append(h('span', `res-relic r${RELICS[r.id]?.rarity ?? 0}`, { title: relicName(r.id) },
    h('span', 'res-relic-ico', { html: relicIcon(r.id) }), h('span', 'res-relic-name', { text: relicName(r.id) })));

  const copyBtn = navBtn('', () => {
    const done = () => { copyBtn.lastChild!.textContent = t('common.copied'); setTimeout(() => (copyBtn.lastChild!.textContent = t('common.copy')), 1400); };
    const fallback = () => {
      const ta = document.createElement('textarea'); ta.value = end.seed; ta.style.cssText = 'position:fixed;opacity:0';
      document.body.append(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove(); done();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(end.seed).then(done, fallback); else fallback();
  }, 'btn btn-s res-copy');
  copyBtn.innerHTML = `<span class="ico-inline">${uiIcon('copy')}</span><span>${t('common.copy')}</span>`;

  const cal = end.world.calamity;
  const summary = h('div', 'res-summary', null,
    h('div', 'res-sum', null, h('span', 'res-sum-v display', { text: fmtTime(s.time) }), h('span', 'caption', { text: t('end.time') })),
    h('div', 'res-sum', null, h('span', 'res-sum-v display', { text: `${s.level}` }), h('span', 'caption', { text: t('end.level') })),
    h('div', 'res-sum', null, h('span', 'res-sum-v display', { text: fmtNum(s.kills) }), h('span', 'caption', { text: t('end.kills') })),
    h('div', 'res-sum', null, h('span', 'res-sum-v display', { text: `${s.sealsActivated}/5` }), h('span', 'caption', { text: t('end.seals') })),
    h('div', 'res-sum', null, h('span', 'res-sum-v display', { text: `${Math.round(s.exploredPct * (s.exploredPct <= 1 ? 100 : 1))}%` }), h('span', 'caption', { text: t('end.explored') })),
    h('div', 'res-sum wide', null, h('span', 'res-sum-v display small', { text: t(`calamity.${cal.type}`) }),
      h('span', 'caption', { text: `${t('results.calamity')} · ${end.victory ? t('end.victory') : t('end.defeat')}` })));

  const p = h('div', 'panel ornate res-panel', null,
    h('div', 'panel-header res-head', null,
      h('div', 'caption latin', { text: end.victory ? 'World Restored' : 'Echo Fades' }),
      h('div', 'panel-title gold-text', { text: t('results.title') }),
      h('div', 'res-seed', null, h('span', 'caption', { text: t('results.seed') }), h('span', 'res-seed-v', { text: end.seed }), copyBtn),
      h('div', 'divider')),
    summary,
    h('div', 'res-timeline', null, h('div', 'section-title', { text: t('results.timeline') }), axis),
    h('div', 'res-body scroll', null,
      h('div', 'res-col', null, h('div', 'section-title', { text: t('results.damage') }), dmgList),
      h('div', 'res-col', null,
        h('div', 'section-title', { text: t('results.reactions') }), counts(s.reactionCounts, 'reaction'),
        h('div', 'res-react-line caption', { text: reactionResultLine(s.reactionCounts, saveStore.codex.reactions ?? {}) }),
        h('div', 'section-title res-gap', { text: t('results.statuses') }), counts(s.statusCounts, 'status')),
      h('div', 'res-col', null,
        h('div', 'section-title', { text: t('results.families') }), fams,
        h('div', 'section-title res-gap', { text: t('results.relics') }), relics)),
    h('div', 'panel-footer', null, endButtons(ctx, end, false)));
  el.append(p);
  return { el, onKey: (e) => { if (e.key === 'Escape') { ctx.nav.back(); return true; } return false; } };
};

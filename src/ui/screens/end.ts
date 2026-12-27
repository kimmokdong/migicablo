import { STRIKE_TIPS, PATTERN_TIPS } from '../../data/calamities';
// Game over, victory and the results / build-analysis screen.
import { h, elUi, fmtNum, fmtTime } from '../dom';
import { t, enemyName, relicName, anyName, has, characterName } from '../../i18n/index';
import { SPELLS } from '../../data/spells/index';
import { RELICS } from '../../data/relics';
import { spellIcon, roleIcon, relicIcon, passiveIcon, uiIcon, familyIcon } from '../icons';
import { catalogEntry } from '../catalog';
import { navBtn, pagedSection } from './common';
import { touchDevice } from '../touch';
import { touchReport } from './touchResults';
import { setTip } from '../tooltip';
import { breakdown, damageBar, damageLegend, damageTip, leadingReaction, damageSources, sourceName, sourceIcon } from '../damageView';
import { saveStore } from '../saveStore';
import { journeyEnabled, learned, remember } from '../journey';
import { rankSummary } from './rankings';
import { reactionResultLine } from '../reactionView';
import type { ScreenFactory, ScreenCtx, EndInfo } from './types';
import type { ElementId } from '../../data/elements';

function deathLine(end: EndInfo): string {
  const hit = end.stats.fatalHit;
  if (!hit) return '';
  const enemy = enemyName(hit.source);
  const name = hit.source==='shatteredGuardian' && end.world?.calamity ? t('calamity.'+end.world.calamity.type) : enemy === hit.source ? (hit.kind === 'boss' ? '재앙' : '전장') : enemy;
  const attacks: Record<string,string> = { contact:'접촉', projectile:'투사체', zone:'범위 공격', boss:'재앙의 공격',
    sweepBeam:'회전 광선', fragmentFall:'파편 낙하', ringShock:'고리 충격파', enemyBeam:'광선', telegraphLine:'직선 공격',
    telegraphCircle:'범위 공격', enemyBolt:'마력탄', bossReflect:'수정 반격', bossAfter:'잔상 폭발', bossDash:'돌진', bossBlink:'차원 도약', bossPull:'붕괴의 인력', bossEcho:'잔상 광선' };
  return `마지막 피격 · ${name} · ${(STRIKE_TIPS[hit.attack] ?? PATTERN_TIPS[hit.attack])?.split(' · ')[0] ?? attacks[hit.attack] ?? attacks[hit.kind] ?? '공격'} · ${Math.ceil(hit.damage)} 피해`;
}

function spellEls(id: string): ElementId[] {
  return SPELLS[id]?.elements ?? catalogEntry(id)?.elements ?? ['light'];
}

function endButtons(ctx: ScreenCtx, end: EndInfo, withResults: boolean): HTMLElement {
  const finale = end.victory && end.world.calamity.type==='echoCore';
  return h('div', 'end-btns', null,
    finale ? navBtn('빛을 잇는다', () => ctx.nav.show('chronicle',{ending:true},true),'btn btn-primary',{'data-autofocus':''}) : null,
    withResults ? navBtn(t('end.results'), () => { ctx.sound('confirm'); ctx.nav.show('results', undefined, true); }, finale ? 'btn' : 'btn btn-primary', finale ? undefined : { 'data-autofocus': '' }) : null,
    navBtn(t('end.retry'), () => { ctx.sound('confirm'); ctx.hooks.onRetrySameSeed?.(end.seed); }, withResults ? 'btn' : 'btn btn-primary', withResults ? undefined : { 'data-autofocus': '' }),
    navBtn(t('end.newWorld'), () => { ctx.sound('confirm'); ctx.hooks.onNewWorld?.(); }),
    navBtn(t('menu.research'), () => { ctx.sound('confirm'); ctx.nav.show('research', undefined, true); }),
    navBtn(t('end.title'), () => { ctx.sound('back'); ctx.hooks.onQuitToTitle?.(); }));
}

function endScreen(victory: boolean): ScreenFactory {
  return (ctx) => {
    const end = ctx.getEnd();
    const firstDefeat = end && !victory && journeyEnabled() && learned('start') && !learned('defeat');
    const finale = victory && end?.world.calamity.type==='echoCore';
    if (end && !victory && learned('start')) remember('defeat');
    const el = h('div', `screen center end-screen ${victory ? 'victory' : 'defeat'}`, null, h('div', 'end-backdrop'));
    const s = end?.stats;
    const ranking = victory && end && !finale ? rankSummary(ctx,end) : null;
    const stat = (label: string, v: string) => h('div', 'end-stat', null, h('div', 'end-stat-v display', { text: v }), h('div', 'caption', { text: label }));
    const sep = () => h('span', 'end-stat-sep');
    const heading = [
      h('div', 'end-kicker latin', { text: victory ? 'World Restored' : 'Echo Fades' }),
      h('div', 'end-headline display', { text: finale ? '균열의 중심' : t(victory ? 'end.victory' : 'end.defeat') })];
    const message = [
      h('div', 'end-sub', { text: finale ? '잔향이 멎었다. 정령이 마지막 빛을 모으기 시작한다.' : firstDefeat
        ? '괜찮아? …수정이 널 다시 불러왔어. 마법은 흩어졌지만 기억은 남았어. 파편도 그대로야.' : t(victory ? 'end.victory.sub' : 'end.defeat.sub') }),
      end && !victory && deathLine(end) ? h('div','death-line',{text: deathLine(end)}) : null];
    const rewards = [
      end ? h('div', 'end-shards', null, h('span', 'ico-inline', { html: uiIcon('shard') }), h('span', 'caption', { text: t('end.shardsEarned') }), h('b', 'num', { text: `+${end.shardsEarned}` })) : null,
      end?.rewardSummary ? h('div','caption reward-line',{text:end.rewardSummary}) : null,
      h('div', touchDevice ? 'end-unlocks' : 'end-unlocks scroll', null, end?.unlocked?.length ? h('div', 'gold-text', { text: '새로 해금 · ' + end.unlocked.map(key =>
        key.startsWith('character.') ? characterName(key.slice(10)) : t(key)).join(' / ') }) : null)];
    const col = h('div', 'end-col rise', null,
      ...(touchDevice ? [h('header','end-intro',null,h('div',null,null,...heading),h('div',null,null,...message))] : [...heading,...message]),
      h('div', 'divider end-divider'),
      s ? h('div', 'end-stats', null,
        stat(t('end.time'), fmtTime(s.time)), sep(),
        stat(t('end.level'), String(s.level)), sep(),
        stat(t('end.kills'), fmtNum(s.kills)), sep(),
        stat(t('end.seals'), `${s.sealsActivated}`), sep(),
        stat(t('end.explored'), `${Math.round(s.exploredPct * (s.exploredPct <= 1 ? 100 : 1))}%`)) : null,
      ...(touchDevice ? [h('div','end-rewards',null,...rewards)] : rewards),
      ranking?.el, end ? endButtons(ctx, end, true) : null);
    el.append(col);
    return { el, dispose: ranking?.dispose, onKey(e) {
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
  const dmg = damageSources(s);
  const total = dmg.reduce((a, [, v]) => a + v, 0) || 1;
  const max = dmg[0]?.[1] || 1;
  const dmgList = h('div', 'res-dmg');
  for (const [id, v] of dmg) {
    const els = spellEls(id), d = breakdown(s, id);
    const row = h('div', 'res-dmg-row', { 'data-nav': '', tabindex: '0', style: `--c:${elUi(els[0])};--c2:${elUi(els[1] ?? els[0])}` },
      h('span', 'res-dmg-ico', { html: sourceIcon(id) }),
      h('div', 'res-dmg-main', null,
        h('div', 'res-dmg-top', null, h('span', 'res-dmg-name', { text: sourceName(id) }),
          id !== 'world' ? h('span','dmg-leading',{text:leadingReaction(s,id)}) : null,
          id !== 'world' ? h('span', 'dmg-ratio num', { text: `반응 ${d.percent}%` }) : null,
          h('span', 'num res-dmg-v', { text: fmtNum(v) }), h('span', 'num caption res-dmg-pct', { text: `${Math.round((v / total) * 100)}%` })),
        damageBar(d, max)));
    dmgList.append(setTip(row, () => damageTip(s, id, d)));
  }
  if (!dmg.length) dmgList.append(h('span', 'caption', { text: '기록된 피해가 없습니다.' }));

  // Timeline
  // level-ups (spell / passive) would crowd the line; the milestones stay
  const tl = s.timeline.filter((e) => e.type !== 'level' && e.type !== 'spellLevel' && e.type !== 'passiveLevel');
  const span = Math.max(s.time, 60);
  const axis = h('div', 'res-axis');
  if (!touchDevice) {
    for (let m = 0; m * 60 <= span - span * 0.06; m += 5) axis.append(h('span', 'res-tick', { style: `left:${((m * 60) / span) * 100}%` }, h('span', 'caption', { text: `${m}:00` })));
  }
  // labels go to the upper / lower lane with room; one that would overlap both lanes keeps only its diamond (+ tooltip)
  const GAP = 9.5;   // % of the axis one label card needs
  const laneEnd = { up: -100, down: -100 };
  tl.forEach((e) => {
    const x = Math.min(100, (e.time / span) * 100);
    const lane: 'up' | 'down' | null = x > 89 ? null : x - laneEnd.up >= GAP && laneEnd.up <= laneEnd.down ? 'up' : x - laneEnd.down >= GAP ? 'down' : x - laneEnd.up >= GAP ? 'up' : null;
    if (lane) laneEnd[lane] = x;
    const els = SPELLS[e.id]?.elements ?? catalogEntry(e.id)?.elements;
    const c = els ? elUi(els[0]) : 'var(--gold-hi)';
    const boss = e.type === 'boss' || e.type === 'bossDefeated';
    const ico = boss ? roleIcon('boss') : e.type === 'seal' ? uiIcon('seal') : e.type === 'relic' ? relicIcon(e.id) : e.type === 'passive' ? passiveIcon(e.id) : spellIcon(e.id);
    const label = `${has(`results.timeline.${e.type}`) ? t(`results.timeline.${e.type}`) : e.type}`;
    const name = boss ? t('calamity.' + (e.id || 'shatteredGuardian')) : e.type === 'seal' ? t('poi.seal') : anyName(e.id);
    if (touchDevice) {
      // 터치 환경에서는 겹친 이정표도 시간과 이름을 읽을 수 있게 목록으로 보여 준다.
      axis.append(h('div', 'tr-event', null, h('span', 'num', null, fmtTime(e.time)),
        h('span', 'res-mark-ico', { html: ico }), h('span', null, null, label), h('b', null, null, name)));
      return;
    }
    axis.append(h('div', `res-mark ${e.type} ${lane ?? 'up compact'}`, { style: `left:${x}%;--c:${c}`, title: `${fmtTime(e.time)} · ${label} · ${name}` },
      h('span', 'res-mark-dia'),
      lane === null ? null : h('span', 'res-mark-card', null,
        h('span', 'res-mark-ico', { html: ico }),
        h('span', 'res-mark-text', null, h('span', 'caption', { text: `${fmtTime(e.time)} · ${label}` }), h('span', 'res-mark-name', { text: name })))));
  });
  if (!touchDevice) axis.append(h('span', 'res-axis-end', { style: 'left:100%' }, h('span', 'caption', { text: fmtTime(s.time) })));

  const counts = (obj: Record<string, number>, prefix: string) => {
    const list = h('div', 'res-counts');
    const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
    if (!entries.length && !touchDevice) list.append(h('span', 'caption', { text: '—' }));
    for (const [k, v] of entries) {
      let label = has(`${prefix}.${k}`) ? t(`${prefix}.${k}`) : k;
      if (prefix === 'reaction') label = label.replace(/!$/, '');
      list.append(h('div', 'ledger', null, h('span', 'ledger-l', { text: label }), h('span', 'ledger-dots'), h('span', 'ledger-v num', { text: fmtNum(v) })));
    }
    if (entries.length > 7) list.classList.add('two');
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
  for (const r of end.player.relics) relics.append(h('span', `res-relic r${RELICS[r.id]?.rarity ?? 0}`, { 'data-tip': 'relic:' + r.id, tabindex: touchDevice ? -1 : null },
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

  const head = h('div', 'panel-header res-head', null,
      h('div', 'panel-title gold-text', { text: t('results.title') }),
      h('div', 'res-seed', null, h('span', 'caption', { text: t('results.seed') }), h('span', 'res-seed-v', { text: end.seed }), copyBtn), summary);
  const reactions = counts(s.reactionCounts, 'reaction');
  const statuses = counts(s.statusCounts, 'status');
  const reactionLine = reactionResultLine(s.reactionCounts, saveStore.codex.reactions ?? {});
  const totalText = '총피해 ' + fmtNum(dmg.length ? total : 0);
  const aside = (!end.victory && deathLine(end)) || totalText;
  if (touchDevice) {
    head.append(summary.querySelector('.wide')!);
    return touchReport(ctx, el, head, endButtons(ctx,end,false), [
      { title: t('results.damage'), rows: dmgList.children, note: h('span','tr-total',null,totalText,damageLegend()), minWidth: 500 },
      { title: t('results.reactions'), rows: reactions.children, note: reactionLine, minWidth: 198 },
      { title: t('results.statuses'), rows: statuses.children, minWidth: 176 },
      { title: t('results.families'), rows: fams.children, minWidth: 232 },
      { title: t('results.relics'), rows: relics.children, note: '획득한 유물 · ' + end.player.relics.length + '개', minWidth: 221 },
      { title: t('results.timeline'), rows: axis.children, note: aside, minWidth: 350 },
    ]);
  }
  const p = h('div', 'panel ornate res-panel', null, head,
    h('div', 'res-timeline', null, h('div', 'section-title', null, t('results.timeline'),
      h('span','section-aside caption',{text: aside})), axis),
    h('div', 'res-body', null,
      h('div', 'res-col', null, ...pagedSection(t('results.damage'), dmgList, 10, damageLegend())),
      h('div', 'res-col', null,
        ...pagedSection(t('results.reactions'), reactions, 16),
        h('div', 'res-react-line caption', { text: reactionLine }),
        ...pagedSection(t('results.statuses'), statuses, 16)),
      h('div', 'res-col', null,
        ...pagedSection(t('results.families'), fams, 6),
        ...pagedSection(t('results.relics'), relics, 10))),
    h('div', 'panel-footer', null, endButtons(ctx, end, false)));
  el.append(p);
  return { el, onKey: (e) => { if (e.key === 'Escape') { ctx.nav.back(); return true; } return false; } };
};

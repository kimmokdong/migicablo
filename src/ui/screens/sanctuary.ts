import { BIND, keyLabel } from '../../core/bindings';
import { SITES, siteIds, RESTORATION, investedShards, type Site } from '../../data/sanctuary';
import { DEFAULT_CHARACTER } from '../../data/characters';
import { t } from '../../i18n';
import { h } from '../dom';
import { uiIcon } from '../icons';
import { saveStore } from '../saveStore';
import { backBtn, escBack, navBtn, panel } from './common';
import type { ScreenCtx, ScreenFactory } from './types';
import type { ScreenId } from '../types';
import './sanctuary.css';
import { workshopScreen } from './workshop';

const roles: Record<Site, string> = {
  portal: '모험 출발', crystal: '기억 연구', library: '마법 · 몬스터 도감',
  workshop: '광장 장식 제작', tower: '모험 기록 · 난이도',
};

function visit(ctx: ScreenCtx, site?: Site) {
  ctx.sound('confirm');
  ctx.pending.characterId = DEFAULT_CHARACTER;
  if (site === 'crystal') ctx.nav.show('research', undefined, true);
  else if (site === 'tower') ctx.nav.show('records', undefined, true);
  else ctx.nav.show('facilities', { site }, true);
}

export const sanctuaryScreen: ScreenFactory = (ctx) => {
  let nearby: Site | undefined;
  const balance = h('b', 'num');
  const action = h('button', 'sanctum-use', { onclick: () => visit(ctx, nearby) });
  const shortcuts = h('div', 'sanctum-keys');
  const el = h('div', 'screen sanctum', null,
    h('div', 'sanctum-heading display', null, '마법사의 성역', h('div', 'divider')),
    h('button', 'sanctum-wallet', { title: '기억 연구', onclick: () => visit(ctx, 'crystal') },
      h('span', 'ico', { html: uiIcon('shard') }), balance), action, shortcuts);
  const marks = siteIds.map(id => {
    const b = h('button', 'site-marker', { 'data-site': id, onclick: () => visit(ctx, id) },
      h('span', '', null, SITES[id].name));
    el.append(b);
    return { id, b };
  });
  const hint = (key: string, label: string, fn?: () => void) =>
    h('button', '', { onclick: fn, disabled: !fn }, h('kbd', '', null, key), label);
  const settings = () => ctx.nav.show('settings', undefined, true);
  const refresh = () => {
    balance.textContent = String(saveStore.meta.shards);
    shortcuts.replaceChildren(
      hint('WASD', '이동'), hint(keyLabel(BIND.dash[0]), '대시'),
      ...(![...BIND.dash, ...BIND.interact, ...BIND.slots].some(k => k.startsWith('Wheel')) ? [hint('휠', '거리 조절')] : []),
      hint('Tab', '시설', () => visit(ctx)), hint('Esc', '설정', settings),
      hint('Enter', '모험 출발', () => visit(ctx, 'portal')));
    nearby = undefined;
    action.hidden = true;
  };
  refresh();
  const unsubscribe = saveStore.onChange(refresh);
  return {
    el, dispose: unsubscribe,
    onKey(e) {
      if (e.repeat && !e.code.startsWith('Arrow')) return true;
      if (e.key === 'Tab') visit(ctx);
      else if (e.key === 'Escape') settings();
      else if (e.key === 'Enter') visit(ctx, 'portal');
      else if (BIND.interact.includes(e.code)) { if (nearby) visit(ctx, nearby); }
      else return false;
      return true;
    },
    update() {
      const state = ctx.hooks.sanctuary?.();
      if (!state) return;
      if (nearby !== state.nearest) {
        nearby = state.nearest;
        action.hidden = !nearby;
        if (nearby) action.replaceChildren(h('kbd', '', null, keyLabel(BIND.interact[0])), SITES[nearby].name,
          h('small', '', null, roles[nearby]));
      }
      for (const { id, b } of marks) {
        const point = state.markers[id];
        const underTitle = point && point.y < 15 && (Math.abs(point.x - 50) < 16 || point.x > 85);
        b.hidden = !point || nearby === id || underTitle || point.y < 8 || point.y > 86 || point.x < 4 || point.x > 96;
        if (!b.hidden && point) {
          b.style.left = point.x.toFixed(2) + '%';
          b.style.top = point.y.toFixed(2) + '%';
        }
      }
      if (state.interact && nearby) visit(ctx, nearby);
    },
  };
};

export const facilitiesScreen: ScreenFactory = (ctx, params) => {
  const site = params?.site as Site | undefined;
  if (site === 'workshop') return workshopScreen(ctx);
  const meta = saveStore.meta;
  const portal = site === 'portal';
  const box = panel(site ? SITES[site].name : '성역 시설', undefined, 'sanctum-panel');
  const item = (title: string, fn: () => void, sub = '', disabled = false) => {
    const b = navBtn(title, () => { ctx.sound('confirm'); fn(); }, 'menu-item');
    if (sub) b.append(h('span', 'caption', null, sub));
    b.disabled = disabled;
    box.body.append(b);
  };
  const show = (id: ScreenId) => () => ctx.nav.show(id, undefined, true);
  const depart = (seed?: string) => {
    ctx.pending.seed = seed;
    ctx.pending.characterId = DEFAULT_CHARACTER;
    ctx.nav.show('difficulty', undefined, true);
  };
  if (portal) {
    item(t('menu.newWorld'), () => depart());
    item(t('menu.retryWorld'), () => depart(meta.lastSeed!), meta.lastSeed ?? t('menu.retryWorld.none'), !meta.lastSeed);
    item(t('menu.enterSeed'), show('seed'));
  } else if (site === 'library') {
    item(t('menu.spellCodex'), show('spellCodex'));
    item(t('menu.monsterCodex'), show('monsterCodex'));
  } else {
    for (const id of ['portal','crystal','library','workshop','tower'] as const) {
      item(SITES[id].name, () => visit(ctx, id), roles[id]);
    }
    item('설정', show('settings'));
    item('타이틀로', () => ctx.nav.show('title'));
  }
  let dispose: (() => void) | undefined;
  if (!site) {
    const progress = h('div', 'sanctum-progress');
    box.body.append(progress);
    const refresh = () => {
      const n = investedShards(saveStore.meta.research);
      const next = RESTORATION.find(r => n < r.cost);
      progress.textContent = next ? '다음 복원  ·  ' + SITES[next.site].name + '    ' + n + ' / ' + next.cost + ' 파편' : '성역 복원 완료';
    };
    refresh();
    dispose = saveStore.onChange(refresh);
  }
  box.footer.append(backBtn(ctx));
  return { el: h('div', 'screen center', null, h('div', 'backdrop light'), box.panel), onKey: escBack(ctx), dispose };
};

import { BIND, keyLabel } from '../../core/bindings';
import { SITES, siteIds, RESTORE_PATH, siteLevel, restorationHint, investedShards, type Site } from '../../data/sanctuary';
import { DEFAULT_CHARACTER } from '../../data/characters';
import { t } from '../../i18n';
import { h } from '../dom';
import { setTip } from '../tooltip';
import { uiIcon } from '../icons';
import { saveStore } from '../saveStore';
import { cloud, watchCloud } from '../cloud';
import { backBtn, escBack, navBtn, panel } from './common';
import type { ScreenCtx, ScreenFactory } from './types';
import type { ScreenId } from '../types';
import './sanctuary.css';
import { skyMap } from './constellation';
import { workshopScreen } from './workshop';

const roles: Record<Site, string> = {
  portal: '모험 출발', crystal: '기억 연구', library: '마법 · 몬스터 도감',
  workshop: '스킨 · 광장 장식 제작', tower: '모험 기록 · 명예의 전당',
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
  const account = h('button', '', { onclick: () => ctx.nav.show('rankings', { account:true }, true) });
  const admin = h('button','',{onclick:()=>ctx.nav.show('rankings',{admin:true},true)},'관리자');
  const refreshAccount = () => {
    admin.hidden = !cloud.admin || cloud.changedSession;
    admin.style.display = admin.hidden ? 'none' : '';
    account.textContent = cloud.conflict ? '저장 선택 필요' : cloud.nickname || (cloud.uid ? '닉네임 설정' : 'Google 연동');
  };
  refreshAccount();
  const stopCloud = watchCloud(refreshAccount);
  const sky=h('button','orbit-link',{onclick:()=>ctx.nav.show('spellCodex',{tab:'stars'},true)});
  const el = h('div', 'screen sanctum', null,
    sky,
    h('div','rank-links',null,
      h('button','',{onclick:()=>ctx.nav.show('rankings',undefined,true)},'명예의 전당'),account,admin),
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
    sky.replaceChildren(skyMap());
    const spent = investedShards(saveStore.meta.research);
    for(const {id,b} of marks) {
      const level = siteLevel(id,spent);
      b.querySelector('span')!.textContent = SITES[id].name + ' · ' + level + '단계';
    }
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
    el, dispose() { unsubscribe(); stopCloud(); },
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
  if (site === 'workshop') return workshopScreen(ctx,params);
  const meta = saveStore.meta;
  const portal = site === 'portal';
  const box = panel(site ? SITES[site].name : '성역 시설', undefined, 'sanctum-panel');
  const item = (title: string, fn: () => void, sub = '', disabled = false) => {
    const b = navBtn(title, () => { ctx.sound('confirm'); fn(); }, 'menu-item');
    if (sub) b.append(h('span', 'caption', null, sub));
    b.disabled = disabled;
    box.body.append(b);
    return b;
  };
  const show = (id: ScreenId) => () => ctx.nav.show(id, undefined, true);
  const depart = (seed?: string) => {
    ctx.pending.seed = seed;
    ctx.pending.characterId = DEFAULT_CHARACTER;
    ctx.nav.show('difficulty', undefined, true);
  };
  const levels: Array<(spent:number)=>void> = [];
  if (portal) {
    item(t('menu.newWorld'), () => depart());
    item(t('menu.retryWorld'), () => depart(meta.lastSeed!), meta.lastSeed ?? t('menu.retryWorld.none'), !meta.lastSeed);
    item(t('menu.enterSeed'), show('seed'));
  } else if (site === 'library') {
    item(t('menu.spellCodex'), show('spellCodex'), '발견한 마법 시연');
    item('원소 반응', () => ctx.nav.show('spellCodex', { tab: 'reactions' }, true));
    item('기억의 별자리', () => ctx.nav.show('spellCodex', { tab: 'stars' }, true), '기억 계승 · 연구 목표');
    item(t('menu.monsterCodex'), show('monsterCodex'));
  } else {
    for (const id of ['portal','crystal','library','workshop','tower'] as const) {
      const path=RESTORE_PATH[id];
      const b=item(SITES[id].name, () => visit(ctx, id), roles[id]);
      const caption=b.querySelector('.caption')!;
      levels.push(spent=>{
        const level=siteLevel(id,spent);
        caption.textContent=level + '/' + path.length + ' · ' + path[level-1][1];
        setTip(b,()=>({ kicker: SITES[id].name + ' · ' + level + '단계', title:path[level-1][1],
          body:[roles[id]], rows:path.map(([cost,name],i)=>({ label:(i+1)+'단계 · '+name,
            value: i===0 ? '기본' : i<level ? '복원됨' : cost+' 파편', cls:i===level-1?'hi':'' })),
          foot:'기억의 수정 연구에 쓴 파편을 합산합니다. 현재 '+spent+'개' }));
      });
    }
    item('명예의 전당', show('rankings'), '세계 랭킹 · Google 연동');
    item('설정', show('settings'));
    item('타이틀로', () => ctx.nav.show('title'));
  }
  let dispose: (() => void) | undefined;
  if (!site) {
    const progress = h('div', 'sanctum-progress');
    box.body.append(progress);
    const refresh = () => {
      const n = investedShards(saveStore.meta.research);
      levels.forEach(update=>update(n));
      progress.textContent = restorationHint(n);
    };
    refresh();
    dispose = saveStore.onChange(refresh);
  }
  box.footer.append(backBtn(ctx));
  return { el: h('div', 'screen center', null, h('div', 'backdrop light'), box.panel), onKey: escBack(ctx), dispose };
};

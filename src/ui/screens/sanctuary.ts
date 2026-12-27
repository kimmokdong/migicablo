import { canFinish, greeting, lightStage, JOURNAL } from '../../data/echoes';
import { BIND, keyLabel } from '../../core/bindings';
import { touchDevice } from '../touch';
import { SITES, siteIds, RESTORE_PATH, siteLevel, restorationHint, investedShards, type Site } from '../../data/sanctuary';
import { DEFAULT_CHARACTER } from '../../data/characters';
import { t } from '../../i18n';
import { h, touchButton } from '../dom';
import { inspectOnHold, setTip } from '../tooltip';
import { uiIcon } from '../icons';
import { saveStore } from '../saveStore';
import { cloud, watchCloud } from '../cloud';
import { backBtn, escBack, navBtn, panel } from './common';
import { savedRun } from '../runSave';
import { runSummary } from './runSetup';
import type { ScreenCtx, ScreenFactory } from './types';
import type { ScreenId } from '../types';
import './sanctuary.css';
import { skyMap } from './constellation';
import { workshopScreen } from './workshop';
import { GuideLight } from '../guideLight';
import { control, FIRST_WORLD, guiding, learned, needsPrologue, remember, setJourney, suggestResearch } from '../journey';

const roles: Record<Site, string> = {
  portal: '모험 출발', crystal: '기억 연구', library: '정령의 일지 · 도감',
  workshop: '스킨 · 광장 장식 제작', tower: '모험 기록 · 명예의 전당',
};

function visit(ctx: ScreenCtx, site?: Site) {
  if (site === 'portal' && guiding()) remember('portal');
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
  if (touchDevice) touchButton(action);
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
  const hint = (key: string, label: string, fn?: () => void) => {
    const button = h('button', '', { onclick: fn, disabled: !fn }, h('kbd', '', null, key), label);
    return touchDevice && fn ? touchButton(button) : button;
  };
  const settings = () => ctx.nav.show('settings', undefined, true);
  const spirit = new GuideLight(el);
  const refresh = () => {
    sky.replaceChildren(skyMap());
    const spent = investedShards(saveStore.meta.research);
    spirit.orb.dataset.stage = String(lightStage(spent));
    for(const {id,b} of marks) {
      const level = siteLevel(id,spent);
      b.querySelector('span')!.textContent = SITES[id].name + ' · ' + level + '단계';
    }
    balance.textContent = String(saveStore.meta.shards);
    // 이동 안내를 저장하는 순간에도 손가락 아래의 버튼이 교체되지 않게 한다.
    if (!touchDevice || !shortcuts.childElementCount) shortcuts.replaceChildren(
      hint('WASD', '이동'), hint(keyLabel(BIND.dash[0]), '대시'),
      ...(![...BIND.dash, ...BIND.interact, ...BIND.slots].some(k => k.startsWith('Wheel')) ? [hint('휠', '거리 조절')] : []),
      hint('Tab', '시설', () => visit(ctx)), hint('Esc', '설정', settings),
      hint('Enter', '모험 출발', () => visit(ctx, 'portal')));
    nearby = undefined;
    action.hidden = true;
  };
  refresh();
  const skip = h('button', 'skip-journey', { type:'button', onclick: () => setJourney(false) }, '안내 건너뛰기');
  spirit.note.append(skip);
  let glide = 0, explore = 0, welcome = '', welcomeTime = 0, edgeTime = 0, warned = false;
  let checked = false;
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
    update(dt) {
      // 로그인에서 바로 돌아왔거나 설정에서 처음부터 다시 배우기를 선택한 경우.
      if (needsPrologue()) { ctx.nav.show('prologue'); return; }
      const state = ctx.hooks.sanctuary?.();
      if (!state) return;
      const intro = guiding() && !learned('start');
      if (!checked) {
        checked = true;
        welcome = greeting(saveStore.meta);
        if (welcome) {
          welcomeTime = 6.5;
          saveStore.updateMeta(m=>{ if (m.story) { m.story.pending=false; m.story.welcomed=true; } });
        }
      }
      const hero = state.hero ?? { x:50, y:52 };
      if (intro && state.edge && !warned && !welcomeTime) { edgeTime=4; warned=true; }
      const story = welcomeTime > 0 || edgeTime > 0;
      skip.hidden = story;
      if (story) {
        spirit.fly(hero.x+4,hero.y);
        spirit.say(welcomeTime > 0 ? welcome : '저쪽 끝은 가지 마. 요즘도 조금씩 무너져.');
        welcomeTime = Math.max(0,welcomeTime-dt);
        edgeTime = Math.max(0,edgeTime-dt);
      } else if (intro || suggestResearch()) {
        if (intro && state.moved && !learned('move')) {
          remember('move');
          explore = 8;
        }
        explore = Math.max(0, explore - dt);
        const site = intro ? 'portal' : 'crystal';
        const close = state.nearest === site;
        const walk = intro && (!learned('move') || explore > 0);
        const target = state.markers[site] ?? hero;
        glide = walk ? 0 : Math.min(1, glide + dt * .95);
        const t = glide * glide * (3 - 2 * glide);
        const clamp = (v: number) => Math.max(7, Math.min(93, v));
        spirit.fly(clamp((hero.x + 4) * (1-t) + target.x*t), clamp(hero.y*(1-t) + (target.y+7)*t));
        const advice = intro ? (close ? '다행이야. 이 문은 기억의 수정과 이어져 있어. 내 빛도 저 너머까지 닿을 수 있겠어.' : '준비되면 저 문으로 가자. 우리가 찾아야 할 불씨가 저 너머에 있어.')
          : (close ? '파편을 몸에 새기면 다음엔 더 강해져. 성역도 조금씩 예전 모습을 찾고.' +
              (siteLevel('library',investedShards(saveStore.meta.research)) < 3 ? ' …서고 지붕부터 고쳐 주면 좋겠다.' : '')
            : '가운데 기억의 수정으로 가자. 네가 모은 파편을 쓸 수 있어.');
        if (walk && explore > 0 && explore < 5) spirit.say('');
        else spirit.say(walk ? '몸은 좀 괜찮아졌어? 우리 천천히 한 바퀴 걸어 볼까?' : advice,
          walk ? (touchDevice ? '왼쪽 스틱' : 'W A S D') : close ? control(BIND.interact[0]) : '');
      } else {
        spirit.say('');
        spirit.fly(hero.x+4,hero.y);
      }
      if (nearby !== state.nearest) {
        nearby = state.nearest;
        if (nearby) action.replaceChildren(h('kbd', '', null, keyLabel(BIND.interact[0])), SITES[nearby].name,
          h('small', '', null, roles[nearby]));
      }
      action.hidden = !nearby || (intro && (!learned('move') || explore > 0) && nearby === 'crystal');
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
  const goal = portal && guiding() && !learned('start')
    ? '봉인을 풀고 등불을 밝혀 동료들이 돌아올 길을 열어 주세요.' : undefined;
  const box = panel(site ? SITES[site].name : '성역 시설', goal, 'sanctum-panel');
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
  const journal = () => item('정령의 일지', show('chronicle'), JOURNAL.filter(r=>r.cost<=investedShards(meta.research)).length + ' / ' + JOURNAL.length + '편 · 봉인 속 잔향');
  const levels: Array<(spent:number)=>void> = [];
  const saved = portal ? savedRun() : null;
  if (saved) {
    const resume = item('이어하기', () => ctx.hooks.onStartRun?.(saved.options), runSummary(saved));
    resume.classList.add('journey-entry');
    resume.dataset.autofocus = '';
    box.body.append(h('div', 'caption', { text: '진행 중인 모험이 있습니다. 모험을 마쳐야 새 세계로 떠날 수 있습니다.' }));
  } else if (portal) {
    if (guiding()) {
      const first = item(learned('start') ? '첫 여정 다시 도전' : '첫 여정', () => {
        ctx.pending.seed = FIRST_WORLD;
        ctx.pending.difficulty = 0;
        ctx.hooks.onStartRun?.({ seed: FIRST_WORLD, characterId: DEFAULT_CHARACTER, difficulty: 0 });
      }, '순례 · 잃어버린 불씨를 찾아서');
      first.classList.add('journey-entry');
      first.dataset.autofocus = '';
    }
    if (canFinish(meta)) item('최종장 · 잔향의 핵', () => ctx.nav.show('chronicle',{tab:2},true),'등불이 이은 길').classList.add('journey-entry');
    item(t('menu.newWorld'), () => depart());
    item(t('menu.retryWorld'), () => depart(meta.lastSeed!), meta.lastSeed ?? t('menu.retryWorld.none'), !meta.lastSeed);
    item(t('menu.enterSeed'), show('seed'));
  } else if (site === 'library') {
    journal();
    item(t('menu.spellCodex'), show('spellCodex'), '발견한 마법 시연');
    item('원소 반응', () => ctx.nav.show('spellCodex', { tab: 'reactions' }, true));
    item('기억의 별자리', () => ctx.nav.show('spellCodex', { tab: 'stars' }, true), '기억 계승 · 연구 목표');
    item(t('menu.monsterCodex'), show('monsterCodex'));
  } else {
    for (const id of ['portal','crystal','library','workshop','tower'] as const) {
      const path=RESTORE_PATH[id];
      const b=item(SITES[id].name, () => visit(ctx, id), roles[id]);
      if (touchDevice) inspectOnHold(b);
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
    journal();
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

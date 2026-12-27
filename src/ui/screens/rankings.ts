import { h, fmtTime, fmtNum } from '../dom';
import { spellIcon, uiIcon } from '../icons';
import { t, spellName, passiveName, relicName, characterName } from '../../i18n';
import { sets, costumes, type Style } from '../../data/skins';
import { CHARACTERS } from '../../data/characters';
import { saveStore } from '../saveStore';
import { board, cloud, estimate, getBuild, login, logout, resolveSave, sync, watchCloud, type Standing, type Board } from '../cloud';
import { navBtn, backBtn, escBack, panel } from './common';
import type { EndInfo, ScreenCtx, ScreenFactory } from './types';
import './rankings.css';
import { rankPoints, RANK_BOARDS, type RankBoard } from '../../data/ranking';
import { adminScreen } from './admin';

const clock = (ms:number) => fmtTime(ms/1000) + '.' + String(ms % 1000).padStart(3,'0');
const small = (label:string, fn:()=>void) => navBtn(label, fn, 'btn btn-s');
const note = (value:string) => h('div','rank-note',null,value);
const title = (label:string) => h('div','section-title',null,label);
const validId = (s:string) => typeof s === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,60}$/.test(s) && !(s in Object.prototype);

function accountPane(ctx:ScreenCtx, container:HTMLElement) {
  const input = h('input','text-input',{'aria-label':'공개 닉네임',placeholder:'공개 닉네임',maxlength:12,autocomplete:'off','data-nav':''});
  const status = note('');
  const draw = () => {
    const controls = h('div','rank-controls');
    container.replaceChildren(title('계정과 저장'),status,controls);
    status.textContent = cloud.message;
    if (cloud.changedSession) {
      controls.append(small('새로고침',()=>location.reload()));
    } else if (!cloud.enabled) {
      status.textContent = '테스트 화면에서는 계정과 기록을 연동하지 않습니다.';
    } else if (!cloud.uid) {
      status.textContent ||= '로그인 없이 세계 기록과 마법 조합을 둘러볼 수 있습니다.';
      controls.append(navBtn('Google로 로그인',()=>void login(),'btn btn-primary'));
      container.append(note('승리 시 닉네임, 시드, 기록과 빌드가 공개됩니다. 이메일은 표시하지 않습니다.'));
    } else {
      if (cloud.nickname) container.prepend(h('strong','rank-name gold-text',null,cloud.nickname));
      if (cloud.conflict) {
        const choose = async (remote:boolean) => {
          await resolveSave(remote);
          ctx.hooks.updateOutfit?.();
        };
        for (const remote of [false,true]) {
          const m = remote ? cloud.conflict.progress!.meta : saveStore.meta;
          controls.append(small((remote?'클라우드':'이 기기')+' · '+m.runs+'판 / '+m.wins+'승 / '+m.shards+'파편',()=>void choose(remote)));
        }
        container.append(note('선택한 진행 상황을 양쪽에 적용합니다. 두 기록은 합산되지 않습니다.'));
      } else if (!cloud.nickname) {
        const register = () => {
          const value = input.value.trim();
          if (!/^[가-힣a-zA-Z0-9_]{2,12}$/.test(value)) { status.textContent = '한글, 영문, 숫자, 밑줄로 2~12자를 입력하세요.'; return; }
          void sync(value);
        };
        input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) register(); };
        controls.append(input,small('닉네임 등록',register));
        container.append(note('등록하면 닉네임과 난이도별 최고 기록, 시드, 빌드가 공개됩니다.'));
      } else {
        controls.append(small('지금 동기화',async()=>{await sync(undefined,true);ctx.hooks.updateOutfit?.();}));
        container.append(note('캐릭터, 연구, 장식, 의상, 도감과 최근 기록을 저장합니다. 조작과 그래픽 설정은 이 기기에 유지됩니다.'));
      }
      controls.append(small('로그아웃',()=>void logout()));
      if (cloud.busy) {
        status.textContent = '동기화 중…';
        controls.querySelectorAll('button,input').forEach(b=>b.setAttribute('disabled',''));
      }
    }
    if (cloud.pending.length) container.append(note('등록 대기 '+cloud.pending.length+'건 · 시작 후 24시간 이내에 이 탭에서 등록하세요.'));
    if (cloud.lastRun) container.append(note(cloud.lastRun));
  };
  draw();
  return watchCloud(draw);
}

export const rankingsScreen: ScreenFactory = (ctx,params) => {
  if (params?.admin && cloud.admin && !cloud.changedSession) return adminScreen(ctx,params);
  const box = panel('명예의 전당','난이도별 정화 기록  ·  부문마다 가장 좋은 한 판을 남깁니다','rank-panel');
  const tabs = h('div','rank-tabs');
  const modes = h('div','rank-tabs rank-modes');
  const rule = h('div','rank-rule');
  const list = h('div','rank-list scroll');
  const detail = h('div','rank-detail plate scroll');
  const summary = h('div','rank-summary',{'aria-live':'polite'});
  const left = h('div','rank-left',null,tabs,modes,rule,summary,list);
  box.body.append(left,detail);
  const el = h('div','screen center',null,h('div','backdrop'),box.panel);
  let difficulty = Number(params?.difficulty ?? cloud.pending[0]?.difficulty ?? ctx.pending.difficulty);
  let kind:RankBoard = 'score';
  let past=0;
  let stop: (()=>void) | undefined;
  let request = 0, selection = 0;
  const account = () => {
    selection++; stop?.(); stop = accountPane(ctx,detail);
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    detail.scrollTop = 0;
  };
  const select = async (row:Standing,b:HTMLButtonElement) => {
    stop?.(); stop = undefined;
    const current = ++selection;
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    b.setAttribute('aria-current','true');
    detail.scrollTop = 0;
    detail.replaceChildren(h('strong','rank-name gold-text',null,row.nickname),
      note(row.rank+'위  ·  '+clock(row.elapsed)+'  ·  '+row.kills.toLocaleString()+' 처치'));
    const pts = rankPoints(difficulty,row.elapsed,row.kills,row.seals);
    if (row.score!=null && pts) {
      detail.append(h('strong','rank-points',null,row.score.toLocaleString()+'점'),
        note('기본 10,000  −  시간 '+pts.time.toLocaleString()+'  +  봉인 '+pts.bonus+'  +  전투 '+pts.combat),
        note('봉인 '+row.seals+'개 · 분당 '+(60000*row.kills/row.elapsed).toFixed(1)+' 처치'));
    }
    const content = h('div','rank-build',null,'기록을 불러오는 중…');
    detail.append(content);
    try {
      const build = await getBuild(row.id);
      if (current !== selection) return;
      if (!build) { content.textContent = '갱신된 기록입니다. 순위표를 새로고침하세요.'; return; }
      const outfit = build.outfit;
      const skin = outfit?.costume ? costumes[outfit.costume]?.name : sets[outfit?.Robe as Style]?.name;
      content.replaceChildren(note(characterName(build.character)+' Lv.'+build.level+' · '+(skin || '기본 의상')),
        title('최종 마법 · 전체 피해 기여도'));
      for (const s of build.spells) {
        if (!validId(s.id)) continue;
        const pct = Math.min(100,Math.max(0,100*s.damage/(build.damage||1)));
        const bar = h('i'); bar.style.width = pct+'%';
        content.append(h('div','rank-spell',null,h('span','',{html:spellIcon(s.id)}),
          h('div','',null,spellName(s.id)+' Lv.'+s.level,h('div','rank-track',null,bar)),
          h('div','num',null,fmtNum(s.damage)+' · '+pct.toFixed(1)+'%')));
      }
      content.append(title('각인과 유물'),
        note(build.passives.filter(s=>validId(s.id)).map(s=>passiveName(s.id)+' '+s.level).join(' · ') || '각인 없음'),
        note(build.relics.filter(validId).map(relicName).join(' · ') || '유물 없음'),
        title('모험 기록'),note('원소 반응 '+build.reactions+'회 · 봉인 '+build.seals+'개'),
        note(build.milestones.map(fmtTime).join(' → ')),note('시드 '+row.seed));
      const unlocked = saveStore.meta.unlockedDifficulties.includes(difficulty);
      const challenge = small(unlocked?'같은 세계에 도전':'난이도 해금 필요',()=>{
        ctx.pending.seed = row.seed;
        ctx.pending.difficulty = difficulty as 0|1|2;
        if (Object.hasOwn(CHARACTERS,build.character) && saveStore.meta.unlockedCharacters.includes(build.character))
          ctx.pending.characterId = build.character;
        ctx.nav.show('difficulty',undefined,true);
      });
      challenge.disabled = !unlocked;
      content.append(challenge);
    } catch { if (current === selection) content.textContent = '빌드를 불러오지 못했습니다. 다시 선택하세요.'; }
  };
  const display = (data:Board) => {
    const scored = data.kind==='score';
    const me = data.rows.find(r=>r.mine);
    const prev = me && data.rows.find(r=>r.rank===me.rank-1);
    const gap = me && prev && (scored && me.score!==prev.score ? (prev.score!-me.score!).toLocaleString()+'점' :
      ((me.elapsed-prev.elapsed)/1000).toFixed(3)+'초');
    summary.textContent = (past?'시즌 최종 순위 · ':'')+'전체 '+data.total.toLocaleString()+'명'+(me?'  ·  내 순위 '+me.rank+'위  ·  상위 '+Math.ceil(me.rank/data.total*1000)/10+'%'+
      (gap?'  ·  앞 순위와 '+gap+' 차이':''):'  ·  상위 50명');
    const line = (cells:string[]) => cells.map(v=>h('span','',null,v));
    list.classList.toggle('rank-modern',data.kind!=='legacy');
    const headings = data.kind==='legacy' ? ['순위','마법사','정화 시간','처치'] :
      ['순위','마법사',scored?'점수':'정화 시간','봉인',scored?'정화 시간':'처치'];
    list.replaceChildren(h('div','rank-row rank-label',null,...line(headings)));
    let last = 0;
    for (const row of data.rows) {
      if (row.rank > last + 1) list.append(note('···  내 순위 주변  ···'));
      const values = [String(row.rank),row.nickname+(row.mine?' (나)':'')];
      if (data.kind==='legacy') values.push(clock(row.elapsed),row.kills.toLocaleString());
      else values.push(scored ? row.score!.toLocaleString() : clock(row.elapsed),String(row.seals),scored ? clock(row.elapsed) : row.kills.toLocaleString());
      if (past) {
        list.append(h('div','rank-row',null,...line(values)));
        last=row.rank;
        continue;
      }
      const b = h('button','rank-row'+(row.mine?' mine':''),{type:'button','data-nav':''},...line(values));
      b.onclick = () => void select(row,b);
      list.append(b); last = row.rank;
    }
    if (!last) list.append(h('div','rank-empty',null,h('span','',{html:uiIcon('seal')}),
      h('strong','display',null,past?'등록된 기록이 없습니다':'첫 정화를 기다립니다'),
      past?null:note(kind==='full'?'봉인 5개를 모두 풀고 재앙을 쓰러뜨리세요.':'최종 보스를 쓰러뜨리고 이곳에 이름을 남기세요.')));
  };
  const seasonBar=h('div','ops-line');
  left.insertBefore(seasonBar,summary);
  const load = async (refresh=false) => {
    const current = ++request;
    tabs.replaceChildren(...[0,1,2].map(d=>navBtn(t('diff.'+d),()=>{
      difficulty=d; if(kind==='legacy')kind='score'; account(); void load();
    },'btn btn-s'+(difficulty===d?' btn-primary':''),{'aria-pressed':String(difficulty===d)})));
    list.replaceChildren(); modes.replaceChildren(); rule.replaceChildren(); seasonBar.replaceChildren();
    summary.textContent = '세계 기록을 불러오는 중…';
    try {
      const data = await board(difficulty,kind,past,refresh);
      if(current!==request)return;
      kind=data.kind;
      const choices=(Object.keys(RANK_BOARDS) as RankBoard[]).filter(k=>k==='legacy'?data.legacy:!data.legacyOnly);
      modes.replaceChildren(...choices.map(k=>navBtn(RANK_BOARDS[k],()=>{
        kind=k; account(); void load();
      },'btn btn-s'+(kind===k?' btn-primary':''),{'aria-pressed':String(kind===k)})));
      const bonus = difficulty===2?'봉인 4개 필수 · 5개 +275점':'봉인 4개 +225점 · 5개 총 +500점';
      rule.textContent = {
        score:'기본 10,000점 · 초당 −5점 · 분당 처치 × 2 (최대 300점)\n'+bonus+' · 동점이면 빠른 정화 우선',
        time:'필수 봉인을 풀고 재앙을 쓰러뜨린 최단 시간',
        full:'봉인 5개를 모두 풀고 재앙을 쓰러뜨린 최단 시간',
        legacy:data.needsUpdate?'점수제 서버 업데이트 전입니다. 기존 시간 기록만 표시합니다.':'점수제 도입 전의 최단 정화 기록입니다.',
      }[kind];
      const go=(n:number)=>{past=n;if(kind==='legacy')kind='score';account();void load(true);};
      if(data.current>1){
        const n=past||data.current;
        if(n>1)seasonBar.append(small('이전 시즌',()=>go(n-1)));
        seasonBar.append(note('시즌 '+n+(past?' · 최종 순위':' · 진행 중')));
        if(past)seasonBar.append(small('현재 시즌',()=>go(0)));
        if(past && n+1<data.current)seasonBar.append(small('다음 시즌',()=>go(n+1)));
      }
      display(data);
    } catch { if (current===request) {
      if(past)seasonBar.replaceChildren(small('현재 시즌',()=>{past=0;void load(true);}));
      summary.textContent = '순위표에 연결하지 못했습니다. 새로고침으로 다시 시도하세요.';
    } }
  };
  box.footer.append(backBtn(ctx),small('새로고침',()=>{account();void load(true);}),small('계정과 저장',account));
  account(); void load();
  let previous = cloud.lastRun;
  const unsubscribe = watchCloud(()=>{
    if (cloud.lastRun !== previous) { previous=cloud.lastRun; void load(true); }
  });
  return {el,onKey:escBack(ctx),dispose(){ stop?.(); unsubscribe(); request++; selection++; }};
};

export function rankSummary(ctx:ScreenCtx,end:EndInfo) {
  const elapsed = Math.round(end.stats.time*1000);
  const {kills,sealsActivated} = end.stats;
  const pts = rankPoints(end.difficulty,elapsed,kills,sealsActivated);
  const label = note('');
  const result = note(cloud.lastRun);
  const open = () => ctx.nav.show('rankings',{difficulty:end.difficulty},true);
  const el = h('div','rank-end',null,pts?h('strong','rank-points',null,'정화 점수 '+pts.score.toLocaleString()+'점'):null,
    label,result,small('명예의 전당',open));
  if (cloud.enabled && pts && !cloud.lastRun.includes('개인 기록만')) {
    void estimate(end.difficulty,elapsed,kills,sealsActivated).then(data=>{
      if(data.kind!=='score' || data.estimate==null) return;
      const me = data.rows.find(r=>r.mine);
      const better = me && (me.score! > pts.score || (me.score===pts.score && me.elapsed<=elapsed));
      label.textContent = better ? '내 최고 순위 '+me.rank+'위' : '등록 예상 '+data.estimate+'위';
    }).catch(()=>{ label.textContent = '순위 확인 대기 중'; });
    if (!cloud.uid && !cloud.lastRun.includes('개인 기록만')) el.append(small('Google 연동 및 등록',open));
  }
  return {el,dispose:watchCloud(()=>{result.textContent = cloud.lastRun;})};
}

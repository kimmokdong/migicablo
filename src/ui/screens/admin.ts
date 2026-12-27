import { h, fmtTime } from '../dom';
import { cloud, manage, watchCloud } from '../cloud';
import { RANK_BOARDS, type RankBoard } from '../../data/ranking';
import { t } from '../../i18n';
import { backBtn, escBack, navBtn, panel } from './common';
import type { ScreenFactory } from './types';

const labels = {reset:'순위 초기화',season:'시즌 종료',remove:'기록 삭제',restrict:'등록 제한',allow:'제한 해제'};
type Action = keyof typeof labels;
interface Dashboard {
  version:number; season:number; registered:number; played:number; records:number;
  players:{uid:string; nickname:string; restricted:boolean; admin:boolean;
    scores:{id:string; d:number; ms:number; kills:number; kind?:RankBoard; score?:number}[]}[];
  history:{seq:number;action:Action;season:number;affected:number;created:string;difficulty:number|null;target:string|null;actor:string|null}[];
}
const btn = (text:string,action:()=>void) => navBtn(text,action,'btn btn-s');
const note = (text:string) => h('div','rank-note',null,text);
const line = (...items:HTMLElement[]) => h('div','ops-line',null,...items);
const heading = (text:string) => h('strong','gold-text',null,text);
const input = (label:string) => h('input','text-input',{'aria-label':label,placeholder:label,maxlength:12,autocomplete:'off'});

export const adminScreen:ScreenFactory = ctx => {
  const box=panel('관리자','마법사의 성역  ·  서버 운영','rank-panel ops-panel');
  const el=h('div','screen center',null,h('div','backdrop'),box.panel);
  const list=h('div','rank-list scroll'), tabs=h('div','rank-tabs');
  const status=h('div','rank-summary',{'aria-live':'polite'});
  const side=h('div','rank-detail plate scroll');
  const search=input('닉네임 검색');
  let history=false, offset=0, historyOffset=0, query='', busy=false, disposed=false;
  box.body.append(h('div','rank-left',null,tabs,status,list),side);
  const unavailable=()=>disposed || !cloud.admin || cloud.changedSession;
  const lock=()=>{ if(unavailable()) box.body.replaceChildren(note('관리자 계정으로 다시 접속하세요.')); };
  const stop=watchCloud(lock);
  function draw(data:Dashboard) {
    const {version,season,registered,played,records}=data;
    function confirmAction(op:Action,target:string,args:object) {
      if (busy) return;
      const reset=op==='reset'||op==='season';
      const check=input('초기화');
      const warning=note(reset?'계속하려면 초기화를 입력하세요.':'선택한 작업을 진행할까요?');
      const run=navBtn(labels[op],async()=>{
        if (busy || unavailable() || (reset && check.value!=='초기화')) return;
        busy=true;
        run.disabled=true;
        warning.textContent='서버에 적용 중…';
        let message:string;
        try {
          const result=await manage<{affected:number}>(op,{...args,version,confirm:check.value});
          message=labels[op]+' 완료'+(reset||op==='remove'?' · '+result.affected+'건 보관':'');
          historyOffset=0;
        } catch {
          message='처리 결과를 이력에서 확인한 뒤 다시 시도하세요.';
        }
        busy=false;
        await load(message);
      },'btn btn-primary');
      side.replaceChildren(heading(target+' · '+labels[op]),
        note(reset?'대상 기록을 백업하고 순위표를 비웁니다. 이미 시작한 해당 난이도의 기록은 등록되지 않습니다.':
          op==='remove'?'선택한 한 판이 보유한 모든 부문 기록을 백업하고 삭제합니다. 다른 판의 기록은 유지됩니다.':
          op==='restrict'?'새 랭킹 등록을 막습니다. 기존 순위는 유지됩니다.':'이후 시작한 모험의 기록을 다시 등록할 수 있습니다.'),
        note('개인 성장과 저장 데이터는 유지됩니다.'),warning);
      if(reset){
        side.append(check);
        run.disabled=true;
        check.oninput=()=>{run.disabled=check.value!=='초기화';};
      }
      side.append(run,btn('취소',()=>{if(!busy) overview();}));
      side.scrollTop=0;
      if(reset) check.focus();
    }
    function overview(){
      side.replaceChildren(heading('시즌 '+season),line(...['가입 '+registered+'명','플레이 '+played+'명','기록 '+records+'건'].map(note)),
        note('플레이 인원은 모험 횟수가 저장된 계정 기준입니다.'),
        navBtn('시즌 종료 및 다음 시즌 시작',()=>confirmAction('season','시즌 '+season,{}),'btn btn-primary'),
        note('현재 순위를 지난 시즌에 공개하고 새 시즌을 시작합니다.'),
        heading('현재 시즌 순위 초기화'),
        line(...[0,1,2].map(d=>btn(t('diff.'+d),()=>confirmAction('reset',t('diff.'+d),{scope:d})))),
        btn('전체 순위 초기화',()=>confirmAction('reset','모든 난이도',{scope:'all'})),
        note('초기화한 기록은 비공개로 보관합니다. 복구는 DB 운영자에게 요청하세요.'));
    }
    overview();
    list.replaceChildren();
    tabs.replaceChildren(btn('플레이어',()=>{if(!busy){history=false;draw(data);}}),
      btn('관리 이력',()=>{if(!busy){history=true;draw(data);}}));
    tabs.children[history?1:0].classList.add('btn-primary');
    if(history){
      for(const e of data.history.slice(0,20)){
        const scope=e.difficulty===null?'':t('diff.'+e.difficulty);
        list.append(h('div','ops-entry',null,heading('시즌 '+e.season+' · '+labels[e.action]+' '+scope+' '+(e.target??'')),
          note(new Date(e.created).toLocaleString('ko-KR')+' · '+(e.actor||'관리자')+' · 보관 '+e.affected+'건')));
      }
      if(!data.history.length) list.append(note('관리 이력이 없습니다.'));
    }else{
      const find=()=>{if(!busy){query=search.value.trim();offset=0;void load();}};
      search.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)find();};
      list.append(line(search,btn('검색',find)));
      if(!data.players.length)list.append(note('일치하는 플레이어가 없습니다.'));
      for(const p of data.players.slice(0,20)){
        const card=h('div','ops-entry');
        card.append(line(heading(p.nickname),p.admin?note('관리자'):btn(p.restricted?'제한 해제':'등록 제한',
          ()=>confirmAction(p.restricted?'allow':'restrict',p.nickname,{uid:p.uid}))));
        if(!p.scores.length)card.append(note('등록 기록 없음'));
        for(const s of p.scores){
          const label=t('diff.'+s.d)+' · '+RANK_BOARDS[s.kind??'legacy']+' · '+fmtTime(s.ms/1000)+'.'+String(s.ms%1000).padStart(3,'0')+' · '+s.kills+' 처치'+(s.score!=null?' · '+s.score+'점':'');
          card.append(line(note(label),btn('삭제',()=>confirmAction('remove',p.nickname+' · '+label,{id:s.id}))));
        }
        list.append(card);
      }
    }
    const pos=history?historyOffset:offset;
    const page=(n:number)=>{if(busy)return;if(history)historyOffset+=n;else offset+=n;void load();};
    const pager=line();
    if(pos>0)pager.append(btn('이전',()=>page(-20)));
    if((history?data.history:data.players).length>20)pager.append(btn('다음',()=>page(20)));
    list.append(pager);
    list.scrollTop=0;
  }
  async function load(message=''){
    if(busy||unavailable()) return;
    busy=true;
    status.textContent='불러오는 중…';
    list.replaceChildren();side.replaceChildren();
    try{
      const data=await manage<Dashboard>('dashboard',{search:query,offset,historyOffset});
      if(!unavailable()){draw(data);status.textContent=message;}
    }catch{status.textContent=message+' 조회 실패 · 새로고침해 주세요.';}
    finally{busy=false;}
  }
  box.footer.append(backBtn(ctx),btn('새로고침',()=>void load()));
  void load();
  return {el,onKey:escBack(ctx),dispose(){disposed=true;stop();}};
};

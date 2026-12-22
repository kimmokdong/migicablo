import { canFinish, ECHOES, FINAL_SEED, JOURNAL, lightStage, REGIONS, storyState } from '../../data/echoes';
import { DEFAULT_CHARACTER } from '../../data/characters';
import { investedShards } from '../../data/sanctuary';
import { SEAL_ARENAS } from '../../world/types';
import { t } from '../../i18n';
import { h } from '../dom';
import { light } from '../guideLight';
import { saveStore } from '../saveStore';
import { backBtn, escBack, navBtn } from './common';
import { savedRun } from '../runSave';
import type { ScreenFactory } from './types';
import './chronicle.css';

const art = (name:string) => 'url("' + import.meta.env.BASE_URL + 'assets/prologue/' + name + '.webp?v=3")';
const ending = [
  ['rift', '빛의 정령', '저 틈을 닫으려면 빛이 더 필요해. 아직 나한테 조금 남아 있어. 이번에도 내가…', '정령의 손을 잡는다'],
  ['promise', '원소술사', '정령의 손을 감싸 쥐었다. 이번엔 내가 길을 밝힐 차례다.', '기억에 새긴 원소를 깨운다'],
  ['islands', '등불의 공명', '기억에 새긴 원소를 따라 섬마다 되살린 등불이 하나씩 대답한다. 수많은 빛이 한 줄기 길을 이룬다.', '잊힌 이름을 수정에 새긴다'],
  ['memory', '기록의 등불', '“우리가 여기 있었다는 걸… 기억해 줘.” 수정 속에 잊힌 도시의 창들이 반짝인다. 잔향은 그 불빛 사이로 잠들고, 균열이 닫힌다.', '함께 돌아간다'],
  ['gate', '저녁의 성역', '큰 등불이 다시 켜졌다. 옛 모습을 되찾은 정령과 함께 하늘로 떠오른다. 저녁빛 사이로 나란히, 두 불빛이 흐른다.', '잊어버린 노래를 들려준다'],
  ['ember', '빛의 정령', '…처음 듣는 노래 같아. 우리 내일도 같이 부르자.', '고개를 끄덕인다'],
  ['islands', '빛의 정령', '그날 떠난 너든, 수정이 다시 빚은 너든. 내가 기다린 건 너야.', '돌아가기'],
];

export const chronicleScreen: ScreenFactory = (ctx,params) => {
  const meta = saveStore.meta, spent = investedShards(meta.research), s = meta.story ?? storyState();
  const n = JOURNAL.filter(p=>p.cost<=spent).length, unlocked=canFinish(meta);
  const screen=h('div','screen chronicle interactive');
  const scene=h('div','leaf-art'), orb=light(), title=h('h2','display'), copy=h('p','leaf-copy',{'aria-live':'polite'});
  const eyebrow=h('div','leaf-kicker'), actions=h('div','leaf-actions');
  const article=h('article','leaf', null, scene,orb,eyebrow,title,copy,actions);
  const leave=escBack(ctx);
  if (params?.ending && s.ending) {
    let shot=0;
    const next=navBtn('',()=>{
      if (shot===ending.length-1) { ctx.nav.back(); return; }
      ctx.sound('confirm');
      shot++; paint();
    }, 'btn btn-primary',{'data-autofocus':''});
    function paint() {
      const [picture, voice, text, label]=ending[shot];
      scene.style.backgroundImage=art(picture);
      article.classList.toggle('two-lights',shot>=4);
      orb.dataset.stage=shot>=4 ? '3' : '2';
      eyebrow.textContent=shot<4 ? '최종장  ·  균열의 중심' : '에필로그  ·  두 불빛';
      title.textContent=voice;
      copy.textContent=text;
      next.textContent=label;
    }
    actions.append(next);
    screen.classList.add('epilogue');
    screen.append(article, backBtn(ctx));
    paint();
    return { el:screen, onKey:leave };
  }

  let tab=params?.tab===2 ? 2 : 0;
  const selected=[Math.max(0,n-1),0,unlocked ? REGIONS.length : 0];
  const tabs=h('nav','leaf-tabs'), list=h('div','leaf-list scroll');
  const links=['정령의 일지  '+n+'/'+JOURNAL.length, '봉인 속 잔향  '+s.echoes.length+'/'+SEAL_ARENAS.length, '재앙의 기록  '+s.regions.length+'/'+REGIONS.length]
    .map((label,i)=>navBtn(label,()=>{tab=i; render();},'leaf-tab', i===tab ? {'data-autofocus':''} : undefined));
  tabs.append(...links);
  const book=h('section','memory-book',null,
    h('header',null,null,h('h1','display',null,'기억의 서고'),backBtn(ctx)),tabs,
    h('div','leaf-grid',null,list,article),
    h('footer',null,null,unlocked ? '등불들이 균열의 중심으로 이어졌다.' : '최종장까지  ·  성역 복원 '+n+'/'+JOURNAL.length+'    ·    잔향 '+s.echoes.length+'/'+SEAL_ARENAS.length+'    ·    재앙 정화 '+s.regions.length+'/'+REGIONS.length));
  screen.append(book);
  orb.dataset.stage=String(lightStage(spent));
  function render() {
    links.forEach((b,i)=>b.setAttribute('aria-pressed',String(tab===i)));
    const labels=tab===0 ? JOURNAL.map(p=>[p.name,spent>=p.cost] as const)
      : tab===1 ? SEAL_ARENAS.map(k=>[t('arena.'+k),s.echoes.includes(k)] as const)
      : [...REGIONS.map(r=>[t('calamity.'+r.id),s.regions.includes(r.id)] as const),[unlocked?'잔향의 핵':'최종장',!!s.ending] as const];
    const rows=labels.map(([label,open],i)=>{
      const row=navBtn(label,()=>{selected[tab]=i; read();},'leaf-row');
      row.prepend(h('span','num',null,String(i+1).padStart(2,'0')));
      row.append(h('b',null,{'aria-label':open?'복원됨':'미복원'},open?'◆':'◇'));
      row.classList.toggle('lit',open);
      return row;
    });
    list.replaceChildren(...rows);
    function read(){
      const i=selected[tab], [label,open]=labels[i];
      rows.forEach((row,j)=>row.setAttribute('aria-pressed',String(i===j)));
      list.scrollTop=rows[i].offsetTop-list.clientHeight/2;
      title.textContent=label;
      actions.replaceChildren();
      const depart=(seed:string,finale=false)=>{
        ctx.sound('confirm');
        if(savedRun()){ctx.nav.show('difficulty',undefined,true);return;}
        ctx.hooks.onStartRun?.({seed,characterId:DEFAULT_CHARACTER,difficulty:0,finale});
      };
      if(tab===0){
        const p=JOURNAL[i];
        scene.style.backgroundImage=art(['memory','islands','promise','ember','gate'][i%5]);
        eyebrow.textContent='정령의 일지  ·  '+(i+1)+'번째 기록';
        copy.textContent=open?p.text:'기억 연구에 파편을 누적 '+p.cost+'개 쓰면 이 기록이 돌아옵니다. 지금까지 '+spent+'개를 새겼습니다.';
      } else if(tab===1){
        const kind=SEAL_ARENAS[i];
        scene.style.backgroundImage=art('ruins');
        eyebrow.textContent='그날 밤  ·  원소술사의 목소리';
        copy.textContent=open?ECHOES[kind]:label+'의 봉인을 풀면 목소리를 들을 수 있습니다. 한 번의 모험에서 모두 찾을 필요는 없습니다.';
      } else if(i<REGIONS.length) {
        const r=REGIONS[i];
        scene.style.backgroundImage=art(['promise','ruins','islands','rift'][i]);
        eyebrow.textContent=open?'정화한 세계  ·  순례':'아직 꺼져 있는 등불  ·  순례';
        copy.textContent=open?r.text:'봉인 세 곳에서 불씨를 되찾고 중심 마력 기관에서 재앙을 정화하세요. 다른 세계에서 마주쳐도 기록됩니다.';
        actions.append(navBtn('이 세계로 출발',()=>depart(r.seed),'btn btn-primary'));
      } else {
        scene.style.backgroundImage=art('rift');
        eyebrow.textContent='최종장  ·  순례  ·  개인 기록';
        copy.textContent=unlocked?'잊힌 세계의 목소리가 수정을 향해 밀려온다. “다녀와. …아니, 이번에도 같이 가. 내가 옆에 있을게.”':'기억 연구에 파편 600개를 써 성역을 복원하고 다섯 봉인의 잔향을 모으세요. 네 재앙을 정화하면 마지막 길이 열립니다.';
        if(unlocked) actions.append(navBtn('최종장 시작',()=>depart(FINAL_SEED,true),'btn btn-primary'));
        if(s.ending) actions.append(navBtn('결말 다시 보기',()=>ctx.nav.show('chronicle',{ending:true},true)));
      }
    }
    read();
  }
  render();
  return {el:screen,onKey:leave,update(){
    if (list.clientHeight && !list.dataset.ready) {
      list.dataset.ready='1';
      list.scrollTop=(list.children[selected[tab]] as HTMLElement).offsetTop-list.clientHeight/2;
    }
  }};
};

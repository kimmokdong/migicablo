import { costumeIds,costumes,hasSuit,changePart,fullSet,partName,parts,price,sets,styles,wear,owns,type Part } from '../../data/skins';
import { fittingRoom } from '../../render/fitting';
import { touchDevice } from '../touch';
import { saveStore } from '../saveStore';
import { h } from '../dom';
import { uiIcon } from '../icons';
import { backBtn,escBack,navBtn } from './common';
import type { ScreenFactory } from './types';
import './skins.css';

export const skinsScreen:ScreenFactory=ctx=>{
  const guide = touchDevice ? '한 손가락으로 회전 · 두 손가락으로 확대' : '드래그로 회전 · 휠로 확대';
  const canvas=h('canvas','',{'aria-label':'스킨 미리보기 · ' + guide});
  const status=h('div','fit-status',{'aria-live':'polite'},'마법사를 불러오는 중…');
  const tabs=h('div','fit-tabs'), options=h('div','fit-options'), list=h('div','fit-list');
  const total=h('b','num'), note=h('div','fit-note',{'aria-live':'polite'});
  const name=h('h2','display gold-text');
  let selection:Part|'all'|'suits'=saveStore.meta.wardrobe.equipped.costume?'suits':'all', draft={...saveStore.meta.wardrobe.equipped},confirming=false,ready=false;
  const room=fittingRoom(canvas,draft,ok=>{
    ready=ok;status.textContent=ok?guide:'미리보기를 열지 못했습니다. 다시 입장해 주세요.';
    render();
  });
  const reset=navBtn('착용 중인 모습',()=>{
    draft={...saveStore.meta.wardrobe.equipped};confirming=false;render();
  },'fit-link');
  const apply=navBtn('',()=>{
    const cost=price(saveStore.meta.wardrobe,draft);
    if(cost&&!confirming){confirming=true;render();return;}
    let done=false;
    saveStore.updateMeta(m=>{done=wear(m,draft)});
    confirming=false;render();
    if(done){
      ctx.hooks.updateOutfit?.();ctx.sound('confirm');
      note.textContent=cost?'해금과 착용을 완료했습니다.':'착용을 완료했습니다.';
    }
  },'btn btn-primary forge-install');
  const categories=['all','suits',...parts] as const;
  for(const tab of categories)tabs.append(navBtn(tab==='all'?'세트':tab==='suits'?'인형옷':partName[tab],()=>{
    selection=tab;confirming=false;room.turn(tab==='Cape');render();
  },'fit-tab',{'data-part':tab}));
  const cards=styles.map(id=>{
    const title=h('b'),sub=h('small'),tag=h('span','fit-tag');
    const card=navBtn('',()=>{
      if(selection==='suits')return;
      draft=selection==='all'?fullSet(id):changePart(draft,selection,id);
      confirming=false;ctx.sound('tick');render();
    },'fit-card',{'data-style':id});
    const item=sets[id];
    card.style.setProperty('--fabric','#'+item.cloth.toString(16).padStart(6,'0'));
    card.style.setProperty('--trim','#'+item.metal.toString(16).padStart(6,'0'));
    card.append(h('i','',{'aria-hidden':'true'},['✦','❧','♨','❄','☾','☀'][styles.indexOf(id)]),
      h('span','fit-copy',null,title,sub),tag);
    options.append(card);
    return {card,title,sub,tag,id};
  });
  const suits=h('div','fit-options');
  const restore=navBtn('기존 세 부위로 돌아가기',()=>{
    delete draft.costume;confirming=false;render();
  },'fit-link',{'data-restore':'true'});
  const suitCards=costumeIds.map(id=>{
    const item=costumes[id],tag=h('span','fit-tag');
    const card=navBtn('',()=>{
      draft={...saveStore.meta.wardrobe.equipped,costume:id,Staff:draft.Staff};
      confirming=false;ctx.sound('tick');render();
    },'fit-card',{'data-suit':id});
    card.style.setProperty('--fabric',item.color);
    card.style.setProperty('--trim',item.color);
    card.append(h('i','',{'aria-hidden':'true'},item.icon),
      h('span','fit-copy',null,h('b',null,null,item.name),h('small',null,null,item.detail)),tag);
    suits.append(card);
    return {card,tag,id};
  });
  suits.append(h('p','fit-suit-note',null,'한 벌로 머리·로브·등을 함께 바꿉니다. 지팡이는 따로 고를 수 있습니다.'),restore);
  function render(){
    const {shards,wardrobe:w}=saveStore.meta;
    total.textContent=String(shards);
    const tab=selection==='suits'?'all':selection;
    const chosen=tab==='all'?parts:[tab];
    const active=draft.costume===w.equipped.costume&&parts.every(p=>draft[p]===w.equipped[p]);
    options.classList.toggle('hidden',selection==='suits');
    suits.classList.toggle('hidden',selection!=='suits');
    restore.disabled=!draft.costume;
    for(const {card,tag,id} of suitCards){
      card.setAttribute('aria-pressed',String(id===draft.costume));
      tag.textContent=w.equipped.costume===id?'착용 중':hasSuit(w,id)?'보유 중':costumes[id].cost+' 파편';
    }
    const cost=price(w,draft);
    const together=styles.find(i=>parts.every(p=>draft[p]===i));
    name.textContent=draft.costume?costumes[draft.costume].name:together?sets[together].name:'나만의 조합';
    Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(categories[i]===selection)));
    for(const {card,title,sub,tag,id} of cards){
      const item=sets[id],remaining=chosen.filter(p=>!owns(w,p,id)).length;
      const current=(!w.equipped.costume||tab==='Staff')&&chosen.every(p=>w.equipped[p]===id);
      card.setAttribute('aria-pressed',String((!draft.costume||tab==='Staff')&&chosen.every(p=>draft[p]===id)));
      title.textContent=tab==='all'?item.name:item[tab];
      sub.textContent=selection==='all'?(id==='blue'?'기본 지급':('부위당 '+item.cost+' 파편 · '+(4-remaining)+'/4 보유')):item.name;
      tag.textContent=current?'착용 중':!remaining?'보유 중':item.cost*remaining+' 파편';
    }
    list.replaceChildren(...parts.filter(p=>!draft.costume||p==='Staff').map(p=>h('span','',null,h('small','',null,partName[p]+'　'),sets[draft[p]][p],
      owns(w,p,draft[p])?null:h('b','',null,' +'+sets[draft[p]].cost))));
    if(draft.costume){
      const suit=costumes[draft.costume];
      list.prepend(h('span','',null,h('small','',null,'인형옷　'),suit.name,
        hasSuit(w,draft.costume)?null:h('b','',null,' +'+suit.cost)));
    }
    reset.disabled=active;
    apply.disabled=!ready||active||cost>shards;
    apply.textContent=active?'착용 중':!cost?'무료로 착용':shards<cost?'파편 '+(cost-shards)+'개 부족':
      confirming?'구매 확정 · '+cost+' 파편':'해금 후 착용 · '+cost+' 파편';
    note.textContent=confirming?'구매 후 '+(shards-cost)+' 파편이 남습니다. 선택을 바꾸면 취소됩니다.':
      draft.costume&&selection!=='suits'&&selection!=='Staff'?'일반 부위를 고르면 인형옷 대신 기존 복장에 적용합니다.':
      cost?'미보유 부위만 합산합니다. 한 번 해금하면 교체는 무료입니다.':'모든 스킨은 외형만 바뀌며 전투 능력은 같습니다.';
    room.apply(draft);
  }
  const ornaments=navBtn('광장 장식  ›',()=>ctx.nav.show('facilities',{site:'workshop',ornaments:true},true),'fit-link');
  const el=h('div','screen fitting',null,
    h('div','fit-stage',null,canvas,h('div','fit-banner',null,h('small','',null,'마도 공방　✦　미리보기'),name),
      h('div','fit-angle',null,navBtn('정면',()=>room.turn(false),'fit-link'),navBtn('후면',()=>room.turn(true),'fit-link'),status)),
    h('div','forge-panel ornate scroll fit-panel',null,
      h('header','',null,h('h2','display gold-text',null,'스킨 제작'),ornaments,
        h('span','forge-shards',{title:'기억의 파편'},h('span','ico',{html:uiIcon('shard')}),total)),
      tabs,options,suits,list,apply,note,h('div','fit-bottom',null,backBtn(ctx),reset)));
  render();
  return {el,onKey:escBack(ctx),dispose:()=>room.dispose()};
};

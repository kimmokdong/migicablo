import { ELEMENT_IDS, pairKey, type ElementId } from '../../data/elements';
import { BASE_SPELL_BY_ELEMENT, EVOLUTIONS, FUSIONS, SPELLS } from '../../data/spells';
import { memoryRecipe, MEMORY_WEIGHT } from '../../data/inheritance';
import { elementName, spellName } from '../../i18n';
import { elUi, h } from '../dom';
import { elementIcon } from '../icons';
import { saveStore } from '../saveStore';
import './constellation.css';

export function goalName() {
  const r = memoryRecipe(saveStore.meta.memoryGoal);
  return r ? SPELLS[r.result].elements.map(elementName).join(' + ') : '목표 선택';
}

const point = (i:number, radius:number) => {
  const angle = Math.PI * (i / 5 - .5);
  return {x:50+radius*Math.cos(angle), y:50+radius*Math.sin(angle)};
};
const anchor = (e:ElementId) => point(ELEMENT_IDS.indexOf(e),40);
type Star = {id:string; x:number; y:number; elements:ElementId[]; kind:string; key?:string};

// 두 원소의 원주상 간격별로 궤도를 나눈다. 정반대에 있는 다섯 쌍은 가장 안쪽에 둔다.
function chartStars() {
  const stars: Star[] = [];
  ELEMENT_IDS.forEach((e,i)=>{
    const base=BASE_SPELL_BY_ELEMENT[e]!;
    stars.push({id:base,...anchor(e),elements:[e],kind:'기본'});
    stars.push({id:EVOLUTIONS.find(r=>r.from===base)!.to,...point(i,48),elements:[e],kind:'진화'});
    for(let d=1;d<=5;d++){
      if(d===5 && i>=5) continue;
      const other=ELEMENT_IDS[(i+d)%10], key=pairKey(e,other);
      stars.push({key,id:FUSIONS[key].result,...point(d===5?i*2:i+d/2,40-7*d),elements:[...SPELLS[FUSIONS[key].result].elements],kind:'융합'});
    }
  });
  return stars;
}

// 성역에 돌아올 때 도감과 같은 좌표로 발견한 별과 목표를 그린다.
export function skyMap() {
  const stars=chartStars(), goal=saveStore.meta.memoryGoal;
  const lit=stars.filter(s=>saveStore.codex.spells[s.id]>=2);
  const node=h('span','orbit-mini');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','-3 -3 106 106');
  svg.setAttribute('aria-hidden','true');
  for(const s of stars) {
    const target=!!goal && s.key===goal;
    if(target || lit.includes(s)) for(const e of s.elements) {
      const p=anchor(e);
      const line=document.createElementNS(svg.namespaceURI,'line');
      for(const [key,val] of Object.entries({x1:p.x,y1:p.y,x2:s.x,y2:s.y,stroke:target?'#ffe3a5':elUi(e),opacity:target?1:.35})) line.setAttribute(key,String(val));
      svg.append(line);
    }
    const dot=document.createElementNS(svg.namespaceURI,'circle');
    for(const [key,val] of Object.entries({cx:s.x,cy:s.y,r:target?3.4:lit.includes(s)?2.35:1.1,fill:target?'#ffe5a1':lit.includes(s)?elUi(s.elements[0]):'#a8a2be99'})) dot.setAttribute(key,String(val));
    svg.append(dot);
  }
  node.append(svg,h('span',null,null,'기억의 별자리',h('small',null,null,goal?goalName():'발견  '+lit.length+' / '+stars.length)));
  return node;
}

export function constellation(show:(id:string,els:ElementId[])=>void, confirm:()=>void) {
  const stars=chartStars(), codex=saveStore.codex;
  const known=(id:string)=>codex.spells[id]>=2;
  const chart=h('div','orbit-map');
  const lines=document.createElementNS('http://www.w3.org/2000/svg','svg');
  lines.setAttribute('viewBox','0 0 100 100');
  chart.append(lines);
  const caption=h('strong'), info=h('div','orbit-info'), goal=h('div','orbit-goal',{'aria-live':'polite'});
  const change=h('button','btn btn-primary',{'data-nav':'',type:'button'});
  const clear=h('button','cx-tab',{'data-nav':'',type:'button',text:'목표 해제'});
  const buttons=new Map<Star,HTMLButtonElement>();
  let selected=stars.find(s=>s.key && s.key===saveStore.meta.memoryGoal) ?? stars[2];
  const names=(s:Star)=>s.elements.map(elementName).join(' + ');
  const line=(s:Star,e:ElementId,color:string,opacity:number)=>{
    const a=anchor(e);
    return '<line x1="'+s.x+'" y1="'+s.y+'" x2="'+a.x+'" y2="'+a.y+'" stroke="'+color+'" opacity="'+opacity+'"/>';
  };
  const fixed=[5,12,19,26,33,40,48].map(r=>'<circle cx="50" cy="50" r="'+r+'"/>').join('')+
    stars.filter(s=>known(s.id)).map(s=>s.elements.map(e=>line(s,e,elUi(e),.38)).join('')).join('');
  function refresh() {
    const target=saveStore.meta.memoryGoal;
    lines.innerHTML=fixed+selected.elements.map(e=>line(selected,e,elUi(e),1)).join('');
    for(const [s,b] of buttons) {
      b.classList.toggle('chosen',s===selected);
      b.classList.toggle('target',!!target && s.key===target);
      b.classList.toggle('parent',s.kind==='기본' && selected.elements.includes(s.elements[0]));
    }
    caption.textContent=names(selected)+' · '+selected.kind;
    info.textContent=selected.kind==='기본'?'두 번째 원소를 눌러 조합하세요':selected.elements.map(e=>spellName(BASE_SPELL_BY_ELEMENT[e]!)).join(' + ');
    goal.textContent=target?'계승 중  ·  '+goalName():'계승 중인 조합 없음';
    clear.hidden=!target;
    change.disabled=!selected.key || selected.key===target;
    change.textContent=!selected.key?(selected.kind==='기본'?'다른 원소를 고르세요':'융합 별을 선택하세요'):selected.key===target?'현재 연구 목표':target?'이 조합으로 변경':'연구 목표로 지정';
  }
  function setGoal(key?:string) {
    saveStore.updateMeta(m=>{m.memoryGoal=key;});
    refresh(); confirm();
  }
  change.onclick=()=>setGoal(selected.key);
  clear.onclick=()=>setGoal();
  for(const s of stars){
    const [a,b=a]=s.elements, base=s.kind==='기본';
    const title=names(s)+' · '+s.kind+(known(s.id)?' · '+spellName(s.id):' · 미발견');
    const btn=h('button','orbit-star'+(base?' base':'')+(known(s.id)?' lit':'')+(codex.mastered.includes(s.id)?' master':''),{
      type:'button','data-nav':'',title,'aria-label':title,
      style:'left:'+s.x+'%;top:'+s.y+'%;--a:'+elUi(a)+';--b:'+elUi(b),
      html:base?elementIcon(a):'<i></i>',
    });
    btn.onclick=()=>{
      if(base && selected.kind==='기본' && selected!==s) {
        const key=pairKey(selected.elements[0],s.elements[0]);
        selected=stars.find(t=>t.key===key)!;
      } else selected=s;
      refresh();
      show(selected.id,selected.elements);
    };
    buttons.set(s,btn); chart.append(btn);
  }
  refresh();
  const el=h('div','orbit-view',null,chart,h('div','orbit-side scroll',null,
    h('div','section-title',null,'기억 계승'),goal,clear,h('div','divider'),caption,info,change,
    h('p',null,null,'다음 모험부터 두 원소가 세계의 마력 7종에 포함됩니다. 융합 전까지 두 기본 마법의 획득·강화 카드 추첨 가중치가 '+MEMORY_WEIGHT+'배가 됩니다.'),
    h('p',null,null,'선택한 목표는 해제할 때까지 유지됩니다. 파편은 소모하지 않습니다.'),
    h('div','divider'),h('small',null,null,'원소 두 개를 차례로 눌러 융합을 찾으세요. 안쪽은 융합, 바깥쪽은 진화입니다. 발견한 별이 빛납니다.')));
  return {el,open:()=>show(selected.id,selected.elements)};
}

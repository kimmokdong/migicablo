// 기존 30개 시드와 독립된 10개 시드에서 모두 강한 상황을 찾는다. 종합지수와 별도 판정한다.
import { cap, percentile, speed } from './roleScores';
import type { Trial } from './spellTrial';

export type Scores={id:string;raw:number[]};
export const median=(values:number[])=>percentile(values,0.5);
// 제한 시간에 끝난 표본은 처치율과 DPS에 남기되 처치 시간에는 넣지 않는다.
export function clearStats(runs:Trial[]){
  if(!runs.length||runs.some(r=>!(r.pool>0)||r.pool!==runs[0].pool))throw Error('전투 체력 조건 불일치');
  const wins=runs.filter(r=>r.cleared);
  return {pool:runs[0].pool,n:runs.length,kills:wins.length,seconds:wins.length?median(wins.map(r=>r.seconds)):null};
}
export function positions(rows:Scores[]){
  if(!rows.length||rows.some(r=>r.raw.length!==7||r.raw.some(x=>!Number.isFinite(x)||x<0))||
    new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('지표 누락 또는 마법 중복');
  const center=rows[0].raw.map((_,i)=>median(rows.map(r=>r.raw[i])));
  if(center.some(x=>x<=0))throw Error('동급 중앙값 오류');
  return new Map(rows.map(r=>[r.id,r.raw.map((x,i)=>({
    rank:1+rows.filter(o=>o.raw[i]>x).length,index:100*x/center[i],value:x
  }))]));
}
export function assess(old:Scores[],fresh:Scores[]){
  const prev=positions(old),now=positions(fresh);
  if(prev.size!==now.size)throw Error('비교 대상 수 불일치');
  const top=Math.ceil(prev.size/4);
  return fresh.map(({id})=>{
    const a=prev.get(id),b=now.get(id);
    if(!a||!b)throw Error('비교할 수 없는 마법 '+id);
    const marks=b.map((after,i)=>{
      const before=a[i];
      // 제어 지표는 무제어 상태를 1로 놓아 변동폭이 작다.
      const high=(v:typeof after)=>v.rank<=top&&v.index>=(i===5?110:120);
      const strong=high(before)&&high(after);
      const low=i<5&&before.index<=80&&after.index<=80;
      return {before,after,strong,low,split:high(before)!==high(after)};
    });
    const fights=marks.slice(0,5);
    const nLow=fights.filter(m=>m.low).length;
    const nHigh=fights.filter(m=>m.before.index>=120&&m.after.index>=120).length;
    const special=fights.some(m=>m.strong);
    const support=marks[5].strong||marks[6].strong;
    const label=nHigh>=4&&!nLow?'다방면 강세':special?'전투 특화':support?'제어·효율 특화':
      fights.some(m=>m.split)?'강점 재확인':nLow>=3?'약세 검토':'기타';
    return {id,marks,label,nLow};
  });
}

// 상황별 순위표 전용 배점. 과거 조정 전후 보고서의 산식은 유지한다.
export const overallWeights=[10,25,15,10,20,10,10] as const;
type OverallInput={group:string;marks:{before:{index:number};after:{index:number}}[]};
export function rankOverall<T extends OverallInput>(rows:T[]){
  const scores=rows.map(r=>{
    if(r.marks.length!==overallWeights.length)throw Error('종합 지표 누락');
    return r.marks.reduce((sum,{before,after},k)=>{
      const a=before.index,b=after.index;
      if(![a,b].every(x=>Number.isFinite(x)&&x>=0))throw Error('종합 지표 오류');
      // 기존 30개 시드와 독립 검증용 10개 시드의 지수를 표본 수에 비례해 반영한다.
      return sum+overallWeights[k]*(3*Math.min(cap,a)+Math.min(cap,b))/400;
    },0);
  });
  const groups=new Map<string,number[]>();
  rows.forEach(({group},i)=>{
    if(!groups.has(group))groups.set(group,[]);
    groups.get(group)!.push(scores[i]);
  });
  return rows.map((row,i)=>{
    const same=groups.get(row.group)!,center=median(same);
    if(!(center>0))throw Error('종합 기준값 오류');
    const rank=1+same.filter(x=>x>scores[i]).length;
    return {...row,overall:{rank,index:100*scores[i]/center}};
  });
}

export function performance(t:Trial,k:'horde'|'elite'|'boss'){
  return k==='horde'?t.kills/t.seconds:k==='elite'?speed(t):t.hp/t.seconds;
}
// 같은 시드에서 두 순서의 평균을 더 강한 단독 마법과 비교한다. 0으로 나누지 않는다.
export function gain(data:{a:number;b:number;ab:number;ba:number}[]){
  if(!data.length||data.some(r=>Object.values(r).some(x=>!Number.isFinite(x)||x<0)))throw Error('조합 성능 오류');
  const deltas=data.map(r=>(r.ab+r.ba)/2-Math.max(r.a,r.b));
  const get=(k:keyof typeof data[number])=>median(data.map(r=>r[k]));
  return {a:get('a'),b:get('b'),ab:get('ab'),ba:get('ba'),delta:median(deltas),
    wins:deltas.filter(x=>x>0).length,n:data.length};
}

import { Rng } from '../../src/core/rng';
import { CAST_PROFILES, SPELLS } from '../../src/data/spells';
import { counts, encounters, limits, type Trial } from './spellTrial';
import type { Run, Batch } from './measureSpells';

export const metrics = ['small','horde','elite','warden','boss','control','mana'] as const;
export type Metric = typeof metrics[number];
export const weights = [10,20,15,10,15,15,15];
export const cap = 180;
export function percentile(xs:number[], p:number){
  if(!xs.length || p<0 || p>1) throw Error('표본 또는 분위수 오류');
  const a=xs.slice().sort((a,b)=>a-b), f=(a.length-1)*p, i=Math.floor(f);
  return a[i]+(a[Math.ceil(f)]-a[i])*(f-i);
}
const median=(xs:number[])=>percentile(xs,0.5);
const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
export function validate(run:Run,id?:string){
  for(const key of encounters){
    const r=run.results[key];
    const bad=(why:string)=>{throw Error('시드 '+run.seed+' '+key+' '+why)};
    if(!r || ![r.hp,r.pool,r.kills,r.seconds,r.mana,r.casts,r.taken,r.control,r.population,r.triggers].every(Number.isFinite))bad('측정 누락');
    const instantChannel=r.cleared && r.casts===1 && id && CAST_PROFILES[id]?.input==='channel';
    if(r.seconds<=0 || r.seconds>limits[key]+1e-6 || r.mana<0 || (r.mana===0&&!instantChannel) || r.casts<1 || r.taken<0 ||
      r.hp<0 || r.hp>r.pool || r.pool<=0 || r.control<0 || r.control>1 || r.kills<0 || !Number.isInteger(r.kills))bad('범위 오류');
    if(!r.cleared && Math.abs(r.seconds-limits[key])>1e-6)bad('조기 중단');
    if(key==='horde' || key==='control'){
      if(r.cleared || r.population!==counts[key] || (key==='control' && r.kills))bad('고정 개체 수 불일치');
    }else if(r.kills>counts[key] || r.cleared!==(r.kills===counts[key]) || (r.cleared && r.hp!==r.pool))bad('처치 기록 불일치');
  }
}

// 완전 처치 시 1/초, 시간 초과 시 제거한 HP 비율/제한 시간. 미완료를 성공으로 기록하지 않는다.
export const speed=(t:Trial)=>t.hp/t.pool/t.seconds;
// 한 항목을 제외했을 때 같은 그룹에서 순위가 얼마나 바뀌는지 확인한다.
// 남은 가중치 합과 중앙값은 모든 마법에 공통이므로 순위 계산에는 영향을 주지 않는다.
export function rankRange(indices:number[][]){
  const ranges=indices.map(()=>({best:Infinity,worst:0}));
  for(let excluded=-1;excluded<metrics.length;excluded++){
    const sums=indices.map(row=>row.reduce((n,x,k)=>k===excluded?n:n+weights[k]*Math.min(x,cap)/100,0));
    sums.forEach((x,i)=>{
      const rank=1+sums.filter(y=>y>x).length;
      ranges[i].best=Math.min(ranges[i].best,rank);
      ranges[i].worst=Math.max(ranges[i].worst,rank);
    });
  }
  return ranges;
}
export function vector(run:Run, baseline:number,id?:string){
  validate(run,id);
  if(!Number.isFinite(baseline)||baseline<=0) throw Error('대조군 피격량 오류');
  const r=run.results,c=r.control;
  // 무제어 기준 1. 감속·정지의 적 시간 비중과 대조군 대비 실제 피격 피해 감소를 절반씩 반영한다.
  const mitigation=clamp(1-c.taken/baseline,-1,1);
  return [speed(r.small),r.horde.kills/r.horde.seconds,speed(r.elite),r.warden.hp/r.warden.seconds,
    r.boss.hp/r.boss.seconds,1+(c.control+mitigation)/2,r.horde.hp/r.horde.mana];
}

function score(vectors:number[][][], seeds:number[]){
  const center=vectors.map(runs=>metrics.map((_,k)=>median(seeds.map(i=>runs[i][k]))));
  const refs=metrics.map((_,k)=>median(center.map(r=>r[k])));
  if(refs.some(r=>!(r>0)))throw Error('동급 중앙값이 0인 항목이 있습니다. 표본을 확인하세요.');
  const indices=center.map(row=>row.map((x,k)=>100*x/refs[k]));
  const weighted=indices.map(row=>row.reduce((s,v,k)=>s+weights[k]*Math.min(cap,v)/100,0));
  const anchor=median(weighted);
  if(!(anchor>0))throw Error('종합 기준값 오류');
  return indices.map((idx,i)=>({idx,raw:center[i],total:100*weighted[i]/anchor}));
}

export function summarize(batches:Batch[], baseline:number[], repeats=300){
  if(!batches.length||!baseline.length||new Set(batches.map(b=>b.id)).size!==batches.length)throw Error('표본 중복 또는 누락');
  const vectors=batches.map(b=>{
    if(b.runs.length!==baseline.length||b.runs.some((r,i)=>r.seed!==i+1))throw Error('시드 불일치 '+b.id);
    return b.runs.map((run,i)=>vector(run,baseline[i],b.id));
  });
  const seeds=baseline.map((_,i)=>i),main=score(vectors,seeds);
  const ranges=rankRange(main.map(r=>r.idx));
  // 같은 시드를 전 마법에 동시에 재추출한다. 매회 동급 기준도 다시 산출한다.
  const random=new Rng('role-bootstrap-v1'),boot=main.map(()=>[] as number[]);
  for(let b=0;b<repeats;b++){
    const draw=seeds.map(()=>Math.floor(random.next()*seeds.length));
    score(vectors,draw).forEach((row,i)=>boot[i].push(row.total));
  }
  return batches.map(({id,level,runs},i)=>{
    const def=SPELLS[id],r=main[i],vals=runs.map(x=>x.results);
    const times=(k:'small'|'elite'|'warden'|'boss')=>{
      const complete=vals.filter(x=>x[k].cleared).map(x=>x[k].seconds);
      return {count:complete.length,seconds:complete.length?median(complete):null,removed:median(vals.map(x=>x[k].hp/x[k].pool))};
    };
    return {id,level,name:def.nameKo,elements:def.elements,...r,range:ranges[i],
      zeroBoss:vals.filter(x=>x.boss.hp===0).length,
      lo:percentile(boot[i],0.025),hi:percentile(boot[i],0.975),
      spread:metrics.map((_,k)=>{
        const a=vectors[i].map(row=>row[k]);return [percentile(a,0.1),percentile(a,0.9)];
      }),
      times:{small:times('small'),elite:times('elite'),warden:times('warden'),boss:times('boss')},
      denied:median(vals.map(x=>x.control.control)),prevented:median(vals.map((x,j)=>1-x.control.taken/baseline[j])),
      triggers:median(vals.map(x=>x.horde.triggers)),kills:median(vals.map(x=>x.horde.kills)),
      spent:median(vals.map(x=>x.horde.mana)),hordeDps:median(vals.map(x=>x.horde.hp/x.horde.seconds)),
      casts:median(vals.map(x=>x.horde.casts)),taken:median(vals.map(x=>x.control.taken))};
  });
}

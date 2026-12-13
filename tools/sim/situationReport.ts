// npm run balance:situations. 원자료가 모두 모인 경우에만 상황별 보고서를 교체한다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { SPELLS, EVOLUTIONS } from '../../src/data/spells';
import { situationCard } from './situationCards';
import { signature, loadBatch, type Run } from './measureSpells';
import { loadPair, pairs } from './rolePairs';
import { trial } from './spellTrial';
import { cap, metrics, vector } from './roleScores';
import { assess, gain, performance, median, overallWeights, rankOverall, clearStats } from './situationScores';
import { solo, combos, duoTests, firstSeeds, seeds, loadSituation } from './situationTrial';
import { checkCast, castPath } from './situationCast';
import { cases, matrixPath, type Fight } from './singleFusion';
import { defensePath, targets, type defense } from './situationDefense';

const hash=signature();
const file=(path:string)=>readFileSync(path,'utf8');
const out='docs/balance/spell-situations.html';
// 이전 표는 변화량·조정 이력에만 사용한다. 두 묶음의 점수는 반드시 현재 버전에서 새로 구한다.
type Comparison={rank:number;index:number;elite:number;warden:number};
type HistoryRow={id:string;overall:{rank:number;index:number};marks:{after:{rank:number}}[];
  comparison?:Comparison;previous?:unknown;history?:unknown};
const prior:{hash:string;rows:HistoryRow[];tuning?:unknown;refresh?:unknown}|undefined=existsSync(out)
  ?JSON.parse(file(out).replaceAll('\r\n','\n').split('const data=')[1].split(';\nconst $')[0]):undefined;
const ref=[...firstSeeds,...seeds].map(seed=>trial('control',seed,[]).taken);
const center=(samples:number[][])=>metrics.map((_,i)=>median(samples.map(p=>p[i])));
const spells=solo.map(([id])=>{
  const s=SPELLS[id],group=s.tier===0?'base5':s.tier===1?'evo':'fus';
  const first=loadBatch(hash,{id,level:s.maxLevel}).runs.slice(0,firstSeeds.length);
  assert.deepEqual(first.map(r=>r.seed),firstSeeds,id+' 기준 표본 누락');
  const runs=loadSituation(hash,[id]) as Run[];
  const all=[...first,...runs],points=all.map(r=>vector(r,ref[r.seed-1],id));
  const samples=points.slice(0,first.length);
  const elite=clearStats(all.map(r=>r.results.elite)),warden=clearStats(all.map(r=>r.results.warden));
  return {id,group,raw:center(samples),fresh:center(points.slice(first.length)),samples,runs,elite,warden};
});
const get=(id:string)=>spells.find(r=>r.id===id)!;
const pairRows=combos.map(([a,b])=>{
  const ab=loadSituation(hash,[a,b]),ba=loadSituation(hash,[b,a]);
  const values=duoTests.map(k=>{
    const point=(i:number)=>({a:performance(get(a).runs[i].results[k],k),b:performance(get(b).runs[i].results[k],k),
      ab:performance(ab[i].results[k],k),ba:performance(ba[i].results[k],k)});
    const samples=seeds.map((_,i)=>point(i));
    // 4개 기존 조합은 앞선 30개 시드에서도 같은 방법으로 확인했다.
    if(k==='horde'&&pairs.some(([x,y])=>x===a&&y===b)){
      const first=loadPair(hash,a,b).slice(0,firstSeeds.length);
      assert.equal(first.length,firstSeeds.length);
      samples.push(...first.map((r,i)=>({a:get(a).samples[i][1],b:get(b).samples[i][1],
        ab:performance(r.ab,k),ba:performance(r.ba,k)})));
    }
    return gain(samples);
  });
  return {id:a,a:SPELLS[a].nameKo,b:SPELLS[b].nameKo,values};
});
function defenseRows(id:string){
  const d:{hash:string;id:string;runs:ReturnType<typeof defense>[]}=JSON.parse(file(defensePath(hash,id)));
  assert.equal(d.hash,hash);assert.equal(d.id,id);assert.deepEqual(d.runs.map(r=>r.seed),seeds);
  assert(d.runs.every(r=>r.taken>=0&&r.heal>=0&&(id!=='none'||r.taken>0)));
  return d.runs;
}
const refDef=defenseRows('none');
const defenses=targets.slice(1).map(id=>{
  const rows=defenseRows(id);
  return {id,taken:median(rows.map(r=>r.taken)),heal:median(rows.map(r=>r.heal)),kills:median(rows.map(r=>r.kills)),
    reduction:median(rows.map((r,i)=>100*(1-r.taken/refDef[i].taken)))};
});
function boss(id:string){
  const d:{hash:string;id:string;results:Fight[]}=JSON.parse(file(matrixPath(hash,id)));
  assert.equal(d.hash,hash);assert.equal(d.id,id);assert.equal(d.results.length,cases.length);
  const r=d.results;
  cases.forEach(({seed,wards,waves},i)=>{
    const t=r[i];
    assert(t.id===id&&t.seed===seed&&t.waves===waves&&t.wards===wards&&t.pool>0&&t.seconds>0&&t.seconds<=300&&t.casts>0);
    assert(['dead','win','timeout'].includes(t.outcome));
    const pool=(w:boolean)=>r.find(t=>t.seed===seed&&t.waves===w&&t.wards===wards)!.pool;
    assert.equal(pool(true),pool(false));
    if(wards)assert(t.pool>r.find(x=>x.seed===seed&&!x.wards&&x.waves===waves)!.pool);
  });
  let held:Fight[]=[];
  if(checkCast.includes(id)){
    const h=JSON.parse(file(castPath(hash,id)));
    assert.equal(h.hash,hash);assert.equal(h.id,id);
    held=h.results;
    const control=r.filter(t=>t.wards===t.waves);
    assert.equal(held.length,control.length);
    held.forEach((t,i)=>{
      const c=control[i];
      assert(t.seed===c.seed&&t.waves===c.waves&&t.wards===c.wards&&t.id===id&&t.pool===c.pool);
      assert(t.casts>0&&t.seconds>0&&t.seconds<=300&&['dead','win','timeout'].includes(t.outcome));
    });
  }
  return [false,true].flatMap(w=>[false,true].map(v=>{
    const group=r.filter(t=>t.waves===w&&t.wards===v);
    const wins=group.filter(t=>t.outcome==='win'),dead=group.filter(t=>t.outcome==='dead').length;
    const other=held.filter(t=>t.waves===w&&t.wards===v);
    const heldWins=other.filter(t=>t.outcome==='win');
    const rate=(samples:Fight[])=>median(samples.map(t=>60*t.casts/t.seconds));
    return {casts:rate(group),hold:other.length?{casts:rate(other),wins:heldWins.length,time:heldWins.length?median(heldWins.map(t=>t.seconds)):null}:null,
      wins:wins.length,dead,timeout:group.length-wins.length-dead,time:wins.length?median(wins.map(t=>t.seconds)):null};
  }));
}
const rows=['fus','evo','base5'].flatMap(group=>{
  const same=spells.filter(r=>r.group===group);
  return assess(same,same.map(s=>({id:s.id,raw:s.fresh}))).map(r=>{
    const id=r.id;
    const pair=pairRows.filter(p=>p.id===id&&p.values.some(v=>v.wins>=0.8*v.n&&v.delta>=0.2*Math.max(v.a,v.b)&&v.delta>0));
    const def=defenses.find(d=>d.id===id);
    const utility=def&&(def.heal>0||def.reduction>=20&&defenses.filter(o=>o.reduction>def.reduction).length<12);
    const evo=EVOLUTIONS.find(e=>e.from===id)?.to;
    const label=r.label!=='약세 검토'?r.label:pair.length?'조합 강점':utility?'방어·회복':evo?'진화 확인':r.label;
    const old=prior?.rows.find(t=>t.id===id);
    const comparison=old&&prior?.hash!==hash
      ?{...old.overall,elite:old.marks[2].after.rank,warden:old.marks[3].after.rank}:old?.comparison;
    return {...r,label,group,elite:get(id).elite,warden:get(id).warden,comparison,previous:old?.previous,history:old?.history,
      card:situationCard(id),name:SPELLS[id].nameKo,pair:pair.map(p=>p.b),def,evo,
      boss:group==='fus'?boss(id):undefined};
  });
});
assert.equal(rows.length,solo.length);
assert.equal(signature(),hash);
const data={rows:rankOverall(rows),overallWeights,cap,pairRows,hash,refDamage:median(refDef.map(r=>r.taken)),
  tuning:prior?.tuning,refresh:prior?.refresh};
const template=file('tools/sim/situationReport.html');
assert.equal(template.split('/*SITUATIONS*/').length,2);
writeFileSync(out+'.tmp',template.replace('/*SITUATIONS*/',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
renameSync(out+'.tmp',out);
console.log(out,rows.length,'종',pairRows.length,'조합',hash);
for(const r of rows.filter(t=>t.nLow>=3))console.log(r.name,r.label,r.pair.join(' · '));

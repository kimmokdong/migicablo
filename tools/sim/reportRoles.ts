// npm run balance:roles — 검증된 원자료만 사용한다. 실험 중단·코드 변경·표본 부족 시 이전 정식 보고서를 보존한다.
import { existsSync, readFileSync, writeFileSync, renameSync, readdirSync } from 'node:fs';
import { allLevels, counts, encounters, limits } from './spellTrial';
import { loadBatch, root, signature, type Manifest } from './measureSpells';
import { metrics, cap, weights, summarize, vector, percentile } from './roleScores';
import { pairs, loadPair } from './rolePairs';
import { ELEMENTS } from '../../src/data/elements';
import { EVOLUTIONS, SPELLS } from '../../src/data/spells';

const manifest:Manifest=JSON.parse(readFileSync(root+'/latest.json','utf8'));
const {hash,baseline,seeds}=manifest;
if(hash!==signature())throw Error('실험 코드가 달라졌습니다. npm run balance:measure 실행 필요');
if(!Number.isInteger(seeds)||seeds<1||baseline.length!==seeds||JSON.stringify(manifest.levels)!==JSON.stringify(allLevels))
  throw Error('마법 목록 또는 대조군 불일치');
const batches = allLevels.map(l=>{
  const b=loadBatch(hash,l);
  if(b.runs.length<seeds)throw Error('표본 부족 '+l.id);
  return {...b,runs:b.runs.slice(0,seeds)};
});
const groups=['base1','base2','base3','base4','base5','evo','fus'].map(key=>{
  const rows=batches.filter(b=>{
    const tier=SPELLS[b.id].tier;
    return key===(tier===0?'base'+b.level:tier===1?'evo':'fus');
  });
  const stats=summarize(rows,baseline);
  return stats.map((s,i)=>({
    ...s,group:key,element:s.elements.map(e=>ELEMENTS[e].nameKo).join(' · '),
    color:ELEMENTS[s.elements[0]].secondary,
    // 각 시드 원자료의 평가 입력. 종합점수 계산에는 반올림하지 않은 값을 쓴다.
    samples:rows[i].runs.map((r,j)=>vector(r,baseline[j],s.id)),
  }));
});
const records=groups.flat();
if(records.length!==allLevels.length)throw Error('마법 등급 누락');
// 다회차 성장 도입 전의 중립 전투 결과. 마법/레벨과 산식이 일치할 때만 비교한다.
const tuning=process.argv.includes('--tuning');
const before=JSON.parse(readFileSync(tuning?'tools/sim/rolesPreTuning.json':'tools/sim/rolesBaseline.json','utf8'));
const comparable=before.seeds===seeds && before.cap===cap &&
  JSON.stringify(before.weights)===JSON.stringify(weights) && JSON.stringify(before.metrics)===JSON.stringify(metrics);
if(tuning&&!comparable)throw Error('조정 전후 산식과 시드 수가 일치해야 합니다.');
const paired=(tuning?[]:pairs).flatMap(([a,b])=>{
  const samples=loadPair(hash,a,b).slice(0,seeds);
  if(samples.length!==seeds){
    if(seeds>=30)throw Error('조합 표본 부족 '+a+' + '+b+' · npm run balance:pairs -- --seeds '+seeds);
    return [];
  }
  const solo=(id:string)=>batches.find(x=>x.id===id&&x.level===SPELLS[id].maxLevel)!.runs;
  const left=solo(a),right=solo(b);
  const med=(f:(i:number)=>number)=>percentile(samples.map((_,i)=>f(i)),0.5)/limits.horde;
  const combined=(i:number)=>(samples[i].ab.kills+samples[i].ba.kills)/2;
  const delta=(i:number)=>combined(i)-Math.max(left[i].results.horde.kills,right[i].results.horde.kills);
  return [{a:SPELLS[a].nameKo,b:SPELLS[b].nameKo,soloA:med(i=>left[i].results.horde.kills),
    soloB:med(i=>right[i].results.horde.kills),ab:med(i=>samples[i].ab.kills),ba:med(i=>samples[i].ba.kills),
    gain:med(delta),wins:samples.filter((_,i)=>delta(i)>0).length}];
});
const dir=root+'/'+hash;
const playFile=readdirSync(dir).filter(f=>/^progression-\d+\.json$/.test(f))
  .sort((a,b)=>b.localeCompare(a,'en',{numeric:true}))[0];
const play=playFile ? JSON.parse(readFileSync(dir+'/'+playFile,'utf8')) : null;
if(play && (play.hash!==hash || play.results.length!==play.runs*6))throw Error('진행 시험 데이터 불일치');
const oneFile=dir+'/one-'+play?.runs+'.json';
if(play && existsSync(oneFile)){
  const one=JSON.parse(readFileSync(oneFile,'utf8'));
  const normal=play.results.filter((r:{difficulty:number;trained:boolean})=>!r.difficulty&&!r.trained);
  if(one.hash!==hash || one.runs!==play.runs || one.results.length!==normal.length ||
    normal.some((r:{seed:string;starter:string},i:number)=>{
      const other=one.results[i];
      return other.seed!==r.seed || other.starter!==r.starter || other.difficulty!==0 ||
        other.trained || other.fusions.length>1 || other.boss?.fusions>1;
    }))throw Error('융합 제한 시험의 맵 또는 시작 조건 불일치');
  play.one=one.results;
}
const soloFile=dir+'/single.json';
const single=existsSync(soloFile) ? JSON.parse(readFileSync(soloFile,'utf8')) : null;
if(single){
  const ids=new Set(records.filter(r=>r.group==='fus').map(r=>r.id));
  const expected=new Set<string>();
  if(single.hash!==hash || !Number.isInteger(single.runs) || single.runs<1 || single.runs>500)
    throw Error('융합 단독 시험 설정 불일치');
  for(const id of ids)for(const waves of [false,true])for(let n=1;n<=single.runs;n++)
    expected.add([id,waves,'single-fusion-'+n].join('/'));
  for(const r of single.results){
    if(typeof r.waves!=='boolean'||!expected.delete([r.id,r.waves,r.seed].join('/'))||
        !['win','dead','timeout'].includes(r.outcome)||!Number.isInteger(r.seconds)||r.seconds<1||r.seconds>300||
        !Number.isInteger(r.casts)||r.casts<0||!Number.isFinite(r.pool)||r.pool<=0)
      throw Error('융합 단독 시험 기록 오류');
  }
  if(expected.size)throw Error('융합 단독 시험 누락');
}
const data={hash,seeds,weights,cap,metrics,counts,limits,records,paired,before:comparable?before:null,play,single,
  evolutions:Object.fromEntries(EVOLUTIONS.map(e=>[e.from,e.to])),
  battles:seeds*(records.length*encounters.length+1+2*paired.length)};
const out=tuning?'docs/balance/spell-tuning.html':seeds>=30?'docs/balance/spell-roles.html':root+'/preview.html';
const template=readFileSync('tools/sim/roleReport.html','utf8');
const json=JSON.stringify(data,(_,v)=>typeof v==='number'?Number(v.toPrecision(9)):v).replaceAll('<','\\u003c');
if(template.split('/*ROLE_DATA*/').length!==2)throw Error('보고서 템플릿 오류');
writeFileSync(out+'.tmp',template.replace('/*ROLE_DATA*/',()=>json));
renameSync(out+'.tmp',out);
console.log(out,records.length,'개 레벨 조합 ·',data.battles,'회 ·',hash);

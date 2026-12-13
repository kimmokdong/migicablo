// 조정 전후 표에 쓰지 않은 배치로 재검증한다. 기존 30개 시드와 정식 측정 결과를 덮어쓰지 않는다.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SPELLS } from '../../src/data/spells';
import { root, signature, batchPath, loadBatch, type Run } from './measureSpells';
import { pairs } from './rolePairs';
import { encounters, trial, type Trial } from './spellTrial';
import { validate } from './roleScores';

export const firstSeeds=Array.from({length:30},(_,i)=>1+i);
export const seeds=Array.from({length:10},(_,i)=>firstSeeds.length+1+i);
export const solo=Object.values(SPELLS).map(s=>[s.id]);
export const combos=[...pairs,['venomHurricane','miasma'],['plagueThralls','chainLightning'],
  ['mudGolem','fireball'],['eventHorizon','fireball'],['meteorFall','fireball'],['stasisHex','fireball'],
  ['waterspout','fireball'],['abyssGate','fireball'],['graveGrasp','fireball'],['blazingBile','miasma'],
  ['blackFlame','fireball'],['gravityWell','fireball'],['eventHorizon','miasma'],['blazingBile','fireball'],
  ['crystalConductor','fireball'],['solarFocus','fireball'],['eclipse','fireball'],
  ['thunderDiscs','fireball'],['artificialSun','fireball'],['steamGeyser','fireball']];
export const duoTests=['horde','elite','boss'] as const;
const tasks=[...solo,...combos.flatMap(([a,b])=>[[a,b],[b,a]])];
const path=(hash:string,ids:string[])=>root+'/'+hash+'/situations/'+ids.join('-')+'.json';
// 이전 조정표의 요약값을 재사용하면 몬스터 변경 전후가 섞인다. 같은 버전의 원자료만 이어서 측정한다.
function measureFirst(hash:string,id:string){
  const slot={id,level:SPELLS[id].maxLevel},batch=loadBatch(hash,slot);
  const file=batchPath(hash,slot);
  for(const seed of firstSeeds.slice(batch.runs.length)){
    const results=Object.fromEntries(encounters.map(k=>[k,trial(k,seed,[slot])])) as Run['results'];
    const run={seed,results};
    validate(run,id);
    batch.runs.push(run);
    if(seed%5===0||seed===firstSeeds.length){
      if(signature()!==hash)throw Error('전투 규칙 변경');
      writeFileSync(file+'.tmp',JSON.stringify(batch));renameSync(file+'.tmp',file);
    }
  }
}
export type DuoRun={seed:number;results:Record<typeof duoTests[number],Trial>};
export function loadSituation(hash:string,ids:string[]):(Run|DuoRun)[]{
  const d=JSON.parse(readFileSync(path(hash,ids),'utf8'));
  if(d.hash!==hash||JSON.stringify(ids)!==JSON.stringify(d.ids)||d.runs.length!==seeds.length)
    throw Error('시험 조건 불일치 '+ids);
  d.runs.forEach((r:Run,i:number)=>{
    if(r.seed!==seeds[i])throw Error('시험 시드 불일치');
    if(ids.length===1)validate(r,ids[0]);
    else for(const k of duoTests){
      const t=r.results[k];
      if(!t||!(t.seconds>0&&t.casts>0&&t.hp>=0&&t.hp<=t.pool&&t.pool>0&&t.kills>=0))throw Error('조합 결과 오류 '+ids);
    }
  });
  return d.runs;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const shard=Number(process.argv[2]??0),n=Number(process.argv[3]??1);
  if(!Number.isInteger(n)||!Number.isInteger(shard)||shard<0||shard>=n)throw Error('분할 번호 오류');
  const hash=signature();
  mkdirSync(root+'/'+hash+'/situations',{recursive:true});
  for(let i=shard;i<tasks.length;i+=n){
    const ids=tasks[i],file=path(hash,ids);
    if(ids.length===1)measureFirst(hash,ids[0]);
    if(!existsSync(file)){
      const slots=ids.map(id=>({id,level:SPELLS[id].maxLevel}));
      const tests=ids.length===1?encounters:duoTests;
      const runs=seeds.map(seed=>({seed,results:Object.fromEntries(tests.map(k=>[k,trial(k,seed,slots)]))}));
      if(signature()!==hash)throw Error('전투 규칙 변경');
      writeFileSync(file+'.tmp',JSON.stringify({hash,ids,runs}));renameSync(file+'.tmp',file);
    }
    loadSituation(hash,ids);console.log(ids.join(' + '));
  }
}

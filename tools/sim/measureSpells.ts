// npm run balance:measure -- --seeds 30 --jobs 6
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { allLevels, encounters, trial, type Loadout, type Encounter, type Trial } from './spellTrial';

const file = fileURLToPath(import.meta.url);
export const root = 'tools/sim/out/roles';
export type Run = {seed:number; results:Record<Encounter,Trial>};
export type Batch = Loadout & { hash:string; runs:Run[] };
export type Manifest = {hash:string; seeds:number; baseline:number[]; levels:Loadout[]};
export function signature(){
  const hash=createHash('sha256');
  const paths=['src/core','src/data','src/sim','src/world'].flatMap(dir=>
    readdirSync(dir,{recursive:true,encoding:'utf8'}).filter(f=>f.endsWith('.ts')).map(f=>dir+'/'+f.replaceAll('\\','/')));
  for(const path of [...paths.sort(),'tools/sim/spellTrial.ts','tools/sim/measureSpells.ts']){
    hash.update(path).update(readFileSync(path,'utf8').replaceAll('\r\n','\n'));
  }
  return hash.digest('hex').slice(0,20);
}
function save(path:string,data:unknown){
  const tmp=path+'.'+process.pid+'.tmp';
  writeFileSync(tmp,JSON.stringify(data));
  renameSync(tmp,path);
}
export const batchPath=(hash:string,l:Loadout)=>root+'/'+hash+'/'+l.id+'-'+l.level+'.json';
export function loadBatch(hash:string,l:Loadout):Batch{
  const path=batchPath(hash,l);
  if(!existsSync(path)) return {...l,hash,runs:[]};
  const b:Batch=JSON.parse(readFileSync(path,'utf8'));
  if(b.hash!==hash||b.id!==l.id||b.level!==l.level||b.runs.some((r,i)=>r.seed!==i+1||encounters.some(k=>!r.results[k])))
    throw Error('저장된 데이터 불일치 '+path);
  return b;
}
type Job={hash:string;seeds:number;l:Loadout};
function run({hash,seeds,l}:Job){
  const b=loadBatch(hash,l);
  for(let seed=b.runs.length+1;seed<=seeds;seed++){
    const results={} as Run['results'];
    for(const k of encounters){
      try {results[k]=trial(k,seed,[l]);}
      catch(e){throw Error([l.id,l.level,k,seed,e].join(' '))}
    }
    b.runs.push({seed,results});
    if(seed%5===0||seed===seeds)save(batchPath(hash,l),b);
  }
}
function numberArg(key:string,def:number,max:number){
  const i=process.argv.indexOf(key);
  const n=i<0?def:Number(process.argv[i+1]);
  if(!Number.isInteger(n)||n<1||n>max)throw Error(key+' 정수 범위 1~'+max);
  return n;
}
async function main(){
  const seeds=numberArg('--seeds',30,1000);
  const jobs=numberArg('--jobs',Math.min(8,Math.max(1,availableParallelism()-2)),16);
  const hash=signature();
  mkdirSync(root+'/'+hash,{recursive:true});
  const queue=allLevels.filter(l=>loadBatch(hash,l).runs.length<seeds);
  let done=allLevels.length-queue.length;
  console.log(hash,'·',seeds,'시드 ·',jobs,'프로세스 ·',done,'/',allLevels.length,'완료');
  const baseline=Array.from({length:seeds},(_,i)=>trial('control',i+1,[]).taken);
  if(baseline.some(n=>!(n>0)))throw Error('제어 기준 피해 누락');
  const workers=Array.from({length:Math.min(jobs,queue.length)},()=>fork(file,['--worker'],{execArgv:['--import','tsx']}));
  try{
    await Promise.all(workers.map(child=>new Promise<void>((resolve,reject)=>{
      let finished=false;
      function next(){
        const l=queue.shift();
        if(l)child.send({hash,seeds,l});
        else{finished=true;child.disconnect()}
      }
      child.on('error',reject);
      child.on('exit',code=>finished&&code===0?resolve():reject(Error('측정 프로세스 종료 '+code)));
      child.on('message',()=>{console.log(++done+'/'+allLevels.length);next()});
      next();
    })));
    if(signature()!==hash)throw Error('실행 중 전투 코드가 바뀌었습니다. 다시 실행하세요.');
    const manifest:Manifest={hash,seeds,baseline,levels:allLevels};
    save(root+'/latest.json',manifest);
    console.log('측정 완료. npm run balance:roles');
  }finally{for(const child of workers)if(child.exitCode===null)child.kill()}
}
if(process.argv[1]===file){
  if(process.argv.includes('--worker'))process.on('message',(job:Job)=>{run(job);process.send!('ok')});
  else main().catch(err=>{console.error(err);process.exitCode=1});
}

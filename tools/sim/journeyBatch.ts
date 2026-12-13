// npm run balance:journey -- --maps 100 --paired 10 --careers 3 --rounds 20 --jobs 8
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { fresh, journey, type Plan, type Difficulty, type Sample } from './journey';
import { signature } from './measureSpells';

const file=fileURLToPath(import.meta.url);
export const root='tools/sim/out/journey';
export function fingerprint(){
  const hash=createHash('sha256').update(signature());
  for(const path of [file,'tools/sim/journey.ts','tools/sim/bots.ts','src/ui/progression.ts'])
    hash.update(readFileSync(path,'utf8').replaceAll('\r\n','\n'));
  return hash.digest('hex').slice(0,20);
}
export type Config={maps:number;paired:number;careers:number;rounds:number;matrix:boolean};
export type Job={key:string;plan:Plan;rounds:number};
export type Manifest={hash:string;config:Config;jobs:Job[]};
export function schedule(c:Config){
  if(![c.maps,c.paired,c.careers,c.rounds].every(x=>Number.isInteger(x)&&x>=0&&x<=1000)
     || !c.maps || !c.rounds || c.paired>c.maps)throw Error('맵 수, 비교 수, 회차 범위 확인');
  const jobs:Job[]=[];
  const base:Plan={seed:'',difficulty:0,training:'none',slow:false,strategy:'fusion',deck:0,tools:'both'};
  for(let i=0;i<c.careers;i++){
    jobs.push({key:'career-'+i,plan:{...base,seed:'career-'+i,training:'career'},rounds:c.rounds});
  }
  for(let i=0;i<c.maps;i++){
    const seed='level-test-'+i;
    const add=(key:string,params:Partial<Plan>)=>jobs.push({key:key+'-'+i,plan:{...base,seed,...params},rounds:1});
    add('base',{});
    if(i>=c.paired)continue;
    add('half',{training:'half'});add('full',{training:'full'});
    add('evolution',{strategy:'evolution'});add('mixed',{strategy:'mixed'});add('adaptive',{strategy:'adaptive'});add('slow',{slow:true});
    add('trial',{difficulty:1,training:'full'});add('collapse',{difficulty:2,training:'full'});
    for(const tools of ['both','reroll','banish','off'] as const)add('target-'+tools,{strategy:'target',tools});
    for(const deck of [1,2])add('deck-'+deck,{strategy:'target',deck});
    if(c.matrix){
      for(const training of ['none','half','full'] as const)for(const strategy of ['fusion','evolution','mixed'] as const)
        for(const slow of [false,true]){
          if((training==='none'&&(!slow||strategy==='fusion'))||(!slow&&strategy==='fusion'))continue;
          add(['matrix',training,strategy,Number(slow)].join('-'),{training,strategy,slow});
        }
    }
  }
  return jobs;
}
export function save(path:string,value:unknown){
  const tmp=path+'.'+process.pid+'.tmp';
  writeFileSync(tmp,JSON.stringify(value));renameSync(tmp,path);
}
type Task={hash:string;job:Job};
function pathFor({hash,job}:Task,i:number){return root+'/'+hash+'/'+job.key+'-'+i+'.json'}
export function load(task:Task,i:number):Sample{
  const d=JSON.parse(readFileSync(pathFor(task,i),'utf8'));
  if(d.hash!==task.hash||d.key!==task.job.key||d.i!==i)throw Error('기록 식별 오류');
  return d.r;
}
export function roundPlan(job:Job,i:number,meta:ReturnType<typeof fresh>):Plan{
  if(job.plan.training!=='career')return job.plan;
  return {...job.plan,seed:job.plan.seed+'-map-'+i,difficulty:Math.max(...meta.unlockedDifficulties) as Difficulty};
}
function run(task:Task){
  const meta=fresh();
  for(let i=0;i<task.job.rounds;i++){
    const plan=roundPlan(task.job,i,meta),path=pathFor(task,i);
    if(existsSync(path)){
      const row=load(task,i);
      if(JSON.stringify(plan)!==JSON.stringify(row.plan))throw Error('조건 불일치 '+path);
      meta.research={...row.before};meta.shards=row.remaining;
      for(const id of row.purchases)meta.research[id]=(meta.research[id]??0)+1;
      for(const unlock of row.unlocked)if(unlock.startsWith('diff.'))meta.unlockedDifficulties.push(Number(unlock.slice(5)));
      continue;
    }
    const r=journey(plan,meta);
    save(path,{hash:task.hash,key:task.job.key,i,r});
  }
}
function arg(key:string,fallback:number){
  const idx=process.argv.indexOf('--'+key);
  return idx<0?fallback:Number(process.argv[idx+1]);
}
async function main(){
  const maps=arg('maps',100);
  const config={maps,paired:arg('paired',Math.min(maps,10)),careers:arg('careers',3),
    rounds:arg('rounds',20),matrix:process.argv.includes('--matrix')};
  const hash=fingerprint(),jobs=schedule(config);
  const n=arg('jobs',Math.max(1,Math.min(8,availableParallelism()-2)));
  if(!Number.isInteger(n)||n<1||n>16)throw Error('--jobs 범위 1~16');
  mkdirSync(root+'/'+hash,{recursive:true});
  const queue=jobs.filter(job=>Array.from({length:job.rounds},(_,i)=>!existsSync(pathFor({hash,job},i))).some(Boolean));
  const size=jobs.reduce((a,j)=>a+j.rounds,0);
  console.log(hash,config,'총',size,'판 · 남은 작업',queue.length);
  let done=jobs.length-queue.length;
  const children=Array.from({length:Math.min(n,queue.length)},()=>fork(file,['--worker'],{execArgv:['--import','tsx']}));
  try{
    await Promise.all(children.map(child=>new Promise<void>((resolve,reject)=>{
      let closed=false;
      function next(){
        const job=queue.shift();
        if(job)child.send({job,hash});else{closed=true;child.disconnect()}
      }
      child.on('error',reject);
      child.on('exit',code=>closed&&code===0?resolve():reject(Error('측정 프로세스 종료 '+code)));
      child.on('message',key=>{if(++done%5===0||done===jobs.length)console.log(done+'/'+jobs.length,key);next()});
      next();
    })));
    if(fingerprint()!==hash)throw Error('실험 중 코드 변경');
    const manifest:Manifest={hash,config,jobs};
    save(root+'/latest.json',manifest);
    console.log('완료 · npm run balance:journey-report');
  }finally{for(const child of children)if(child.exitCode===null)child.kill()}
}
if(process.argv[1]===file){
  if(process.argv.includes('--worker'))process.on('message',(task:Task)=>{run(task);process.send!(task.job.key)});
  else main().catch(err=>{console.error(err);process.exitCode=1});
}

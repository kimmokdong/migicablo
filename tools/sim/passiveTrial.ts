// node --import tsx tools/sim/passiveTrial.ts [시드 수] [작업 수]
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { SPELLS } from '../../src/data/spells';
import { PASSIVES } from '../../src/data/passives';
import { trial, type Encounter } from './spellTrial';

const tests: Encounter[] = ['horde','elite','warden','boss'];
const attack = ['amplifier','deadeye','manaFlow','arcaneHaste','multicast','resonantChain','expansion','persistence','reactionCatalyst'];
const base = Object.values(SPELLS).filter(s => s.tier === 0).map(s => [s.id]);
const decks = [...base,
  ['fireball','frostLances','chainLightning','gravityWell'],
  ['tidalWave','chainLightning','stoneSpires','miasma'],
  ['galeBlades','umbralField','gravityWell','prismRay'],
  ['plasmaOrb','rimeSkimmer','fungalColony','gravityWell'],
];
const special: Record<string, string[]> = {
  hellfire: ['multicast','amplifier'], glacierLances: ['multicast','resonantChain','amplifier'],
  arcLash: ['resonantChain','amplifier'], plasmaOrb: ['multicast','amplifier'],
  infernoTornado: ['multicast','amplifier'], rimeSkimmer: ['multicast','amplifier'],
  plagueSpores: ['reactionCatalyst','persistence','amplifier'],
};
export type Case = { ids: string[]; encounter: Encounter; seed: number; focus: boolean; verify?: boolean };
// 처음 6개 시드와 겹치지 않게 극단값만 별도 확인한다.
export function followUp(seeds:number) {
  const jobs:Case[]=[];
  for(let seed=100;seed<100+seeds;seed++){
    for(const id of ['fireball','hellfire','frostLances','glacierLances','chainLightning','galeBlades']){
      jobs.push({ids:[id],encounter:id==='chainLightning'||id==='galeBlades'?'horde':'boss',seed,focus:true,verify:true});
    }
  }
  return jobs;
}
export function cases(seeds: number) {
  const jobs: Case[] = [];
  for (let seed=0; seed<seeds; seed++) {
    for (const encounter of tests) {
      for (const ids of decks) jobs.push({ids, encounter, seed, focus:false});
      if (encounter==='boss'||encounter==='horde')
        for(const id of Object.keys(special)) jobs.push({ids:[id], encounter, seed, focus:true});
    }
  }
  return jobs;
}
function measure(job: Case) {
  const {ids,encounter,seed,focus} = job;
  const loadout = ids.map(id=>({id,level:SPELLS[id].maxLevel}));
  const records: Record<string,number[]> = {};
  function run(id:string, level:number) {
    const r=trial(encounter,seed,loadout,id?{id,level}:undefined);
    records[id+level]=[encounter==='horde'? r.kills/r.seconds : r.hp/r.seconds, r.casts, r.mana, r.seconds];
  }
  run('',0);
  const check=ids[0]==='chainLightning'?'resonantChain':ids[0]==='galeBlades'?'expansion':'multicast';
  for (const id of job.verify?[check]:focus?special[ids[0]]:attack) {
    if ((focus || ['fireball','chainLightning','frostLances'].includes(ids[0]) && ids.length===1)
        && (encounter==='horde'||encounter==='boss') && ['multicast','resonantChain'].includes(id)) {
      for (let lv=1;lv<PASSIVES[id].maxLevel;lv++) run(id,lv);
    }
    run(id,PASSIVES[id].maxLevel);
  }
  return {...job,records};
}
export type Measured = ReturnType<typeof measure>;
const file=fileURLToPath(import.meta.url);
async function main() {
  const n=Number(process.argv[2]??6), workers=Number(process.argv[3]??8);
  if(!Number.isInteger(n)||n<1||!Number.isInteger(workers)||workers<1||workers>16) throw Error('실험 횟수 확인');
  const verify=process.argv.includes('--verify');
  const jobs=verify?followUp(n):cases(n), results:Measured[]=[];
  let next=0;
  const pool=Array.from({length:Math.min(workers,jobs.length)},()=>fork(file,['--worker'],{execArgv:['--import','tsx']}));
  try {
    await Promise.all(pool.map(c=>new Promise<void>((resolve,reject)=>{
      let closed=false;
      const send=()=>{if(next<jobs.length)c.send(jobs[next++]);else{closed=true;c.disconnect()}};
      c.on('message',(r:Measured)=>{
        results.push(r);
        if(results.length%50===0)console.log(results.length+'/'+jobs.length);
        send();
      });
      c.on('exit',code=>closed&&code===0?resolve():reject(Error('각인 시험 중단 '+code)));
      c.on('error',reject);
      send();
    })));
    results.sort((a,b)=>a.seed-b.seed||a.ids.join().localeCompare(b.ids.join())||a.encounter.localeCompare(b.encounter));
    const out='tools/sim/out';
    mkdirSync(out,{recursive:true});
    writeFileSync(out+(verify?'/passives-check.json':'/passives.json'),JSON.stringify(results));
    console.log('완료',results.length,'조건',results.reduce((sum,r)=>sum+Object.keys(r.records).length,0),'전투');
  } finally { for(const c of pool)if(c.exitCode===null)c.kill(); }
}
if(process.argv[1]===file) {
  if(process.argv[2]==='--worker') process.on('message',(job:Case)=>process.send!(measure(job)));
  else main().catch(e=>{console.error(e);process.exitCode=1});
}

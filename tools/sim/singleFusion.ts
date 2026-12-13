// npm run balance:single 후 npm run balance:roles. 융합 하나만으로 보스전을 끝낼 수 있는지 확인한다.
import { fileURLToPath } from 'node:url';
import { mkdirSync, renameSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { SPELLS } from '../../src/data/spells';
import { createSim } from '../../src/sim/sim';
import { makeArenaWorld } from '../../src/world/testWorld';
import { botInput, botObserve, createBot } from './bots';
import { root, signature } from './measureSpells';

const fusions = Object.values(SPELLS).filter(s => s.tier >= 3);
export const runs = 4;
export function fight(id: string, seed: string, waves: boolean, wards: boolean, world = makeArenaWorld(seed), hold = false) {
  world.pois = [];
  // 일반 적 출현과 보스의 추가 체력을 독립적으로 변경한다. 보스 자체 소환은 유지한다.
  world.calamity.wards = wards ? ['A', 'B'] : [];
  const sim = createSim({ seed, world, characterId: 'emberPilgrim', difficulty: 0, dev: { noSpawn: !waves } });
  sim.dev.removeSpell('fireball');
  sim.dev.grantSpell(id, 1);
  sim.dev.setTime(900);
  sim.dev.setLevel(11);
  sim.ctx.player.xpNext = Infinity;
  if (sim.player.spells.length !== 1 || sim.player.spells[0].id !== id) throw Error('장착 오류 ' + id);
  const bot = createBot(sim, 'kite', seed);
  sim.dev.triggerBoss(0, 0);
  const pool = Math.round(sim.ctx.enemies.hp[0]);
  if (!(pool > 0)) throw Error('보스 소환 실패');
  let frames = 0, casts = 0;
  for (; frames < 300 * 60 && sim.player.alive && !sim.ctx.progress.runOver; frames++) {
    if (sim.pendingOffer || sim.paused) throw Error('시험 중단 ' + id);
    const input=botInput(bot, sim);
    if(hold)input.cast=1; // 시전 판단만 바꾼 대조 시험. 이동·조준 정책은 동일하다.
    sim.step(input);
    const events = sim.drainEvents();
    botObserve(bot, events);
    for (const e of events) if (e.t === 'cast') casts++;
  }
  const outcome = sim.ctx.progress.bossDefeated ? 'win' : sim.player.alive ? 'timeout' : 'dead';
  return { id, seed, waves, wards, outcome, seconds: Math.round(frames / 60), casts, pool };
}
export type Fight=ReturnType<typeof fight>;
export const cases = [false,true].flatMap(waves=>[false,true].flatMap(wards=>
  Array.from({length:runs},(_,i)=>({waves,wards,seed:'single-fusion-'+(i+1)}))));
export const matrixPath=(hash:string,id:string)=>root+'/'+hash+'/boss-matrix/'+id+'.json';
function save(path:string,value:unknown){
  writeFileSync(path+'.tmp',JSON.stringify(value));renameSync(path+'.tmp',path);
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  const hash=signature();
  const dir=root+'/'+hash;
  mkdirSync(dir,{recursive:true});
  if(process.argv[2]==='--matrix'){
    const shard=Number(process.argv[3]??0),n=Number(process.argv[4]??1);
    if(!Number.isInteger(n)||!Number.isInteger(shard)||shard<0||shard>=n)throw Error('분할 번호 오류');
    mkdirSync(dir+'/boss-matrix',{recursive:true});
    for(let i=shard;i<fusions.length;i+=n){
      const id=fusions[i].id,path=matrixPath(hash,id);
      if(existsSync(path))continue;
      const results:Fight[]=[];
      // 같은 시드와 조건의 기존 두 시험이 있으면 재사용한다.
      const prev=dir+'/single.json';
      const old=existsSync(prev)?JSON.parse(readFileSync(prev,'utf8')):null;
      for(const {waves,wards,seed} of cases){
        const row:Fight|undefined=waves===wards&&old?.hash===hash&&old.runs===runs
          ?old.results.find((r:Fight)=>r.id===id&&r.seed===seed&&r.waves===waves):undefined;
        results.push(row?{...row,wards}:fight(id,seed,waves,wards));
      }
      if(signature()!==hash)throw Error('측정 중 전투 규칙 변경');
      save(path,{hash,id,results});console.log(id);
    }
  }else{
    const results:Fight[]=[];
    for(const {waves,wards,seed} of cases){
      if(waves!==wards)continue;
      const world=makeArenaWorld(seed);
      for(const {id} of fusions)results.push(fight(id,seed,waves,wards,world));
      console.log(seed,results.length,'회 완료');
    }
    if(signature()!==hash)throw Error('측정 중 전투 규칙 변경');
    save(dir+'/single.json',{hash,runs,results});
    console.log(dir+'/single.json',results.filter(r=>r.outcome==='win').length,'승');
  }
}

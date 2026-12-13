// 원거리 적에게 노출된 상황. 처치로 공격을 끊거나 피해를 막고 회복하는 능력까지 함께 본다.
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, writeFileSync, renameSync } from 'node:fs';
import { Rng } from '../../src/core/rng';
import { EnemyState } from '../../src/sim/api';
import { EF } from '../../src/sim/enemyStore';
import { SPELLS } from '../../src/data/spells';
import { setupTrial } from './spellTrial';
import { seeds } from './situationTrial';
import { root, signature } from './measureSpells';

export const targets=['none', ...Object.values(SPELLS).filter(s=>s.tier>=3).map(s=>s.id)];
export const defensePath=(hash:string,id:string)=>root+'/'+hash+'/defense/'+id+'.json';
export function defense(id:string,seed:number){
  const key='hexwisp-layout/'+seed;
  const rng=new Rng(key),start=rng.range(0,2*Math.PI);
  const sim=setupTrial(id==='none'?[]:[{id,level:1}],key);
  const {ctx}=sim,{player:p,enemies:e}=ctx;
  let taken=0,heal=0,casts=0,spawned=0;
  ctx.hooks.onPlayerHit.push((_,value)=>{taken+=value});
  for(let tick=0;tick<1200;tick++){
    let alive=0,nearest=-1,min=Infinity;
    for(let i=0;i<e.count;i++){
      if(e.state[i]!==EnemyState.Alive)continue;
      alive++;
      const d=(p.x-e.x[i])**2+(p.z-e.z[i])**2;
      if(d<min){min=d;nearest=i}
    }
    // 세 방향에 네 마리씩 배치하고 1초마다 빈자리 수만큼 보충한다.
    if(tick%60===0)for(let j=alive;j<12;j++){
      const a=start+Math.floor(spawned++/4)*Math.PI*2/3+rng.range(-0.19,0.19);
      const radius=rng.range(8.5,11.5),i=e.count;
      sim.dev.spawnEnemy('hexwisp',p.x+radius*Math.cos(a),p.z+radius*Math.sin(a),{ward:0,innate:0});
      if(e.count!==i+1)throw Error('원거리 적 소환 실패');
      e.state[i]=EnemyState.Alive;
      e.flags[i]|=EF.NoXp; // 회복 구슬 등 처치 보상은 제외한다.
      if(radius*radius<min){nearest=i;min=radius*radius}
    }
    // 회복량이 최대 체력에 잘리지 않도록 매 프레임 체력 절반에서 시작한다.
    p.hp=p.maxHp/2;
    sim.step({moveX:0,moveZ:0,dash:false,ultimate:false,interact:false,
      cast:nearest>=0&&id!=='none'?1:0,targetX:e.x[nearest]??p.x,targetZ:e.z[nearest]??p.z});
    for(const ev of sim.drainEvents()){
      if(ev.t==='playerHeal')heal+=ev.amount;
      if(ev.t==='cast')casts++;
    }
    if(!p.alive||sim.paused||ctx.progress.runOver)throw Error('원거리 시험 중단 '+id);
  }
  if(id==='none'?casts||heal||!taken:!casts)throw Error('시전 또는 대조군 확인 '+id);
  return {seed,taken,heal,casts,kills:sim.stats.kills};
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const hash=signature();
  mkdirSync(root+'/'+hash+'/defense',{recursive:true});
  for(const id of targets){
    const file=defensePath(hash,id);
    if(existsSync(file))continue;
    const runs=seeds.map(s=>defense(id,s));
    if(signature()!==hash)throw Error('전투 설정 변경');
    writeFileSync(file+'.tmp',JSON.stringify({hash,id,runs}));renameSync(file+'.tmp',file);
    console.log(id);
  }
}

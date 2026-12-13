// 기본 봇과 시전 버튼을 계속 누르는 방식을 같은 시드에서 대조한다.
import { SPELLS } from '../../src/data/spells';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { root, signature } from './measureSpells';
import { cases, fight } from './singleFusion';

export const checkCast=Object.values(SPELLS).filter(s=>s.tier>=3).map(s=>s.id);
export const castPath=(hash:string,id:string)=>root+'/'+hash+'/cast-check/'+id+'.json';
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const hash=signature();
  mkdirSync(root+'/'+hash+'/cast-check',{recursive:true});
  const shard=Number(process.argv[2]??0),n=Number(process.argv[3]??1);
  if(!Number.isInteger(n)||!Number.isInteger(shard)||shard<0||shard>=n)throw Error('분할 번호 오류');
  for(let i=shard;i<checkCast.length;i+=n){
    const id=checkCast[i];
    const path=castPath(hash,id);
    if(existsSync(path))continue;
    const results=cases.filter(c=>c.wards===c.waves).map(c=>fight(id,c.seed,c.waves,c.wards,undefined,true));
    if(signature()!==hash)throw Error('시험 중 전투 규칙 변경');
    writeFileSync(path+'.tmp',JSON.stringify({hash,id,results}));renameSync(path+'.tmp',path);
    console.log(id,results.map(t=>t.outcome+' '+t.seconds+'초 '+t.casts+'회').join(' / '));
  }
}

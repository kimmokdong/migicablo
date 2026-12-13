// npm run balance:pairs — 단독 점수와 분리한 조건부 마법의 32마리 연속전. 슬롯 우선권이 달라지는 두 순서를 모두 측정한다.
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SPELLS } from '../../src/data/spells';
import { signature, root } from './measureSpells';
import { counts, limits, trial, type Trial } from './spellTrial';

export const pairs=[
  ['plagueThralls','fireball'],['plagueSpores','fireball'],
  ['toxicCurrent','miasma'],['toxicCondensate','miasma'],
] as const;
export interface PairRun {seed:number; ab:Trial; ba:Trial}
export function pairPath(hash:string,a:string,b:string){return root+'/'+hash+'/pair-'+a+'-'+b+'.json'}
export function loadPair(hash:string,a:string,b:string):PairRun[]{
  const path=pairPath(hash,a,b);
  if(!existsSync(path))return [];
  const rows:PairRun[]=JSON.parse(readFileSync(path,'utf8'));
  if(rows.some((r,i)=>r.seed!==i+1||[r.ab,r.ba].some(t=>!t||t.population!==counts.horde||t.seconds!==limits.horde||
    t.cleared!==false||![t.mana,t.hp,t.pool,t.casts,t.kills].every(Number.isFinite)||t.mana<=0||t.hp<0||t.hp>t.pool||
    t.pool<=0||t.casts<1||!Number.isInteger(t.kills)||t.kills<0)))
    throw Error('조합 표본 불일치 '+a+' '+b);
  return rows;
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  const hash=signature();
  mkdirSync(root+'/'+hash,{recursive:true});
  const arg=process.argv.indexOf('--seeds');
  const seeds=arg<0?30:Number(process.argv[arg+1]);
  if(!Number.isInteger(seeds)||seeds<1||seeds>1000)throw Error('시드 수 오류');
  for(const [a,b] of pairs){
    const path=pairPath(hash,a,b),runs=loadPair(hash,a,b);
    const x={id:a,level:SPELLS[a].maxLevel},y={id:b,level:SPELLS[b].maxLevel};
    for(let seed=runs.length+1;seed<=seeds;seed++){
      runs.push({seed,ab:trial('horde',seed,[x,y]),ba:trial('horde',seed,[y,x])});
      if(seed%5===0||seed===seeds){
        writeFileSync(path+'.tmp',JSON.stringify(runs));renameSync(path+'.tmp',path);
      }
    }
    console.log(a,b,seeds,'시드');
  }
}

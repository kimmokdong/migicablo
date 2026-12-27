// node --import tsx tools/sim/passiveReport.ts
import { readFileSync,writeFileSync } from 'node:fs';
import { xpNext } from '../../src/data/balance';
import { PASSIVES } from '../../src/data/passives';
import { COMBAT } from '../../src/data/reactions';
import { SPELLS } from '../../src/data/spells';
import { addXp,addShield,damagePlayer,updatePlayer } from '../../src/sim/player';
import { grantPassive } from '../../src/sim/mods';
import { setupTrial } from './spellTrial';
import { cases,followUp,type Measured } from './passiveTrial';

function equipped(id:string, level:number){
  const {ctx}=setupTrial([], 'passive/utility');
  for(let i=0;i<level;i++)if(!grantPassive(ctx,id))throw Error(id);
  return ctx;
}
const idle={moveX:0,moveZ:0,cast:0,dash:false,interact:false,ultimate:false};
// 장비에 따라 처치율이 달라지는 효과는 분리하고 회복, 보호막, 피해 감소는 게임의 함수를 쓴다.
function survive(id:string,level:number,rate:number){
  const c=equipped(id,level);
  for(let tick=1;tick<=7200;tick++){
    c.time=tick/60; c.tick=tick;
    updatePlayer(c,idle);
    if(rate && tick%(60/rate)===0)addShield(c,c.mods.shieldOnKill);
    if(tick%180===0) {
      if(!damagePlayer(c,12,undefined,0,0,'boss')) throw Error('피해 누락');
      if(!c.player.alive)return c.time;
    }
  }
  return null;
}
// 레벨업 직후 카드로 Lv2부터 연달아 투자한 가정. 획득 반경 효과는 별도.
function growth(level:number,goal:number){
  // 순례의 배율 1배에서 흡인석만의 효과를 비교한다.
  const {ctx:c}=setupTrial([], 'passive/utility', 0),p=c.player;
  p.level=1;p.xp=0;p.xpNext=xpNext(1);
  for(let n=1;n<goal;n++){
    if(n>=2 && n<=level+1 && !grantPassive(c,'lodestone')) throw Error('흡인석');
    addXp(c,xpNext(n));
  }
  return {level:p.level,progress:p.xp/p.xpNext};
}
// 레벨 문턱에서 정확히 카드를 사용하며, 줍는 경험치 단위의 반올림은 제외한 근삿값.
function breakEven(goal:number){
  let spent=0,raw=0;
  const cap=PASSIVES.lodestone.maxLevel;
  for(let n=1;n<goal+cap;n++){
    const bonus=n===1?0:PASSIVES.lodestone.levels[Math.min(n-2,cap-1)].xpGain??0;
    spent+=xpNext(n)/(1+bonus);
    if(n<goal)raw+=xpNext(n);
  }
  return Math.max(0,spent/raw-1);
}
function utility(){
  return Array.from({length:4},(_,lv)=>{
    const c=equipped('deadeye',lv), move=equipped('swiftstep',lv);
    updatePlayer(move,idle);
    const chance=COMBAT.critChance+c.mods.critChance, mul=COMBAT.critMul+c.mods.critMul;
    return { lv, crit:(1+chance*(mul-1))/(1+COMBAT.critChance*(COMBAT.critMul-1))-1,
      speed:move.player.moveSpeed,dash:move.player.dashCooldownMax,charges:move.player.dashChargesMax,
      xp:lv<=PASSIVES.lodestone.maxLevel ? [20,30,35,40,47].map(goal=>growth(lv,goal)) : [],
      ward:[0,1,2,3,4].map(n=>survive('ward',lv,n)),vitality:survive('vitality',lv,0) };
  });
}
function load(check:boolean) {
  const tests:Measured[]=JSON.parse(readFileSync('tools/sim/out/passives'+(check?'-check':'')+'.json','utf8'));
  const seeds=new Set(tests.map(r=>r.seed)).size;
  const keys=new Set((check?followUp:cases)(seeds).map(x=>JSON.stringify(x)));
  if(!seeds||tests.length!==keys.size) throw Error('불완전한 표본');
  for(const {records,...job} of tests) {
    if(!keys.delete(JSON.stringify(job)) || !records['0']?.[0] ||
      Object.values(records).some(r=>r.length!==4 || r.some(v=>!Number.isFinite(v)||v<0)))throw Error('조건 불일치');
    // 상한 변경 전 결과에서 특화 각인이 통째로 빠지거나 이전 단계를 완성으로 오인하지 않도록 한다.
    for (const key of Object.keys(records)) {
      if (key === '0') continue;
      const id = key.replace(/\d+$/, '');
      const cap = PASSIVES[id]?.maxLevel;
      if (!cap || !records[id + cap] || Number(key.slice(id.length)) > cap) {
        throw Error(`${id} 최대 단계 변경. passiveTrial.ts로 기본 시험과 --verify를 다시 실행하세요.`);
      }
    }
  }
  return {tests,seeds};
}
const data={...load(false),check:load(true),utility:utility(),extra:[20,30,35,40,47].map(breakEven),names:Object.fromEntries(Object.entries(SPELLS).map(([id,s])=>[id,s.nameKo])),
  caps:Object.fromEntries(Object.entries(PASSIVES).map(([id,s])=>[id,s.maxLevel])),
  passives:Object.fromEntries(Object.entries(PASSIVES).map(([id,s])=>[id,s.nameKo]))};
const html=readFileSync('tools/sim/passiveReport.html','utf8').replace('/*RESULTS*/',()=>JSON.stringify(data));
writeFileSync('docs/balance/passive-balance.html',html);
console.table(data.utility.map(x=>({...x,xp:x.xp.map(p=>p.level).join('/'),ward:x.ward.join('/')})));

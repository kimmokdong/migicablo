// 실제 게임과 같은 60 Hz 생성 맵 시험. 기록은 이 도구에서만 수집한다.
import { Rng, RngStreams } from '../../src/core/rng';
import { ENEMY_TYPES, elementMultiplier } from '../../src/data/enemies';
import { pairKey } from '../../src/data/elements';
import { RESEARCH, researchIds, buyResearch, type Research, type ResearchId } from '../../src/data/research';
import { FUSIONS, SPELLS } from '../../src/data/spells';
import { createSim, type Sim } from '../../src/sim/sim';
import type { InputState, OfferCard } from '../../src/sim/api';
import { generateWorld } from '../../src/world';
import { awardRun } from '../../src/ui/progression';
import { DIRECTOR } from '../../src/data/director';
import { botInput, fusePartner, botObserve, createBot, createCardBot, scoreCard } from './bots';

export type Difficulty = 0|1|2;
export type Strategy = 'fusion'|'evolution'|'mixed'|'adaptive'|'target';
export type Plan = { seed:string; difficulty:Difficulty; strategy:Strategy; slow:boolean;
  training:'none'|'half'|'full'|'career'; deck:number; tools:'both'|'off'|'reroll'|'banish' };

const order:ResearchId[] = ['health','pickup','damage','experience','starter','move','regen','cooldown',
  'reroll','banish','mana','choice'];
export const steps = order.flatMap((_,i)=>order.filter(id=>RESEARCH[id].costs.length>i));
export const cost = researchIds.reduce((n,id)=>n+RESEARCH[id].costs.reduce<number>((a,b)=>a+b,0),0);
export function invest(meta:{shards:number;research:Research}){
  const bought:ResearchId[]=[];
  for(let i=Object.values(meta.research).reduce((a,b)=>a+b,0);i<steps.length;i++){
    if(!buyResearch(meta,steps[i])) break;
    bought.push(steps[i]);
  }
  return bought;
}
export function fresh(){
  return { research:{} as Research, shards:0, unlockedDifficulties:[0], unlockedCharacters:['emberPilgrim'],
    runs:0,wins:0,totalKills:0,bestWinTime:0,history:[],lastSeed:null };
}

export function observe(sim:Sim){
  const {ctx}=sim, e=ctx.enemies;
  const owners:string[]=[], first:number[]=[];
  const losses:Record<string,number>={}, attacks:Record<string,number>={}, bossLoss:Record<string,number>={};
  const enemies:Record<string,{spawn:number;kills:number;engaged:number;ttk:number;weak:number;resist:number;parts:number}>={};
  const periods=Array.from({length:5},()=>({kills:0,ttk:0,timed:0,lost:0,level:0,seconds:0}));
  const period=()=>periods[Math.min(4,Math.floor(ctx.time/300))];
  let fatal='',fatalAttack='';
  const add=(a:Record<string,number>,k:string,v:number)=>a[k]=(a[k]??0)+v;
  function enemy(i:number){
    const id=ENEMY_TYPES[e.type[i]].id;
    return enemies[id]??={spawn:0,kills:0,engaged:0,ttk:0,weak:0,resist:0,parts:0};
  }
  ctx.hooks.onSpawnProbe=(_,i)=>{
    owners[e.id[i]]=ENEMY_TYPES[e.type[i]].id;
    enemy(i).spawn++;
  };
  (ctx.hooks.onHit??=[]).push((_,i,spec)=>{
    const id=e.id[i], row=enemy(i);
    if(first[id]===undefined)first[id]=ctx.time;
    for(const el of spec.elements){
      const mul=elementMultiplier(e.type[i],e.mutation[i],el);
      row.parts++; if(mul<1)row.resist++; if(mul>1)row.weak++;
    }
  });
  ctx.hooks.onKill.push((_,i)=>{
    const row=enemy(i),t=first[e.id[i]],p=period();
    row.kills++;p.kills++;
    if(t!==undefined){
      row.ttk+=ctx.time-t;row.engaged++;
      if(e.elite[i]===0){p.timed++;p.ttk+=ctx.time-t}
    }
  });
  ctx.hooks.onDamageProbe=(_,lost,kind,owner,source,attack)=>{
    if(!(lost>0))return;
    const id=owners[owner]??(kind==='boss'?'shatteredGuardian':source);
    const key=id==='shatteredGuardian'?attack:kind;
    add(losses,id,lost);add(attacks,key,lost);period().lost+=lost;
    if(ctx.progress.bossActive)add(bossLoss,id,lost);
    if(lost>=ctx.player.hp){fatal=id;fatalAttack=key}
  };
  return ()=>{
    for(const [i,p] of periods.entries())p.seconds=Math.max(0,Math.min(300,sim.time-i*300));
    return {losses,attacks,bossLoss,enemies,periods,fatal,fatalAttack};
  };
}

export function journey(plan:Plan, account=fresh()){
  const {seed,difficulty,strategy,training,deck,tools}=plan,world=generateWorld(seed);
  if(training!=='career'){
    account.shards=training==='none'?0:training==='half'?Math.floor(cost/2):cost;
    invest(account);
  }
  const before={...account.research}, budget=account.shards;
  const sim=createSim({seed,world,difficulty,characterId:'emberPilgrim',chooseStarter:true,research:before});
  const starter=sim.starterChoices[0];
  if(!sim.chooseStarter(starter))throw Error(seed+' 시작 실패');
  if(deck)sim.ctx.rng.offers=new RngStreams(seed+'-deck-'+deck).get('offers');
  const main=SPELLS[starter].elements[0];
  const other=new Rng(seed+'/target').shuffle(sim.ctx.offers.pool.filter(el=>el!==main))[0];
  const target=FUSIONS[pairKey(main,other)].result;
  const mover=createBot(sim,'objective',seed);
  const picker=createCardBot(strategy==='evolution'?'evolve-greedy':strategy==='mixed'?'balanced':'no-evolve',seed);
  const finish=observe(sim);
  const timeline:{kind:string;id:string;seconds:number;level:number}[]=[];
  const fusions=()=>sim.player.spells.filter(s=>s.tier>=3).length;
  const snapshot=()=>({seconds:Math.round(sim.time),level:sim.player.level,hp:Math.round(sim.player.hp),
    fusions:fusions(),spells:sim.player.spells.map(s=>s.id+'@'+s.level),passives:sim.player.passives.map(p=>p.id+'@'+p.level)});
  let boss:ReturnType<typeof snapshot>|null=null;
  const cards={offers:0,rerolls:0,banishes:0,skips:0,early:0,helpful:0,targetShown:0,firstTarget:0};
  const levels:number[]=[];
  const sought=(c:OfferCard)=>c.id===target || ((c.kind==='newSpell'||c.kind==='spellLevel') &&
    (c.id===starter||c.elements[0]===other));
  const score=(c:OfferCard)=>{
    if(strategy==='evolution'&&(c.kind==='fuse'||c.kind==='legendary'))return -Infinity;
    if(strategy==='adaptive'&&c.kind==='evolve'&&c.consumes){
      const partner=fusePartner(sim,c.consumes[0]);
      const danger=sim.player.hp<sim.player.maxHp*0.45 || sim.ctx.progress.bossActive ||
        DIRECTOR.surges.some(w=>sim.time>=w.at-DIRECTOR.surgeWarning && sim.time<w.at+20);
      // 재료가 한 번 이내에 완성되면 기다리고, 위기 때는 먼 조합을 포기한다.
      return danger && (!partner || partner.level<4) ? 96 : -Infinity;
    }
    if(strategy==='target'&&!timeline.some(t=>t.id===target)){
      if(sought(c))return c.id===target?300:180+c.toLevel;
      if(c.kind==='fuse'&&c.elements.some(el=>el===main||el===other))return -Infinity;
    }
    return scoreCard(picker,sim,c);
  };
  function choose(){
    const initial=sim.pendingOffer!;
    cards.offers++;
    if(initial.reason==='levelUp'&&cards.early<10){
      cards.early++;
      if(initial.cards.some(sought))cards.helpful++;
    }
    for(let tries=0;tries<6;tries++){
      const o=sim.pendingOffer!;
      if(o.cards.some(c=>c.id===target)){cards.targetShown++;cards.firstTarget ||= sim.player.level}
      const sorted=o.cards.map(c=>({c,s:score(c)})).sort((a,b)=>b.s-a.s);
      const best=sorted[0],worst=sorted.at(-1);
      const seek=strategy==='target'&&!timeline.some(t=>t.id===target)&&!o.cards.some(sought);
      if(tries<5&&best&&(seek||best.s<25)){
        if(strategy==='target'&&o.canBanish&&(tools==='both'||tools==='banish')&&worst&&worst.s<30&&
          (worst.c.kind==='newPassive'||worst.c.kind==='newSpell')&&!sought(worst.c)){
          const prev=sim.player.banishes;sim.banishOffer(worst.c.key);
          if(sim.player.banishes<prev){cards.banishes++;continue}
        }
        if(o.canReroll&&(tools==='both'||tools==='reroll')&&tries<2){
          const prev=sim.player.rerolls;sim.rerollOffer();
          if(sim.player.rerolls<prev){cards.rerolls++;continue}
        }
      }
      if((!best||best.s===-Infinity)&&o.canSkip){sim.skipOffer();cards.skips++}
      else if(best)sim.chooseOffer(best.c.key);
      else throw Error('선택 불가 '+seed);
      return;
    }
  }
  let guard=0;
  const input:InputState={moveX:0,moveZ:0,dash:false,ultimate:false,interact:false};
  for(let i=0;i<21*3600&&!sim.ctx.progress.runOver&&sim.player.alive;){
    if(sim.pendingOffer){
      if(++guard>40)throw Error(seed+' 카드 처리 중단');
      choose();
    }else{
      guard=0;
      // 느린 반응은 0.25초마다 입력을 갱신하고 다음 프레임부터 대시 버튼을 놓는다.
      if(!plan.slow||i%15===0)botInput(mover,sim,input);
      else input.dash=false;
      sim.step(input);
      if(++i%18000===0)levels.push(sim.player.level);
    }
    const events=sim.drainEvents();
    botObserve(mover,events);
    for(const e of events)if(e.t==='spellChange'&&(e.change==='fuse'||e.change==='evolve'))
      timeline.push({kind:e.change,id:e.spellId,seconds:Math.round(sim.time),level:sim.player.level});
    if(!boss&&sim.bossActive)boss=snapshot();
  }
  const end=snapshot(),win=sim.ctx.progress.bossDefeated;
  const outcome=win?'win':sim.player.alive?'limit':'death';
  const {kills,sealsActivated:seals,time:seconds}=sim.stats;
  const collected=sim.player.shards;
  // 시간 제한은 실험이 중단된 것이므로 결과 보상을 가정하지 않는다.
  const {shards,unlocked}=outcome==='limit'?{shards:0,unlocked:[]}:awardRun(account,{
    victory:win,difficulty,kills,seals,seconds,collected,hasIce:sim.player.spells.some(v=>v.elements.includes('ice'))});
  const purchases=training==='career'?invest(account):[];
  const stats=finish();
  stats.periods.forEach((p,i)=>{if(p.seconds>0)p.level=levels[i]??end.level});
  return {plan,starter,target,weather:world.environment.weather,resonance:world.environment.resonance,
    before,budget,purchases,shards,remaining:account.shards,unlocked,collected,levels,boss,end,timeline,cards,
    outcome,kills,seals,...stats};
}
export type Sample=ReturnType<typeof journey>;

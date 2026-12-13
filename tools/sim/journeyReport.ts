// npm run balance:journey-report. 모든 판을 읽고 정산과 비교 조건을 검증한 뒤에만 보고서를 교체한다.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ENEMY_TYPES } from '../../src/data/enemies';
import { ELEMENTS } from '../../src/data/elements';
import { PASSIVES } from '../../src/data/passives';
import { SPELLS } from '../../src/data/spells';
import { RESEARCH } from '../../src/data/research';
import { KO } from '../../src/i18n/ko';
import { xpNext } from '../../src/data/balance';
import { awardRun } from '../../src/ui/progression';
import { cost, fresh, invest, steps, type Sample } from './journey';
import { fingerprint, root, roundPlan, schedule, load, type Manifest } from './journeyBatch';

const eq=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const sum=(a:number[])=>a.reduce((x,y)=>x+y,0);
export function validate(r:Sample){
  function check(ok:boolean,why:string){if(!ok)throw Error(r.plan.seed+' · '+why)}
  const {end,boss,periods,cards}=r;
  const secs=sum(periods.map(p=>p.seconds));
  const loss=sum(Object.values(r.losses));
  check(['win','limit','death'].includes(r.outcome)&&end.seconds>0&&end.seconds<=1260&&
    (r.outcome!=='limit'||end.seconds===1260)&&periods.length===5&&Math.round(secs)===end.seconds,'종료 시점 오류');
  check(r.outcome!=='win'||!!boss,'보스 미도달 승리');
  check((!boss||boss.seconds<=end.seconds)&&r.timeline.every(t=>t.seconds<=end.seconds&&t.level<=end.level&&!!SPELLS[t.id]),'마법 성장 기록 오류');
  check(r.outcome!=='death'||(end.hp===0&&!!r.fatal&&!!r.fatalAttack),'사망 원인 누락');
  check(!!SPELLS[r.starter]&&!!SPELLS[r.target]&&cards.helpful<=cards.early&&cards.early<=10,'카드 집계 오류');
  check((r.plan.tools!=='off'&&r.plan.tools!=='banish')||cards.rerolls===0,'다시 뽑기 사용 조건 오류');
  check((r.plan.tools!=='off'&&r.plan.tools!=='reroll')||cards.banishes===0,'카드 제외 사용 조건 오류');
  check(Math.abs(sum(Object.values(r.attacks))-loss)<1e-5&&Math.abs(sum(periods.map(p=>p.lost))-loss)<1e-5&&
    Object.entries(r.bossLoss).every(([k,v])=>!!boss&&r.losses[k]>=v-1e-5),'피격 합계 불일치');
  check(sum(Object.values(r.enemies).map(m=>m.kills))===r.kills&&sum(periods.map(p=>p.kills))===r.kills,'처치 합계 불일치');
  check(Object.values(r.enemies).every(m=>m.spawn>=m.kills&&m.kills>=m.engaged&&m.parts>=m.weak+m.resist&&m.ttk>=0),'적 집계 오류');
  check([...Object.values(cards),...Object.values(r.attacks),...Object.values(r.losses),...Object.values(r.bossLoss),
    ...periods.flatMap(p=>Object.values(p)),...Object.values(r.enemies).flatMap(m=>Object.values(m)),
    r.shards,r.budget,r.remaining,r.kills,r.seals,r.collected,end.level].every(v=>Number.isFinite(v)&&v>=0),'수치 오류');
}
export function collect(m:Manifest){
  if(m.hash!==fingerprint()||!eq(m.jobs,schedule(m.config)))throw Error('측정 코드 또는 시험 계획 불일치');
  const same=new Map<string,string>();
  const rows=[];
  for(const job of m.jobs){
    const account=fresh(),mode=job.plan.training;
    if(mode!=='career'){
      account.shards=mode==='full'?cost:mode==='half'?Math.floor(cost/2):0;
      invest(account);
    }
    for(let i=0;i<job.rounds;i++){
      const r=load({hash:m.hash,job},i);
      validate(r);
      if(!eq(roundPlan(job,i,account),r.plan)||!eq(account.research,r.before)||account.shards!==r.budget)
        throw Error('출발 상태 불일치 '+job.key);
      const condition=[r.starter,r.weather,r.resonance,r.target].join('/');
      if(same.has(r.plan.seed)&&same.get(r.plan.seed)!==condition)throw Error('비교 맵 불일치 '+job.key);
      same.set(r.plan.seed,condition);
      const {difficulty}=r.plan;
      const award=r.outcome==='limit'?{shards:0,unlocked:[]}:awardRun(account,{
        victory:r.outcome==='win',difficulty,seals:r.seals,kills:r.kills,seconds:sum(r.periods.map(p=>p.seconds)),
        collected:r.collected,hasIce:r.end.spells.some(s=>SPELLS[s.split('@')[0]].elements.includes('ice'))});
      const bought=mode==='career'?invest(account):[];
      if(!eq(bought,r.purchases)||!eq(award.unlocked,r.unlocked)||award.shards!==r.shards||account.shards!==r.remaining)
        throw Error('파편 정산 불일치 '+job.key);
      rows.push({...r,group:mode==='career'?job.key:job.key.replace(/-\d+$/,''),round:i+1});
    }
  }
  return rows;
}
export function report(m:Manifest){
  const rows=collect(m);
  const names:Record<string,string>={};
  for(const d of [...Object.values(SPELLS),...Object.values(PASSIVES),...ENEMY_TYPES,...Object.values(ELEMENTS)])
    names[d.id]=d.nameKo;
  for(const r of rows)names[r.weather]=KO['weather.'+r.weather]??r.weather;
  const template=readFileSync('tools/sim/journeyReport.html','utf8');
  const xp=[0,0];
  const maximum=Math.max(11,...rows.map(r=>r.end.level));
  for(let l=1;l<maximum;l++)xp.push(xp[l]+xpNext(l));
  const data={hash:m.hash,config:m.config,names,cost,steps,research:RESEARCH,xp,rows};
  if(template.split('/*JOURNEY*/').length!==2)throw Error('보고서 템플릿 오류');
  const json=JSON.stringify(data).replaceAll('<','\\u003c');
  const out=m.config.maps>=100&&m.config.paired>=10&&m.config.careers>=3&&m.config.rounds>=20?
    'docs/balance/journey.html':root+'/preview.html';
  writeFileSync(out+'.tmp',template.replace('/*JOURNEY*/',()=>json));
  renameSync(out+'.tmp',out);
  console.log(out,m.hash,rows.length,'판',m.config);
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  report(JSON.parse(readFileSync(root+'/latest.json','utf8')));
}

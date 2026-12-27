import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setupTrial, trial, allLevels, encounters, counts, limits, type Trial } from '../tools/sim/spellTrial';
import { validate, vector, weights, summarize, percentile, rankRange } from '../tools/sim/roleScores';
import type { Run } from '../tools/sim/measureSpells';
import { resonanceFactor, weatherMul } from '../src/sim/environment';
import { ELEMENT_IDS } from '../src/data/elements';
import { SPELLS } from '../src/data/spells';
import { DIRECTOR } from '../src/data/director';

const wind={id:'galeBlades',level:4};
test('단독 시험에서 캐릭터 특성과 공명·날씨·기본 화염구를 제거한다',()=>{
  const s=setupTrial([wind],'neutral-check');
  assert.equal(s.ctx.mods.rules.size,0);
  assert.deepEqual(s.player.spells.map(x=>x.id),[wind.id]);
  assert.equal(weatherMul(s.ctx,'beamLength'),1);
  for(const el of ELEMENT_IDS)assert.equal(resonanceFactor(s.ctx,el),0);
  assert.equal(s.ctx.env.objs.length,0);
  assert.equal(s.player.autoSlots,0);
  s.ctx.dev.neutralTrial=false;
  assert.equal(weatherMul(s.ctx,'beamLength'),1.1);
  assert.equal(resonanceFactor(s.ctx,s.ctx.env.resonance),1);
  assert.throws(()=>setupTrial([{id:'bad-id',level:1}],'bad'));
  assert.throws(()=>setupTrial([{id:'fireball',level:6}],'bad'));
  assert.equal(allLevels.length,Object.values(SPELLS).reduce((n,s)=>n+s.maxLevel,0));
});
test('지옥불의 최대 체력 비례 피해가 제어 대상을 없애지 않는다',()=>{
  const r=trial('control',1,[{id:'hellfire',level:1}]);
  assert.equal(r.kills,0);
  assert.equal(r.population,counts.control);
  assert.equal(r.hp,0);
});
test('동일 시드의 띄우기·피격 기록은 앞서 실행한 전투와 무관하다',()=>{
  const a=trial('control',2,[wind]);
  trial('control',3,[wind]);
  assert.deepEqual(trial('control',2,[wind]),a);
  const empty=trial('control',2,[]);
  assert.equal(empty.hp,0);
  assert.equal(empty.control,0);
  assert.ok(empty.taken>0);
  assert.ok(a.control>0);
});
test('초과 피해를 버리고, 처치하지 못한 시간 제한 전투는 부분 성과만 인정한다',()=>{
  const r=trial('warden',1,[{id:'plagueThralls',level:1}]);
  // 시련 10분, 두 봉인을 완료하고 세 번째에 진입. 감시자는 불안정과 봉인 추가 체력이 각각 1.5배다.
  const hpAtTenMinutes=DIRECTOR.difficulties[1].hp*1.45;
  assert.ok(Math.abs(r.pool-720*hpAtTenMinutes*1.5*1.5)<0.001);
  const elite=trial('elite',1,[{id:'plagueThralls',level:1}]);
  const midHp=[125,67,90].reduce((total,hp)=>total+Math.round(hp*1.69),0);
  assert.ok(Math.abs(elite.pool-midHp*hpAtTenMinutes*1.2*2.6*1.25)<0.001);
  assert.equal(r.cleared,true);
  assert.equal(r.kills,1);
  assert.equal(r.pool,r.hp);
  const boss=trial('boss',1,[{id:'fireball',level:1}]);
  assert.equal(boss.cleared,false);
  assert.equal(boss.seconds,limits.boss);
  assert.ok(boss.hp>0 && boss.hp<boss.pool && boss.taken>0);
});
test('대규모 전투는 32마리 밀도를 유지하고 소비 마나와 처치 후 소환을 집계한다',()=>{
  const r=trial('horde',1,[{id:'plagueThralls',level:1}]);
  assert.equal(r.population,32);
  assert.ok(r.mana>0 && r.casts>0 && r.triggers>0 && r.kills>32);
});

function sample(seed=1):Run{
  const results={} as Run['results'];
  for(const e of encounters)results[e]={seconds:limits[e],pool:1000,hp:500,mana:50,kills:e==='horde'?60:0,
    cleared:false,control:0.2,triggers:0,casts:5,taken:75,population:counts[e]};
  return {seed,results};
}
test('집중형이 첫 마나 차감 전에 전멸시킨 경우와 차감 뒤에 처치한 경우를 구분한다',()=>{
  const r=sample();
  const focus=[{id:'solarFocus',level:1}];
  // 첫 틱 전 처치 기록의 유효성은 몬스터 체력과 시드에 의존하지 않게 검사한다.
  r.results.small={...r.results.small,seconds:1/60,hp:r.results.small.pool,
    mana:0,casts:1,cleared:true,kills:counts.small,taken:0};
  validate(r,'solarFocus');
  assert.throws(()=>validate(r,'fireball'));
  r.results.small.casts=2;
  assert.throws(()=>validate(r,'solarFocus'));
  r.results.small=trial('small',3,focus);
  assert.ok(r.results.small.cleared && r.results.small.mana>0);
  validate(r,'solarFocus');
});
test('7개 지표는 HP 비율·처치 속도·개별 DPS·동일 시드 대조군·총 소모량으로 계산한다',()=>{
  const r=sample();
  assert.deepEqual(vector(r,100),[0.5/24,2,0.5/30,500/30,500/30,1.225,10]);
  assert.equal(weights.reduce((s,w)=>s+w),100);
  assert.equal(percentile([1,8,4,2],0.5),3);
  assert.throws(()=>vector(r,0));
  for(const change of [{mana:0},{casts:0},{hp:NaN},{hp:1001},{seconds:20},{population:31}]){
    const bad=sample();Object.assign(bad.results.horde,change);assert.throws(()=>validate(bad));
  }
});
test('한 지표에 의존하는 순위와 동률을 구분한다',()=>{
  const steady=Array(7).fill(100);
  const specialist=[90,300,90,90,90,90,90];
  assert.deepEqual(rankRange([steady,steady,specialist]),[
    {best:1,worst:2},{best:1,worst:2},{best:1,worst:3}]);
});
test('모든 마법이 같으면 지수가 100이고, 한 지표의 극단값은 가중 합산에서만 제한한다',()=>{
  const make=(id:string)=>({id,level:1,hash:'sample',runs:[sample(),sample(2)]});
  const group=['fireball','chainLightning','miasma'].map(make);
  const calc=()=>summarize(group,[100,100],10);
  assert.ok(calc().every(s=>s.total===100 && s.lo===s.hi));
  for(const r of group[0].runs)r.results.horde.mana=0.5;
  assert.equal(calc()[0].idx[6],10000);
  assert.equal(calc()[0].total,112);
  group[1].runs[1].seed=1;
  assert.throws(calc);
});

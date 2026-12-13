import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assess, gain, positions, rankOverall, overallWeights, clearStats } from '../tools/sim/situationScores';
import { trial } from '../tools/sim/spellTrial';
import { SPELLS } from '../src/data/spells';
import { situationCard } from '../tools/sim/situationCards';

test('감시자 비교표는 체력이 다른 표본을 거부하고 미처치를 30초 처치로 표시하지 않는다',()=>{
  const win=trial('warden',1,[{id:'whiteout',level:1}]);
  const timeout={...win,seconds:30,cleared:false,kills:0,hp:win.pool/2};
  assert.equal(win.cleared,true);
  assert.deepEqual(clearStats([timeout,win]),{pool:win.pool,n:2,kills:1,seconds:win.seconds});
  assert.equal(clearStats([timeout]).seconds,null);
  assert.throws(()=>clearStats([win,{...win,pool:573}]));
});
test('정예 3마리 중 일부만 처치한 경우는 전멸 성공 횟수에서 제외한다',()=>{
  const win=trial('elite',1,[{id:'plagueThralls',level:1}]);
  assert.equal(win.kills,3);
  const partial={...win,seconds:30,cleared:false,kills:2,hp:win.pool*0.8};
  assert.deepEqual(clearStats([partial,win]),{pool:win.pool,n:2,kills:1,seconds:win.seconds});
});
test('현재 마법 데이터만으로 모든 상황별 비교 카드를 생성한다',()=>{
  for(const id of Object.keys(SPELLS)){
    const {stats,effects}=situationCard(id);
    assert.ok(stats.length && effects.length,id);
    for(const [name,value] of [...stats,...effects]){
      assert.ok(name && value && !/undefined|NaN|\{/.test(value),id+' '+name);
    }
  }
});

const sample=(values:number[])=>Array.from({length:8},(_,i)=>({id:String(i),raw:i?Array(7).fill(100):values}));
test('한 분야만 독보적인 마법도 다른 네 분야의 열세로 상향 후보가 되지 않는다',()=>{
  const a=sample([45,60,70,50,200,100,100]);
  const r=assess(a,a)[0];
  assert.equal(r.label,'전투 특화');
  assert.equal(r.nLow,4);
  assert.equal(r.marks[4].after.rank,1);
  assert.equal(assess(a,sample([45,60,70,50,99,100,100]))[0].label,'강점 재확인');
});
test('제어·효율 특화와 전반적인 약세, 다방면 강세를 분리한다',()=>{
  for(const [v,label] of [
    [[55,50,40,50,65,115,100],'제어·효율 특화'],
    [[55,50,40,50,65,100,150],'제어·효율 특화'],
    [[55,50,40,50,65,100,100],'약세 검토'],
    [[125,125,125,125,90,90,90],'다방면 강세']
  ] as const){
    const rows=sample([...v]);
    assert.equal(assess(rows,rows)[0].label,label);
  }
});
test('동률은 공동 순위로 계산하고 누락·중복 표본은 거부한다',()=>{
  const rows=sample(Array(7).fill(100));
  assert.equal(positions(rows).get('5')![0].rank,1);
  assert.throws(()=>assess(rows,rows.slice(1)));
  assert.throws(()=>positions([...rows,rows[0]]));
});
test('조합은 슬롯 순서를 평균한 뒤 시드마다 더 강했던 단독 마법과 비교한다',()=>{
  const x=gain([{a:10,b:1,ab:8,ba:16},{a:3,b:15,ab:10,ba:14}]);
  assert.equal(x.wins,1);
  assert.equal(x.delta,-0.5);
  assert.throws(()=>gain([]));
});

test('종합은 항목별 상한과 표본 비율을 적용하고 등급별로 공동 순위를 매긴다',()=>{
  assert.equal(overallWeights.reduce((a:number,b)=>a+b,0),100);
  const row=(group:string,prior:number,fresh:number)=>({group,marks:overallWeights.map((_,k)=>({
    before:{index:k===1?prior:100},after:{index:k===1?fresh:100}
  }))});
  const list=rankOverall([row('fus',500,100),row('fus',100,180),row('fus',100,100),
    row('fus',100,100),row('fus',100,100),row('evo',100,180)]);
  assert.deepEqual(list.map(r=>r.overall.rank),[1,2,3,3,3,1]);
  assert.deepEqual(list.map(r=>r.overall.index),[115,105,100,100,100,100]);
  assert.throws(()=>rankOverall([row('fus',NaN,100)]));
  assert.throws(()=>rankOverall([{group:'fus',marks:[]}]));
});

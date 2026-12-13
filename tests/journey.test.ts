import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fresh, invest, cost, steps, observe } from '../tools/sim/journey';
import { schedule, roundPlan } from '../tools/sim/journeyBatch';
import { RESEARCH, researchIds } from '../src/data/research';
import { createSim, simHash } from '../src/sim/sim';
import { damagePlayer } from '../src/sim/player';
import { makeArenaWorld } from '../src/world/testWorld';

const seed='journey-observer';
const arena=()=>createSim({seed,characterId:'emberPilgrim',difficulty:0,world:makeArenaWorld(seed)});

test('같은 맵에서는 바꾸려는 조건만 바뀌며 교차 비교 18개와 위기 시 진화 전략은 중복되지 않는다',()=>{
  const cfg={maps:3,paired:2,rounds:4,careers:2,matrix:true};
  const jobs=schedule(cfg);
  assert.equal(new Set(jobs.map(j=>j.key)).size,jobs.length);
  const plans=jobs.map(j=>j.plan).filter(p=>p.seed==='level-test-0'&&p.strategy!=='target'&&p.difficulty===0);
  assert.equal(plans.filter(p=>p.strategy==='adaptive').length,1);
  assert.equal(plans.length,19);
  assert.equal(new Set(plans.map(p=>[p.slow,p.strategy,p.training].join())).size,19);
  assert.equal(jobs.filter(j=>j.plan.seed==='level-test-2').length,1);
  assert.throws(()=>schedule({...cfg,paired:4}));
  const account=fresh();
  assert.equal(roundPlan(jobs[0],0,account).difficulty,0);
  account.unlockedDifficulties.push(1);
  assert.equal(roundPlan(jobs[0],1,account).difficulty,1);
  assert.equal(roundPlan(jobs[0],1,account).seed,'career-0-map-1');
});

test('연구 구매는 남은 파편을 이월하고 정확히 전체 비용을 소비한다',()=>{
  const m=fresh();
  m.shards=9;assert.deepEqual(invest(m),[]);assert.equal(m.shards,9);
  m.shards++;assert.deepEqual(invest(m),['health']);assert.equal(m.shards,0);
  m.shards=cost-10;
  assert.deepEqual(invest(m),steps.slice(1));
  assert.equal(m.shards,0);
  for(const id of researchIds)assert.equal(m.research[id],RESEARCH[id].costs.length);
  m.shards=100;assert.deepEqual(invest(m),[]);assert.equal(m.shards,100);
});

test('측정기를 연결한 전투와 연결하지 않은 전투의 상태, 이벤트, 처치 수가 일치한다',()=>{
  const a=arena(),b=arena(),read=observe(b);
  const input={moveX:0,moveZ:0,dash:false,ultimate:false,interact:false,cast:1};
  for(let i=0;i<1500&&!a.paused;i++){
    a.step(input);b.step(input);
    assert.deepEqual(a.drainEvents(),b.drainEvents());
  }
  assert.equal(simHash(a),simHash(b));
  const stats=read();
  assert.ok(a.stats.kills>0);
  assert.equal(a.stats.kills,Object.values(stats.enemies).reduce((n,x)=>n+x.kills,0));
});

test('피해 원인은 보호막과 초과 피해를 빼고 적 고유 번호와 보스 패턴을 구분한다',()=>{
  const s=arena(),read=observe(s),{ctx}=s;
  s.dev.spawnEnemy('shardling',1,1);
  const p=ctx.player;
  p.shield=30;p.invuln=0;
  damagePlayer(ctx,10,undefined,0,0,'contact',ctx.enemies.id[0]);
  assert.equal(p.hp,p.maxHp);assert.deepEqual(read().losses,{});
  p.shield=0;p.invuln=0;
  damagePlayer(ctx,5,undefined,0,0,'contact',ctx.enemies.id[0]);
  assert.equal(read().losses.shardling,p.maxHp-p.hp);
  ctx.progress.bossActive=true;p.hp=3;p.invuln=0;
  damagePlayer(ctx,500,undefined,0,0,'boss',-1,'shatteredGuardian','sweepBeam');
  const r=read();
  assert.equal(r.attacks.sweepBeam,3);
  assert.deepEqual(r.bossLoss,{shatteredGuardian:3});
  assert.equal(r.fatal,'shatteredGuardian');
  assert.equal(r.fatalAttack,'sweepBeam');
});

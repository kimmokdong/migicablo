import test from 'node:test';
import assert from 'node:assert/strict';
import { CALAMITIES, WARDS, WARD_INFO, PATTERN_KEYS } from '../src/data/calamities';
import { CalamityBody } from '../src/render/calamityBody';
import { Box3, Mesh, Vector3 } from 'three';
import { makeArenaWorld } from '../src/world/testWorld';
import { createSim } from '../src/sim/sim';
import { hitEnemy } from '../src/sim/combat';
import { statusColumns } from '../src/sim/statuses';
import { EF } from '../src/sim/enemyStore';
import { killEnemy } from '../src/sim/deaths';

const input={cast:0,moveX:0,moveZ:0,dash:false,interact:false,ultimate:false};
function fight(type:string,wards:string[]=[],first?:string){
  const world=makeArenaWorld('forms');
  world.calamity={...world.calamity,type,aspect:'fire',wards,patterns:first?[first]:[]};
  const sim=createSim({seed:'forms',world,characterId:'emberPilgrim',difficulty:0,dev:{noSpawn:true,invincible:true}});
  sim.dev.triggerBoss(sim.player.x,sim.player.z+7);
  for(let j=0;j<45;j++)sim.step(input);
  const b=sim.ctx.boss;
  b.introT=0;
  if(first && first!=='pistonSlam')b.action=1; // 지정한 마법을 검사할 때만 고유기 차례를 건너뛴다.
  return sim;
}

test('재앙 4종의 20개 기술은 각각 선행 패턴이 되고, 개별 공격 판정과 경고가 있다',()=>{
  assert.equal(new Set(PATTERN_KEYS).size,20);
  for(const [type,cal] of Object.entries(CALAMITIES)){
    for(const skill of cal.patterns){
      const sim=fight(type,[],skill),b=sim.ctx.boss;
      assert.equal(b.type,type);
      assert.equal(b.order[0],skill);
      assert.deepEqual(new Set(b.order),new Set(cal.patterns));
      b.patternT=.001;
      sim.step(input);
      if(skill==='pistonSlam'){
        assert.equal(b.strike?.id,skill);
        assert.ok(b.strike!.wind>=1);
        continue;
      }
      const hazards=sim.ctx.fx.active.filter(f=>f.ownerId==='shatteredGuardian' && f.phase===0);
      assert.ok(hazards.length>0,skill);
      for(const f of hazards){
        assert.equal(PATTERN_KEYS[f.data[13]-1],skill);
        assert.ok(f.n[0]>=1 && (f.dmg>0 || f.n[8]>0),skill);
        assert.ok(Number.isFinite(f.x+f.z+f.radius) && f.radius>0,skill);
      }
      for(let i=0;i<182;i++)sim.step(input);
      assert.ok(!sim.ctx.fx.active.some(f=>f.ownerId==='shatteredGuardian'&&f.phase===0),skill);
    }
  }
});

test('F2 고유기 연습에서는 기관이 피스톤과 집게만 번갈아 쓰며 이후 일반 소환에 남지 않는다',()=>{
  const world=makeArenaWorld('drill');
  const sim=createSim({world,seed:'drill',characterId:'emberPilgrim',difficulty:0,dev:{noSpawn:true,invincible:true}});
  const x=sim.player.x,z=sim.player.z-8;
  sim.dev.triggerBoss(x,z,'elementalEngine',true);
  const order:string[]=[];
  for(let i=0;i<60*15;i++){
    sim.step(input);
    const b=sim.bossArena!;
    if(b.strike?.age===0)order.push(b.strike.id);
    assert.ok(!sim.fx.some(f=>f.ownerId==='shatteredGuardian'&&f.kind.startsWith('telegraph')));
  }
  assert.deepEqual(order,['pistonSlam','pincerSweep','pistonSlam']);
  sim.dev.dismissBoss!();
  sim.dev.triggerBoss(x,z,'rampantSun');
  assert.equal(sim.bossArena!.drill,false);
});

test('결계 효과 6종은 각자 활성화되고 없는 결계는 발동하지 않는다',()=>{
  assert.deepEqual(new Set(Object.keys(WARD_INFO)),new Set(WARDS));
  const run=(keys:string[])=>fight('shatteredGuardian',keys,'shardLance');
  const shield=run(['aegisShell','regenCore']),s=shield.ctx,idx=s.boss.hint;
  s.enemies.hp[idx]*=.7;
  const previous=s.enemies.hp[idx];
  s.boss.healAt=0;
  shield.step(input);
  assert.ok(s.enemies.shield[idx]>0 && s.enemies.hp[idx]>previous);
  s.enemies.shield[idx]=0;
  shield.step(input);
  assert.equal(s.enemies.shield[idx],0);
  s.boss.fightT=18; shield.step(input);
  assert.ok(s.enemies.shield[idx]>0);
  const hit=(sim:ReturnType<typeof run>)=>hitEnemy(sim.ctx,sim.ctx.boss.hint,{spellId:'fireball',slot:-1,elements:['fire'],amount:50,noCrit:true});
  const bare=run([]),prism=run(['elementalVeil','reflectPrism']);
  assert.ok(Math.abs(hit(prism)/hit(bare)-.75)<.001);
  prism.step(input); hit(prism); prism.step(input);
  assert.equal(prism.fx.filter(f=>f.data[12]===6).length,1);
  assert.equal(bare.ctx.boss.reflectPending,false);
  const brood=run(['hasteSigil','broodCrown']);
  bare.ctx.boss.patternT=brood.ctx.boss.patternT=.001;
  brood.ctx.boss.crownAt=0;
  bare.step(input);brood.step(input);
  assert.ok(brood.ctx.boss.patternT<bare.ctx.boss.patternT);
  assert.equal(bare.enemies.shield[bare.ctx.boss.hint],0);
  for(let j=0;j<85;j++)brood.step(input);
  const e=brood.enemies;
  let count=0;
  for(let j=0;j<e.count;j++)if(e.flags[j]&EF.Summoned){assert.ok(e.flags[j]&EF.NoXp);count++;}
  assert.equal(count,2);
});

test('전도 방전은 마른 적을 건너뛰고 사망 연출은 같은 위치에서도 적별 상태를 구분한다',()=>{
  const sim=createSim({seed:'witness',world:makeArenaWorld('witness'),characterId:'emberPilgrim',difficulty:0,dev:{noSpawn:true,invincible:true}});
  const p=sim.player;
  for(let j=0;j<3;j++)sim.dev.spawnEnemy('geode',p.x+j,p.z+5,{galleryHp:100000});
  for(let j=0;j<45;j++)sim.step(input);
  const e=statusColumns(sim.ctx.enemies);
  e.wetT[0]=e.wetT[2]=4;
  hitEnemy(sim.ctx,0,{amount:25,elements:['lightning'],spellId:'chainLightning',slot:-1,noCrit:true});
  const ev=sim.drainEvents().find(v=>v.t==='reaction'&&v.kind==='conductiveSurge');
  assert.ok(ev?.t==='reaction');
  assert.deepEqual(ev.targets?.filter((_,i)=>i%4===0),[e.id[0],e.id[2]]);
  e.x[1]=e.x[0];e.z[1]=e.z[0];e.frozenT[0]=1;e.shockT[1]=1;
  for(let j=0;j<2;j++)killEnemy(sim.ctx,j,'earth');
  assert.deepEqual(sim.drainEvents().filter(v=>v.t==='kill').map(v=>v.deathElement),['ice','lightning']);
});

test('태양의 날개는 조준선을 따라 비워 두고 양옆을 한 번씩만 타격한다',()=>{
  for(const side of [-1,0,1]){
    const sim=fight('rampantSun',[],'solarFlare'),c=sim.ctx,b=c.boss;
    b.patternT=0;
    sim.step(input);
    const fans=sim.fx.filter(f=>f.kind==='telegraphCone');
    assert.equal(fans.length,2);
    assert.equal(b.pose,'solarFlare');
    assert.ok(fans[0].dx*fans[1].dx+fans[0].dz*fans[1].dz<-.99);
    const hits:string[]=[];
    c.hooks.onDamageProbe=(_c,_d,_k,_id,_src,skill)=>hits.push(skill);
    sim.dev.setInvincible(false);
    if(side) {c.player.x=fans[0].x+side*6;c.player.z=fans[0].z;}
    for(let i=0;i<82;i++)sim.step(input);
    assert.deepEqual(hits,[]);
    for(let i=0;i<44;i++) {
      c.player.invuln=0;
      sim.step(input);
    }
    assert.deepEqual(hits,side?['solarFlare']:[]);
  }
});

test('첫 공격은 네 재앙이 각자 몸으로 시전하고, 장판 없이 움직이는 부위만 피해를 준다',()=>{
  for(const [type,id] of Object.entries({shatteredGuardian:'crystalOrbit',rampantSun:'solarDive',dimensionalCollapse:'voidClasp',elementalEngine:'pistonSlam'})){
    const sim=fight(type),c=sim.ctx,b=c.boss;
    b.patternT=0;
    const hits:string[]=[];
    c.hooks.onDamageProbe=(_c,_d,_k,_id,_src,skill)=>hits.push(skill);
    sim.step(input);
    const action=b.strike!;
    assert.equal(action.id,id);
    assert.equal(b.radius,21);
    assert.ok(!sim.fx.some(f=>f.kind.startsWith('telegraph')));
    sim.dev.setInvincible(false);
    const e=c.enemies;
    let moved=0;
    for(let i=0;i<Math.ceil(action.end*60);i++){
      c.player.invuln=0;
      sim.step(input);
      moved=Math.max(moved,Math.hypot(e.x[b.hint]-action.sx,e.z[b.hint]-action.sz));
      if(action.age<action.wind)assert.equal(hits.length,0,id);
      if(action.dealt)break;
    }
    assert.equal(action.dealt,true,id);
    assert.deepEqual(hits,[id]);
    if(type==='rampantSun'||type==='elementalEngine')assert.ok(moved>1.4);
  }
});

test('피스톤은 조준 후 이동을 추적하지 않고 고착 중 35% 추가 피해를 받는다',()=>{
  const sim=fight('elementalEngine'),c=sim.ctx,b=c.boss;
  const hit=()=>hitEnemy(c,b.hint,{spellId:'fireball',slot:-1,elements:['fire'],amount:50,noCrit:true});
  const initial=hit();
  b.patternT=0;
  sim.step(input);
  for(let i=0;i<45;i++)sim.step(input);
  const x=c.player.x,z=c.player.z;
  sim.dev.setInvincible(false);
  c.player.x+=6;
  for(let i=0;i<63;i++)sim.step(input);
  const arm=b.strike!.points[0];
  assert.ok(Math.hypot(arm.x-x,arm.z-z)<.02 && arm.up<.001);
  assert.equal(c.player.hp,c.player.maxHp);
  assert.equal(b.strike?.exposed,true);
  assert.ok(Math.abs(hit()/initial-1.35)<.001);
  for(let i=0;i<83;i++)sim.step(input);
  assert.equal(b.strike,null);
  assert.ok(Math.abs(hit()-initial)<.01);
});

test('손이 모일 때 공격 범위 밖으로 빠져나갈 수 있고 도약 이후의 깃은 이동한다',()=>{
  for(const type of ['dimensionalCollapse','rampantSun']) {
    const sim=fight(type),c=sim.ctx,b=c.boss;
    b.patternT=0;
    sim.dev.setInvincible(false);
    for(let i=0;i<125;i++){
      sim.step({...input,moveZ:i>=30&&type==='dimensionalCollapse'?-1:0,moveX:i>=30&&type==='rampantSun'?1:0});
    }
    assert.ok(!b.strike?.dealt);
    if(type==='rampantSun'){
      const bolts=sim.fx.filter(f=>f.kind==='enemyBolt');
      assert.equal(bolts.length,6);
      const x=bolts[0].x,z=bolts[0].z;
      sim.step(input);
      assert.ok(Math.hypot(x-bolts[0].x,z-bolts[0].z)>.1);
    }
  }
});

test('재앙 교체와 변신 후에도 관절 좌표가 유효하고 수호자와 모델이 겹치지 않는다',()=>{
  const body=new CalamityBody();
  for(const type of ['rampantSun','dimensionalCollapse','elementalEngine','shatteredGuardian']){
    const sim=fight(type),b=sim.ctx.boss;
    const custom=type!=='shatteredGuardian';
    for(const phase of [1,3]) for(const pose of CALAMITIES[type].patterns){
      b.pose=pose;b.phase=phase;
      for(const t of [0,1.02,1.36,2.8]){
        b.poseT=t;
        body.update(b,sim,0);
        assert.equal(body.root.visible,custom);
        if(!custom) {assert.equal(body.root.children.length,0);continue;}
        const size=new Box3().setFromObject(body.root).getSize(new Vector3());
        assert.ok(Number.isFinite(size.length()),type+' '+pose);
        // 위상 도약은 착지 순간 세로 균열로 좁혀진 뒤 원래 폭으로 돌아와야 한다.
        if(pose==='phaseBlink' && t===1.36) assert.ok(size.x>1 && size.x<5);
        else assert.ok(size.x>5 && size.x<21,type+' '+pose);
        let meshes=0;
        body.root.traverse(o=>{if(o instanceof Mesh) meshes++;});
        assert.ok(meshes<48);
      }
    }
  }
  body.clear();
});

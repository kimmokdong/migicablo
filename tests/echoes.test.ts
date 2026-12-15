import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Vector3 } from 'three';
import { CALAMITIES, PATTERN_KEYS } from '../src/data/calamities';
import { canFinish, CORE_PATTERNS, ECHOES, FINAL_SEED, finaleWorld, greeting, JOURNAL, lightStage, recordEcho, recordReturn, REGIONS } from '../src/data/echoes';
import { RESEARCH, researchIds } from '../src/data/research';
import { investedShards, RESTORATION } from '../src/data/sanctuary';
import { CalamityBody } from '../src/render/calamityBody';
import { createSim } from '../src/sim/sim';
import { SaveStore } from '../src/ui/saveStore';
import { generateWorld } from '../src/world';
import { SEAL_ARENAS } from '../src/world/types';

test('시설 복원 16회와 일지의 각 쪽이 대응하며 마지막 외형은 연구만으로 열리지 않는다',()=>{
  assert.equal(JOURNAL.length,16);
  assert.deepEqual(JOURNAL.map(p=>p.cost),RESTORATION.map(r=>r.cost));
  assert.ok(JOURNAL.every(p=>p.text));
  assert.deepEqual([0,49,50,239,240,600,845].map(lightStage),[0,0,1,1,2,2,2]);
  assert.deepEqual(Object.keys(ECHOES).sort(),[...SEAL_ARENAS].sort());
});

test('구버전 저장에 잔향을 중복 없이 더하고 패배와 첫 귀환을 구분한다',()=>{
  const store=new SaveStore(), m=store.meta;
  assert.equal(greeting(m),'');
  assert.equal(canFinish(m),false);
  recordEcho(m,'pass'); recordEcho(m,'pass');
  recordReturn(m,'shatteredGuardian',false);
  assert.equal(m.story?.regions.length,0);
  assert.match(greeting(m),/몇 번이고/);
  const remote=structuredClone(store.progress);
  remote.meta.story!.echoes.push('pass','unknown' as never);
  remote.meta.story!.regions.push('bogus');
  const next=new SaveStore();
  next.restoreRemote(remote,4);
  assert.deepEqual(next.meta.story?.echoes,['pass']);
  assert.deepEqual(next.meta.story?.regions,[]);
  next.meta.story!.welcomed=true;
  assert.match(greeting(next.meta),/다친 데/);
  next.meta.story!.pending=false;
  assert.equal(greeting(next.meta),'');
});

test('재앙 네 곳은 실제 고정 시드로 방문 가능하며 일반 생성기에 최종장이 섞이지 않는다',()=>{
  const m=new SaveStore().meta;
  assert.equal(CALAMITIES.echoCore,undefined);
  for(const r of REGIONS) {
    const w=generateWorld(r.seed,{startElement:'fire'});
    assert.equal(w.calamity.type,r.id);
    recordReturn(m,w.calamity.type,true);
    recordReturn(m,w.calamity.type,true);
  }
  assert.equal(m.story?.regions.length,4);
  recordReturn(m,'echoCore',true);
  assert.equal(m.story?.ending,false);
  for(const kind of SEAL_ARENAS.slice(1)) recordEcho(m,kind);
  assert.equal(canFinish(m),false);
  for(const id of researchIds) m.research[id]=RESEARCH[id].costs.length;
  assert.ok(investedShards(m.research)>=600);
  assert.equal(canFinish(m),false);
  recordEcho(m,SEAL_ARENAS[0]);
  assert.equal(canFinish(m),true);
  recordReturn(m,'echoCore',false);
  assert.equal(m.story?.ending,false);
  recordReturn(m,'echoCore',true);
  assert.equal(m.story?.ending,true);
  recordReturn(m,'echoCore',false);
  assert.equal(m.story?.ending,true);
});

test('잔향의 핵이 네 재앙의 기술과 공허의 아귀를 사용하고 광륜이 정상적으로 움직인다',()=>{
  const base=generateWorld(FINAL_SEED,{startElement:'fire'}), world=finaleWorld(base);
  assert.notEqual(base.calamity.type,'echoCore');
  assert.ok(Object.values(CALAMITIES).every(c=>c.patterns.some(p=>CORE_PATTERNS.includes(p))));
  const sim=createSim({world,seed:world.seed,characterId:'emberPilgrim',difficulty:0,dev:{noSpawn:true,invincible:true}});
  const input={cast:0,moveX:0,moveZ:0,dash:false,interact:false,ultimate:false};
  sim.dev.triggerBoss(sim.player.x,sim.player.z+7);
  const b=sim.ctx.boss, body=new CalamityBody();
  assert.equal(b.type,'echoCore');
  assert.deepEqual(b.order,CORE_PATTERNS);
  const moves=new Set<string>();
  for(let i=0;i<4200;i++){
    sim.step(input);
    if(!b.pose || moves.has(b.pose)) continue;
    moves.add(b.pose);
    body.update(b,sim,0);
    const size=new Box3().setFromObject(body.root).getSize(new Vector3());
    assert.ok(body.root.visible && size.length()>0 && Number.isFinite(size.length()));
    if(moves.size===CORE_PATTERNS.length+1) break;
  }
  assert.ok(moves.has('voidClasp'));
  for(const name of CORE_PATTERNS) assert.ok(PATTERN_KEYS.includes(name) && moves.has(name),name);
  body.clear();
});

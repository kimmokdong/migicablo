import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {AnimationMixer,Line3,Vector3} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import assert from 'node:assert/strict';
import {changePart,costumes,costumeIds,hasSuit,parts,styles,fullSet,sets,wear,price,wardrobeState} from '../src/data/skins';

test('기본 세트는 무료이며 모든 부위가 항상 채워진다',()=>{
  const w=wardrobeState({owned:['bad','Robe_ember'],equipped:fullSet('ember')});
  assert.deepEqual(w.equipped,{...fullSet('blue'),Robe:'ember'});
  assert.deepEqual(w.owned,['Robe_ember']);
  assert.equal(price(w,fullSet('blue')),0);
});
test('모든 유료 부위를 각각 구매한 뒤 기본 복장과 재교체해도 추가 차감하지 않는다',()=>{
  for(const id of styles.slice(1))for(const p of parts){
    const meta={wardrobe:wardrobeState(),shards:sets[id].cost};
    const piece={...fullSet('blue'),[p]:id};
    assert.ok(wear(meta,piece));
    assert.equal(meta.shards,0);
    assert.equal(price(meta.wardrobe,fullSet(id)),sets[id].cost*3);
    assert.ok(wear(meta,fullSet('blue')));
    assert.ok(wear(meta,piece));
    assert.deepEqual(wardrobeState(JSON.parse(JSON.stringify(meta.wardrobe))).equipped,piece);
    assert.equal(meta.wardrobe.owned.length,1);
  }
});
test('혼합 착용은 합산 결제한다. 잔액 부족과 잘못된 부위는 기존 상태를 유지한다',()=>{
  const m={wardrobe:wardrobeState(),shards:299};
  const mixed={Hood:'frost',Robe:'grove',Cape:'eclipse',Staff:'ember'} as const;
  assert.equal(price(m.wardrobe,mixed),300);
  assert.equal(wear(m,mixed),false);
  assert.equal(wear(m,{...mixed,Hood:'none'} as any),false);
  assert.equal(m.shards,299);
  assert.deepEqual(m.wardrobe,wardrobeState());
  m.shards++;
  assert.ok(wear(m,mixed));
  assert.equal(m.shards,0);
  assert.deepEqual(m.wardrobe.equipped,mixed);
});

test('인형옷은 한 벌만 결제하고 기존 세 부위와 새 지팡이를 함께 기억한다',()=>{
  for(const id of costumeIds){
    const m={wardrobe:wardrobeState(),shards:costumes[id].cost+sets.raven.cost+sets.grove.cost};
    const before=changePart(fullSet('blue'),'Hood','grove');
    assert.ok(wear(m,before));
    const draft={...fullSet('eclipse'),Staff:'blue' as const,costume:id};
    assert.equal(price(m.wardrobe,draft),costumes[id].cost);
    assert.ok(wear(m,draft));
    assert.ok(hasSuit(m.wardrobe,id));
    assert.equal(m.wardrobe.owned.length,2);
    const staff=changePart(m.wardrobe.equipped,'Staff','raven');
    assert.equal(price(m.wardrobe,staff),sets.raven.cost);
    assert.ok(wear(m,staff));
    assert.equal(m.shards,0);
    const saved=wardrobeState(JSON.parse(JSON.stringify(m.wardrobe)));
    assert.deepEqual(saved.equipped,{...before,Staff:'raven',costume:id});
    for(const p of ['Hood','Robe','Cape'] as const){
      const restored=changePart(saved.equipped,p,before[p]);
      assert.deepEqual(restored,{...before,Staff:'raven'});
      assert.ok(wear(m,restored));
      assert.ok(wear(m,saved.equipped));
      assert.equal(m.shards,0);
    }
  }
});

test('인형옷과 지팡이의 합산액이 부족하거나 잘못된 인형옷이면 구매하지 않는다',()=>{
  const draft={...fullSet('blue'),costume:'tabby' as const,Staff:'raven' as const};
  const m={wardrobe:wardrobeState({equipped:draft}),shards:204};
  assert.equal(price(m.wardrobe,draft),205);
  assert.equal(wear(m,draft),false);
  assert.equal(wear(m,{...draft,costume:'unknown'} as any),false);
  assert.equal(m.shards,204);
  assert.deepEqual(m.wardrobe,wardrobeState());
  m.shards++;
  assert.ok(wear(m,draft));
  assert.equal(m.shards,0);
  assert.equal(m.wardrobe.owned.length,2);
});

test('박쥐를 보유하던 저장은 비용 없이 수박옷으로 승계하고 기존 장비를 보존한다',()=>{
  const old={...fullSet('blue'),costume:'bat',Staff:'grove'};
  const w=wardrobeState({owned:['suit_bat','Staff_grove'],equipped:old as any});
  assert.deepEqual(w.equipped,{...old,costume:'melon'});
  assert.deepEqual(w.owned,['Staff_grove','suit_melon']);
  assert.equal(price(w,w.equipped),0);
  assert.deepEqual(wardrobeState(w),w);
  assert.deepEqual(wardrobeState({equipped:old as any}),wardrobeState());
  const stored=wardrobeState({owned:['suit_bat','suit_melon'],equipped:fullSet('blue')});
  assert.deepEqual(stored.owned,['suit_melon']);
  assert.deepEqual(stored.equipped,fullSet('blue'));
});

test('집중 시전 동안 지팡이와 오른손이 인형옷 후드 밖에 머문다',async()=>{
  const file=await readFile(new URL('../public/assets/models/char_pilgrim.glb',import.meta.url));
  const {scene,animations}=await new GLTFLoader().parseAsync(new Uint8Array(file).buffer,'');
  const mixer=new AnimationMixer(scene);
  const clip=animations.find(c=>c.name==='CastBig')!;
  mixer.clipAction(clip).play();
  const socket=scene.getObjectByName('SOCKET_head')!;
  const center=new Vector3(0,-.039,0);
  const local=(name:string)=>socket.worldToLocal(scene.getObjectByName(name)!.getWorldPosition(new Vector3()));
  // 후드 가로 반경 0.36에 손과 지팡이의 두께를 더한 여유를 확인한다.
  for(let i=0;i<=120;i++){
    const time=clip.duration*i/120;
    mixer.setTime(time);
    const tip=local('SOCKET_staff_tip');
    const shaft=new Line3(local('staff').lerp(tip,-.77),tip);
    const near=shaft.closestPointToPoint(center,true,new Vector3());
    assert.ok(near.distanceTo(center)>.39,time+'초에 지팡이가 후드에 접근함');
    assert.ok(local('handR').distanceTo(center)>.47,time+'초에 오른손이 후드에 접근함');
    if(time>=.42&&time<=.92)assert.ok(local('forearmR').x<-.4,time+'초에 팔꿈치가 후드 안으로 들어옴');
  }
});

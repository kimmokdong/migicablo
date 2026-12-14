import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells';
import { spellTraits, shotCount, pierces, jumps } from '../src/data/spellTraits';
import { makeArenaWorld } from '../src/world/testWorld';
import { generateWorld } from '../src/world/index';
import { Walk, walkAt } from '../src/world/types';
import { createSim } from '../src/sim/sim';
import { beginCast, CAST } from '../src/sim/spells/common';
import { hitEnemy } from '../src/sim/combat';
import { statusColumns } from '../src/sim/statuses';
import { grantPassive } from '../src/sim/mods';
import { EF } from '../src/sim/enemyStore';
import { EnemyState } from '../src/sim/api';
import { isWalkable } from '../src/sim/worldQuery';
import { SaveStore } from '../src/ui/saveStore';
import { breakdown, damageSources } from '../src/ui/damageSummary';

const input = { moveX:0, moveZ:0, cast:0, ultimate:false, dash:false, interact:false };
const make = (seed:string, world = makeArenaWorld(seed)) =>
  createSim({ seed, world, characterId:'emberPilgrim',difficulty:0,dev:{ invincible:true, noSpawn:true } });

test('마법 전체 분류와 각인 보너스 — 매 네 번 시전의 정수 합계가 원본 수의 증가율과 일치한다', () => {
  const sim = make('cast-ratios');
  const ctx = sim.ctx;
  assert.equal(Object.keys(SPELLS).filter(id => spellTraits(id).includes('투사체')).length, 9);
  for (const [id,def] of Object.entries(SPELLS)) {
    assert.ok(spellTraits(id).length, id);
    sim.dev.setSlot(0,id,def.maxLevel);
    const slot = ctx.spells.slots[0], p = def.levels[def.maxLevel-1];
    assert.equal(slot.id,id);
    for (const mult of [.25,.5,.75]) {
      ctx.mods.projectiles = ctx.mods.pierce = ctx.mods.chains = mult;
      const total = [0,0,0];
      for (let i=0;i<4;i++) {
        beginCast(ctx,0,slot,12);
        total[0]+=CAST.extra; total[1]+=CAST.pierce; total[2]+=CAST.chains;
      }
      assert.deepEqual(total,[shotCount(id,p),pierces(id,p),jumps(id,p)].map(v=>v*4*mult),id);
    }
  }
});

test('해일은 투사체 속도와 분열을 적용받지 않는다', () => {
  const sim=make('wave-class');
  sim.dev.setSlot(0,'tidalWave',1);
  sim.ctx.mods.projSpeed = 2;
  sim.ctx.mods.projectiles = 2;
  beginCast(sim.ctx,0,sim.ctx.spells.slots[0],12);
  assert.equal(CAST.speed,1);
  assert.equal(CAST.extra,0);
});

test('확장 술식이 융합 마법의 실제 공격 폭과 부채꼴 각도를 늘린다', () => {
  function measure(id: string, kind: string, level: number) {
    const sim = make('area-check');
    sim.dev.setSlot(0, id, 1);
    for (let n = 0; n < level; n++) grantPassive(sim.ctx, 'expansion');
    for (let step = 0; step < 80; step++) {
      sim.step({ ...input, cast: 1, moveX: 1, targetX: sim.player.x + 8, targetZ: sim.player.z });
      const effect = sim.fx.find(f => f.alive && f.kind === kind);
      if (effect) return kind === 'wailingGale' ? effect.length : effect.radius;
    }
    throw new Error(id + ' 발동 실패');
  }
  for (const [id, kind] of [['wailingGale','wailingGale'], ['venomHurricane','venomArm'],
      ['telluricSurge','telluricHead'], ['duneWake','dune']]) {
    const base = measure(id, kind, 0);
    assert.ok(base > 0 && measure(id, kind, 3) > base, id);
  }
});

test('흡인석 세 단계는 기본 6m에서 9, 12, 15m로 늘어난다', () => {
  const sim=make('pickup');
  for (const r of [6,9,12,15]) {
    if (r>6) grantPassive(sim.ctx,'lodestone');
    assert.equal(sim.playerStats().find(row=>row.key==='pickupRadius')?.value,r);
  }
});

test('발견 파편은 각 마법과 반응마다 한 번만 지급되고 도감 미리보기와 구분된다', () => {
  const store=new SaveStore(), before=store.meta.shards;
  store.discoverSpell('hellfire',1);
  assert.equal(store.discoverReward('spell','hellfire'),true);
  assert.equal(store.discoverReward('spell','hellfire'),false);
  assert.equal(store.discoverReward('reaction','steamBurst'),true);
  assert.equal(store.discoverReward('reaction','steamBurst'),false);
  assert.equal(store.meta.shards,before+2);
});

test('원소 증폭분과 연쇄 피해는 발동 마법에만 귀속되고 세계 효과는 한 줄로 합쳐진다', () => {
  for (const element of ['fire','lightning'] as const) {
    const sim=make('hit-'+element), c=sim.ctx, p=sim.player;
    for(let i=0;i<3;i++) sim.dev.spawnEnemy('geode',p.x+i,p.z+5,{galleryHp:100000});
    for(let j=0;j<45;j++) sim.step(input);
    const e=statusColumns(c.enemies);
    for(let j=0;j<3;j++) e.wetT[j]=4;
    const id=element==='fire'?'fireball':'chainLightning', key=element==='fire'?'evaporate':'conductiveSurge';
    hitEnemy(c,0,{ amount:25, elements:[element], spellId:id, slot:-1, noCrit:true });
    const st=sim.stats, d=breakdown(st,id), r=st.reactionDetails![id][key];
    assert.ok(r.damage>0);
    assert.equal(r.damage,d.reaction);
    assert.equal(r.targets,element==='fire'?1:3);
    assert.equal(st.reactionsBySpell![id][key],1);
    assert.ok(Math.abs(d.total-d.base-d.reaction)<1e-6 && d.base>0);
    assert.equal(st.damageBySpell.reaction,undefined);
    Object.assign(st.damageBySpell,{reaction:3, dot:20, world:10});
    assert.equal(damageSources(st).find(([k])=>k==='world')?.[1],33);
    assert.equal(damageSources(st).length,2);
  }
});

test('결계 전투 — 중앙 구조물이 사라지고 대시와 축소 이후에도 결계 안에 남는다', () => {
  const world=generateWorld('magicqa'), sim=make('magicqa',world), c=sim.ctx;
  const core=world.pois[c.pois.coreIdx], p=sim.player;
  p.x=core.x; p.z=core.z+8;
  sim.dev.spawnEnemy('geode',core.x,core.z+9);
  sim.dev.triggerBoss(); sim.dev.setNoSpawn(false);
  assert.ok(isWalkable(c,core.x,core.z,false));
  assert.ok(c.world!==world);
  const seen = new Set<number>();
  for(let j=0;j<3600;j++) {
    const b=c.boss;
    // 결계 축소 전후에도 바깥을 향해 달리고 고유기 재시전을 확인한다.
    if (b.action===2 && b.patternT<.1) {
      p.x=core.x; p.z=core.z-8;
    }
    if (j===1400) c.enemies.hp[b.hint]=c.enemies.maxHp[b.hint]*.29;
    sim.step({...input,moveZ:1,moveX:Math.sin(j/40)*.4,dash:j%100===0});
    if(b.strike)seen.add(b.action);
    assert.ok(Math.hypot(p.x-core.x,p.z-core.z)<=b.radius+.02);
    assert.equal(walkAt(c.world,p.x,p.z),Walk.Open);
    for(let k=0;k<c.enemies.count;k++) if(c.enemies.state[k]!==EnemyState.Dying)
      assert.ok(c.enemies.flags[k] & (EF.Boss|EF.NoXp));
  }
  assert.equal(c.boss.phase,3);
  assert.equal(c.boss.radius,18);
  assert.equal(c.stats.kills,0);
  assert.ok(seen.has(1) && seen.has(4) && seen.has(7),String([...seen]));
  sim.dev.dismissBoss();
  assert.equal(c.world,world);
});

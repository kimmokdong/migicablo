import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SPELLS } from '../src/data/spells';
import { PRIMARY_TRAITS, TRAITS, chainMasteryBonus, spellTraits, shotCount, pierces, jumps } from '../src/data/spellTraits';
import { makeArenaWorld } from '../src/world/testWorld';
import { generateWorld } from '../src/world/index';
import { Walk, walkAt } from '../src/world/types';
import { createSim } from '../src/sim/sim';
import { beginCast, CAST } from '../src/sim/spells/common';
import { chainFalloff, hitEnemy } from '../src/sim/combat';
import { applyStatus, statusColumns } from '../src/sim/statuses';
import { killEnemy } from '../src/sim/deaths';
import { A_HP } from '../src/sim/allies';
import { grantPassive } from '../src/sim/mods';
import { EF } from '../src/sim/enemyStore';
import { EnemyState } from '../src/sim/api';
import { isWalkable } from '../src/sim/worldQuery';
import { SaveStore } from '../src/ui/saveStore';
import { breakdown, damageSources } from '../src/ui/damageSummary';

const input = { moveX:0, moveZ:0, cast:0, ultimate:false, dash:false, interact:false };
const make = (seed:string, world = makeArenaWorld(seed)) =>
  createSim({ seed, world, characterId:'emberPilgrim',difficulty:0,dev:{ invincible:true, noSpawn:true } });

test('모든 마법은 주력 하나를 먼저 표시하고 보조 특성도 유지한다', () => {
  const ids = Object.values(PRIMARY_TRAITS).flatMap(list => list.split(' '));
  assert.deepEqual(ids.sort(), Object.keys(SPELLS).sort());
  for (const [tag, list] of Object.entries(PRIMARY_TRAITS)) {
    for (const id of list.split(' ')) assert.equal(spellTraits(id)[0], tag, id);
  }
  for (const [tag, list] of Object.entries(TRAITS)) {
    for (const id of list.split(' ')) assert.ok(spellTraits(id).includes(tag), id);
  }
  assert.equal(chainMasteryBonus('glacierLances'), .2);
  assert.equal(chainMasteryBonus('plasmaOrb'), .2);
  assert.equal(chainMasteryBonus('tidalWave'), 0);
});

test('연쇄 공명 마스터는 연쇄·관통 마법만 추가 강화하고 번개 감쇠를 절반으로 줄인다', () => {
  const sim = make('master-chain'), c = sim.ctx;
  c.dev.neutralTrial = true;
  sim.dev.spawnEnemy('geode', sim.player.x, sim.player.z + 5, { galleryHp: 100000 });
  for (let i = 0; i < 45; i++) sim.step(input);
  const hit = (id: string) => hitEnemy(c, 0, { amount: 100, elements: SPELLS[id].elements, spellId: id, slot: -1, noCrit: true });
  const base = ['chainLightning', 'frostLances', 'plasmaOrb', 'fireball'].map(id => ({
    id, amount: hit(id), preview: sim.spellStats!(id, 1)!.rows.find(r => r.key === 'dmg')!.value,
  }));
  for (let i = 0; i < 3; i++) grantPassive(c, 'resonantChain');
  assert.equal(chainFalloff(c, .9), .9);
  assert.ok(grantPassive(c, 'resonantChain'));
  assert.equal(chainFalloff(c, .9), .95);
  for (const {id, amount, preview} of base) {
    const ratio = id === 'fireball' ? 1.28 : 1.48;
    assert.ok(Math.abs(hit(id) / amount - ratio) < 1e-5, id);
    const current = sim.spellStats!(id, 1)!.rows.find(r => r.key === 'dmg')!.value;
    assert.ok(Math.abs(current / preview - ratio) < 1e-5, id);
  }
});

test('확장·지속 마스터는 실제 폭풍 반경과 수명, 중독, 처치 시 생성하는 소환물에 적용된다', () => {
  function measure(level: number) {
    const sim = make('master-time'), c = sim.ctx;
    sim.dev.setSlot!(0, 'galeBlades', 1);
    sim.dev.grantSpell('plagueThralls', 1);
    for (let n = 0; n < level; n++) {
      grantPassive(c, 'expansion');
      grantPassive(c, 'persistence');
    }
    sim.dev.spawnEnemy('geode', sim.player.x, sim.player.z + 8);
    for (let i = 0; i < 45; i++) sim.step(input);
    sim.step({ ...input, cast: 1 });
    const storm = sim.fx.find(f => f.kind === 'galeStorm')!;
    const e = statusColumns(c.enemies);
    applyStatus(c, 0, 'poison', 1, 6, 0);
    const duration = e.poisonT[0], dps = e.poisonDps[0];
    e.hexT[0] = 1;
    killEnemy(c, 0, null, { noDrop: true });
    const thrall = sim.fx.find(f => f.kind === 'plagueThrall')!;
    return [storm.radius, storm.life, duration, dps, thrall.life];
  }
  const base = measure(0);
  for (const [level, expected] of [[2, [1.24, 1.2, 1.16, 1, 1.2]], [3, [1.6, 1.7, 1.5, 1.2, 1.7]]] as const) {
    measure(level).forEach((v, i) => assert.ok(Math.abs(v / base[i] - expected[i]) < 1e-5, level + '단계 항목 ' + i));
  }
});

test('확장 마스터는 전격 폭우의 웅덩이를 바깥으로 밀지 않고 넓힌다', () => {
  function rain(level: number) {
    const sim = make('master-rain');
    sim.dev.setSlot!(0, 'stormDeluge', 1);
    for (let i = 0; i < level; i++) grantPassive(sim.ctx, 'expansion');
    for (let i = 0; i < 130; i++) sim.step({ ...input, cast: 1 });
    const pool = sim.fx.find(f => f.kind === 'puddle')!;
    return { x: pool.x, z: pool.z, radius: pool.radius };
  }
  const base = rain(0), full = rain(3);
  assert.ok(Math.hypot(full.x - base.x, full.z - base.z) < 1e-5);
  assert.ok(Math.abs(full.radius / base.radius - Math.sqrt(1.6)) < 1e-5);
});

test('진흙 골렘이 분열하면 지속 마스터에서 작은 골렘 두 마리도 수명 보너스를 받는다', () => {
  for (const level of [2, 3]) {
    const sim = make('master-golem');
    sim.dev.setSlot!(0, 'mudGolem', 1);
    for (let i = 0; i < level; i++) grantPassive(sim.ctx, 'persistence');
    for (let i = 0; i < 60 && !sim.fx.some(f => f.kind === 'mudGolem'); i++) {
      sim.step({ ...input, cast: 1, targetX: sim.player.x + 4, targetZ: sim.player.z });
    }
    const parent = sim.ctx.fx.active.find(f => f.alive && f.kind === 'mudGolem');
    assert.ok(parent, '진흙 골렘 소환');
    parent.n[A_HP] = 0;
    sim.step(input);
    const children = sim.fx.filter(f => f.kind === 'mudling');
    assert.equal(children.length, 2);
    for (const child of children) assert.ok(Math.abs(child.life - (level === 3 ? 10.2 : 6)) < 1e-5);
  }
});

test('마법 전체 분류와 각인 보너스 — 매 네 번 시전의 정수 합계가 원본 수의 증가율과 일치한다', () => {
  const sim = make('cast-ratios');
  const ctx = sim.ctx;
  assert.equal(Object.keys(SPELLS).filter(id => spellTraits(id).includes('발사')).length, 17);
  for (const [id,def] of Object.entries(SPELLS)) {
    assert.ok(spellTraits(id).length, id);
    sim.dev.setSlot!(0,id,def.maxLevel);
    const slot = ctx.spells.slots[0], p = def.levels[def.maxLevel-1];
    assert.equal(slot.id,id);
    for (const mult of [.25,.5,.75,1]) {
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

test('해일은 분열로 파동이 늘어나도 탄속이 변하지 않는다', () => {
  const sim=make('wave-class');
  sim.dev.setSlot!(0,'tidalWave',1);
  sim.ctx.mods.projSpeed = 2;
  sim.ctx.mods.projectiles = 1;
  beginCast(sim.ctx,0,sim.ctx.spells.slots[0],12);
  assert.equal(CAST.speed,1);
  assert.equal(CAST.extra,1);
});

test('분열 마스터는 전방 파동과 광선을 추가하고 역파·빙판·프리즘은 복제하지 않는다', () => {
  const cases = [
    ['tidalWave', 'tidalWave', 2, 1, 'count'], ['greatTsunami', 'tidalWave', 2, 1, 'count'],
    ['whiteout', 'whiteoutFront', 3, 1, 'count'], ['frozenTide', 'frozenWave', 2, 1, 'count'],
    ['prismRay', 'prismRay', 4, 2, 'beams'], ['sanctumPrisms', 'prismRay', 10, 5, 'beams'],
    ['flashRail', 'flashRail', 4, 2, 'rails'], ['rainbowLens', 'rainbowLens', 1, 0, 'rays'],
  ] as const;
  for (const [id, kind, count, extra, key] of cases) {
    const sim = make('split-' + id);
    sim.ctx.dev.neutralTrial = true;
    sim.dev.setSlot!(0, id, SPELLS[id].maxLevel);
    for (let i = 0; i < 4; i++) grantPassive(sim.ctx, 'multicast');
    const cast = { ...input, cast: 1, targetX: sim.player.x + 9, targetZ: sim.player.z };
    for (let i = 0; i < 40; i++) sim.step(cast);
    const active = sim.ctx.fx.active.filter(f => f.alive);
    const shots = active.filter(f => f.kind === kind);
    assert.equal(shots.length, count, id);
    assert.equal(shots.filter(f => f.splitPower === .65).length, extra, id);
    if (id === 'rainbowLens') {
      assert.equal(shots[0].data[0], 18);
      assert.equal(shots[0].data[19], 9);
    }
    if (id === 'tidalWave' || id === 'greatTsunami') {
      const [first, follow] = shots;
      assert.ok(Math.abs(follow.radius / first.radius - 1.25) < 1e-5);
      assert.ok(Math.abs(follow.n[0] - first.n[0] + 3) < 1e-5);
      assert.ok(Math.abs(follow.n[0] + follow.n[3] - first.n[0] - first.n[3]) < 1e-5);
      assert.equal(first.volley, follow.volley);
    }
    if (id === 'frozenTide') {
      const sheets = active.filter(f => f.kind === 'iceSheet');
      assert.equal(sheets.length, 1);
      assert.equal(shots[0].length, sheets[0].length);
      assert.ok(Math.abs(shots[1].length / shots[0].length - 1.25) < 1e-5);
    }
    if (id === 'sanctumPrisms') {
      const prisms = active.filter(f => f.kind === 'sanctumPrism');
      assert.equal(prisms.length, 1);
      assert.equal(prisms[0].splitPower ?? 1, 1);
    }
    const stat = sim.spellStats!(id, SPELLS[id].maxLevel)!.rows.find(r => r.key === key);
    assert.equal(stat?.value, id === 'rainbowLens' ? 18 : extra * 2, id);
  }
});

test('폭풍의 눈은 확장 후에도 기본 반경을 기준으로 성장한다', () => {
  const sim = make('storm-growth'), level = SPELLS.eyeOfStorm.maxLevel;
  sim.dev.setSlot!(0, 'eyeOfStorm', level);
  for (let i = 0; i < 3; i++) {
    grantPassive(sim.ctx, 'expansion');
    grantPassive(sim.ctx, 'persistence');
  }
  for (let i = 0; i < 180; i++) sim.step({ ...input, cast: 1 });
  const f = sim.ctx.fx.active.find(f => f.alive && f.kind === 'galeStorm')!;
  const p = SPELLS.eyeOfStorm.levels[level - 1];
  assert.ok(f.age > 1);
  assert.ok(Math.abs(f.radius - p.radius * (Math.sqrt(1.6) + p.grow * f.age / f.life)) < 1e-4);
  assert.ok(Math.abs(f.life - p.dur * 1.7) < 1e-4);
});

test('광선을 유지하며 조준을 바꿔도 분열 누적은 한 번만 계산한다', () => {
  const sim = make('prism-focus');
  sim.dev.setSlot!(0, 'prismRay', 1);
  grantPassive(sim.ctx, 'multicast');
  for (let i = 0; i < 37; i++) sim.step({ ...input, cast: 1, targetX: sim.player.x + 8, targetZ: sim.player.z + i / 10 });
  assert.equal(sim.ctx.spells.slots[0].remainder?.shots, .25);
});

test('연쇄 공명 마스터는 전염·전파·전이를 강화하고 포자 구름 생성 한도를 지킨다', () => {
  const sim = make('spore-spread');
  sim.ctx.dev.neutralTrial = true;
  sim.dev.setSlot!(0, 'plagueSpores', SPELLS.plagueSpores.maxLevel);
  for (let i = 0; i < 4; i++) grantPassive(sim.ctx, 'resonantChain');
  for (const id of ['blackFlame','plagueSpores','plagueFlood','fungalColony','blazingBile','wailingGale']) {
    assert.equal(chainMasteryBonus(id), .2, id);
  }
  const stat = (id: string, key: string) => sim.spellStats!(id, SPELLS[id].maxLevel)!.rows.find(r => r.key === key)?.value;
  assert.equal(stat('blackFlame', 'leaps'), 3);
  assert.equal(stat('blackFlame', 'leapR'), 10);
  assert.equal(stat('fungalColony', 'sprout'), .4);
  assert.equal(stat('plagueFlood', 'deathCells'), 8);
  for (let i = 0; i < 12; i++) sim.dev.spawnEnemy('geode', sim.player.x + i - 6, sim.player.z + 6);
  for (let i = 0; i < 45; i++) sim.step(input);
  const e = statusColumns(sim.ctx.enemies);
  for (let i = 0; i < 12; i++) {
    e.sporeT[i] = sim.ctx.time + 5;
    killEnemy(sim.ctx, i, null, { noDrop: true });
  }
  const clouds = sim.fx.filter(f => f.kind === 'miasmaMini');
  assert.equal(clouds.length, 10);
  assert.equal(clouds.length, stat('plagueSpores', 'burstCap'));
  assert.equal(clouds[0].radius, 3.75);
  assert.equal(clouds[0].radius, stat('plagueSpores', 'burstR'));
});

test('확장 술식이 융합 마법의 실제 공격 폭과 부채꼴 각도를 늘린다', () => {
  function measure(id: string, kind: string, level: number) {
    const sim = make('area-check');
    sim.dev.setSlot!(0, id, 1);
    for (let n = 0; n < level; n++) grantPassive(sim.ctx, 'expansion');
    for (let step = 0; step < 80; step++) {
      sim.step({ ...input, cast: 1, moveX: 1, targetX: sim.player.x + 8, targetZ: sim.player.z });
      const effect = sim.ctx.fx.active.find(f => f.alive && f.kind === kind);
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

test('흡인석은 두 단계에 걸쳐 6m에서 10.5m, 15m로 늘어나고 완성 시 레벨업 흡인이 열린다', () => {
  const sim=make('pickup');
  for (const r of [6,10.5,15]) {
    if (r>6) grantPassive(sim.ctx,'lodestone');
    assert.equal(sim.playerStats().find(row=>row.key==='pickupRadius')?.value,r);
    assert.equal(sim.ctx.mods.rules.has('levelVacuum'),r===15);
  }
  assert.equal(sim.ctx.mods.xpGain, .3);
  assert.equal(grantPassive(sim.ctx,'lodestone'),false);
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
  sim.dev.triggerBoss(); sim.dev.setNoSpawn!(false);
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
  sim.dev.dismissBoss!();
  assert.equal(c.world,world);
});

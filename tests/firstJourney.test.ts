import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setBindings } from '../src/core/bindings';
import { DEFAULT_CHARACTER } from '../src/data/characters';
import { EnemyState, SIM_DT } from '../src/sim/api';
import { createSim, simHash } from '../src/sim/sim';
import { FIRST_WORLD, guiding, journeyEnabled, learned, needsPrologue, offerGuide, remember, setJourney, suggestResearch } from '../src/ui/journey';
import { JourneyCoach } from '../src/ui/journeyCoach';
import { saveStore } from '../src/ui/saveStore';
import { generateWorld } from '../src/world';
import { makeArenaWorld } from '../src/world/testWorld';

const idle = { moveX:0, moveZ:0, dash:false, interact:false, ultimate:false, cast:0 };
const route = () => false;

function start() {
  saveStore.reset();
  remember('move','portal');
  const sim = createSim({ seed:'learn', characterId:DEFAULT_CHARACTER, difficulty:0, world:makeArenaWorld('learn'),
    dev:{ noSpawn:true, invincible:true }, chooseStarter:true });
  sim.chooseStarter(sim.starterChoices[0]);
  const guide = new JourneyCoach(sim);
  guide.tick(SIM_DT, route);
  return { sim, guide };
}

test('서장을 마치거나 건너뛰어도 정령은 남고, 다시 배우기 전에는 반복하지 않는다', () => {
  saveStore.reset();
  assert.ok(needsPrologue());
  remember('prologue');
  assert.ok(guiding() && !needsPrologue() && !learned('move'));
  setJourney(false);
  setJourney(true);
  assert.equal(needsPrologue(), false);
  setJourney(true, true);
  assert.ok(needsPrologue());
  remember('move');
  assert.equal(needsPrologue(), false);
  saveStore.reset();
  saveStore.updateMeta(m => { m.runs = 1; });
  assert.equal(needsPrologue(), false);
});

test('첫 여정의 폭우 속에서 번개를 쓰면 연습 시간을 준 뒤 원소 반응을 설명한다', () => {
  const world = generateWorld(FIRST_WORLD);
  const sim = createSim({ seed:FIRST_WORLD, characterId:DEFAULT_CHARACTER, difficulty:0, world, chooseStarter:true });
  assert.equal(world.environment.weather,'rain');
  assert.deepEqual([...sim.starterChoices].sort(),['chainLightning','fireball','tidalWave']);
  assert.equal(sim.chooseStarter('chainLightning'), true);
  const guide = new JourneyCoach(sim);
  saveStore.reset();
  remember('move');
  let hint = false, reacted = false, firstCast = -1;
  for (let i=0; i<1200 && !reacted; i++) {
    const e = sim.enemies, p = sim.player;
    let target = -1;
    for (let j=0; j<e.count; j++) {
      if (e.state[j] !== EnemyState.Alive || e.ally?.[j]) continue;
      if (Math.hypot(p.x-e.x[j],p.z-e.z[j]) < 12 && e.wet[j] > 0) { target = j; break; }
    }
    sim.step(target < 0 ? idle : { ...idle, cast:1, targetX:e.x[target], targetZ:e.z[target] });
    for (const event of sim.drainEvents()) {
      if (event.t === 'cast' && event.manualSlot === 0 && firstCast < 0) firstCast = i;
      guide.observe(event);
    }
    const cue = guide.tick(SIM_DT, route);
    if (!hint && cue?.key === '좌클릭') {
      assert.ok(guide.pace < 1);
      hint = true;
    }
    if (i === firstCast) assert.equal(guide.pace, 1);
    if (cue?.text.includes('전도 방전')) {
      assert.ok(firstCast >= 0 && (i - firstCast + 1) * SIM_DT >= 5);
      reacted = true;
    }
  }
  assert.ok(hint && reacted && learned('cast') && learned('react'));
  assert.ok(guide.pace < 1);
  guide.tick(1.5, route);
  assert.equal(guide.pace,1);
});

test('기존 기록은 자동 안내 제외, 끄기와 다시 배우기는 모험 기록을 보존한다', () => {
  saveStore.reset();
  assert.equal(journeyEnabled(), true);
  saveStore.updateMeta(m => {m.runs = 4; m.shards = 32;});
  assert.equal(journeyEnabled(),false);
  setJourney(true); remember('move','cast');
  setJourney(false); remember('react');
  assert.equal(guiding(),false);
  setJourney(true);
  assert.ok(learned('move') && learned('cast') && !learned('react'));
  setJourney(true,true);
  assert.ok(!learned('move') && !learned('cast'));
  assert.deepEqual([saveStore.meta.runs,saveStore.meta.shards],[4,32]);
});

test('연습 중에도 위험하면 감속하고 바꾼 대시 키를 표시하며 성공하면 바로 해제한다', () => {
  const { sim, guide } = start();
  sim.player.xp = 1;
  assert.equal(guide.tick(.1, route), undefined);
  const e = sim.enemies;
  sim.dev.spawnEnemy('shardling',sim.player.x+2,sim.player.z);
  assert.ok(e.count);
  e.state[0] = EnemyState.Alive;
  setBindings({dash:'KeyV'});
  try {
    assert.equal(guide.tick(SIM_DT, route)?.key,'V');
    assert.ok(guide.pace < 1);
    setJourney(false);
    assert.equal(guide.pace,1);
    assert.equal(guide.tick(SIM_DT,route),undefined);
    setJourney(true);
    sim.step({...idle, moveX:1, dash:true});
    sim.drainEvents().forEach(e => guide.observe(e));
    assert.ok(learned('dash'));
    assert.equal(guide.pace,1);
  } finally { setBindings({}); }
});

test('작은 결정 자동 획득과 선행 행동을 인식하고 조언이 실제 카드나 전투 기록을 바꾸지 않는다', () => {
  const {sim,guide} = start();
  remember('cast');
  sim.player.xp = 1;
  let routes = 0;
  const track = () => { routes++; return true; };
  const before = simHash(sim);
  assert.equal(guide.tick(.1, track), undefined);
  assert.equal(guide.tick(14, track), undefined);
  assert.equal(routes, 0);
  assert.match(guide.tick(1, track)!.text,/미니맵/);
  assert.match(guide.tick(6,track)!.text,/미니맵/);
  assert.equal(guide.tick(4,track), undefined);
  assert.equal(routes,1);
  assert.equal(simHash(sim),before);
  assert.ok(learned('xp'));
  sim.dev.forceOffer('levelUp');
  const offer = sim.pendingOffer!;
  const cards = structuredClone(offer.cards);
  const advice = offerGuide(offer,sim.player);
  assert.ok(advice && (!advice.key || cards.some(c=>c.key===advice.key)));
  assert.deepEqual(offer.cards,cards);
  assert.equal(offerGuide(offer,sim.player),undefined);
});

test('이미 오래 싸웠어도 첫 결정 직후에는 연습하며, 카드 선택 중에는 시간이 흐르지 않는다', () => {
  const {sim,guide} = start();
  remember('cast');
  guide.tick(20,route);
  sim.player.xp = 1;
  const track = () => true;
  assert.equal(guide.tick(.1,track),undefined);
  sim.dev.forceOffer('levelUp');
  assert.equal(guide.tick(40,track),undefined);
  sim.chooseOffer(sim.pendingOffer!.cards[0].key);
  assert.equal(guide.tick(3.9,track),undefined);
  assert.match(guide.tick(.2,track)!.text,/미니맵/);
});

test('먼저 봉인에 도착하면 즉시 안내하고, 완료 뒤에도 성장 선택은 한 번씩 설명한다', () => {
  const {sim,guide} = start();
  sim.player.xp = 1;
  remember('cast');
  assert.equal(guide.tick(.1,() => true),undefined);
  const seal = sim.poiViews().find(v => v.kind === 'seal')!;
  sim.player.x = seal.x; sim.player.z = seal.z;
  assert.equal(guide.tick(.1,route)?.key,'G');
  sim.step({...idle,interact:true});
  for(let n=0;n<seal.secondsTotal/SIM_DT+5 && !sim.sealsActivated;n++){
    sim.step(idle);
    sim.drainEvents().forEach(event => guide.observe(event));
  }
  assert.equal(sim.sealsActivated,1);
  assert.equal(sim.pendingOffer?.reason,'seal');
  assert.equal(guiding(),false);
  assert.equal(guide.tick(10,route),undefined);
  sim.chooseOffer(sim.pendingOffer!.cards[0].key);
  assert.match(guide.tick(.1,route)!.text,/첫 봉인/);
  assert.equal(guide.tick(6,route),undefined);
  sim.dev.forceOffer('levelUp');
  const offer = sim.pendingOffer!;
  for (const kind of ['evolve','fuse'] as const) {
    const choice = {...offer,cards:[{...offer.cards[0],kind}]};
    assert.ok(offerGuide(choice,sim.player));
    assert.equal(offerGuide(choice,sim.player),undefined);
  }
});

test('사망 뒤 기억 연구를 안내하고 재도전할 때는 배운 행동을 반복하지 않는다', () => {
  const {sim,guide} = start();
  remember('dash','cast','defeat');
  saveStore.updateMeta(m => {m.runs++; m.shards += 5;});
  assert.ok(suggestResearch());
  remember('research');
  assert.ok(!suggestResearch());
  const retry = new JourneyCoach(sim);
  assert.equal(retry.tick(.1,route),undefined);
  guide.observe({t:'castFail',slot:0,reason:'mana'});
  assert.match(guide.tick(.1,route)!.text,/마나/);
  assert.ok(learned('mana'));
  assert.ok(learned('cast') && learned('dash'));
});

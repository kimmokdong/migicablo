import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AudioDirector } from '../src/audio';
import { AudioEngine } from '../src/audio/engine';
import { PrologueScore, SCORE } from '../src/audio/prologue';
import { PROLOGUE, SHOT_STARTS, STORY_DURATION, shotAt } from '../src/data/prologue';
import { usesMagic, withMagic } from '../src/audio/sfx/magic';
import clips from '../src/audio/sfx/magicClips.json';
import { pairRecipe } from '../src/audio/sfx/signatures';
import { ELEMENT_IDS } from '../src/data/elements';
import { REACTIONS } from '../src/data/reactions';
import type { FxEntity, SimEvent } from '../src/sim/api';
import { createSim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';

// Node에서는 Web Audio 대신 최종 재생 요청을 기록한다. 실제 버퍼·잔향은 Audio Lab에서 검사한다.
function setup() {
  const audio = new AudioDirector();
  const engine = new AudioEngine(null, audio.lib);
  const calls: { id: string; rate: number }[] = [];
  engine.play = (idx, _gain, rate = 1) => {
    calls.push({ id: audio.lib.defs[idx].id, rate });
    return 0;
  };
  audio.engine = engine;
  const drain = () => calls.splice(0).map(c => c.id);
  return { audio, engine, calls, drain };
}

test('서장 영상의 컷 경계 양쪽에서 자막과 악보가 같은 장면을 가리킨다', () => {
  assert.deepEqual(SHOT_STARTS, [0, 3, 11, 17, 25, 33, 37, 45, 55, 65, 75, 89, 102]);
  assert.equal(STORY_DURATION, 115);
  for (const [i, start] of SHOT_STARTS.entries()) {
    assert.equal(shotAt(start), i);
    let end = 0;
    for (const cue of PROLOGUE[i].captions) {
      assert.ok(cue.start >= end && cue.end <= PROLOGUE[i].seconds);
      assert.ok(cue.end - cue.start - (cue.delay ?? 0) >= 2.299);
      end = cue.end;
    }
    assert.equal(shotAt(start + PROLOGUE[i].seconds - 1 / 30), i);
    assert.ok(SCORE[PROLOGUE[shotAt(start)].scene].length);
  }
});

test('서장 악보는 장면 안에서 시간순으로 연주하며 음악과 효과음 설정을 구분한다', () => {
  const { audio } = setup();
  for (const { scene, seconds } of PROLOGUE) {
    const cues = SCORE[scene];
    let previous = 0;
    const buses = new Set();
    for (const cue of cues) {
      assert.ok(previous <= cue.at && cue.at < seconds);
      previous = cue.at;
      const recipe = audio.lib.get(cue.id)?.recipe;
      assert.ok(recipe && !recipe.loop, cue.id);
      buses.add(recipe.bus ?? 'sfx');
    }
    assert.ok(buses.has('music') && (buses.has('amb') || buses.has('sfx')), scene);
  }
});

test('서장을 멈추거나 건너뛰면 다음 음이 나오지 않고 이전 장면의 소리를 정리한다', () => {
  const { audio, engine } = setup();
  const starts: number[] = [], stops: number[] = [];
  const gain = () => ({ gain: { setTargetAtTime() {} }, connect() { return this; } });
  const ctx = {
    state: 'running', currentTime: 3, createGain: gain,
    createBufferSource: () => ({
      context: ctx, playbackRate: {}, connect() {},
      start(t: number) { starts.push(t); }, stop(t: number) { stops.push(t); },
    }),
  };
  Object.assign(engine, { ctx });
  for (const cue of SCORE.memory) audio.lib.get(cue.id)!.buffers = [{} as AudioBuffer];
  const score = new PrologueScore(audio);
  score.update('memory', .5);
  assert.equal(starts.length, 2);
  score.update('memory', .5, true);
  score.update('memory', .5);
  assert.equal(starts.length, 2);
  score.update('memory', 1.1);
  assert.equal(starts.length, 3);
  score.update('gate', 0, true);
  assert.equal(stops.length, 3);
  score.update();
  assert.equal(starts.length, 3);
});

test('서장 섬광에 맞춰 낙뢰를 한 번 울리고, 일시정지 후에는 붕괴음의 남은 부분만 이어 듣는다', () => {
  const { audio, engine } = setup();
  const starts: { time: number; offset: number; buffer: AudioBuffer }[] = [];
  const stops: number[] = [];
  const ctx = {
    state: 'running', currentTime: 10,
    createGain: () => ({ gain: { setTargetAtTime() {} }, connect() { return this; } }),
    createBufferSource: () => ({
      context: ctx, playbackRate: {}, buffer: null as AudioBuffer | null, connect() {},
      start(time: number, offset: number) { starts.push({ time, offset, buffer: this.buffer! }); },
      stop(time: number) { stops.push(time); },
    }),
  };
  Object.assign(engine, { ctx });
  // 전용 FLAC을 받지 못한 환경에서도 합성 낙뢰가 같은 위치에서 재생된다.
  for (const cue of SCORE.ruins) audio.lib.get(cue.id)!.buffers = [{ duration: 3.2 } as AudioBuffer];
  const thunder = audio.lib.get('sig.thunderstorm.strike')!.buffers![0];
  const score = new PrologueScore(audio);
  score.update('ruins', 1.1);
  assert.equal(starts.length, 0);
  score.update('ruins', 1.3);
  score.update('ruins', 1.35);
  assert.deepEqual(starts, [{ time: 10.05, offset: 0, buffer: thunder }]);
  score.update('ruins', 2.6, true);
  assert.equal(stops.length, 1);
  score.update('ruins', 2.6);
  assert.equal(starts.length, 2);
  assert.equal(starts[1].buffer, thunder);
  assert.equal(starts[1].offset, 1.25);
  score.update('ruins', 5.8, true);
  score.update('ruins', 5.8);
  assert.equal(starts.length, 2);
  score.update();
});

test('플레이어 보호막으로 전부 막은 타격만 전용음을 내고 별도 저음은 겹치지 않는다', () => {
  const { audio, drain } = setup();
  const hit = { t: 'playerHit', x: 0, z: 0, amount: 24 } as const;
  for (const absorbed of [24, 18, 0]) {
    audio.handleEvents([{ ...hit, absorbed }], null);
    assert.deepEqual(drain(), [absorbed === 24 ? 'hit.shield' : 'player.hurt']);
  }
});

test('마법·반응 샘플은 기본음에만 덧입히며 파일이 없을 때와 반복음에는 원본을 보존한다', () => {
  const { audio } = setup();
  const bank = {} as AudioBuffer;
  const all = audio.lib.defs.map(d => d.recipe);
  for (const [i, a] of ELEMENT_IDS.entries()) {
    for (const b of ELEMENT_IDS.slice(i + 1)) {
      for (const action of ['cast', 'impact', 'loop'] as const) all.push(pairRecipe(a, b, action));
    }
  }
  const reactions = new Set(REACTIONS.map(r => 'rx.' + r.id));
  const offsets = new Set<number>();
  for (const r of all) {
    const expected = !r.loop && (/^(cast|impact|sig|pair)\./.test(r.id) || reactions.has(r.id));
    assert.equal(usesMagic(r), expected, r.id);
    assert.equal(withMagic(r, null), r);
    const mixed = withMagic(r, bank);
    if (!expected) { assert.equal(mixed, r); continue; }
    assert.deepEqual(mixed.layers.slice(0, r.layers.length), r.layers);
    const extras = mixed.layers.slice(r.layers.length);
    assert.ok(extras.length >= 1 && extras.length <= 2, r.id);
    if (r.id.startsWith('pair.')) assert.equal(extras.length, 2);
    for (const layer of extras) {
      assert.ok(layer.k === 'sample' && layer.buffer === bank && layer.g > 0 && layer.rate > 0);
      assert.ok((layer.at ?? 0) + (layer.env.h ?? 0) + layer.env.d <= r.dur + 1e-6, r.id);
      offsets.add(layer.offset);
    }
  }
  assert.deepEqual(offsets, new Set(Object.values(clips).map(([ms]) => ms / 1000)));
});

test('동시에 펼쳐진 보스 공격은 한 번만 경고하고 지형 변화에 맞는 소리가 난다', () => {
  const {audio,drain}=setup();
  audio.handleEvents(['puddleElectrify','puddleFreeze','flammableIgnite'].map(kind=>({t:'env',kind,x:0,z:0,radius:3})),null);
  assert.deepEqual(drain(),['env.electrify','env.freeze','env.ignite']);
  const data=new Float32Array(24);
  const fx=Array.from({length:10},(_,i)=>({id:i+1,kind:'telegraphCircle',x:1,z:2,hostile:true,ownerId:'shatteredGuardian',data} as FxEntity));
  audio.syncFx(fx);
  assert.deepEqual(drain(),['hostile.telegraph','kill.crystal']);
});

test('봉인은 이탈·재개에 각각 한 번만 알리고 진행률 전체에 걸쳐 음높이가 올라간다', () => {
  const { audio, calls, drain } = setup();
  const play = (stage: Extract<SimEvent, { t: 'seal' }>['stage'], state: string) => {
    audio.handleEvents([{ t: 'poi', poi: 0, state, x: 0, z: 0 }, { t: 'seal', poi: 0, count: 1, stage }], null);
    return drain();
  };
  assert.deepEqual(play('start', 'channel'), ['seal.start']);
  assert.deepEqual(play('pause', 'paused'), ['seal.pause']);
  assert.deepEqual(play('resume', 'channel'), ['seal.resume']);
  let last = 1;
  for (const count of [4, 8, 12, 48, 96]) {
    audio.handleEvents([{ t: 'seal', poi: 0, stage: 'progress', count }], null);
    const { rate } = calls[0];
    assert.deepEqual(drain(), ['seal.progress']);
    assert.ok(rate > last && rate < 2);
    last = rate;
  }
  assert.deepEqual(play('done', 'done'), ['seal.complete']);
});

test('현재 반응과 상태 이상에 전용 소리를 연결하고 알 수 없는 반응에만 공통음을 쓴다', () => {
  const { audio, drain } = setup();
  for (const kind of [...REACTIONS.map(r => r.id), 'wardBreak', 'barrierBreak', 'unknown']) {
    audio.handleEvents([{ t: 'reaction', kind, x: 0, y: 0, z: 0, radius: 1, elements: [] }], null);
    assert.deepEqual(drain(), [kind === 'unknown' ? 'rx.generic' : 'rx.' + kind]);
  }
  for (const status of ['chill', 'crush', 'stasis', 'blackFlame', 'sunk', 'fear', 'grounded', 'tenacity']) {
    audio.handleEvents([{ t: 'status', enemy: 1, status, x: 0, y: 0, z: 0 }], null);
    assert.deepEqual(drain(), ['status.' + status]);
  }
  audio.handleEvents([{ t: 'announce', key: 'announce.surge' }, { t: 'castFail', slot: 1, reason: 'mana' }], null);
  assert.deepEqual(drain(), ['warn.surge', 'player.castFail']);
});

test('메뉴 소리는 UI 버스로 재생하며 전투 이벤트가 없는 프레임에도 재생 한도를 갱신한다', () => {
  const { audio, engine, drain } = setup();
  for (const cue of ['hover', 'confirm', 'reroll', 'tick', 'back', 'toggle', 'banish', 'offer-open', 'offer-legendary', 'pause']) {
    audio.ui(cue);
    const [id] = drain();
    assert.equal(audio.lib.get(id)?.recipe.bus, 'ui', cue);
  }
  engine.playsThisFrame = engine.maxPlaysPerFrame;
  audio.update(1 / 60);
  assert.equal(engine.playsThisFrame, 0);
});

test('성역과 새 판에는 심장음·봉인·이전 이펙트 번호가 남지 않고 승패 양쪽에서 음악이 복구된다', () => {
  const { audio, drain } = setup();
  const sim = createSim({ seed: 'audio', characterId: 'emberPilgrim', world: makeArenaWorld('audio'), difficulty: 0 });
  sim.ctx.player.hp = 1;
  const bolt = { id: 1, kind: 'enemyBolt', x: 0, z: 0 } as FxEntity;
  audio.setRun(sim);
  audio.syncFx([bolt]);
  audio.update(1);
  assert.deepEqual(drain(), ['hostile.bolt', 'player.heartbeat']);
  audio.setRun(null);
  audio.update(2);
  assert.deepEqual(drain(), []);
  for (const victory of [true, false]) {
    audio.setRun(sim);
    audio.handleEvents([{ t: 'runEnd', victory }], sim);
    assert.equal(audio.autoMusic, false);
    drain();
    audio.setRun(sim);
    assert.equal(audio.autoMusic, true);
    audio.syncFx([bolt]);
    assert.deepEqual(drain(), ['hostile.bolt']);
  }
});

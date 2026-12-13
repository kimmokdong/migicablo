import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ELEMENT_IDS } from '../src/data/elements';
import { WEATHER } from '../src/data/environment';
import { t } from '../src/i18n/index';
import { BASE_SPELL_BY_ELEMENT, CAST_PROFILES, SPELLS } from '../src/data/spells';
import { createSim } from '../src/sim/sim';
import { buildElementPool } from '../src/sim/offers';
import { starterDraft, STARTER_BOOSTS } from '../src/sim/starters';
import { starterNotes } from '../src/ui/starterNotes';
import { makeArenaWorld } from '../src/world/testWorld';
import type { Weather } from '../src/world/types';

test('공명, 다양한 조작과 저비용 연속 공격을 보장하며 같은 세계는 후보가 같다', () => {
  const world = makeArenaWorld('starter');
  const seen = new Set<string>();
  for (const weather of Object.keys(WEATHER) as Weather[]) {
    for (const resonance of ELEMENT_IDS) {
      const seed = `${weather}/${resonance}`;
      const pool = buildElementPool(seed, 'fire', resonance);
      const env = { ...world.environment, weather, resonance };
      const ids = starterDraft(seed, pool, env);
      assert.deepEqual(starterDraft(seed, pool, env), ids);
      assert.equal(ids.length, 3);
      assert.equal(new Set(ids).size, 3);
      assert.ok(ids.includes(BASE_SPELL_BY_ELEMENT[resonance]!));
      assert.ok(ids.every(id => SPELLS[id].tier === 0 && pool.includes(SPELLS[id].elements[0])));
      assert.ok(new Set(ids.map(id => CAST_PROFILES[id].input)).size >= 2);
      assert.ok(ids.some(id => CAST_PROFILES[id].mana[0] <= 11 && SPELLS[id].levels[0].cd <= 1.5));
      ids.forEach(id => seen.add(id));
    }
  }
  assert.equal(seen.size, 10);
});

test('브리핑 중에는 시간·적·마법 기록이 멈추고 선택한 마법만 첫 슬롯에 한 번 지급한다', () => {
  for (const index of [0, 1, 2]) {
    const seed = 'start-slot';
    const sim = createSim({ seed, world: makeArenaWorld(seed), characterId: 'emberPilgrim', difficulty: 0, chooseStarter: true });
    const input = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0 };
    const ids = [...sim.starterChoices];
    assert.equal(sim.chooseStarter('hellfire'), false);
    for (let n = 0; n < 120; n++) sim.step(input);
    assert.equal(sim.time, 0);
    assert.equal(sim.enemies.count, 0);
    assert.equal(sim.paused, true);
    assert.equal(sim.player.spells.length, 0);
    assert.equal(sim.chooseStarter(ids[index]), true);
    assert.equal(sim.chooseStarter(ids[(index + 1) % 3]), false);
    assert.deepEqual(sim.starterChoices, []);
    assert.deepEqual(sim.player.spells.map(s => [s.id, s.level]), [[ids[index], 1]]);
    assert.deepEqual(sim.stats.timeline.filter(e => e.type === 'spellNew').map(e => e.id), [ids[index]]);
    sim.step(input);
    assert.ok(sim.time > 0);
  }
});

test('폭우의 장단점과 종족 상성을 함께 표시하며 실제 맵에 있는 지형물만 안내한다', () => {
  const w = makeArenaWorld('rain-notes');
  w.environment.weather = 'rain';
  w.environment.resonance = 'ice';
  w.ecology.dominant = ['wisp', 'crystal'];
  w.ecology.minor = [];
  w.envObjects = [];
  const fire = starterNotes('fireball', w);
  assert.match(fire.good.join(), /증발.*2배/);
  assert.match(fire.bad.join(), /연소 지속 −30%/);
  assert.match(fire.good.join(), /마력 정령.*\+25%/);
  assert.match(fire.bad.join(), /수정 군체.*−25%/);
  assert.doesNotMatch(fire.good.join(), /포자/);
  assert.match(starterNotes('fireball', w, ['sporePod']).good.join(), /포자/);
  assert.match(starterNotes('chainLightning', w).good.join(), /15%/);
  assert.match(starterNotes('frostLances', w).good.join(), /얼음 공명/);
  for (const weather of Object.keys(WEATHER) as Weather[]) {
    w.environment.weather = weather;
    for (const el of ELEMENT_IDS) {
      const { good, bad } = starterNotes(BASE_SPELL_BY_ELEMENT[el]!, w, ['crystal']);
      assert.ok(good.length && bad.length);
      assert.doesNotMatch([...good, ...bad].join(), /\{|starter\.|undefined|NaN/);
      if (STARTER_BOOSTS[weather].includes(el)) assert.ok(good.some(s => s.startsWith(t(`weather.${weather}`) + ' · ')), weather + el);
    }
  }
});

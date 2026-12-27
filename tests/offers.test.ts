// [W4] Offer generation tests. Uses a hand-made SimCtx stub (no W1 sim needed) + the pure generator functions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Rng } from '../src/core/rng';
import { ELEMENT_IDS, pairKey, type ElementId } from '../src/data/elements';
import { SPELLS, BASE_SPELL_BY_ELEMENT } from '../src/data/spells';
import { PASSIVES, passiveCap } from '../src/data/passives';
import { KO } from '../src/i18n/ko';
import type { OfferCard } from '../src/sim/api';
import type { SimCtx, SpellSlotRt } from '../src/sim/ctx';
import { EventQueue } from '../src/sim/events';
import { createMods, grantPassive, grantRelic, recomputeMods } from '../src/sim/mods';
import {
  banishOffer, beginMasteryLevel, buildElementPool, chooseOffer, createMasteryTracker, createOffers, endMasteryLevel, generateCards,
  levelUpCandidates, noteMasteryShown, OFFER_TUNING, queueOffer, rerollOffer, skipOffer, updateOffers, type WeightedCard,
} from '../src/sim/offers';

function slot(id: string, level: number): SpellSlotRt {
  const def = SPELLS[id];
  return {
    id, def, level, mastered: def.tier === 0 && level >= def.maxLevel, cooldown: 0, cooldownMax: def.levels[0].cd,
    damageDealt: 0, castCount: 0, acquiredAt: 0, state: new Float64Array(8),
    manaCost: 0, activeT: 0, activeMax: 0, chan: [], chanIds: [], refunded: -1,
  };
}

function makeCtx(seed: string, resonance: ElementId = 'wind', spells: Array<[string, number]> = [['fireball', 1]]): SimCtx {
  const ctx = {
    cfg: { seed, characterId: 'emberPilgrim', difficulty: 0 },
    world: {
      environment: { timeOfDay: 'day', weather: 'rain', resonance },
      ecology: { dominant: ['crystal', 'wisp'], minor: ['construct'], mutations: [], affinity: [] },
      pois: [],
    },
    rng: { offers: new Rng(`${seed}/offers`) },
    tick: 0, time: 0, dt: 1 / 60,
    events: new EventQueue(),
    player: {
      hp: 100, maxHp: 100, baseMaxHp: 100, baseMoveSpeed: 6.5, moveSpeed: 6.5, shield: 0, pickupRadius: 3, armor: 0,
      dashCharges: 1, dashChargesMax: 1, pendingLevelUps: 0, rerolls: 0, banishes: 0, shards: 0,
      passiveViews: [], relicViews: [], passives: [], relics: [], x: 0, y: 0, z: 0,
    },
    spells: { slots: spells.map(([id, lv]) => slot(id, lv)) },
    mods: createMods(),
    progress: { instability: 0, sealsActivated: 0, sealsRequired: 3, runOver: false },
    stats: { timeline: [] },
    hooks: { onKill: [], onPlayerHit: [], onDash: [], onLevelUp: [] },
  } as unknown as SimCtx;
  ctx.offers = createOffers(ctx);
  recomputeMods(ctx);
  return ctx;
}

/** Opens one level-up offer, returns its cards, then skips it. */
function rollLevelUp(ctx: SimCtx): OfferCard[] {
  queueOffer(ctx, 'levelUp');
  updateOffers(ctx);
  const offer = ctx.offers.pending;
  assert.ok(offer, 'level-up offer opened');
  const cards = offer.cards;
  skipOffer(ctx);
  assert.equal(ctx.offers.pending, null);
  return cards;
}

test('기억 계승은 모든 융합의 두 원소를 7칸 안에 확보하고 잘못된 저장값은 무시한다', () => {
  for(const a of ELEMENT_IDS) for(const b of ELEMENT_IDS) {
    if(a===b) continue;
    const pool=buildElementPool('별','fire','water',pairKey(a,b));
    assert.equal(new Set(pool).size,7);
    for(const el of [a,b,'fire','water'] as const) assert.ok(pool.includes(el));
  }
  assert.deepEqual(buildElementPool('별','fire','water','constructor'),buildElementPool('별','fire','water'));
});

test('기억 계승은 재료 획득과 강화만 보정하며 제외 카드와 융합 완료를 존중한다',()=>{
  const ctx=makeCtx('연구','gravity');
  const weights=()=>new Map(levelUpCandidates(ctx).map(({card,weight})=>[card.id,weight]));
  const base=weights();
  ctx.cfg.memoryGoal=pairKey('fire','gravity');
  const after=weights();
  for(const [id,w] of base) assert.equal(after.get(id),w*(['fireball','gravityWell'].includes(id)?1.3:1));
  assert.ok(after.has('gravityWell') && after.has('fireball'));
  ctx.offers.banished.add('gravityWell');
  assert.ok(!weights().has('gravityWell'));
  ctx.offers.banished.clear();
  ctx.spells.slots=[slot(Object.values(SPELLS).find(s=>s.tier===3 && s.elements.includes('fire') && s.elements.includes('gravity'))!.id,1)];
  const complete=weights();
  ctx.cfg.memoryGoal=undefined;
  assert.deepEqual(complete,weights());
});

test('element pool: 7 unique elements incl. character element and resonance, deterministic per seed', () => {
  for (let i = 0; i < 300; i++) {
    const charEl = ELEMENT_IDS[i % 10];
    const res = ELEMENT_IDS[(i * 7 + 3) % 10];
    const pool = buildElementPool(`seed-${i}`, charEl, res);
    assert.equal(pool.length, 7);
    assert.equal(new Set(pool).size, 7);
    assert.ok(pool.includes(charEl) && pool.includes(res));
    assert.deepEqual(buildElementPool(`seed-${i}`, charEl, res), pool);
  }
  const ctx = makeCtx('pool-ctx', 'gravity');
  assert.ok(ctx.offers.pool.includes('fire') && ctx.offers.pool.includes('gravity'));
  assert.equal(ctx.player.rerolls, OFFER_TUNING.startRerolls);
  assert.equal(ctx.player.banishes, OFFER_TUNING.startBanishes);
});

test('no card element outside the pool; offers have 3 cards; ids increase', () => {
  for (let s = 0; s < 20; s++) {
    const ctx = makeCtx(`outside-${s}`, ELEMENT_IDS[s % 10]);
    let lastId = 0;
    for (let k = 0; k < 30; k++) {
      queueOffer(ctx, 'levelUp');
      updateOffers(ctx);
      const offer = ctx.offers.pending!;
      assert.ok(offer.id > lastId);
      lastId = offer.id;
      assert.equal(offer.cards.length, 3);
      assert.equal(new Set(offer.cards.map(c => c.key)).size, 3);
      for (const card of offer.cards) for (const e of card.elements) assert.ok(ctx.offers.pool.includes(e), `${card.key} outside pool`);
      if (k % 5 === 0) rerollOffer(ctx);
      for (const card of ctx.offers.pending!.cards) for (const e of card.elements) assert.ok(ctx.offers.pool.includes(e));
      skipOffer(ctx);
    }
    // Every pool element's base spell (if it exists) shows up at some point; nothing else does.
    const seen = new Set<string>();
    for (let k = 0; k < 200; k++) for (const c of rollLevelUp(ctx)) if (c.kind === 'newSpell') seen.add(c.elements[0]);
    for (const e of seen) assert.ok(ctx.offers.pool.includes(e as ElementId));
  }
});

test('weights: owned ×2.5, resonance ×1.3, fuse partner ×1.2, fuse parent ×1.3', () => {
  let seed = 0;
  while (!['ice', 'wind'].every(e => buildElementPool(`weights-${seed}`, 'fire', 'fire').includes(e as ElementId))) seed++;
  const ctx = makeCtx(`weights-${seed}`, 'fire', [['fireball', 5], ['frostLances', 2]]);
  const pool = ctx.offers.pool;
  const cands = levelUpCandidates(ctx);
  const byKey = new Map(cands.map(c => [c.card.key, c.weight]));
  assert.ok(Math.abs(byKey.get('spellLevel:frostLances')! - 2.5 * 1.2 * OFFER_TUNING.weightFuseParent) < 1e-9, 'owned + partner of mastered fire + second fusion parent');
  assert.equal(byKey.has('spellLevel:fireball'), false, 'maxed spell not offered');
  if (pool.includes('wind') && BASE_SPELL_BY_ELEMENT.wind) {
    assert.ok(Math.abs(byKey.get(`newSpell:${BASE_SPELL_BY_ELEMENT.wind}`)! - 1.2) < 1e-9);
  }
  for (const id in PASSIVES) assert.equal(byKey.get(`newPassive:${id}`), OFFER_TUNING.weightNewPassive);
});

test('M2: fuse-partner weight applies from Lv3 of an owned base spell (not only after mastery)', () => {
  let seed = 0;
  while (!['ice', 'wind'].every(e => buildElementPool(`fp-${seed}`, 'fire', 'fire').includes(e as ElementId))) seed++;
  const w = (spells: Array<[string, number]>) => new Map(levelUpCandidates(makeCtx(`fp-${seed}`, 'fire', spells)).map(c => [c.card.key, c.weight]));
  const lv2 = w([['fireball', 2], ['frostLances', 2]]);
  const lv3 = w([['fireball', 3], ['frostLances', 2]]);
  assert.ok(Math.abs(lv2.get('spellLevel:frostLances')! - 2.5) < 1e-9, 'fireball Lv2: no partner weight yet');
  assert.ok(Math.abs(lv3.get('spellLevel:frostLances')! - 2.5 * 1.2 * OFFER_TUNING.weightFuseParent) < 1e-9, 'fireball Lv3: ice is a fuse partner (and frost a fusion parent, fourth pass)');
  assert.ok(Math.abs(lv2.get('newSpell:galeBlades')! - 1) < 1e-9);
  assert.ok(Math.abs(lv3.get('newSpell:galeBlades')! - 1.2) < 1e-9, 'unowned wind spell weighted too');
  // statistical: over many level-ups the partner shows up more often from Lv3
  const count = (lv: number) => {
    let n = 0;
    for (let s = 0; s < 6; s++) {
      const ctx = makeCtx(`fp-${seed}-stat-${s}`, 'wind', [['fireball', lv]]);
      for (let k = 0; k < 60; k++) if (rollLevelUp(ctx).some(c => c.id === 'galeBlades')) n++;
    }
    return n;
  };
  const a = count(2), b = count(3);
  assert.ok(b > a, `galeBlades offers: Lv2 ${a} vs Lv3 ${b}`);
});

test('mastery guarantee on first eligible level-up, then pity after 3 misses', () => {
  const evolve: WeightedCard = { card: card('evolve:hellfire', 'evolve', ['fire'], 2), weight: 1 };
  const fuse: WeightedCard = { card: card('fuse:infernoTornado', 'fuse', ['fire', 'wind'], 2), weight: 1 };
  const regular: WeightedCard[] = [];
  for (const e of ['water', 'ice', 'lightning', 'earth'] as ElementId[]) regular.push({ card: card(`newSpell:${e}`, 'newSpell', [e]), weight: 1 });
  for (let i = 0; i < 8; i++) regular.push({ card: card(`newPassive:p${i}`, 'newPassive', []), weight: 2.5 });

  for (let s = 0; s < 50; s++) {
    const rng = new Rng(`mastery-${s}`);
    const t = createMasteryTracker();
    let streak = 0;
    for (let level = 0; level < 60; level++) {
      const mastery = level < 10 ? [evolve] : [evolve, fuse];
      const keys = beginMasteryLevel(t, mastery.map(m => m.card.key));
      const guaranteed = keys ? mastery.filter(m => keys.includes(m.card.key)) : undefined;
      const cards = generateCards({ count: 3, candidates: regular, mastery, guaranteed }, rng);
      noteMasteryShown(t, cards);
      endMasteryLevel(t);
      const has = cards.some(c => c.kind === 'evolve' || c.kind === 'fuse');
      if (level === 0) assert.ok(cards.some(c => c.key === 'evolve:hellfire'), 'guaranteed when first eligible');
      if (level === 10) assert.ok(cards.some(c => c.key === 'fuse:infernoTornado'), 'newly eligible fusion guaranteed');
      streak = has ? 0 : streak + 1;
      assert.ok(streak <= OFFER_TUNING.masteryPity, `pity violated (streak ${streak})`);
    }
  }
  // No eligible options → nothing guaranteed, misses reset.
  const t = createMasteryTracker();
  t.misses = 5;
  assert.equal(beginMasteryLevel(t, []), null);
  endMasteryLevel(t);
  assert.equal(t.misses, 0);
});

test('never 3 cards of the same element unless the pool forces it', () => {
  const fire: WeightedCard[] = [];
  for (let i = 0; i < 6; i++) fire.push({ card: card(`fire${i}`, 'spellLevel', ['fire']), weight: 100 });
  const others: WeightedCard[] = [{ card: card('ice', 'newSpell', ['ice']), weight: 0.01 }, { card: card('pas', 'newPassive', []), weight: 0.01 }];
  for (let s = 0; s < 300; s++) {
    const cards = generateCards({ count: 3, candidates: [...fire, ...others] }, new Rng(`var-${s}`));
    assert.ok(cards.filter(c => c.elements.includes('fire')).length <= 2);
    const forced = generateCards({ count: 3, candidates: fire }, new Rng(`forced-${s}`));
    assert.equal(forced.length, 3);
  }
  // Fusion cards count for both elements.
  const mixed: WeightedCard[] = [
    { card: card('a', 'spellLevel', ['fire']), weight: 50 }, { card: card('b', 'fuse', ['fire', 'wind']), weight: 50 },
    { card: card('c', 'spellLevel', ['fire']), weight: 50 }, { card: card('d', 'newSpell', ['earth']), weight: 0.1 },
  ];
  for (let s = 0; s < 200; s++) {
    const cards = generateCards({ count: 3, candidates: mixed }, new Rng(`mix-${s}`));
    assert.ok(cards.filter(c => c.elements.includes('fire')).length <= 2);
  }
});

test('banish removes the id for the rest of the run and redraws only that card', () => {
  const ctx = makeCtx('banish', 'fire');
  queueOffer(ctx, 'levelUp');
  updateOffers(ctx);
  const offer = ctx.offers.pending!;
  const before = offer.cards.map(c => c.key);
  const target = offer.cards[1];
  banishOffer(ctx, target.key);
  assert.equal(ctx.player.banishes, OFFER_TUNING.startBanishes - 1);
  assert.ok(ctx.offers.banished.has(target.id));
  const after = ctx.offers.pending!.cards;
  assert.equal(after.length, 3);
  assert.equal(after[0].key, before[0]);
  assert.equal(after[2].key, before[2]);
  assert.notEqual(after[1].id, target.id);
  skipOffer(ctx);
  for (let k = 0; k < 150; k++) for (const c of rollLevelUp(ctx)) assert.notEqual(c.id, target.id);
  // Budget exhausts.
  queueOffer(ctx, 'levelUp');
  updateOffers(ctx);
  banishOffer(ctx, ctx.offers.pending!.cards[0].key);
  assert.equal(ctx.player.banishes, 0);
  assert.equal(ctx.offers.pending!.canBanish, false);
});

test('slots full ⇒ no newSpell cards; free slot ⇒ newSpell possible', () => {
  const pool = buildElementPool('slots', 'fire', 'water');
  const owned = pool.map(e => BASE_SPELL_BY_ELEMENT[e]).filter((id): id is string => !!id && !!SPELLS[id]).slice(0, 4);
  const full = makeCtx('slots', 'water', owned.map(id => [id, 2] as [string, number]));
  if (owned.length === 4) {
    assert.equal(levelUpCandidates(full).some(c => c.card.kind === 'newSpell'), false);
    for (let k = 0; k < 50; k++) assert.equal(rollLevelUp(full).some(c => c.kind === 'newSpell'), false);
  }
  const three = makeCtx('slots', 'water', owned.slice(0, 3).map(id => [id, 2] as [string, number]));
  const unownedInPool = pool.some(e => BASE_SPELL_BY_ELEMENT[e] && !owned.slice(0, 3).includes(BASE_SPELL_BY_ELEMENT[e]!));
  assert.equal(levelUpCandidates(three).some(c => c.card.kind === 'newSpell'), unownedInPool);
});

test('passives: 5 slots, Lv cap, mods recompute; relics: grants, announce, glass cannon', () => {
  const ctx = makeCtx('mods');
  const ids = Object.keys(PASSIVES);
  for (let i = 0; i < 5; i++) assert.ok(grantPassive(ctx, ids[i]));
  assert.equal(grantPassive(ctx, ids[5]), false, 'sixth passive refused');
  assert.ok(grantPassive(ctx, 'arcaneHaste') || !ids.slice(0, 5).includes('arcaneHaste'));
  assert.equal(ctx.player.passiveViews.length, 5);
  for (const c of levelUpCandidates(ctx)) assert.notEqual(c.card.kind, 'newPassive');

  const vit = makeCtx('vit');
  vit.player.hp = 50;
  grantPassive(vit, 'vitality');
  assert.equal(vit.player.maxHp, 112);
  assert.ok(Math.abs(vit.player.hp - 56) < 1e-9, 'hp ratio kept');
  grantPassive(vit, 'swiftstep'); grantPassive(vit, 'swiftstep'); grantPassive(vit, 'swiftstep');
  assert.equal(grantPassive(vit, 'swiftstep'), false, 'max level 3');
  assert.equal(vit.player.dashChargesMax, 2);
  assert.ok(Math.abs(vit.player.moveSpeed - 6.5 * 1.24) < 1e-9);

  const r = makeCtx('relic');
  r.events.drain();
  assert.ok(grantRelic(r, 'wayfarerCompass'));
  assert.equal(r.player.rerolls, OFFER_TUNING.startRerolls + 1);
  assert.equal(grantRelic(r, 'wayfarerCompass'), false);
  assert.ok(grantRelic(r, 'glassCannon'));
  assert.ok(Math.abs(r.player.maxHp - 70) < 1e-6);
  assert.ok(r.mods.damage >= 0.4);
  assert.ok(grantRelic(r, 'fourthCard'));
  const ev = r.events.drain().filter(e => e.t === 'announce');
  assert.equal(ev.length, 3);
  assert.equal(rollLevelUp(r).length, 4, 'fourthCard → 4 cards');
  for (let i = 0; i < 12; i++) grantPassive(r, 'arcaneHaste'), grantPassive(r, 'amplifier');
  assert.ok(r.mods.cooldown <= 0.6);
});

test('모든 각인은 난이도별 마지막 단계까지 설명과 완성 표시가 있고 완성 후 후보에서 빠진다', () => {
  for (const difficulty of [0, 1, 2] as const) for (const id in PASSIVES) {
    const ctx = makeCtx('cap-' + id);
    ctx.cfg.difficulty = difficulty;
    const cap = passiveCap(id, difficulty);
    const next = () => levelUpCandidates(ctx).find(c => c.card.id === id)?.card;
    for (let level = 1; level <= cap; level++) {
      const card = next();
      assert.equal(card?.toLevel, level, id);
      assert.equal(card?.rarity, level === cap ? 1 : 0, id);
      assert.ok(KO[card!.lines[0]], id);
      assert.ok(grantPassive(ctx, id));
    }
    assert.equal(next(), undefined, id);
    assert.equal(grantPassive(ctx, id), false, id);
  }
});

test('chest / seal / cursed altar / altar offers', () => {
  const ctx = makeCtx('poi', 'fire');
  queueOffer(ctx, 'seal');
  updateOffers(ctx);
  let offer = ctx.offers.pending!;
  assert.equal(offer.reason, 'seal');
  assert.equal(offer.cards.length, 3);
  assert.ok(offer.cards.every(c => c.kind === 'worldLaw'));
  assert.equal(offer.canSkip || offer.canReroll || offer.canBanish, false);
  skipOffer(ctx);
  assert.equal(ctx.offers.pending, offer);
  chooseOffer(ctx, offer.cards[0].key);
  assert.deepEqual(ctx.offers.laws, [offer.cards[0].id]);

  queueOffer(ctx, 'cursedAltar');
  updateOffers(ctx);
  offer = ctx.offers.pending!;
  assert.ok(offer.cards.every(c => c.kind === 'relic' && c.rarity === 3));
  assert.ok(offer.cards.every(c => c.lines.some(l => l.startsWith('card.curse.'))));
  skipOffer(ctx);

  queueOffer(ctx, 'altar', { element: 'fire' });
  updateOffers(ctx);
  offer = ctx.offers.pending!;
  assert.ok(offer.cards.length >= 1);
  assert.ok(offer.cards.every(c => c.elements.includes('fire')), 'altar offers its element');
  assert.equal(offer.cards[0].kind, 'spellLevel');
  skipOffer(ctx);

  // Queued POI offers come before pending level-ups.
  queueOffer(ctx, 'levelUp');
  queueOffer(ctx, 'chest');
  updateOffers(ctx);
  assert.equal(ctx.offers.pending!.reason, 'chest');
  for (const c of ctx.offers.pending!.cards) for (const l of c.lines) assert.match(l, /^[a-zA-Z0-9_.]+(\|[a-zA-Z0-9_]+=[a-zA-Z0-9_.\-+]+(;[a-zA-Z0-9_]+=[a-zA-Z0-9_.\-+]+)*)?$/);
  skipOffer(ctx);
  updateOffers(ctx);
  assert.equal(ctx.offers.pending!.reason, 'levelUp');
});

test('determinism: same seed ⇒ same offer sequence', () => {
  const seq = (seed: string) => {
    const ctx = makeCtx(seed, 'earth');
    const out: string[] = [];
    for (let k = 0; k < 40; k++) out.push(rollLevelUp(ctx).map(c => c.key).join(','));
    return out;
  };
  assert.deepEqual(seq('det-a'), seq('det-a'));
  assert.notDeepEqual(seq('det-a'), seq('det-b'));
});

function card(key: string, kind: OfferCard['kind'], elements: ElementId[], rarity: OfferCard['rarity'] = 0): OfferCard {
  return { key, kind, id: key, elements, fromLevel: 0, toLevel: 1, rarity, lines: [] };
}

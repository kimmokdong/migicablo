// SimApi.growthOptions (2026-12-12): what the offer code itself considers evolvable / fusable, per slot — must agree
// with the cards a crucible (every valid evolve / fuse option) actually shows; fuse spellChange carries slot indices.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { GrowthOption } from '../src/sim/api';
import { BASE_SPELL_BY_ELEMENT } from '../src/data/spells';
import type { ElementId } from '../src/data/elements';

const BASES = Object.values(BASE_SPELL_BY_ELEMENT).filter((x): x is string => !!x);

function mk(seed: string, ids: string[]) {
  const world = makeArenaWorld(seed);
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world,
    dev: { noSpawn: true, invincible: true, startSpells: ids.map(id => ({ id, level: 5 })) } });
}

test('growthOptions agrees with the crucible cards (every evolve / fuse option the offer code allows)', () => {
  let compared = 0, blocked = 0;
  for (let n = 0; n < 24; n++) {
    const ids = [BASES[n % BASES.length], BASES[(n * 3 + 1) % BASES.length], BASES[(n * 7 + 4) % BASES.length]]
      .filter((v, i, a) => a.indexOf(v) === i);
    const sim = mk(`grow${n}`, ids);
    const opts: GrowthOption[] = sim.growthOptions!();
    const want = new Set<string>();
    for (const o of opts) {
      if (o.evolve) want.add(`evolve:${o.evolve}`);
      for (const f of o.fuse ?? []) want.add(`fuse:${f.result}`);
      if (o.blocked) { blocked++; assert.ok(o.blocked === 'elementPool' || o.blocked === 'banished'); }
    }
    sim.dev.forceOffer('crucible');
    const opened = !!sim.pendingOffer;
    assert.equal(opened, want.size > 0, `seed ${n}: crucible opens iff growthOptions has an option`);
    if (!opened) continue;
    const got = new Set(sim.pendingOffer!.cards.map(c => `${c.kind === 'evolve' ? 'evolve' : 'fuse'}:${c.id}`));
    assert.deepEqual([...got].sort(), [...want].sort(), `seed ${n} (${ids.join(', ')}; pool ${sim.elementPool.join(',')})`);
    // and every option names a slot that really holds the spell it consumes
    for (const o of opts) for (const f of o.fuse ?? []) assert.ok(sim.player.spells[f.partnerSlot]);
    compared++;
  }
  assert.ok(compared >= 10, `compared ${compared}`);
  assert.ok(blocked > 0, 'some seed has an element outside the pool (blocked is exercised)');
});

test('a mastered base spell whose element is outside the pool is reported blocked, not offered', () => {
  for (let n = 0; n < 40; n++) {
    const sim = mk(`pool${n}`, []);
    const out = BASES.find(id => !sim.elementPool.includes(elementOf(id)));
    if (!out) continue;
    const s2 = mk(`pool${n}`, [out]);
    const o = s2.growthOptions!().find(x => x.spellId === out)!;
    assert.equal(o.evolve, undefined);
    assert.equal(o.blocked, 'elementPool');
    return;
  }
  assert.fail('no seed with an excluded element');
});
function elementOf(id: string): ElementId { return (Object.entries(BASE_SPELL_BY_ELEMENT).find(([, v]) => v === id)![0]) as ElementId; }

test('fuse spellChange carries the result slot and the removed slot (later slots shift down)', () => {
  for (let n = 0; n < 40; n++) {
    const sim = mk(`fz${n}`, ['tidalWave', 'stoneSpires', 'chainLightning']);
    const o = sim.growthOptions!().find(x => x.fuse?.length);
    if (!o) continue;
    const f = o.fuse![0];
    const before = sim.player.spells.map(s => s.id);
    sim.dev.forceOffer('crucible');
    const card = sim.pendingOffer!.cards.find(c => c.id === f.result)!;
    sim.drainEvents();
    sim.chooseOffer(card.key);
    const ev = sim.drainEvents().find(e => e.t === 'spellChange' && e.change === 'fuse') as { slot?: number; removedSlot?: number } | undefined;
    assert.ok(ev, 'fuse event');
    const removed = Math.max(o.slot, f.partnerSlot), kept = Math.min(o.slot, f.partnerSlot);
    assert.equal(ev.removedSlot, removed);
    assert.equal(ev.slot, kept);
    assert.equal(sim.player.spells[kept].id, f.result);
    assert.equal(sim.player.spells.length, before.length - 1);
    return;
  }
  assert.fail('no seed allowed a fusion');
});

test('dpsSustained: every non-control spell has the reference row; it scales with the live damage multiplier only', async () => {
  const { spellStats } = await import('../src/sim/statRows');
  const { SPELLS } = await import('../src/data/spells');
  const { DPS_REF } = await import('../src/data/spells/dpsRef');
  const sim = mk('dps', []);
  for (const def of Object.values(SPELLS)) {
    const rows = spellStats(sim.ctx, def.id, def.maxLevel)!.rows;
    const r = rows.find(x => x.key === 'dpsSustained');
    if (def.tags?.includes('control')) { assert.equal(r, undefined, def.id); continue; }
    assert.ok(r, `${def.id} has dpsSustained`);
    assert.equal(r!.base, DPS_REF[def.id][def.maxLevel - 1]);
    assert.ok(Math.abs(r!.value - r!.base) / r!.base < 0.01, `${def.id}: no mods → value = reference`);
  }
});

test('융합을 미루면 다시 뽑기에 등장할 수 있고, 제외하면 다시 나오지 않는다', () => {
  const sim = mk('reroll-fusion', ['fireball', 'frostLances']);
  sim.ctx.offers.pool = ['fire', 'ice'];
  sim.dev.forceOffer('levelUp');
  const first = sim.pendingOffer!.cards.find(c => c.kind === 'fuse');
  assert.ok(first);
  sim.ctx.player.rerolls = 30;
  let appeared = false, missed = false;
  for (let i = 0; i < 20; i++) {
    sim.rerollOffer();
    if (sim.pendingOffer!.cards.some(c => c.id === first.id)) {
      appeared = true;
      if (missed) break;
    } else missed = true;
  }
  assert.ok(appeared && missed);
  assert.ok(sim.pendingOffer!.cards.some(c => c.id === first.id));
  sim.banishOffer(first.key);
  sim.rerollOffer();
  assert.ok(!sim.pendingOffer!.cards.some(c => c.id === first.id));
  sim.skipOffer();
  sim.dev.forceOffer('crucible');
  assert.ok(sim.pendingOffer!.cards.every(c => c.kind === 'evolve'));
});

test('두 기본 마법을 마스터한 다음 레벨업에 융합과 진화를 함께 제시하고 한 번만 선택한다', () => {
  let checked = 0;
  for (let n = 0; n < 30 && checked < 8; n++) {
    const sim = mk(`gfz${n}`, ['fireball', 'tidalWave']);
    const fuse = sim.growthOptions!().flatMap(o => o.fuse ?? []).map(f => f.result);
    const evolve = sim.growthOptions!().map(o => o.evolve).filter((x): x is string => !!x);
    if (!fuse.length) continue;
    sim.dev.forceOffer('levelUp');
    const cards = sim.pendingOffer!.cards;
    const fusion = cards.find(c => fuse.includes(c.id) && (c.kind === 'fuse' || c.kind === 'legendary'));
    assert.ok(fusion);
    if (evolve.length) assert.ok(cards.some(c => c.kind === 'evolve'), `seed ${n}: an evolve card still shown`);
    sim.chooseOffer(fusion.key);
    assert.equal(sim.pendingOffer, null);
    assert.deepEqual(sim.player.spells.map(s => s.id), [fusion.id]);
    checked++;
  }
  assert.ok(checked >= 4, `checked ${checked}`);
});

test('fourth pass: a fusion parent\'s level-up weighs ×weightFuseParent once either parent is Lv3', async () => {
  const { levelUpCandidates, OFFER_TUNING } = await import('../src/sim/offers');
  const w = (lvA: number) => {
    const world = makeArenaWorld('wfp');
    const sim = createSim({ seed: 'wfp', characterId: 'emberPilgrim', difficulty: 0, world,
      dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'fireball', level: lvA }, { id: 'tidalWave', level: 2 }] } });
    return levelUpCandidates(sim.ctx).find(c => c.card.key === 'spellLevel:tidalWave')?.weight ?? 0;
  };
  const before = w(2), after = w(3);   // fireball Lv3 also makes water a fuse partner (×weightFusePartner, M2)
  assert.ok(before > 0);
  assert.ok(Math.abs(after / before - OFFER_TUNING.weightFuseParent * OFFER_TUNING.weightFusePartner) < 1e-9, `${before} → ${after}`);
});

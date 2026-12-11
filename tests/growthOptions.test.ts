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
    (sim as unknown as { ctx: { player: { catalysts: number } } }).ctx.player.catalysts = 1;
    const opened = sim.useCatalyst();
    assert.equal(opened, want.size > 0, `seed ${n}: catalyst opens iff growthOptions has an option`);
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
    (sim as unknown as { ctx: { player: { catalysts: number } } }).ctx.player.catalysts = 1;
    assert.ok(sim.useCatalyst());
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

test('fourth pass: a newly eligible fusion is in the very next level-up offer, beside a newly eligible evolution', () => {
  let checked = 0;
  for (let n = 0; n < 30 && checked < 8; n++) {
    const sim = mk(`gfz${n}`, ['fireball', 'tidalWave']);
    const fuse = sim.growthOptions!().flatMap(o => o.fuse ?? []).map(f => f.result);
    const evolve = sim.growthOptions!().map(o => o.evolve).filter((x): x is string => !!x);
    if (!fuse.length) continue;
    sim.dev.forceOffer('levelUp');
    const cards = sim.pendingOffer!.cards;
    assert.ok(fuse.some(id => cards.some(c => c.id === id && (c.kind === 'fuse' || c.kind === 'legendary'))), `seed ${n}: fuse card shown`);
    if (evolve.length) assert.ok(cards.some(c => c.kind === 'evolve'), `seed ${n}: an evolve card still shown`);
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

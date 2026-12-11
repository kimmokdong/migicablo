import type { Offer } from '../src/sim/api';
// [W4] Fusion frees a slot: 5 spells incl. mastered fireball + galeBlades → fuse → 4 slots incl. infernoTornado Lv1,
// and a newSpell card becomes possible again. Needs W1 (createSim, makeArenaWorld) and W3 (grantSpell/fuseSpells/
// eligibleFusions) to be implemented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { buildElementPool } from '../src/sim/offers';
import { BASE_SPELL_BY_ELEMENT } from '../src/data/spells';
import type { InputState } from '../src/sim/api';

const IDLE: InputState = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false };

test('fusion frees a slot and re-enables newSpell cards', () => {
  const seed = 'fusion-slot';
  const pool = buildElementPool(seed, 'fire', 'wind');
  const extra = pool.filter(e => e !== 'fire' && e !== 'wind').map(e => BASE_SPELL_BY_ELEMENT[e]!).slice(0, 3);
  const world = makeArenaWorld(seed, { environment: { resonance: 'wind' } });
  const sim = createSim({
    seed, characterId: 'emberPilgrim', difficulty: 0, world,
    dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'galeBlades', level: 5 }, ...extra.map(id => ({ id, level: 2 }))] },
  });
  // Casting model v2: emberPilgrim starts with fireball (slot 0, raised to Lv5 here) + galeBlades + 3 extras = 5 slots.
  sim.dev.grantSpell('fireball', 5);
  sim.step(IDLE);
  while (sim.pendingOffer) sim.skipOffer();
  assert.equal(sim.player.spells.length, 5);
  assert.ok(sim.player.spells.find(s => s.id === 'fireball')?.mastered);
  assert.ok(sim.player.spells.find(s => s.id === 'galeBlades')?.mastered);

  sim.dev.forceOffer('crucible');
  sim.step(IDLE);
  const offer = pending(sim);
  assert.ok(offer, 'crucible offer opened');
  const fuse = offer.cards.find(c => c.kind === 'fuse' && c.id === 'infernoTornado');
  assert.ok(fuse, 'fusion card offered');
  assert.deepEqual([...fuse.consumes!].sort(), ['fireball', 'galeBlades']);
  sim.chooseOffer(fuse.key);
  assert.equal(sim.pendingOffer, null);
  sim.step(IDLE);

  assert.equal(sim.player.spells.length, 4);
  const inferno = sim.player.spells.find(s => s.id === 'infernoTornado');
  assert.ok(inferno);
  assert.equal(inferno.level, 1);
  assert.equal(sim.player.spells.some(s => s.id === 'fireball' || s.id === 'galeBlades'), false);

  let sawNewSpell = false;
  for (let k = 0; k < 60 && !sawNewSpell; k++) {
    sim.dev.forceOffer('levelUp');
    sim.step(IDLE);
    const o = pending(sim);
    if (!o) continue;
    sawNewSpell = o.cards.some(c => c.kind === 'newSpell');
    sim.skipOffer();
  }
  assert.ok(sawNewSpell, 'a newSpell card appears once a slot is free');
});

/** Read the pending offer without TS control-flow narrowing (it changes behind step()). */
function pending(s: { readonly pendingOffer: Offer | null }): Offer | null { return s.pendingOffer; }

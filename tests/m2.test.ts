// Casting model v2 — milestone M2 (2026-12-11): evolutions keep their base spell's cell + mana class + slot; the fusion
// stormDeluge is sustained × none; fusion accessibility (fuse-partner weight from Lv3, altar replace); parked spells are
// not obtainable.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent, Offer } from '../src/sim/api';
import { CAST_PROFILES, EVOLUTIONS, FUSIONS, MANA, SPELLS, SPELL_IDS } from '../src/data/spells';
import { REACTION_EXCLUSIONS } from '../src/data/reactions';
import { BEHAVIOURS } from '../src/sim/spells/behaviours/index';
import { evolveSpell } from '../src/sim/spells/index';
import { buildElementPool, replacePlan } from '../src/sim/offers';

function mk(seed: string, character = 'emberPilgrim', extra: Array<{ id: string; level: number }> = [], resonance?: string): Sim {
  const world = makeArenaWorld(seed, resonance ? { environment: { resonance: resonance as never } } : undefined);
  return createSim({ seed, characterId: character, difficulty: 0, world, dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
const casts = (ev: SimEvent[], id?: string) => ev.filter(e => e.t === 'cast' && (!id || e.spellId === id)).length;
function pin(sim: Sim, id: number, x: number, z: number): void {
  const e = sim.enemies;
  for (let i = 0; i < e.count; i++) if (e.id[i] === id) { e.x[i] = x; e.z[i] = z; e.hp[i] = 1e6; }
}
/** Mana class per cast (SPELL_DATABASE §0.6): 0 · low ≤ 13 · mid 14–27 · high ≥ 28. */
function manaClass(m: number): string { return m <= 0 ? '0' : m < 14 ? 'low' : m < 28 ? 'mid' : 'high'; }

test('every evolution stays in its base spell\'s cell (input × aim) and mana class', () => {
  assert.deepEqual(EVOLUTIONS.map(e => `${e.from}>${e.to}`).sort(), [
    'chainLightning>arcLash', 'fireball>hellfire', 'frostLances>glacierLances', 'galeBlades>eyeOfStorm',
    'gravityWell>singularity', 'miasma>plagueSpores', 'prismRay>sanctumPrisms', 'stoneSpires>tectonicShift',
    'tidalWave>greatTsunami', 'umbralField>voidVeil',
  ]);
  assert.equal(EVOLUTIONS.length, 10, 'one evolution per base spell');
  for (const { from, to } of EVOLUTIONS) {
    const a = CAST_PROFILES[from], b = CAST_PROFILES[to];
    assert.ok(a && b, `${from} / ${to} profiles`);
    assert.equal(b.input, a.input, `${to} input`);
    assert.equal(b.aim, a.aim, `${to} aim`);
    const baseClasses = new Set(a.mana.map(manaClass));
    for (const m of b.mana) assert.ok(baseClasses.has(manaClass(m)), `${to} mana ${m} outside ${[...baseClasses]}`);
    // combat v3 (2026-12-12): rapid spells cost a small amount of mana, their evolutions too
    if (a.input === 'rapid') assert.ok(b.mana.every(m => m > 0 && m <= 6), `${to}: rapid evolution keeps a small cost (${b.mana})`);
    assert.equal(b.anchor, a.anchor, `${to}: same sustained anchor`);
    if (from === 'tidalWave') assert.ok(SPELLS[to].levels.every(l => l.cd >= 6), 'greatTsunami stays cooldown-limited');
    assert.equal(SPELLS[to].maxLevel, 1, 'single complete form (2026-12-12)');
    assert.equal(SPELLS[to].elements[0], SPELLS[from].elements[0]);
  }
});

test('evolving keeps the slot position and its auto flag', () => {
  const sim = mk('m2-evo-slot', 'emberPilgrim', [{ id: 'frostLances', level: 2 }, { id: 'tidalWave', level: 1 }, { id: 'stoneSpires', level: 1 }, { id: 'chainLightning', level: 5 }]);
  run(sim, inp(0), 1);
  assert.equal(sim.player.spells[4].id, 'chainLightning');
  assert.equal(sim.player.spells[4].auto, true, 'difficulty 0: slot 5 is an auto slot, ON');
  assert.ok(evolveSpell(sim.ctx, 'chainLightning', 'arcLash'));
  run(sim, inp(0), 1);
  assert.equal(sim.player.spells.length, 5);
  assert.equal(sim.player.spells[4].id, 'arcLash');
  assert.equal(sim.player.spells[4].level, 1);
  assert.equal(sim.player.spells[4].auto, true, 'the auto flag stayed with the position');
  assert.equal(sim.player.spells[4].input, 'tap', 'combat v3: arcLash is a tap like chainLightning');
  assert.equal(sim.player.spells[4].aim, 'direction');
});

for (const id of ['glacierLances', 'arcLash']) {
  test(`${id}: keeps its base spell's cell and pays mana per cast; a hit restores nothing (combat v3)`, () => {
    const sim = mk(`m2-gain-${id}`, 'emberPilgrim', [{ id, level: 1 }]);
    sim.ctx.mods.manaRegen = -MANA.regen;
    const p = sim.ctx.player;
    sim.dev.spawnEnemy('geode', p.x, p.z + 6);
    const eid = sim.enemies.id[sim.enemies.count - 1];
    run(sim, inp(0), 40, () => pin(sim, eid, p.x, p.z + 6));
    p.mana = 50;
    const ev = run(sim, inp(2, p.x, p.z + 6), 150, () => pin(sim, eid, p.x, p.z + 6));
    const n = casts(ev, id);
    assert.equal(sim.player.spells[1].input, CAST_PROFILES[id === 'arcLash' ? 'chainLightning' : 'frostLances'].input);
    assert.ok(n >= 2, `casts ${n}`);
    assert.ok(ev.some(e => e.t === 'hit'), 'it hit');
    const cost = CAST_PROFILES[id].mana[0];
    assert.ok(cost > 0);
    assert.ok(Math.abs(p.mana - (50 - n * cost)) < 1e-6, `mana ${p.mana} after ${n} hitting casts at ${cost}`);
  });
}

test('hellfire: blast, then burning ground; Lv3 ground erupts on expiry', () => {
  const sim = mk('m2-hellfire', 'emberPilgrim', [{ id: 'hellfire', level: 3 }]);
  const p = sim.ctx.player;
  sim.dev.spawnEnemy('geode', p.x, p.z + 8);
  const eid = sim.enemies.id[sim.enemies.count - 1];
  const ev = run(sim, inp(2, p.x, p.z + 8), 70, () => pin(sim, eid, p.x, p.z + 8));
  assert.equal(CAST_PROFILES.hellfire.input, 'rapid', 'combat v3: the rapid-cell evolution of fireball');
  assert.ok(casts(ev, 'hellfire') >= 2, `held: a short-cooldown rapid (${casts(ev, 'hellfire')} casts in 70 steps)`);
  assert.ok(sim.fx.filter(f => f.kind === 'hellfirePit').length <= SPELLS.hellfire.levels[0].maxPits, 'patches capped');
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'hellfireImpact'), 'blast');
  assert.ok(sim.fx.some(f => f.kind === 'hellfirePit'), 'burning ground');
  const ev2 = run(sim, inp(0), 60 * 4, () => pin(sim, eid, p.x, p.z + 8));
  assert.ok(ev2.some(e => e.t === 'burst' && e.kind === 'hellfireErupt'), 'Lv3 eruption');
});

test('glacierLances: a frozen enemy becomes a statue and shatters into shards', () => {
  const sim = mk('m2-glacier', 'emberPilgrim', [{ id: 'glacierLances', level: 1 }]);
  const p = sim.ctx.player;
  sim.dev.spawnEnemy('geode', p.x, p.z + 6);
  sim.dev.spawnEnemy('geode', p.x + 1.5, p.z + 7);
  const a = sim.enemies.id[sim.enemies.count - 2], b = sim.enemies.id[sim.enemies.count - 1];
  const hold = () => { pin(sim, a, p.x, p.z + 6); pin(sim, b, p.x + 1.5, p.z + 7); };
  let statue = false;
  const ev: SimEvent[] = [];
  for (let k = 0; k < 600 && !ev.some(e => e.t === 'burst' && e.kind === 'glacierShatter'); k++) {
    ev.push(...run(sim, inp(2, p.x, p.z + 6), 1, hold));
    if (sim.fx.some(f => f.kind === 'glacierStatue')) statue = true;
  }
  assert.ok(statue, 'statue fx while frozen');
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'glacierShatter'), 'shatter when the freeze ends');
});

test('stormDeluge: sustained × none, cooldown starts when the downpour ends; rain wets and leaves puddles', () => {
  const prof = CAST_PROFILES.stormDeluge;
  assert.equal(prof.input, 'sustained');
  assert.equal(prof.aim, 'none');
  assert.equal(prof.anchor, 'stormDeluge');
  const f = FUSIONS['lightning+water'] ?? Object.values(FUSIONS).find(r => r.result === 'stormDeluge');
  assert.equal(f?.result, 'stormDeluge', 'recipe kept');
  assert.deepEqual(REACTION_EXCLUSIONS.stormDeluge, ['conductiveSurge']);
  const sim = mk('m2-deluge', 'emberPilgrim', [{ id: 'stormDeluge', level: 1 }]);
  const p = sim.ctx.player;
  sim.dev.spawnEnemy('geode', p.x + 3, p.z + 3);
  const eid = sim.enemies.id[sim.enemies.count - 1];
  const hold = () => pin(sim, eid, p.x + 3, p.z + 3);
  const cd = SPELLS.stormDeluge.levels[0].cd;
  const ev = run(sim, inp(2), 60, hold);
  assert.equal(casts(ev, 'stormDeluge'), 1);
  const rain = sim.fx.find(x => x.kind === 'stormDeluge');
  assert.ok(rain, 'downpour alive');
  assert.ok(Math.hypot(rain.x - p.x, rain.z - p.z) < 1.5, 'centred on the player');
  assert.ok(sim.player.spells[1].cooldown > cd - 0.05, `cooldown frozen during the effect (${sim.player.spells[1].cooldown})`);
  const ev2 = run(sim, inp(2), 60 * 6, hold);
  assert.equal(casts(ev2, 'stormDeluge'), 0);
  assert.ok(ev2.some(e => e.t === 'chain' && e.kind === 'stormBolt'), 'bolts on the wet enemy');
  assert.ok(sim.fx.some(x => x.kind === 'puddle') || ev2.some(e => e.t === 'env'), 'puddles left');
  const left = sim.player.spells[1].cooldown;
  assert.ok(left < cd && left > cd - 1.5, `cooldown ticking after the end (${left})`);
  const ev3 = run(sim, inp(2), Math.round(60 * (left - 0.3)), hold);
  assert.equal(casts(ev3, 'stormDeluge'), 0, 'still cooling');
  const ev4 = run(sim, inp(2), 60, hold);
  assert.equal(casts(ev4, 'stormDeluge'), 1, 're-cast after effect + cooldown');
});

test('emSingularity excludes the generic Magnetize (its tethers already pull and ground)', () => {
  assert.ok(REACTION_EXCLUSIONS.emSingularity?.includes('magnetize'));
});

test('parked spells (thunderstorm, absoluteZero) are not obtainable anywhere', () => {
  for (const id of ['thunderstorm', 'absoluteZero']) {
    assert.equal(Object.hasOwn(SPELLS, id), false, `${id} in SPELLS`);
    assert.equal(SPELL_IDS.includes(id), false);
    assert.equal(CAST_PROFILES[id], undefined);
    assert.equal(BEHAVIOURS[id], undefined);
    assert.ok(!EVOLUTIONS.some(e => e.to === id || e.from === id));
    assert.ok(!Object.values(FUSIONS).some(f => f.result === id));
  }
  // and no offer ever shows them (crucible with everything eligible, level-ups)
  let k0 = 0;
  while (!['ice', 'lightning', 'water'].every(e => buildElementPool(`m2-parked-${k0}`, 'fire', 'water').includes(e as never))) k0++;
  const sim = mk(`m2-parked-${k0}`, 'emberPilgrim', [{ id: 'frostLances', level: 5 }, { id: 'chainLightning', level: 5 }, { id: 'tidalWave', level: 5 }], 'water');
  sim.dev.grantSpell('fireball', 5);
  run(sim, inp(0), 1);
  const seen = new Set<string>();
  sim.dev.forceOffer('crucible'); sim.step(inp(0));
  for (const c of pendingOf(sim)?.cards ?? []) seen.add(c.id);
  sim.skipOffer();
  for (let k = 0; k < 40; k++) { sim.dev.forceOffer('levelUp'); sim.step(inp(0)); for (const c of pendingOf(sim)?.cards ?? []) seen.add(c.id); sim.skipOffer(); }
  assert.ok(seen.has('arcLash') && seen.has('glacierLances') && seen.has('hellfire'), `evolutions offered: ${[...seen]}`);
  assert.ok(!seen.has('thunderstorm') && !seen.has('absoluteZero'));
});

// ---------------------------------------------------------------------------------------------------------------
// Altar replace

test('altar replace: only with five full slots; lowest level (ties → later slot), never the sole rapid spell', () => {
  // 4 slots: no replace card
  const four = mk('m2-alt4', 'emberPilgrim', [{ id: 'frostLances', level: 3 }, { id: 'tidalWave', level: 2 }, { id: 'stoneSpires', level: 2 }], 'wind');
  run(four, inp(0), 1);
  assert.equal(replacePlan(four.ctx, 'wind'), null);
  four.dev.forceOffer('altar'); four.step(inp(0));
  const o4 = pendingOf(four);
  assert.ok(o4 && o4.reason === 'altar');
  assert.ok(!o4.cards.some(c => c.kind === 'replaceSpell'));
  assert.ok(o4.cards.some(c => c.kind === 'newSpell' && c.id === 'galeBlades'));
  four.skipOffer();

  // 5 slots: chainLightning 5 (a tap since combat v3), frostLances 1 (the only rapid → protected), tidalWave 2,
  // stoneSpires 3, prismRay 2
  const sim = mk('m2-alt5', 'stormWanderer', [{ id: 'frostLances', level: 1 }, { id: 'tidalWave', level: 2 }, { id: 'stoneSpires', level: 3 }, { id: 'prismRay', level: 2 }], 'wind');
  sim.dev.grantSpell('chainLightning', 5);
  run(sim, inp(0), 1);
  assert.deepEqual(sim.player.spells.map(s => s.id), ['chainLightning', 'frostLances', 'tidalWave', 'stoneSpires', 'prismRay']);
  sim.dev.forceOffer('altar'); sim.step(inp(0));
  const o = pendingOf(sim);
  assert.ok(o && o.reason === 'altar');
  const card = o.cards.find(c => c.kind === 'replaceSpell');
  assert.ok(card, `replace card offered: ${o.cards.map(c => c.key)}`);
  assert.equal(card.id, 'galeBlades');
  assert.deepEqual(card.consumes, ['prismRay'], 'tie at Lv2 → the later slot; frostLances (sole rapid) protected');
  assert.equal(card.toLevel, 1);
  assert.ok(card.lines.includes('card.replace.from|old=prismRay;n=1'));
  sim.chooseOffer(card.key);
  assert.equal(sim.pendingOffer, null);
  run(sim, inp(0), 1);
  assert.deepEqual(sim.player.spells.map(s => s.id), ['chainLightning', 'frostLances', 'tidalWave', 'stoneSpires', 'galeBlades']);
  assert.equal(sim.player.spells[4].level, 1);
  assert.equal(sim.player.spells[4].auto, true, 'slot 5 keeps its auto flag');

  // new level = ceil(old / 2): replacing a Lv5 spell gives Lv3; a second rapid makes the lowest rapid replaceable
  const s2 = mk('m2-alt-lv', 'emberPilgrim', [{ id: 'frostLances', level: 4 }, { id: 'chainLightning', level: 3 }, { id: 'tidalWave', level: 5 }, { id: 'stoneSpires', level: 5 }], 'wind');
  s2.dev.grantSpell('fireball', 5);
  run(s2, inp(0), 1);
  const plan = replacePlan(s2.ctx, 'wind');
  assert.deepEqual(plan, { newId: 'galeBlades', oldId: 'chainLightning', level: 2 });
  s2.dev.grantSpell('chainLightning', 5);
  s2.dev.grantSpell('frostLances', 5);
  assert.deepEqual(replacePlan(s2.ctx, 'wind'), { newId: 'galeBlades', oldId: 'stoneSpires', level: 3 }, 'all Lv5 → the last slot, Lv3');
  // not offered when an evolved spell is the only tier-0 candidate missing, or the element is owned
  assert.equal(replacePlan(s2.ctx, 'fire'), null, 'fire is owned');
});

/** Read the pending offer without TS control-flow narrowing. */
function pendingOf(s: { readonly pendingOffer: Offer | null }): Offer | null { return s.pendingOffer; }

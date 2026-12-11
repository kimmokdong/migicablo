// Casting model v2 — milestone M4 (2026-12-11): the three classified-only fusions re-authored (infernoTornado,
// emSingularity, thermalShock), the forced fuse path for all four fusions, spored / blinded in the enemy view.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { CAST_PROFILES, FUSED_SPELLS, FUSIONS, SPELLS } from '../src/data/spells';
import { DESIGNED_ROWS, GENERIC_CAST } from '../src/data/spells/cast';
import { fuseLosesRapid } from '../src/sim/offers';
import { statusColumns } from '../src/sim/statuses';
import { killEnemy } from '../src/sim/deaths';

function mk(seed: string, extra: Array<{ id: string; level: number }> = [], character = 'emberPilgrim'): Sim {
  return createSim({ seed, characterId: character, difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
function spawn(sim: Sim, x: number, z: number, type = 'geode'): number {
  sim.dev.spawnEnemy(type, x, z);
  return sim.enemies.id[sim.enemies.count - 1];
}
function idx(sim: Sim, id: number): number { const e = sim.enemies; for (let i = 0; i < e.count; i++) if (e.id[i] === id) return i; return -1; }
function pin(sim: Sim, id: number, x: number, z: number): void { const i = idx(sim, id); if (i >= 0) { sim.enemies.x[i] = x; sim.enemies.z[i] = z; sim.enemies.hp[i] = 1e6; } }
function manaClass(m: number): string { return m <= 0 ? '0' : m < 14 ? 'low' : m < 28 ? 'mid' : 'high'; }
const slotOf = (sim: Sim, id: string) => sim.player.spells.findIndex(v => v.id === id);

/** v2 cells of the four implemented fusions (SPELL_DATABASE §0.6 fusion index) and the deliberate mana class. */
const CELLS: Record<string, { input: string; aim: string; mana: string; parents: [string, string] }> = {
  infernoTornado: { input: 'sustained', aim: 'direction', mana: 'high', parents: ['fireball', 'galeBlades'] },
  stormDeluge: { input: 'sustained', aim: 'none', mana: 'high', parents: ['tidalWave', 'chainLightning'] },
  emSingularity: { input: 'sustained', aim: 'point', mana: 'mid', parents: ['chainLightning', 'gravityWell'] },
  thermalShock: { input: 'tap', aim: 'point', mana: 'mid', parents: ['fireball', 'frostLances'] },
};

test('M4: every fusion has its authored v2 cell and mana class; none is left on the generic classification', () => {
  assert.deepEqual(FUSED_SPELLS.map(d => d.id).sort(), Object.keys(CELLS).sort());
  assert.deepEqual(Object.keys(GENERIC_CAST), [], 'no classified-only spells left');
  for (const [id, c] of Object.entries(CELLS)) {
    const p = CAST_PROFILES[id];
    assert.equal(p.input, c.input, id); assert.equal(p.aim, c.aim, id);
    assert.ok(DESIGNED_ROWS.has(id), `${id} rows are designed`);
    assert.ok(p.mana.every(m => manaClass(m) === c.mana), `${id} mana ${p.mana} is ${c.mana}`);
    if (p.input === 'sustained') assert.ok(p.anchor, `${id} sustained anchor`);
    assert.equal(SPELLS[id].levels.length, 3);
    assert.ok(Object.values(FUSIONS).some(f => f.result === id), `${id} has a recipe`);
  }
});

test('M4: fusions that eat a rapid parent carry the 연사형 소실 rule', () => {
  assert.equal(fuseLosesRapid(['fireball', 'frostLances'], 'thermalShock'), true);
  assert.equal(fuseLosesRapid(['chainLightning', 'gravityWell'], 'emSingularity'), true);
  assert.equal(fuseLosesRapid(['tidalWave', 'chainLightning'], 'stormDeluge'), true);
  assert.equal(fuseLosesRapid(['fireball', 'galeBlades'], 'infernoTornado'), false);
  // the fuse card of a rapid-eating fusion lists the rapid parent in `consumes` (what the card UI checks)
  const sim = mk('m4-rapidcard', [{ id: 'fireball', level: 5 }, { id: 'frostLances', level: 5 }]);
  sim.ctx.player.catalysts = 1;
  assert.ok(sim.useCatalyst());
  const card = sim.pendingOffer!.cards.find(c => c.kind === 'fuse' && c.id === 'thermalShock');
  assert.ok(card && fuseLosesRapid(card.consumes!, card.id));
});

// Forced path for all four: two Lv5 base parents with a recipe → crucible (catalyst) → fuse → play the fused spell for
// two minutes against waves; it must deal damage, spend mana as its class says and free a slot.
for (const [id, c] of Object.entries(CELLS)) {
  test(`forced fusion → ${id}: frees a slot, deals damage, spends its mana class`, () => {
    // a seed whose 7-element pool holds both parents' elements (cards outside the pool are never offered)
    let sim!: Sim;
    for (let n = 0; n < 40; n++) {
      sim = mk(`m4-force-${id}-${n}`, [{ id: c.parents[0], level: 5 }, { id: c.parents[1], level: 5 }]);
      if (c.parents.every(pid => sim.ctx.offers.pool.includes(SPELLS[pid].elements[0]))) break;
    }
    run(sim, inp(0), 1);
    const before = sim.player.spells.length;
    sim.ctx.player.catalysts = 1;
    assert.ok(sim.useCatalyst(), 'crucible opens');
    const card = sim.pendingOffer!.cards.find(k => k.kind === 'fuse' && k.id === id);
    assert.ok(card, `fuse card for ${id}`);
    sim.chooseOffer(card.key);
    assert.equal(sim.pendingOffer, null);
    assert.equal(sim.player.spells.length, before - 1, 'a slot is freed');
    const k = slotOf(sim, id);
    assert.ok(k >= 0 && c.parents.every(pid => slotOf(sim, pid) < 0), 'both parents consumed');
    const view = sim.player.spells[k];
    assert.equal(view.input, c.input); assert.equal(view.aim, c.aim);
    assert.equal(manaClass(view.manaCost ?? 0), c.mana, `${id} slot mana ${view.manaCost}`);
    const p = sim.ctx.player;
    const drops: number[] = [];
    let near = -1;
    const each = () => {
      if (sim.ctx.tick % 300 === 0) for (let q = 0; q < 8; q++) spawn(sim, p.x + (q % 4) * 1.2 - 1.8, p.z + 7 + Math.floor(q / 4) * 1.2);
      const e = sim.enemies;
      near = -1; let bd = Infinity;
      for (let i = 0; i < e.count; i++) { if (e.state[i] !== 1) continue; const d = Math.hypot(e.x[i] - p.x, e.z[i] - p.z); if (d < bd) { bd = d; near = i; } }
    };
    for (let s = 0; s < 120 * 60; s++) {
      each();
      const m0 = p.mana;
      const tx = near >= 0 ? sim.enemies.x[near] : p.x, tz = near >= 0 ? sim.enemies.z[near] : p.z + 6;
      sim.step(inp(1 << k, tx, tz));
      while (sim.pendingOffer) sim.skipOffer();
      const ev = sim.drainEvents();
      // mana spent on the cast step (reaction / kill refunds of the same step may only lower the drop)
      if (ev.some(e => e.t === 'cast' && (e as { spellId?: string }).spellId === id)) drops.push(m0 - p.mana);
    }
    assert.ok((sim.stats.damageBySpell[id] ?? 0) > 0, `${id} dealt damage`);
    assert.ok(drops.length >= 2, `${id} cast ${drops.length} times`);
    const cost = sim.player.spells[slotOf(sim, id)].manaCost!;
    for (const d of drops) assert.ok(d < cost * 1.05, `${id} spent ${d.toFixed(1)} on a cast (cost ${cost})`);
    const med = [...drops].sort((a, b) => a - b)[Math.floor(drops.length / 2)];
    assert.ok(med > cost * 0.9, `${id} median spend ${med.toFixed(1)} per cast (cost ${cost}, class ${c.mana})`);
  });
}

test('infernoTornado: launched along the aim; it runs the lane straight and holds at its end (Lv1 does not feed)', () => {
  const sim = mk('m4-tornado', [{ id: 'infernoTornado', level: 1 }]);
  const p = sim.ctx.player;
  run(sim, inp(2, p.x + 10, p.z), 20);
  const t = sim.fx.find(f => f.kind === 'infernoTornado');
  assert.ok(t, 'tornado');
  const x0 = t.x, z0 = t.z;
  assert.ok(x0 > p.x + 2 && Math.abs(z0 - p.z) < 0.3, 'starts in front of the player along the aim');
  run(sim, inp(0), 60 * 4);
  const t2 = sim.fx.find(f => f.kind === 'infernoTornado')!;
  const lane = SPELLS.infernoTornado.levels[0].lane;
  // launched 2.5 m in front of the player, then `lane` m straight out along the aim, and it holds there
  assert.ok(Math.abs(t2.x - (p.x + 2.5 + lane)) < 0.5 && Math.abs(t2.z - z0) < 0.5, `lane end ${t2.x - p.x} m (expected ${2.5 + lane})`);
  run(sim, inp(0), 60);
  assert.ok(Math.abs(sim.fx.find(f => f.kind === 'infernoTornado')!.x - t2.x) < 0.3, 'holds at the lane end');
  assert.ok(sim.player.spells[1].active! > 0, 'sustained: active while the tornado lives');
  // Lv2 feeds on Burning enemies (core grows); Lv1 does not
  for (const lv of [1, 2]) {
    const s2 = mk(`m4-tornado-feed${lv}`, [{ id: 'infernoTornado', level: lv }]);
    const q = s2.ctx.player;
    const id = spawn(s2, q.x + 2.5, q.z);
    run(s2, inp(0), 60, () => pin(s2, id, q.x + 2.5, q.z));
    const c = statusColumns(s2.ctx.enemies);
    run(s2, inp(2, q.x + 10, q.z), 20, () => { pin(s2, id, s2.fx.find(f => f.kind === 'infernoTornado')?.x ?? q.x + 2.5, q.z); const i = idx(s2, id); c.burnT[i] = 3; c.burnDps[i] = 5; });
    const r = s2.fx.find(f => f.kind === 'infernoTornado')!.radius;
    const base = SPELLS.infernoTornado.levels[lv - 1].core;
    if (lv === 1) assert.equal(r, base, 'Lv1 does not feed'); else assert.ok(r > base, `Lv2 feeds (${r})`);
  }
});

test('emSingularity: core at the cursor tethers, discharges after the flip; cooldown starts when the core is gone', () => {
  const sim = mk('m4-em', [{ id: 'emSingularity', level: 1 }]);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3].map(q => spawn(sim, p.x + q - 1.5, p.z + 10));
  run(sim, inp(0), 60);
  const ev = run(sim, inp(2, p.x, p.z + 8), 30);
  const core = sim.fx.find(f => f.kind === 'emSingularity');
  assert.ok(core && Math.hypot(core.x - p.x, core.z - (p.z + 8)) < 0.2, 'placed at the cursor point');
  const all = ev.concat(run(sim, inp(0), 60 * 4));
  assert.ok(all.some(e => e.t === 'chain' && e.kind === 'emTether'), 'tethers');
  assert.ok(all.some(e => e.t === 'burst' && e.kind === 'emDischarge'), 'discharge');
  assert.ok(ids.some(id => idx(sim, id) < 0 || sim.enemies.hp[idx(sim, id)] < sim.enemies.maxHp[idx(sim, id)]), 'it hurts');
  assert.equal(sim.fx.some(f => f.kind === 'emSingularity'), false, 'core gone');
  const v = sim.player.spells[1];
  assert.ok(v.cooldown > SPELLS.emSingularity.levels[0].cd - 4.5, `cooldown ran only after the core ended (${v.cooldown})`);
});

test('thermalShock: cold at the cursor, a meteor lands as the heat and fractures the marked; Lv2 leaves capped pits', () => {
  const sim = mk('m4-thermal', [{ id: 'thermalShock', level: 2 }]);
  const p = sim.ctx.player;
  const id = spawn(sim, p.x, p.z + 8);
  run(sim, inp(0), 60, () => pin(sim, id, p.x, p.z + 8));
  let ev = run(sim, inp(2, p.x, p.z + 8), 2, () => pin(sim, id, p.x, p.z + 8));
  const met = sim.fx.find(f => f.kind === 'hellfireMeteor' && f.spellId === 'thermalShock');
  assert.ok(met && Math.hypot(met.x - p.x, met.z - (p.z + 8)) < 0.2, 'meteor over the cursor point');
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'thermalCold'));
  ev = run(sim, inp(0), 60, () => pin(sim, id, p.x, p.z + 8));
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'thermalHeat'), 'heat on landing');
  assert.ok(ev.some(e => e.t === 'burst' && e.kind === 'thermalFracture'), 'marked enemy fractures');
  assert.equal(sim.fx.filter(f => f.kind === 'meteorPit').length, 1, 'Lv2 pit');
  sim.ctx.player.mana = 1e4;
  for (let k = 0; k < 3; k++) run(sim, inp(2, p.x + (k - 1) * 5, p.z + 8), 120);
  assert.equal(sim.fx.filter(f => f.kind === 'meteorPit').length, SPELLS.thermalShock.levels[1].maxPits, 'pit cap');
  // Lv1: no pit
  const s1 = mk('m4-thermal1', [{ id: 'thermalShock', level: 1 }]);
  run(s1, inp(2, s1.ctx.player.x, s1.ctx.player.z + 8), 90);
  assert.equal(s1.fx.filter(f => f.kind === 'meteorPit').length, 0);
});

test('M4 view: spore / blind on the enemy view (0..1, fading to 0); burst clouds readable via data[2]', () => {
  const sim = mk('m4-view', [{ id: 'plagueSpores', level: 1 }]);
  const p = sim.ctx.player;
  const ids = [0, 1, 2].map(q => spawn(sim, p.x + q - 1, p.z));
  const hold = () => ids.forEach((id, q) => pin(sim, id, p.x + q - 1, p.z));
  run(sim, inp(0), 60, hold);
  const c = statusColumns(sim.ctx.enemies);
  const i0 = idx(sim, ids[0]);
  c.blindT[i0] = sim.time + 1;
  run(sim, inp(2), 40, hold);
  const v = sim.enemies;
  assert.ok(v.spore && v.blind, 'fields present');
  assert.ok(v.spore[idx(sim, ids[0])] > 0.99, 'spored → 1');
  assert.ok(v.blind[idx(sim, ids[0])] > 0, 'blinded → > 0');
  killEnemy(sim.ctx, idx(sim, ids[1]), null, { noDrop: true });
  run(sim, inp(0), 2, hold);
  const burst = sim.fx.find(f => f.kind === 'miasmaMini' && f.spellId === 'plagueSpores');
  assert.ok(burst && burst.data[2] === 1, 'burst cloud flagged data[2] = 1');
  assert.ok(!sim.fx.some(f => f.kind === 'miasmaCloud' && f.spellId === 'plagueSpores' && f.data[2] === 1), 'trail clouds are not flagged');
  // decay: stop the spores and let everything run out
  const blindStart = v.blind[idx(sim, ids[0])];
  run(sim, inp(0), 60 * 12, () => { hold(); c.sporeT[idx(sim, ids[0])] = Math.min(c.sporeT[idx(sim, ids[0])], sim.time + 0.3); });
  assert.equal(v.spore[idx(sim, ids[0])], 0, 'spore fades to 0');
  assert.equal(v.blind[idx(sim, ids[0])], 0, `blind fades to 0 (was ${blindStart})`);
});

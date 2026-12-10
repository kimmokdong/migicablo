// Manual casting (control redesign 2026-12-11): held/auto slots, mana, castFail rising edge, auto guards, aim clamp,
// ultimate = free casts, setAutoCast / swapSlots, slot views.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { MANA } from '../src/data/spells';

function mk(seed: string, character = 'emberPilgrim', extra: Array<{ id: string; level: number }> = []): Sim {
  return createSim({ seed, characterId: character, difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
const casts = (ev: SimEvent[], id?: string) => ev.filter(e => e.t === 'cast' && (!id || e.spellId === id)).length;

test('slot views expose manual-casting fields; starter is a 0-mana rapid spell for every character', () => {
  for (const ch of ['emberPilgrim', 'frostArchivist', 'stormWanderer']) {
    const sim = mk('mc-views', ch);
    const v = sim.player.spells[0];
    assert.equal(v.manaCost, 0, ch);
    assert.ok(v.castType, ch);
    assert.ok((v.range ?? 0) > 0, ch);
    assert.equal(v.auto, false, ch);
    assert.ok(sim.player.mana === 100 && sim.player.maxMana === 100 && sim.player.manaRegen === MANA.regen);
  }
});

test('held bit casts and repeats; no bit = no cast (no basic attack)', () => {
  const sim = mk('mc-held');
  sim.dev.spawnEnemy('geode', 0, 8);
  assert.equal(casts(run(sim, inp(0, 0, 8), 120)), 0);
  const n = casts(run(sim, inp(1, 0, 8), 120));      // emberBolt cd 0.42 s → ~4–5 casts in 2 s
  assert.ok(n >= 4 && n <= 6, `casts ${n}`);
});

test('mana: fireball spends mana; castFail once per press', () => {
  const sim = mk('mc-mana', 'emberPilgrim', [{ id: 'fireball', level: 1 }]);
  sim.dev.spawnEnemy('geode', 0, 10);
  const ev = run(sim, inp(2, 0, 10), 60 * 6);          // hold slot 1 for 6 s
  const fired = casts(ev, 'fireball');
  assert.ok(fired >= 6, `fireball casts ${fired}`);
  // cd 1.1 s, 14 mana, regen 6/s → net ≈ −7/s while held
  assert.ok(sim.player.mana < 70, `mana ${sim.player.mana}`);
  assert.equal(ev.filter(e => e.t === 'castFail').length, 0, 'holding never spams castFail');
  // drain to empty, release, press again with too little mana → exactly one castFail
  run(sim, inp(2, 0, 10), 60 * 4);
  sim.player.mana = 1;
  run(sim, inp(0, 0, 10), 1);
  (sim.player as { mana: number }).mana = 1;
  const ev2 = run(sim, inp(2, 0, 10), 30);
  const fails = ev2.filter(e => e.t === 'castFail');
  assert.equal(fails.length, 1);
  assert.deepEqual(fails[0], { t: 'castFail', slot: 1, reason: 'mana' });
});

test('auto slot: needs an enemy in the useful area and keeps the mana reserve', () => {
  const sim = mk('mc-auto', 'emberPilgrim', [{ id: 'stoneSpires', level: 1 }]);
  sim.setAutoCast(1, true);
  assert.equal(sim.player.spells[1].auto, true);
  // no enemy at the aim point → no cast
  assert.equal(casts(run(sim, inp(0, 0, 8), 60), 'stoneSpires'), 0);
  sim.dev.spawnEnemy('geode', 0, 8);
  const ev = run(sim, inp(0, 0, 8), 60 * 3);
  const n = casts(ev, 'stoneSpires');
  assert.ok(n >= 2, `auto casts ${n}`);
  assert.ok(sim.player.mana >= MANA.autoReserve * 100 - 1e-6, `reserve kept: ${sim.player.mana}`);
});

test('aim point is clamped to the spell range; ground telegraph appears there', () => {
  const sim = mk('mc-clamp', 'emberPilgrim', [{ id: 'stoneSpires', level: 1 }]);
  let tel;
  for (let k = 0; k < 30 && !tel; k++) { run(sim, inp(2, 0, 40), 1); tel = sim.fx.find(f => f.kind === 'spireTelegraph'); }
  assert.ok(tel, 'telegraph spawned');
  const r = sim.player.spells[1].range!;
  assert.ok(Math.abs(Math.hypot(tel.x - sim.player.x, tel.z - sim.player.z) - r) < 0.2);
});

test('ultimate makes casts free; swapSlots moves the spell to the other button', () => {
  const sim = mk('mc-ult', 'emberPilgrim', [{ id: 'fireball', level: 1 }]);
  sim.dev.spawnEnemy('geode', 0, 10);
  sim.player.ultCharge = 1;
  const before = sim.player.mana;
  run(sim, { ...inp(2, 0, 10), ultimate: true }, 1);
  run(sim, inp(2, 0, 10), 120);
  assert.ok(sim.player.mana >= before - 1e-6, 'no mana spent during the ultimate');
  sim.swapSlots(0, 1);
  assert.equal(sim.player.spells[0].id, 'fireball');
  assert.equal(sim.player.spells[1].id, 'emberBolt');
});

test('legacy callers (no cast field) still auto-cast without mana', () => {
  const sim = mk('mc-legacy');
  sim.dev.spawnEnemy('geode', 0, 8);
  const ev = run(sim, { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false }, 120);
  assert.ok(casts(ev) >= 3);
});

test('ground spell at void: snaps to walkable ground within 2 m, else castFail invalid without mana', () => {
  const seed = 'mc-void';
  const world = makeArenaWorld(seed);
  const sim = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world, dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'stoneSpires', level: 1 }] } });
  const p = sim.player, n = world.cells, half = (n * world.cell) / 2;
  const tx = p.x, tz = p.z + 8;
  const setVoid = (r: number) => {
    for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
      const x = (cx + 0.5) * world.cell - half, z = (cz + 0.5) * world.cell - half;
      if (Math.hypot(x - tx, z - tz) <= r) world.walk[cz * n + cx] = 0;
    }
  };
  setVoid(3.5);
  const mana0 = p.mana;
  const ev = run(sim, inp(2, tx, tz), 60);
  const fails = ev.filter(e => e.t === 'castFail');
  assert.equal(casts(ev, 'stoneSpires'), 0);
  assert.equal(fails.length, 1);
  assert.deepEqual(fails[0], { t: 'castFail', slot: 1, reason: 'invalid' });
  assert.ok(p.mana >= mana0 - 1e-6, 'no mana spent');
  // only a small hole: the cast lands on the nearest walkable ground (≤ 2 m away)
  const sim2 = createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: [{ id: 'stoneSpires', level: 1 }] } });
  const w2 = sim2.config.world;
  for (let cz = 0; cz < n; cz++) for (let cx = 0; cx < n; cx++) {
    const x = (cx + 0.5) * w2.cell - half, z = (cz + 0.5) * w2.cell - half;
    if (Math.hypot(x - tx, z - tz) <= 1.2) w2.walk[cz * n + cx] = 0;
  }
  let tel;
  for (let k = 0; k < 40 && !tel; k++) { run(sim2, inp(2, tx, tz), 1); tel = sim2.fx.find(f => f.kind === 'spireTelegraph'); }
  assert.ok(tel, 'cast happened');
  const d = Math.hypot(tel.x - tx, tel.z - tz);
  assert.ok(d > 1 && d <= 2.01, `snapped ${d}`);
});

test('target spell with no enemy: castFail noTarget once per press, no cooldown, no mana', () => {
  const sim = mk('mc-notarget', 'stormWanderer');
  const ev = run(sim, inp(1, 0, 8), 90);
  assert.equal(casts(ev), 0);
  assert.deepEqual(ev.filter(e => e.t === 'castFail'), [{ t: 'castFail', slot: 0, reason: 'noTarget' }]);
  assert.equal(sim.player.spells[0].cooldown, 0);
  // release and press again → reports again
  run(sim, inp(0, 0, 8), 1);
  assert.equal(run(sim, inp(1, 0, 8), 5).filter(e => e.t === 'castFail').length, 1);
});

test('bulwark bash: telegraphed cone wind-up (~0.45 s); stepping out of it avoids the hit', () => {
  for (const dodge of [false, true]) {
    const sim = mk('mc-bash');
    const p = sim.ctx.player;
    sim.dev.spawnEnemy('bulwark', p.x, p.z + 2.2);
    let tele = -1, hit = -1;
    for (let k = 0; k < 240 && hit < 0; k++) {
      sim.ctx.dev.invincible = false;
      run(sim, inp(0, p.x, p.z + 2), 1);
      if (tele < 0 && sim.fx.some(f => f.kind === 'telegraphCone' && f.hostile)) tele = sim.time;
      if (dodge && tele >= 0 && sim.time - tele > 0.15) { p.x = p.x + 0; p.z = p.z - 6; }
      if (p.hp < p.maxHp) hit = sim.time;
      if (dodge && tele >= 0 && sim.time - tele > 0.8) break;
    }
    assert.ok(tele >= 0, 'telegraph shown');
    if (!dodge) assert.ok(hit - tele >= 0.4, `hit ${hit} after telegraph ${tele}`);
    else assert.equal(hit, -1, 'dodged');
  }
});

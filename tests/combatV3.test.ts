// Combat v3 Stage A (2026-12-12, docs/game/combat-v3-mana-reactions.md §3): every spell costs mana (rapid a little);
// the rapid cell is fireball + frostLances, chainLightning is a tap; evolutions keep their base cell; mana comes from
// regeneration, passives and reactions only; at empty mana a held rapid spell fires as fast as regeneration pays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { CAST_PROFILES, EVOLUTIONS, MANA, SPELLS } from '../src/data/spells';
import { statusColumns } from '../src/sim/statuses';

function mk(seed: string, character = 'emberPilgrim', extra: Array<{ id: string; level: number }> = []): Sim {
  return createSim({ seed, characterId: character, difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: extra } });
}
const inp = (cast: number, tx?: number, tz?: number): InputState => ({ moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz });
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
const casts = (ev: SimEvent[], id?: string) => ev.filter(e => e.t === 'cast' && (!id || e.spellId === id)).length;
function spawnPinned(sim: Sim, x: number, z: number): () => void {
  sim.dev.spawnEnemy('geode', x, z);
  const id = sim.enemies.id[sim.enemies.count - 1];
  return () => { const e = sim.enemies; for (let i = 0; i < e.count; i++) if (e.id[i] === id) { e.x[i] = x; e.z[i] = z; e.hp[i] = 1e6; } };
}

test('the rapid cell is fireball + frostLances with a small cost; chainLightning is a costly tap', () => {
  const rapid = Object.keys(CAST_PROFILES).filter(id => SPELLS[id]?.tier === 0 && CAST_PROFILES[id].input === 'rapid').sort();
  assert.deepEqual(rapid, ['fireball', 'frostLances']);
  for (const id of rapid) {
    const p = CAST_PROFILES[id];
    assert.ok(p.mana.every(m => m > 0 && m <= 4), `${id} small cost ${p.mana}`);
    for (const row of SPELLS[id].levels) {
      assert.ok(row.cd <= 0.5, `${id} short cooldown ${row.cd}`);
      // regeneration alone must not sustain it forever (mana per second above base regen)
      assert.ok(p.mana[0] / row.cd > MANA.regen, `${id}: ${p.mana[0]}/${row.cd}s outruns regen`);
    }
  }
  const cl = CAST_PROFILES.chainLightning;
  assert.equal(cl.input, 'tap'); assert.equal(cl.aim, 'direction');
  assert.ok(cl.mana.every(m => m >= 9 && m <= 11), `chainLightning ${cl.mana}`);
  assert.ok(SPELLS.chainLightning.levels.every(r => r.cd >= 1.1), 'about 1.2 s');
  // second pass (2026-12-12): one chain fewer per level (its excess V was control + reaction partner, not damage)
  assert.deepEqual(SPELLS.chainLightning.levels.map(r => r.chains), [3, 4, 4, 5, 5]);
  // frostLances: one narrow line, pierce 2 → 4
  assert.ok(SPELLS.frostLances.levels.every(r => r.count === 1 && (r.fan ?? 0) <= 0.06));
  assert.deepEqual(SPELLS.frostLances.levels.map(r => r.pierce), [2, 3, 3, 4, 4]);
});

test('fireball as rapid × direction: short cooldown, 4 mana, a small blast (level-1 radius) that still burns', () => {
  const sim = mk('v3-fb');
  sim.ctx.mods.manaRegen = -MANA.regen;
  const p = sim.ctx.player;
  const hold = spawnPinned(sim, p.x, p.z + 8);
  run(sim, inp(0), 20, hold);
  const ev = run(sim, inp(1, p.x, p.z + 8), 60, hold);
  const n = casts(ev, 'fireball');
  assert.ok(n >= 2 && n <= 3, `held 1 s at cd 0.5: ${n} casts`);
  assert.equal(p.mana, 100 - n * 4);
  const blast = ev.find(e => e.t === 'burst' && e.kind === 'fireballExplosion') as { radius: number } | undefined;
  const r1 = SPELLS.fireball.levels[0].radius as number;
  assert.ok(r1 <= 2 && blast && Math.abs(blast.radius - r1) < 1e-6, `blast r ${blast?.radius} (row ${r1})`);
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(e.burnT[sim.enemies.count - 1] > 0, 'Burn applied');
});

test('chainLightning as tap: one cast per ~1.2 s while held, ~10 mana each, still chains along the aim line', () => {
  const sim = mk('v3-cl', 'stormWanderer');
  sim.ctx.mods.manaRegen = -MANA.regen;
  const p = sim.ctx.player;
  const holds = [spawnPinned(sim, p.x, p.z + 7), spawnPinned(sim, p.x + 2, p.z + 9), spawnPinned(sim, p.x - 2, p.z + 10)];
  const hold = () => holds.forEach(h => h());
  run(sim, inp(0), 20, hold);
  const ev = run(sim, inp(1, p.x, p.z + 10), 150, hold);
  const n = casts(ev, 'chainLightning');
  assert.equal(n, 3, '0 s, 1.2 s, 2.4 s');
  assert.equal(p.mana, 100 - n * CAST_PROFILES.chainLightning.mana[0]);
  const hit = new Set(ev.filter(e => e.t === 'hit').map(e => (e as { enemy: number }).enemy));
  assert.ok(hit.size >= 3, `chained to ${hit.size} enemies`);
});

test('at empty mana a held rapid spell keeps firing at the pace regeneration pays for (no lock-out, one castFail)', () => {
  const sim = mk('v3-empty');
  const p = sim.ctx.player;
  const hold = spawnPinned(sim, p.x, p.z + 8);
  run(sim, inp(0), 20, hold);
  p.mana = 0;
  const secs = 10;
  const ev = run(sim, inp(1, p.x, p.z + 8), 60 * secs, hold);
  const n = casts(ev, 'fireball');
  const cost = CAST_PROFILES.fireball.mana[0], cd = SPELLS.fireball.levels[0].cd;
  const paid = MANA.regen * secs / cost;                 // casts regeneration pays for
  assert.ok(Math.abs(n - paid) <= 1.5, `${n} casts in ${secs} s at empty mana (regen pays ${paid.toFixed(1)})`);
  assert.ok(n / (secs / cd) > 0.7, `cadence ${(n / (secs / cd) * 100).toFixed(0)} % of the cooldown pace`);
  assert.ok(ev.filter(e => e.t === 'castFail').length <= 1, 'no castFail spam while held');
  // never a long stall: the longest gap between two casts stays near cost / regen
  let gap = 0, last = -1, step = 0;
  for (let k = 0; k < 60; k++) { const e2 = run(sim, inp(1, p.x, p.z + 8), 1, hold); step++; if (casts(e2) > 0) { if (last >= 0) gap = Math.max(gap, step - last); last = step; } }
  assert.ok(gap <= Math.ceil(60 * cost / MANA.regen) + 2, `longest gap ${gap} steps`);
});

test('evolutions keep their cell: hellfire and glacierLances rapid with a small cost, arcLash a tap; crystalConductor rapid with a cost', () => {
  const cell = (id: string) => `${CAST_PROFILES[id].input}×${CAST_PROFILES[id].aim}`;
  for (const { from, to } of EVOLUTIONS) assert.equal(cell(to), cell(from), `${to} keeps ${from}'s cell`);
  assert.equal(cell('hellfire'), 'rapid×direction');
  assert.equal(cell('glacierLances'), 'rapid×direction');
  assert.equal(cell('arcLash'), 'tap×direction');
  for (const id of ['hellfire', 'glacierLances', 'crystalConductor']) {
    assert.equal(CAST_PROFILES[id].input, 'rapid');
    assert.ok(CAST_PROFILES[id].mana.every(m => m > 0 && m <= 5), `${id} ${CAST_PROFILES[id].mana}`);
  }
  // hellfire: heavier bolts with a short cooldown, small burning patches with a cap
  for (const r of SPELLS.hellfire.levels) {
    assert.ok(r.cd <= 0.6 && r.dmg > SPELLS.fireball.levels[4].dmg, `hellfire bolt ${r.dmg} / cd ${r.cd}`);
    assert.ok(r.pitR <= 1.9 && r.pitR < r.radius && r.maxPits <= 4, 'small, capped patches');
  }
});

test('mana sources: regeneration (+ passives) and reactions only; spent mana is counted', () => {
  const sim = createSim({ seed: 'v3-src', characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld('v3-src'), dev: { invincible: true, startSpells: [{ id: 'chainLightning', level: 2 }] } });
  for (let k = 0; k < 60 * 90; k++) {
    const p = sim.player;
    let best = -1, bd = 1e9;
    for (let i = 0; i < sim.enemies.count; i++) { const d = Math.hypot(sim.enemies.x[i] - p.x, sim.enemies.z[i] - p.z); if (d < bd) { bd = d; best = i; } }
    sim.step(inp(best >= 0 && bd < 14 ? 3 : 0, best >= 0 ? sim.enemies.x[best] : p.x, best >= 0 ? sim.enemies.z[best] : p.z + 5));
    while (sim.pendingOffer) sim.skipOffer();
    sim.drainEvents();
  }
  const st = sim.stats;
  assert.ok(st.kills > 20 && (st.manaSpent ?? 0) > 100, `kills ${st.kills}, spent ${st.manaSpent}`);
  assert.equal(st.manaIn!.hit, 0);
  assert.equal(st.manaIn!.kill, 0);
  assert.ok(st.manaIn!.regen > 0);
  const total = Object.values(st.manaIn!).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - (st.manaGained ?? 0) - st.manaIn!.regen - st.manaIn!.passive) < 1e-6, 'gainMana sources add up');
  // income − spent = mana change from the start (100)
  assert.ok(Math.abs(100 + total - (st.manaSpent ?? 0) - sim.player.mana!) < 1e-3, 'mana ledger balances');
});

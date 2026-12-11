// Combat v3 reaction ownership (2026-12-12, docs/game/combat-v3-mana-reactions.md §2): "반응은 서로 다른 마법 둘이 만나야
// 일어납니다" — a spell never detonates a status only it applied; a second source makes the status shared; environment /
// innate statuses are always shared; two different spells (fusions included) react; a fusion's own mechanic still runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import { hitEnemy, type HitSpec } from '../src/sim/combat';
import { applyStatus, setStatusSource, statusColumns, updateStatuses } from '../src/sim/statuses';
import { REACTIONS, REACTION_EXCLUSIONS } from '../src/data/reactions';
import { INNATE } from '../src/data/enemies';

function mk(seed: string, startSpells: Array<{ id: string; level: number }> = []): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells } });
}
const idle = { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast: 0 };
function pack(sim: Sim, n: number, dist = 6): void {
  const p = sim.ctx.player;
  for (let k = 0; k < n; k++) sim.dev.spawnEnemy('geode', p.x - 1.5 + k, p.z + dist);
  for (let k = 0; k < 40; k++) sim.step(idle);
  sim.drainEvents();
  const e = sim.ctx.enemies;
  for (let i = 0; i < e.count; i++) { e.hp[i] = e.maxHp[i] = 1e6; }
}
const hit = (sim: Sim, i: number, spellId: string, el: string, extra: Partial<HitSpec> = {}) =>
  hitEnemy(sim.ctx, i, { amount: 5, elements: [el as never], spellId, slot: -1, noCrit: true, ...extra });
const burn: Partial<HitSpec> = { status: 'burn', statusPower: 2, statusDur: 4 };
const count = (sim: Sim, id: string) => sim.stats.reactionCounts[id] ?? 0;

test('own status is never detonated by the same spell; another spell detonates it', () => {
  const sim = mk('own-1');
  pack(sim, 2);
  hit(sim, 0, 'steamGeyser', 'fire', burn);            // steamGeyser burns enemy 0 …
  hit(sim, 0, 'steamGeyser', 'water');                 // … and its own water does not burst it
  assert.equal(count(sim, 'steamBurst'), 0);
  assert.ok(statusColumns(sim.ctx.enemies).burnT[0] > 0, 'Burn still there');
  hit(sim, 0, 'tidalWave', 'water');                   // a different spell does
  assert.equal(count(sim, 'steamBurst'), 1);
});

test('a second source makes the status shared — then the first spell may detonate it too', () => {
  const sim = mk('own-2');
  pack(sim, 1);
  hit(sim, 0, 'plasmaOrb', 'lightning', { status: 'shock', statusPower: 1, statusDur: 3 });
  hit(sim, 0, 'plasmaOrb', 'fire');
  assert.equal(count(sim, 'overload'), 0, 'own Shock, own fire: nothing');
  hit(sim, 0, 'chainLightning', 'lightning', { status: 'shock', statusPower: 1, statusDur: 3 });   // refreshed by another
  hit(sim, 0, 'plasmaOrb', 'fire');
  assert.equal(count(sim, 'overload'), 1, 'shared Shock: plasmaOrb may overload it');
});

test('environment and innate statuses are always shared', () => {
  const sim = mk('own-3');
  pack(sim, 2);
  const prev = setStatusSource(0);                     // e.g. rain (environment update runs with no spell source)
  applyStatus(sim.ctx, 0, 'wet', 1, 6, 1);
  setStatusSource(prev);
  hit(sim, 0, 'stormDeluge', 'water');                 // a water spell re-wetting it later does not take it over
  hit(sim, 0, 'chainLightning', 'lightning');
  assert.equal(count(sim, 'conductiveSurge'), 1);
  const e = sim.ctx.enemies as typeof sim.ctx.enemies & { innate: Uint8Array; innateT: Float32Array };
  e.innate[1] = 2; e.innateT[1] = INNATE.reprime;      // pre-primed burning enemy
  sim.ctx.tick++; updateStatuses(sim.ctx);
  assert.ok(statusColumns(e).burnT[1] > 0);
  hit(sim, 1, 'tidalWave', 'water');
  assert.equal(count(sim, 'steamBurst'), 1);
});

test('two different fusions react with each other; the HUD helper agrees with the rule', () => {
  const sim = mk('own-4', [{ id: 'plasmaOrb', level: 1 }, { id: 'blazingBile', level: 1 }]);
  pack(sim, 2);
  const slotOrb = sim.player.spells.findIndex(v => v.id === 'plasmaOrb');
  const slotBile = sim.player.spells.findIndex(v => v.id === 'blazingBile');
  const overload = REACTIONS.findIndex(r => r.id === 'overload');
  hit(sim, 0, 'plasmaOrb', 'lightning', { status: 'shock', statusPower: 1, statusDur: 3 });
  assert.equal(sim.reactionReady(slotOrb, overload, 0), false, 'own Shock: not ready for plasmaOrb');
  assert.equal(sim.reactionReady(slotBile, overload, 0), true, 'ready for the other fusion');
  hit(sim, 0, 'blazingBile', 'fire');
  assert.equal(count(sim, 'overload'), 1);
  assert.equal(sim.reactionReady(slotBile, overload, 0), false, 'consumed (and on ICD)');
});

test('cast path and fx count as the spell: plasmaOrb alone never overloads its own Burn + Shock', () => {
  const sim = mk('own-5', [{ id: 'plasmaOrb', level: 3 }]);
  pack(sim, 6, 7);
  const slot = sim.player.spells.findIndex(v => v.id === 'plasmaOrb');
  const p = sim.ctx.player;
  for (let k = 0; k < 600; k++) {
    const e = sim.ctx.enemies;
    for (let i = 0; i < e.count; i++) e.hp[i] = 1e6;
    p.mana = p.maxMana;
    sim.step({ ...idle, cast: 1 << slot, targetX: p.x, targetZ: p.z + 7 });
  }
  assert.ok((sim.stats.statusCounts.shock ?? 0) > 0 && (sim.stats.statusCounts.burn ?? 0) > 0, 'it does prime');
  assert.equal(count(sim, 'overload'), 0);
});

test("a fusion's own built-in mechanic is unaffected (stormDeluge still arcs across its own Wet)", () => {
  const sim = mk('own-6', [{ id: 'stormDeluge', level: 1 }]);
  pack(sim, 4, 4);
  const slot = sim.player.spells.findIndex(v => v.id === 'stormDeluge');
  const p = sim.ctx.player;
  let arcs = 0;
  for (let k = 0; k < 480; k++) {
    const e = sim.ctx.enemies;
    for (let i = 0; i < e.count; i++) e.hp[i] = 1e6;
    p.mana = p.maxMana;
    sim.step({ ...idle, cast: 1 << slot });
    for (const ev of sim.drainEvents()) if (ev.t === 'chain' && ev.kind === 'stormArc') arcs++;
  }
  assert.ok(arcs > 0, 'stormArc chains');
  assert.ok(REACTION_EXCLUSIONS.stormDeluge.includes('conductiveSurge'));
  assert.ok(!('steamGeyser' in REACTION_EXCLUSIONS) && !('infernoTornado' in REACTION_EXCLUSIONS), 'covered by the rule');
});

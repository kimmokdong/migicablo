// Casting model v2 — milestone M5a (2026-12-11): one focused test per Tier S batch-A fusion's signature mechanic. The
// generic forced path (fuse, damage, mana class, leaks, determinism) for every fusion is in tests/fusions.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSim, type Sim } from '../src/sim/sim';
import { makeArenaWorld } from '../src/world/testWorld';
import type { InputState, SimEvent } from '../src/sim/api';
import { SPELLS } from '../src/data/spells';
import { statusColumns } from '../src/sim/statuses';

function mk(seed: string, id: string, level: number): Sim {
  return createSim({ seed, characterId: 'emberPilgrim', difficulty: 0, world: makeArenaWorld(seed), dev: { noSpawn: true, invincible: true, startSpells: [{ id, level }] } });
}
function inp(cast: number, tx?: number, tz?: number): InputState {
  return { moveX: 0, moveZ: 0, dash: false, ultimate: false, interact: false, cast, targetX: tx, targetZ: tz };
}
function run(sim: Sim, input: InputState, steps: number, each?: () => void): SimEvent[] {
  const ev: SimEvent[] = [];
  for (let k = 0; k < steps; k++) { each?.(); sim.step(input); while (sim.pendingOffer) sim.skipOffer(); ev.push(...sim.drainEvents()); }
  return ev;
}
function spawn(sim: Sim, x: number, z: number, type = 'geode'): number { sim.dev.spawnEnemy(type, x, z); return sim.enemies.id[sim.enemies.count - 1]; }
function idx(sim: Sim, id: number): number { const e = sim.enemies; for (let i = 0; i < e.count; i++) if (e.id[i] === id) return i; return -1; }
function tank(sim: Sim, id: number): void { const i = idx(sim, id); if (i >= 0) { sim.enemies.hp[i] = 1e6; sim.enemies.maxHp[i] = 1e6; } }
const burst = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'burst' && e.kind === kind).length;
const chain = (ev: SimEvent[], kind: string) => ev.filter(e => e.t === 'chain' && e.kind === kind).length;

test('whiteout: the front bulldozes enemies along the aim and blinds ranged ones; F3 ends in an ice squall', () => {
  const sim = mk('m5-white', 'whiteout', 3);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 9), h = spawn(sim, p.x + 3, p.z + 10, 'hexwisp');
  run(sim, inp(0), 60, () => { tank(sim, g); tank(sim, h); });
  const z0 = sim.enemies.z[idx(sim, g)];
  let ev = run(sim, inp(2, p.x, p.z + 10), 60, () => { tank(sim, g); tank(sim, h); });
  assert.ok(sim.fx.some(f => f.kind === 'whiteoutFront'));
  ev = ev.concat(run(sim, inp(0), 60 * 2, () => { tank(sim, g); tank(sim, h); }));
  assert.ok(sim.enemies.z[idx(sim, g)] > z0 + 4, `pushed ${(sim.enemies.z[idx(sim, g)] - z0).toFixed(1)} m along the aim`);
  assert.ok(statusColumns(sim.ctx.enemies).blindT[idx(sim, h)] > 0, 'ranged enemy blinded');
  ev = ev.concat(run(sim, inp(0), 60 * 4, () => { tank(sim, g); tank(sim, h); }));
  assert.equal(burst(ev, 'whiteoutSquall'), 1, 'squall at the end of the travel');
  assert.ok(sim.fx.every(f => f.kind !== 'snowdrift') || sim.fx.filter(f => f.kind === 'snowdrift').length <= 12);
});

test('plagueFlood: the flood spreads cell by cell (capped), wets and poisons waders; cells are puddle world objects', () => {
  const sim = mk('m5-flood', 'plagueFlood', 1);
  const p = sim.ctx.player;
  const ids = [0, 1, 2].map(q => spawn(sim, p.x + q - 1, p.z + 8));
  const hold = () => ids.forEach((id, q) => { tank(sim, id); const k = idx(sim, id); sim.enemies.x[k] = p.x + q - 1; sim.enemies.z[k] = p.z + 8; });
  run(sim, inp(0), 60, hold);
  const start = run(sim, inp(2, p.x, p.z + 8), 60 * 5, hold);
  const cells = sim.fx.filter(f => f.kind === 'floodCell');
  assert.ok(cells.length >= 8 && cells.length <= SPELLS.plagueFlood.levels[0].cells + 4, `${cells.length} cells`);
  assert.ok(sim.ctx.env.objs.filter(o => o.alive && o.kind === 'puddle' && o.dynamic).length >= cells.length, 'cells are puddles');
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(ids.some(id => { const i = idx(sim, id); return i >= 0 && e.poisonN[i] > 0 && e.wetT[i] > 0; }), 'wet + poisoned');
  const tail = run(sim, inp(0), 60 * 3, hold);
  assert.equal(burst([...start, ...tail], 'floodRise'), 1);
  assert.ok(!sim.fx.some(f => f.kind === 'plagueFlood'));
  assert.ok(sim.fx.some(f => f.kind === 'floodCell' && f.phase === 3), '물이 빠진 자리에 독성 진흙이 남음');
  assert.ok(ids.some(id => e.slowT[idx(sim, id)] > 0), '잔류 진흙의 둔화');
  run(sim, inp(0), 60 * 2, hold);
  assert.ok(!sim.fx.some(f => f.kind === 'floodCell'));
});

test('역병의 홍수에서 여럿이 동시에 쓰러져도 추가 수역은 네 칸까지 생긴다', () => {
  const sim = mk('flood-propagation', 'plagueFlood', 1);
  const { x, z } = sim.ctx.player;
  run(sim, inp(0), 60);
  for (let i = 0; i < 8; i++) {
    const id = spawn(sim, x + i * 0.1, z + 7);
    sim.enemies.hp[idx(sim, id)] = 1;
  }
  run(sim, inp(2, x, z + 7), 2);
  run(sim, inp(0), 60);
  const source = sim.ctx.fx.active.find(f => f.alive && f.kind === 'plagueFlood');
  assert.equal(source?.n[4], SPELLS.plagueFlood.levels[0].deathCells);
});

test('magmaEruption: vents erupt and lob bombs; lava pools cool into capped basalt mounds', () => {
  const sim = mk('m5-magma', 'magmaEruption', 2);
  const p = sim.ctx.player;
  const ids: number[] = [];
  for (const [cx, cz] of [[0, 9], [6, 12], [-6, 12]]) for (let q = 0; q < 4; q++) ids.push(spawn(sim, p.x + cx + q * 0.7, p.z + cz));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  const ev = run(sim, inp(2, p.x, p.z + 9), 60 * 3, () => ids.forEach(id => tank(sim, id)));
  assert.ok(burst(ev, 'magmaEruption') >= 2, `${burst(ev, 'magmaEruption')} eruptions`);
  assert.ok(burst(ev, 'lavaImpact') >= 10, `${burst(ev, 'lavaImpact')} bombs`);
  run(sim, inp(0), 60 * 3, () => ids.forEach(id => tank(sim, id)));
  const mounds = sim.fx.filter(f => f.kind === 'basaltMound').length;
  assert.ok(mounds >= 1 && mounds <= 10, `${mounds} basalt mounds`);
});

test('crystalGlacier: the wall grows segment by segment at the cursor, encases who stands there, then shatters', () => {
  const sim = mk('m5-glacier', 'crystalGlacier', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + SPELLS.crystalGlacier.levels[0].arcR);   // the arc stands at arcR around the player
  run(sim, inp(0), 60, () => tank(sim, g));
  let ev = run(sim, inp(2, p.x, p.z + 8), 60 * 2, () => tank(sim, g));
  const segs = sim.fx.filter(f => f.kind === 'glacierSegment');
  // the complete form (2026-12-12): an arc wall at the cursor + a shorter back wall behind the player (a corridor)
  const n = SPELLS.crystalGlacier.levels[0].segments;
  assert.equal(segs.length, n + Math.max(3, Math.round(n * 0.6)));
  assert.equal(segs.filter(s => s.z > p.z + 1).length, n, 'the front (arc) wall stands toward the cursor');
  assert.ok(burst(ev, 'glacierEncase') >= 1, 'encased');
  ev = run(sim, inp(0), 60 * 5, () => tank(sim, g));
  assert.equal(burst(ev, 'glacierShatter'), 2, 'both walls shatter');
  assert.equal(sim.fx.filter(f => f.kind === 'glacierSegment').length, 0, 'segments go with the wall');
});

test('artificialSun: planets orbit the player, rays hit the strongest, a flare every 6 s; the complete form has 4 planets', () => {
  for (const [lv, n] of [[1, 4]] as const) {   // one complete form (2026-12-12): 4 planets
    const sim = mk(`m5-sun-${lv}`, 'artificialSun', lv);
    const p = sim.ctx.player;
    const ids = [spawn(sim, p.x + 5, p.z), spawn(sim, p.x - 4, p.z + 3, 'sentinel')];
    run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
    const ev = run(sim, inp(2), 60 * 7, () => ids.forEach(id => tank(sim, id)));
    assert.equal(sim.fx.filter(f => f.kind === 'sunPlanet').length, n, `F${lv} planets`);
    assert.ok(chain(ev, 'solarRay') >= 8, 'rays');
    assert.equal(burst(ev, 'solarFlare'), 1, 'one flare in 7 s');
    const final = run(sim, inp(0), 60 * 7.5, () => ids.forEach(id => tank(sim, id)));
    assert.equal(burst(final, 'solarFlare'), 1);
    assert.equal(sim.fx.filter(f => f.kind === 'sunCorona').length, 1, '두 번째 섬광 후 종료 시 코로나 형성');
    assert.ok(!sim.fx.some(f => f.kind === 'artificialSun'));
  }
});

test('eventHorizon: weak non-elites at the horizon are erased — an erased splitter does not split', () => {
  const sim = mk('m5-horizon', 'eventHorizon', 1);
  const p = sim.ctx.player;
  const s = spawn(sim, p.x, p.z + 8, 'splitter');
  run(sim, inp(0), 60);
  const i = idx(sim, s);
  sim.enemies.hp[i] = sim.enemies.maxHp[i] * 0.2;
  const before = sim.enemies.count;
  const ev = run(sim, inp(2, p.x, p.z + 8), 60, () => { const k = idx(sim, s); if (k >= 0) { sim.enemies.x[k] = p.x; sim.enemies.z[k] = p.z + 8; } });
  assert.equal(burst(ev, 'horizonErase'), 1, 'erased');
  run(sim, inp(0), 60);
  const alive = Array.from({ length: sim.enemies.count }, (_, k) => sim.enemies.state[k]).filter(st => st === 1).length;
  assert.equal(alive, 0, `no splitterlings (count before ${before})`);
});

test('venomHurricane: arms rotate around the player and poison what they cross; F3 disperses into poison clouds', () => {
  const sim = mk('m5-hurricane', 'venomHurricane', 3);
  const p = sim.ctx.player;
  const ids = [0, 1, 2, 3].map(q => spawn(sim, p.x + Math.sin(q * 1.6) * 6, p.z + Math.cos(q * 1.6) * 6));
  run(sim, inp(0), 60, () => ids.forEach(id => tank(sim, id)));
  run(sim, inp(2), 60 * 2, () => ids.forEach(id => tank(sim, id)));
  assert.equal(sim.fx.filter(f => f.kind === 'venomArm').length, SPELLS.venomHurricane.levels[0].arms);
  const e = statusColumns(sim.ctx.enemies);
  assert.ok(ids.filter(id => e.poisonN[idx(sim, id)] > 0).length >= 3, 'crossed enemies are poisoned');
  const ev = run(sim, inp(0), 60 * 7, () => ids.forEach(id => tank(sim, id)));
  assert.equal(burst(ev, 'hurricaneDisperse'), 1);
  assert.ok(sim.ctx.env.objs.filter(o => o.alive && o.kind === 'poisonCloud').length >= 6, 'cloud lines');
});

test('eclipse: umbra curses, totality flares consume the curse; F3 has two discs', () => {
  const sim = mk('m5-eclipse', 'eclipse', 1);
  const p = sim.ctx.player;
  const g = spawn(sim, p.x, p.z + 8);
  run(sim, inp(0), 60, () => tank(sim, g));
  const ev = run(sim, inp(2, p.x, p.z + 8), 60 * 3, () => { tank(sim, g); const k = idx(sim, g); sim.enemies.x[k] = p.x; sim.enemies.z[k] = p.z + 8; });
  assert.ok(chain(ev, 'eclipseFlare') >= 1, 'totality flared the cursed enemy');
  assert.ok(burst(ev, 'eclipseTotality') >= 1);
  const s3 = mk('m5-eclipse3', 'eclipse', 3);
  run(s3, inp(2, s3.ctx.player.x, s3.ctx.player.z + 8), 30);
  assert.equal(s3.fx.filter(f => f.kind === 'eclipse').length, 2);
});
